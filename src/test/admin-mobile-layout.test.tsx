import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { House, Settings } from "lucide-react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { PanelLayout, type NavItem } from "@/components/panel/layout";
import { DateRange, Detail, Section, Table } from "@/components/panel/ui";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const navMock = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, className, onClick }: { children: ReactNode; to: string; className?: string; onClick?: () => void }) => (
    <a href={to} className={className} onClick={onClick}>
      {children}
    </a>
  ),
  useNavigate: () => navMock,
  useRouterState: ({ select }: { select: (s: { location: { pathname: string } }) => string }) =>
    select({ location: { pathname: "/admin" } }),
}));

vi.mock("@/components/pb/shell", () => ({
  Logo: () => <span>Fruitgo</span>,
}));

vi.mock("@/lib/api", () => ({
  apiConfigured: () => false,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const navItems: NavItem[] = [
  { to: "/admin", label: "Overview", icon: House, exact: true },
  { to: "/admin/settings", label: "Settings", icon: Settings },
];

describe("Admin panel mobile responsiveness", () => {
  it("prevents page-level grid blowout and bounds DateRange & Detail on narrow mobile screens", () => {
    const { container } = render(
      <PanelLayout
        items={navItems}
        base="/admin"
        who="Admin"
        avatarName="Admin User"
        unread={2}
        onBell={vi.fn()}
        onLogout={vi.fn()}
        profileTo="/admin/settings"
      >
        <div className="grid gap-4 xl:grid-cols-3">
          <Section title="Transactions" action={<DateRange from="" to="" onFrom={vi.fn()} onTo={vi.fn()} />}>
            <Table head={["ID", "User", "Amount"]}>
              <tr>
                <td>TX1</td>
                <td>Riyaj</td>
                <td>₹500</td>
              </tr>
            </Table>
            <Detail rows={[["Long Reference", "https://cdn.fruitgo.in/very-long-unbroken-reference-string"]]} />
          </Section>
        </div>
      </PanelLayout>,
    );

    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain("overflow-x-clip");

    const section = container.querySelector("section.panel-card") as HTMLElement;
    expect(section.className).toContain("min-w-0");

    const tableWrap = section.querySelector("div.overflow-x-auto") as HTMLElement;
    expect(tableWrap.className).toContain("w-full");
    expect(tableWrap.className).toContain("max-w-full");

    const fromInput = screen.getByLabelText("From date") as HTMLInputElement;
    const dateRangeWrap = fromInput.parentElement as HTMLElement;
    expect(dateRangeWrap.className).toContain("grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]");
    expect(fromInput.className).toContain("min-w-0");

    const detailDd = screen.getByText("https://cdn.fruitgo.in/very-long-unbroken-reference-string");
    expect(detailDd.className).toContain("min-w-0");
    expect(detailDd.className).toContain("break-words");

    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    const drawerDialog = screen.getByRole("dialog", { name: "Navigation menu" });
    const aside = drawerDialog.querySelector("aside") as HTMLElement;
    expect(aside.className).toContain("max-w-[82vw]");
    fireEvent.click(screen.getAllByRole("button", { name: "Close menu" })[0]!);
    expect(screen.queryByRole("dialog", { name: "Navigation menu" })).toBeNull();
  });

  it("constrains DialogContent and AlertDialogContent safely inside mobile viewports with scrollable height", () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Plan</DialogTitle>
            <DialogDescription>Mobile dialog check</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <button type="button">Cancel</button>
            <button type="button">Save</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>,
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog.className).toContain("w-[calc(100%-1.5rem)]");
    expect(dialog.className).toContain("max-h-[90dvh]");
    expect(dialog.className).toContain("overflow-y-auto");

    cleanup();

    render(
      <AlertDialog open>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete item?</AlertDialogTitle>
            <AlertDialogDescription>Alert dialog check</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>,
    );

    const alert = screen.getByRole("alertdialog");
    expect(alert.className).toContain("w-[calc(100%-1.5rem)]");
    expect(alert.className).toContain("max-h-[90dvh]");
    expect(alert.className).toContain("overflow-y-auto");
  });
});

