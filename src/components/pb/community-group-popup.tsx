import { AlertTriangle, ChevronRight, Megaphone, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { sanitizeHttpUrl } from "@/lib/public-pdf";

function WhatsAppGlyph({ className = "size-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} fill="currentColor" aria-hidden="true">
      <path d="M16.04 4C9.4 4 4.02 9.35 4.02 15.96c0 2.63.86 5.06 2.31 7.03L4.8 28l5.18-1.48a12.02 12.02 0 0 0 6.06 1.63C22.68 28.15 28 22.8 28 16.19 28 9.57 22.68 4 16.04 4Zm0 21.88a9.87 9.87 0 0 1-5.04-1.38l-.36-.21-3.07.88.82-2.99-.23-.37a9.78 9.78 0 0 1-1.52-5.25c0-5.44 4.43-9.86 9.9-9.86 5.46 0 9.9 4.42 9.9 9.86 0 5.44-4.44 9.92-9.9 9.92Zm5.43-7.4c-.3-.15-1.76-.87-2.04-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.47-.88-.78-1.48-1.75-1.65-2.05-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.18.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.61-.92-2.21-.24-.58-.49-.5-.67-.51l-.57-.01c-.2 0-.52.07-.8.37-.27.3-1.05 1.02-1.05 2.49 0 1.46 1.07 2.88 1.22 3.08.15.2 2.11 3.21 5.1 4.5.71.31 1.27.49 1.7.63.72.23 1.37.2 1.88.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35Z" />
    </svg>
  );
}

/** Community WhatsApp Group modal displayed to users with confirmed deposits when configured by admin. */
export function CommunityGroupPopup({
  open,
  groupUrl,
  onClose,
}: {
  open: boolean;
  groupUrl: string;
  onClose: () => void;
}) {
  const safeUrl = sanitizeHttpUrl(groupUrl);
  if (!open || !safeUrl) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="w-[calc(100%-24px)] max-w-[380px] overflow-visible border-0 bg-transparent p-0 pt-7 pr-2 pl-2 shadow-none sm:p-0 sm:pt-7 sm:pr-2 sm:pl-2 [&>button]:hidden">
        <div className="relative">
          {/* Top overlapping WhatsApp emblem */}
          <div
            aria-hidden="true"
            className="absolute -top-7 left-1/2 z-20 grid size-14 -translate-x-1/2 place-items-center rounded-full bg-white p-1 shadow-lg ring-4 ring-[#1EA849]"
          >
            <div className="grid size-full place-items-center rounded-full bg-gradient-to-br from-[#34D85F] to-[#128C32] text-white">
              <WhatsAppGlyph className="size-7" />
            </div>
          </div>

          {/* Top-right circular dismiss control */}
          <DialogClose
            aria-label="Close community update"
            onClick={onClose}
            className="absolute -right-2 -top-2 z-30 grid size-8 place-items-center rounded-full bg-white text-neutral-800 shadow-md ring-1 ring-black/10 transition-transform hover:scale-105"
          >
            <X className="size-4" strokeWidth={2.6} />
          </DialogClose>

          <div className="max-h-[82dvh] overflow-y-auto overflow-x-hidden rounded-[26px] bg-white shadow-2xl ring-1 ring-black/10">
            {/* Green wavy header banner */}
            <div className="relative bg-gradient-to-br from-[#27C24C] via-[#159938] to-[#0B6F27] px-5 pb-7 pt-9 text-center text-white">
              <div className="flex items-center justify-center gap-3">
                <span className="grid size-11 shrink-0 -rotate-12 place-items-center rounded-2xl bg-white/18 text-white shadow-inner ring-1 ring-white/25">
                  <Megaphone className="size-6" strokeWidth={2.4} />
                </span>
                <div className="text-left">
                  <DialogTitle className="text-[22px] font-black leading-tight tracking-tight text-white">
                    Important
                    <span className="block text-[#FFE600] drop-shadow-sm">Community Update</span>
                  </DialogTitle>
                  <DialogDescription className="sr-only">
                    Our old WhatsApp group has been suspended for review. Join our new WhatsApp group for updates and support.
                  </DialogDescription>
                </div>
              </div>
              <div className="mx-auto mt-2 h-1 w-32 rounded-full bg-gradient-to-r from-[#FFE600]/80 via-[#FFE600] to-transparent" />
              <svg
                viewBox="0 0 400 28"
                preserveAspectRatio="none"
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-px left-0 h-5 w-full fill-white"
              >
                <path d="M0,18 C110,32 280,2 400,16 L400,28 L0,28 Z" />
              </svg>
            </div>

            {/* White body */}
            <div className="space-y-4 px-5 pb-5 pt-2 text-center text-neutral-800">
              <div className="flex items-center gap-3 rounded-2xl border border-[#F5C2C7] bg-[#FDECEF] px-3.5 py-2.5 text-left">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white text-[#DC2626] shadow-xs">
                  <AlertTriangle className="size-5 fill-[#DC2626] text-white" />
                </span>
                <div className="h-8 w-px shrink-0 bg-neutral-300/80" aria-hidden="true" />
                <p className="text-xs font-semibold leading-snug text-neutral-800">
                  Our old WhatsApp Group has been{" "}
                  <span className="font-extrabold text-[#DC2626]">suspended</span> for review.
                </p>
              </div>

              <p className="px-1 text-sm font-semibold leading-relaxed text-neutral-800">
                Please join our <span className="font-extrabold text-[#15803D]">new WhatsApp Group</span> for the latest
                updates, announcements and support.
              </p>

              {/* CTA button with overlapping circular WhatsApp accent */}
              <div className="relative pt-3">
                <div
                  aria-hidden="true"
                  className="absolute left-1/2 top-0 z-10 grid size-7 -translate-x-1/2 place-items-center rounded-full bg-white p-0.5 shadow-sm ring-1 ring-emerald-200"
                >
                  <span className="grid size-full place-items-center rounded-full bg-[#1DB954] text-white">
                    <WhatsAppGlyph className="size-4" />
                  </span>
                </div>
                <Button
                  asChild
                  className="h-12 w-full rounded-full bg-gradient-to-b from-[#2AD157] via-[#159938] to-[#0E7429] px-4 text-sm font-extrabold text-white shadow-md hover:brightness-105"
                >
                  <a href={safeUrl} target="_blank" rel="noopener noreferrer">
                    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-white text-[#159938]">
                      <WhatsAppGlyph className="size-4" />
                    </span>
                    <span className="flex-1 truncate text-center">Join Our New WhatsApp Group</span>
                    <ChevronRight className="size-4 shrink-0" />
                  </a>
                </Button>
              </div>

              <div className="flex items-center justify-center gap-2 rounded-full bg-[#EAF7EE] px-4 py-2 text-xs font-bold text-[#166534]">
                <ShieldCheck className="size-4 shrink-0 text-[#16A34A]" />
                <span>Stay connected for the latest updates!</span>
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

