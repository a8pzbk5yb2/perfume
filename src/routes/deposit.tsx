import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ShieldCheck, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import rupeeImg from "@/assets/powerbank-deposit.webp.asset.json";
import { PrimaryButton } from "@/components/pb/auth";
import { GreenHeader, MobileShell, meta } from "@/components/pb/shell";
import { ApiError, api, apiConfigured, errMessage, invalidateMoneyQueries, type ApiBankAccount, type ApiDeposit, type ApiPlan, type ApiTransaction, type ApiWallet } from "@/lib/api";
import { inr, plans as demoPlans } from "@/lib/demo-data";

const MIN_DEPOSIT = 100;
const MAX_DEPOSIT = 500_000;
const FALLBACK_AMOUNTS = [100, 500, 1000, 2000] as const;

export function derivePlanRechargeAmounts(plans: readonly { price: number; status?: string }[]): number[] {
  const unique = new Set<number>();
  for (const plan of plans) {
    if (plan.status && plan.status !== "active") continue;
    const price = Math.trunc(plan.price);
    if (Number.isFinite(price) && price >= MIN_DEPOSIT && price <= MAX_DEPOSIT) {
      unique.add(price);
    }
  }
  const sorted = Array.from(unique).sort((a, b) => a - b);
  return sorted.length > 0 ? sorted : [...FALLBACK_AMOUNTS];
}

export const Route = createFileRoute("/deposit")({
  head: () => meta("Deposit Funds", "Choose a payment method to add funds to Fruitgo."),
  validateSearch: (search: Record<string, unknown>): { amount?: string } => {
    const raw = typeof search["amount"] === "string" || typeof search["amount"] === "number" ? String(search["amount"]).replace(/\D/g, "") : "";
    return raw ? { amount: raw } : {};
  },
  component: Deposit,
});
const methods = [{ id: "upi", l: "UPI", d: "Google Pay / PhonePe / Paytm", i: Smartphone }];

export function Deposit() {
  const real = apiConfigured();
  const nav = useNavigate();
  const qc = useQueryClient();
  const initialQueryAmt = (() => {
    if (typeof window === "undefined") return "";
    const raw = (new URLSearchParams(window.location.search).get("amount") ?? "").replace(/\D/g, "");
    const n = Number(raw);
    return Number.isInteger(n) && n >= MIN_DEPOSIT && n <= MAX_DEPOSIT ? String(n) : "";
  })();
  const [m, setM] = useState("upi");
  const [amt, setAmt] = useState(initialQueryAmt || String(FALLBACK_AMOUNTS[0]));
  const [userEdited, setUserEdited] = useState(Boolean(initialQueryAmt));
  const [busy, setBusy] = useState(false);
  const [payLink, setPayLink] = useState<string | null>(null);

  const q = useQuery({ queryKey: ["me-wallet"], queryFn: () => api.get<{ wallet: ApiWallet; bankAccounts: ApiBankAccount[]; recentTransactions: ApiTransaction[] }>("/me/wallet"), enabled: real, retry: false, staleTime: 15_000 });
  const plansQ = useQuery({ queryKey: ["plans"], queryFn: () => api.get<{ plans: ApiPlan[] }>("/plans"), enabled: real, staleTime: 60_000 });
  const unauth = real && q.isError && q.error instanceof ApiError && q.error.status === 401;

  const presetAmounts = real
    ? derivePlanRechargeAmounts(plansQ.data?.plans ?? [])
    : derivePlanRechargeAmounts(demoPlans);
  const firstPlanAmount = presetAmounts[0];

  useEffect(() => {
    if (!userEdited && firstPlanAmount !== undefined) {
      setAmt(String(firstPlanAmount));
    }
  }, [userEdited, firstPlanAmount]);

  const submit = async () => {
    if (!real) { toast("Demo only — no payment is taken"); return; }
    const n = Number(amt);
    if (!Number.isInteger(n) || n < MIN_DEPOSIT || n > MAX_DEPOSIT) { toast.error("Enter an amount between ₹100 and ₹5,00,000"); return; }
    setBusy(true);
    try {
      const res = await api.post<{ deposit: ApiDeposit; paymentLink: string }>("/me/deposits", { amount: n });
      invalidateMoneyQueries(qc);
      setPayLink(res.paymentLink);
      window.location.assign(res.paymentLink);
    } catch (er) {
      if (er instanceof ApiError && er.status === 401) { void nav({ to: "/login" }); return; }
      toast.error(errMessage(er));
    } finally { setBusy(false); }
  };

  return <MobileShell nav={false}><GreenHeader back title="Deposit Funds" image={rupeeImg.url} /><main className="pb-money-content">
    {unauth ? (
      <div className="rounded-2xl bg-card p-6 text-center shadow-card"><p className="text-sm text-muted-foreground">Log in to deposit funds to your Fruitgo wallet.</p><Button asChild className="mt-3 rounded-full"><Link to="/login">Log In</Link></Button></div>
    ) : (
      <>
        <label htmlFor="deposit-amount">Enter Amount</label>
        <div className="pb-money-input"><input id="deposit-amount" inputMode="numeric" value={amt} onChange={e => { setUserEdited(true); setAmt(e.target.value.replace(/\D/g, "")); }} placeholder="Min. ₹100" /></div>
        <div className="mb-5 mt-3">
          {real && plansQ.isLoading && !plansQ.data ? (
            <p className="text-xs text-muted-foreground">Loading plan amounts…</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {presetAmounts.map(v => (
                <Button
                  type="button"
                  variant="outline"
                  key={v}
                  onClick={() => { setUserEdited(true); setAmt(String(v)); }}
                  className={`h-9 min-w-[72px] flex-1 basis-[calc(25%-6px)] rounded-full px-2.5 text-xs font-semibold ${amt === String(v) ? "border-primary bg-secondary text-primary" : "bg-muted"}`}
                >
                  {inr(v)}
                </Button>
              ))}
            </div>
          )}
        </div>
        <h2 className="mb-4 text-sm font-bold">{real ? "Supported Payment Options:" : "Select Payment Method:"}</h2>
        <div className="space-y-3">{methods.map(({ id, l, d, i: Icon }) => <Button type="button" variant="ghost" key={id} onClick={() => setM(id)} aria-pressed={m === id} className="pb-payment-option"><Icon /><div><p>{l}</p><small>{d}</small></div><span className="pb-radio" /></Button>)}</div>
        <div
          role="status"
          aria-label="Payment notice"
          className="mt-4 flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning/15 p-3.5 text-foreground"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
          <div className="space-y-1.5 text-xs leading-relaxed">
            <p className="font-semibold">Important Payment Notice / महत्वपूर्ण सूचना</p>
            <p className="text-foreground/90">
              If any payment gets stuck, please do not panic and do not create multiple orders. Creating multiple orders makes it difficult for us to verify and check your order.
            </p>
            <p className="text-foreground/90" lang="hi">
              यदि आपका कोई पेमेंट अटक जाता है, तो कृपया घबराएँ नहीं और बार-बार नया ऑर्डर न बनाएँ। बार-बार ऑर्डर बनाने से हमें ऑर्डर की जांच करने में समस्या आती है।
            </p>
          </div>
        </div>
        <div className="mt-6">
          <PrimaryButton disabled={busy} onClick={() => void submit()}>
            {busy ? "Creating payment link…" : "Proceed to Pay"}
          </PrimaryButton>
        </div>
        {payLink && <p className="mt-3 text-center text-xs">Redirect didn't start? <a href={payLink} className="font-semibold text-primary underline">Open payment checkout</a></p>}
        <p className="pb-security"><ShieldCheck />100% Secure & Encrypted</p>
      </>
    )}
  </main></MobileShell>;
}
