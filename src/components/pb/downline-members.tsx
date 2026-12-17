import { useState } from "react";
import { MessageCircle, Users, UserCheck, UserX, Star, LockKeyhole, CircleCheck, CircleX, Search, TrendingUp, Gift, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Status } from "@/components/panel/ui";
import type { ApiDownline, ReferralLevel } from "@/lib/api";
import { inr } from "@/lib/demo-data";
import { fmtDate } from "@/lib/demo-store";
import { referralReminder } from "@/lib/referral-reminder";
import avatar from "@/assets/powerbank-avatar.webp.asset.json";
import rewardArt from "@/assets/pb-wallet.webp.asset.json";

export function DownlineMembers({ data, commission, reminders = false }: { data: ApiDownline; commission?: Record<ReferralLevel, number>; reminders?: boolean }) {
  const [level, setLevel] = useState<ReferralLevel>("B");
  const [status, setStatus] = useState<"All" | "Active" | "Inactive">("All");
  const [search, setSearch] = useState("");
  const stats = data.stats[level];
  const members = data.members[level].filter(m => (status === "All" || m.status === status.toLowerCase()) && `${m.name} ${m.id}`.toLowerCase().includes(search.toLowerCase()));
  return <div className={`space-y-4 ${reminders ? "pb-level-members" : ""}`}>
    <div className="grid grid-cols-3 gap-2 pb-level-select" role="group" aria-label="Referral level">{(["B", "C", "D"] as const).map(l => <Button key={l} variant={l === level ? "default" : "outline"} aria-pressed={l === level} onClick={() => setLevel(l)}>{reminders && (l === level ? <Star aria-hidden="true" /> : <LockKeyhole aria-hidden="true" />)}Level {l}</Button>)}</div>
    <div className="grid grid-cols-3 gap-2 pb-level-stats">{[{ label: "Total", value: stats.total, icon: Users }, { label: "Active", value: stats.active, icon: UserCheck }, { label: "Inactive", value: stats.inactive, icon: UserX }].map(({ label, value, icon: Icon }) => <div key={label} className={`pb-stat !min-h-24 ${label === "Inactive" ? "pb-level-inactive" : ""}`}><Icon /><p className="pb-stat-label">{label}</p><p className="pb-stat-value">{value}</p></div>)}</div>
    {commission && <div className={reminders ? "pb-level-commission" : "flex items-center justify-between border-b py-3"}>{reminders && <ShieldCheck className="pb-level-shield" aria-hidden="true" />}<div><p className="text-sm font-semibold">Level {level} Commission</p><p className="text-xs text-muted-foreground">{({ B: 8, C: 4, D: 2 })[level]}% of daily investment earnings</p></div><strong className="text-success">{inr(commission[level])}</strong>{reminders && <img src={rewardArt.url} alt="" />}</div>}
    {!reminders && <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm"><p>Downline invested <strong>{inr(stats.invested)}</strong></p><p>Investment earnings <strong>{inr(stats.earned)}</strong></p><p>Valid users <strong>{stats.active} / {stats.total}</strong></p></div>}
    <div className="grid grid-cols-3 gap-2 pb-level-filter" role="group" aria-label="Member activity">{(["All", "Active", "Inactive"] as const).map(s => <Button key={s} variant={status === s ? "default" : "outline"} aria-pressed={status === s} onClick={() => setStatus(s)}>{reminders && (s === "All" ? <Users /> : s === "Active" ? <CircleCheck /> : <CircleX />)}{s}</Button>)}</div>
    <div className={reminders ? "pb-level-search" : ""}>{reminders && <Search aria-hidden="true" />}<Input aria-label="Search downline members" placeholder="Search name or user ID" value={search} onChange={e => setSearch(e.target.value)} /></div>
    <ul className="space-y-3">{members.map(m => <li key={m.id} className="pb-level-member rounded-2xl border bg-card p-4 shadow-card"><div className="pb-level-member-top flex items-start justify-between gap-3">{reminders && <div className="pb-level-avatar"><img src={avatar.url} alt="" /><span data-active={m.status === "active"} /></div>}<div className="pb-level-member-name min-w-0"><p className="break-words font-semibold">{m.name}</p><p className="text-xs text-muted-foreground">{m.id} · {fmtDate(m.joined)}</p></div>{reminders ? <span className="pb-level-status" data-active={m.status === "active"}>{m.status === "active" ? <CircleCheck /> : <CircleX />}{m.status === "active" ? "Active" : "Inactive"}</span> : <Status s={m.status} />}</div><div className="pb-level-member-money mt-3 flex flex-wrap gap-4 text-xs"><div>{reminders && <TrendingUp aria-hidden="true" />}<p>Invested <strong>{inr(m.invested)}</strong></p></div><div>{reminders && <Gift aria-hidden="true" />}<p>Earned <strong>{inr(m.earned)}</strong></p></div></div>{reminders && m.status === "inactive" && <Button variant="outline" className="pb-level-reminder mt-3 w-full" onClick={() => { const url = referralReminder(m, `${window.location.origin}/plans`); if (url) window.open(url, "_blank", "noopener,noreferrer"); }} disabled={!referralReminder(m, "")} aria-label={`WhatsApp reminder for ${m.name}`}><MessageCircle />WhatsApp Reminder</Button>}</li>)}</ul>
    {!members.length && <p className="py-8 text-center text-sm text-muted-foreground">No {status === "All" ? "" : status.toLowerCase()} members in Level {level}.</p>}
  </div>;
}
