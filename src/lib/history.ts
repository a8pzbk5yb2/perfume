import type { ApiTransaction } from "./api";

export const HISTORY_TABS = ["Deposit", "Withdrawal", "Other Income"] as const;
export type HistoryTab = (typeof HISTORY_TABS)[number];
export type TxDisplayStatus = "pending" | "processing" | "success" | "failed";
export type TxDisplayLabel = "Pending" | "Processing" | "Success" | "Failed";

type FilterableTx = {
  type: string;
  rawType?: ApiTransaction["rawType"];
  bucket?: ApiTransaction["bucket"];
};

function isDeposit(tx: FilterableTx): boolean {
  if (tx.rawType === "deposit") return true;
  if (tx.rawType === "admin_adjust") return tx.bucket === "deposit";
  return !tx.rawType && (tx.type === "Deposit" || (tx.type === "Adjustment" && tx.bucket === "deposit"));
}

/** True when a history row represents a withdrawal request. */
export function isWithdrawalTx(tx: FilterableTx): boolean {
  return tx.rawType ? tx.rawType === "withdrawal" : tx.type === "Withdrawal";
}

/** Parses an optional tab query param into a valid HistoryTab. */
export function parseHistoryTab(raw?: unknown): HistoryTab | undefined {
  if (typeof raw !== "string") return undefined;
  return (HISTORY_TABS as readonly string[]).includes(raw) ? (raw as HistoryTab) : undefined;
}

/** Normalizes transaction or withdrawal workflow status into pending, processing, success, or failed. */
export function normalizeTxStatus(status?: string | null): TxDisplayStatus {
  const s = (status ?? "").trim();
  const upper = s.toUpperCase();
  if (upper === "PENDING_ADMIN_APPROVAL" || upper === "PENDING") return "pending";
  if (upper === "APPROVED" || upper === "PROCESSING" || upper === "API_UNKNOWN") return "processing";
  if (upper === "SUCCESS" || upper === "APPROVED_TX" || s.toLowerCase() === "approved") return "success";
  if (upper === "FAILED" || upper === "REJECTED") return "failed";
  return "pending";
}

/** Formats normalized status into user-facing label: Pending, Processing, Success, or Failed. */
export function txStatusLabel(status?: string | null): TxDisplayLabel {
  const map: Record<TxDisplayStatus, TxDisplayLabel> = {
    pending: "Pending",
    processing: "Processing",
    success: "Success",
    failed: "Failed",
  };
  return map[normalizeTxStatus(status)];
}

/** Filters wallet history items into Deposit, Withdrawal, or Other Income buckets. */
export function filterHistoryTransactions<T extends FilterableTx>(rows: readonly T[], tab: HistoryTab): T[] {
  if (tab === "Deposit") return rows.filter(isDeposit);
  if (tab === "Withdrawal") return rows.filter(isWithdrawalTx);
  return rows.filter(tx => !isDeposit(tx) && !isWithdrawalTx(tx));
}

/** Removes internal payment provider names from strings shown on user-facing screens. */
export function scrubGatewayBranding(text?: string | null, status?: string): string {
  const raw = (text ?? "").trim();
  if (!raw) return "";
  if (
    status?.trim().toUpperCase() === "API_UNKNOWN" ||
    /\bmxpay\s+(?:error:|connection\s+failed|returned\s+(?:http|an\s+unconfirmed))/i.test(raw)
  ) {
    return "Payout is under verification with our payment partner. Please wait for the final update.";
  }
  return raw
    .replace(/\bmxpay\s+accepted\s+payout;\s*/gi, "Payout accepted; ")
    .replace(/\bmxpay\s+deposit\s+confirmed\b/gi, "Deposit confirmed")
    .replace(/\bmxpay(?:\.one)?\b/gi, "Payment Gateway")
    .trim();
}
