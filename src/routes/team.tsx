import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarCheck2, CheckCircle2, Coins, Copy, Trophy, Users, UserCheck } from "lucide-react";
import { useMemo } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import teamImg from "@/assets/powerbank-team.webp.asset.json";
import giftImg from "@/assets/powerbank-gift.webp.asset.json";
import { PageBar, MobileShell, meta } from "@/components/pb/shell";
import { Status } from "@/components/panel/ui";
import {
  ApiError,
  api,
  apiConfigured,
  errMessage,
  type ApiReferrals,
  type ApiUserPlanReferral,
  type ApiUserPlanReferralSummary,
} from "@/lib/api";
import { inr, user } from "@/lib/demo-data";
import {
  fmtDate,
  useOptionalDemo,
  type DemoPlan,
  type DemoPlanReferralAward,
  type DemoUser,
} from "@/lib/demo-store";
import {
  computeCycleSlot,
  emptyPlanReferralConfig,
  istDateString,
  referralOrdinalLabel,
} from "@/lib/plan-referral-rewards";

export const Route = createFileRoute("/team")({
  head: () =>
    meta(
      "My Team",
      "Track your Fruitgo team and earn daily level B, C, and D referral commissions.",
    ),
  component: Team,
});

const benefits = [
  "Level B (Direct): 8% daily commission on their plan earnings",
  "Level C: 4% daily commission on indirect team earnings",
  "Level D: 2% daily commission on third-level team earnings",
  "All commissions credit automatically to your withdrawable wallet",
];

function emptyUserPlanReferralSummary(): ApiUserPlanReferralSummary {
  return {
    todayDate: istDateString(),
    todayEligibleReferrals: 0,
    todayCompletedCycles: 0,
    todayEarnings: 0,
    totalEligibleReferrals: 0,
    totalCompletedCycles: 0,
    totalEarnings: 0,
  };
}

function resolveDemoUser(users: DemoUser[], currentUserId: string | null): DemoUser | undefined {
  const targetId = currentUserId ?? "PB123456";
  return users.find((u) => u.id === targetId) ?? users.find((u) => u.id === "PB123456");
}

function buildDemoUserPlanReferrals(
  plans: DemoPlan[],
  awards: DemoPlanReferralAward[],
  userId: string,
): { summary: ApiUserPlanReferralSummary; planReferrals: ApiUserPlanReferral[] } {
  const todayDate = istDateString();
  const summary = emptyUserPlanReferralSummary();
  summary.todayDate = todayDate;
  const planReferrals: ApiUserPlanReferral[] = [];

  for (const plan of plans) {
    const cfg = plan.referralRewards ?? emptyPlanReferralConfig();
    const planAwards = awards.filter((a) => a.referrerId === userId && a.planId === plan.id);
    const todayAwards = planAwards.filter((a) => a.rewardDate === todayDate);
    const todayEligible = todayAwards.length;
    const todaySlot = computeCycleSlot(todayEligible);
    const todayEarnings = Number(
      todayAwards.reduce((sum, a) => sum + a.rewardAmount, 0).toFixed(2),
    );

    const countByDate = new Map<string, number>();
    for (const award of planAwards) {
      countByDate.set(award.rewardDate, (countByDate.get(award.rewardDate) ?? 0) + 1);
    }
    let totalCompletedCycles = 0;
    for (const count of countByDate.values()) {
      totalCompletedCycles += computeCycleSlot(count).completedCycles;
    }

    const totalEligible = planAwards.length;
    const totalEarnings = Number(planAwards.reduce((sum, a) => sum + a.rewardAmount, 0).toFixed(2));

    summary.todayEligibleReferrals += todayEligible;
    summary.todayCompletedCycles += todaySlot.completedCycles;
    summary.todayEarnings = Number((summary.todayEarnings + todayEarnings).toFixed(2));
    summary.totalEligibleReferrals += totalEligible;
    summary.totalCompletedCycles += totalCompletedCycles;
    summary.totalEarnings = Number((summary.totalEarnings + totalEarnings).toFixed(2));

    const isVisible =
      (plan.status === "active" && cfg.enabled) || totalEligible > 0 || totalEarnings > 0;
    if (!isVisible) continue;

    const nextReward = !cfg.enabled
      ? 0
      : todaySlot.nextPosition === 1
        ? cfg.reward1
        : todaySlot.nextPosition === 2
          ? cfg.reward2
          : cfg.reward3;

    planReferrals.push({
      planId: plan.id,
      planName: plan.name,
      planPrice: plan.price,
      enabled: cfg.enabled,
      reward1: cfg.reward1,
      reward2: cfg.reward2,
      reward3: cfg.reward3,
      todayEligibleReferrals: todayEligible,
      todayCompletedCycles: todaySlot.completedCycles,
      currentCycleCount: todaySlot.currentCycleCount,
      nextPosition: todaySlot.nextPosition,
      nextReward,
      todayEarnings,
      totalEligibleReferrals: totalEligible,
      totalCompletedCycles,
      totalEarnings,
    });
  }

  return { summary, planReferrals };
}

function formatInviteBannerCopy(
  planReferrals: ApiUserPlanReferral[],
  unavailable: boolean,
): string {
  if (unavailable) return "Earn Plan & Level Referral Rewards";
  const enabledPlans = planReferrals.filter((p) => p.enabled);
  if (enabledPlans.length === 0) return "Earn Daily Level B, C & D Commissions";
  const maxReward = Math.max(...enabledPlans.flatMap((p) => [p.reward1, p.reward2, p.reward3]), 0);
  if (maxReward <= 0) return "Earn Plan Referral Rewards";
  if (enabledPlans.length === 1) {
    return `Up to ${inr(maxReward)} per referral on ${enabledPlans[0]!.planName}`;
  }
  return `Up to ${inr(maxReward)} per referral across ${enabledPlans.length} plans`;
}

function PlanReferralCard({ item }: { item: ApiUserPlanReferral }) {
  const tiers = [
    { pos: 1 as const, label: "1st", amount: item.reward1 },
    { pos: 2 as const, label: "2nd", amount: item.reward2 },
    { pos: 3 as const, label: "3rd", amount: item.reward3 },
  ];
  const progressPct = Math.min(100, Math.round((item.currentCycleCount / 3) * 100));

  return (
    <article className="rounded-2xl border bg-card p-3.5 shadow-card">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-bold text-foreground">{item.planName}</h3>
          <p className="text-xs text-muted-foreground">{`Plan Price: ${inr(item.planPrice)}`}</p>
        </div>
        {item.enabled ? (
          <span className="inline-flex shrink-0 items-center rounded-full bg-primary/12 px-2.5 py-1 text-[11px] font-bold text-primary-deep">
            {`Next: ${referralOrdinalLabel(item.nextPosition)} = ${inr(item.nextReward)}`}
          </span>
        ) : (
          <span className="inline-flex shrink-0 items-center rounded-full bg-muted px-2.5 py-1 text-[11px] font-semibold text-muted-foreground">
            Paused
          </span>
        )}
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {tiers.map((tier) => {
          const isNext = item.enabled && item.nextPosition === tier.pos;
          const isDone = tier.pos <= item.currentCycleCount;
          return (
            <div
              key={tier.pos}
              data-next={isNext ? "true" : undefined}
              className={
                isNext
                  ? "rounded-xl border border-primary bg-primary/10 px-2 py-2 text-center ring-2 ring-primary/30"
                  : isDone
                    ? "rounded-xl border border-success/40 bg-success/10 px-2 py-2 text-center"
                    : "rounded-xl border border-border/70 bg-muted/40 px-2 py-2 text-center"
              }
            >
              <p className="text-[11px] font-semibold text-muted-foreground">{tier.label}</p>
              <p
                className={
                  isNext
                    ? "mt-0.5 text-sm font-extrabold text-primary-deep"
                    : "mt-0.5 text-sm font-bold text-foreground"
                }
              >
                {inr(tier.amount)}
              </p>
              {isNext && (
                <span className="mt-0.5 inline-block rounded-full bg-primary px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-primary-foreground">
                  Up Next
                </span>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-3 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs">
          <span className="font-semibold text-foreground">{`${item.currentCycleCount}/3 today`}</span>
          <span className="font-medium text-muted-foreground">
            {`Today ${inr(item.todayEarnings)} · Total ${inr(item.totalEarnings)}`}
          </span>
        </div>
        <Progress
          value={progressPct}
          aria-label={`${item.planName} daily cycle progress`}
          className="h-2"
        />
        <p className="text-[11px] text-muted-foreground">
          {`Completed cycles: ${item.todayCompletedCycles} today · ${item.totalCompletedCycles} total`}
        </p>
      </div>
    </article>
  );
}

export function Team() {
  const real = apiConfigured();
  const demo = useOptionalDemo();
  const q = useQuery({
    queryKey: ["me-referrals"],
    queryFn: () => api.get<ApiReferrals>("/me/referrals"),
    enabled: real,
    retry: false,
    staleTime: 30_000,
  });
  const unauth = real && q.isError && q.error instanceof ApiError && q.error.status === 401;
  const apiError = real && q.isError && !unauth;

  const demoData = useMemo(() => {
    if (real || !demo) return null;
    const demoUsers = demo.users ?? [];
    const demoUser = resolveDemoUser(demoUsers, demo.currentUserId ?? null);
    const demoInviteCode = demoUser?.inviteCode ?? user.inviteCode;
    const demoAwards = demo.planReferralAwards ?? [];
    const demoRefs = demoUser
      ? demoUsers
          .filter((u) => u.invite === demoInviteCode && u.id !== demoUser.id)
          .map((u) => ({
            id: u.id,
            name: u.name,
            status: u.status,
            joined: u.joined,
            reward: Number(
              demoAwards
                .filter((a) => a.referrerId === demoUser.id && a.referredId === u.id)
                .reduce((sum, a) => sum + a.rewardAmount, 0)
                .toFixed(2),
            ),
          }))
      : [];
    const planData = buildDemoUserPlanReferrals(
      demo.plans ?? [],
      demoAwards,
      demoUser?.id ?? "PB123456",
    );
    return {
      inviteCode: demoInviteCode,
      refs: demoRefs,
      summary: planData.summary,
      planReferrals: planData.planReferrals,
    };
  }, [real, demo]);

  const refs = real ? (q.data?.referrals ?? []) : (demoData?.refs ?? []);
  const totalTeam = real
    ? q.data?.downline
      ? Object.values(q.data.downline.stats).reduce((n, s) => n + s.total, 0)
      : refs.length
    : demoData
      ? demoData.refs.length
      : user.team;
  const activeTeam = real
    ? q.data?.downline
      ? Object.values(q.data.downline.stats).reduce((n, s) => n + s.active, 0)
      : refs.filter((r) => r.status === "active").length
    : demoData
      ? demoData.refs.filter((r) => r.status === "active").length
      : 0;
  const teamIncome = real
    ? (q.data?.teamIncome ?? q.data?.bonusEarned ?? 0)
    : (demoData?.summary.totalEarnings ?? 0);
  const inviteCode = real ? (q.data?.inviteCode ?? "—") : (demoData?.inviteCode ?? user.inviteCode);
  const hasInviteCode = !real || Boolean(q.data?.inviteCode);
  const planSummary = real
    ? (q.data?.planReferralSummary ?? emptyUserPlanReferralSummary())
    : (demoData?.summary ?? emptyUserPlanReferralSummary());
  const planReferrals = real ? (q.data?.planReferrals ?? []) : (demoData?.planReferrals ?? []);
  const bannerCopy = formatInviteBannerCopy(planReferrals, real && (q.isLoading || apiError));

  return (
    <MobileShell>
      <header className="pb-green-header !pb-0">
        <PageBar title="My Team" />
        <img
          src={teamImg.url}
          alt="Your growing team"
          className="mx-auto h-44 w-full object-contain object-bottom"
        />
        <div className="relative -mt-3 flex items-center justify-center gap-3 rounded-[18px] border border-primary bg-primary-deep px-5 py-3 shadow-card">
          <Users className="h-7 w-7" />
          <div className="text-center">
            <p className="text-sm font-semibold">My Team Members</p>
            <p className="text-3xl font-bold">{totalTeam}</p>
          </div>
        </div>
      </header>
      <main className="pb-content pt-4">
        <div className="grid grid-cols-3 gap-2">
          {[
            { l: "Total Team", v: String(totalTeam), i: Users },
            { l: "Active Team", v: String(activeTeam), i: UserCheck },
            { l: "Team Income", v: inr(teamIncome), i: Trophy },
          ].map(({ l, v, i: Icon }) => (
            <div key={l} className="pb-stat !min-h-24">
              <Icon />
              <p className="pb-stat-label">{l}</p>
              <p className="pb-stat-value">{v}</p>
            </div>
          ))}
        </div>
        {!unauth && (
          <Button asChild variant="outline" className="mt-4 w-full">
            <Link to="/team-levels">
              <Users />
              Level B, C &amp; D Members
            </Link>
          </Button>
        )}
        {unauth ? (
          <div className="mt-4 rounded-2xl bg-card p-5 text-center shadow-card">
            <p className="text-sm text-muted-foreground">
              Log in to invite friends and earn daily level B, C, and D referral commissions.
            </p>
            <Button asChild className="mt-3 rounded-full">
              <Link to="/login">Log In</Link>
            </Button>
          </div>
        ) : (
          <div className="mt-4 flex items-center gap-3 rounded-[20px] border border-lime bg-gradient-primary p-3 text-primary-foreground">
            <img src={giftImg.url} alt="" className="h-20 w-20 object-contain" />
            <div className="min-w-0">
              <h2 className="text-base font-bold leading-tight">
                Invite Your Friends
                <br />
                <span className="text-lime">{bannerCopy}</span>
              </h2>
              <Button
                variant="ghost"
                disabled={!hasInviteCode}
                onClick={() => {
                  if (!hasInviteCode) return;
                  void navigator.clipboard?.writeText(
                    `${window.location.origin}/signup?ref=${encodeURIComponent(inviteCode)}`,
                  );
                  toast.success("Referral link copied");
                }}
                className="mt-1 h-7 gap-2 px-0 text-xs text-primary-foreground hover:bg-transparent hover:text-lime"
              >
                Copy Referral Link
                <Copy />
              </Button>
            </div>
          </div>
        )}

        {!unauth && (
          <section className="pt-5" aria-label="Plan-Wise Referral Rewards">
            <h2 className="text-base font-bold">Plan-Wise Referral Rewards</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {`Daily cycle resets at 12:00 AM IST · ${planSummary.todayDate}`}
            </p>

            {(!real || (!q.isLoading && !apiError)) && (
              <div className="mt-3 grid grid-cols-3 gap-2">
                {[
                  {
                    l: "Today Eligible",
                    v: String(planSummary.todayEligibleReferrals),
                    sub: `${planSummary.totalEligibleReferrals} total`,
                    i: UserCheck,
                  },
                  {
                    l: "Completed Cycles",
                    v: String(planSummary.todayCompletedCycles),
                    sub: `${planSummary.totalCompletedCycles} total`,
                    i: CalendarCheck2,
                  },
                  {
                    l: "Plan Rewards",
                    v: inr(planSummary.totalEarnings),
                    sub: `Today ${inr(planSummary.todayEarnings)}`,
                    i: Coins,
                  },
                ].map(({ l, v, sub, i: Icon }) => (
                  <div key={l} className="pb-stat !min-h-24">
                    <Icon />
                    <p className="pb-stat-label">{l}</p>
                    <p className="pb-stat-value">{v}</p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">{sub}</p>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-3 space-y-3">
              {real && q.isLoading ? (
                <div className="rounded-2xl border bg-card p-5 text-center text-sm text-muted-foreground shadow-card">
                  Loading plan referral rewards…
                </div>
              ) : apiError ? (
                <div
                  role="alert"
                  className="rounded-2xl border bg-card p-4 text-center text-sm text-destructive shadow-card"
                >
                  <p>{errMessage(q.error)}</p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-2"
                    onClick={() => void q.refetch()}
                  >
                    Retry
                  </Button>
                </div>
              ) : planReferrals.length === 0 ? (
                <div className="rounded-2xl border bg-card p-4 text-center text-sm text-muted-foreground shadow-card">
                  Plan referral rewards are not active right now. Daily Level B, C &amp; D
                  commissions remain active.
                </div>
              ) : (
                planReferrals.map((item) => <PlanReferralCard key={item.planId} item={item} />)
              )}
            </div>
          </section>
        )}

        {refs.length > 0 && (
          <section className="pt-5">
            <h2 className="text-base font-bold">Referred Members</h2>
            <ul className="mt-3 space-y-2">
              {refs.map((r) => (
                <li
                  key={r.id}
                  className="flex items-center justify-between rounded-xl bg-card p-3 text-sm shadow-card"
                >
                  <div>
                    <p className="font-semibold">{r.name}</p>
                    <p className="text-xs text-muted-foreground">{fmtDate(r.joined)}</p>
                  </div>
                  <div className="text-right">
                    <Status s={r.status} />
                    {r.reward > 0 && (
                      <p className="mt-1 text-xs font-bold text-success">+{inr(r.reward)}</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="pt-6">
          <h2 className="text-base font-bold">Team Benefits</h2>
          <ul className="mt-4 space-y-3">
            {benefits.map((b) => (
              <li key={b} className="flex items-start gap-2 text-sm">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />
                {b}
              </li>
            ))}
          </ul>
        </section>
      </main>
    </MobileShell>
  );
}
