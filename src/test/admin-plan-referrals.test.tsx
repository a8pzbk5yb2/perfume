import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { Plans } from "@/routes/admin.plans";
import { Referrals } from "@/routes/admin.referrals";

const apiConfiguredMock = vi.fn(() => true);
const getMock = vi.fn();
const postMock = vi.fn();
const putMock = vi.fn();
const delMock = vi.fn();
const updatePlanRefMock = vi.fn();
const invalidateMock = vi.fn();
const updateDemoPlanRefMock = vi.fn();
const saveDemoPlanMock = vi.fn();
const toastSuccess = vi.fn();
const toastError = vi.fn();

const demoState = {
  users: [
    {
      id: "PB1",
      name: "Riyaj Khan",
      mobile: "9876543210",
      joined: "2026-12-01T00:00:00Z",
      balance: 0,
      status: "active" as const,
      kyc: "verified" as const,
      password: "x",
      inviteCode: "PB50RK",
    },
    {
      id: "PB2",
      name: "Asha Devi",
      mobile: "9876543211",
      joined: "2026-12-02T00:00:00Z",
      balance: 0,
      status: "active" as const,
      kyc: "verified" as const,
      password: "x",
      invite: "PB50RK",
      inviteCode: "PBAS11",
    },
    {
      id: "PB3",
      name: "Vikram Patel",
      mobile: "9876543212",
      joined: "2026-12-03T00:00:00Z",
      balance: 0,
      status: "active" as const,
      kyc: "verified" as const,
      password: "x",
      invite: "PB50RK",
      inviteCode: "PBVP12",
    },
    {
      id: "PB4",
      name: "Neha Singh",
      mobile: "9876543213",
      joined: "2026-12-04T00:00:00Z",
      balance: 0,
      status: "active" as const,
      kyc: "verified" as const,
      password: "x",
      invite: "PB50RK",
      inviteCode: "PBNS13",
    },
  ],
  plans: [
    {
      id: "PL1",
      name: "Basic Plan",
      icon: "zap" as const,
      price: 100,
      daily: 10,
      duration: 30,
      validity: "30 days",
      description: "Entry tier",
      status: "active" as const,
      referralRewards: { enabled: true, reward1: 50, reward2: 75, reward3: 100 },
    },
    {
      id: "PL2",
      name: "Silver Plan",
      icon: "star" as const,
      price: 500,
      daily: 60,
      duration: 30,
      validity: "30 days",
      description: "Mid tier",
      status: "active" as const,
      referralRewards: { enabled: false, reward1: 0, reward2: 0, reward3: 0 },
    },
  ],
  planReferralAwards: [] as Array<{
    id: string;
    planId: string;
    referrerId: string;
    referredId: string;
    rewardDate: string;
    cycleNumber: number;
    positionInCycle: 1 | 2 | 3;
    rewardAmount: number;
    createdAt: string;
  }>,
};

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
}));

vi.mock("@/components/pb/shell", () => ({
  meta: () => ({}),
}));

vi.mock("@/lib/demo-store", () => ({
  fmtDate: (v: string) => v,
  useDemo: () => ({
    users: demoState.users,
    plans: demoState.plans,
    planReferralAwards: demoState.planReferralAwards,
    updatePlanReferralConfig: updateDemoPlanRefMock,
    savePlan: saveDemoPlanMock,
    deletePlan: vi.fn(),
    newPlanId: () => "PL99",
  }),
}));

vi.mock("@/lib/api", () => ({
  apiConfigured: () => apiConfiguredMock(),
  errMessage: (e: unknown, fallback = "Failed") => (e instanceof Error ? e.message : fallback),
  invalidatePlanReferralQueries: (...args: unknown[]) => invalidateMock(...args),
  api: {
    get: (...args: unknown[]) => getMock(...args),
    post: (...args: unknown[]) => postMock(...args),
    put: (...args: unknown[]) => putMock(...args),
    del: (...args: unknown[]) => delMock(...args),
    upload: vi.fn(),
    adminUpdatePlanReferrals: (...args: unknown[]) => updatePlanRefMock(...args),
  },
}));

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => toastSuccess(...args),
    error: (...args: unknown[]) => toastError(...args),
  },
}));

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  apiConfiguredMock.mockReturnValue(true);
  demoState.planReferralAwards = [];
});

function buildRealReferralsResponse() {
  return {
    codes: [],
    referrals: [
      {
        userId: "PB2",
        userName: "Asha",
        code: "PB50RK",
        referredBy: "Riyaj",
        joined: "2026-12-06",
        status: "active",
        reward: 50,
      },
    ],
    topReferrers: [],
    weekly: { label: "Mon–Sun", users: [] },
    stats: { total: 4, active: 3, codes: 1 },
    planReferralRewards: {
      todayDate: "2026-12-06",
      summary: {
        todayEligibleReferrals: 4,
        todayCompletedCycles: 1,
        todayRewardEarnings: 275,
        totalEligibleReferrals: 10,
        totalCompletedCycles: 3,
        totalRewardEarnings: 700,
        enabledPlansCount: 1,
      },
      plans: [
        {
          planId: "1",
          planName: "Basic Plan",
          planStatus: "active",
          planPrice: 100,
          enabled: true,
          reward1: 50,
          reward2: 75,
          reward3: 100,
          todayEligibleReferrals: 4,
          todayCompletedCycles: 1,
          todayEarnings: 275,
          totalEligibleReferrals: 10,
          totalCompletedCycles: 3,
          totalEarnings: 700,
        },
      ],
      recentAwards: [
        {
          id: "1",
          planId: "1",
          planName: "Basic Plan",
          referrerId: "PB1",
          referrerName: "Riyaj",
          referredId: "PB2",
          referredName: "Asha",
          investmentId: "INV1",
          rewardDate: "2026-12-06",
          cycleNumber: 1,
          positionInCycle: 1,
          rewardAmount: 50,
          createdAt: "2026-12-06T08:00:00Z",
        },
      ],
    },
  };
}

describe("Admin Referrals Plan-Wise Config & Analytics", () => {
  it("renders plan-wise KPIs, grouped breakdown, and saves updated 1st/2nd/3rd tiers", async () => {
    getMock.mockImplementation((path: string) => {
      if (path.startsWith("/admin/users")) return Promise.resolve({ items: [] });
      return Promise.resolve(buildRealReferralsResponse());
    });
    updatePlanRefMock.mockResolvedValue({
      planReferral: { planId: "1", enabled: true, reward1: 80, reward2: 75, reward3: 100 },
    });

    renderWithQuery(<Referrals />);

    expect(await screen.findByText("Today's Reward Payouts")).toBeTruthy();
    expect(screen.getByText("₹275")).toBeTruthy();
    expect(screen.getByText("₹700")).toBeTruthy();
    expect(screen.getByText(/Cycle #1 · 1\/3/)).toBeTruthy();
    expect(screen.queryByText(/Demo Rewards Shown/i)).toBeNull();
    expect(screen.queryByText(/Rewards are display values only/i)).toBeNull();

    const firstTierInputs = screen.getAllByLabelText("Basic Plan 1st Referral");
    fireEvent.change(firstTierInputs[0]!, { target: { value: "80" } });
    const saveButtons = screen.getAllByRole("button", { name: "Save Basic Plan referral rewards" });
    fireEvent.click(saveButtons[0]!);

    await waitFor(() => {
      expect(updatePlanRefMock).toHaveBeenCalledWith("1", {
        enabled: true,
        reward1: 80,
        reward2: 75,
        reward3: 100,
      });
    });
    expect(invalidateMock).toHaveBeenCalled();

    // Attempting invalid 0 reward while enabled blocks submission client-side
    fireEvent.change(firstTierInputs[0]!, { target: { value: "0" } });
    fireEvent.click(saveButtons[0]!);
    expect(updatePlanRefMock).toHaveBeenCalledTimes(1);
    expect(toastError).toHaveBeenCalled();
  });

  it("allows saving 0 tiers when disabled and maps backend field errors inline", async () => {
    getMock.mockImplementation((path: string) => {
      if (path.startsWith("/admin/users")) return Promise.resolve({ items: [] });
      return Promise.resolve(buildRealReferralsResponse());
    });
    updatePlanRefMock
      .mockRejectedValueOnce(
        Object.assign(new Error("Please fix the highlighted fields"), {
          fields: { reward2: "Must be between ₹1 and ₹10,00,000" },
        }),
      )
      .mockResolvedValueOnce({
        planReferral: { planId: "1", enabled: false, reward1: 0, reward2: 0, reward3: 0 },
      });

    renderWithQuery(<Referrals />);
    await screen.findByText("Today's Reward Payouts");

    const saveButtons = screen.getAllByRole("button", { name: "Save Basic Plan referral rewards" });
    fireEvent.click(saveButtons[0]!);

    expect(await screen.findByText("Must be between ₹1 and ₹10,00,000")).toBeTruthy();
    expect(toastError).toHaveBeenCalledWith("Must be between ₹1 and ₹10,00,000");

    const switches = screen.getAllByRole("switch", { name: "Basic Plan referral rewards enabled" });
    fireEvent.click(switches[0]!);
    fireEvent.change(screen.getAllByLabelText("Basic Plan 1st Referral")[0]!, {
      target: { value: "0" },
    });
    fireEvent.change(screen.getAllByLabelText("Basic Plan 2nd Referral")[0]!, {
      target: { value: "0" },
    });
    fireEvent.change(screen.getAllByLabelText("Basic Plan 3rd Referral")[0]!, {
      target: { value: "0" },
    });
    fireEvent.click(saveButtons[0]!);

    await waitFor(() => {
      expect(updatePlanRefMock).toHaveBeenLastCalledWith("1", {
        enabled: false,
        reward1: 0,
        reward2: 0,
        reward3: 0,
      });
    });
  });

  it("computes live grouped KPIs, cycles, and saves changes in demo mode", async () => {
    apiConfiguredMock.mockReturnValue(false);
    const { istDateString } = await import("@/lib/plan-referral-rewards");
    const todayIst = istDateString();
    const yesterdayIst = istDateString(new Date(Date.now() - 86400000));
    demoState.planReferralAwards = [
      {
        id: "A1",
        planId: "PL1",
        referrerId: "PB1",
        referredId: "PB2",
        rewardDate: todayIst,
        cycleNumber: 1,
        positionInCycle: 1,
        rewardAmount: 50,
        createdAt: "2026-12-06T08:00:00Z",
      },
      {
        id: "A2",
        planId: "PL1",
        referrerId: "PB1",
        referredId: "PB3",
        rewardDate: todayIst,
        cycleNumber: 1,
        positionInCycle: 2,
        rewardAmount: 75,
        createdAt: "2026-12-06T09:00:00Z",
      },
      {
        id: "A3",
        planId: "PL1",
        referrerId: "PB1",
        referredId: "PB4",
        rewardDate: todayIst,
        cycleNumber: 1,
        positionInCycle: 3,
        rewardAmount: 100,
        createdAt: "2026-12-06T10:00:00Z",
      },
      {
        id: "A4",
        planId: "PL2",
        referrerId: "PB1",
        referredId: "PB4",
        rewardDate: yesterdayIst,
        cycleNumber: 1,
        positionInCycle: 1,
        rewardAmount: 100,
        createdAt: "2026-12-05T10:00:00Z",
      },
    ];

    renderWithQuery(<Referrals />);

    expect(screen.getByText("Today's Reward Payouts")).toBeTruthy();
    expect(screen.getByText("₹225")).toBeTruthy();
    expect(screen.getByText("₹325")).toBeTruthy();
    expect(screen.getByText(/Cycle #1 · 3\/3/)).toBeTruthy();

    fireEvent.change(screen.getAllByLabelText("Basic Plan 2nd Referral")[0]!, {
      target: { value: "90" },
    });
    fireEvent.click(
      screen.getAllByRole("button", { name: "Save Basic Plan referral rewards" })[0]!,
    );

    expect(updateDemoPlanRefMock).toHaveBeenCalledWith("PL1", {
      enabled: true,
      reward1: 50,
      reward2: 90,
      reward3: 100,
    });
  });

  it("shows loading and error states in Recent Plan Referral Awards instead of empty-filter table state", async () => {
    let rejectReferrals!: (err: Error) => void;
    getMock.mockImplementation((path: string) => {
      if (path.startsWith("/admin/users")) return Promise.resolve({ items: [] });
      return new Promise((_, reject) => {
        rejectReferrals = reject;
      });
    });

    renderWithQuery(<Referrals />);

    const recentSection = screen.getByText("Recent Plan Referral Awards").closest("section")!;
    expect(within(recentSection).getByText("Loading recent awards…")).toBeTruthy();
    expect(within(recentSection).queryByText("No records match your filters.")).toBeNull();

    rejectReferrals(new Error("Referral metrics unavailable"));

    const alert = await within(recentSection).findByRole("alert");
    expect(alert.textContent).toContain("Referral metrics unavailable");
    expect(within(recentSection).queryByText("No records match your filters.")).toBeNull();
  });
});

describe("Admin Plans Referral Rewards Form & Pills", () => {
  it("renders referral reward pills, validates enabled 0 tiers, saves config, and maps backend fields", async () => {
    getMock.mockResolvedValue({
      plans: [
        {
          id: "1",
          name: "Basic Plan",
          icon: "zap",
          imageUrl: null,
          price: 100,
          daily: 10,
          duration: 30,
          validity: "30 days",
          description: "Starter plan",
          status: "active",
          referralRewards: { enabled: true, reward1: 50, reward2: 75, reward3: 100 },
        },
        {
          id: "2",
          name: "Silver Plan",
          icon: "star",
          imageUrl: null,
          price: 500,
          daily: 60,
          duration: 30,
          validity: "30 days",
          description: "Off plan",
          status: "active",
          referralRewards: { enabled: false, reward1: 0, reward2: 0, reward3: 0 },
        },
      ],
    });
    putMock
      .mockRejectedValueOnce(
        Object.assign(new Error("Please fix the highlighted fields"), {
          fields: { reward3: "Server tier 3 error" },
        }),
      )
      .mockResolvedValueOnce({ plan: { id: "1" } });

    renderWithQuery(<Plans />);

    expect(
      (await screen.findAllByText("Referral: ₹50 / ₹75 / ₹100")).length,
    ).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("Referral Off").length).toBeGreaterThanOrEqual(2);

    const editButtons = screen.getAllByRole("button", { name: "Edit" });
    fireEvent.click(editButtons[0]!);

    expect(screen.getByText("Referral Rewards (Daily 1st / 2nd / 3rd)")).toBeTruthy();

    const tier1 = screen.getByLabelText("1st Referral (₹)");
    const tier3 = screen.getByLabelText("3rd Referral (₹)");

    // Invalid 0 when enabled blocks API call
    fireEvent.change(tier1, { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Plan" }));
    expect(putMock).not.toHaveBeenCalled();
    expect(screen.getByText("Enter an amount of at least ₹1")).toBeTruthy();

    // Valid values hit PUT /admin/plans/1 and map backend fields error
    fireEvent.change(tier1, { target: { value: "60" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Plan" }));
    expect(await screen.findByText("Server tier 3 error")).toBeTruthy();

    // Retry succeeds and invalidates queries
    fireEvent.change(tier3, { target: { value: "120" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Plan" }));

    await waitFor(() => {
      expect(putMock).toHaveBeenLastCalledWith(
        "/admin/plans/1",
        expect.objectContaining({
          name: "Basic Plan",
          referralRewards: { enabled: true, reward1: 60, reward2: 75, reward3: 120 },
        }),
      );
    });
    expect(invalidateMock).toHaveBeenCalled();
  });
});
