import { describe, expect, it } from "vitest";
import { filterHistoryTransactions, isWithdrawalTx, normalizeTxStatus, parseHistoryTab, txStatusLabel } from "@/lib/history";

describe("Transaction History filters", () => {
  const apiRows = [
    { id: "1", type: "Deposit", rawType: "deposit" as const, bucket: "deposit" as const },
    { id: "13", type: "Adjustment", rawType: "admin_adjust" as const, bucket: "deposit" as const },
    { id: "2", type: "Withdrawal", rawType: "withdrawal" as const, bucket: "withdrawable" as const },
    { id: "3", type: "Daily Earning", rawType: "earning" as const, bucket: "withdrawable" as const },
    { id: "4", type: "Task Reward", rawType: "task" as const, bucket: "withdrawable" as const },
    { id: "5", type: "Level B Income", rawType: "referral" as const, bucket: "withdrawable" as const },
    { id: "11", type: "Level C Income", rawType: "referral" as const, bucket: "withdrawable" as const },
    { id: "12", type: "Level D Income", rawType: "referral" as const, bucket: "withdrawable" as const },
    { id: "6", type: "Investment", rawType: "investment" as const, bucket: "deposit" as const },
    { id: "7", type: "Refund", rawType: "refund" as const, bucket: "withdrawable" as const },
    { id: "8", type: "Adjustment", rawType: "admin_adjust" as const, bucket: "withdrawable" as const },
    { id: "9", type: "Joining Bonus", rawType: "joining_bonus" as const, bucket: "withdrawable" as const },
    { id: "10", type: "Gift Code", rawType: "gift_code" as const, bucket: "withdrawable" as const },
  ];

  it("shows deposits and Deposit-bucket admin adjustments under Deposit", () => {
    expect(filterHistoryTransactions(apiRows, "Deposit").map(r => r.id)).toEqual(["1", "13"]);
  });

  it("shows only withdrawals under Withdrawal", () => {
    expect(filterHistoryTransactions(apiRows, "Withdrawal").map(r => r.id)).toEqual(["2"]);
  });

  it("shows earnings, tasks, referrals, investments, withdrawable adjustments, joining bonus, gift codes, and refunds under Other Income", () => {
    expect(filterHistoryTransactions(apiRows, "Other Income").map(r => r.id)).toEqual(["3", "4", "5", "11", "12", "6", "7", "8", "9", "10"]);
  });

  it("handles demo rows without rawType", () => {
    const demoRows = [
      { id: "D1", type: "Deposit" },
      { id: "D6", type: "Adjustment", bucket: "deposit" as const },
      { id: "D2", type: "Withdrawal" },
      { id: "D3", type: "Investment" },
      { id: "D4", type: "Refund" },
      { id: "D5", type: "Other" },
      { id: "D7", type: "Adjustment", bucket: "withdrawable" as const },
    ];
    expect(filterHistoryTransactions(demoRows, "Deposit").map(r => r.id)).toEqual(["D1", "D6"]);
    expect(filterHistoryTransactions(demoRows, "Withdrawal").map(r => r.id)).toEqual(["D2"]);
    expect(filterHistoryTransactions(demoRows, "Other Income").map(r => r.id)).toEqual(["D3", "D4", "D5", "D7"]);
  });

  it("normalizes transaction & withdrawal workflow statuses into pending, processing, success, or failed", () => {
    expect(normalizeTxStatus("pending")).toBe("pending");
    expect(normalizeTxStatus("PENDING_ADMIN_APPROVAL")).toBe("pending");
    expect(normalizeTxStatus("APPROVED")).toBe("processing");
    expect(normalizeTxStatus("PROCESSING")).toBe("processing");
    expect(normalizeTxStatus("API_UNKNOWN")).toBe("processing");
    expect(normalizeTxStatus("processing")).toBe("processing");
    expect(normalizeTxStatus("SUCCESS")).toBe("success");
    expect(normalizeTxStatus("success")).toBe("success");
    expect(normalizeTxStatus("FAILED")).toBe("failed");
    expect(normalizeTxStatus("REJECTED")).toBe("failed");
    expect(normalizeTxStatus("failed")).toBe("failed");

    expect(txStatusLabel("pending")).toBe("Pending");
    expect(txStatusLabel("PENDING_ADMIN_APPROVAL")).toBe("Pending");
    expect(txStatusLabel("APPROVED")).toBe("Processing");
    expect(txStatusLabel("PROCESSING")).toBe("Processing");
    expect(txStatusLabel("API_UNKNOWN")).toBe("Processing");
    expect(txStatusLabel("SUCCESS")).toBe("Success");
    expect(txStatusLabel("FAILED")).toBe("Failed");
    expect(txStatusLabel("REJECTED")).toBe("Failed");

    expect(parseHistoryTab("Withdrawal")).toBe("Withdrawal");
    expect(parseHistoryTab("Invalid")).toBeUndefined();
    expect(isWithdrawalTx({ type: "Withdrawal", rawType: "withdrawal" })).toBe(true);
    expect(isWithdrawalTx({ type: "Deposit", rawType: "deposit" })).toBe(false);
  });
});
