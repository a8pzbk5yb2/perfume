import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ImgbbImageUploader, MAX_IMAGE_BYTES, validateImageFile } from "@/components/panel/image-uploader";

const uploadMock = vi.fn();

vi.mock("@/lib/api", () => ({
  apiConfigured: () => true,
  errMessage: (e: unknown, fallback = "Upload failed") => (e instanceof Error ? e.message : fallback),
  api: { upload: (...args: unknown[]) => uploadMock(...args) },
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ImgbbImageUploader", () => {
  it("validates image type and 32 MB size limit", () => {
    const big = new File([new Uint8Array(10)], "big.png", { type: "image/png" });
    Object.defineProperty(big, "size", { value: MAX_IMAGE_BYTES + 1 });
    expect(validateImageFile(big)).toMatch(/32 MB/);

    const txt = new File(["hello"], "doc.txt", { type: "text/plain" });
    expect(validateImageFile(txt)).toMatch(/valid image file/);

    const ok = new File(["pngbytes"], "plan.png", { type: "image/png" });
    expect(validateImageFile(ok)).toBeNull();
  });

  it("previews file, uploads to ImgBB with progress, handles retry, and copies URL", async () => {
    const createUrl = vi.fn(() => "blob:preview-plan");
    const revokeUrl = vi.fn();
    vi.stubGlobal("URL", { createObjectURL: createUrl, revokeObjectURL: revokeUrl });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    const onChange = vi.fn();
    render(<ImgbbImageUploader value="" onChange={onChange} />);

    const input = screen.getByLabelText("Choose product image file") as HTMLInputElement;
    const file = new File(["pngbytes"], "powerbank.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [file] } });

    expect(screen.getByAltText("Selected preview")).toHaveAttribute("src", "blob:preview-plan");
    expect(screen.getByText("powerbank.png")).toBeInTheDocument();

    // First attempt fails -> Retry button shown
    uploadMock.mockRejectedValueOnce(new Error("ImgBB rejected request"));
    fireEvent.click(screen.getByRole("button", { name: /upload image/i }));
    await waitFor(() => expect(screen.getByText("ImgBB rejected request")).toBeInTheDocument());

    // Retry succeeds and extracts all metadata
    uploadMock.mockImplementationOnce((_path: string, _fd: FormData, onProgress?: (p: number) => void) => {
      onProgress?.(60);
      return Promise.resolve({
        image: {
          id: "99",
          url: "https://i.ibb.co/abc/powerbank.png",
          displayUrl: "https://i.ibb.co/abc/powerbank.png",
          viewerUrl: "https://ibb.co/abc",
          deleteUrl: "https://ibb.co/abc/del",
          width: 800,
          height: 600,
          size: 4096,
        },
      });
    });

    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("https://i.ibb.co/abc/powerbank.png"));

    expect(screen.getByText(/800 × 600 px/)).toBeInTheDocument();
    expect(screen.getByLabelText("Direct image URL")).toHaveValue("https://i.ibb.co/abc/powerbank.png");

    fireEvent.click(screen.getByRole("button", { name: /copy url/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://i.ibb.co/abc/powerbank.png"));

    vi.unstubAllGlobals();
  });
});

