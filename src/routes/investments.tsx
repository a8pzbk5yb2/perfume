import { SignedIn } from "@/components/pb/signed-in";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock, Gift, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { MobileShell, PageBar, meta } from "@/components/pb/shell";
import { Status } from "@/components/panel/ui";
import { api, apiConfigured, errMessage, invalidateMoneyQueries, type ApiInvestment, type ApiWallet } from "@/lib/api";
import { inr } from "@/lib/demo-data";
import { fmtDate, useLookups } from "@/lib/demo-store";
import { resolvePlanImage } from "@/lib/plan-artwork";
import { useMe } from "@/lib/use-me";

export const Route = createFileRoute("/investments")({
  head: () => meta("My Investments", "Claim daily earnings from your Fruitgo plans."),
  component: () => (
    <SignedIn title="My Investments">
      <Investments />
    </SignedIn>
  ),
});

const IST_OFFSET_MS = 330 * 60 * 1000;

function nextIstMidnightIso(nowMs = Date.now()): string {
  const nextMidnightIst = (Math.floor((nowMs + IST_OFFSET_MS) / 86_400_000) + 1) * 86_400_000 - IST_OFFSET_MS;
  return new Date(nextMidnightIst).toISOString();
}

export function formatClaimCountdown(nextClaimAt: string | null | undefined, nowMs = Date.now()): string | null {
  if (!nextClaimAt) return null;
  const targetMs = Date.parse(nextClaimAt);
  if (!Number.isFinite(targetMs)) return null;
  const diffSec = Math.ceil((targetMs - nowMs) / 1000);
  if (diffSec <= 0) return null;
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  return hrs > 0 ? `${hrs}h ${mins}m` : `${Math.max(1, mins)}m`;
}

type DisplayInvestment = {
  id: string;
  planName: string;
  planIcon?: string | null;
  planImageUrl?: string | null;
  amount: number;
  daily: number;
  duration: number;
  daysCredited: number;
  start: string;
  status: string;
  canClaim: boolean;
  nextClaimAt: string | null;
};

export function Investments() {
  const { d, me } = useMe();
  const L = useLookups();
  const qc = useQueryClient();
  const real = apiConfigured();
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [demoClaimedDays, setDemoClaimedDays] = useState<Record<string, number>>({});

  const q = useQuery({
    queryKey: ["me-investments"],
    queryFn: () => api.get<{ investments: ApiInvestment[] }>("/me/investments"),
    enabled: real,
    staleTime: 15_000,
  });

  const rows: DisplayInvestment[] = real
    ? (q.data?.investments ?? []).map(i => ({
        ...i,
        canClaim: Boolean(i.canClaim),
        nextClaimAt: i.nextClaimAt ?? null,
      }))
    : d.investments
        .filter(i => i.userId === me.id)
        .map(i => {
          const plan = L.plan(i.planId);
          const extra = demoClaimedDays[i.id] ?? 0;
          const daysCredited = Math.min(i.duration, extra);
          const completed = i.status === "completed" || daysCredited >= i.duration;
          return {
            id: i.id,
            planName: plan?.name ?? "—",
            planIcon: plan?.icon ?? "zap",
            planImageUrl: plan?.imageUrl ?? null,
            amount: i.amount,
            daily: i.daily,
            duration: i.duration,
            daysCredited,
            start: i.start,
            status: completed ? "completed" : i.status,
            canClaim: i.status === "active" && !completed && extra === 0,
            nextClaimAt: extra > 0 && !completed ? nextIstMidnightIso(nowMs) : null,
          };
        });

  const hasPendingTimer = rows.some(r => r.status === "active" && !r.canClaim && Boolean(r.nextClaimAt));
  useEffect(() => {
    if (!hasPendingTimer) return undefined;
    const id = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(id);
  }, [hasPendingTimer]);

  const claimDay = async (inv: DisplayInvestment) => {
    if (claimingId) return;
    if (!real) {
      setDemoClaimedDays(prev => ({ ...prev, [inv.id]: (prev[inv.id] ?? 0) + 1 }));
      toast.success(`Claimed ${inr(inv.daily)} (demo)`);
      return;
    }

    setClaimingId(inv.id);
    try {
      const res = await api.post<{ investment: ApiInvestment; wallet: ApiWallet; claimedAmount: number; day: number }>(
        `/me/investments/${inv.id}/claim`,
      );
      qc.setQueryData<{ investments: ApiInvestment[] }>(["me-investments"], prev =>
        prev
          ? {
              ...prev,
              investments: prev.investments.map(item => (item.id === inv.id ? res.investment : item)),
            }
          : prev,
      );
      invalidateMoneyQueries(qc);
      void qc.invalidateQueries({ queryKey: ["me-investments"] });
      toast.success(`Claimed ${inr(res.claimedAmount)} (Day ${res.day}/${res.investment.duration})`);
    } catch (er) {
      toast.error(errMessage(er, "Could not claim daily income right now."));
      void q.refetch();
    } finally {
      setClaimingId(null);
    }
  };

  return (
    <MobileShell>
      <header className="pb-green-header">
        <PageBar title="My Investments" backTo="/me" />
      </header>
      <main className="pb-content space-y-2.5">
        {real && q.isLoading ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p>
        ) : rows.length ? (
          rows.map(i => {
            const countdown = formatClaimCountdown(i.nextClaimAt, nowMs);
            const isCompleted = i.status === "completed" || i.daysCredited >= i.duration;
            const ready = i.status === "active" && !isCompleted && (i.canClaim || (Boolean(i.nextClaimAt) && countdown === null));
            const busy = claimingId === i.id;
            const productImg = resolvePlanImage(i.planImageUrl, i.planIcon);

            return (
              <div key={i.id} className="rounded-2xl bg-card p-4 shadow-card">
                <div className="flex items-center gap-3">
                  <img
                    src={productImg}
                    alt={i.planName}
                    className="h-14 w-14 shrink-0 rounded-xl border bg-muted/20 object-contain p-1"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate font-bold">{i.planName}</p>
                      <Status s={i.status} />
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <p className="text-muted-foreground">Amount</p>
                        <p className="font-semibold">{inr(i.amount)}</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Daily</p>
                        <p className="font-semibold text-success">{inr(i.daily)}</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Claimed</p>
                        <p className="font-semibold">
                          {i.daysCredited}/{i.duration} days
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                  <p className="text-[11px] text-muted-foreground">
                    {i.id} · Started {fmtDate(i.start)}
                  </p>

                  {isCompleted ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-success">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      All {i.duration} days claimed
                    </span>
                  ) : i.status !== "active" ? null : ready ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={Boolean(claimingId)}
                      onClick={() => void claimDay(i)}
                      className="h-9 rounded-full bg-gradient-to-r from-[#FF101B] to-[#A90016] px-4 text-xs font-bold text-white shadow-sm hover:opacity-95"
                    >
                      {busy ? (
                        <>
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          Claiming…
                        </>
                      ) : (
                        <>
                          <Gift className="mr-1.5 h-3.5 w-3.5" />
                          Claim {inr(i.daily)}
                        </>
                      )}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled
                      className="h-9 rounded-full px-3.5 text-xs font-semibold"
                    >
                      <Clock className="mr-1.5 h-3.5 w-3.5" />
                      {countdown ? `Resets at 24:00 (${countdown})` : "Resets at 24:00"}
                    </Button>
                  )}
                </div>
              </div>
            );
          })
        ) : (
          <div className="rounded-2xl bg-card p-6 text-center shadow-card">
            <p className="text-sm text-muted-foreground">No investments yet.</p>
            <Button asChild className="mt-3 rounded-full">
              <Link to="/plans">Browse Plans</Link>
            </Button>
          </div>
        )}
      </main>
    </MobileShell>
  );
}
