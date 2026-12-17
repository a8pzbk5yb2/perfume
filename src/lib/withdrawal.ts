import { z } from "zod";
import type { WithdrawalSettings } from "./api";

export const withdrawalAmountSchema = z.string().regex(/^\d{1,7}(?:\.\d{1,2})?$/, "Use a positive amount with at most two decimal places");
export function withdrawalCalculation(amount: string, settings: WithdrawalSettings) {
  const parsed = withdrawalAmountSchema.safeParse(amount);
  if (!parsed.success) return null;
  const [whole = "0", fraction = ""] = parsed.data.split(".");
  const amountPaise = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  const bps = settings.feeEnabled ? settings.feeBasisPoints : 0;
  if (!Number.isInteger(bps) || bps < 0 || bps > 10000 || amountPaise <= 0) return null;
  const feePaise = Math.floor((amountPaise * bps + 5000) / 10000);
  return { amountPaise, feePaise, netPaise: amountPaise - feePaise, feeBasisPoints: bps };
}
export function withdrawalValidation(amount: string, balance: number, settings: WithdrawalSettings): string | null {
  if (settings.withdrawalsEnabled === false) return "Withdrawals are currently paused by admin";
  const c = withdrawalCalculation(amount, settings);
  if (!c || c.netPaise <= 0) return "Enter a valid withdrawal amount";
  if (c.amountPaise < Math.round(settings.minimum * 100)) return `Minimum withdrawal is ₹${settings.minimum}`;
  if (c.amountPaise > Math.round(settings.maximum * 100)) return `Maximum withdrawal is ₹${settings.maximum}`;
  if (c.amountPaise > Math.round(balance * 100)) return "Amount exceeds your withdrawable balance";
  return null;
}

export type WithdrawalSettingsFormValues = {
  withdrawalsEnabled: boolean;
  feeEnabled: boolean;
  fee: string;
  minimum: string;
  maximum: string;
};

/** Maps API or demo withdrawal settings to controlled form field values. */
export function withdrawalSettingsToForm(s?: WithdrawalSettings | null): WithdrawalSettingsFormValues {
  return {
    withdrawalsEnabled: s?.withdrawalsEnabled ?? true,
    feeEnabled: s?.feeEnabled ?? true,
    fee: String((s?.feeBasisPoints ?? 500) / 100),
    minimum: String(s?.minimum ?? 100),
    maximum: String(s?.maximum ?? 500000),
  };
}

/** Validates admin withdrawal settings inputs and converts them to API payload units. */
export function validateWithdrawalSettingsForm(v: WithdrawalSettingsFormValues):
  | { ok: true; payload: { withdrawalsEnabled: boolean; feeEnabled: boolean; feeBasisPoints: number; minimum: number; maximum: number } }
  | { ok: false; error: string } {
  const feeStr = v.fee.trim();
  const minStr = v.minimum.trim();
  const maxStr = v.maximum.trim();
  const pct = Number(feeStr);
  const min = Number(minStr);
  const max = Number(maxStr);
  if (!/^\d{1,2}(?:\.\d{1,2})?$/.test(feeStr) || pct < 0 || pct >= 100) {
    return { ok: false, error: "Fee percentage must be between 0% and 99.99%" };
  }
  if (!withdrawalAmountSchema.safeParse(minStr).success || !withdrawalAmountSchema.safeParse(maxStr).success || min < 1 || max < min || max > 500000) {
    return { ok: false, error: "Minimum must be at least ₹1 and maximum must be between minimum and ₹5,00,000" };
  }
  return {
    ok: true,
    payload: {
      withdrawalsEnabled: v.withdrawalsEnabled,
      feeEnabled: v.feeEnabled,
      feeBasisPoints: Math.round(pct * 100),
      minimum: min,
      maximum: max,
    },
  };
}

export const withdrawalStatusLabel = (status: string) => ({ PENDING_ADMIN_APPROVAL: "Pending Admin Approval", API_UNKNOWN: "Needs Verification" }[status] ?? status.toLowerCase().replaceAll("_", " "));