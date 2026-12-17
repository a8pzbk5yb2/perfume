import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState, type ReactNode } from "react";
import { AddBankDialog, BankAccountsManager } from "@/components/panel/bank-accounts";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const postMock = vi.fn();
const delMock = vi.fn();

vi.mock("@/lib/api", () => ({
  ApiError: class extends Error {
    constructor(public status: number, public code: string, message: string, public fields: Record<string, string> = {}) {
      super(message);
    }
  },
  apiConfigured: () => true,
  invalidateMoneyQueries: vi.fn(),
  errMessage: (e: unknown, fallback = "Something went wrong") => (e instanceof Error ? e.message : fallback),
  api: {
    post: (...args: unknown[]) => postMock(...args),
    del: (...args: unknown[]) => delMock(...args),
  },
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

describe("Add Bank Account popup", () => {
  it("validates fields, resets errors on reopen, and submits normalized payload", async () => {
    const onAdded = vi.fn();
    function Harness() {
      const [open, setOpen] = useState(true);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Reopen
          </button>
          <AddBankDialog open={open} onOpenChange={setOpen} onAdded={onAdded} />
        </div>
      );
    }

    postMock.mockResolvedValue({
      bankAccount: { id: "9", bankName: "SBI", accountNumber: "•••• 7890", accountName: "Riyaj Khan", ifsc: "SBIN0001234", isDefault: true },
    });

    renderWithQuery(<Harness />);

    fireEvent.change(screen.getByLabelText("Bank Name"), { target: { value: "SBI" } });
    fireEvent.change(screen.getByLabelText("Account Holder Name"), { target: { value: "Riyaj Khan" } });
    fireEvent.change(screen.getByLabelText("Account Number"), { target: { value: "123" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Bank Account" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a valid bank account number (6–34 digits)");
    expect(postMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Reopen" }));

    expect(screen.queryByRole("alert")).toBeNull();
    expect((screen.getByLabelText("Bank Name") as HTMLInputElement).value).toBe("");

    fireEvent.change(screen.getByLabelText("Bank Name"), { target: { value: "State Bank of India" } });
    fireEvent.change(screen.getByLabelText("Account Holder Name"), { target: { value: "Riyaj Khan" } });
    fireEvent.change(screen.getByLabelText("Account Number"), { target: { value: "1234567890" } });
    fireEvent.change(screen.getByLabelText("IFSC Code"), { target: { value: "sbin0001234" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Bank Account" }));

    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith("/me/bank-accounts", {
        bankName: "State Bank of India",
        accountName: "Riyaj Khan",
        accountNumber: "1234567890",
        ifsc: "SBIN0001234",
      }),
    );
    expect(onAdded).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("switches inline inside /me Bank Accounts modal without opening a nested dialog", async () => {
    renderWithQuery(
      <Dialog open onOpenChange={() => {}}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Bank Accounts</DialogTitle>
            <DialogDescription>Manage accounts</DialogDescription>
          </DialogHeader>
          <BankAccountsManager accounts={[]} inlineAdd />
        </DialogContent>
      </Dialog>,
    );

    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /Add Bank/i }));

    expect(await screen.findByLabelText("Bank Name")).toBeTruthy();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: /Back/i }));
    expect(await screen.findByRole("button", { name: /Add Bank/i })).toBeTruthy();
  });
});

