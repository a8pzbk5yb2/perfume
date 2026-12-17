import { describe, expect, it } from "vitest";
import {
  buildDemoInvestmentDailySeries,
  buildDemoInvestmentMonthlySeries,
  buildDemoRevenueSeries,
  buildDemoUserGrowthSeries,
  formatCompactInr,
  formatDayTick,
  formatDayTooltip,
  formatMonthTick,
  sliceDaySeries,
  sliceMonthSeries,
} from "@/lib/admin-charts";

describe("admin-charts helpers", () => {
  it("formats ISO day ticks, day tooltips, and YYYY-MM month ticks cleanly", () => {
    expect(formatDayTick("2026-12-07")).toBe("07 Dec");
    expect(formatDayTooltip("2026-12-07")).toBe("07 Dec 2026");
    expect(formatDayTick("2026-12")).toBe("Dec 26");
    expect(formatMonthTick("2026-12")).toBe("Dec 26");
    expect(formatMonthTick("2026-01")).toBe("Jan 26");
  });

  it("formats compact INR Y-axis labels without rounding clutter", () => {
    expect(formatCompactInr(0)).toBe("₹0");
    expect(formatCompactInr(750)).toBe("₹750");
    expect(formatCompactInr(12500)).toBe("₹12.5k");
    expect(formatCompactInr(20000)).toBe("₹20k");
    expect(formatCompactInr(250000)).toBe("₹2.5L");
  });

  it("slices day ranges (7D/30D/90D/1Y) and month ranges (6M/1Y) accurately", () => {
    const days = Array.from({ length: 400 }, (_, i) => ({ m: `d-${i}`, v: i }));
    expect(sliceDaySeries(days, "7D")).toHaveLength(7);
    expect(sliceDaySeries(days, "30D")).toHaveLength(30);
    expect(sliceDaySeries(days, "90D")).toHaveLength(90);
    expect(sliceDaySeries(days, "1Y")).toHaveLength(365);

    const months = Array.from({ length: 12 }, (_, i) => ({
      m: `2026-${String(i + 1).padStart(2, "0")}`,
      count: i,
      value: i * 100,
    }));
    expect(sliceMonthSeries(months, "6M")).toHaveLength(6);
    expect(sliceMonthSeries(months, "6M")[0]?.m).toBe("2026-07");
    expect(sliceMonthSeries(months, "1Y")).toHaveLength(12);
  });

  it("builds IST continuous day-wise demo series and 12-month investment series", () => {
    const now = new Date("2026-12-07T06:30:00Z"); // 12:00 IST on 2026-12-07
    const rev = buildDemoRevenueSeries(
      [{ kind: "deposit", status: "approved", amount: 5000, date: "2026-12-06T19:00:00Z" }], // Dec 7 IST
      7,
      now,
    );
    expect(rev).toHaveLength(7);
    expect(rev[6]?.m).toBe("2026-12-07");
    expect(rev[6]?.v).toBe(5000);

    const users = buildDemoUserGrowthSeries(
      [
        { joined: "2026-12-06T18:30:00Z" }, // Dec 7 IST
        { joined: "2026-12-05T10:00:00Z" }, // Dec 5 IST
      ],
      7,
      now,
    );
    expect(users).toHaveLength(7);
    expect(users.find((x) => x.m === "2026-12-05")?.v).toBe(1);
    expect(users.find((x) => x.m === "2026-12-07")?.v).toBe(1);

    const invDaily = buildDemoInvestmentDailySeries(
      [
        { start: "2026-11-20T08:00:00Z", amount: 500 },
        { start: "2026-12-06T19:00:00Z", amount: 1000 }, // Dec 7 IST
      ],
      7,
      now,
    );
    expect(invDaily).toHaveLength(7);
    expect(invDaily[0]?.cum).toBe(500);
    expect(invDaily[6]?.value).toBe(1000);
    expect(invDaily[6]?.cum).toBe(1500);

    const invMonthly = buildDemoInvestmentMonthlySeries(
      [
        { start: "2026-11-20T08:00:00Z", amount: 500 },
        { start: "2026-11-30T19:00:00Z", amount: 1000 }, // Dec 1 IST
      ],
      12,
      now,
    );
    expect(invMonthly).toHaveLength(12);
    expect(invMonthly[10]).toEqual({ m: "2026-11", count: 1, value: 500 });
    expect(invMonthly[11]).toEqual({ m: "2026-12", count: 1, value: 1000 });
  });
});
