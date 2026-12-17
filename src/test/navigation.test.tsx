import { RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { GreenHeader, PageBar } from "@/components/pb/shell";
import { usePreservedState } from "@/lib/navigation";

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

function buildTestRouter(initialPath: string) {
  const rootRoute = createRootRoute({
    component: () => <Outlet />,
  });

  const homeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: function HomeStub() {
      return (
        <div>
          <h1>Home Screen</h1>
          <a href="/me" onClick={e => { e.preventDefault(); void router.navigate({ to: "/me" }); }}>Go Me</a>
          <a href="/notifications" onClick={e => { e.preventDefault(); void router.navigate({ to: "/notifications" }); }}>Go Bell</a>
        </div>
      );
    },
  });

  const meRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/me",
    component: function MeStub() {
      return (
        <div>
          <PageBar title="Me" />
          <h1>Me Screen</h1>
          <a href="/deposit" onClick={e => { e.preventDefault(); void router.navigate({ to: "/deposit" }); }}>Recharge</a>
          <a href="/withdraw" onClick={e => { e.preventDefault(); void router.navigate({ to: "/withdraw" }); }}>Withdraw</a>
          <a href="/gift-code" onClick={e => { e.preventDefault(); void router.navigate({ to: "/gift-code" }); }}>Gift Code</a>
        </div>
      );
    },
  });

  const walletRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/wallet",
    component: function WalletStub() {
      return (
        <div>
          <PageBar title="Wallet" />
          <h1>Wallet Screen</h1>
          <a href="/deposit" onClick={e => { e.preventDefault(); void router.navigate({ to: "/deposit" }); }}>Add Money</a>
        </div>
      );
    },
  });

  const depositRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/deposit",
    component: () => <GreenHeader back title="Deposit Funds" />,
  });

  const withdrawRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/withdraw",
    component: () => <GreenHeader back title="Withdraw Funds" />,
  });

  const giftCodeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/gift-code",
    component: () => <GreenHeader back backTo="/me" pageTitle="Gift Code" />,
  });

  const notificationsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/notifications",
    component: () => <PageBar title="Notifications" backTo="/me" />,
  });

  const plansRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/plans",
    component: function PlansStub() {
      const [tab, setTab] = usePreservedState("plans-filter", "All Plans");
      return (
        <div>
          <GreenHeader pageTitle="Plans" />
          <p data-testid="active-tab">{tab}</p>
          <button type="button" onClick={() => setTab("Popular")}>Select Popular</button>
          <a href="/deposit" onClick={e => { e.preventDefault(); void router.navigate({ to: "/deposit" }); }}>Plans Recharge</a>
        </div>
      );
    },
  });

  const routeTree = rootRoute.addChildren([
    homeRoute,
    meRoute,
    walletRoute,
    depositRoute,
    withdrawRoute,
    giftCodeRoute,
    notificationsRoute,
    plansRoute,
  ]);

  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  });
  return router;
}

describe("Global back arrow navigation", () => {
  it("returns from Recharge, Withdraw, and Gift Code strictly back to Me when opened from Me", async () => {
    const router = buildTestRouter("/me");
    await router.load();
    render(<RouterProvider router={router} />);

    // Me -> Recharge -> Back -> Me
    fireEvent.click(await screen.findByText("Recharge"));
    expect(await screen.findByText("Deposit Funds")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByText("Me Screen")).toBeTruthy();

    // Me -> Withdraw -> Back -> Me
    fireEvent.click(screen.getByText("Withdraw"));
    expect(await screen.findByText("Withdraw Funds")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByText("Me Screen")).toBeTruthy();

    // Me -> Gift Code -> Back -> Me
    fireEvent.click(screen.getByText("Gift Code"));
    expect(await screen.findByText("Gift Code")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByText("Me Screen")).toBeTruthy();
  });

  it("returns to Wallet when Recharge is opened from Wallet, and Home when Notifications is opened from Home", async () => {
    const walletRouter = buildTestRouter("/wallet");
    await walletRouter.load();
    render(<RouterProvider router={walletRouter} />);

    fireEvent.click(await screen.findByText("Add Money"));
    expect(await screen.findByText("Deposit Funds")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByText("Wallet Screen")).toBeTruthy();

    cleanup();

    const homeRouter = buildTestRouter("/");
    await homeRouter.load();
    render(<RouterProvider router={homeRouter} />);

    fireEvent.click(await screen.findByText("Go Bell"));
    expect(await screen.findByText("Notifications")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByText("Home Screen")).toBeTruthy();
  });

  it("falls back cleanly with replace on direct entry without redirect loops", async () => {
    const router = buildTestRouter("/deposit");
    await router.load();
    render(<RouterProvider router={router} />);

    expect(await screen.findByText("Deposit Funds")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByText("Wallet Screen")).toBeTruthy();
    expect(router.history.canGoBack()).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByText("Home Screen")).toBeTruthy();
    expect(router.history.canGoBack()).toBe(false);
  });

  it("preserves selected tab state across history entry when navigating Back in browser history", async () => {
    window.history.replaceState({ __TSR_key: "plans_entry_1", __TSR_index: 0 }, "", "/plans");
    const router = buildTestRouter("/plans");
    await router.load();
    render(<RouterProvider router={router} />);

    expect(await screen.findByTestId("active-tab")).toBeTruthy();
    expect(screen.getByTestId("active-tab").textContent).toBe("All Plans");
    fireEvent.click(screen.getByText("Select Popular"));
    expect(screen.getByTestId("active-tab").textContent).toBe("Popular");

    window.history.replaceState({ __TSR_key: "deposit_entry_2", __TSR_index: 1 }, "", "/deposit");
    fireEvent.click(screen.getByText("Plans Recharge"));
    expect(await screen.findByText("Deposit Funds")).toBeTruthy();

    window.history.replaceState({ __TSR_key: "plans_entry_1", __TSR_index: 0 }, "", "/plans");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.getByTestId("active-tab").textContent).toBe("Popular"));
  });
});

