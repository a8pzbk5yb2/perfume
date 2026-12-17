import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { Home } from "@/routes/index";

const getMock = vi.fn();
let mockReal = true;
let mockDemoState: {
  currentUserId: string | null;
  users: { id: string; name: string; balance: number }[];
  requests: { userId: string; kind: "deposit" | "withdrawal"; status: string }[];
  transactions: { userId: string; type: string; status: string }[];
  support: { whatsappGroupUrl?: string; pdfUrl?: string };
} | null = null;

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  Link: ({ children, to, className }: { children: ReactNode; to: string; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/pb/shell", () => ({
  Logo: () => <span>Fruitgo</span>,
  MobileShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  meta: () => ({}),
}));

vi.mock("@/components/pb/joining-bonus", () => ({
  JoiningBonusBanner: () => null,
}));

vi.mock("@/lib/api", () => ({
  ApiError: class extends Error {
    constructor(public status: number, public code: string, message: string) {
      super(message);
    }
  },
  apiConfigured: () => mockReal,
  api: {
    get: (...args: unknown[]) => getMock(...args),
  },
}));

vi.mock("@/lib/demo-store", () => ({
  useOptionalDemo: () => mockDemoState,
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), info: vi.fn(), error: vi.fn() }),
}));

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const baseDashboard = {
  user: { id: "PB1001", name: "Riyaj", mobile: "9876543210", status: "active", joined: "2026-12-01T00:00:00Z" },
  wallet: { depositBalance: 0, withdrawableBalance: 0, availableBalance: 0, totalDeposited: 0, totalEarned: 0, totalWithdrawn: 0 },
  totalInvested: 0,
  investments: [],
  recentTransactions: [],
  profile: { displayName: "Riyaj", city: "Delhi", avatarUrl: "" },
  settings: { notifyPush: true, notifySms: false, language: "en" },
  inviteCode: "PB1001",
  referralCount: 0,
  unreadNotifications: 0,
  plans: [],
  recentNotifications: [],
  joiningBonusEligible: false,
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  sessionStorage.clear();
  mockReal = true;
  mockDemoState = null;
});

describe("WhatsApp Community Group Popup on Home", () => {
  it("stays hidden when user has not deposited or when group URL is unset or unsafe", async () => {
    const apiMod = await import("@/lib/api");

    // Case 1: Guest (401)
    getMock.mockImplementation((path: string) => {
      if (path === "/me/dashboard") return Promise.reject(new apiMod.ApiError(401, "unauthenticated", "Log in"));
      return Promise.resolve({ pdfUrl: null });
    });
    renderWithQuery(<Home />);
    expect(await screen.findByText("Guest")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();

    cleanup();
    // Case 2: Signed-in user who has NOT deposited
    getMock.mockImplementation((path: string) => {
      if (path === "/me/dashboard") {
        return Promise.resolve({
          ...baseDashboard,
          hasDeposited: false,
          communityGroupUrl: "https://chat.whatsapp.com/ShouldStayHidden",
        });
      }
      return Promise.resolve({ pdfUrl: null });
    });
    renderWithQuery(<Home />);
    expect(await screen.findByText("Riyaj")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();

    cleanup();
    // Case 3: Deposited user, but group link unset or unsafe
    getMock.mockImplementation((path: string) => {
      if (path === "/me/dashboard") {
        return Promise.resolve({
          ...baseDashboard,
          wallet: { ...baseDashboard.wallet, totalDeposited: 500 },
          hasDeposited: true,
          communityGroupUrl: "javascript:alert(1)",
        });
      }
      return Promise.resolve({ pdfUrl: null });
    });
    renderWithQuery(<Home />);
    expect(await screen.findByText("Riyaj")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows Important Community Update popup to users with confirmed deposits, opens admin link, and persists dismiss per link", async () => {
    let groupUrl = "https://chat.whatsapp.com/DepositorGroup1";
    getMock.mockImplementation((path: string) => {
      if (path === "/me/dashboard") {
        return Promise.resolve({
          ...baseDashboard,
          wallet: { ...baseDashboard.wallet, depositBalance: 500, availableBalance: 500, totalDeposited: 500 },
          hasDeposited: true,
          communityGroupUrl: groupUrl,
        });
      }
      return Promise.resolve({ pdfUrl: null });
    });

    renderWithQuery(<Home />);

    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toMatch(/Important/i);
    expect(dialog.textContent).toMatch(/Community Update/i);
    expect(dialog.textContent).toMatch(/Our old WhatsApp Group has been suspended for review/i);
    expect(dialog.textContent).toMatch(/Please join our new WhatsApp Group for the latest updates, announcements and support/i);
    expect(dialog.textContent).toMatch(/Stay connected for the latest updates!/i);

    const joinLink = screen.getByRole("link", { name: /Join Our New WhatsApp Group/i });
    expect(joinLink.getAttribute("href")).toBe("https://chat.whatsapp.com/DepositorGroup1");
    expect(joinLink.getAttribute("target")).toBe("_blank");

    fireEvent.click(screen.getByRole("button", { name: /Close community update/i }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // Remains dismissed on re-render for the same group link
    cleanup();
    renderWithQuery(<Home />);
    expect(await screen.findByText("Riyaj")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();

    // Shows again when admin updates to a new WhatsApp group link
    cleanup();
    groupUrl = "https://chat.whatsapp.com/DepositorGroup2";
    renderWithQuery(<Home />);
    const refreshedJoin = await screen.findByRole("link", { name: /Join Our New WhatsApp Group/i });
    expect(refreshedJoin.getAttribute("href")).toBe("https://chat.whatsapp.com/DepositorGroup2");
  });

  it("gates popup strictly to deposited users in demo mode as well", async () => {
    mockReal = false;
    mockDemoState = {
      currentUserId: "PB_NO_DEP",
      users: [
        { id: "PB_NO_DEP", name: "NoDep", balance: 0 },
        { id: "PB_DEP", name: "DepUser", balance: 500 },
      ],
      requests: [{ userId: "PB_NO_DEP", kind: "deposit", status: "pending" }],
      transactions: [],
      support: { whatsappGroupUrl: "https://chat.whatsapp.com/DemoGroup" },
    };

    renderWithQuery(<Home />);
    expect(screen.queryByRole("dialog")).toBeNull();

    cleanup();
    mockDemoState = {
      currentUserId: "PB_DEP",
      users: [
        { id: "PB_NO_DEP", name: "NoDep", balance: 0 },
        { id: "PB_DEP", name: "DepUser", balance: 500 },
      ],
      requests: [{ userId: "PB_DEP", kind: "deposit", status: "approved" }],
      transactions: [],
      support: { whatsappGroupUrl: "https://chat.whatsapp.com/DemoGroup" },
    };

    renderWithQuery(<Home />);
    const link = await screen.findByRole("link", { name: /Join Our New WhatsApp Group/i });
    expect(link.getAttribute("href")).toBe("https://chat.whatsapp.com/DemoGroup");
  });
});
