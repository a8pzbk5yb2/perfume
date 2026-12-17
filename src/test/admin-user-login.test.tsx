import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { UserDialog, UsersPage } from "@/routes/admin.users";

const getMock = vi.fn();
const postMock = vi.fn();
const navMock = vi.fn();
const setApiUserMock = vi.fn();
const impersonateDemoUserMock = vi.fn();
const resetUserSessionQueriesSpy = vi.fn();
const toastSuccess = vi.fn();
const toastError = vi.fn();
let mockReal = true;

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  useNavigate: () => navMock,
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
  apiConfigured: () => mockReal,
  invalidateAdminMoneyQueries: vi.fn(),
  resetUserSessionQueries: (qc: QueryClient) => {
    resetUserSessionQueriesSpy(qc);
    qc.removeQueries({ predicate: q => String(q.queryKey[0] ?? "").startsWith("me-") });
  },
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
  useDemo: () => ({
    users: [
      { id: "PB1", name: "Riyaj", mobile: "9876543210", status: "active", joined: "2026-12-01", balance: 500, inviteCode: "PB1", kyc: "verified", password: "demo" },
    ],
    transactions: [],
    setApiUser: (...args: unknown[]) => setApiUserMock(...args),
    impersonateDemoUser: (...args: unknown[]) => impersonateDemoUserMock(...args),
  }),
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: (...args: unknown[]) => toastSuccess(...args),
    error: (...args: unknown[]) => toastError(...args),
  }),
}));

function renderWithQuery(ui: ReactNode, qc?: QueryClient) {
  const client = qc ?? new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { client, ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>) };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mockReal = true;
});

describe("Admin Direct User Login", () => {
  it("logs admin directly into an active user session, clears stale user cache, and navigates home", async () => {
    getMock.mockImplementation((path: string) => {
      if (path === "/admin/me") {
        return Promise.resolve({ admin: { id: 1, username: "admin1", name: "Admin", role: "admin" } });
      }
      if (path.startsWith("/admin/users")) {
        return Promise.resolve({
          items: [
            { id: "PB1001", name: "Riyaj", mobile: "9876543210", status: "active", joined: "2026-12-01T00:00:00Z", displayName: "Riyaj", city: "Delhi", inviteCode: "PB1001", balance: 500 },
            { id: "PB1002", name: "Blocked User", mobile: "9876543211", status: "blocked", joined: "2026-12-01T00:00:00Z", displayName: "Blocked User", city: "", inviteCode: "PB1002", balance: 0 },
          ],
          total: 2,
          page: 1,
          perPage: 15,
          counts: { total: 2, active: 1, inactive: 0, blocked: 1 },
        });
      }
      return Promise.resolve({});
    });
    postMock.mockResolvedValueOnce({
      user: { id: "PB1001", name: "Riyaj", mobile: "9876543210", status: "active", joined: "2026-12-01T00:00:00Z" },
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(["me-dashboard"], { user: { id: "PREV_USER" } });

    renderWithQuery(<UsersPage />, qc);

    const blockedBtn = await screen.findByRole("button", { name: "Direct login Blocked User" });
    fireEvent.click(blockedBtn);
    expect(toastError).toHaveBeenCalledWith("Unblock this user before logging in as them");
    expect(postMock).not.toHaveBeenCalled();

    const activeBtn = screen.getByRole("button", { name: "Direct login Riyaj" });
    fireEvent.click(activeBtn);

    await waitFor(() => expect(postMock).toHaveBeenCalledWith("/admin/users/PB1001/login"));
    expect(setApiUserMock).toHaveBeenCalledWith(expect.objectContaining({ id: "PB1001", name: "Riyaj" }));
    expect(resetUserSessionQueriesSpy).toHaveBeenCalledWith(qc);
    expect(qc.getQueryData(["me-dashboard"])).toBeUndefined();
    expect(toastSuccess).toHaveBeenCalledWith("Logged in as Riyaj");
    expect(navMock).toHaveBeenCalledWith({ to: "/" });
  });

  it("hides direct login controls for viewer admins and wires Login as User in profile modal & demo mode", async () => {
    getMock.mockImplementation((path: string) => {
      if (path === "/admin/me") {
        return Promise.resolve({ admin: { id: 2, username: "viewer1", name: "Viewer", role: "viewer" } });
      }
      if (path.startsWith("/admin/users")) {
        return Promise.resolve({
          items: [
            { id: "PB1001", name: "Riyaj", mobile: "9876543210", status: "active", joined: "2026-12-01T00:00:00Z", displayName: "Riyaj", city: "Delhi", inviteCode: "INV1001", balance: 500 },
          ],
          total: 1,
          page: 1,
          perPage: 15,
          counts: { total: 1, active: 1, inactive: 0, blocked: 0 },
        });
      }
      return Promise.resolve({});
    });

    renderWithQuery(<UsersPage />);
    expect(await screen.findByText("Riyaj")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Direct login/i })).toBeNull();

    cleanup();
    const onDirectLogin = vi.fn();
    renderWithQuery(
      <UserDialog
        mode={{
          kind: "view",
          u: { id: "PB1001", name: "Riyaj", mobile: "9876543210", status: "active", joined: "2026-12-01T00:00:00Z" },
        }}
        real
        canManageAdmin
        onDirectLogin={onDirectLogin}
        close={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: /Login as User/i }));
    expect(onDirectLogin).toHaveBeenCalledWith(expect.objectContaining({ id: "PB1001" }));

    cleanup();
    mockReal = false;
    impersonateDemoUserMock.mockReturnValue(null);
    renderWithQuery(<UsersPage />);
    fireEvent.click(screen.getByRole("button", { name: "Direct login Riyaj" }));
    expect(impersonateDemoUserMock).toHaveBeenCalledWith("PB1");
    expect(navMock).toHaveBeenCalledWith({ to: "/" });
  });
});
