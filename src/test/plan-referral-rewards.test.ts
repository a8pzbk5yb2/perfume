import { describe, expect, it, vi } from "vitest";
import {
  computeCycleSlot,
  emptyPlanReferralConfig,
  extractApiFields,
  extractPlanReferralFieldErrors,
  istDateString,
  parseTierValue,
  PLAN_REFERRAL_MAX_INR,
  referralOrdinalLabel,
  validatePlanReferralConfig,
} from "@/lib/plan-referral-rewards";

describe("plan referral reward helpers", () => {
  it("computes cycle slots 1 -> 2 -> 3 -> reset cleanly", () => {
    expect(computeCycleSlot(0)).toEqual({
      cycleNumber: 1,
      currentCycleCount: 0,
      completedCycles: 0,
      nextPosition: 1,
    });
    expect(computeCycleSlot(1)).toEqual({
      cycleNumber: 1,
      currentCycleCount: 1,
      completedCycles: 0,
      nextPosition: 2,
    });
    expect(computeCycleSlot(2)).toEqual({
      cycleNumber: 1,
      currentCycleCount: 2,
      completedCycles: 0,
      nextPosition: 3,
    });
    expect(computeCycleSlot(3)).toEqual({
      cycleNumber: 2,
      currentCycleCount: 0,
      completedCycles: 1,
      nextPosition: 1,
    });
    expect(computeCycleSlot(4)).toEqual({
      cycleNumber: 2,
      currentCycleCount: 1,
      completedCycles: 1,
      nextPosition: 2,
    });
    expect(computeCycleSlot(-2)).toEqual({
      cycleNumber: 1,
      currentCycleCount: 0,
      completedCycles: 0,
      nextPosition: 1,
    });
  });

  it("formats IST calendar date correctly across UTC midnight boundary", () => {
    expect(istDateString(new Date("2026-12-06T18:29:59Z"))).toBe("2026-12-06");
    expect(istDateString(new Date("2026-12-06T18:30:00Z"))).toBe("2026-12-07");
  });

  it("validates enabled vs disabled plan reward configs", () => {
    expect(emptyPlanReferralConfig()).toEqual({
      enabled: false,
      reward1: 0,
      reward2: 0,
      reward3: 0,
    });
    expect(
      validatePlanReferralConfig({ enabled: true, reward1: 50, reward2: 75, reward3: 100 }),
    ).toEqual({});
    expect(
      validatePlanReferralConfig({ enabled: true, reward1: 50, reward2: 0, reward3: 100 }),
    ).toEqual({
      reward2: "Enter an amount of at least ₹1",
    });
    expect(
      validatePlanReferralConfig({ enabled: false, reward1: 0, reward2: 75, reward3: 0 }),
    ).toEqual({});
    expect(
      validatePlanReferralConfig({ enabled: false, reward1: -5, reward2: 10, reward3: 20 }),
    ).toEqual({
      reward1: "Enter a whole number from ₹0 to ₹10,00,000",
    });
    expect(
      validatePlanReferralConfig({
        enabled: true,
        reward1: 12.5,
        reward2: PLAN_REFERRAL_MAX_INR + 1,
        reward3: PLAN_REFERRAL_MAX_INR,
      }),
    ).toEqual({
      reward1: "Enter a whole number from ₹0 to ₹10,00,000",
      reward2: "Enter a whole number from ₹0 to ₹10,00,000",
    });
  });

  it("maps cycle position to ordinal labels", () => {
    expect(referralOrdinalLabel(1)).toBe("1st");
    expect(referralOrdinalLabel(2)).toBe("2nd");
    expect(referralOrdinalLabel(3)).toBe("3rd");
  });

  it("invalidates all plan referral query keys", async () => {
    const { invalidatePlanReferralQueries } = await import("@/lib/api");
    const invalidateQueries = vi.fn();
    invalidatePlanReferralQueries({ invalidateQueries } as unknown as Parameters<
      typeof invalidatePlanReferralQueries
    >[0]);
    expect(invalidateQueries).toHaveBeenCalledTimes(4);
    expect(invalidateQueries.mock.calls.map((c) => c[0])).toEqual([
      { queryKey: ["admin-referrals"] },
      { queryKey: ["admin-plans"] },
      { queryKey: ["plans"] },
      { queryKey: ["me-referrals"] },
    ]);
  });

  it("parses referral tier input values cleanly", () => {
    expect(parseTierValue("50")).toBe(50);
    expect(parseTierValue(" 75 ")).toBe(75);
    expect(parseTierValue("0")).toBe(0);
    expect(parseTierValue("")).toBeNaN();
    expect(parseTierValue("   ")).toBeNaN();
    expect(parseTierValue("abc")).toBeNaN();
  });

  it("extracts non-empty string fields from arbitrary error objects", () => {
    expect(extractApiFields(null)).toEqual({});
    expect(extractApiFields(new Error("boom"))).toEqual({});
    expect(extractApiFields({ fields: null })).toEqual({});
    expect(extractApiFields({ fields: ["bad"] })).toEqual({});
    expect(
      extractApiFields({
        fields: {
          reward1: "Too low",
          reward2: "",
          reward3: 123,
          enabled: "Cannot enable",
        },
      }),
    ).toEqual({
      reward1: "Too low",
      enabled: "Cannot enable",
    });
  });

  it("maps API field errors into plan referral field and general errors", () => {
    expect(extractPlanReferralFieldErrors(new Error("generic"))).toEqual({
      fieldErrors: {},
      generalError: "",
      firstError: "",
    });

    expect(
      extractPlanReferralFieldErrors({
        fields: {
          reward2: "Tier 2 invalid",
          reward3: "Tier 3 invalid",
          enabled: "Toggle invalid",
        },
      }),
    ).toEqual({
      fieldErrors: {
        reward2: "Tier 2 invalid",
        reward3: "Tier 3 invalid",
      },
      generalError: "Toggle invalid",
      firstError: "Tier 2 invalid",
    });

    expect(
      extractPlanReferralFieldErrors({
        fields: { referralRewards: "Invalid payload" },
      }),
    ).toEqual({
      fieldErrors: {},
      generalError: "Invalid payload",
      firstError: "Invalid payload",
    });
  });
});
