import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { SupportPage } from "@/routes/support";

const getMock = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

vi.mock("@/components/pb/shell", () => ({
  MobileShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PageBar: ({ title }: { title: string }) => <header>{title}</header>,
  meta: () => ({}),
}));

vi.mock("@/lib/api", () => ({
  apiConfigured: () => true,
  errMessage: (e: unknown, fallback = "Failed") => (e instanceof Error ? e.message : fallback),
  api: {
    get: (...args: unknown[]) => getMock(...args),
  },
}));

vi.mock("@/lib/demo-store", () => ({
  useOptionalDemo: () => null,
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

describe("Customer SupportPage", () => {
  it("displays admin-configured WhatsApp and Telegram support channels cleanly", async () => {
    getMock.mockResolvedValue({
      whatsapp: "+919876543210",
      whatsappUrl: "https://wa.me/919876543210",
      telegram: "@FruitgoHelp",
      telegramUrl: "https://t.me/FruitgoHelp",
      supportContact: "support@fruitgo.in",
    });

    renderWithQuery(<SupportPage />);

    expect(await screen.findByText("WhatsApp Support")).toBeTruthy();
    expect(screen.getByText("+919876543210")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Chat on WhatsApp/i }).getAttribute("href")).toBe("https://wa.me/919876543210");

    expect(screen.getByText("Telegram Support")).toBeTruthy();
    expect(screen.getByText("@FruitgoHelp")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Message on Telegram/i }).getAttribute("href")).toBe("https://t.me/FruitgoHelp");
    expect(screen.queryByText("support@fruitgo.in")).toBeNull();
    expect(screen.queryByText("Support Contact")).toBeNull();
  });

  it("shows fallback message when support channels are not configured yet", async () => {
    getMock.mockResolvedValue({
      whatsapp: "",
      whatsappUrl: null,
      telegram: "",
      telegramUrl: null,
      supportContact: "",
    });

    renderWithQuery(<SupportPage />);

    expect(await screen.findByText("Support channels unavailable")).toBeTruthy();
  });
});

