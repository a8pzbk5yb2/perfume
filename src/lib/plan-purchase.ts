import type { ApiWallet } from "./api";

/** The PHP purchase transaction can spend both wallet buckets. */
export function canPurchasePlan(price: number, wallet?: ApiWallet): boolean {
  return Number.isFinite(price) && price > 0 && !!wallet &&
    Number.isFinite(wallet.availableBalance) && Math.round(wallet.availableBalance * 100) >= Math.round(price * 100);
}