import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { initPwaListeners, resetPwaStateForTest, triggerPwaInstall } from "@/lib/pwa";
import { Home } from "@/routes/index";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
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
  apiConfigured: () => false,
  api: { get: vi.fn() },
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), info: vi.fn(), error: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  resetPwaStateForTest();
  vi.restoreAllMocks();
});

describe("PWA install flow & Home shortcuts", () => {
  it("triggers native beforeinstallprompt when available and falls back to guide when unavailable", async () => {
    expect(await triggerPwaInstall()).toBe("manual-guide");

    initPwaListeners();
    const promptFn = vi.fn().mockResolvedValue(undefined);
    const ev = Object.assign(new Event("beforeinstallprompt"), {
      prompt: promptFn,
      userChoice: Promise.resolve({ outcome: "accepted" as const, platform: "android" }),
    });
    window.dispatchEvent(ev);

    expect(await triggerPwaInstall()).toBe("accepted");
    expect(promptFn).toHaveBeenCalledTimes(1);
    expect(await triggerPwaInstall()).toBe("already-installed");
  });

  it("renders Download PDF in place of Our Plans, Get App PWA shortcut, and single-line Support shortcut on Home", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <Home />
      </QueryClientProvider>,
    );

    expect(screen.queryByRole("link", { name: /Our Plans/i })).toBeNull();
    expect(screen.getByRole("button", { name: /Download PDF/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Gift Code/i }).getAttribute("href")).toBe("/gift-code");
    expect(screen.getByRole("button", { name: /Get App/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Support$/i }).getAttribute("href")).toBe("/support");
    expect(screen.queryByRole("link", { name: /Our Team/i })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Get App/i }));
    await waitFor(() => expect(screen.getByText("Install Fruitgo App")).toBeTruthy());
  });
});

