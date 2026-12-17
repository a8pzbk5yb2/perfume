import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { DEMO_INVITE_CODES } from "./demo-data";
import { istDateString, type PlanReferralConfig } from "./plan-referral-rewards";

export type UserStatus = "active" | "inactive" | "blocked";
export type Kyc = "verified" | "pending" | "rejected";
export type DemoUser = { id: string; name: string; mobile: string; email?: string; joined: string; balance: number; depositBalance?: number; withdrawableBalance?: number; status: UserStatus; kyc: Kyc; password: string; invite?: string; inviteCode: string; avatarUrl?: string };
export type PlanStatus = "active" | "inactive";
export type DemoPlan = { id: string; name: string; icon: "zap" | "star" | "crown" | "gem"; imageUrl?: string | null; price: number; daily: number; duration: number; validity: string; description: string; status: PlanStatus; referralRewards?: PlanReferralConfig };
export type DemoPlanReferralAward = { id: string; planId: string; referrerId: string; referredId: string; rewardDate: string; cycleNumber: number; positionInCycle: 1 | 2 | 3; rewardAmount: number; createdAt: string };
export type InvStatus = "active" | "completed" | "pending";
export type DemoInvestment = { id: string; userId: string; planId: string; amount: number; daily: number; duration: number; start: string; status: InvStatus };
export type TxType = "Deposit" | "Withdrawal" | "Investment" | "Adjustment" | "Refund" | "Other";
export type TxStatus = "success" | "pending" | "failed";
export type DemoTx = { id: string; userId: string; type: TxType; bucket?: "deposit" | "withdrawable"; direction?: "credit" | "debit"; amount: number; ref: string; status: TxStatus; date: string };
export type ReqStatus = "pending" | "approved" | "rejected";
export type DemoRequest = { id: string; kind: "deposit" | "withdrawal"; userId: string; amount: number; method: string; date: string; status: ReqStatus; note?: string };
export type DemoGiftCode = { id: string; code: string; title: string; reward: number; maxUses: number | null; expiresAt: string | null; status: "active" | "paused"; redeemedBy: { userId: string; code: string; title: string; reward: number; txRef: string; date: string }[] };
export type DemoNotification = { id: string; title: string; body: string; to: "all" | string[]; date: string; readBy: string[] };

const NAMES = ["Rohit Sharma","Priya Verma","Amit Singh","Sneha Patel","Vikas Kumar","Neha Gupta","Arjun Mehta","Kavya Nair","Rahul Joshi","Pooja Reddy","Sanjay Yadav","Anjali Das","Karan Malhotra","Meera Iyer","Deepak Chauhan","Ritu Kapoor","Manish Tiwari","Divya Menon","Suresh Pillai","Isha Bansal","Nikhil Rao","Tanvi Shah","Gaurav Saxena","Riyaj Khan"];
const day = (n: number) => new Date(Date.UTC(2026, 10, 25, 9, 42) - n * 86400000).toISOString();
const pick = <T,>(a: readonly T[], i: number) => a[i % a.length] as T;

function seed() {
  const users: DemoUser[] = NAMES.map((name, i) => ({
    id: `PB${(100231 + i * 137).toString()}`, name, mobile: `9${(812345670 + i * 7919).toString().slice(0, 9)}`,
    ...(i % 3 === 0 ? { email: `${name.split(" ")[0]!.toLowerCase()}@example.test` } : {}),
    joined: day(170 - i * 7), balance: (i * 1370) % 15000, status: pick<UserStatus>(["active","active","active","inactive","active","blocked"], i),
    kyc: pick<Kyc>(["verified","verified","pending","rejected"], i), password: "demo123",
    ...(i > 3 ? { invite: pick(DEMO_INVITE_CODES, i) } : {}), inviteCode: `PB${name.slice(0, 2).toUpperCase()}${i}`,
  }));
  const me = users[users.length - 1]!; me.id = "PB123456"; me.mobile = "9876543210"; me.status = "active"; me.inviteCode = "PB50RK";
  const plans: DemoPlan[] = [
    { id: "PL1", name: "Basic Plan", icon: "zap", price: 100, daily: 10, duration: 30, validity: "30 days", description: "Entry-level sample plan for exploring the prototype.", status: "active", referralRewards: { enabled: true, reward1: 50, reward2: 75, reward3: 100 } },
    { id: "PL2", name: "Silver Plan", icon: "star", price: 500, daily: 60, duration: 30, validity: "30 days", description: "Popular sample tier shown for illustration.", status: "active", referralRewards: { enabled: true, reward1: 100, reward2: 150, reward3: 200 } },
    { id: "PL3", name: "Gold Plan", icon: "crown", price: 1000, daily: 130, duration: 45, validity: "45 days", description: "Premium sample tier with crown badge.", status: "active", referralRewards: { enabled: true, reward1: 150, reward2: 200, reward3: 300 } },
    { id: "PL4", name: "Diamond Plan", icon: "gem", price: 2000, daily: 280, duration: 60, validity: "60 days", description: "Top sample tier shown for illustration.", status: "active", referralRewards: { enabled: true, reward1: 200, reward2: 300, reward3: 500 } },
  ];
  const investments: DemoInvestment[] = Array.from({ length: 36 }, (_, i) => { const p = pick(plans, i * 3 + 1); return { id: `INV${2026001 + i}`, userId: pick(users, i * 5).id, planId: p.id, amount: p.price, daily: p.daily, duration: p.duration, start: day(150 - i * 4), status: pick<InvStatus>(["active","active","completed","pending"], i) }; });
  const types: TxType[] = ["Withdrawal","Deposit","Investment","Withdrawal","Deposit","Refund","Other"];
  const transactions: DemoTx[] = Array.from({ length: 48 }, (_, i) => ({ id: `TXN2026112500${(i + 1).toString().padStart(2, "0")}`, userId: pick(users, i * 7).id, type: pick(types, i), amount: pick([2000,5000,1000,3000,10000,500,1500], i), ref: `REF${(874512 + i * 331).toString()}`, status: pick<TxStatus>(["success","success","pending","success","pending","failed"], i), date: new Date(Date.UTC(2026, 10, 25, 9, 42) - i * 3.7 * 3600000).toISOString() }));
  const requests: DemoRequest[] = Array.from({ length: 28 }, (_, i) => ({ id: `${i % 2 ? "WDR" : "DEP"}${(5001 + i).toString()}`, kind: i % 2 ? "withdrawal" : "deposit", userId: pick(users, i * 3 + (i < 2 ? 23 : 0)).id, amount: pick([10000,5000,2000,1000,3000,500], i), method: i % 2 ? pick(["Bank •••• 4521","UPI demo@okaxis"], i) : pick(["UPI","Bank Transfer","Card","Wallet"], i), date: new Date(Date.UTC(2026, 10, 25, 9, 18) - i * 5 * 3600000).toISOString(), status: pick<ReqStatus>(["pending","pending","approved","rejected","approved"], i) }));
  const giftCodes: DemoGiftCode[] = [
    { id: "GC1", code: "FRUIT50", title: "Welcome Gift", reward: 50, maxUses: 100, expiresAt: null, status: "active", redeemedBy: [] },
    { id: "GC2", code: "FRESH100", title: "Weekend Bonus", reward: 100, maxUses: 25, expiresAt: null, status: "active", redeemedBy: [] },
    { id: "GC3", code: "VIP25", title: "Early Member Drop", reward: 25, maxUses: 10, expiresAt: null, status: "paused", redeemedBy: [] },
  ];
  const notifications: DemoNotification[] = [
    { id: "N1", title: "Welcome to Fruitgo Demo", body: "Explore every screen — all figures are sample data.", to: "all", date: day(2), readBy: [] },
    { id: "N2", title: "New sample plan added", body: "Diamond Plan is now visible in the plans list.", to: "all", date: day(1), readBy: [] },
    { id: "N3", title: "Deposit request update", body: "Your demo deposit request DEP5001 is pending review.", to: [me.id], date: day(0), readBy: [] },
  ];
  const support = { whatsapp: "+91 9876543210", telegram: "@FruitgoSupport", supportContact: "support@fruitgo.in", pdfUrl: "", whatsappGroupUrl: "" };
  const withdrawalSettings = { withdrawalsEnabled: true, feeEnabled: true, feeBasisPoints: 500, minimum: 100, maximum: 500000 };
  const todayIst = istDateString();
  const yesterdayIst = istDateString(new Date(Date.now() - 86400000));
  const nowIso = new Date().toISOString();
  const yesterdayIso = new Date(Date.now() - 86400000).toISOString();
  const planReferralAwards: DemoPlanReferralAward[] = [
    { id: "PRA1", planId: "PL1", referrerId: me.id, referredId: users[0]!.id, rewardDate: todayIst, cycleNumber: 1, positionInCycle: 1, rewardAmount: 50, createdAt: nowIso },
    { id: "PRA2", planId: "PL1", referrerId: me.id, referredId: users[1]!.id, rewardDate: todayIst, cycleNumber: 1, positionInCycle: 2, rewardAmount: 75, createdAt: nowIso },
    { id: "PRA3", planId: "PL2", referrerId: users[0]!.id, referredId: users[2]!.id, rewardDate: todayIst, cycleNumber: 1, positionInCycle: 1, rewardAmount: 100, createdAt: nowIso },
    { id: "PRA4", planId: "PL1", referrerId: users[3]!.id, referredId: users[4]!.id, rewardDate: yesterdayIst, cycleNumber: 1, positionInCycle: 1, rewardAmount: 50, createdAt: yesterdayIso },
  ];
  return { users, plans, investments, transactions, requests, giftCodes, notifications, planReferralAwards, support, withdrawalSettings, currentUserId: null as string | null, adminUnread: 3 };
}

export type DemoState = ReturnType<typeof seed>;
let n = 0; const uid = (p: string) => `${p}${Date.now().toString().slice(-6)}${n++}`;

function useDemoCore() {
  const [s, set] = useState<DemoState>(seed);
  const up = (f: (d: DemoState) => DemoState) => set(f);
  const actions = {
    signup(v: { name: string; mobile: string; password: string; invite: string }) {
      const u: DemoUser = { id: `PB${(200000 + Math.floor(Math.random() * 799999)).toString()}`, name: v.name.trim(), mobile: v.mobile, joined: new Date().toISOString(), balance: 0, status: "active", kyc: "pending", password: v.password, invite: v.invite.trim().toUpperCase(), inviteCode: `PB${v.name.trim().slice(0, 2).toUpperCase()}${Math.floor(Math.random() * 90 + 10)}` };
      up(d => ({ ...d, users: [...d.users, u], currentUserId: u.id, adminUnread: d.adminUnread + 1 })); return u;
    },
    login(mobile: string, password: string): string | null {
      const u = s.users.find(x => x.mobile === mobile);
      if (!u || u.password !== password) return "Incorrect mobile number or password";
      if (u.status === "blocked") return "This demo account is blocked by the admin";
      up(d => ({ ...d, currentUserId: u.id })); return null;
    },
    impersonateDemoUser(userId: string): string | null {
      const u = s.users.find(x => x.id === userId);
      if (!u) return "User not found";
      if (u.status === "blocked") return "Unblock this user before logging in as them";
      up(d => ({ ...d, currentUserId: u.id }));
      return null;
    },
    logout: () => up(d => ({ ...d, currentUserId: null })),
    /** Puts a real signed-in account (from the PHP API) into the panels. */
    setApiUser(a: { id: string; name: string; mobile: string; status: UserStatus; joined: string }) {
      up(d => {
        const prev = d.users.find(u => u.id === a.id);
        const u: DemoUser = { ...(prev ?? { balance: 0, kyc: "pending", password: "", inviteCode: a.id }), id: a.id, name: a.name, mobile: a.mobile, status: a.status, joined: a.joined };
        return { ...d, users: prev ? d.users.map(x => x.id === a.id ? u : x) : [...d.users, u], currentUserId: a.id, adminUnread: d.adminUnread + (prev ? 0 : 1) };
      });
    },
    addUser: (u: Omit<DemoUser, "id" | "joined" | "password" | "inviteCode">) => up(d => ({ ...d, users: [{ ...u, id: uid("PB"), joined: new Date().toISOString(), password: "demo123", inviteCode: uid("PBX") }, ...d.users] })),
    updateUser: (id: string, p: Partial<DemoUser>) => up(d => ({ ...d, users: d.users.map(u => u.id === id ? { ...u, ...p } : u) })),
    adjustDemoWallet(userId: string, direction: "credit" | "debit", bucket: "deposit" | "withdrawable", amount: number, note = ""): string | null {
      const target = s.users.find(u => u.id === userId);
      if (!target) return "User not found";
      const curDep = target.depositBalance ?? 0;
      const curWdr = target.withdrawableBalance ?? target.balance;
      const activeBal = bucket === "deposit" ? curDep : curWdr;
      if (direction === "debit" && activeBal < amount) {
        return `Insufficient ${bucket} balance to debit`;
      }
      const nextDep = bucket === "deposit" ? Number((curDep + (direction === "credit" ? amount : -amount)).toFixed(2)) : curDep;
      const nextWdr = bucket === "withdrawable" ? Number((curWdr + (direction === "credit" ? amount : -amount)).toFixed(2)) : curWdr;
      const label = bucket === "deposit" ? "Deposit" : "Withdrawable";
      const tx: DemoTx = {
        id: uid("TXN"),
        userId,
        type: "Adjustment",
        bucket,
        direction,
        amount,
        ref: note.trim() || `Admin ${direction} (${label})`,
        status: "success",
        date: new Date().toISOString(),
      };
      up(d => ({
        ...d,
        users: d.users.map(u =>
          u.id === userId ? { ...u, depositBalance: nextDep, withdrawableBalance: nextWdr, balance: Number((nextDep + nextWdr).toFixed(2)) } : u,
        ),
        transactions: [tx, ...d.transactions],
      }));
      return null;
    },
    savePlan: (p: DemoPlan) => up(d => ({ ...d, plans: d.plans.some(x => x.id === p.id) ? d.plans.map(x => x.id === p.id ? p : x) : [...d.plans, p] })),
    updatePlanReferralConfig: (planId: string, cfg: PlanReferralConfig) => up(d => ({ ...d, plans: d.plans.map(p => p.id === planId ? { ...p, referralRewards: { ...cfg } } : p) })),
    deletePlan: (id: string) => up(d => ({ ...d, plans: d.plans.filter(p => p.id !== id) })),
    newPlanId: () => uid("PL"),
    setInvestment: (id: string, status: InvStatus) => up(d => ({ ...d, investments: d.investments.map(i => i.id === id ? { ...i, status } : i) })),
    requestInvestment: (userId: string, plan: DemoPlan) => up(d => ({ ...d, investments: [{ id: uid("INV"), userId, planId: plan.id, amount: plan.price, daily: plan.daily, duration: plan.duration, start: new Date().toISOString(), status: "pending" }, ...d.investments] })),
    createRequest: (r: Omit<DemoRequest, "id" | "date" | "status">) => up(d => ({ ...d, requests: [{ ...r, id: uid(r.kind === "deposit" ? "DEP" : "WDR"), date: new Date().toISOString(), status: "pending" }, ...d.requests], adminUnread: d.adminUnread + 1 })),
    decide(id: string, status: "approved" | "rejected") {
      up(d => {
        const r = d.requests.find(x => x.id === id); if (!r) return d;
        const note: DemoNotification = { id: uid("N"), title: `Demo ${r.kind} request ${status}`, body: `Your sample ${r.kind} request ${r.id} was ${status}. No real money was moved.`, to: [r.userId], date: new Date().toISOString(), readBy: [] };
        const tx: DemoTx = { id: uid("TXN"), userId: r.userId, type: r.kind === "deposit" ? "Deposit" : "Withdrawal", amount: r.amount, ref: r.id, status: status === "approved" ? "success" : "failed", date: new Date().toISOString() };
        return { ...d, requests: d.requests.map(x => x.id === id ? { ...x, status } : x), notifications: [note, ...d.notifications], transactions: [tx, ...d.transactions] };
      });
    },
    saveGiftCode: (g: DemoGiftCode) => up(d => ({ ...d, giftCodes: d.giftCodes.some(x => x.id === g.id) ? d.giftCodes.map(x => x.id === g.id ? g : x) : [g, ...d.giftCodes] })),
    deleteGiftCode: (id: string) => up(d => ({ ...d, giftCodes: d.giftCodes.filter(g => g.id !== id) })),
    redeemGiftCode: (id: string, userId: string, txRef: string) => up(d => {
      const g = d.giftCodes.find(x => x.id === id);
      if (!g || g.redeemedBy.some(r => r.userId === userId)) return d;
      const date = new Date().toISOString();
      const tx: DemoTx = { id: txRef, userId, type: "Other", amount: g.reward, ref: g.code, status: "success", date };
      return {
        ...d,
        giftCodes: d.giftCodes.map(x => x.id === id ? { ...x, redeemedBy: [{ userId, code: g.code, title: g.title, reward: g.reward, txRef, date }, ...x.redeemedBy] } : x),
        users: d.users.map(u => u.id === userId ? { ...u, balance: u.balance + g.reward } : u),
        transactions: [tx, ...d.transactions],
      };
    }),
    newId: uid,
    notify: (title: string, body: string, to: "all" | string[]) => up(d => ({ ...d, notifications: [{ id: uid("N"), title, body, to, date: new Date().toISOString(), readBy: [] }, ...d.notifications] })),
    markRead: (id: string, who: string) => up(d => ({ ...d, notifications: d.notifications.map(x => x.id === id && !x.readBy.includes(who) ? { ...x, readBy: [...x.readBy, who] } : x) })),
    markAllRead: (who: string) => up(d => ({ ...d, notifications: d.notifications.map(x => x.readBy.includes(who) ? x : { ...x, readBy: [...x.readBy, who] }), adminUnread: who === "admin" ? 0 : d.adminUnread })),
    saveSupport: (v: Partial<DemoState["support"]>) => up(d => ({ ...d, support: { ...d.support, ...v } })),
    saveWithdrawalSettings: (v: Partial<DemoState["withdrawalSettings"]>) => up(d => ({ ...d, withdrawalSettings: { ...d.withdrawalSettings, ...v } })),
  };
  return { ...s, ...actions };
}

type Ctx = ReturnType<typeof useDemoCore>;
const DemoCtx = createContext<Ctx | null>(null);
export function DemoProvider({ children }: { children: ReactNode }) { const v = useDemoCore(); return <DemoCtx.Provider value={v}>{children}</DemoCtx.Provider>; }
export function useDemo() { const c = useContext(DemoCtx); if (!c) throw new Error("useDemo outside DemoProvider"); return c; }
export function useOptionalDemo() { return useContext(DemoCtx); }

export function useLookups() {
  const d = useDemo();
  return useMemo(() => ({
    user: (id: string) => d.users.find(u => u.id === id),
    plan: (id: string) => d.plans.find(p => p.id === id),
  }), [d.users, d.plans]);
}
export const notesFor = (list: DemoNotification[], userId: string) => list.filter(x => x.to === "all" || x.to.includes(userId));
export const fmtDate = (iso: string, time = false) => new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", ...(time ? { hour: "2-digit", minute: "2-digit" } : {}), timeZone: "Asia/Kolkata" });
export function downloadCsv(name: string, rows: Record<string, string | number>[]) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]!);
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = ["# SAMPLE DATA - DEMO ONLY", cols.join(","), ...rows.map(r => cols.map(c => esc(r[c])).join(","))].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
