import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { DEFAULT_AVATAR_URL, resolveAvatarSrc } from "@/lib/avatar";
import { Home } from "@/routes/index";

const getMock = vi.fn();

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
  apiConfigured: () => true,
  api: {
    get: (...args: unknown[]) => getMock(...args),
  },
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), info: vi.fn(), error: vi.fn() }),
}));

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Home Welcome Back avatar", () => {
  it("resolves custom and fallback avatar sources cleanly", () => {
    expect(DEFAULT_AVATAR_URL).toBe("/fruitgo-default-avatar.jpg");
    expect(resolveAvatarSrc({ real: true, apiAvatarUrl: "https://i.ibb.co/custom/pic.png" })).toMatchObject({
      avatarSrc: "https://i.ibb.co/custom/pic.png",
      isDefault: false,
    });
    expect(resolveAvatarSrc({ real: true, apiAvatarUrl: "" })).toMatchObject({
      avatarSrc: DEFAULT_AVATAR_URL,
      isDefault: true,
    });
    expect(
      resolveAvatarSrc({
        real: true,
        apiAvatarUrl: "https://i.ibb.co/broken/pic.png",
        failedSrc: "https://i.ibb.co/broken/pic.png",
      }),
    ).toMatchObject({ avatarSrc: DEFAULT_AVATAR_URL, isDefault: true });
    expect(resolveAvatarSrc({ real: false, demoAvatarUrl: "data:image/png;base64,abc" })).toMatchObject({
      avatarSrc: "data:image/png;base64,abc",
      isDefault: false,
    });
  });

  it("displays the user's ImgBB profile photo next to Welcome back on Home and falls back on error", async () => {
    const customUrl = "https://i.ibb.co/home/riyaj.png";
    getMock.mockResolvedValue({
      user: { id: "PB315592", name: "Riyaj", mobile: "9876543210", status: "active", joined: "2026-12-01T00:00:00Z" },
      wallet: { depositBalance: 500, withdrawableBalance: 200, availableBalance: 700, totalDeposited: 500, totalEarned: 200, totalWithdrawn: 0 },
      totalInvested: 500,
      investments: [],
      recentTransactions: [],
      profile: { displayName: "Riyaj", city: "Mumbai", avatarUrl: customUrl },
      settings: { notifyPush: true, notifySms: false, language: "en" },
      inviteCode: "PB50RK",
      referralCount: 0,
      unreadNotifications: 0,
      plans: [],
      recentNotifications: [],
      joiningBonusEligible: false,
    });

    renderWithQuery(<Home />);

    expect(await screen.findByText("Welcome back,")).toBeTruthy();
    const img = (await screen.findByAltText("Riyaj")) as HTMLImageElement;
    await waitFor(() => expect(img.getAttribute("src")).toBe(customUrl));

    fireEvent.error(img);
    await waitFor(() => expect(img.getAttribute("src")).toBe(DEFAULT_AVATAR_URL));
  });
});

