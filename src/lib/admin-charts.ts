import { istDateString } from "./plan-referral-rewards";

export const DAY_CHART_RANGES = { "7D": 7, "30D": 30, "90D": 90, "1Y": 365 } as const;
export type DayRange = keyof typeof DAY_CHART_RANGES;

export const MONTH_CHART_RANGES = { "6M": 6, "1Y": 12 } as const;
export type MonthRange = keyof typeof MONTH_CHART_RANGES;

const IST_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const IST_MONTH_RE = /^\d{4}-\d{2}$/;

function parseIstAnchorNoon(ymOrDay: string): Date {
  if (IST_DAY_RE.test(ymOrDay)) return new Date(`${ymOrDay}T12:00:00+05:30`);
  if (IST_MONTH_RE.test(ymOrDay)) return new Date(`${ymOrDay}-01T12:00:00+05:30`);
  return new Date(NaN);
}

/** Formats "YYYY-MM-DD" as "07 Dec" (or "YYYY-MM" as "Dec 26"). */
export function formatDayTick(value: string): string {
  if (IST_MONTH_RE.test(value)) return formatMonthTick(value);
  if (!IST_DAY_RE.test(value)) return value;
  const d = parseIstAnchorNoon(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    timeZone: "Asia/Kolkata",
  });
}

/** Formats "YYYY-MM-DD" as "07 Dec 2026" (or "YYYY-MM" as "Dec 2026"). */
export function formatDayTooltip(value: string): string {
  if (IST_MONTH_RE.test(value)) {
    const d = parseIstAnchorNoon(value);
    return Number.isNaN(d.getTime())
      ? value
      : d.toLocaleDateString("en-IN", {
          month: "short",
          year: "numeric",
          timeZone: "Asia/Kolkata",
        });
  }
  if (!IST_DAY_RE.test(value)) return value;
  const d = parseIstAnchorNoon(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

/** Formats "YYYY-MM" as "Dec 26". */
export function formatMonthTick(ym: string): string {
  if (!IST_MONTH_RE.test(ym)) return ym;
  const d = parseIstAnchorNoon(ym);
  if (Number.isNaN(d.getTime())) return ym;
  return d.toLocaleDateString("en-IN", {
    month: "short",
    year: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

/** Compact INR axis tick formatter ("₹0", "₹750", "₹12.5k", "₹2.5L"). */
export function formatCompactInr(n: number): string {
  if (!Number.isFinite(n) || n === 0) return "₹0";
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  if (abs >= 100_000) {
    const lakhs = Math.round((abs / 100_000) * 10) / 10;
    return `${sign}₹${Number.isInteger(lakhs) ? lakhs.toFixed(0) : lakhs}L`;
  }
  if (abs >= 1_000) {
    const k = Math.round((abs / 1_000) * 10) / 10;
    return `${sign}₹${Number.isInteger(k) ? k.toFixed(0) : k}k`;
  }
  return `${sign}₹${Math.round(abs)}`;
}

export function sliceDaySeries<T>(series: readonly T[], range: DayRange): T[] {
  return series.slice(-DAY_CHART_RANGES[range]);
}

export function sliceMonthSeries<T>(series: readonly T[], range: MonthRange): T[] {
  return series.slice(-MONTH_CHART_RANGES[range]);
}

/** Returns latest valid timestamp among demo records (or current date when empty) so demo charts always show active days. */
export function resolveDemoChartAnchor(dates: ReadonlyArray<string>, fallback = new Date()): Date {
  let maxTs = -Infinity;
  for (const iso of dates) {
    const ts = new Date(iso).getTime();
    if (Number.isFinite(ts) && ts > maxTs) maxTs = ts;
  }
  return maxTs > -Infinity ? new Date(maxTs) : fallback;
}

function buildIstDayKeys(days: number, now = new Date()): string[] {
  const safeDays = Math.max(1, Math.min(366, Math.floor(days)));
  const todayIst = istDateString(now);
  const anchorNoon = new Date(`${todayIst}T12:00:00+05:30`);
  const out: string[] = [];
  for (let i = safeDays - 1; i >= 0; i--) {
    const dt = new Date(anchorNoon.getTime() - i * 86_400_000);
    out.push(istDateString(dt));
  }
  return out;
}

function buildIstMonthKeys(months: number, now = new Date()): string[] {
  const safeMonths = Math.max(1, Math.min(36, Math.floor(months)));
  const todayIst = istDateString(now);
  const [yStr, mStr] = todayIst.split("-");
  const baseYear = Number(yStr);
  const baseMonthIndex = Number(mStr) - 1;
  const out: string[] = [];
  for (let i = safeMonths - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(baseYear, baseMonthIndex - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

function toIstDay(iso: string): string | null {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : istDateString(d);
}

export function buildDemoRevenueSeries(
  requests: ReadonlyArray<{ kind: string; status: string; amount: number; date: string }>,
  days = 365,
  now = new Date(),
): { m: string; v: number }[] {
  const map = new Map<string, number>();
  for (const r of requests) {
    if (r.kind !== "deposit" || r.status !== "approved") continue;
    const d = toIstDay(r.date);
    if (!d) continue;
    map.set(d, (map.get(d) ?? 0) + r.amount);
  }
  return buildIstDayKeys(days, now).map((m) => ({
    m,
    v: Math.round((map.get(m) ?? 0) * 100) / 100,
  }));
}

export function buildDemoUserGrowthSeries(
  users: ReadonlyArray<{ joined: string }>,
  days = 365,
  now = new Date(),
): { m: string; v: number }[] {
  const map = new Map<string, number>();
  for (const u of users) {
    const d = toIstDay(u.joined);
    if (!d) continue;
    map.set(d, (map.get(d) ?? 0) + 1);
  }
  return buildIstDayKeys(days, now).map((m) => ({ m, v: map.get(m) ?? 0 }));
}

export type InvestmentDailyPoint = { m: string; count: number; value: number; cum: number };
export type InvestmentMonthlyPoint = { m: string; count: number; value: number };

export function buildDemoInvestmentDailySeries(
  investments: ReadonlyArray<{ start: string; amount: number }>,
  days = 365,
  now = new Date(),
): InvestmentDailyPoint[] {
  const dayKeys = buildIstDayKeys(days, now);
  const firstDay = dayKeys[0] ?? "";
  let priorSum = 0;
  const map = new Map<string, { count: number; value: number }>();

  for (const inv of investments) {
    const d = toIstDay(inv.start);
    if (!d) continue;
    if (firstDay && d < firstDay) {
      priorSum += inv.amount;
      continue;
    }
    const cur = map.get(d) ?? { count: 0, value: 0 };
    cur.count += 1;
    cur.value += inv.amount;
    map.set(d, cur);
  }

  let running = priorSum;
  return dayKeys.map((m) => {
    const bucket = map.get(m) ?? { count: 0, value: 0 };
    running += bucket.value;
    return {
      m,
      count: bucket.count,
      value: Math.round(bucket.value * 100) / 100,
      cum: Math.round(running * 100) / 100,
    };
  });
}

export function buildDemoInvestmentMonthlySeries(
  investments: ReadonlyArray<{ start: string; amount: number }>,
  months = 12,
  now = new Date(),
): InvestmentMonthlyPoint[] {
  const map = new Map<string, { count: number; value: number }>();
  for (const inv of investments) {
    const d = toIstDay(inv.start);
    if (!d) continue;
    const ym = d.slice(0, 7);
    const cur = map.get(ym) ?? { count: 0, value: 0 };
    cur.count += 1;
    cur.value += inv.amount;
    map.set(ym, cur);
  }
  return buildIstMonthKeys(months, now).map((m) => {
    const bucket = map.get(m) ?? { count: 0, value: 0 };
    return {
      m,
      count: bucket.count,
      value: Math.round(bucket.value * 100) / 100,
    };
  });
}
