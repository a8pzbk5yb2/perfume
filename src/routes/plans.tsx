import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, CheckCircle2, ChevronRight, Info, LoaderCircle, Plus, ShieldCheck, Wallet } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import giftImg from "@/assets/powerbank-gift.webp.asset.json";
import { JoiningBonusBanner, JoiningBonusPopup } from "@/components/pb/joining-bonus";
import { GreenHeader, MobileShell, Pills, meta } from "@/components/pb/shell";
import { ApiError, api, apiConfigured, errMessage, invalidateMoneyQueries, type ApiDashboard, type ApiInvestment, type ApiJoiningBonusResult, type ApiPlan, type ApiWallet } from "@/lib/api";
import { inr, plans as demoPlans } from "@/lib/demo-data";
import { usePreservedState } from "@/lib/navigation";
import { resolvePlanImage } from "@/lib/plan-artwork";
import { canPurchasePlan } from "@/lib/plan-purchase";

export const Route = createFileRoute("/plans")({ head: () => meta("Plans", "Compare Fruitgo Basic, Silver, Gold and Diamond plans."), component: Plans });
const filters = ["All Plans", "Popular", "Premium"] as const;

type DisplayPlan = { id: string; name: string; description: string; price: number; daily: number; duration: number; icon: "zap" | "star" | "crown" | "gem"; imageUrl: string | null; tag: string };

export function Plans() {
  const real = apiConfigured();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [f, setF] = usePreservedState<(typeof filters)[number]>("plans-filter", "All Plans");
  const [confirmPlan, setConfirmPlan] = useState<DisplayPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const purchaseLock = useRef(false);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [activated, setActivated] = useState<ApiInvestment | null>(null);
  const [bonusAward, setBonusAward] = useState<{ amount: number; planName: string } | null>(null);

  const q = useQuery({ queryKey: ["plans"], queryFn: () => api.get<{ plans: ApiPlan[] }>("/plans"), enabled: real, staleTime: 60_000 });
  const dashQuery = useQuery({ queryKey: ["me-dashboard"], queryFn: () => api.get<ApiDashboard>("/me/dashboard"), enabled: real, retry: false, staleTime: 30_000 });
  const walletQuery = useQuery({ queryKey: ["me-wallet"], queryFn: () => api.get<{ wallet: ApiWallet; joiningBonusEligible?: boolean }>("/me/wallet"), enabled: real && !!confirmPlan, retry: false, staleTime: 0 });
  const wallet = walletQuery.data?.wallet;
  const guest = real && dashQuery.isError && dashQuery.error instanceof ApiError && dashQuery.error.status === 401;
  const bonusEligible = !real || guest || (walletQuery.data?.joiningBonusEligible ?? dashQuery.data?.joiningBonusEligible ?? false);

  const allPlans: DisplayPlan[] = real
    ? (q.data?.plans ?? []).filter(p => p.status === "active").map(p => ({
        id: p.id, name: p.name, description: p.description, price: p.price, daily: p.daily, duration: p.duration, icon: p.icon, imageUrl: p.imageUrl ?? null,
        tag: p.price >= 1000 ? "premium" : p.price >= 500 ? "popular" : "all",
      }))
    : demoPlans.map((p, idx) => ({ ...p, id: String(idx + 1), imageUrl: null, description: "Daily investment rewards credited to your Fruitgo wallet.", duration: 30 }));

  const list = allPlans.filter(p => f === "All Plans" || p.tag === f.toLowerCase());

  const invest = async (p: DisplayPlan) => {
    if (purchaseLock.current || !real || walletQuery.isFetching || walletQuery.isError || !canPurchasePlan(p.price, wallet)) return;
    purchaseLock.current = true;
    setBusy(true);
    setPurchaseError(null);
    try {
      const result = await api.post<{ investment: ApiInvestment; wallet: ApiWallet; joiningBonus?: ApiJoiningBonusResult }>("/me/investments", { planId: Number(p.id) });
      if (result.investment.status !== "active") throw new Error("Purchase was not activated");
      qc.setQueryData(["me-wallet"], (previous: { wallet: ApiWallet; joiningBonusEligible?: boolean } | undefined) => ({ ...previous, wallet: result.wallet, joiningBonusEligible: false }));
      invalidateMoneyQueries(qc);
      if (result.joiningBonus?.credited) {
        setConfirmPlan(null);
        setBonusAward({ amount: result.joiningBonus.amount, planName: result.investment.planName });
      } else {
        setActivated(result.investment);
      }
    } catch (er) {
      if (er instanceof ApiError && er.status === 401) {
        setConfirmPlan(null);
        toast.error("Please log in to invest");
        void nav({ to: "/login" });
        return;
      }
      setPurchaseError(errMessage(er, "Purchase could not be confirmed. Please check My Investments before trying again."));
      void walletQuery.refetch();
    } finally { purchaseLock.current = false; setBusy(false); }
  };

  return <MobileShell>
    <GreenHeader pageTitle="Plans" title="Choose Your Plan & Start Earning Today!" image={giftImg.url} />
    <main className="pb-content"><Pills items={filters} value={f} onChange={setF} />
      {bonusEligible && <JoiningBonusBanner compact />}
      {real && q.isLoading && <p className="py-8 text-center text-sm text-muted-foreground">Loading plans…</p>}
      {real && q.isError && <div className="py-8 text-center"><p className="text-sm text-destructive">Couldn't load plans right now.</p><Button variant="outline" className="mt-3" onClick={() => void q.refetch()}>Try again</Button></div>}
      {(!real || (!q.isLoading && !q.isError)) && <div className="grid grid-cols-2 gap-3">
        {list.map(p => <article key={p.id} className="pb-plan-card min-w-0">
          <img src={resolvePlanImage(p.imageUrl, p.icon)} alt={`${p.name} emblem`} className="pb-plan-art" />
          <h2 className="text-sm font-extrabold">{p.name}</h2>
          <p className="mt-1 break-words text-2xl font-extrabold leading-tight text-primary-deep">{inr(p.price)}</p>
          <p className="mt-1.5 flex items-center justify-center gap-1 text-xs"><CalendarDays className="size-3.5 shrink-0" />{inr(p.daily)} / day</p>
          <Button aria-label={`View Details for ${p.name}`} onClick={() => { setPurchaseError(null); setActivated(null); setConfirmPlan(p); }} className="pb-small-cta mt-3 w-full">View Details<ChevronRight className="size-4" /></Button>
        </article>)}
        {!list.length && <p className="col-span-2 py-8 text-center text-sm text-muted-foreground">No plans available in this category.</p>}
      </div>}
    </main>
    {confirmPlan && <Dialog open onOpenChange={() => !busy && setConfirmPlan(null)}><DialogContent className="pb-plan-sheet" onEscapeKeyDown={e => { if (busy) e.preventDefault(); }} onPointerDownOutside={e => { if (busy) e.preventDefault(); }}>
      <div className="mx-auto mb-1 h-1 w-12 rounded-full bg-border" />
      {activated ? <div className="space-y-4 py-4 text-center" role="status">
        <CheckCircle2 className="mx-auto size-14 text-primary" /><DialogTitle>Plan Activated</DialogTitle>
        <DialogDescription>{activated.planName} is active. {inr(activated.amount)} was deducted from your Fruitgo Wallet. Your first daily reward is due after 24 hours.</DialogDescription>
        <Button asChild className="pb-primary-button"><Link to="/investments">My Investments<ChevronRight /></Link></Button>
      </div> : <>
        <div className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-3">
          <img src={resolvePlanImage(confirmPlan.imageUrl, confirmPlan.icon)} alt="" className="aspect-square w-full rounded-xl object-contain" />
          <div className="min-w-0"><DialogTitle className="!tracking-normal text-lg font-extrabold">{confirmPlan.name}</DialogTitle><p className="my-1 break-words text-3xl font-extrabold text-primary-deep">{inr(confirmPlan.price)}</p><span className="inline-flex items-center gap-1.5 rounded-xl bg-secondary px-2.5 py-1 text-sm font-bold text-secondary-foreground"><CalendarDays className="size-4" />{inr(confirmPlan.daily)} / day</span></div>
        </div>
        <DialogDescription className="text-foreground">{confirmPlan.description || `Earn daily rewards with the ${confirmPlan.name}.`}</DialogDescription>
        <section className="border-y border-border py-3"><h3 className="mb-2 flex items-center gap-2 text-sm font-bold"><ShieldCheck className="size-5 text-primary" />Plan Benefits</h3>
          <ul className="space-y-2 text-xs">{[`${inr(confirmPlan.daily)} daily reward for ${confirmPlan.duration} days`, "Rewards credited to your withdrawable wallet", "First reward after 24 hours", "Track your earnings in My Investments"].map(text => <li key={text} className="flex items-start gap-2"><CheckCircle2 className="size-4 shrink-0 text-primary" /><span>{text}</span></li>)}</ul>
        </section>
        <div className="flex items-center gap-3 rounded-xl bg-secondary p-3"><Wallet className="size-7 shrink-0 text-primary" /><div className="text-xs"><p>Payment Method</p><p className="font-bold">Fruitgo Wallet</p></div></div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <div className="min-w-0"><p className="text-[11px] text-muted-foreground">Available Wallet Balance</p><p className="break-words text-xl font-extrabold text-primary-deep">{!real ? inr(0) : walletQuery.isFetching ? "Checking…" : walletQuery.isError ? "Unavailable" : wallet ? inr(wallet.availableBalance) : "Checking…"}</p></div>
          {!walletQuery.isFetching && !walletQuery.isError && !canPurchasePlan(confirmPlan.price, wallet) && <Button asChild variant="outline" className="h-9 shrink-0 rounded-full border-primary px-3 text-xs text-primary-deep"><Link to="/deposit" search={{ amount: String(confirmPlan.price) }}><Plus className="size-4" />Deposit Funds</Link></Button>}
        </div>
        {walletQuery.isError && <div role="alert" className="text-xs text-destructive">{errMessage(walletQuery.error)}<Button variant="ghost" className="h-8 px-2 text-xs" onClick={() => void walletQuery.refetch()}>Retry balance</Button></div>}
        {purchaseError && <p role="alert" className="text-xs text-destructive">{purchaseError}</p>}
        <p className="flex items-start gap-2 rounded-xl bg-secondary p-3 text-[11px] text-secondary-foreground"><Info className="size-4 shrink-0" /><span>{!real ? "Preview only — purchases are unavailable." : wallet && !canPurchasePlan(confirmPlan.price, wallet) ? `Insufficient balance. Deposit ${inr(Math.max(0, confirmPlan.price - wallet.availableBalance))} to purchase this plan.` : bonusEligible ? "First-time bonus: you'll receive +₹110 Joining Bonus automatically after activation!" : "Paid only from your Fruitgo Wallet. Activation follows successful deduction."}</span></p>
        <Button disabled={busy || !real || walletQuery.isFetching || walletQuery.isError || !canPurchasePlan(confirmPlan.price, wallet)} onClick={() => void invest(confirmPlan)} className="pb-primary-button h-auto min-h-14 rounded-2xl py-3">
          {busy ? <LoaderCircle className="animate-spin" /> : <CheckCircle2 />}<span>{busy ? "Processing Purchase…" : "Confirm Purchase"}<span className="block text-[11px] font-medium">{confirmPlan.name} · {inr(confirmPlan.price)}</span></span>
        </Button>
      </>}
    </DialogContent></Dialog>}
    <JoiningBonusPopup open={!!bonusAward} amount={bonusAward?.amount ?? 110} {...(bonusAward?.planName ? { planName: bonusAward.planName } : {})} onClose={() => setBonusAward(null)} />
  </MobileShell>;
}
