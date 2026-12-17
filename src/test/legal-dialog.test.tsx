import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LegalDialog } from "@/components/pb/legal-dialog";

afterEach(cleanup);

describe("LegalDialog", () => {
  it("renders Fruitgo Terms & Conditions without prototype copy and triggers accept", () => {
    const onClose = vi.fn();
    const onAccept = vi.fn();

    render(<LegalDialog doc="terms" onClose={onClose} onAccept={onAccept} />);

    expect(screen.getByText("Fruitgo Terms & Conditions")).toBeInTheDocument();
    expect(screen.queryByText(/prototype/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/no financial services/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "I Agree" }));
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders Fruitgo Privacy Policy without demo browser-reset copy", () => {
    const onClose = vi.fn();

    render(<LegalDialog doc="privacy" onClose={onClose} />);

    expect(screen.getByText("Fruitgo Privacy Policy")).toBeInTheDocument();
    expect(screen.queryByText(/demo data/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/resets on refresh/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
