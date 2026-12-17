import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { TransactionHistory } from "@/routes/history";
import { WalletPage } from "@/routes/wallet";
import { Withdraw } from "@/routes/withdraw";

const getMock = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  useNavigate: () => vi.fn(),
  Link: ({ children, to, search, className }: { children: ReactNode; to: string; search?: { tab?: string }; className?: string }) => (
    <a href={search?.tab ? `${to}?tab=${search.tab}` : to} className={className}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/pb/signed-in", () => ({
  SignedIn: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/pb/shell", () => ({
  EmptyState: ({ text }: { text: string }) => <p>{text}</p>,
  GreenHeader: ({ title }: { title: string }) => <header>{title}</header>,
  MobileShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PageBar: ({ title }: { title: string }) => <header>{title}</header>,
  Pills: ({ items, value, onChange }: { items: readonly string[]; value: string; onChange: (v: never) => void }) => (
    <div>
      {items.map(i => (
        <button key={i} type="button" aria-pressed={value === i} onClick={() => onChange(i as never)}>
          {i}
        </button>
      ))}
    </div>
  ),
  meta: () => ({}),
}));

vi.mock("@/components/pb/withdrawal-detail", () => ({
  WithdrawalDetails: ({ id }: { id: string | null }) => (id ? <div data-testid="withdrawal-detail">{id}</div> : null),
}));

vi.mock("@/components/panel/bank-accounts", () => ({
  AddBankDialog: () => null,
}));

vi.mock("@/lib/use-me", () => ({
  useMe: () => ({
    d: { transactions: [] },
    me: { id: "PB123456", name: "Riyaj", balance: 1000 },
  }),
}));

vi.mock("@/lib/api", () => ({
  ApiError: class extends Error {
    constructor(public status: number, public code: string, message: string) {
      super(message);
    }
  },
  apiConfigured: () => true,
  invalidateMoneyQueries: vi.fn(),
  errMessage: (e: unknown, fallback = "Error") => (e instanceof Error ? e.message : fallback),
  api: {
    get: (...args: unknown[]) => getMock(...args),
    post: vi.fn(),
  },
}));

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.clearAllMocks();
});

describe("Unified Transaction History and Withdrawal links", () => {
  it("shows pending, processing, success, and failed statuses on requests in Transaction History and opens details", async () => {
    getMock.mockImplementation((path: string) => {
      if (path === "/me/transactions") {
        return Promise.resolve({
          transactions: [
            { id: "TX1", type: "Withdrawal", rawType: "withdrawal", bucket: "withdrawable", direction: "debit", amount: 500, balanceAfter: 500, ref: "WDR001", status: "pending", note: "Awaiting approval", date: "2026-12-05T02:00:00Z" },
            { id: "TX2", type: "Withdrawal", rawType: "withdrawal", bucket: "withdrawable", direction: "debit", amount: 800, balanceAfter: 200, ref: "WDR002", status: "processing", note: "Payout sent to bank", date: "2026-12-05T01:00:00Z" },
            { id: "TX3", type: "Withdrawal", rawType: "withdrawal", bucket: "withdrawable", direction: "debit", amount: 1200, balanceAfter: 0, ref: "WDR003", status: "success", note: "Bank payout completed", date: "2026-12-04T12:00:00Z" },
            { id: "TX4", type: "Withdrawal", rawType: "withdrawal", bucket: "withdrawable", direction: "debit", amount: 300, balanceAfter: 300, ref: "WDR004", status: "failed", note: "Rejected", date: "2026-12-04T10:00:00Z" },
          ],
        });
      }
      return Promise.resolve({});
    });

    renderWithQuery(<TransactionHistory initialTab="Withdrawal" />);

    expect(await screen.findByText(/WDR001 ·/i)).toBeTruthy();
    expect(screen.getByText("Pending")).toBeTruthy();
    expect(screen.getByText("Processing")).toBeTruthy();
    expect(screen.getByText("Success")).toBeTruthy();
    expect(screen.getByText("Failed")).toBeTruthy();

    fireEvent.click(screen.getAllByRole("button", { name: /Details/i })[1]!);
    await waitFor(() => expect(screen.getByTestId("withdrawal-detail")).toHaveTextContent("WDR002"));
  });

  it("removes separate Withdrawal History link from Wallet and points Withdraw directly to Transaction History", async () => {
    getMock.mockImplementation((path: string) => {
      if (path === "/me/wallet") {
        return Promise.resolve({
          wallet: { depositBalance: 500, withdrawableBalance: 1000, pendingWithdrawalBalance: 0, availableBalance: 1500, totalDeposited: 500, totalEarned: 1000, totalWithdrawn: 0 },
          bankAccounts: [],
        });
      }
      if (path === "/me/withdrawal-settings") {
        return Promise.resolve({ settings: { feeEnabled: true, feeBasisPoints: 500, minimum: 100, maximum: 50000 } });
      }
      return Promise.resolve({});
    });

    renderWithQuery(<WalletPage />);
    expect(await screen.findByText("Transaction History")).toBeTruthy();
    expect(screen.queryByText("Withdrawal History")).toBeNull();
    expect(screen.getByRole("link", { name: /Transaction History/i }).getAttribute("href")).toBe("/history");

    cleanup();

    renderWithQuery(<Withdraw />);
    expect(await screen.findByRole("link", { name: /Transaction History/i })).toHaveAttribute("href", "/history?tab=Withdrawal");
    expect(screen.queryByRole("link", { name: /Withdrawal History/i })).toBeNull();
  });

  it("shows paused banner and disables submit on Withdraw when admin turns off Allow Withdrawals", async () => {
    getMock.mockImplementation((path: string) => {
      if (path === "/me/wallet") {
        return Promise.resolve({
          wallet: { depositBalance: 0, withdrawableBalance: 1000, pendingWithdrawalBalance: 0, availableBalance: 1000, totalDeposited: 0, totalEarned: 1000, totalWithdrawn: 0 },
          bankAccounts: [],
        });
      }
      if (path === "/me/withdrawal-settings") {
        return Promise.resolve({ settings: { withdrawalsEnabled: false, feeEnabled: true, feeBasisPoints: 500, minimum: 100, maximum: 50000 } });
      }
      return Promise.resolve({});
    });

    renderWithQuery(<Withdraw />);
    expect(await screen.findByText(/Withdrawals are currently paused by admin/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Withdrawals Paused/i })).toBeDisabled();
  });
});
