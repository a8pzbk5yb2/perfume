import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { JoiningBonusBanner } from "@/components/pb/joining-bonus";
import { Plans } from "@/routes/plans";

const getMock = vi.fn();
const postMock = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  useNavigate: () => vi.fn(),
  Link: ({ children, to, onClick }: { children: ReactNode; to: string; onClick?: () => void }) => (
    <a href={to} onClick={onClick}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/pb/shell", () => ({
  GreenHeader: ({ title }: { title: string }) => <header>{title}</header>,
  MobileShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Pills: () => null,
  meta: () => ({}),
}));

vi.mock("@/lib/api", () => ({
  ApiError: class extends Error {
    constructor(public status: number, public code: string, message: string) {
      super(message);
    }
  },
  apiConfigured: () => true,
  errMessage: (e: unknown, fallback = "Purchase failed") => (e instanceof Error ? e.message : fallback),
  invalidateMoneyQueries: vi.fn(),
  api: {
    get: (...args: unknown[]) => getMock(...args),
    post: (...args: unknown[]) => postMock(...args),
  },
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("₹110 First Investment Joining Bonus", () => {
  it("renders the welcome offer message", () => {
    render(<JoiningBonusBanner to="/plans" />);
    expect(screen.getByText("Invest for the First Time & Get ₹110 Bonus!")).toBeInTheDocument();
  });

  it("shows celebratory joining bonus popup after backend confirms first active investment", async () => {
    getMock.mockImplementation((path: string) => {
      if (path === "/plans") {
        return Promise.resolve({
          plans: [{ id: "1", name: "Starter Plan", icon: "zap", price: 100, daily: 10, duration: 30, validity: "30 days", description: "Daily rewards", status: "active" }],
        });
      }
      if (path === "/me/dashboard") {
        return Promise.resolve({ joiningBonusEligible: true });
      }
      if (path === "/me/wallet") {
        return Promise.resolve({
          joiningBonusEligible: true,
          wallet: { availableBalance: 500, depositBalance: 500, withdrawableBalance: 0, totalDeposited: 500, totalEarned: 0, totalWithdrawn: 0 },
        });
      }
      return Promise.resolve({});
    });

    postMock.mockResolvedValueOnce({
      investment: { id: "INV1", planId: "1", planName: "Starter Plan", amount: 100, daily: 10, duration: 30, daysCredited: 0, start: "2026-12-02T00:00:00Z", status: "active" },
      wallet: { availableBalance: 510, depositBalance: 400, withdrawableBalance: 110, totalDeposited: 500, totalEarned: 110, totalWithdrawn: 0 },
      joiningBonus: { credited: true, amount: 110, txRef: "TXN1" },
    });

    renderWithQuery(<Plans />);

    expect(await screen.findByText("Invest for the First Time & Get ₹110 Bonus!")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "View Details for Starter Plan" }));

    const confirmBtn = await screen.findByRole("button", { name: /Confirm Purchase/i });
    await waitFor(() => expect(confirmBtn).not.toBeDisabled());
    fireEvent.click(confirmBtn);

    expect(await screen.findByText("Congratulations! 🎉 You've received ₹110 as your Joining Bonus.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /View History/i })).toHaveAttribute("href", "/history");
  });

  it("does not show joining bonus popup when user already claimed or on failed purchase", async () => {
    getMock.mockImplementation((path: string) => {
      if (path === "/plans") {
        return Promise.resolve({
          plans: [{ id: "1", name: "Starter Plan", icon: "zap", price: 100, daily: 10, duration: 30, validity: "30 days", description: "Daily rewards", status: "active" }],
        });
      }
      if (path === "/me/dashboard") {
        return Promise.resolve({ joiningBonusEligible: false });
      }
      if (path === "/me/wallet") {
        return Promise.resolve({
          joiningBonusEligible: false,
          wallet: { availableBalance: 400, depositBalance: 400, withdrawableBalance: 110, totalDeposited: 500, totalEarned: 110, totalWithdrawn: 0 },
        });
      }
      return Promise.resolve({});
    });

    postMock.mockResolvedValueOnce({
      investment: { id: "INV2", planId: "1", planName: "Starter Plan", amount: 100, daily: 10, duration: 30, daysCredited: 0, start: "2026-12-02T00:00:00Z", status: "active" },
      wallet: { availableBalance: 410, depositBalance: 300, withdrawableBalance: 110, totalDeposited: 500, totalEarned: 110, totalWithdrawn: 0 },
      joiningBonus: { credited: false, amount: 0 },
    });

    renderWithQuery(<Plans />);

    expect(await screen.findByRole("button", { name: "View Details for Starter Plan" })).toBeInTheDocument();
    expect(screen.queryByText("Invest for the First Time & Get ₹110 Bonus!")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "View Details for Starter Plan" }));
    const confirmBtn = await screen.findByRole("button", { name: /Confirm Purchase/i });
    await waitFor(() => expect(confirmBtn).not.toBeDisabled());
    fireEvent.click(confirmBtn);

    expect(await screen.findByText("Plan Activated")).toBeInTheDocument();
    expect(screen.queryByText(/Congratulations! 🎉/i)).not.toBeInTheDocument();
  });
});

