import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { RequestsPage } from "@/components/panel/requests";

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const getMock = vi.fn();
const postMock = vi.fn();
const invalidateAdminMoneyQueriesMock = vi.fn();
const invalidateMoneyQueriesMock = vi.fn();
const toastSuccess = vi.fn();
const toastError = vi.fn();

vi.mock("@/lib/api", () => ({
  apiConfigured: () => true,
  errMessage: (e: unknown, fallback = "Error") => (e instanceof Error ? e.message : fallback),
  invalidateAdminMoneyQueries: (...args: unknown[]) => invalidateAdminMoneyQueriesMock(...args),
  invalidateMoneyQueries: (...args: unknown[]) => invalidateMoneyQueriesMock(...args),
  api: {
    get: (...args: unknown[]) => getMock(...args),
    post: (...args: unknown[]) => postMock(...args),
  },
}));

vi.mock("@/lib/demo-store", () => ({
  downloadCsv: vi.fn(),
  fmtDate: (d: string) => d,
  useDemo: () => ({ requests: [], decide: vi.fn() }),
  useLookups: () => ({ user: () => undefined }),
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: (...args: unknown[]) => toastSuccess(...args),
    error: (...args: unknown[]) => toastError(...args),
  }),
}));

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Admin Deposit Management", () => {
  it("shows Mark Failed only on pending deposits and posts reason to /admin/deposits/:id/fail", async () => {
    getMock.mockImplementation((path: string) => {
      if (path === "/admin/me") {
        return Promise.resolve({ admin: { id: 1, username: "admin", name: "Admin", role: "admin" } });
      }
      if (path === "/admin/deposits") {
        return Promise.resolve({
          items: [
            { id: "DEP_PEND", userId: "PB1001", userName: "Asha", amount: 500, method: "MXPay", gatewayOrderNo: null, platformId: null, paymentLink: null, status: "pending", note: null, date: "2026-12-11T17:00:00Z", paidAt: null },
            { id: "DEP_OK", userId: "PB1002", userName: "Rohan", amount: 1000, method: "MXPay", gatewayOrderNo: null, platformId: "PF10", paymentLink: null, status: "success", note: null, date: "2026-12-11T16:00:00Z", paidAt: "2026-12-11T16:02:00Z" },
          ],
          counts: { pending: 1, success: 1, failed: 0 },
        });
      }
      return Promise.resolve({});
    });
    postMock.mockResolvedValueOnce({
      deposit: { id: "DEP_PEND", userId: "PB1001", userName: "Asha", amount: 500, method: "MXPay", gatewayOrderNo: null, platformId: null, paymentLink: null, status: "failed", note: "Customer did not complete UPI", date: "2026-12-11T17:00:00Z", paidAt: null },
    });

    renderWithQuery(<RequestsPage kind="deposit" />);

    expect(await screen.findByText("DEP_PEND")).toBeTruthy();
    expect(screen.getByText("DEP_OK")).toBeTruthy();

    const failButtons = screen.getAllByRole("button", { name: "Mark Failed" });
    expect(failButtons).toHaveLength(1);
    const firstFailButton = failButtons[0];
    if (!firstFailButton) throw new Error("Expected Mark Failed button");

    fireEvent.click(firstFailButton);
    expect(await screen.findByText("Deposit Request DEP_PEND")).toBeTruthy();

    const reasonInput = screen.getByLabelText(/failure reason/i);
    fireEvent.change(reasonInput, { target: { value: "Customer did not complete UPI" } });
    fireEvent.click(screen.getByRole("button", { name: "Mark Deposit Failed" }));

    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith("/admin/deposits/DEP_PEND/fail", { note: "Customer did not complete UPI" }),
    );
    expect(invalidateAdminMoneyQueriesMock).toHaveBeenCalled();
    expect(invalidateMoneyQueriesMock).toHaveBeenCalled();
    expect(toastSuccess).toHaveBeenCalled();
  });

  it("displays inline error if fail request rejects and hides Mark Failed for viewer role", async () => {
    getMock.mockImplementation((path: string) => {
      if (path === "/admin/me") {
        return Promise.resolve({ admin: { id: 1, username: "admin", name: "Admin", role: "super_admin" } });
      }
      if (path === "/admin/deposits") {
        return Promise.resolve({
          items: [
            { id: "DEP_RACE", userId: "PB1003", userName: "Mira", amount: 750, method: "MXPay", gatewayOrderNo: null, platformId: null, paymentLink: null, status: "pending", note: null, date: "2026-12-11T17:10:00Z", paidAt: null },
          ],
          counts: { pending: 1, success: 0, failed: 0 },
        });
      }
      return Promise.resolve({});
    });
    postMock.mockRejectedValueOnce(new Error("Only pending deposits can be marked as failed"));

    renderWithQuery(<RequestsPage kind="deposit" />);

    const failBtn = await screen.findByRole("button", { name: "Mark Failed" });
    fireEvent.click(failBtn);
    fireEvent.click(await screen.findByRole("button", { name: "Mark Deposit Failed" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Only pending deposits can be marked as failed");
    expect(toastError).toHaveBeenCalledWith("Only pending deposits can be marked as failed");

    cleanup();
    vi.clearAllMocks();

    getMock.mockImplementation((path: string) => {
      if (path === "/admin/me") {
        return Promise.resolve({ admin: { id: 2, username: "viewer", name: "Viewer", role: "viewer" } });
      }
      if (path === "/admin/deposits") {
        return Promise.resolve({
          items: [
            { id: "DEP_VIEW", userId: "PB1004", userName: "Dev", amount: 250, method: "MXPay", gatewayOrderNo: null, platformId: null, paymentLink: null, status: "pending", note: null, date: "2026-12-11T17:20:00Z", paidAt: null },
          ],
          counts: { pending: 1, success: 0, failed: 0 },
        });
      }
      return Promise.resolve({});
    });

    renderWithQuery(<RequestsPage kind="deposit" />);
    expect(await screen.findByText("DEP_VIEW")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Mark Failed" })).toBeNull();
  });
});

