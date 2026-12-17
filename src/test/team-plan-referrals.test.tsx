import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { ApiError } from "@/lib/api";
import { Team } from "@/routes/team";

const apiConfiguredMock = vi.fn(() => true);
const getMock = vi.fn();
const useOptionalDemoMock = vi.fn<() => unknown>(() => null);

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

vi.mock("@/components/pb/shell", () => ({
  PageBar: ({ title }: { title: string }) => <h1>{title}</h1>,
  MobileShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  meta: () => ({}),
}));

vi.mock("@/lib/demo-store", () => ({
  fmtDate: (v: string) => v,
  useOptionalDemo: () => useOptionalDemoMock(),
}));

vi.mock("@/lib/api", () => ({
  ApiError: class extends Error {
    constructor(
      public status: number,
      public code: string,
      message: string,
    ) {
      super(message);
    }
  },
  errMessage: (e: unknown, fallback = "Something went wrong.") =>
    e instanceof Error ? e.message : fallback,
  apiConfigured: () => apiConfiguredMock(),
  api: {
    get: (...args: unknown[]) => getMock(...args),
  },
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  apiConfiguredMock.mockReturnValue(true);
  useOptionalDemoMock.mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("User /team Plan-Wise Referral Dashboard", () => {
  it("renders per-plan 1st/2nd/3rd rewards, live today cycle progress, and completed cycles", async () => {
    getMock.mockResolvedValue({
      inviteCode: "PB50RK",
      invitedBy: null,
      bonusEarned: 375,
      teamIncome: 375,
      referrals: [],
      planReferralSummary: {
        todayDate: "2026-12-06",
        todayEligibleReferrals: 4,
        todayCompletedCycles: 1,
        todayEarnings: 275,
        totalEligibleReferrals: 7,
        totalCompletedCycles: 2,
        totalEarnings: 500,
      },
      planReferrals: [
        {
          planId: "1",
          planName: "Basic Plan",
          planPrice: 100,
          enabled: true,
          reward1: 50,
          reward2: 75,
          reward3: 100,
          todayEligibleReferrals: 4,
          todayCompletedCycles: 1,
          currentCycleCount: 1,
          nextPosition: 2,
          nextReward: 75,
          todayEarnings: 275,
          totalEligibleReferrals: 7,
          totalCompletedCycles: 2,
          totalEarnings: 500,
        },
        {
          planId: "2",
          planName: "Silver Plan",
          planPrice: 500,
          enabled: true,
          reward1: 100,
          reward2: 150,
          reward3: 200,
          todayEligibleReferrals: 3,
          todayCompletedCycles: 1,
          currentCycleCount: 0,
          nextPosition: 1,
          nextReward: 100,
          todayEarnings: 450,
          totalEligibleReferrals: 3,
          totalCompletedCycles: 1,
          totalEarnings: 450,
        },
      ],
    });

    const { container } = renderWithQuery(<Team />);

    expect(await screen.findByText("Basic Plan")).toBeTruthy();
    expect(screen.getByText("Silver Plan")).toBeTruthy();
    expect(screen.getByText("1/3 today")).toBeTruthy();
    expect(screen.getByText("0/3 today")).toBeTruthy();
    expect(screen.getByText(/Next: 2nd = ₹75/)).toBeTruthy();
    expect(screen.getByText(/Next: 1st = ₹100/)).toBeTruthy();
    expect(screen.getByText(/Completed cycles: 1 today · 2 total/)).toBeTruthy();
    expect(screen.getByText(/Daily cycle resets at 12:00 AM IST/i)).toBeTruthy();
    expect(screen.getByText(/2026-12-06/)).toBeTruthy();
    expect(screen.getByText("Today Eligible")).toBeTruthy();
    expect(screen.getByText("Completed Cycles")).toBeTruthy();
    expect(screen.getByText("Plan Rewards")).toBeTruthy();
    expect(screen.getByText(/Today ₹275 · Total ₹500/)).toBeTruthy();
    expect(screen.getByText(/Up to ₹200 per referral across 2 plans/i)).toBeTruthy();
    expect(screen.getByText("₹50")).toBeTruthy();
    expect(screen.getByText("₹75")).toBeTruthy();
    expect(container.querySelectorAll('[data-next="true"]')).toHaveLength(2);
    expect(screen.queryByText("₹100 + ₹150 + ₹200")).toBeNull();
    expect(getMock).toHaveBeenCalledTimes(1);
    expect(getMock).toHaveBeenCalledWith("/me/referrals");
  });

  it("shows empty fallback without hardcoded promo amounts when no plans are enabled", async () => {
    getMock.mockResolvedValue({
      inviteCode: "PB50RK",
      invitedBy: null,
      bonusEarned: 0,
      teamIncome: 0,
      referrals: [],
      planReferralSummary: {
        todayDate: "2026-12-06",
        todayEligibleReferrals: 0,
        todayCompletedCycles: 0,
        todayEarnings: 0,
        totalEligibleReferrals: 0,
        totalCompletedCycles: 0,
        totalEarnings: 0,
      },
      planReferrals: [],
    });

    renderWithQuery(<Team />);

    expect(await screen.findByText(/Plan referral rewards are not active right now/i)).toBeTruthy();
    expect(screen.getByText(/Earn Daily Level B, C & D Commissions/i)).toBeTruthy();
    expect(screen.queryByText("₹100 + ₹150 + ₹200")).toBeNull();
  });

  it("shows Paused badge for disabled plans with historical user earnings", async () => {
    getMock.mockResolvedValue({
      inviteCode: "PB50RK",
      invitedBy: null,
      bonusEarned: 150,
      teamIncome: 150,
      referrals: [],
      planReferralSummary: {
        todayDate: "2026-12-06",
        todayEligibleReferrals: 0,
        todayCompletedCycles: 0,
        todayEarnings: 0,
        totalEligibleReferrals: 2,
        totalCompletedCycles: 0,
        totalEarnings: 150,
      },
      planReferrals: [
        {
          planId: "3",
          planName: "Gold Plan",
          planPrice: 1000,
          enabled: false,
          reward1: 150,
          reward2: 200,
          reward3: 300,
          todayEligibleReferrals: 0,
          todayCompletedCycles: 0,
          currentCycleCount: 0,
          nextPosition: 1,
          nextReward: 0,
          todayEarnings: 0,
          totalEligibleReferrals: 2,
          totalCompletedCycles: 0,
          totalEarnings: 150,
        },
      ],
    });

    renderWithQuery(<Team />);

    expect(await screen.findByText("Gold Plan")).toBeTruthy();
    expect(screen.getByText("Paused")).toBeTruthy();
    expect(screen.getByText(/Completed cycles: 0 today · 0 total/)).toBeTruthy();
    expect(screen.getByText(/Today ₹0\.00 · Total ₹150/)).toBeTruthy();
    expect(screen.queryByText(/Next:/)).toBeNull();
  });

  it("hides user-scoped plan referral cards and shows Log In when unauthenticated", async () => {
    getMock.mockRejectedValue(new ApiError(401, "unauthorized", "Please log in."));

    renderWithQuery(<Team />);

    expect(await screen.findByText("Log In")).toBeTruthy();
    expect(screen.queryByText("Plan-Wise Referral Rewards")).toBeNull();
    expect(screen.queryByText("Copy Referral Link")).toBeNull();
  });

  it("computes user-scoped plan referral progress dynamically in synchronized Demo mode", () => {
    apiConfiguredMock.mockReturnValue(false);
    const todayIst = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    useOptionalDemoMock.mockReturnValue({
      currentUserId: "PB100231",
      users: [
        {
          id: "PB123456",
          name: "Riyaj Khan",
          mobile: "9876543210",
          joined: "2026-12-01T00:00:00Z",
          balance: 0,
          status: "active",
          kyc: "verified",
          password: "x",
          inviteCode: "PB50RK",
        },
        {
          id: "PB100231",
          name: "Rohit Sharma",
          mobile: "9812345670",
          joined: "2026-12-05T00:00:00Z",
          balance: 125,
          status: "active",
          kyc: "verified",
          password: "x",
          invite: "PB50RK",
          inviteCode: "PBRO0",
        },
        {
          id: "PB100368",
          name: "Priya Verma",
          mobile: "9812345671",
          joined: "2026-12-05T00:00:00Z",
          balance: 100,
          status: "active",
          kyc: "verified",
          password: "x",
          invite: "PBRO0",
          inviteCode: "PBPR1",
        },
      ],
      plans: [
        {
          id: "PL1",
          name: "Basic Plan",
          icon: "zap",
          price: 100,
          daily: 10,
          duration: 30,
          validity: "30 days",
          description: "Entry",
          status: "active",
          referralRewards: { enabled: true, reward1: 50, reward2: 75, reward3: 100 },
        },
      ],
      planReferralAwards: [
        {
          id: "PRA1",
          planId: "PL1",
          referrerId: "PB100231",
          referredId: "PB100368",
          rewardDate: todayIst,
          cycleNumber: 1,
          positionInCycle: 1,
          rewardAmount: 50,
          createdAt: "2026-12-06T08:00:00Z",
        },
        {
          id: "PRA2",
          planId: "PL1",
          referrerId: "PB100231",
          referredId: "PB999999",
          rewardDate: todayIst,
          cycleNumber: 1,
          positionInCycle: 2,
          rewardAmount: 75,
          createdAt: "2026-12-06T09:00:00Z",
        },
      ],
    });

    renderWithQuery(<Team />);

    expect(screen.getByText("Basic Plan")).toBeTruthy();
    expect(screen.getByText("2/3 today")).toBeTruthy();
    expect(screen.getByText(/Next: 3rd = ₹100/)).toBeTruthy();
    expect(screen.getByText(/Completed cycles: 0 today · 0 total/)).toBeTruthy();
    expect(screen.getByText(/Today ₹125 · Total ₹125/)).toBeTruthy();
    expect(screen.getByText("Priya Verma")).toBeTruthy();
    expect(screen.queryByText("₹100 + ₹150 + ₹200")).toBeNull();
    expect(getMock).not.toHaveBeenCalled();
  });

  it("hides plan KPI tiles and disables Copy Referral Link while loading", () => {
    getMock.mockImplementation(() => new Promise(() => {}));
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    renderWithQuery(<Team />);

    expect(screen.getByText("Loading plan referral rewards…")).toBeTruthy();
    expect(screen.queryByText("Today Eligible")).toBeNull();
    expect(screen.queryByText("Completed Cycles")).toBeNull();
    expect(screen.queryByText("Plan Rewards")).toBeNull();
    expect(screen.queryByText(/Earn Daily Level B, C & D Commissions/i)).toBeNull();

    const copyBtn = screen.getByRole("button", {
      name: /Copy Referral Link/i,
    }) as HTMLButtonElement;
    expect(copyBtn.disabled).toBe(true);
    fireEvent.click(copyBtn);
    expect(writeText).not.toHaveBeenCalled();
  });

  it("hides plan KPI tiles, disables copy on non-401 API error, and refetches on Retry", async () => {
    getMock
      .mockRejectedValueOnce(new ApiError(500, "server_error", "Temporary server failure"))
      .mockResolvedValueOnce({
        inviteCode: "PB50RK",
        invitedBy: null,
        bonusEarned: 150,
        teamIncome: 150,
        referrals: [],
        planReferralSummary: {
          todayDate: "2026-12-06",
          todayEligibleReferrals: 1,
          todayCompletedCycles: 0,
          todayEarnings: 50,
          totalEligibleReferrals: 2,
          totalCompletedCycles: 0,
          totalEarnings: 150,
        },
        planReferrals: [
          {
            planId: "1",
            planName: "Basic Plan",
            planPrice: 100,
            enabled: true,
            reward1: 50,
            reward2: 75,
            reward3: 100,
            todayEligibleReferrals: 1,
            todayCompletedCycles: 0,
            currentCycleCount: 1,
            nextPosition: 2,
            nextReward: 75,
            todayEarnings: 50,
            totalEligibleReferrals: 2,
            totalCompletedCycles: 0,
            totalEarnings: 150,
          },
        ],
      });

    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    renderWithQuery(<Team />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Temporary server failure");
    expect(screen.queryByText("Today Eligible")).toBeNull();
    expect(screen.queryByText("Completed Cycles")).toBeNull();
    expect(screen.queryByText("Plan Rewards")).toBeNull();
    expect(screen.queryByText(/Earn Daily Level B, C & D Commissions/i)).toBeNull();

    const copyBtn = screen.getByRole("button", {
      name: /Copy Referral Link/i,
    }) as HTMLButtonElement;
    expect(copyBtn.disabled).toBe(true);
    fireEvent.click(copyBtn);
    expect(writeText).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("Basic Plan")).toBeTruthy();
    expect(screen.getByText("Plan Rewards")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: /Copy Referral Link/i }) as HTMLButtonElement).disabled,
    ).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /Copy Referral Link/i }));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/signup?ref=PB50RK`);
    expect(getMock).toHaveBeenCalledTimes(2);
  });
});
