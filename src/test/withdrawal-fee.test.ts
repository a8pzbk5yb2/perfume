import { describe, expect, it } from "vitest";
import { withdrawalCalculation, withdrawalValidation } from "@/lib/withdrawal";
const settings = { feeEnabled: true, feeBasisPoints: 500, minimum: 100, maximum: 500000 };
describe("withdrawal fee and available balance", () => {
  it("charges ₹50 on ₹1,000 and shows ₹950 net", () => {
    expect(withdrawalCalculation("1000", settings)).toEqual({ amountPaise: 100000, feePaise: 5000, netPaise: 95000, feeBasisPoints: 500 });
  });
  it("disabling fees preserves the full bank payout", () => {
    expect(withdrawalCalculation("1000", { ...settings, feeEnabled: false })?.netPaise).toBe(100000);
  });
  it("checks the full requested amount against withdrawable balance", () => {
    expect(withdrawalValidation("1000", 950, settings)).toBe("Amount exceeds your withdrawable balance");
    expect(withdrawalValidation("1000", 1000, settings)).toBeNull();
  });
  it("enforces admin minimum and maximum for new requests", () => {
    expect(withdrawalValidation("99", 500000, settings)).toContain("Minimum");
    expect(withdrawalValidation("500001", 600000, settings)).toContain("Maximum");
  });
  it("rounds half up to paise", () => expect(withdrawalCalculation("100.10", settings)?.feePaise).toBe(501));
  it("rejects invalid, negative and excess precision amounts", () => {
    for (const amount of ["-1", "1e3", "100.001", "NaN", "0"]) expect(withdrawalCalculation(amount, settings)).toBeNull();
  });
});