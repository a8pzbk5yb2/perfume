export const PLAN_REFERRAL_MAX_INR = 1_000_000;

export type PlanReferralConfig = {
  enabled: boolean;
  reward1: number;
  reward2: number;
  reward3: number;
};

export type PlanReferralValidationErrors = Partial<
  Record<"reward1" | "reward2" | "reward3", string>
>;

export function emptyPlanReferralConfig(): PlanReferralConfig {
  return { enabled: false, reward1: 0, reward2: 0, reward3: 0 };
}

export function referralOrdinalLabel(position: number): "1st" | "2nd" | "3rd" {
  if (position === 2) return "2nd";
  if (position === 3) return "3rd";
  return "1st";
}

export function computeCycleSlot(eligibleCount: number): {
  cycleNumber: number;
  currentCycleCount: number;
  completedCycles: number;
  nextPosition: 1 | 2 | 3;
} {
  const safe = Math.max(0, Math.floor(eligibleCount));
  const rem = safe % 3;
  return {
    cycleNumber: Math.floor(safe / 3) + 1,
    currentCycleCount: rem,
    completedCycles: Math.floor(safe / 3),
    nextPosition: (rem + 1) as 1 | 2 | 3,
  };
}

export function istDateString(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function validatePlanReferralConfig(cfg: PlanReferralConfig): PlanReferralValidationErrors {
  const errs: PlanReferralValidationErrors = {};
  for (const key of ["reward1", "reward2", "reward3"] as const) {
    const val = cfg[key];
    if (!Number.isInteger(val) || val < 0 || val > PLAN_REFERRAL_MAX_INR) {
      errs[key] = "Enter a whole number from ₹0 to ₹10,00,000";
    } else if (cfg.enabled && val < 1) {
      errs[key] = "Enter an amount of at least ₹1";
    }
  }
  return errs;
}

/** Parses a raw tier input string, treating blank input as NaN so required checks catch it. */
export function parseTierValue(raw: string): number {
  const trimmed = raw.trim();
  return trimmed === "" ? Number.NaN : Number(trimmed);
}

/** Extracts non-empty string field messages from an API error object. */
export function extractApiFields(err: unknown): Record<string, string> {
  if (typeof err !== "object" || err === null || !("fields" in err)) return {};
  const raw = (err as { fields?: unknown }).fields;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>).filter(
      ([, v]) => typeof v === "string" && v.length > 0,
    ),
  ) as Record<string, string>;
}

/** Maps API field errors into plan referral tier errors, general error, and first toastable message. */
export function extractPlanReferralFieldErrors(err: unknown): {
  fieldErrors: PlanReferralValidationErrors;
  generalError: string;
  firstError: string;
} {
  const fields = extractApiFields(err);
  const fieldErrors: PlanReferralValidationErrors = {
    ...(fields["reward1"] ? { reward1: fields["reward1"] } : {}),
    ...(fields["reward2"] ? { reward2: fields["reward2"] } : {}),
    ...(fields["reward3"] ? { reward3: fields["reward3"] } : {}),
  };
  const generalError = fields["enabled"] ?? fields["referralRewards"] ?? "";
  const firstError =
    fieldErrors.reward1 ?? fieldErrors.reward2 ?? fieldErrors.reward3 ?? generalError;
  return { fieldErrors, generalError, firstError };
}
