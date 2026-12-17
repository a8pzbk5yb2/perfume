import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { WithdrawalDetails } from "@/components/pb/withdrawal-detail";
import { MyRequests } from "@/components/panel/my-requests";
import { scrubGatewayBranding } from "@/lib/history";

const getMock = vi.fn();

vi.mock("@/components/panel/bank-accounts", () => ({
  AddBankDialog: () => null,
}));

vi.mock("@/lib/use-me", () => ({
  useMe: () => ({
    d: { requests: [] },
    me: { id: "PB1001", name: "Riyaj", balance: 1500 },
  }),
}));

vi.mock("@/lib/api", () => ({
  ApiError: class extends Error {
    constructor(
      public status: number,
      public code: string,
      message: string,
    ) {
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
  vi.clearAllMocks();
});

describe("User side never displays MXPay", () => {
  it("scrubs legacy MXPay wording in user strings", () => {
    expect(scrubGatewayBranding("MxPay deposit confirmed")).toBe("Deposit confirmed");
    expect(scrubGatewayBranding("MXPay accepted payout; awaiting verified final confirmation", "PROCESSING")).toBe(
      "Payout accepted; awaiting verified final confirmation",
    );
    expect(
      scrubGatewayBranding(
        "MXPay error: Insufficient funds (HTTP 200, Server IP: 1.2.3.4). Funds remain locked; verify status before any action.",
        "API_UNKNOWN",
      ),
    ).toBe("Payout is under verification with our payment partner. Please wait for the final update.");
  });

  it("hides MXPay label, error note, and timeline items in user WithdrawalDetails while keeping Admin diagnostics", async () => {
    const sample = {
      withdrawal: {
        id: "WDR901",
        amount: 1000,
        feePercent: 5,
        feeAmount: 50,
        netPayout: 950,
        refundedAmount: 0,
        gatewayTransactionId: "TXN8899",
        completedAt: null,
        method: "HDFC Bank •••• 1234",
        bankName: "HDFC Bank",
        accountNumber: "•••• 1234",
        accountName: "Riyaj",
        ifsc: "HDFC0001234",
        status: "API_UNKNOWN",
        note: "MXPay error: Insufficient funds (HTTP 200, Server IP: 1.2.3.4). Funds remain locked; verify status before any action.",
        date: "2026-12-14T08:00:00Z",
        reviewedAt: "2026-12-14T08:02:00Z",
      },
      timeline: [
        { status: "PENDING_ADMIN_APPROVAL", description: "User submitted request — awaiting", date: "2026-12-14T08:00:00Z" },
        { status: "PROCESSING", description: "MXPay accepted payout; awaiting verified final confirmation", date: "2026-12-14T08:01:00Z" },
        {
          status: "API_UNKNOWN",
          description: "MXPay error: Insufficient funds (HTTP 200). Funds remain locked; verify status before any action.",
          date: "2026-12-14T08:02:00Z",
        },
      ],
    };
    getMock.mockResolvedValue(sample);

    renderWithQuery(<WithdrawalDetails id="WDR901" onClose={vi.fn()} />);

    expect(await screen.findByText("Transaction ID")).toBeTruthy();
    expect(screen.getByText("TXN8899")).toBeTruthy();
    expect(screen.getByText("Payout accepted; awaiting verified final confirmation")).toBeTruthy();
    expect(screen.getAllByText("Payout is under verification with our payment partner. Please wait for the final update.").length).toBe(2);
    expect(document.body.textContent).not.toMatch(/mxpay/i);

    cleanup();

    renderWithQuery(<WithdrawalDetails id="WDR901" admin onClose={vi.fn()} />);
    expect(await screen.findByText("MXPay Transaction ID")).toBeTruthy();
    expect(
      screen.getByText(
        "MXPay error: Insufficient funds (HTTP 200, Server IP: 1.2.3.4). Funds remain locked; verify status before any action.",
      ),
    ).toBeTruthy();
  });

  it("omits MXPay from deposit dialog in MyRequests", async () => {
    getMock.mockResolvedValue({ deposits: [] });
    renderWithQuery(<MyRequests kind="deposit" />);

    fireEvent.click(await screen.findByRole("button", { name: /New Deposit/i }));
    await waitFor(() => expect(screen.getByText("Deposit Funds")).toBeTruthy());
    expect(screen.getByText(/secure payment checkout/i)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/mxpay/i);
  });
});

