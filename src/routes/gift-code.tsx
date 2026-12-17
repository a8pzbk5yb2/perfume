import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Gift, Sparkles, Ticket, Wallet } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import giftImg from "@/assets/powerbank-gift.webp.asset.json";
import { EmptyState, GreenHeader, MobileShell, meta } from "@/components/pb/shell";
import { ApiError, api, apiConfigured, errMessage, invalidateMoneyQueries, type ApiGiftCodeRedeemResult, type ApiGiftCodeRedemption } from "@/lib/api";
import { inr } from "@/lib/demo-data";
import { fmtDate, useDemo } from "@/lib/demo-store";

export const Route = createFileRoute("/gift-code")({
  head: () => meta("Gift Code", "Redeem a Fruitgo gift code directly to your withdrawable wallet."),
  component: GiftCodePage,
});

export function GiftCodePage() {
  const real = apiConfigured();
  const qc = useQueryClient();
  const d = useDemo();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [claimed, setClaimed] = useState<ApiGiftCodeRedemption | null>(null);

  const q = useQuery({
    queryKey: ["me-gift-codes"],
    queryFn: () => api.get<{ redemptions: ApiGiftCodeRedemption[] }>("/me/gift-codes"),
    enabled: real,
    retry: false,
    staleTime: 15_000,
  });

  const unauth = real && q.isError && q.error instanceof ApiError && q.error.status === 401;
  const demoUser = d.currentUserId ? d.users.find(u => u.id === d.currentUserId) ?? d.users[0] : d.users[0];

  const redemptions: ApiGiftCodeRedemption[] = real
    ? (q.data?.redemptions ?? [])
    : d.giftCodes
        .flatMap(g => g.redeemedBy.filter(r => r.userId === demoUser?.id).map(r => ({
          code: r.code,
          title: r.title,
          reward: r.reward,
          txRef: r.txRef,
          redeemedAt: r.date,
        })))
        .sort((a, b) => (b.redeemedAt ?? "").localeCompare(a.redeemedAt ?? ""));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = code.trim().toUpperCase();
    if (!trimmed) {
      setError("Enter a gift code");
      return;
    }
    setError(null);

    if (!real) {
      const gc = d.giftCodes.find(x => x.code === trimmed);
      if (!gc) { setError("Gift code is invalid"); return; }
      if (gc.status !== "active") { setError("This gift code is currently paused"); return; }
      if (gc.expiresAt && new Date(gc.expiresAt).getTime() <= Date.now()) { setError("This gift code has expired"); return; }
      if (gc.maxUses !== null && gc.redeemedBy.length >= gc.maxUses) { setError("This gift code has reached its redemption limit"); return; }
      if (!demoUser || gc.redeemedBy.some(r => r.userId === demoUser.id)) { setError("You have already redeemed this gift code"); return; }

      const txRef = d.newId("GFT");
      d.redeemGiftCode(gc.id, demoUser.id, txRef);
      const res: ApiGiftCodeRedemption = { code: gc.code, title: gc.title, reward: gc.reward, txRef, redeemedAt: new Date().toISOString() };
      setClaimed(res);
      setCode("");
      toast.success(`+${inr(gc.reward)} credited to your withdrawable wallet (demo)`);
      return;
    }

    setBusy(true);
    try {
      const res = await api.post<ApiGiftCodeRedeemResult>("/me/gift-codes/redeem", { code: trimmed });
      invalidateMoneyQueries(qc);
      setClaimed({ code: res.code, title: res.title, reward: res.reward, txRef: res.txRef, redeemedAt: res.redeemedAt });
      setCode("");
      toast.success(`Gift code redeemed! +${inr(res.reward)} credited`);
    } catch (er) {
      const msg = errMessage(er);
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <MobileShell>
      <GreenHeader
        back
        backTo="/me"
        pageTitle="Gift Code"
        title="Redeem Your Gift Code"
        subtitle="Rewards go straight to your withdrawable wallet"
        image={giftImg.url}
      />
      <main className="pb-content space-y-4">
        {unauth ? (
          <div className="rounded-2xl bg-card p-6 text-center shadow-card">
            <p className="text-sm text-muted-foreground">Sign in to redeem a gift code to your Fruitgo withdrawable wallet.</p>
            <Button asChild className="mt-3 rounded-full"><Link to="/login">Log In</Link></Button>
          </div>
        ) : (
          <>
            <form onSubmit={e => void submit(e)} className="rounded-2xl border border-primary/20 bg-card p-4 shadow-card">
              <div className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                  <Ticket className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-sm font-bold">Enter Gift Code</h2>
                  <p className="text-xs text-muted-foreground">Single-use per account · Credited immediately</p>
                </div>
              </div>
              <div className="mt-3 space-y-2.5">
                <Input
                  value={code}
                  maxLength={40}
                  autoCapitalize="characters"
                  placeholder="Enter code (e.g. FRUIT50)"
                  aria-label="Gift code"
                  className="h-11 rounded-xl font-mono text-base uppercase tracking-wider"
                  onChange={e => { setCode(e.target.value.toUpperCase()); if (error) setError(null); }}
                />
                {error && <p role="alert" className="text-xs font-medium text-destructive">{error}</p>}
                <Button type="submit" disabled={busy || !code.trim()} className="w-full rounded-full">
                  <Gift className="h-4 w-4" />
                  {busy ? "Redeeming…" : "Redeem Gift Code"}
                </Button>
                {!real && (
                  <p className="text-center text-[11px] text-muted-foreground">
                    Demo codes: <span className="font-mono font-semibold text-foreground">FRUIT50</span> · <span className="font-mono font-semibold text-foreground">FRESH100</span>
                  </p>
                )}
              </div>
            </form>

            {claimed && (
              <div role="status" className="rounded-2xl border border-emerald-500/35 bg-gradient-to-br from-emerald-500/12 via-background to-amber-500/12 p-4 shadow-card">
                <div className="flex items-start gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    <Sparkles className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">Congratulations!</p>
                    <p className="mt-0.5 text-xl font-extrabold text-foreground">+{inr(claimed.reward)}</p>
                    <p className="text-xs text-muted-foreground">
                      <span className="font-semibold text-foreground">{claimed.title}</span> (<span className="font-mono">{claimed.code}</span>) added to your withdrawable wallet.
                    </p>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-muted-foreground">Ref: {claimed.txRef}</span>
                      <Button asChild size="sm" variant="outline" className="h-8 rounded-full">
                        <Link to="/wallet"><Wallet className="h-3.5 w-3.5" />View Wallet</Link>
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <section className="space-y-2.5">
              <h2 className="text-sm font-bold">Redeemed History</h2>
              {real && q.isLoading && <p className="py-6 text-center text-sm text-muted-foreground">Loading redemptions…</p>}
              {real && q.isError && !unauth && <p role="alert" className="text-sm text-destructive">{errMessage(q.error)}</p>}
              {(!real || (!q.isLoading && !q.isError)) && (
                redemptions.length ? (
                  <ul className="space-y-2">
                    {redemptions.map(r => (
                      <li key={`${r.code}-${r.txRef}`} className="flex items-center justify-between gap-3 rounded-2xl bg-card p-3.5 shadow-card">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                            <CheckCircle2 className="h-5 w-5" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold">{r.title}</p>
                            <p className="text-xs text-muted-foreground">
                              <span className="font-mono font-semibold text-foreground">{r.code}</span>
                              {r.redeemedAt ? ` · ${fmtDate(r.redeemedAt, true)}` : ""}
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 text-sm font-extrabold text-primary">+{inr(r.reward)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState text="No gift codes redeemed yet. Enter an active code above to get started." />
                )
              )}
            </section>
          </>
        )}
      </main>
    </MobileShell>
  );
}
