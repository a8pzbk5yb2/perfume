import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { SettingsPage } from "@/routes/admin.settings";

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const getMock = vi.fn();
const putMock = vi.fn();
const toastSuccess = vi.fn();
const toastError = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
}));

vi.mock("@/lib/api", () => ({
  apiConfigured: () => true,
  errMessage: (e: unknown, fallback = "Error") => (e instanceof Error ? e.message : fallback),
  api: {
    get: (...args: unknown[]) => getMock(...args),
    put: (...args: unknown[]) => putMock(...args),
    post: vi.fn(),
  },
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: (...a: unknown[]) => toastSuccess(...a), error: (...a: unknown[]) => toastError(...a) }),
}));

vi.mock("@/components/panel/ui", () => ({
  Section: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Table: () => null,
}));

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Admin SettingsPage encrypted gateway & SMS controls", () => {
  it("displays masked encrypted key status and saves new gateway and SMS keys", async () => {
    const initialResp = {
      settings: {
        site_name: "Fruitgo",
        mxpay_chid: "CH10",
        mxpay_base_url: "https://mxpay.one",
        sms_provider: "log",
        sms_sender_id: "FRUTGO",
        sms_route: "1",
      },
      secrets: {
        mxpay_api_key: { configured: true, source: "database_encrypted", masked: "••••4321" },
        mxpay_webhook_token: { configured: false, source: "not_configured", masked: "" },
        sms_api_key: { configured: true, source: "server_config", masked: "••••1122" },
      },
    };
    const updatedResp = {
      ...initialResp,
      settings: { ...initialResp.settings, mxpay_chid: "CH20", sms_provider: "blacksms" },
      secrets: {
        ...initialResp.secrets,
        mxpay_api_key: { configured: true, source: "database_encrypted", masked: "••••9999" },
        sms_api_key: { configured: true, source: "database_encrypted", masked: "••••8888" },
      },
    };

    getMock.mockImplementation((path: string) => {
      if (path === "/admin/settings") return Promise.resolve(initialResp);
      return Promise.resolve({ items: [], total: 0, page: 1, perPage: 10 });
    });
    putMock.mockResolvedValue(updatedResp);

    renderWithQuery(<SettingsPage />);

    expect(await screen.findByText("Encrypted in DB (••••4321)")).toBeInTheDocument();
    expect(screen.getByText("From config.php (••••1122)")).toBeInTheDocument();

    const mxKeyInput = document.getElementById("mxpay-api-key") as HTMLInputElement;
    expect(mxKeyInput).toHaveAttribute("type", "password");
    expect(mxKeyInput).toHaveAttribute("placeholder", "Leave blank to keep saved key");

    const chidInput = screen.getByPlaceholderText("Enter MXPay channel ID");
    fireEvent.change(chidInput, { target: { value: "CH20" } });
    fireEvent.change(document.getElementById("mxpay-api-key") as HTMLInputElement, { target: { value: "new_mxpay_secret_9999" } });
    fireEvent.click(document.querySelector('button[form="gateway-form"]') as HTMLButtonElement);

    await waitFor(() =>
      expect(putMock).toHaveBeenCalledWith("/admin/settings", {
        mxpay_chid: "CH20",
        mxpay_base_url: "https://mxpay.one",
        mxpay_api_key: "new_mxpay_secret_9999",
      }),
    );
    await waitFor(() => expect(document.getElementById("mxpay-api-key")).toHaveValue(""));

    fireEvent.change(screen.getByLabelText("SMS Provider"), { target: { value: "blacksms" } });
    fireEvent.change(document.getElementById("sms-api-key") as HTMLInputElement, { target: { value: "blacksms_live_8888" } });
    fireEvent.click(document.querySelector('button[form="sms-form"]') as HTMLButtonElement);

    await waitFor(() =>
      expect(putMock).toHaveBeenCalledWith("/admin/settings", {
        sms_provider: "blacksms",
        sms_sender_id: "FRUTGO",
        sms_route: 1,
        sms_api_key: "blacksms_live_8888",
      }),
    );

    const resetButtons = await screen.findAllByRole("button", { name: /Reset to server default/i });
    expect(resetButtons).toHaveLength(2);
    fireEvent.click(resetButtons[0]!);
    await waitFor(() => expect(putMock).toHaveBeenCalledWith("/admin/settings", { clear_secrets: ["mxpay_api_key"] }));

    fireEvent.change(screen.getByLabelText("WhatsApp ID"), { target: { value: "+91 99887 76655" } });
    fireEvent.change(screen.getByLabelText("Telegram ID"), { target: { value: "@FruitgoHelp" } });
    fireEvent.click(document.querySelector('button[form="support-form"]') as HTMLButtonElement);
    await waitFor(() =>
      expect(putMock).toHaveBeenCalledWith("/admin/settings", {
        support_whatsapp: "+91 99887 76655",
        support_telegram: "@FruitgoHelp",
      }),
    );
  });

  it("validates, saves, and clears the public Download PDF Link under General Settings", async () => {
    const initialResp = {
      settings: {
        site_name: "Fruitgo",
        logo_text: "Fruitgo",
        support_contact: "support@fruitgo.in",
        website_url: "https://fruitgo.in",
        policy_version: "2026-11",
        pdf_url: "https://cdn.fruitgo.in/old.pdf",
      },
      secrets: {},
    };
    getMock.mockImplementation((path: string) => {
      if (path === "/admin/settings") return Promise.resolve(initialResp);
      return Promise.resolve({ items: [], total: 0, page: 1, perPage: 10 });
    });
    putMock.mockImplementation((_path: string, body: Record<string, string>) =>
      Promise.resolve({
        settings: { ...initialResp.settings, pdf_url: body["pdf_url"] ?? "" },
        secrets: {},
      }),
    );

    renderWithQuery(<SettingsPage />);

    const pdfInput = (await screen.findByLabelText("Download PDF Link")) as HTMLInputElement;
    await waitFor(() => expect(pdfInput.value).toBe("https://cdn.fruitgo.in/old.pdf"));

    fireEvent.change(pdfInput, { target: { value: "javascript:alert(1)" } });
    fireEvent.click(document.querySelector('button[form="general-form"]') as HTMLButtonElement);
    expect(toastError).toHaveBeenCalledWith("Enter a valid http:// or https:// PDF link");
    expect(putMock).not.toHaveBeenCalled();

    fireEvent.change(pdfInput, { target: { value: "https://cdn.fruitgo.in/fruitgo-guide.pdf" } });
    fireEvent.click(document.querySelector('button[form="general-form"]') as HTMLButtonElement);
    await waitFor(() =>
      expect(putMock).toHaveBeenCalledWith("/admin/settings", {
        site_name: "Fruitgo",
        logo_text: "Fruitgo",
        support_contact: "support@fruitgo.in",
        website_url: "https://fruitgo.in",
        policy_version: "2026-11",
        pdf_url: "https://cdn.fruitgo.in/fruitgo-guide.pdf",
      }),
    );

    fireEvent.change(pdfInput, { target: { value: "   " } });
    fireEvent.click(document.querySelector('button[form="general-form"]') as HTMLButtonElement);
    await waitFor(() =>
      expect(putMock).toHaveBeenLastCalledWith("/admin/settings", {
        site_name: "Fruitgo",
        logo_text: "Fruitgo",
        support_contact: "support@fruitgo.in",
        website_url: "https://fruitgo.in",
        policy_version: "2026-11",
        pdf_url: "",
      }),
    );
  });

  it("loads, validates, and saves Withdrawal Settings inside Admin Settings", async () => {
    const initialWdr = {
      withdrawalsEnabled: true,
      feeEnabled: true,
      feeBasisPoints: 500,
      minimum: 100,
      maximum: 500000,
    };
    getMock.mockImplementation((path: string) => {
      if (path === "/admin/settings") return Promise.resolve({ settings: { site_name: "Fruitgo" }, secrets: {} });
      if (path === "/admin/withdrawal-settings") return Promise.resolve({ settings: initialWdr });
      return Promise.resolve({ items: [], total: 0, page: 1, perPage: 10 });
    });
    putMock.mockImplementation((_path: string, body: Record<string, unknown>) =>
      Promise.resolve({ settings: body }),
    );

    renderWithQuery(<SettingsPage />);

    const feeInput = (await screen.findByLabelText("Fee Percentage (%)")) as HTMLInputElement;
    const minInput = screen.getByLabelText("Minimum (₹)") as HTMLInputElement;
    const maxInput = screen.getByLabelText("Maximum (₹)") as HTMLInputElement;
    await waitFor(() => expect(feeInput.value).toBe("5"));
    expect(minInput.value).toBe("100");
    expect(maxInput.value).toBe("500000");

    fireEvent.change(minInput, { target: { value: "1000" } });
    fireEvent.change(maxInput, { target: { value: "500" } });
    fireEvent.click(document.querySelector('button[form="withdrawal-form"]') as HTMLButtonElement);
    expect(toastError).toHaveBeenCalled();
    expect(putMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("switch", { name: "Allow Withdrawals" }));
    fireEvent.change(feeInput, { target: { value: "2.5" } });
    fireEvent.change(minInput, { target: { value: "200" } });
    fireEvent.change(maxInput, { target: { value: "100000" } });
    fireEvent.click(document.querySelector('button[form="withdrawal-form"]') as HTMLButtonElement);

    await waitFor(() =>
      expect(putMock).toHaveBeenCalledWith("/admin/withdrawal-settings", {
        withdrawalsEnabled: false,
        feeEnabled: true,
        feeBasisPoints: 250,
        minimum: 200,
        maximum: 100000,
      }),
    );
    expect(screen.getByText("₹200")).toBeInTheDocument();
  });

  it("validates, saves, and clears the WhatsApp Group Link for depositor Home popup", async () => {
    const initialResp = {
      settings: {
        site_name: "Fruitgo",
        whatsapp_group_url: "https://chat.whatsapp.com/OldGroup1",
      },
      secrets: {},
    };
    getMock.mockImplementation((path: string) => {
      if (path === "/admin/settings") return Promise.resolve(initialResp);
      return Promise.resolve({ items: [], total: 0, page: 1, perPage: 10 });
    });
    putMock.mockImplementation((_path: string, body: Record<string, string>) =>
      Promise.resolve({
        settings: { ...initialResp.settings, whatsapp_group_url: body["whatsapp_group_url"] ?? "" },
        secrets: {},
      }),
    );

    renderWithQuery(<SettingsPage />);

    const groupInput = (await screen.findByLabelText("WhatsApp Group Link")) as HTMLInputElement;
    await waitFor(() => expect(groupInput.value).toBe("https://chat.whatsapp.com/OldGroup1"));

    fireEvent.change(groupInput, { target: { value: "javascript:alert(1)" } });
    fireEvent.click(document.querySelector('button[form="community-group-form"]') as HTMLButtonElement);
    expect(toastError).toHaveBeenCalledWith("Enter a valid http:// or https:// WhatsApp group link");
    expect(putMock).not.toHaveBeenCalled();

    fireEvent.change(groupInput, { target: { value: "https://chat.whatsapp.com/FreshGroup99" } });
    fireEvent.click(document.querySelector('button[form="community-group-form"]') as HTMLButtonElement);
    await waitFor(() =>
      expect(putMock).toHaveBeenCalledWith("/admin/settings", {
        whatsapp_group_url: "https://chat.whatsapp.com/FreshGroup99",
      }),
    );

    fireEvent.change(groupInput, { target: { value: "   " } });
    fireEvent.click(document.querySelector('button[form="community-group-form"]') as HTMLButtonElement);
    await waitFor(() =>
      expect(putMock).toHaveBeenLastCalledWith("/admin/settings", {
        whatsapp_group_url: "",
      }),
    );
  });
});
