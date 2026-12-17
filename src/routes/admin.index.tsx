import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Activity, ArrowDownLeft, ArrowUpRight, BarChart3, CalendarDays, Clock, FileText, Users, Wallet, WalletCards, TrendingUp } from "lucide-react";
import { useMemo, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import growth from "@/assets/powerbank-deposit.webp.asset.json";
import { meta } from "@/components/pb/shell";
import { Avatar, ChartPills, Demo, Section, StatCard, Status, Table, money } from "@/components/panel/ui";
import { api, apiConfigured, errMessage, type ApiAdminOverview } from "@/lib/api";
import {
  DAY_CHART_RANGES,
  buildDemoRevenueSeries,
  buildDemoUserGrowthSeries,
  formatCompactInr,
  formatDayTick,
  formatDayTooltip,
  resolveDemoChartAnchor,
  sliceDaySeries,
  type DayRange,
} from "@/lib/admin-charts";
import { fmtDate, useDemo, useLookups } from "@/lib/demo-store";

export const Route = createFileRoute("/admin/")({ head: () => meta("Admin Overview", "Platform summary of users, activity and metrics."), component: Overview });

const DAY_RANGE_OPTS: readonly DayRange[] = ["7D", "30D", "90D", "1Y"];

export function Overview() {
  const d = useDemo(); const L = useLookups();
  const real = apiConfigured();
  const ov = useQuery({ queryKey: ["admin-overview"], queryFn: () => api.get<ApiAdminOverview>("/admin/overview"), enabled: real, staleTime: 30_000 });
  const [rr, setRr] = useState<DayRange>("30D");
  const [ug, setUg] = useState<DayRange>("30D");

  const demoDeposits = d.requests.filter(r => r.kind === "deposit" && r.status === "approved").reduce((a, r) => a + r.amount, 0) + 2470000;
  const demoWithdrawals = d.requests.filter(r => r.kind === "withdrawal" && r.status === "approved").reduce((a, r) => a + r.amount, 0) + 835000;
  const deposits = real ? (ov.data?.totalDeposited ?? 0) : demoDeposits;
  const withdrawals = real ? (ov.data?.totalWithdrawn ?? 0) : demoWithdrawals;
  const totalUsers = real ? (ov.data?.users.total ?? 0) : 12816 + d.users.length;
  const activeInv = real ? (ov.data?.activeInvestments ?? 0) : (3200 + d.investments.filter(i => i.status === "active").length);

  const demoNow = useMemo(
    () => resolveDemoChartAnchor([...d.requests.map(r => r.date), ...d.users.map(u => u.joined)]),
    [d.requests, d.users],
  );
  const fullDemoRevenue = useMemo(() => buildDemoRevenueSeries(d.requests, 365, demoNow), [d.requests, demoNow]);
  const fullDemoUsers = useMemo(() => buildDemoUserGrowthSeries(d.users, 365, demoNow), [d.users, demoNow]);

  const revenue = useMemo(
    () => sliceDaySeries(real ? (ov.data?.revenueSeries ?? []) : fullDemoRevenue, rr),
    [real, ov.data?.revenueSeries, fullDemoRevenue, rr],
  );
  const users = useMemo(
    () => sliceDaySeries(real ? (ov.data?.userGrowthSeries ?? []) : fullDemoUsers, ug),
    [real, ov.data?.userGrowthSeries, fullDemoUsers, ug],
  );

  const revPeriodTotal = useMemo(() => revenue.reduce((s, p) => s + p.v, 0), [revenue]);
  const ugPeriodTotal = useMemo(() => users.reduce((s, p) => s + p.v, 0), [users]);
  const hasRevenue = revenue.some(x => x.v > 0);
  const hasUsers = users.some(x => x.v > 0);

  const recentTx = real
    ? (ov.data?.recentTransactions ?? []).map(t => ({ id: t.id, userName: t.userName, type: t.type, amount: t.amount, status: t.status, date: t.date }))
    : d.transactions.slice(0, 5).map(t => ({ id: t.id, userName: L.user(t.userId)?.name ?? "?", type: t.type, amount: t.amount, status: t.status, date: t.date }));

  const pending = real
    ? (ov.data?.pendingRequests ?? []).map(r => ({ id: r.id, kind: "Withdrawal Request", userName: r.userName, amount: r.amount, date: r.date }))
    : d.requests.filter(r => r.status === "pending").slice(0, 3).map(r => ({ id: r.id, kind: `${r.kind} Request`, userName: L.user(r.userId)?.name ?? "?", amount: r.amount, date: r.date }));

  return <>
    <div className="relative overflow-hidden rounded-2xl bg-banner-gradient p-4 text-primary-foreground shadow-soft sm:p-6">
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 sm:gap-4"><div className="min-w-0"><h2 className="text-xl font-extrabold sm:text-2xl md:text-3xl">Good Morning, Admin 👋</h2><p className="mt-1 text-sm text-primary-foreground/90 sm:text-base">{real ? "Live MySQL users, MXPay deposits, payouts, investments and activity logs." : "Here's what's happening with your Fruitgo platform today."}</p></div>
        <div className="flex items-center gap-3 md:mr-40"><CalendarDays className="h-7 w-7 shrink-0 sm:h-8 sm:w-8" /><div><p className="font-bold">{new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</p><p className="text-xs text-primary-foreground/80 sm:text-sm">{new Date().toLocaleDateString("en-IN", { weekday: "long" })}</p></div></div></div>
      <img src={growth.url} alt="" className="absolute -bottom-4 right-2 hidden h-36 md:block" />
    </div>
    {real && ov.data?.withdrawalStatistics && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><StatCard icon={Clock} label="Pending Withdrawal Approval" value={ov.data.withdrawalStatistics.counts.PENDING_ADMIN_APPROVAL ?? 0} /><StatCard icon={WalletCards} label="Processing Bank Payouts" value={ov.data.withdrawalStatistics.counts.PROCESSING ?? 0} /><StatCard icon={Wallet} label="Withdrawal Fees Earned" value={money(ov.data.withdrawalStatistics.totals.feesEarned)} /><StatCard icon={ArrowUpRight} label="Withdrawal Refunds" value={money(ov.data.withdrawalStatistics.totals.amountRefunded)} /></div>}
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard icon={Users} label="Total Users" value={totalUsers.toLocaleString("en-IN")} spark={[3, 4, 3, 5, 6, 5, 8]} />
      <StatCard icon={Wallet} label="Total Deposits" value={<>{money(deposits)}<Demo /></>} {...(real ? {} : { trend: "+8.4%" })} spark={[4, 3, 5, 4, 6, 7, 7]} />
      <StatCard icon={WalletCards} color="bg-violet/12 text-violet" label="Total Withdrawals" value={<>{money(withdrawals)}<Demo /></>} {...(real ? {} : { trend: "+5.2%" })} spark={[2, 3, 3, 4, 3, 5, 6]} />
      <StatCard icon={TrendingUp} label="Active Investments" value={activeInv.toLocaleString("en-IN")} spark={[2, 4, 5, 5, 7, 8, 9]} />
    </div>
    <div className="grid gap-4 xl:grid-cols-3">
      <Section title="Platform Revenue" icon={BarChart3} action={<ChartPills value={rr} onChange={setRr} options={DAY_RANGE_OPTS} />}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
          <span>Day-wise confirmed deposits (IST)</span>
          {(!real || (!ov.isLoading && !ov.isError)) && <span className="font-semibold text-foreground">{DAY_CHART_RANGES[rr]}-day total: {money(revPeriodTotal)}</span>}
        </div>
        <div className="h-56 min-w-0 sm:h-60">
          {real && ov.isLoading ? <p className="pt-20 text-center text-sm text-muted-foreground">Loading overview charts…</p>
            : real && ov.isError ? <p role="alert" className="pt-20 text-center text-sm text-destructive">{errMessage(ov.error)}</p>
            : hasRevenue ? (
              <ResponsiveContainer>
                <AreaChart data={revenue}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="m" fontSize={11} minTickGap={24} tickLine={false} axisLine={false} tickFormatter={formatDayTick} />
                  <YAxis width={56} fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={formatCompactInr} />
                  <Tooltip labelFormatter={v => formatDayTooltip(String(v))} formatter={(v: number) => [money(v) + (real ? "" : " (sample)"), "Revenue"]} />
                  <Area dataKey="v" type="monotone" stroke="var(--primary)" strokeWidth={2.5} fill="var(--primary)" fillOpacity={0.14} dot={DAY_CHART_RANGES[rr] <= 30 ? { r: 3, fill: "var(--primary)" } : false} />
                </AreaChart>
              </ResponsiveContainer>
            ) : <p className="pt-20 text-center text-sm text-muted-foreground">No confirmed deposits in this period.</p>}
        </div>
      </Section>
      <Section title="User Growth" icon={Users} action={<ChartPills value={ug} onChange={setUg} options={DAY_RANGE_OPTS} />}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
          <span>Day-wise user signups (IST)</span>
          {(!real || (!ov.isLoading && !ov.isError)) && <span className="font-semibold text-foreground">{DAY_CHART_RANGES[ug]}-day signups: {ugPeriodTotal.toLocaleString("en-IN")}</span>}
        </div>
        <div className="h-56 min-w-0 sm:h-60">
          {real && ov.isLoading ? <p className="pt-20 text-center text-sm text-muted-foreground">Loading overview charts…</p>
            : real && ov.isError ? <p role="alert" className="pt-20 text-center text-sm text-destructive">{errMessage(ov.error)}</p>
            : hasUsers ? (
              <ResponsiveContainer>
                <BarChart data={users}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="m" fontSize={11} minTickGap={24} tickLine={false} axisLine={false} tickFormatter={formatDayTick} />
                  <YAxis width={40} fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip labelFormatter={v => formatDayTooltip(String(v))} formatter={(v: number) => [v, real ? "New Users" : "New Users (sample)"]} />
                  <Bar dataKey="v" name={real ? "New Users" : "New Users (sample)"} fill="var(--primary)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : <p className="pt-20 text-center text-sm text-muted-foreground">No user signups in this period.</p>}
        </div>
      </Section>
      <Section title="Recent Activity" icon={Activity} action={<Link to={real ? "/admin/settings" : "/admin/transactions"} className="text-sm font-semibold text-primary">View All →</Link>}>
        {real && ov.data ? (ov.data.recentLogs.length ? <ul className="space-y-3">{ov.data.recentLogs.slice(0, 5).map(l => <li key={l.id} className="flex items-center gap-3"><Avatar name={l.admin} /><div className="min-w-0 flex-1"><p className="truncate text-sm"><b>{l.admin}</b> · {l.action}</p><p className="text-xs text-muted-foreground">{l.targetId ?? l.targetType ?? "system"} · {fmtDate(l.date, true)}</p></div></li>)}</ul> : <p className="py-6 text-center text-sm text-muted-foreground">No admin activity recorded yet.</p>)
          : <ul className="space-y-3">{d.transactions.slice(0, 5).map((t, i) => { const u = L.user(t.userId); return <li key={t.id} className="flex items-center gap-3"><Avatar name={u?.name ?? "?"} /><div className="min-w-0 flex-1"><p className="truncate text-sm"><b>{u?.name}</b> {t.type.toLowerCase()}</p><p className="text-xs text-muted-foreground">{(i + 1) * 3} min ago</p></div><span className="text-sm font-bold text-primary">{money(t.amount)}</span></li>; })}</ul>}
      </Section>
    </div>
    <div className="grid gap-4 xl:grid-cols-3">
      <Section className="xl:col-span-2" title="Recent Transactions" icon={FileText} action={<Link to="/admin/transactions" className="text-sm font-semibold text-primary">View All →</Link>}>
        <Table empty={!recentTx.length} head={["Transaction ID", "User", "Type", "Amount", "Status", "Date"]}>{recentTx.map(t => <tr key={t.id}><td className="px-3 py-2.5">{t.id}</td><td className="px-3"><span className="flex items-center gap-2"><Avatar name={t.userName} size="h-7 w-7" />{t.userName}</span></td><td className="px-3">{t.type === "Withdrawal" ? <ArrowDownLeft className="mr-1 inline h-4 w-4 text-success" /> : <ArrowUpRight className="mr-1 inline h-4 w-4 text-success" />}{t.type}</td><td className="px-3 font-semibold">{money(t.amount)}</td><td className="px-3"><Status s={t.status} /></td><td className="px-3 text-muted-foreground">{fmtDate(t.date, true)}</td></tr>)}</Table>
      </Section>
      <Section title="Pending Approvals" icon={Clock} action={<Link to={real ? "/admin/withdrawals" : "/admin/deposits"} className="text-sm font-semibold text-primary">View All →</Link>}>
        {pending.length ? <ul className="space-y-4">{pending.map(r => <li key={r.id} className="flex items-center gap-3"><Avatar name={r.userName} /><div className="min-w-0 flex-1"><p className="text-sm font-bold capitalize">{r.kind}</p><p className="truncate text-xs text-muted-foreground">{r.userName} · {money(r.amount)} · {fmtDate(r.date, true)}</p></div>
          <Button asChild size="sm" className="h-8 shrink-0 rounded-full"><Link to="/admin/withdrawals">Review</Link></Button></li>)}</ul> : <p className="py-6 text-center text-sm text-muted-foreground">{real ? "All caught up — no pending withdrawals." : "All caught up — no pending demo requests."}</p>}
      </Section>
    </div>
  </>;
}
