import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, CalendarCheck2, CheckCircle2, Coins, Layers, Plus, Share2, Ticket, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { meta } from "@/components/pb/shell";
import { Avatar, Demo, SearchBox, Section, StatCard, Status, Table, Toolbar, money, usePaged } from "@/components/panel/ui";
import {
  api,
  apiConfigured,
  errMessage,
  invalidatePlanReferralQueries,
  type ApiAdminPlanReferralAward,
  type ApiAdminPlanReferralRow,
  type ApiAdminPlanReferralsDashboard,
  type ApiAdminReferrals,
  type ApiAdminUsersPage,
  type ApiDownline,
} from "@/lib/api";
import { fmtDate, useDemo, type DemoPlan, type DemoPlanReferralAward, type DemoUser } from "@/lib/demo-store";
import { DownlineMembers } from "@/components/pb/downline-members";
import { DEMO_INVITE_CODES } from "@/lib/demo-data";
import {
  computeCycleSlot,
  emptyPlanReferralConfig,
  extractPlanReferralFieldErrors,
  istDateString,
  parseTierValue,
  PLAN_REFERRAL_MAX_INR,
  validatePlanReferralConfig,
  type PlanReferralConfig,
  type PlanReferralValidationErrors,
} from "@/lib/plan-referral-rewards";

export const Route = createFileRoute("/admin/referrals")({
  head: () => meta("Referrals Management", "Fruitgo weekly invitations, active referral performance and investment conversions."),
  component: Referrals,
});

function emptyAdminPlanReferralDashboard(): ApiAdminPlanReferralsDashboard {
  return {
    todayDate: istDateString(),
    summary: {
      todayEligibleReferrals: 0,
      todayCompletedCycles: 0,
      todayRewardEarnings: 0,
      totalEligibleReferrals: 0,
      totalCompletedCycles: 0,
      totalRewardEarnings: 0,
      enabledPlansCount: 0,
    },
    plans: [],
    recentAwards: [],
  };
}

function buildDemoPlanReferralDashboard(
  plans: DemoPlan[],
  awards: DemoPlanReferralAward[],
  users: DemoUser[],
): ApiAdminPlanReferralsDashboard {
  const todayDate = istDateString();
  const userNameById = new Map(users.map(u => [u.id, u.name]));
  const planNameById = new Map(plans.map(p => [p.id, p.name]));

  const summary = {
    todayEligibleReferrals: 0,
    todayCompletedCycles: 0,
    todayRewardEarnings: 0,
    totalEligibleReferrals: 0,
    totalCompletedCycles: 0,
    totalRewardEarnings: 0,
    enabledPlansCount: 0,
  };

  const planRows: ApiAdminPlanReferralRow[] = plans.map(plan => {
    const cfg = plan.referralRewards ?? emptyPlanReferralConfig();
    const planAwards = awards.filter(a => a.planId === plan.id);
    const todayAwards = planAwards.filter(a => a.rewardDate === todayDate);

    const todayByReferrer = new Map<string, number>();
    for (const a of todayAwards) {
      todayByReferrer.set(a.referrerId, (todayByReferrer.get(a.referrerId) ?? 0) + 1);
    }
    let todayCompletedCycles = 0;
    for (const count of todayByReferrer.values()) {
      todayCompletedCycles += computeCycleSlot(count).completedCycles;
    }

    const allByReferrerDate = new Map<string, number>();
    for (const a of planAwards) {
      const key = `${a.referrerId}::${a.rewardDate}`;
      allByReferrerDate.set(key, (allByReferrerDate.get(key) ?? 0) + 1);
    }
    let totalCompletedCycles = 0;
    for (const count of allByReferrerDate.values()) {
      totalCompletedCycles += computeCycleSlot(count).completedCycles;
    }

    const todayEligibleReferrals = todayAwards.length;
    const todayEarnings = Number(todayAwards.reduce((sum, a) => sum + a.rewardAmount, 0).toFixed(2));
    const totalEligibleReferrals = planAwards.length;
    const totalEarnings = Number(planAwards.reduce((sum, a) => sum + a.rewardAmount, 0).toFixed(2));

    if (cfg.enabled) summary.enabledPlansCount += 1;
    summary.todayEligibleReferrals += todayEligibleReferrals;
    summary.todayCompletedCycles += todayCompletedCycles;
    summary.todayRewardEarnings = Number((summary.todayRewardEarnings + todayEarnings).toFixed(2));
    summary.totalEligibleReferrals += totalEligibleReferrals;
    summary.totalCompletedCycles += totalCompletedCycles;
    summary.totalRewardEarnings = Number((summary.totalRewardEarnings + totalEarnings).toFixed(2));

    return {
      planId: plan.id,
      planName: plan.name,
      planStatus: plan.status,
      planPrice: plan.price,
      enabled: cfg.enabled,
      reward1: cfg.reward1,
      reward2: cfg.reward2,
      reward3: cfg.reward3,
      todayEligibleReferrals,
      todayCompletedCycles,
      todayEarnings,
      totalEligibleReferrals,
      totalCompletedCycles,
      totalEarnings,
    };
  });

  const recentAwards: ApiAdminPlanReferralAward[] = [...awards]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 50)
    .map(a => ({
      id: a.id,
      planId: a.planId,
      planName: planNameById.get(a.planId) ?? a.planId,
      referrerId: a.referrerId,
      referrerName: userNameById.get(a.referrerId) ?? a.referrerId,
      referredId: a.referredId,
      referredName: userNameById.get(a.referredId) ?? a.referredId,
      investmentId: a.id,
      rewardDate: a.rewardDate,
      cycleNumber: a.cycleNumber,
      positionInCycle: a.positionInCycle,
      rewardAmount: a.rewardAmount,
      createdAt: a.createdAt,
    }));

  return { todayDate, summary, plans: planRows, recentAwards };
}

const TIER_FIELDS = [
  ["reward1", "1st"],
  ["reward2", "2nd"],
  ["reward3", "3rd"],
] as const;

type PlanReferralRowEditorProps = {
  row: ApiAdminPlanReferralRow;
  variant: "table" | "card";
  real: boolean;
  onSaveDemo: (planId: string, cfg: PlanReferralConfig) => void;
  onSavedApi: () => void;
};

function PlanReferralRowEditor({ row, variant, real, onSaveDemo, onSavedApi }: PlanReferralRowEditorProps) {
  const [enabled, setEnabled] = useState(row.enabled);
  const [draft, setDraft] = useState({
    reward1: String(row.reward1),
    reward2: String(row.reward2),
    reward3: String(row.reward3),
  });
  const [fieldErrors, setFieldErrors] = useState<PlanReferralValidationErrors>({});
  const [rowError, setRowError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setEnabled(row.enabled);
    setDraft({
      reward1: String(row.reward1),
      reward2: String(row.reward2),
      reward3: String(row.reward3),
    });
    setFieldErrors({});
    setRowError("");
  }, [row.planId, row.enabled, row.reward1, row.reward2, row.reward3]);

  const onToggle = (checked: boolean) => {
    setEnabled(checked);
    setFieldErrors({});
    setRowError("");
  };

  const onTierChange = (key: "reward1" | "reward2" | "reward3", value: string) => {
    setDraft(prev => ({ ...prev, [key]: value }));
    setFieldErrors(prev => ({ ...prev, [key]: undefined }));
    setRowError("");
  };

  const handleSave = async () => {
    const cfg: PlanReferralConfig = {
      enabled,
      reward1: parseTierValue(draft.reward1),
      reward2: parseTierValue(draft.reward2),
      reward3: parseTierValue(draft.reward3),
    };
    const errs = validatePlanReferralConfig(cfg);
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      const msg = errs.reward1 ?? errs.reward2 ?? errs.reward3 ?? "Enter valid referral reward amounts";
      setRowError(msg);
      toast.error(`${row.planName}: ${msg}`);
      return;
    }
    setFieldErrors({});
    setRowError("");
    if (!real) {
      onSaveDemo(row.planId, cfg);
      toast.success(`Saved ${row.planName} referral rewards`);
      return;
    }
    setBusy(true);
    try {
      const res = await api.adminUpdatePlanReferrals(row.planId, cfg);
      if (res?.planReferral) {
        setEnabled(res.planReferral.enabled);
        setDraft({
          reward1: String(res.planReferral.reward1),
          reward2: String(res.planReferral.reward2),
          reward3: String(res.planReferral.reward3),
        });
      }
      onSavedApi();
      toast.success(`Saved ${row.planName} referral rewards`);
    } catch (er) {
      const { fieldErrors: mapped, firstError } = extractPlanReferralFieldErrors(er);
      if (Object.keys(mapped).length > 0) setFieldErrors(mapped);
      const msg = firstError || errMessage(er);
      setRowError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const hasFieldError = Boolean(fieldErrors.reward1 || fieldErrors.reward2 || fieldErrors.reward3);

  if (variant === "table") {
    return (
      <tr>
        <td className="px-3 py-3 align-top">
          <div className="font-semibold text-foreground">{row.planName}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <span>{money(row.planPrice)}</span>
            <Status s={row.planStatus} />
          </div>
        </td>
        <td className="px-3 py-3 align-top">
          <div className="flex items-center gap-2 pt-1.5">
            <Switch
              checked={enabled}
              onCheckedChange={onToggle}
              aria-label={`${row.planName} referral rewards enabled`}
            />
            <span className="text-xs text-muted-foreground">{enabled ? "On" : "Off"}</span>
          </div>
        </td>
        {TIER_FIELDS.map(([key, ordinal]) => (
          <td key={key} className="px-3 py-3 align-top">
            <Input
              type="number"
              min={enabled ? 1 : 0}
              max={PLAN_REFERRAL_MAX_INR}
              step={1}
              className="h-9 w-24 rounded-lg text-sm"
              aria-label={`${row.planName} ${ordinal} Referral`}
              value={draft[key]}
              onChange={e => onTierChange(key, e.target.value)}
            />
            {fieldErrors[key] && (
              <p role="alert" className="mt-1 max-w-[140px] text-[11px] leading-tight text-destructive">
                {fieldErrors[key]}
              </p>
            )}
          </td>
        ))}
        <td className="px-3 py-3 align-top">
          <div className="space-y-0.5 whitespace-nowrap text-xs">
            <p className="text-muted-foreground">{`Today Eligible: ${row.todayEligibleReferrals}`}</p>
            <p className="text-muted-foreground">{`Completed Cycles: ${row.todayCompletedCycles}`}</p>
            <p className="font-semibold text-primary-deep">{`Today Earnings: ${money(row.todayEarnings)}`}</p>
          </div>
        </td>
        <td className="px-3 py-3 align-top">
          <div className="space-y-0.5 whitespace-nowrap text-xs">
            <p className="text-muted-foreground">{`Total Eligible: ${row.totalEligibleReferrals}`}</p>
            <p className="text-muted-foreground">{`Total Cycles: ${row.totalCompletedCycles}`}</p>
            <p className="font-semibold text-foreground">{`Total Earnings: ${money(row.totalEarnings)}`}</p>
          </div>
        </td>
        <td className="px-3 py-3 align-top">
          <Button
            size="sm"
            className="h-9 rounded-lg"
            disabled={busy}
            aria-label={`Save ${row.planName} referral rewards`}
            onClick={() => void handleSave()}
          >
            {busy ? "Saving…" : "Save"}
          </Button>
          {rowError && !hasFieldError && (
            <p role="alert" className="mt-1 max-w-[160px] text-[11px] leading-tight text-destructive">
              {rowError}
            </p>
          )}
        </td>
      </tr>
    );
  }

  return (
    <div className="min-w-0 space-y-3 rounded-xl border bg-card p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold text-foreground">{row.planName}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span>{money(row.planPrice)}</span>
            <Status s={row.planStatus} />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">{enabled ? "On" : "Off"}</span>
          <Switch
            checked={enabled}
            onCheckedChange={onToggle}
            aria-label={`${row.planName} referral rewards enabled`}
          />
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {TIER_FIELDS.map(([key, ordinal]) => (
          <div key={key} className="min-w-0">
            <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
              {`${ordinal} (₹)`}
            </label>
            <Input
              type="number"
              min={enabled ? 1 : 0}
              max={PLAN_REFERRAL_MAX_INR}
              step={1}
              className="h-9 w-full min-w-0 rounded-lg px-2 text-sm"
              aria-label={`${row.planName} ${ordinal} Referral`}
              value={draft[key]}
              onChange={e => onTierChange(key, e.target.value)}
            />
            {fieldErrors[key] && (
              <p role="alert" className="mt-1 text-[11px] leading-tight text-destructive">
                {fieldErrors[key]}
              </p>
            )}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-muted/40 p-2.5 text-xs">
        <p className="text-muted-foreground">{`Today Eligible: ${row.todayEligibleReferrals}`}</p>
        <p className="text-muted-foreground">{`Completed Cycles: ${row.todayCompletedCycles}`}</p>
        <p className="font-semibold text-primary-deep">{`Today Earnings: ${money(row.todayEarnings)}`}</p>
        <p className="font-semibold text-foreground">{`Total Earnings: ${money(row.totalEarnings)}`}</p>
      </div>

      {rowError && !hasFieldError && (
        <p role="alert" className="text-xs font-medium text-destructive">
          {rowError}
        </p>
      )}

      <Button
        size="sm"
        className="h-9 w-full rounded-lg"
        disabled={busy}
        aria-label={`Save ${row.planName} referral rewards`}
        onClick={() => void handleSave()}
      >
        {busy ? "Saving…" : "Save"}
      </Button>
    </div>
  );
}

export function Referrals() {
  const d = useDemo(); const qc = useQueryClient();
  const real = apiConfigured();
  const [q, setQ] = useState(""); const [dq, setDq] = useState("");
  const [memberSearch, setMemberSearch] = useState(""); const [selectedUser, setSelectedUser] = useState("");
  const usersQ = useQuery({ queryKey: ["admin-downline-search", memberSearch], queryFn: () => api.get<ApiAdminUsersPage>(`/admin/users?q=${encodeURIComponent(memberSearch)}&perPage=20`), enabled: real, staleTime: 15_000 });
  const downlineQ = useQuery({ queryKey: ["admin-downline", selectedUser], queryFn: () => api.get<{ user: { id: string; name: string }; downline: ApiDownline }>(`/admin/users/${encodeURIComponent(selectedUser)}/downline`), enabled: real && !!selectedUser, staleTime: 0, retry: false });
  const [newCode, setNewCode] = useState(""); const [maxUses, setMaxUses] = useState(""); const [busy, setBusy] = useState(false);

  useEffect(() => { const t = setTimeout(() => setDq(q), 250); return () => clearTimeout(t); }, [q]);
  const apiQ = useQuery({ queryKey: ["admin-referrals", dq], queryFn: () => api.get<ApiAdminReferrals>(`/admin/referrals?q=${encodeURIComponent(dq.trim())}`), enabled: real, staleTime: 20_000 });

  const demoReferred = (d.users ?? []).filter(u => u.invite).reverse();
  const owner = (code: string) => (d.users ?? []).find(u => u.inviteCode === code)?.name ?? "Fruitgo (system)";
  const demoCodes = DEMO_INVITE_CODES.map(c => ({ id: c, code: c, owner: owner(c), uses: (d.users ?? []).filter(u => u.invite === c).length, maxUses: null as number | null, status: "active" as const }));
  const demoRows = demoReferred
    .filter(u => [u.name, u.invite ?? ""].some(x => x.toLowerCase().includes(q.toLowerCase())))
    .map(u => ({
      userId: u.id,
      userName: u.name,
      code: u.invite ?? "",
      referredBy: owner(u.invite ?? ""),
      joined: u.joined,
      status: u.status,
      reward: (d.planReferralAwards ?? []).find(a => a.referredId === u.id)?.rewardAmount ?? 0,
    }));

  const demoPlanRefDashboard = useMemo(
    () => buildDemoPlanReferralDashboard(d.plans ?? [], d.planReferralAwards ?? [], d.users ?? []),
    [d.plans, d.planReferralAwards, d.users],
  );
  const planRefDashboard = real
    ? (apiQ.data?.planReferralRewards ?? emptyAdminPlanReferralDashboard())
    : demoPlanRefDashboard;

  const codes = real ? (apiQ.data?.codes ?? []) : demoCodes;
  const rows = real ? (apiQ.data?.referrals ?? []) : demoRows;
  const top = real ? (apiQ.data?.topReferrers ?? []) : [...demoCodes].sort((a, b) => b.uses - a.uses);
  const { slice, pager } = usePaged(rows);

  const createCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = newCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{3,20}$/.test(code)) { toast.error("Code must be 3–20 letters or numbers"); return; }
    setBusy(true);
    try {
      await api.post("/admin/invitation-codes", { code, ...(maxUses.trim() ? { maxUses: Number(maxUses) } : {}) });
      setNewCode(""); setMaxUses("");
      void qc.invalidateQueries({ queryKey: ["admin-referrals"] });
      toast.success(`Created code ${code}`);
    } catch (er) { toast.error(errMessage(er)); }
    finally { setBusy(false); }
  };

  const toggleCode = async (id: string, cur: "active" | "disabled") => {
    try {
      await api.put(`/admin/invitation-codes/${id}`, { status: cur === "active" ? "disabled" : "active" });
      void qc.invalidateQueries({ queryKey: ["admin-referrals"] });
      toast.success("Code status updated");
    } catch (er) { toast.error(errMessage(er)); }
  };

  const totalCount = real ? (apiQ.data?.stats.total ?? 0) : demoReferred.length;
  const activeCount = real ? (apiQ.data?.stats.active ?? 0) : demoReferred.filter(u => u.status === "active").length;

  return <>
    {real && <Section title="This Week’s Referral Performance" icon={Users}>
      <Toolbar><p className="text-sm text-muted-foreground">{apiQ.data?.weekly?.label ?? "Monday–Sunday · IST"}</p><SearchBox value={q} onChange={setQ} placeholder="Search user, ID or code" /></Toolbar>
      {apiQ.isLoading && <p className="py-6 text-center text-sm text-muted-foreground">Loading weekly referrals…</p>}
      {apiQ.isError && <p role="alert" className="py-4 text-destructive">{errMessage(apiQ.error)}</p>}
      {apiQ.data?.weekly && <Table empty={!apiQ.data.weekly.users.length} head={["User", "Invited This Week", "Active Now", "Invested"]}>{apiQ.data.weekly.users.map(u => <tr key={u.id}><td className="px-3 py-3"><span className="flex items-center gap-2"><Avatar name={u.name} size="h-7 w-7" /><span>{u.name}<span className="block text-xs text-muted-foreground">{u.id}</span></span></span></td><td className="px-3 font-semibold">{u.invited}</td><td className="px-3 font-semibold text-primary">{u.active}</td><td className="px-3 font-semibold">{u.invested}</td></tr>)}</Table>}
      {apiQ.data && !apiQ.data.weekly && <p className="py-4 text-sm text-muted-foreground">Weekly performance is unavailable until the updated API is uploaded.</p>}
      <p className="mt-3 text-xs text-muted-foreground">Direct invites this week · Active: an unexpired purchased plan · Invested: at least one purchased plan, including completed plans</p>
    </Section>}
    {real && <Section title="User Downline Performance" icon={Users}>
      <div className="mb-4 grid gap-3 sm:grid-cols-2"><Input aria-label="Search downline owner" placeholder="Search user name, mobile or ID" value={memberSearch} onChange={e => setMemberSearch(e.target.value)} /><select aria-label="Select downline owner" className="h-10 w-full rounded-md border bg-card px-3 text-sm" value={selectedUser} onChange={e => setSelectedUser(e.target.value)}><option value="">Select a user</option>{selectedUser && !usersQ.data?.items.some(u => u.id === selectedUser) && <option value={selectedUser}>{downlineQ.data?.user.name ?? selectedUser}</option>}{usersQ.data?.items.map(u => <option key={u.id} value={u.id}>{u.name} · {u.id}</option>)}</select></div>
      {usersQ.isError && <p role="alert" className="text-sm text-destructive">{errMessage(usersQ.error)}</p>}
      {downlineQ.isLoading && <p className="py-6 text-center">Loading downline…</p>}
      {downlineQ.isError && <p role="alert" className="py-6 text-destructive">{errMessage(downlineQ.error)}</p>}
      {downlineQ.data && <><h3 className="mb-3 font-semibold">{downlineQ.data.user.name} · Downline</h3><DownlineMembers key={selectedUser} data={downlineQ.data.downline} /></>}
    </Section>}

    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard icon={Share2} label={real ? "Total Referrals" : "Total Demo Referrals"} value={totalCount} />
      <StatCard icon={Users} label="Active Referrals" value={activeCount} />
      <StatCard icon={Ticket} color="bg-sky/12 text-sky" label="Referral Codes" value={real ? (apiQ.data?.stats.codes ?? 0) : codes.length} />
      <StatCard icon={Layers} color="bg-gold/20 text-gold" label="Reward-Enabled Plans" value={real ? planRefDashboard.summary.enabledPlansCount : <>{planRefDashboard.summary.enabledPlansCount}<Demo /></>} />
    </div>

    {(!real || (!apiQ.isLoading && !apiQ.isError)) && (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Users} label="Today's Eligible Referrals" value={planRefDashboard.summary.todayEligibleReferrals} />
        <StatCard icon={CheckCircle2} color="bg-sky/12 text-sky" label="Today's Completed Cycles" value={planRefDashboard.summary.todayCompletedCycles} />
        <StatCard icon={Coins} color="bg-success/15 text-success" label="Today's Reward Payouts" value={money(planRefDashboard.summary.todayRewardEarnings)} />
        <StatCard icon={Award} color="bg-gold/20 text-gold" label="Total Plan Referral Earnings" value={money(planRefDashboard.summary.totalRewardEarnings)} />
      </div>
    )}

    <Section
      title="Plan-Wise Referral Reward Configuration & Breakdown"
      icon={CalendarCheck2}
      action={<span className="text-xs font-medium text-muted-foreground">{`IST Date: ${planRefDashboard.todayDate}`}</span>}
    >
      {real && apiQ.isLoading && <p className="py-6 text-center text-sm text-muted-foreground">Loading plan referral rewards…</p>}
      {real && apiQ.isError && <p role="alert" className="py-4 text-sm text-destructive">{errMessage(apiQ.error)}</p>}
      {(!real || (!apiQ.isLoading && !apiQ.isError)) && (
        <>
          {!planRefDashboard.plans.length ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No active or configured plans found.</p>
          ) : (
            <>
              <div className="hidden w-full max-w-full overflow-x-auto rounded-xl border md:block">
                <table className="hidden w-full min-w-[880px] text-left text-sm md:table">
                  <thead className="bg-secondary/60 text-xs font-semibold text-foreground">
                    <tr>
                      <th className="whitespace-nowrap px-3 py-3">Plan</th>
                      <th className="whitespace-nowrap px-3 py-3">Status</th>
                      <th className="whitespace-nowrap px-3 py-3">1st (₹)</th>
                      <th className="whitespace-nowrap px-3 py-3">2nd (₹)</th>
                      <th className="whitespace-nowrap px-3 py-3">3rd (₹)</th>
                      <th className="whitespace-nowrap px-3 py-3">Today Breakdown</th>
                      <th className="whitespace-nowrap px-3 py-3">All-Time Breakdown</th>
                      <th className="whitespace-nowrap px-3 py-3">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {planRefDashboard.plans.map(row => (
                      <PlanReferralRowEditor
                        key={`tbl-${row.planId}`}
                        row={row}
                        variant="table"
                        real={real}
                        onSaveDemo={d.updatePlanReferralConfig}
                        onSavedApi={() => invalidatePlanReferralQueries(qc)}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="space-y-3 md:hidden">
                {planRefDashboard.plans.map(row => (
                  <PlanReferralRowEditor
                    key={`card-${row.planId}`}
                    row={row}
                    variant="card"
                    real={real}
                    onSaveDemo={d.updatePlanReferralConfig}
                    onSavedApi={() => invalidatePlanReferralQueries(qc)}
                  />
                ))}
              </div>
            </>
          )}
        </>
      )}
    </Section>

    <Section title="Recent Plan Referral Awards" icon={Award}>
      {real && apiQ.isLoading && <p className="py-6 text-center text-sm text-muted-foreground">Loading recent awards…</p>}
      {real && apiQ.isError && <p role="alert" className="py-4 text-sm text-destructive">{errMessage(apiQ.error)}</p>}
      {(!real || (!apiQ.isLoading && !apiQ.isError)) && (
        <Table
          empty={!planRefDashboard.recentAwards.length}
          head={["Date & Time", "Referrer", "Invited User", "Plan", "Cycle / Slot", "Reward Credited"]}
        >
          {planRefDashboard.recentAwards.map(a => (
            <tr key={a.id}>
              <td className="px-3 py-2.5 whitespace-nowrap">
                <div className="font-medium">{a.rewardDate}</div>
                <div className="text-xs text-muted-foreground">{a.createdAt ? fmtDate(a.createdAt, true) : "—"}</div>
              </td>
              <td className="px-3 py-2.5">
                <span className="font-medium">{a.referrerName}</span>
                <span className="block text-xs text-muted-foreground">{a.referrerId}</span>
              </td>
              <td className="px-3 py-2.5">
                <span className="font-medium">{a.referredName}</span>
                <span className="block text-xs text-muted-foreground">{a.referredId}</span>
              </td>
              <td className="px-3 py-2.5 font-medium">{a.planName}</td>
              <td className="px-3 py-2.5">
                <span className="inline-flex whitespace-nowrap rounded-full bg-primary/12 px-2.5 py-0.5 text-xs font-semibold text-primary-deep">
                  {`Cycle #${a.cycleNumber} · ${a.positionInCycle}/3`}
                </span>
              </td>
              <td className="px-3 py-2.5 font-bold text-primary-deep">{money(a.rewardAmount)}</td>
            </tr>
          ))}
        </Table>
      )}
    </Section>

    <div className="grid gap-4 xl:grid-cols-3">
      <Section title="Referral Codes" icon={Ticket}>
        {real && <form className="mb-3 flex flex-wrap gap-2 sm:flex-nowrap" onSubmit={e => void createCode(e)}>
          <Input className="min-w-0 flex-1" value={newCode} maxLength={20} onChange={e => setNewCode(e.target.value.toUpperCase())} placeholder="NEWCODE" aria-label="New code" />
          <Input className="w-20 sm:w-24" type="number" min={1} value={maxUses} onChange={e => setMaxUses(e.target.value)} placeholder="Max" aria-label="Max uses" />
          <Button size="icon" className="shrink-0" type="submit" disabled={busy} aria-label="Create code"><Plus /></Button>
        </form>}
        <ul className="max-h-96 space-y-2 overflow-y-auto">{codes.map(x => <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3"><div className="min-w-0"><p className="font-mono font-bold text-primary-deep">{x.code}</p><p className="text-xs text-muted-foreground">{x.owner}{x.maxUses ? ` · max ${x.maxUses}` : ""}</p></div><div className="flex shrink-0 items-center gap-2"><span className="text-sm font-semibold">{x.uses} uses</span>{real && <Button size="sm" variant="outline" onClick={() => void toggleCode(x.id, x.status)}>{x.status === "active" ? "Disable" : "Enable"}</Button>}</div></li>)}</ul>
      </Section>
      <Section className="xl:col-span-2" title="Referral History" icon={Share2}><Toolbar><SearchBox value={q} onChange={setQ} placeholder="Search user or code" /></Toolbar>
        {real && apiQ.isLoading && <p className="py-6 text-center text-sm text-muted-foreground">Loading referrals…</p>}
        {(!real || !apiQ.isLoading) && <><Table empty={!rows.length} head={["User","Code Used","Referred By","Joined","Status","Reward"]}>{slice.map(u => <tr key={u.userId}><td className="px-3 py-2"><span className="flex items-center gap-2"><Avatar name={u.userName} size="h-7 w-7" />{u.userName}</span></td><td className="px-3 font-mono">{u.code}</td><td className="px-3">{u.referredBy}</td><td className="px-3">{fmtDate(u.joined)}</td><td className="px-3"><Status s={u.status} /></td><td className="px-3">{(u.reward ?? 0) > 0 ? <span className="font-semibold text-primary-deep">{money(u.reward ?? 0)}</span> : <span className="text-xs text-muted-foreground">₹0.00</span>}</td></tr>)}</Table>{pager}</>}
      </Section>
    </div>
    <Section title="Top Referrers" icon={Award}><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{top.map((x, i) => <div key={x.id} className="flex items-center gap-3 rounded-xl border p-3"><span className="text-2xl font-extrabold text-primary">#{i + 1}</span><Avatar name={x.owner} /><div><p className="text-sm font-semibold">{x.owner}</p><p className="text-xs text-muted-foreground">{x.uses} referrals · {x.code}</p></div></div>)}</div><p className="mt-3 text-xs text-muted-foreground">{real ? "Ranked by referred signups per invitation code. Plan-wise first-purchase referral rewards credit automatically to withdrawable wallets." : "Sample referrer rankings computed from prototype invitation records."}</p></Section>
  </>;
}
