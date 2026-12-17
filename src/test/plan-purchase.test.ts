import { describe, expect, it } from "vitest";
import { canPurchasePlan } from "@/lib/plan-purchase";
import type { ApiWallet } from "@/lib/api";

const wallet = (balance: number): ApiWallet => ({ availableBalance: balance, depositBalance: balance, withdrawableBalance: 0, totalDeposited: balance, totalEarned: 0, totalWithdrawn: 0 });
describe("Wallet-only plan purchases", () => {
  it("requires a loaded wallet before confirmation", () => expect(canPurchasePlan(100)).toBe(false));
  it("blocks insufficient balance", () => expect(canPurchasePlan(2000, wallet(1999))).toBe(false));
  it("allows an exact-price balance", () => expect(canPurchasePlan(2000, wallet(2000))).toBe(true));
  it("includes earnings available in the wallet", () => expect(canPurchasePlan(500, { ...wallet(500), depositBalance: 100, withdrawableBalance: 400 })).toBe(true));
  it("rejects invalid prices and balances", () => { expect(canPurchasePlan(0, wallet(500))).toBe(false); expect(canPurchasePlan(100, wallet(NaN))).toBe(false); });
});