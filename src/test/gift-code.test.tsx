import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { GiftCodePage } from "@/routes/gift-code";

const getMock = vi.fn();
const postMock = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

vi.mock("@/components/pb/shell", () => ({
  GreenHeader: ({ pageTitle, title }: { pageTitle?: string; title?: string }) => <header>{pageTitle} - {title}</header>,
  MobileShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  EmptyState: ({ text }: { text: string }) => <p>{text}</p>,
  meta: () => ({}),
}));

vi.mock("@/lib/api", () => ({
  ApiError: class extends Error {
    constructor(public status: number, public code: string, message: string) {
      super(message);
    }
  },
  apiConfigured: () => true,
  errMessage: (e: unknown, fallback = "Failed") => (e instanceof Error ? e.message : fallback),
  invalidateMoneyQueries: vi.fn(),
  api: {
    get: (...args: unknown[]) => getMock(...args),
    post: (...args: unknown[]) => postMock(...args),
  },
}));

vi.mock("@/lib/demo-store", () => ({
  fmtDate: (v: string) => v,
  useDemo: () => ({
    currentUserId: null,
    users: [],
    giftCodes: [],
    newId: () => "X1",
    redeemGiftCode: vi.fn(),
  }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("GiftCodePage", () => {
  it("submits normalized uppercase code and displays withdrawable reward celebration", async () => {
    getMock.mockResolvedValue({ redemptions: [] });
    postMock.mockResolvedValue({
      code: "FRUIT75",
      title: "Harvest Gift",
      reward: 75,
      txRef: "TX9001",
      redeemedAt: "2026-12-02T12:00:00Z",
      wallet: { depositBalance: 0, withdrawableBalance: 75, totalBalance: 75 },
    });

    renderWithQuery(<GiftCodePage />);

    const input = await screen.findByLabelText("Gift code");
    fireEvent.change(input, { target: { value: " fruit75 " } });
    fireEvent.click(screen.getByRole("button", { name: /Redeem Gift Code/i }));

    await waitFor(() => expect(postMock).toHaveBeenCalledWith("/me/gift-codes/redeem", { code: "FRUIT75" }));
    expect(await screen.findByText(/Congratulations!/i)).toBeTruthy();
    expect(screen.getByText("+₹75")).toBeTruthy();
    expect(screen.getByText(/Harvest Gift/i)).toBeTruthy();
  });

  it("shows server rejection message inline when gift code was already redeemed", async () => {
    getMock.mockResolvedValue({
      redemptions: [{ code: "FRUIT75", title: "Harvest Gift", reward: 75, txRef: "TX9001", redeemedAt: "2026-12-02T12:00:00Z" }],
    });
    const { ApiError } = await import("@/lib/api");
    postMock.mockRejectedValue(new ApiError(409, "already_redeemed", "You have already redeemed this gift code"));

    renderWithQuery(<GiftCodePage />);

    expect(await screen.findByText("Harvest Gift")).toBeTruthy();
    const input = screen.getByLabelText("Gift code");
    fireEvent.change(input, { target: { value: "FRUIT75" } });
    fireEvent.click(screen.getByRole("button", { name: /Redeem Gift Code/i }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("You have already redeemed this gift code")).toBeTruthy();
  });
});

