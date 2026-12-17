import { Link } from "@tanstack/react-router";
import { ChevronRight, Gift, History, PartyPopper, Sparkles } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { inr } from "@/lib/demo-data";

const CONFETTI_SPECS = [
  { left: "6%", delay: "0s", drift: "18px", rot: "210deg", color: "oklch(0.8868 0.1470 102.2)" },
  { left: "14%", delay: "0.25s", drift: "-14px", rot: "-185deg", color: "oklch(0.78 0.19 142)" },
  { left: "23%", delay: "0.1s", drift: "12px", rot: "260deg", color: "oklch(1 0 0)" },
  { left: "32%", delay: "0.45s", drift: "-18px", rot: "-240deg", color: "oklch(0.85 0.17 85)" },
  { left: "42%", delay: "0.15s", drift: "16px", rot: "190deg", color: "oklch(0.72 0.17 150)" },
  { left: "52%", delay: "0.35s", drift: "-12px", rot: "290deg", color: "oklch(0.8868 0.1470 102.2)" },
  { left: "62%", delay: "0.05s", drift: "20px", rot: "-200deg", color: "oklch(0.85 0.17 85)" },
  { left: "72%", delay: "0.3s", drift: "-16px", rot: "225deg", color: "oklch(1 0 0)" },
  { left: "82%", delay: "0.2s", drift: "14px", rot: "-250deg", color: "oklch(0.78 0.19 142)" },
  { left: "91%", delay: "0.4s", drift: "-20px", rot: "180deg", color: "oklch(0.8868 0.1470 102.2)" },
] as const;

/** Welcome promo banner highlighting the ₹110 first-investment joining bonus. */
export function JoiningBonusBanner({ to, compact = false }: { to?: "/plans" | "/login"; compact?: boolean }) {
  return (
    <div className={`jb-offer-banner rounded-2xl ${compact ? "mb-3 p-3" : "my-2.5 p-3.5"}`}>
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gold text-foreground shadow-sm">
          <Gift className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-gold">
            <Sparkles className="size-3" />
            Welcome Offer · First Plan Only
          </p>
          <p className="mt-0.5 text-sm font-extrabold leading-snug">
            Invest for the First Time & Get ₹110 Bonus!
          </p>
          <p className="mt-0.5 text-[11px] text-primary-foreground/85">
            Automatically credited to your wallet after your first active investment.
          </p>
        </div>
        {to && (
          <Button asChild size="sm" className="h-8 shrink-0 rounded-full bg-gold px-3 text-xs font-extrabold text-foreground hover:bg-gold/90">
            <Link to={to}>
              Claim
              <ChevronRight className="size-3.5" />
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}

/** Celebratory green & gold popup shown after backend confirms the ₹110 joining bonus. */
export function JoiningBonusPopup({
  open,
  amount,
  planName,
  onClose,
}: {
  open: boolean;
  amount: number;
  planName?: string;
  onClose: () => void;
}) {
  const [displayAmount, setDisplayAmount] = useState(amount);

  useEffect(() => {
    if (!open || amount <= 0) return;
    if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
      setDisplayAmount(amount);
      return;
    }
    let rafId = 0;
    const start = performance.now();
    const duration = 500;
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      setDisplayAmount(Math.round(amount * (1 - Math.pow(1 - progress, 3))));
      if (progress < 1) rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [open, amount]);

  if (!open) return null;

  return (
    <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent className="jb-popup-shell w-[calc(100%-24px)] max-w-[380px] overflow-hidden rounded-3xl p-6 text-center">
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          {CONFETTI_SPECS.map((c, idx) => (
            <span
              key={idx}
              className="jb-confetti-piece"
              style={{
                left: c.left,
                background: c.color,
                animationDelay: c.delay,
                "--jb-drift": c.drift,
                "--jb-rot": c.rot,
              } as CSSProperties}
            />
          ))}
        </div>

        <DialogHeader className="relative z-10 items-center text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-foreground/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-gold ring-1 ring-gold/40">
            <PartyPopper className="size-3.5" />
            First Investment Reward
          </span>

          <div className="jb-amount-badge mx-auto mt-4 inline-flex flex-col items-center rounded-2xl px-7 py-3.5">
            <span className="text-[11px] font-extrabold uppercase tracking-wider opacity-80">Joining Bonus</span>
            <strong className="mt-0.5 text-4xl font-black tracking-tight" aria-label={`Bonus credited: ${inr(amount)}`}>
              +{inr(displayAmount)}
            </strong>
          </div>

          <DialogTitle className="mt-4 text-xl font-extrabold text-primary-foreground">
            Joining Bonus Credited!
          </DialogTitle>
          <DialogDescription className="mt-1 text-sm font-semibold leading-relaxed text-gold">
            Congratulations! 🎉 You&apos;ve received ₹{amount} as your Joining Bonus.
          </DialogDescription>
        </DialogHeader>

        <p className="relative z-10 rounded-2xl bg-primary-foreground/12 px-3.5 py-2.5 text-xs leading-relaxed text-primary-foreground/90">
          {planName ? `${planName} is now active. ` : ""}₹{amount} has been added to your withdrawable wallet balance.
        </p>

        <div className="relative z-10 mt-1 grid grid-cols-2 gap-2.5">
          <Button asChild variant="outline" className="h-11 rounded-full border-gold/60 bg-primary-foreground/10 font-bold text-primary-foreground hover:bg-primary-foreground/20 hover:text-primary-foreground">
            <Link to="/history" onClick={onClose}>
              <History className="size-4" />
              View History
            </Link>
          </Button>
          <Button type="button" onClick={onClose} className="h-11 rounded-full bg-gold font-extrabold text-foreground hover:bg-gold/90">
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

