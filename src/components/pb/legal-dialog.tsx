import { FileText, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type LegalDocType = "terms" | "privacy";

type LegalSection = {
  heading: string;
  body: string;
};

type LegalDocument = {
  title: string;
  subtitle: string;
  icon: typeof FileText;
  sections: LegalSection[];
};

const LEGAL_DOCS: Record<LegalDocType, LegalDocument> = {
  terms: {
    title: "Fruitgo Terms & Conditions",
    subtitle: "Please review these terms before creating your Fruitgo account.",
    icon: FileText,
    sections: [
      {
        heading: "1. Account Registration & Security",
        body: "Accounts require a valid +91 mobile number verified via SMS OTP. You are responsible for keeping your password private and ensuring all account details provided are accurate.",
      },
      {
        heading: "2. Deposits, Plans & Rewards",
        body: "Confirmed deposits are credited to your deposit wallet and used to activate available plans. Eligible daily plan returns, gift code rewards, joining bonuses, and referral commissions are credited to your withdrawable wallet according to active plan and referral rules.",
      },
      {
        heading: "3. Withdrawals & Fair Use",
        body: "Withdrawals are sent to your saved bank account and may be reviewed before payout completion. Duplicate accounts, automated abuse, or invalid referral activity may lead to bonus reversal or account suspension.",
      },
      {
        heading: "4. Platform Updates & Availability",
        body: "Fruitgo may update plan offerings, commission rules, or temporarily enable maintenance windows when needed to protect platform stability and member accounts.",
      },
    ],
  },
  privacy: {
    title: "Fruitgo Privacy Policy",
    subtitle: "How Fruitgo collects, uses, and protects your account information.",
    icon: ShieldCheck,
    sections: [
      {
        heading: "1. Information Collected",
        body: "We collect your name, mobile number, optional city, invitation code details, saved bank account information for payouts, and wallet or plan transaction records required to run your account.",
      },
      {
        heading: "2. How Your Information Is Used",
        body: "Your information is used strictly for SMS OTP verification, account login sessions, deposit confirmation, plan accrual, withdrawal processing, referral tracking, and support or security monitoring.",
      },
      {
        heading: "3. Security & Data Handling",
        body: "Account passwords are stored using one-way cryptographic hashes, authenticated sessions use HTTP-only cookies, and personal contact or banking details are never sold or displayed publicly.",
      },
      {
        heading: "4. Managing Your Account",
        body: "You can view your transaction records and update your display name, city, notification preferences, or password anytime from your profile settings.",
      },
    ],
  },
};

/** Displays Fruitgo Terms & Conditions or Privacy Policy in a mobile-friendly modal dialog. */
export function LegalDialog({
  doc,
  onClose,
  onAccept,
}: {
  doc: LegalDocType | null;
  onClose: () => void;
  onAccept?: () => void;
}) {
  const active = doc ? LEGAL_DOCS[doc] : null;
  const Icon = active?.icon ?? FileText;

  return (
    <Dialog open={doc !== null} onOpenChange={open => { if (!open) onClose(); }}>
      {active && (
        <DialogContent className="w-[calc(100%-24px)] max-w-[400px] max-h-[82dvh] overflow-y-auto rounded-3xl border border-border bg-card p-6 text-card-foreground shadow-soft">
          <DialogHeader className="text-left">
            <div className="mb-2 inline-flex size-10 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Icon className="size-5" />
            </div>
            <DialogTitle className="text-lg font-extrabold text-foreground">{active.title}</DialogTitle>
            <DialogDescription className="text-xs leading-relaxed text-muted-foreground">{active.subtitle}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            {active.sections.map(s => (
              <section key={s.heading} className="rounded-2xl bg-muted/70 p-3.5">
                <h3 className="text-xs font-bold text-primary-deep">{s.heading}</h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{s.body}</p>
              </section>
            ))}
          </div>
          <DialogFooter className="flex-row gap-2 sm:justify-end">
            <Button type="button" variant="outline" className="flex-1 rounded-full" onClick={onClose}>
              Close
            </Button>
            {onAccept && (
              <Button
                type="button"
                className="flex-1 rounded-full bg-gradient-primary font-bold text-primary-foreground"
                onClick={() => {
                  onAccept();
                  onClose();
                }}
              >
                I Agree
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}

