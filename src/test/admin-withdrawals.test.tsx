import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { WithdrawalManagement } from "@/routes/admin.withdrawals";

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const getMock = vi.fn();
const postMock = vi.fn();
const putMock = vi.fn();
const toastSuccess = vi.fn();
const toastError = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
}));

vi.mock("@/lib/api", () => ({
  WITHDRAWAL_STATUSES: ["PENDING_ADMIN_APPROVAL", "REJECTED", "APPROVED", "PROCESSING", "SUCCESS", "FAILED", "API_UNKNOWN"],
  apiConfigured: () => true,
  errMessage: (e: unknown, fallback = "Error") => (e instanceof Error ? e.message : fallback),
  invalidateAdminMoneyQueries: vi.fn(),
  invalidateMoneyQueries: vi.fn(),
  api: {
    get: (...args: unknown[]) => getMock(...args),
    post: (...args: unknown[]) => postMock(...args),
    put: (...args: unknown[]) => putMock(...args),
  },
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: (...a: unknown[]) => toastSuccess(...a),
    error: (...a: unknown[]) => toastError(...a),
  }),
}));

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const baseRow = {
  id: "WDR261205001",
  userId: "PB1001",
  userName: "Riyaj",
  amount: 264,
  feePercent: 6,
  feeAmount: 15.84,
  netPayout: 248.16,
  bankName: "HDFC Bank",
  accountNumber: "•••• 7890",
  accountName: "Riyaj",
  ifsc: "HDFC0001234",
  status: "PENDING_ADMIN_APPROVAL" as string,
  note: "",
  date: "2026-12-05T08:00:00Z",
};

const basePage = (items: typeof baseRow[] = [baseRow], payoutReady = true, payoutMessage = "") => ({
  items,
  counts: { pending: items.length, processing: 0, success: 0, rejected: 0, failed: 0, PENDING_ADMIN_APPROVAL: items.length },
  totals: { requests: items.length, requestedAmount: 264, successfulBankPayouts: 0, feesEarned: 0, amountRefunded: 0 },
  settings: { withdrawalsEnabled: true, feeEnabled: true, feeBasisPoints: 600, minimum: 100, maximum: 500000 },
  payoutReady,
  payoutMessage,
  page: 1,
  perPage: 50,
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("WithdrawalManagement error display", () => {
  it("renders inline modal and page alerts when approval submission fails", async () => {
    getMock.mockImplementation((url: string) => {
      if (url === "/admin/me") return Promise.resolve({ admin: { id: 1, username: "super", name: "Super", role: "super_admin" } });
      return Promise.resolve(basePage());
    });
    postMock.mockRejectedValueOnce(new Error("MXPAY_API_KEY is not configured in the server environment"));

    renderWithQuery(<WithdrawalManagement />);

    const approveBtn = await screen.findByRole("button", { name: "Approve" });
    fireEvent.click(approveBtn);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm Approval" }));

    await waitFor(() => {
      const alerts = screen.getAllByRole("alert");
      expect(alerts.some((el) => el.textContent?.includes("MXPAY_API_KEY is not configured in the server environment"))).toBe(true);
    });
    expect(toastError).toHaveBeenCalledWith("MXPAY_API_KEY is not configured in the server environment");
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("displays MXPay error banner and row error instead of success toast when gateway returns API_UNKNOWN", async () => {
    const mxErr = "MXPay error: Insufficient balance (HTTP 400). Funds remain locked; verify status before any action.";
    let currentItems = [baseRow];
    getMock.mockImplementation((url: string) => {
      if (url === "/admin/me") return Promise.resolve({ admin: { id: 1, username: "super", name: "Super", role: "super_admin" } });
      return Promise.resolve(basePage(currentItems));
    });
    postMock.mockImplementationOnce(() => {
      const updated = { ...baseRow, status: "API_UNKNOWN" as const, note: mxErr };
      currentItems = [updated];
      return Promise.resolve({ withdrawal: updated });
    });

    renderWithQuery(<WithdrawalManagement />);

    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm Approval" }));

    await waitFor(() => {
      expect(toastError).toHaveBeenCalledWith(mxErr);
      expect(toastSuccess).not.toHaveBeenCalled();
      expect(screen.getAllByText(mxErr).length).toBeGreaterThanOrEqual(1);
    });
  });

  it("displays Verify Status error on the page when reconciliation fails", async () => {
    const row = { ...baseRow, status: "API_UNKNOWN" as const, note: "Needs manual check" };
    getMock.mockImplementation((url: string) => {
      if (url === "/admin/me") return Promise.resolve({ admin: { id: 1, username: "super", name: "Super", role: "super_admin" } });
      return Promise.resolve(basePage([row]));
    });
    postMock.mockRejectedValueOnce(new Error("MXPay order-status API contract is not configured. No retry or refund was made."));

    renderWithQuery(<WithdrawalManagement />);

    fireEvent.click(await screen.findByRole("button", { name: /Verify Status/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("MXPay order-status API contract is not configured");
      expect(toastError).toHaveBeenCalled();
    });
  });

  it("displays inline error when Reject submission fails", async () => {
    getMock.mockImplementation((url: string) => {
      if (url === "/admin/me") return Promise.resolve({ admin: { id: 1, username: "super", name: "Super", role: "super_admin" } });
      return Promise.resolve(basePage());
    });
    postMock.mockRejectedValueOnce(new Error("Only requests pending approval can be rejected"));

    renderWithQuery(<WithdrawalManagement />);

    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    fireEvent.change(await screen.findByLabelText("Rejection Reason"), { target: { value: "Invalid IFSC code" } });
    fireEvent.click(await screen.findByRole("button", { name: /Confirm Rejection/i }));

    await waitFor(() => {
      const alerts = screen.getAllByRole("alert");
      expect(alerts.some((el) => el.textContent?.includes("Only requests pending approval can be rejected"))).toBe(true);
      expect(toastError).toHaveBeenCalledWith("Only requests pending approval can be rejected");
    });
  });
});
