import { describe, expect, it } from "vitest";
import { withdrawError } from "@/lib/demo-data";
import { validateWithdrawalSettingsForm, withdrawalValidation } from "@/lib/withdrawal";

describe("withdraw rules", () => {
  it("rejects below ₹100", () => expect(withdrawError(99, 1000)).toMatch(/Minimum/));
  it("rejects above balance", () => expect(withdrawError(500, 0)).toMatch(/balance/));
  it("accepts ₹100 with enough balance", () => expect(withdrawError(100, 100)).toBeNull());

  it("enforces paused withdrawals and validates admin withdrawal settings form", () => {
    expect(
      withdrawalValidation("500", 1000, {
        withdrawalsEnabled: false,
        feeEnabled: true,
        feeBasisPoints: 500,
        minimum: 100,
        maximum: 50000,
      }),
    ).toMatch(/paused by admin/i);

    expect(
      validateWithdrawalSettingsForm({
        withdrawalsEnabled: true,
        feeEnabled: false,
        fee: "2.5",
        minimum: "200",
        maximum: "25000",
      }),
    ).toEqual({
      ok: true,
      payload: {
        withdrawalsEnabled: true,
        feeEnabled: false,
        feeBasisPoints: 250,
        minimum: 200,
        maximum: 25000,
      },
    });

    expect(
      validateWithdrawalSettingsForm({
        withdrawalsEnabled: true,
        feeEnabled: true,
        fee: "100",
        minimum: "100",
        maximum: "500",
      }),
    ).toMatchObject({ ok: false });

    expect(
      validateWithdrawalSettingsForm({
        withdrawalsEnabled: true,
        feeEnabled: true,
        fee: "5",
        minimum: "1000",
        maximum: "500",
      }),
    ).toMatchObject({ ok: false });
  });
});
