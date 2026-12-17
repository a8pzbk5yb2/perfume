import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { UserDialog } from "@/routes/admin.users";

const getMock = vi.fn();
const postMock = vi.fn();
const invalidateSpy = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
}));

vi.mock("@/components/pb/shell", () => ({
  meta: () => ({}),
}));

vi.mock("@/lib/api", () => ({
  ApiError: class extends Error {
    constructor(public status: number, public code: string, message: string, public fields: Record<string, string> = {}) {
      super(message);
    }
  },
  apiConfigured: () => true,
  invalidateAdminMoneyQueries: (...args: unknown[]) => invalidateSpy(...args),
  errMessage: (e: unknown, fallback = "Something went wrong") => (e instanceof Error ? e.message : fallback),
  api: {
    get: (...args: unknown[]) => getMock(...args),
    post: (...args: unknown[]) => postMock(...args),
    put: vi.fn(),
  },
}));

vi.mock("@/lib/demo-store", () => ({
  downloadCsv: vi.fn(),
  fmtDate: (s: string) => s,
  useDemo: () => ({ users: [], transactions: [] }),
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

describe("Admin Users wallet credit/debit modal", () => {
  it("selects Deposit or Withdrawable wallet bucket, credits and debits funds, and blocks overdraft", async () => {
    let walletState = {
      depositBalance: 100,
      withdrawableBalance: 250,
      availableBalance: 350,
      totalDeposited: 100,
      totalEarned: 250,
      totalWithdrawn: 0,
    };

    getMock.mockImplementation(() =>
      Promise.resolve({
        user: {
          id: "PB1001",
          name: "Riyaj",
          mobile: "9876543210",
          status: "active",
          joined: "2026-12-01T00:00:00Z",
          lastLogin: null,
          displayName: "Riyaj",
          city: "Mumbai",
          inviteCode: "PB1001",
          balance: walletState.availableBalance,
          invitedWith: null,
          referredBy: null,
          referralCount: 0,
          wallet: walletState,
          transactions: [],
        },
      }),
    );

    postMock.mockImplementation((_path: string, body: { direction: "credit" | "debit"; bucket: "deposit" | "withdrawable"; amount: number; note?: string }) => {
      const delta = body.direction === "credit" ? body.amount : -body.amount;
      walletState = {
        ...walletState,
        depositBalance: body.bucket === "deposit" ? walletState.depositBalance + delta : walletState.depositBalance,
        withdrawableBalance: body.bucket === "withdrawable" ? walletState.withdrawableBalance + delta : walletState.withdrawableBalance,
        availableBalance: walletState.availableBalance + delta,
      };
      return Promise.resolve({
        wallet: walletState,
        balance: walletState.availableBalance,
        transaction: {
          id: "TXN999",
          type: "Adjustment",
          rawType: "admin_adjust",
          bucket: body.bucket,
          direction: body.direction,
          amount: body.amount,
          balanceAfter: walletState.availableBalance,
          ref: "ADJ999",
          status: "success",
          note: body.note ?? "",
          date: "2026-12-03T00:00:00Z",
        },
      });
    });

    renderWithQuery(
      <UserDialog
        mode={{
          kind: "wallet",
          u: { id: "PB1001", name: "Riyaj", mobile: "9876543210", status: "active", joined: "2026-12-01T00:00:00Z", balance: 350 },
        }}
        real
        close={vi.fn()}
      />,
    );

    expect(await screen.findByText(/Deposit: ₹100(\.00)? · Withdrawable: ₹250(\.00)?/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Amount (₹)"), { target: { value: "500" } });
    fireEvent.change(screen.getByLabelText("Reason / Note (optional)"), { target: { value: "Top-up" } });
    fireEvent.click(screen.getByRole("button", { name: "Credit Deposit Wallet" }));

    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith("/admin/users/PB1001/wallet", {
        direction: "credit",
        bucket: "deposit",
        amount: 500,
        note: "Top-up",
      }),
    );
    expect(invalidateSpy).toHaveBeenCalled();
    expect(await screen.findByText(/Deposit: ₹600(\.00)? · Withdrawable: ₹250(\.00)?/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Debit \(-\)/i }));
    fireEvent.click(screen.getByRole("button", { name: /Withdrawable/i }));
    fireEvent.change(screen.getByLabelText("Amount (₹)"), { target: { value: "300" } });
    fireEvent.click(screen.getByRole("button", { name: "Debit Withdrawable Wallet" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Insufficient withdrawable balance to debit");
    expect(postMock).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText("Amount (₹)"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "Debit Withdrawable Wallet" }));

    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith("/admin/users/PB1001/wallet", {
        direction: "debit",
        bucket: "withdrawable",
        amount: 100,
      }),
    );
    expect(await screen.findByText(/Deposit: ₹600(\.00)? · Withdrawable: ₹150(\.00)?/)).toBeTruthy();
  });
});

