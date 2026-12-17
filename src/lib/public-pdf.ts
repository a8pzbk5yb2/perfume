import { useQuery } from "@tanstack/react-query";
import { api, apiConfigured, type ApiPublicSupport } from "@/lib/api";

/** Returns a safe http:// or https:// URL, or null when empty or invalid. */
export function sanitizeHttpUrl(raw?: string | null): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? trimmed : null;
  } catch {
    return null;
  }
}

/** Reads the admin-configured public PDF download link from /support (or demo state). */
export function usePublicPdfUrl(demoPdfUrl?: string | null): string | null {
  const real = apiConfigured();
  const supportQ = useQuery({
    queryKey: ["public-support"],
    queryFn: () => api.get<ApiPublicSupport>("/support"),
    enabled: real,
    retry: false,
    staleTime: 60_000,
  });
  return sanitizeHttpUrl(real ? supportQ.data?.pdfUrl : demoPdfUrl);
}

