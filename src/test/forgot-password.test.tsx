import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { ForgotPassword } from "@/routes/forgot-password";

const postMock = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({}),
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useCanGoBack: () => false,
  useNavigate: () => vi.fn(),
  useRouter: () => ({ history: { canGoBack: () => false, back: vi.fn() } }),
}));

vi.mock("@/lib/api", () => ({
  ApiError: class extends Error {
    constructor(public status: number, public code: string, message: string) {
      super(message);
    }
  },
  apiConfigured: () => true,
  errMessage: (e: unknown, fallback = "Something went wrong.") => (e instanceof Error ? e.message : fallback),
  api: {
    post: (...args: unknown[]) => postMock(...args),
  },
}));

vi.mock("@/components/pb/auth", () => ({
  AuthLayout: ({ children, title }: { children: ReactNode; title: string }) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  ),
  PrimaryButton: ({ children, disabled, type = "button" }: { children: ReactNode; disabled?: boolean; type?: "button" | "submit" }) => (
    <button type={type} disabled={disabled}>
      {children}
    </button>
  ),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ForgotPassword account existence check", () => {
  it("shows error and keeps step 1 when account does not exist", async () => {
    postMock.mockRejectedValueOnce(new Error("No account found with this mobile number"));

    render(<ForgotPassword />);

    fireEvent.change(screen.getByLabelText("Mobile Number"), { target: { value: "9876599999" } });
    fireEvent.click(screen.getByRole("button", { name: "Send SMS Code" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("No account found with this mobile number");
    expect(screen.queryByLabelText("SMS Code")).not.toBeInTheDocument();
  });

  it("advances to OTP entry when account exists and SMS is sent", async () => {
    postMock.mockResolvedValueOnce({ resendIn: 60, expiresIn: 300 });

    render(<ForgotPassword />);

    fireEvent.change(screen.getByLabelText("Mobile Number"), { target: { value: "9876543210" } });
    fireEvent.click(screen.getByRole("button", { name: "Send SMS Code" }));

    expect(await screen.findByText("We sent a 6-digit verification code via SMS to +91 9876543210.")).toBeInTheDocument();
    expect(screen.getByLabelText("SMS Code")).toBeInTheDocument();
  });
});
