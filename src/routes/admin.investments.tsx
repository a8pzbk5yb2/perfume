import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock, Eye, PieChart as PieIcon, TrendingUp, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { meta } from "@/components/pb/shell";
import { Avatar, ChartPills, DateRange, Demo, Detail, ExportBtn, FilterSelect, SearchBox, Section, StatCard, Status, Table, Toolbar, inRange, money, usePaged } from "@/components/panel/ui";
import { api, apiConfigured, errMessage, invalidateAdminMoneyQueries, type ApiAdminInvestmentsPage } from "@/lib/api";
import {
  DAY_CHART_RANGES,
  buildDemoInvestmentDailySeries,
  buildDemoInvestmentMonthlySeries,
  formatCompactInr,
  formatDayTick,
  formatDayTooltip,
  formatMonthTick,
  resolveDemoChartAnchor,
  sliceDaySeries,
  sliceMonthSeries,
  type DayRange,
  type MonthRange,
} from "@/lib/admin-charts";
import { downloadCsv, fmtDate, useDemo, useLookups } from "@/lib/demo-store";

export const Route = createFileRoute("/admin/investments")({ head: () => meta("Investments", "Platform investment records and analytics."), component: Investments });
const COLORS = ["var(--primary)", "var(--sky)", "var(--gold)", "var(--violet)", "var(--orange)"];
const DAY_RANGE_OPTS: readonly DayRange[] = ["7D", "30D", "90D", "1Y"];
const MONTH_RANGE_OPTS: readonly MonthRange[] = ["6M", "1Y"];
const MONTH_METRICS = ["Amount", "Records"] as const;
type MonthMetric = (typeof MONTH_METRICS)[number];
type RowInv = { id: string; userName: string; planName: string; amount: number; daily: number; duration: number; daysCredited: number; start: string; status: string };

export function Investments() {
  const d = useDemo(); const L = useLookups(); const qc = useQueryClient();
  const real = apiConfigured();
  const [q, setQ] = useState(""); const [st, setSt] = useState("all"); const [pl, setPl] = useState("all"); const [from, setFrom] = useState(""); const [to, setTo] = useState("");
  const [selId, setSelId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [growthRange, setGrowthRange] = useState<DayRange>("30D");
  const [monthRange, setMonthRange] = useState<MonthRange>("6M");
  const [monthMetric, setMonthMetric] = useState<MonthMetric>("Amount");

  const apiQ = useQuery({ queryKey: ["admin-investments"], queryFn: () => api.get<ApiAdminInvestmentsPage>("/admin/investments"), enabled: real, staleTime: 15_000 });

  const all: RowInv[] = useMemo(() => {
    if (real) {
      return (apiQ.data?.items ?? []).map(i => ({ id: i.id, userName: i.userName, planName: i.planName, amount: i.amount, daily: i.daily, duration: i.duration, daysCredited: i.daysCredited, start: i.start, status: i.status }));
    }
    return d.investments.map(i => ({ id: i.id, userName: L.user(i.userId)?.name ?? "?", planName: L.plan(i.planId)?.name ?? "Removed plan", amount: i.amount, daily: i.daily, duration: i.duration, daysCredited: 0, start: i.start, status: i.status }));
  }, [real, apiQ.data?.items, d.investments, L]);

  const rows = useMemo(() => all.filter(i => (st === "all" || i.status === st) && (pl === "all" || i.planName === pl) && inRange(i.start, from, to) && [i.id, i.userName, i.planName].some(x => x.toLowerCase().includes(q.toLowerCase()))), [all, q, st, pl, from, to]);
  const { slice, pager } = usePaged(rows);

  const planOpts = real ? [...new Set(all.map(i => i.planName))] : d.plans.map(p => p.name);
  const total = real ? (apiQ.data?.counts.totalAmount ?? 0) : d.investments.reduce((a, i) => a + i.amount, 0);
  const activeCount = real ? (apiQ.data?.counts.active ?? 0) : d.investments.filter(i => i.status === "active").length;
  const completedCount = real ? (apiQ.data?.counts.completed ?? 0) : d.investments.filter(i => i.status === "completed").length;
  const fourthCount = real ? all.length : d.investments.filter(i => i.status === "pending").length;

  const demoNow = useMemo(() => resolveDemoChartAnchor(d.investments.map(i => i.start)), [d.investments]);
  const fullDaily = useMemo(
    () => (real ? (apiQ.data?.daily ?? buildDemoInvestmentDailySeries(all, 365)) : buildDemoInvestmentDailySeries(d.investments, 365, demoNow)),
    [real, apiQ.data?.daily, all, d.investments, demoNow],
  );
  const dailyGrowth = useMemo(() => sliceDaySeries(fullDaily, growthRange), [fullDaily, growthRange]);
  const growthPeriodValue = useMemo(() => dailyGrowth.reduce((s, p) => s + p.value, 0), [dailyGrowth]);
  const hasDailyGrowth = dailyGrowth.some(x => x.cum > 0 || x.value > 0);

  const fullMonthly = useMemo(
    () => (real ? (apiQ.data?.monthly ?? []) : buildDemoInvestmentMonthlySeries(d.investments, 12, demoNow)),
    [real, apiQ.data?.monthly, d.investments, demoNow],
  );
  const monthly = useMemo(() => sliceMonthSeries(fullMonthly, monthRange), [fullMonthly, monthRange]);
  const monthlySumAmount = useMemo(() => monthly.reduce((s, p) => s + p.value, 0), [monthly]);
  const monthlySumCount = useMemo(() => monthly.reduce((s, p) => s + p.count, 0), [monthly]);
  const hasMonthly = monthly.some(x => x.count > 0 || x.value > 0);

  const dist = real
    ? (apiQ.data?.distribution ?? [])
    : d.plans.map(p => ({ name: p.name, value: d.investments.filter(i => i.planId === p.id).length })).filter(x => x.value);

  const sel2 = selId ? all.find(i => i.id === selId) : undefined;

  const setStatus = async (id: string, next: "active" | "completed" | "pending") => {
    if (!real) { d.setInvestment(id, next); toast.success(`Marked ${next} (demo)`); return; }
    setBusy(true);
    try {
      await api.put(`/admin/investments/${id}`, { status: next });
      invalidateAdminMoneyQueries(qc);
      toast.success(`Investment ${id} marked ${next}`);
    } catch (er) { toast.error(errMessage(er)); }
    finally { setBusy(false); }
  };

  return <>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard icon={Wallet} label={real ? "Total Investments" : "Total Demo Investments"} value={<>{money(total)}<Demo /></>} />
      <StatCard icon={TrendingUp} label="Active" value={activeCount} />
      <StatCard icon={CheckCircle2} color="bg-sky/12 text-sky" label="Completed" value={completedCount} />
      <StatCard icon={Clock} color="bg-warning/15 text-orange" label={real ? "Total Records" : "Pending"} value={fourthCount} />
    </div>
    <div className="grid gap-4 xl:grid-cols-3">
      <Section title="Investment Growth" icon={TrendingUp} action={<ChartPills value={growthRange} onChange={setGrowthRange} options={DAY_RANGE_OPTS} />}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
          <span>Day-wise cumulative investment value (IST)</span>
          {(!real || (!apiQ.isLoading && !apiQ.isError)) && <span className="font-semibold text-foreground">{DAY_CHART_RANGES[growthRange]}-day added: {money(growthPeriodValue)}</span>}
        </div>
        <div className="h-56 min-w-0">
          {real && apiQ.isLoading ? <p className="pt-20 text-center text-sm text-muted-foreground">Loading investment analytics…</p>
            : real && apiQ.isError ? <p role="alert" className="pt-20 text-center text-sm text-destructive">{errMessage(apiQ.error)}</p>
            : hasDailyGrowth ? (
              <ResponsiveContainer>
                <LineChart data={dailyGrowth}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="m" fontSize={11} minTickGap={24} tickLine={false} axisLine={false} tickFormatter={formatDayTick} />
                  <YAxis width={56} fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={formatCompactInr} />
                  <Tooltip
                    labelFormatter={v => formatDayTooltip(String(v))}
                    formatter={(v: number, _name, item) => {
                      const pt = item?.payload as { count?: number; value?: number } | undefined;
                      const extra = pt && typeof pt.value === "number" ? ` · Day: ${money(pt.value)} (${pt.count ?? 0})` : "";
                      return [`${money(v)}${extra}${real ? "" : " (sample)"}`, "Cumulative"];
                    }}
                  />
                  <Line dataKey="cum" name="Cumulative" type="monotone" stroke="var(--primary)" strokeWidth={2.5} dot={DAY_CHART_RANGES[growthRange] <= 30 ? { r: 3, fill: "var(--primary)" } : false} />
                </LineChart>
              </ResponsiveContainer>
            ) : <p className="pt-20 text-center text-sm text-muted-foreground">No investments yet.</p>}
        </div>
      </Section>
      <Section
        title="Monthly Statistics"
        icon={TrendingUp}
        action={
          <div className="flex flex-wrap gap-1.5">
            <ChartPills value={monthMetric} onChange={setMonthMetric} options={MONTH_METRICS} />
            <ChartPills value={monthRange} onChange={setMonthRange} options={MONTH_RANGE_OPTS} />
          </div>
        }
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
          <span>Month-wise investment totals (IST)</span>
          {(!real || (!apiQ.isLoading && !apiQ.isError)) && (
            <span className="font-semibold text-foreground">{money(monthlySumAmount)} · {monthlySumCount} plans</span>
          )}
        </div>
        <div className="h-56 min-w-0">
          {real && apiQ.isLoading ? <p className="pt-20 text-center text-sm text-muted-foreground">Loading monthly statistics…</p>
            : real && apiQ.isError ? <p role="alert" className="pt-20 text-center text-sm text-destructive">{errMessage(apiQ.error)}</p>
            : hasMonthly ? (
              <ResponsiveContainer>
                <BarChart data={monthly}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="m" fontSize={11} tickLine={false} axisLine={false} tickFormatter={formatMonthTick} />
                  <YAxis
                    width={monthMetric === "Amount" ? 56 : 36}
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    allowDecimals={false}
                    tickFormatter={v => (monthMetric === "Amount" ? formatCompactInr(Number(v)) : String(v))}
                  />
                  <Tooltip
                    labelFormatter={v => formatDayTooltip(String(v))}
                    formatter={(_v, _name, item) => {
                      const pt = item?.payload as { count?: number; value?: number } | undefined;
                      const amt = money(pt?.value ?? 0);
                      const cnt = pt?.count ?? 0;
                      return [`${amt} (${cnt} plans)${real ? "" : " (sample)"}`, monthMetric === "Amount" ? "Invested" : "Records"];
                    }}
                  />
                  <Bar
                    dataKey={monthMetric === "Amount" ? "value" : "count"}
                    name={monthMetric === "Amount" ? "Invested Amount" : "Records"}
                    fill="var(--primary)"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : <p className="pt-20 text-center text-sm text-muted-foreground">No investments yet.</p>}
        </div>
      </Section>
      <Section title="Plan Distribution" icon={PieIcon}>
        <div className="h-56 min-w-0">
          {real && apiQ.isLoading ? <p className="pt-20 text-center text-sm text-muted-foreground">Loading plan distribution…</p>
            : dist.length ? <ResponsiveContainer><PieChart><Pie data={dist} dataKey="value" nameKey="name" innerRadius={45} outerRadius={80} paddingAngle={3}>{dist.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer>
            : <p className="pt-20 text-center text-sm text-muted-foreground">No plan data yet.</p>}
        </div>
      </Section>
    </div>
    <Section title="Investment Records" icon={Wallet} action={<ExportBtn onClick={() => downloadCsv(`fruitgo-investments${real ? "" : "-demo"}.csv`, rows.map(i => ({ id: i.id, user: i.userName, plan: i.planName, amount: i.amount, daily: i.daily, duration_days: i.duration, start: fmtDate(i.start), status: i.status })))} />}>
      <Toolbar><SearchBox value={q} onChange={setQ} placeholder="Search ID or user" /><FilterSelect label="Status" value={st} onChange={setSt} options={real ? ["active", "completed"] : ["active", "completed", "pending"]} /><FilterSelect label="Plans" value={pl} onChange={setPl} options={planOpts} /><DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} /></Toolbar>
      {real && apiQ.isLoading ? <p className="py-8 text-center text-sm text-muted-foreground">Loading investments…</p> : <>
        <Table empty={!rows.length} head={["Investment ID", "User", "Plan", "Amount", real ? "Daily Return" : "Illustrative Daily", "Duration", "Start Date", "Status", "Actions"]}>{slice.map(i => <tr key={i.id} className="hover:bg-muted/40"><td className="px-3 py-2.5 font-medium">{i.id}</td><td className="px-3"><span className="flex items-center gap-2"><Avatar name={i.userName} size="h-7 w-7" />{i.userName}</span></td><td className="px-3">{i.planName}</td><td className="px-3 font-semibold">{money(i.amount)}</td><td className="px-3">{money(i.daily)}/day{!real && "*"}</td><td className="px-3">{real ? `${i.daysCredited}/${i.duration} days` : `${i.duration} days`}</td><td className="px-3 whitespace-nowrap">{fmtDate(i.start)}</td><td className="px-3"><Status s={i.status} /></td><td className="px-3"><Button variant="ghost" size="sm" onClick={() => setSelId(i.id)}><Eye />View</Button></td></tr>)}</Table>
        {pager}{!real && <p className="mt-2 text-[11px] text-muted-foreground">* Illustrative label only. No returns are calculated, accrued or paid.</p>}
      </>}
    </Section>
    {sel2 && <Dialog open onOpenChange={o => !o && setSelId(null)}><DialogContent><DialogHeader><DialogTitle>Investment {sel2.id}</DialogTitle></DialogHeader>
      <Detail rows={[["User", sel2.userName], ["Plan", sel2.planName], ["Amount", money(sel2.amount)], [real ? "Daily Return" : "Illustrative label", `${money(sel2.daily)}/day`], ["Duration", real ? `${sel2.daysCredited}/${sel2.duration} days credited` : `${sel2.duration} days`], ["Start", fmtDate(sel2.start)], ["Status", <Status key="s" s={sel2.status} />]]} />
      <div className="flex flex-wrap gap-2">{(real ? (["active", "completed"] as const) : (["active", "completed", "pending"] as const)).filter(s => s !== sel2.status).map(s => <Button key={s} variant="outline" disabled={busy} className="capitalize" onClick={() => void setStatus(sel2.id, s)}>Mark {s}</Button>)}</div>
      {!real && <p className="text-xs text-muted-foreground"><Demo /> Sample record — not a financial product.</p>}</DialogContent></Dialog>}
  </>;
}
