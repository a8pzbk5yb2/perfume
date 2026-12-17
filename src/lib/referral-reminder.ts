import type { DownlineMember } from "@/lib/api";
export function referralReminder(member: Pick<DownlineMember, "name" | "mobile" | "status">, plansUrl: string): string | null {
  const phone = member.mobile.replace(/\D/g, "");
  if (member.status !== "inactive" || !/^[1-9]\d{7,14}$/.test(phone)) return null;
  return `https://wa.me/${phone}?text=${encodeURIComponent(`Hi ${member.name}, you currently have no active Fruitgo plan. If you would like to invest, you can review the plans, rewards and terms here: ${plansUrl}. Please invest only if it suits you.`)}`;
}
