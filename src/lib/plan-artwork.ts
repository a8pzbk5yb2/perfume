import basicImg from "@/assets/powerbank-plan-basic.webp.asset.json";
import silverImg from "@/assets/powerbank-plan-silver.webp.asset.json";
import goldImg from "@/assets/powerbank-plan-gold.webp.asset.json";
import diamondImg from "@/assets/powerbank-plan-diamond.webp.asset.json";

export const PLAN_ARTWORK = {
  zap: basicImg.url,
  star: silverImg.url,
  crown: goldImg.url,
  gem: diamondImg.url,
} as const;

export type PlanIconName = keyof typeof PLAN_ARTWORK;

/** Resolves a plan or investment product image, falling back to the plan icon emblem. */
export function resolvePlanImage(imageUrl?: string | null, icon?: string | null): string {
  if (imageUrl && imageUrl.trim() !== "") return imageUrl;
  return PLAN_ARTWORK[(icon as PlanIconName) ?? "zap"] ?? PLAN_ARTWORK.zap;
}

