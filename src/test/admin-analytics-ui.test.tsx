import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { Overview } from "@/routes/admin.index";
import { Investments } from "@/routes/admin.investments";
import { Reports } from "@/routes/admin.reports";

const getMock = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

vi.mock("@/components/pb/shell", () => ({
  meta: () => ({}),
}));

vi.mock("@/lib/demo-store", () => ({
  fmtDate: (v: string) => v,
  downloadCsv: vi.fn(),
  useDemo: () => ({
    users: [],
    plans: [],
    investments: [],
    transactions: [],
    requests: [],
  }),
  useLookups: () => ({ user: () => undefined, plan: () => undefined }),
}));

vi.mock("@/lib/api", () => ({
  apiConfigured: () => true,
  errMessage: (e: unknown, fallback = "Failed") => (e instanceof Error ? e.message : fallback),
  invalidateAdminMoneyQueries: vi.fn(),
  api: {
    get: (...args: unknown[]) => getMock(...args),
    put: vi.fn(),
  },
}));

vi.mock("recharts", () => {
  const ChartStub = ({
    data,
    children,
  }: {
    data?: Record<string, unknown>[];
    children?: ReactNode;
  }) => (
    <div
      data-testid="recharts-chart"
      data-count={data?.length ?? 0}
      data-points={JSON.stringify(data ?? [])}
    >
      {children}
    </div>
  );
  const Empty = () => null;
  return {
    ResponsiveContainer: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    AreaChart: ChartStub,
    BarChart: ChartStub,
    LineChart: ChartStub,
    PieChart: ChartStub,
    Area: ({ dataKey }: { dataKey?: string }) => <span data-series={dataKey} />,
    Bar: ({ dataKey }: { dataKey?: string }) => <span data-series={dataKey} />,
    Line: ({ dataKey }: { dataKey?: string }) => <span data-series={dataKey} />,
    Pie: Empty,
    Cell: Empty,
    CartesianGrid: Empty,
    XAxis: Empty,
    YAxis: Empty,
    Tooltip: Empty,
  };
});

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function makeDailySeries(days: number, sparse: Record<number, number>) {
  const base = new Date("2026-12-07T12:00:00+05:30");
  return Array.from({ length: days }, (_, idx) => {
    const offset = days - 1 - idx;
    const d = new Date(base.getTime() - offset * 86_400_000).toISOString().slice(0, 10);
    return { m: d, v: sparse[offset] ?? 0 };
  });
}

describe("Admin Overview, Investments & Reports analytics charts", () => {
  it("renders day-wise Platform Revenue and User Growth on Admin Overview and switches 7D/30D/90D/1Y ranges", async () => {
    // Index offset 0 = today, 2 = 2 days ago, 20 = 20 days ago
    const revenueSeries = makeDailySeries(365, { 0: 1200, 20: 500 });
    const userGrowthSeries = makeDailySeries(365, { 0: 2, 10: 1 });

    getMock.mockResolvedValue({
      users: { total: 3, active: 2, inactive: 1, blocked: 0 },
      referrals: 0,
      activePlans: 1,
      totalDeposited: 1700,
      totalWithdrawn: 0,
      activeInvestments: 1,
      pendingWithdrawals: 0,
      recentUsers: [],
      recentLogs: [],
      recentTransactions: [],
      pendingRequests: [],
      revenueSeries,
      userGrowthSeries,
    });

    renderWithQuery(<Overview />);

    expect(await screen.findByText("30-day total: ₹1,700")).toBeTruthy();
    expect(screen.getByText("Day-wise confirmed deposits (IST)")).toBeTruthy();
    expect(screen.getByText("Day-wise user signups (IST)")).toBeTruthy();

    // First 4 charts are StatCard sparklines (7 points); charts[4] = Platform Revenue, charts[5] = User Growth
    const getMainCharts = () => screen.getAllByTestId("recharts-chart").slice(4);
    expect(getMainCharts()[0]?.getAttribute("data-count")).toBe("30");
    expect(getMainCharts()[1]?.getAttribute("data-count")).toBe("30");

    // Switch Platform Revenue to 7D (7 continuous days, today ₹1,200 only)
    const revButtons = screen.getAllByRole("button", { name: "7D" });
    fireEvent.click(revButtons[0]!);
    expect(getMainCharts()[0]?.getAttribute("data-count")).toBe("7");
    expect(screen.getByText("7-day total: ₹1,200")).toBeTruthy();

    // Switch User Growth to 90D
    const ugButtons90 = screen.getAllByRole("button", { name: "90D" });
    fireEvent.click(ugButtons90[1]!);
    expect(getMainCharts()[1]?.getAttribute("data-count")).toBe("90");
    expect(screen.getByText("90-day signups: 3")).toBeTruthy();
  });

  it("renders day-wise Investment Growth and continuous Monthly Statistics with Amount/Records toggle on Admin Investments", async () => {
    const daily = Array.from({ length: 30 }, (_, idx) => {
      const offset = 29 - idx;
      const d = new Date(new Date("2026-12-07T12:00:00+05:30").getTime() - offset * 86_400_000)
        .toISOString()
        .slice(0, 10);
      const val = offset === 0 ? 500 : offset === 10 ? 300 : 0;
      const cum = offset > 10 ? 200 : offset > 0 ? 500 : 1000;
      return { m: d, count: val > 0 ? 1 : 0, value: val, cum };
    });
    const monthly = Array.from({ length: 12 }, (_, idx) => ({
      m: `2026-${String(idx + 1).padStart(2, "0")}`,
      count: idx === 10 ? 1 : idx === 11 ? 2 : 0,
      value: idx === 10 ? 200 : idx === 11 ? 800 : 0,
    }));

    getMock.mockResolvedValue({
      items: [],
      counts: { active: 2, completed: 1, totalAmount: 1000 },
      distribution: [{ name: "Basic Plan", value: 3 }],
      daily,
      monthly,
    });

    renderWithQuery(<Investments />);

    expect(await screen.findByText("₹1,000 · 3 plans")).toBeTruthy();
    expect(screen.getByText("Day-wise cumulative investment value (IST)")).toBeTruthy();
    expect(screen.getByText("Month-wise investment totals (IST)")).toBeTruthy();

    // Investment Growth (30D default), Monthly Statistics (6M default, Amount default)
    const charts = screen.getAllByTestId("recharts-chart");
    expect(charts[0]?.getAttribute("data-count")).toBe("30");
    expect(charts[1]?.getAttribute("data-count")).toBe("6");

    // Toggle Investment Growth to 7D
    fireEvent.click(screen.getByRole("button", { name: "7D" }));
    expect(screen.getAllByTestId("recharts-chart")[0]?.getAttribute("data-count")).toBe("7");

    // Toggle Monthly Statistics to 1Y and Records count
    fireEvent.click(screen.getAllByRole("button", { name: "1Y" })[1]!);
    expect(screen.getAllByTestId("recharts-chart")[1]?.getAttribute("data-count")).toBe("12");
    fireEvent.click(screen.getByRole("button", { name: "Records" }));
    await waitFor(() => {
      const barSeries = screen.getAllByTestId("recharts-chart")[1]?.querySelector("[data-series]");
      expect(barSeries?.getAttribute("data-series")).toBe("count");
    });
  });

  it("renders Reports route with formatted IST month chart without errors", async () => {
    getMock.mockResolvedValue({
      kind: "Users",
      records: [{ date: "2026-12-07T04:00:00Z", label: "Riyaj (PB1)", amount: 1 }],
      byMonth: [{ m: "2026-12", v: 1 }],
    });

    renderWithQuery(<Reports />);

    const chart = await screen.findByTestId("recharts-chart");
    expect(screen.getByText("Users Report · Live MySQL")).toBeTruthy();
    expect(chart.getAttribute("data-count")).toBe("1");
  });
});
