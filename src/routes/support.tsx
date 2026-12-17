import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Copy, ExternalLink, Headphones, MessageCircle, Send, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { MobileShell, PageBar, meta } from "@/components/pb/shell";
import { api, apiConfigured, errMessage, type ApiPublicSupport } from "@/lib/api";
import { useOptionalDemo } from "@/lib/demo-store";

export const Route = createFileRoute("/support")({
  head: () => meta("Customer Support", "Contact Fruitgo Customer Support via WhatsApp or Telegram."),
  component: SupportPage,
});

function demoWhatsappUrl(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  if (/^https?:\/\//i.test(t)) return t;
  let digits = t.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length === 10) digits = `91${digits}`;
  return `https://wa.me/${digits}`;
}

function demoTelegramUrl(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  if (/^https?:\/\//i.test(t)) return t;
  const handle = t.replace(/^@+/, "");
  return handle ? `https://t.me/${handle}` : null;
}

function copyText(label: string, value: string) {
  void navigator.clipboard?.writeText(value);
  toast.success(`${label} copied`);
}

export function SupportPage() {
  const real = apiConfigured();
  const demo = useOptionalDemo();

  const q = useQuery({
    queryKey: ["public-support"],
    queryFn: () => api.get<ApiPublicSupport>("/support"),
    enabled: real,
    retry: 1,
    staleTime: 15_000,
  });

  const data: ApiPublicSupport = real
    ? (q.data ?? { whatsapp: "", whatsappUrl: null, telegram: "", telegramUrl: null, supportContact: "" })
    : {
        whatsapp: demo?.support.whatsapp ?? "",
        whatsappUrl: demoWhatsappUrl(demo?.support.whatsapp ?? ""),
        telegram: demo?.support.telegram ?? "",
        telegramUrl: demoTelegramUrl(demo?.support.telegram ?? ""),
        supportContact: demo?.support.supportContact ?? "support@fruitgo.in",
      };

  const hasChannels = Boolean(data.whatsappUrl || data.telegramUrl);

  return (
    <MobileShell nav={false}>
      <header className="rounded-b-[50%_20px] bg-gradient-to-br from-[#FF2538] via-[#D80C35] to-[#A90032] px-4 pb-10 text-white">
        <PageBar title="Customer Support" />
        <div className="mt-1 flex items-center gap-3 px-2">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white/15">
            <Headphones className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <h2 className="text-lg font-extrabold leading-tight">24×7 Help Desk</h2>
            <p className="text-xs text-white/85">Reach our official support team quickly</p>
          </div>
        </div>
      </header>

      <main className="pb-content -mt-5 space-y-3">
        {real && q.isLoading && (
          <div className="rounded-2xl bg-card p-6 text-center text-sm text-muted-foreground shadow-card">
            Loading support details…
          </div>
        )}

        {real && q.isError && (
          <div role="alert" className="rounded-2xl border border-destructive/20 bg-card p-5 text-center shadow-card">
            <p className="text-sm font-medium text-destructive">{errMessage(q.error, "Unable to load support details")}</p>
            <Button variant="outline" size="sm" className="mt-3 rounded-full" onClick={() => void q.refetch()}>
              Try Again
            </Button>
          </div>
        )}

        {(!real || (!q.isLoading && !q.isError)) && (
          <>
            {data.whatsappUrl && (
              <section className="rounded-2xl border border-emerald-500/20 bg-card p-4 shadow-card">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                      <MessageCircle className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-foreground">WhatsApp Support</h3>
                      <p className="truncate font-mono text-xs text-muted-foreground">{data.whatsapp || data.whatsappUrl}</p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 shrink-0"
                    aria-label="Copy WhatsApp"
                    onClick={() => copyText("WhatsApp contact", data.whatsapp || data.whatsappUrl!)}
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
                <Button asChild className="mt-3.5 h-10 w-full rounded-full bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700">
                  <a href={data.whatsappUrl} target="_blank" rel="noopener noreferrer">
                    <MessageCircle className="h-4 w-4" />
                    Chat on WhatsApp
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </Button>
              </section>
            )}

            {data.telegramUrl && (
              <section className="rounded-2xl border border-sky-500/20 bg-card p-4 shadow-card">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-sky-500/12 text-sky-600 dark:text-sky-400">
                      <Send className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-foreground">Telegram Support</h3>
                      <p className="truncate font-mono text-xs text-muted-foreground">{data.telegram || data.telegramUrl}</p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 shrink-0"
                    aria-label="Copy Telegram"
                    onClick={() => copyText("Telegram ID", data.telegram || data.telegramUrl!)}
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
                <Button asChild className="mt-3.5 h-10 w-full rounded-full bg-sky-600 text-xs font-bold text-white hover:bg-sky-700">
                  <a href={data.telegramUrl} target="_blank" rel="noopener noreferrer">
                    <Send className="h-4 w-4" />
                    Message on Telegram
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </Button>
              </section>
            )}

            {!hasChannels && (
              <div className="rounded-2xl bg-card p-6 text-center shadow-card">
                <Headphones className="mx-auto h-9 w-9 text-[#D90B35]" />
                <p className="mt-2 text-sm font-bold">Support channels unavailable</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Customer support details haven&apos;t been configured by the admin yet.
                </p>
              </div>
            )}

            <div className="flex items-start gap-2.5 rounded-2xl border border-[#FF2538]/15 bg-[#FFF5F7] p-3.5 text-xs text-muted-foreground dark:bg-card">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#D90B35]" />
              <p className="leading-relaxed">
                Keep your registered mobile number or User ID ready for faster help. Official Fruitgo support never asks for your password or SMS OTP.
              </p>
            </div>
          </>
        )}
      </main>
    </MobileShell>
  );
}

