import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { History, Landmark, Plus, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import walletImg from "@/assets/powerbank-withdraw.webp.asset.json";
import { PrimaryButton } from "@/components/pb/auth";
import { GreenHeader, MobileShell, meta } from "@/components/pb/shell";
import { SignedIn } from "@/components/pb/signed-in";
import { AddBankDialog } from "@/components/panel/bank-accounts";
import { api, apiConfigured, errMessage, invalidateMoneyQueries, type ApiBankAccount, type ApiWallet, type WithdrawalQuote, type WithdrawalSettings } from "@/lib/api";
import { inr } from "@/lib/demo-data";
import { withdrawalCalculation, withdrawalValidation } from "@/lib/withdrawal";

export const Route = createFileRoute("/withdraw")({ head: () => meta("Withdraw Funds", "Request a FruitGo bank withdrawal with a clear processing fee and admin approval."), component: () => <SignedIn title="Withdraw Funds"><Withdraw /></SignedIn> });
export function Withdraw() {
  const qc = useQueryClient();
  const real = apiConfigured();
  const [amt, setAmt] = useState("");
  const [bankId, setBankId] = useState("");
  const [bankOpen, setBankOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [quote, setQuote] = useState<WithdrawalQuote | null>(null);
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const lock = useRef(false);
  const pendingKey = useRef<string | null>(null);
  const q = useQuery({ queryKey: ["me-wallet"], queryFn: () => api.get<{ wallet: ApiWallet; bankAccounts: ApiBankAccount[] }>("/me/wallet"), enabled: real, retry: false, refetchInterval: 15_000 });
  const settingsQ = useQuery({ queryKey: ["withdrawal-settings"], queryFn: () => api.get<{ settings: WithdrawalSettings }>("/me/withdrawal-settings"), enabled: real, retry: false });
  const settings = settingsQ.data?.settings;
  const accounts = useMemo(() => q.data?.bankAccounts ?? [], [q.data?.bankAccounts]);
  const balance = q.data?.wallet.withdrawableBalance ?? 0;
  const bank = accounts.find(a => a.id === bankId);
  const calculation = settings ? withdrawalCalculation(amt, settings) : null;
  const withdrawalsPaused = settings?.withdrawalsEnabled === false;
  const ready = real && !!settings && !!q.data && !withdrawalsPaused;
  useEffect(() => {
    if (accounts.length && !accounts.some(a => a.id === bankId)) {
      const first = accounts.find(a => a.isDefault) ?? accounts[0];
      if (first) setBankId(first.id);
    }
  }, [accounts, bankId]);
  const review = async () => {
    if (!settings || lock.current) return;
    const error = withdrawalValidation(amt, balance, settings);
    if (error) { toast.error(error); return; }
    if (!bankId) { setBankOpen(true); return; }
    lock.current = true; setBusy(true);
    try {
      const response = await api.post<{ quote: WithdrawalQuote }>("/me/withdrawals/quote", { amount: amt });
      setQuote(response.quote);
      pendingKey.current ??= crypto.randomUUID();
    } catch (e) { toast.error(errMessage(e)); }
    finally { lock.current = false; setBusy(false); }
  };
  const submit = async () => {
    if (!quote || !pendingKey.current || lock.current) return;
    lock.current = true; setBusy(true);
    try {
      const response = await api.post<{ withdrawal: { id: string } }>("/me/withdrawals", { amount: quote.amount.toFixed(2), bankAccountId: Number(bankId), requestKey: pendingKey.current, quote: { feeBasisPoints: quote.feeBasisPoints, feePaise: quote.feePaise, netPaise: quote.netPaise } });
      setConfirmed(response.withdrawal.id); setQuote(null); setAmt(""); pendingKey.current = null;
      invalidateMoneyQueries(qc);
      toast.success("Withdrawal submitted");
    } catch (e) {
      toast.error(errMessage(e));
      void settingsQ.refetch();
      setQuote(null); // Force a fresh server quote on retry; preserve the request key for uncertain network outcomes.
    } finally { lock.current = false; setBusy(false); }
  };
  return <MobileShell nav={false}><GreenHeader back title="Withdraw Funds" image={walletImg.url} /><main className="pb-money-content">
    {(q.isError || settingsQ.isError) && <p role="alert" className="mb-4 rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{errMessage(q.error ?? settingsQ.error)}</p>}
    {withdrawalsPaused && <p role="status" className="mb-4 rounded-xl border border-warning/40 bg-warning/15 p-3 text-sm font-medium text-foreground">Withdrawals are currently paused by admin. Please try again later.</p>}
    {!real && <p className="mb-4 text-sm text-muted-foreground">Withdrawals are unavailable until the server is connected.</p>}
    <div className="mb-5 text-center"><p className="text-sm font-semibold">Withdrawable Balance</p><p className="text-3xl font-extrabold text-primary-deep">{inr(balance)}</p></div>
    <div className="mb-5 grid grid-cols-2 gap-3"><div className="rounded-xl bg-secondary p-3"><p className="text-xs text-muted-foreground">Pending Withdrawal</p><strong>{inr(q.data?.wallet.pendingWithdrawalBalance ?? 0)}</strong></div><div className="rounded-xl bg-muted p-3"><p className="text-xs text-muted-foreground">Total Bank Payouts</p><strong>{inr(q.data?.wallet.totalWithdrawn ?? 0)}</strong></div></div>
    <p className="mb-3 text-xs text-muted-foreground">Minimum: {settings ? inr(settings.minimum) : "Loading…"} · Maximum: {settings ? inr(settings.maximum) : "Loading…"}</p>
    <label htmlFor="withdraw-amount">Withdrawal Amount</label><div className="pb-money-input"><input id="withdraw-amount" inputMode="decimal" maxLength={10} value={amt} onChange={e => { setAmt(e.target.value); pendingKey.current = null; setConfirmed(null); }} placeholder={settings ? `Min. ${inr(settings.minimum)}` : "Enter amount"} /></div>
    <div className="mt-3 grid grid-cols-4 gap-2">{[100,500,1000,5000].map(v=><Button variant="outline" key={v} disabled={!ready} onClick={()=>{setAmt(String(v));pendingKey.current=null;}} className={`h-9 rounded-full px-1 text-xs ${amt===String(v)?"border-primary bg-secondary text-primary":"bg-muted"}`}>{inr(v)}</Button>)}</div>
    <div className="mt-5"><div className="flex items-center justify-between"><label htmlFor="bank">Bank Account</label><Button variant="ghost" size="sm" disabled={!real} onClick={()=>setBankOpen(true)} className="text-primary"><Plus className="size-3.5"/>Add Bank</Button></div><div className="pb-money-input gap-2"><Landmark className="size-5 shrink-0 text-primary"/><select id="bank" value={bankId} onChange={e=>{setBankId(e.target.value);pendingKey.current=null;}} className="w-full min-w-0 bg-transparent text-sm outline-none"><option value="">Select bank account</option>{accounts.map(a=><option value={a.id} key={a.id}>{a.bankName} {a.accountNumber}</option>)}</select></div>
    {bank && <dl className="mt-3 space-y-1 text-xs">{[["Bank Name",bank.bankName],["Account Holder",bank.accountName],["Account Number",bank.accountNumber],["IFSC",bank.ifsc]].map(([k,v])=><div key={k} className="flex justify-between gap-3"><dt className="text-muted-foreground">{k}</dt><dd className="break-words text-right font-semibold">{v}</dd></div>)}</dl>}</div>
    <div className="mt-5 rounded-xl bg-secondary p-4 text-sm"><div className="flex justify-between"><span>Withdrawal Amount</span><b>{inr((calculation?.amountPaise ?? 0)/100)}</b></div><div className="mt-2 flex justify-between"><span>Processing Fee ({settings?.feeEnabled ? settings.feeBasisPoints/100 : 0}%)</span><b>{inr((calculation?.feePaise ?? 0)/100)}</b></div><div className="mt-3 flex justify-between border-t border-primary/20 pt-3 font-extrabold text-primary-deep"><span>You Will Receive</span><span>{inr((calculation?.netPaise ?? 0)/100)}</span></div></div>
    <div className="mt-5"><PrimaryButton disabled={!ready || busy} onClick={()=>void review()}>{busy?"Please wait…":withdrawalsPaused?"Withdrawals Paused":"Review Withdrawal"}</PrimaryButton></div><p className="pb-security"><ShieldCheck/>Bank payout only after admin approval</p>
    {confirmed && <p role="status" className="mb-3 rounded-xl bg-secondary p-3 text-sm text-primary-deep">{confirmed} is pending.</p>}
    <Button asChild variant="outline" className="w-full rounded-full"><Link to="/history" search={{ tab: "Withdrawal" }}><History/>Transaction History</Link></Button>
    <AddBankDialog open={bankOpen} onOpenChange={setBankOpen} onAdded={b=>setBankId(b.id)}/>
    <Dialog open={!!quote} onOpenChange={o=>{if(!o&&!busy)setQuote(null);}}><DialogContent className="pb-withdrawal-dialog"><DialogHeader><DialogTitle>Confirm Withdrawal</DialogTitle><DialogDescription>Your full requested amount is held until the bank payout completes. A rejected or failed payout receives a full refund.</DialogDescription></DialogHeader>{quote && <dl className="space-y-3 text-sm">{[["Withdrawal Amount",inr(quote.amount)],[`Withdrawal Fee (${quote.feePercent}%)`,inr(quote.feeAmount)],["You Will Receive",inr(quote.netPayout)],["Bank",bank?.bankName],["Account",bank?.accountNumber]].map(([k,v])=><div key={k} className="flex justify-between gap-4"><dt>{k}</dt><dd className="font-bold">{v}</dd></div>)}</dl>}<DialogFooter><Button variant="outline" disabled={busy} onClick={()=>setQuote(null)}>Cancel</Button><Button disabled={busy} onClick={()=>void submit()}>{busy?"Submitting…":"Confirm Withdrawal"}</Button></DialogFooter></DialogContent></Dialog>
  </main></MobileShell>;
}
