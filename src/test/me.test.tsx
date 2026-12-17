import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { Me } from "@/routes/me";

const getMock = vi.fn();
const postMock = vi.fn();
const uploadMock = vi.fn();
const delMock = vi.fn();
const navMock = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  useCanGoBack: () => false,
  useNavigate: () => navMock,
  useRouter: () => ({ history: { canGoBack: () => false, back: vi.fn() } }),
  Link: ({ children, to, className, "aria-label": ariaLabel }: { children: ReactNode; to: string; className?: string; "aria-label"?: string }) => (
    <a href={to} className={className} aria-label={ariaLabel}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/pb/shell", () => ({
  MobileShell: ({ children, activeTab }: { children: ReactNode; activeTab?: string }) => (
    <div data-active-tab={activeTab}>{children}</div>
  ),
  PageBar: ({ title }: { title: string }) => <header>{title}</header>,
  meta: () => ({}),
}));

vi.mock("@/components/panel/bank-accounts", () => ({
  BankAccountsManager: () => <div data-testid="bank-accounts-manager">Bank Accounts Manager</div>,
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
    post: (...args: unknown[]) => postMock(...args),
    upload: (...args: unknown[]) => uploadMock(...args),
    del: (...args: unknown[]) => delMock(...args),
  },
  errMessage: (e: unknown, fallback = "Something went wrong") => (e instanceof Error ? e.message : fallback),
}));

vi.mock("@/lib/demo-store", () => ({
  useDemo: () => ({
    currentUserId: null,
    users: [],
    logout: vi.fn(),
  }),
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

describe("Me page redesign", () => {
  it("renders profile identity, all six My Wallet stats, action links, and all menu items", async () => {
    getMock.mockImplementation((path: string) => {
      if (path === "/me/dashboard") {
        return Promise.resolve({
          user: { id: "PB315592", name: "Riyaj", mobile: "9876543210", status: "active", joined: "2026-12-01T00:00:00Z" },
          wallet: {
            depositBalance: 1000,
            withdrawableBalance: 420,
            availableBalance: 1420,
            totalDeposited: 1500,
            totalEarned: 640,
            totalWithdrawn: 220,
          },
          totalInvested: 1500,
          todayIncome: 85,
          teamIncome: 190,
          investments: [],
          recentTransactions: [],
          profile: { displayName: "Riyaj", city: "Mumbai", avatarUrl: "" },
          settings: { notifyPush: true, notifySms: false, language: "en" },
          inviteCode: "PB50RK",
          referralCount: 3,
          unreadNotifications: 0,
          plans: [],
          recentNotifications: [],
        });
      }
      return Promise.resolve({
        wallet: {
          depositBalance: 1000,
          withdrawableBalance: 420,
          availableBalance: 1420,
          totalDeposited: 1500,
          totalEarned: 640,
          totalWithdrawn: 220,
        },
        bankAccounts: [],
        recentTransactions: [],
      });
    });

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    renderWithQuery(<Me />);

    expect(await screen.findByText("Riyaj")).toBeTruthy();
    expect(screen.getByAltText("Riyaj").getAttribute("src")).toBe("/fruitgo-default-avatar.jpg");
    expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("/profile");
    expect(screen.getByText("User ID: PB315592")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy User ID" }));
    expect(writeText).toHaveBeenCalledWith("PB315592");
    expect(screen.getByText("Active Member")).toBeTruthy();

    expect(screen.getByRole("link", { name: /View Details/i }).getAttribute("href")).toBe("/wallet");
    expect(screen.getByText("Withdraw Balance")).toBeTruthy();
    expect(screen.getByText("₹420")).toBeTruthy();
    expect(screen.getByText("Today Income")).toBeTruthy();
    expect(screen.getByText("₹85")).toBeTruthy();
    expect(screen.getByText("Recharge Balance")).toBeTruthy();
    expect(screen.getByText("₹1,000")).toBeTruthy();
    expect(screen.getByText("Team Income")).toBeTruthy();
    expect(screen.getByText("₹190")).toBeTruthy();
    expect(screen.getByText("Total Products")).toBeTruthy();
    expect(screen.getByText("₹1,500")).toBeTruthy();
    expect(screen.getByText("Total Income")).toBeTruthy();
    expect(screen.getByText("₹640")).toBeTruthy();

    expect(screen.getByRole("link", { name: /Withdraw/i }).getAttribute("href")).toBe("/withdraw");
    expect(screen.getByRole("link", { name: /Recharge/i }).getAttribute("href")).toBe("/deposit");

    expect(screen.getByRole("link", { name: /My Investments/i }).getAttribute("href")).toBe("/investments");
    expect(screen.getByRole("link", { name: /Gift Code/i }).getAttribute("href")).toBe("/gift-code");
    expect(screen.getByRole("link", { name: /Notifications/i }).getAttribute("href")).toBe("/notifications");
    expect(screen.getByRole("link", { name: /Profile & Password/i }).getAttribute("href")).toBe("/profile");
    expect(screen.queryByRole("link", { name: /Download PDF/i })).toBeNull();
    expect(screen.getByRole("button", { name: /Logout/i })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Bank Accounts/i }));
    expect(await screen.findByTestId("bank-accounts-manager")).toBeTruthy();
  });

  it("shows Download PDF menu row on /me when admin configures a valid PDF link", async () => {
    getMock.mockImplementation((path: string) => {
      if (path === "/me/dashboard") {
        return Promise.resolve({
          user: { id: "PB315592", name: "Riyaj", mobile: "9876543210", status: "active", joined: "2026-12-01T00:00:00Z" },
          wallet: { depositBalance: 0, withdrawableBalance: 0, availableBalance: 0, totalDeposited: 0, totalEarned: 0, totalWithdrawn: 0 },
          totalInvested: 0,
          todayIncome: 0,
          teamIncome: 0,
          investments: [],
          recentTransactions: [],
          profile: { displayName: "Riyaj", city: "Mumbai", avatarUrl: "" },
          settings: { notifyPush: true, notifySms: false, language: "en" },
          inviteCode: "PB50RK",
          referralCount: 0,
          unreadNotifications: 0,
          plans: [],
          recentNotifications: [],
        });
      }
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
      return Promise.resolve({
        wallet: { depositBalance: 0, withdrawableBalance: 0, availableBalance: 0, totalDeposited: 0, totalEarned: 0, totalWithdrawn: 0 },
        bankAccounts: [],
        recentTransactions: [],
      });
    });

    renderWithQuery(<Me />);

    const pdfLink = await screen.findByRole("link", { name: /Download PDF/i });
    expect(pdfLink.getAttribute("href")).toBe("https://cdn.fruitgo.in/fruitgo-guide.pdf");
    expect(pdfLink.getAttribute("target")).toBe("_blank");
    expect(pdfLink.hasAttribute("download")).toBe(true);
  });

  it("lets user upload and update profile photo via ImgBB /me/avatar", async () => {
    let serverAvatarUrl = "";
    getMock.mockImplementation((path: string) => {
      if (path === "/me/dashboard") {
        return Promise.resolve({
          user: { id: "PB315592", name: "Riyaj", mobile: "9876543210", status: "active", joined: "2026-12-01T00:00:00Z" },
          wallet: { depositBalance: 0, withdrawableBalance: 0, availableBalance: 0, totalDeposited: 0, totalEarned: 0, totalWithdrawn: 0 },
          totalInvested: 0,
          todayIncome: 0,
          teamIncome: 0,
          investments: [],
          recentTransactions: [],
          profile: { displayName: "Riyaj", city: "Mumbai", avatarUrl: serverAvatarUrl },
          settings: { notifyPush: true, notifySms: false, language: "en" },
          inviteCode: "PB50RK",
          referralCount: 0,
          unreadNotifications: 0,
          plans: [],
          recentNotifications: [],
        });
      }
      return Promise.resolve({
        wallet: { depositBalance: 0, withdrawableBalance: 0, availableBalance: 0, totalDeposited: 0, totalEarned: 0, totalWithdrawn: 0 },
        bankAccounts: [],
        recentTransactions: [],
      });
    });

    const uploadedUrl = "https://i.ibb.co/demo/riyaj-avatar.png";
    uploadMock.mockImplementation((_path: string, _fd: FormData, onProgress?: (pct: number) => void) => {
      onProgress?.(100);
      serverAvatarUrl = uploadedUrl;
      return Promise.resolve({ avatarUrl: uploadedUrl });
    });

    renderWithQuery(<Me />);
    expect(await screen.findByText("Riyaj")).toBeTruthy();
    expect(screen.getByAltText("Riyaj").getAttribute("src")).toBe("/fruitgo-default-avatar.jpg");

    fireEvent.click(screen.getByRole("button", { name: "Change profile photo" }));
    expect(await screen.findByText("Profile Photo")).toBeTruthy();

    const fileInput = screen.getByLabelText("Choose profile photo file") as HTMLInputElement;
    const badFile = new File(["nope"], "notes.pdf", { type: "application/pdf" });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(await screen.findByText(/Select a valid image file/i)).toBeTruthy();
    expect(uploadMock).not.toHaveBeenCalled();

    const pngFile = new File(["pngdata"], "riyaj.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [pngFile] } });
    expect(await screen.findByText("riyaj.png")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Save Photo/i }));
    await vi.waitFor(() => {
      expect(uploadMock).toHaveBeenCalledWith("/me/avatar", expect.any(FormData), expect.any(Function));
    });
    const sentForm = uploadMock.mock.calls[0]?.[1] as FormData;
    expect(sentForm.get("image")).toBe(pngFile);

    await vi.waitFor(() => {
      expect(screen.getByAltText("Riyaj").getAttribute("src")).toBe(uploadedUrl);
    });
  });

  it("lets user remove an existing custom profile photo", async () => {
    const existingUrl = "https://i.ibb.co/demo/existing.png";
    let serverAvatarUrl = existingUrl;
    getMock.mockImplementation((path: string) => {
      if (path === "/me/dashboard") {
        return Promise.resolve({
          user: { id: "PB315592", name: "Riyaj", mobile: "9876543210", status: "active", joined: "2026-12-01T00:00:00Z" },
          wallet: { depositBalance: 0, withdrawableBalance: 0, availableBalance: 0, totalDeposited: 0, totalEarned: 0, totalWithdrawn: 0 },
          totalInvested: 0,
          todayIncome: 0,
          teamIncome: 0,
          investments: [],
          recentTransactions: [],
          profile: { displayName: "Riyaj", city: "Mumbai", avatarUrl: serverAvatarUrl },
          settings: { notifyPush: true, notifySms: false, language: "en" },
          inviteCode: "PB50RK",
          referralCount: 0,
          unreadNotifications: 0,
          plans: [],
          recentNotifications: [],
        });
      }
      return Promise.resolve({
        wallet: { depositBalance: 0, withdrawableBalance: 0, availableBalance: 0, totalDeposited: 0, totalEarned: 0, totalWithdrawn: 0 },
        bankAccounts: [],
        recentTransactions: [],
      });
    });
    delMock.mockImplementation(() => {
      serverAvatarUrl = "";
      return Promise.resolve({ avatarUrl: "" });
    });

    renderWithQuery(<Me />);
    await vi.waitFor(() => {
      expect(screen.getByAltText("Riyaj").getAttribute("src")).toBe(existingUrl);
    });

    fireEvent.click(screen.getByRole("button", { name: "Change profile photo" }));
    fireEvent.click(await screen.findByRole("button", { name: /Remove Photo/i }));

    await vi.waitFor(() => {
      expect(delMock).toHaveBeenCalledWith("/me/avatar");
    });
    await vi.waitFor(() => {
      expect(screen.getByAltText("Riyaj").getAttribute("src")).toBe("/fruitgo-default-avatar.jpg");
    });
  });

  it("shows sign-in card when API returns 401 unauthorized", async () => {
    const { ApiError } = await import("@/lib/api");
    getMock.mockRejectedValue(new ApiError(401, "unauthorized", "Please log in"));

    renderWithQuery(<Me />);

    expect(await screen.findByText("Sign in to Fruitgo")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Log In" }).getAttribute("href")).toBe("/login");
  });
});
