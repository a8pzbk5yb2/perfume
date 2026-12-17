import { describe, expect, it } from "vitest";
import { referralReminder } from "@/lib/referral-reminder";
describe("manual referral reminder", () => {
  it("opens an inactive member's WhatsApp with a plan link", () => {
    const result = referralReminder({ name: "Asha", mobile: "+919000000000", status: "inactive" }, "https://powerbank.test/plans");
    expect(result).toContain("https://wa.me/919000000000?text=");
    expect(decodeURIComponent(result ?? "")).toContain("https://powerbank.test/plans");
  });
  it("does not remind active members", () => {
    expect(referralReminder({ name: "Asha", mobile: "919000000000", status: "active" }, "https://powerbank.test/plans")).toBeNull();
  });
  it("does not open WhatsApp for a missing mobile number", () => {
    expect(referralReminder({ name: "Asha", mobile: "", status: "inactive" }, "https://powerbank.test/plans")).toBeNull();
  });
});
