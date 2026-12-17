import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { Deposit, derivePlanRechargeAmounts } from "@/routes/deposit";

const getMock = vi.fn();
const postMock = vi.fn();
const navMock = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  useNavigate: () => navMock,
  Link: ({ children, to, className }: { children: ReactNode; to: string; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/pb/shell", () => ({
  GreenHeader: ({ title }: { title: string }) => <header>{title}</header>,
  MobileShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  meta: () => ({}),
}));

vi.mock("@/lib/api", () => ({
  ApiError: class extends Error {
    constructor(public status: number, public code: string, message: string, public fields: Record<string, string> = {}) {
      super(message);
    }
  },
  apiConfigured: () => true,
  invalidateMoneyQueries: vi.fn(),
  errMessage: (e: unknown, fallback = "Something went wrong") => (e instanceof Error ? e.message : fallback),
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

const originalLocation = window.location;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  Object.defineProperty(window, "location", { value: originalLocation, configurable: true });
});

describe("Deposit page & plan-driven amounts", () => {
  it("derives sorted unique active plan prices within deposit bounds", () => {
    expect(
      derivePlanRechargeAmounts([
        { price: 1500, status: "active" },
        { price: 500, status: "active" },
        { price: 500, status: "active" },
        { price: 50, status: "active" },
        { price: 900000, status: "active" },
        { price: 999, status: "inactive" },
        { price: 250, status: "active" },
      ]),
    ).toEqual([250, 500, 1500]);

    expect(derivePlanRechargeAmounts([])).toEqual([100, 500, 1000, 2000]);
  });

  it("hides MXPay branding and displays quick recharge buttons matching active plans", async () => {
    getMock.mockImplementation((path: string) => {
      if (path === "/me/wallet") {
        return Promise.resolve({
          wallet: { depositBalance: 0, withdrawableBalance: 0, availableBalance: 0, totalDeposited: 0, totalEarned: 0, totalWithdrawn: 0 },
          bankAccounts: [],
          recentTransactions: [],
        });
      }
      if (path === "/plans") {
        return Promise.resolve({
          plans: [
            { id: "1", name: "Starter", icon: "zap", price: 250, daily: 25, duration: 30, description: "", status: "active", sortOrder: 1 },
            { id: "2", name: "Growth", icon: "star", price: 750, daily: 80, duration: 30, description: "", status: "active", sortOrder: 2 },
            { id: "3", name: "Paused", icon: "crown", price: 999, daily: 100, duration: 30, description: "", status: "inactive", sortOrder: 3 },
            { id: "4", name: "Wealth", icon: "crown", price: 1500, daily: 170, duration: 45, description: "", status: "active", sortOrder: 4 },
            { id: "5", name: "VIP", icon: "gem", price: 3000, daily: 360, duration: 60, description: "", status: "active", sortOrder: 5 },
          ],
        });
      }
      return Promise.resolve({});
    });

    postMock.mockResolvedValue({
      deposit: { id: "DEP101", amount: 1500, method: "MXPay", gatewayOrderNo: null, platformId: null, paymentLink: "https://pay.example/DEP101", status: "pending", date: "2026-12-02T00:00:00Z", paidAt: null },
      paymentLink: "https://pay.example/DEP101",
    });

    const assignSpy = vi.fn();
    Object.defineProperty(window, "location", {
      value: { search: "", assign: assignSpy },
      configurable: true,
    });

    renderWithQuery(<Deposit />);

    expect(await screen.findByText("Supported Payment Options:")).toBeTruthy();
    expect(screen.queryByText(/MXPay/i)).toBeNull();
    expect(screen.getByText("UPI")).toBeTruthy();
    expect(screen.getByText("Google Pay / PhonePe / Paytm")).toBeTruthy();
    expect(screen.queryByText("Bank Transfer")).toBeNull();
    expect(screen.queryByText("Debit / Credit Card")).toBeNull();
    expect(screen.queryByText("Wallet")).toBeNull();
    expect(screen.getByText(/important payment notice/i)).toBeTruthy();
    expect(screen.getByText(/महत्वपूर्ण सूचना/)).toBeTruthy();
    expect(
      screen.getByText(/if any payment gets stuck, please do not panic and do not create multiple orders/i),
    ).toBeTruthy();
    expect(screen.getByText(/makes it difficult for us to verify and check your order/i)).toBeTruthy();
    expect(screen.getByText(/यदि आपका कोई पेमेंट अटक जाता है.*घबराएँ नहीं.*बार-बार नया ऑर्डर न बनाएँ/)).toBeTruthy();
    expect(screen.getByText(/ऑर्डर की जांच करने में समस्या आती है/)).toBeTruthy();

    expect(await screen.findByRole("button", { name: "₹250" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "₹750" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "₹1,500" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "₹3,000" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "₹999" })).toBeNull();
    expect(screen.queryByRole("button", { name: "₹5,000" })).toBeNull();

    const input = screen.getByLabelText("Enter Amount") as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe("250"));

    fireEvent.click(screen.getByRole("button", { name: "₹1,500" }));
    expect(input.value).toBe("1500");

    fireEvent.click(screen.getByRole("button", { name: "Proceed to Pay" }));
    await waitFor(() => expect(postMock).toHaveBeenCalledWith("/me/deposits", { amount: 1500 }));
    expect(await screen.findByRole("link", { name: "Open payment checkout" })).toBeTruthy();
    expect(screen.queryByText(/MXPay/i)).toBeNull();
  });

  it("pre-fills amount from ?amount= query parameter", async () => {
    Object.defineProperty(window, "location", {
      value: { search: "?amount=1000", assign: vi.fn() },
      configurable: true,
    });
    getMock.mockImplementation((path: string) => {
      if (path === "/me/wallet") {
        return Promise.resolve({ wallet: { depositBalance: 0, withdrawableBalance: 0, availableBalance: 0, totalDeposited: 0, totalEarned: 0, totalWithdrawn: 0 }, bankAccounts: [], recentTransactions: [] });
      }
      if (path === "/plans") {
        return Promise.resolve({
          plans: [
            { id: "1", name: "Basic", icon: "zap", price: 100, daily: 10, duration: 30, description: "", status: "active", sortOrder: 1 },
            { id: "2", name: "Gold", icon: "crown", price: 1000, daily: 130, duration: 45, description: "", status: "active", sortOrder: 2 },
          ],
        });
      }
      return Promise.resolve({});
    });

    renderWithQuery(<Deposit />);
    const input = screen.getByLabelText("Enter Amount") as HTMLInputElement;
    expect(input.value).toBe("1000");
    expect(await screen.findByRole("button", { name: "₹1,000" })).toBeTruthy();
    expect(input.value).toBe("1000");
  });
});
