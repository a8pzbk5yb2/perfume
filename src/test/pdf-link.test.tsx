import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { sanitizeHttpUrl } from "@/lib/public-pdf";
import { Home } from "@/routes/index";

const getMock = vi.fn();
const toastInfo = vi.fn();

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
  toast: Object.assign(vi.fn(), { success: vi.fn(), info: (...a: unknown[]) => toastInfo(...a), error: vi.fn() }),
}));

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const dashboardPayload = {
  user: { id: "PB315592", name: "Riyaj", mobile: "9876543210", status: "active", joined: "2026-12-01T00:00:00Z" },
  wallet: { depositBalance: 500, withdrawableBalance: 200, availableBalance: 700, totalDeposited: 500, totalEarned: 200, totalWithdrawn: 0 },
  totalInvested: 500,
  investments: [],
  recentTransactions: [],
  profile: { displayName: "Riyaj", city: "Mumbai", avatarUrl: "" },
  settings: { notifyPush: true, notifySms: false, language: "en" },
  inviteCode: "PB50RK",
  referralCount: 0,
  unreadNotifications: 0,
  plans: [],
  recentNotifications: [],
  joiningBonusEligible: false,
};

describe("Public PDF download link helper and Home card", () => {
  it("sanitizes only http/https URLs without spaces", () => {
    expect(sanitizeHttpUrl("  https://cdn.fruitgo.in/guide.pdf  ")).toBe("https://cdn.fruitgo.in/guide.pdf");
    expect(sanitizeHttpUrl("http://fruitgo.in/plan.pdf")).toBe("http://fruitgo.in/plan.pdf");
    expect(sanitizeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeHttpUrl("data:application/pdf;base64,abc")).toBeNull();
    expect(sanitizeHttpUrl("https://fruitgo.in/my guide.pdf")).toBeNull();
    expect(sanitizeHttpUrl("   ")).toBeNull();
  });

  it("replaces Our Plans shortcut with Download PDF on Home and handles configured vs unsafe URLs", async () => {
    getMock.mockImplementation((path: string) => {
      if (path === "/support") {
        return Promise.resolve({
          whatsapp: "",
          whatsappUrl: null,
          telegram: "",
          telegramUrl: null,
          supportContact: "support@fruitgo.in",
          pdfUrl: "https://cdn.fruitgo.in/fruitgo-guide.pdf",
        });
      }
      return Promise.resolve(dashboardPayload);
    });

    renderWithQuery(<Home />);
    const link = await screen.findByRole("link", { name: /Download PDF/i });
    expect(link.getAttribute("href")).toBe("https://cdn.fruitgo.in/fruitgo-guide.pdf");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.hasAttribute("download")).toBe(true);
    expect(screen.queryByRole("link", { name: /Our Plans/i })).toBeNull();

    cleanup();

    getMock.mockImplementation((path: string) => {
      if (path === "/support") {
        return Promise.resolve({
          whatsapp: "",
          whatsappUrl: null,
          telegram: "",
          telegramUrl: null,
          supportContact: "support@fruitgo.in",
          pdfUrl: "javascript:alert(1)",
        });
      }
      return Promise.resolve(dashboardPayload);
    });

    renderWithQuery(<Home />);
    await screen.findByText("Welcome back,");
    expect(screen.queryByRole("link", { name: /Download PDF/i })).toBeNull();
    const fallbackBtn = screen.getByRole("button", { name: /Download PDF/i });
    fireEvent.click(fallbackBtn);
    expect(toastInfo).toHaveBeenCalledWith("PDF is not available yet");
  });
});

