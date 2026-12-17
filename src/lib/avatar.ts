export const DEFAULT_AVATAR_URL = "/fruitgo-default-avatar.jpg";

/** Resolves the active user's avatar URL (real API or demo store) with default fallback. */
export function resolveAvatarSrc({
  real,
  apiAvatarUrl,
  demoAvatarUrl,
  failedSrc,
}: {
  real: boolean;
  apiAvatarUrl?: string | null;
  demoAvatarUrl?: string | null;
  failedSrc?: string | null;
}): { avatarSrc: string; rawAvatarSrc: string; customAvatarUrl: string; isDefault: boolean } {
  const customAvatarUrl = real ? (apiAvatarUrl ?? "") : (demoAvatarUrl ?? "");
  const rawAvatarSrc = customAvatarUrl || DEFAULT_AVATAR_URL;
  const avatarSrc = failedSrc === rawAvatarSrc ? DEFAULT_AVATAR_URL : rawAvatarSrc;
  return { avatarSrc, rawAvatarSrc, customAvatarUrl, isDefault: avatarSrc === DEFAULT_AVATAR_URL };
}

export function avatarImgClass(isDefault: boolean): string {
  return isDefault ? "h-full w-full bg-white object-contain p-1" : "h-full w-full object-cover object-top";
}
