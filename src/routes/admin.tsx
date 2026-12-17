import { createFileRoute, Link, Outlet, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowLeftRight, Bell, ChartColumnBig, ChartNoAxesCombined, Eye, EyeOff, Gift, History, House, ListChecks, Loader2, Lock, Settings, ShieldCheck, Upload, User, UserRound, Users, WalletCards } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { DemoBanner, PanelLayout, type NavItem } from "@/components/panel/layout";
import { Logo, meta } from "@/components/pb/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, apiConfigured, errMessage, type ApiAdmin, type ApiAdminOverview } from "@/lib/api";
import { useDemo } from "@/lib/demo-store";

export const Route = createFileRoute("/admin")({ head: () => meta("Admin Panel", "Fruitgo admin panel."), component: AdminLayout });
const items: NavItem[] = [
  { to: "/admin", label: "Overview", icon: House, exact: true, fill: true }, { to: "/admin/users", label: "Users", icon: UserRound, fill: true },
  { to: "/admin/investments", label: "Investments", icon: ChartNoAxesCombined }, { to: "/admin/plans", label: "Plans", icon: ListChecks },
  { to: "/admin/transactions", label: "Transactions", icon: ArrowLeftRight }, { to: "/admin/deposits", label: "Deposits", icon: WalletCards },
  { to: "/admin/withdrawals", label: "Withdrawals", icon: Upload }, { to: "/admin/gift-codes", label: "Gift Codes", icon: Gift },
  { to: "/admin/referrals", label: "Referrals", icon: Users, fill: true }, { to: "/admin/reports", label: "Reports", icon: ChartColumnBig },
  { to: "/admin/commission-recovery", label: "Missing Commissions", icon: History },
  { to: "/admin/notifications", label: "Notifications", icon: Bell, fill: true }, { to: "/admin/settings", label: "Settings", icon: Settings },
];

function AdminLoginGate({ onSuccess }: { onSuccess: () => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) { setErr("Enter username and password"); return; }
    setBusy(true); setErr("");
    try {
      await api.post("/admin/auth/login", { username: username.trim(), password, remember });
      toast.success("Admin signed in");
      onSuccess();
    } catch (er) {
      const m = errMessage(er); setErr(m); toast.error(m);
    } finally { setBusy(false); }
  };

  return <div className="flex min-h-screen flex-col bg-muted/60">
    <DemoBanner />
    <main className="flex flex-1 items-center justify-center px-4 py-8 sm:py-12">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-border bg-card shadow-soft">
        <header className="bg-banner-gradient px-6 pb-6 pt-7 text-primary-foreground sm:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Logo />
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-foreground/15 px-3 py-1 text-[11px] font-bold tracking-wide text-primary-foreground ring-1 ring-primary-foreground/25"><ShieldCheck className="size-3.5 text-lime" />Admin Portal</span>
          </div>
          <h1 className="mt-5 text-2xl font-extrabold tracking-tight">Admin Sign In</h1>
          <p className="mt-1 text-xs text-primary-foreground/85">Sign in with your administrator credentials to manage Fruitgo.</p>
        </header>
        <div className="p-6 sm:p-8">
          <form className="space-y-4" onSubmit={e => void submit(e)}>
            <div className="space-y-1.5">
              <Label htmlFor="adm-user" className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Username</Label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-primary" />
                <Input id="adm-user" className="h-11 rounded-xl bg-background pl-10" placeholder="Enter admin username" value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="adm-pass" className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Password</Label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-primary" />
                <Input id="adm-pass" type={showPw ? "text" : "password"} className="h-11 rounded-xl bg-background pl-10 pr-10" placeholder="Enter password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" />
                <button type="button" onClick={() => setShowPw(v => !v)} aria-label={showPw ? "Hide password" : "Show password"} className="absolute right-2.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                  {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-foreground"><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} className="size-4 rounded accent-primary" />Remember Me</label>
            {err && <p role="alert" className="rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive">{err}</p>}
            <Button type="submit" className="h-11 w-full rounded-full bg-gradient-primary text-sm font-bold text-primary-foreground shadow-soft hover:opacity-95" disabled={busy}>{busy ? <><Loader2 className="animate-spin" />Signing in…</> : "Sign In"}</Button>
          </form>
          <div className="mt-6 border-t border-border pt-4 text-center">
            <Link to="/login" className="inline-flex items-center gap-1.5 text-xs font-bold text-primary-deep transition-colors hover:text-primary"><ArrowLeft className="size-3.5" />Back to User Login</Link>
          </div>
        </div>
      </div>
    </main>
  </div>;
}

function AdminLayout() {
  const d = useDemo(); const nav = useNavigate(); const qc = useQueryClient();
  const real = apiConfigured();
  const q = useQuery({ queryKey: ["admin-me"], queryFn: () => api.get<{ admin: ApiAdmin }>("/admin/me"), enabled: real, retry: false, staleTime: 30_000, refetchIntervalInBackground: false });
  const ovQ = useQuery({ queryKey: ["admin-overview"], queryFn: () => api.get<ApiAdminOverview>("/admin/overview"), enabled: real && !!q.data?.admin, staleTime: 30_000, refetchIntervalInBackground: false });

  if (real && q.isLoading) return <div className="grid min-h-screen place-items-center text-sm text-muted-foreground">Checking admin session…</div>;
  if (real && !q.data?.admin) return <AdminLoginGate onSuccess={() => void qc.invalidateQueries({ queryKey: ["admin-me"] })} />;

  const admin = q.data?.admin;
  const pending = real ? (ovQ.data?.pendingWithdrawals ?? 0) : d.requests.filter(r => r.status === "pending").length;
  return <PanelLayout items={items} base="/admin" who={admin ? `${admin.name.split(" ")[0]} (${admin.role})` : "Admin"} avatarName={admin ? admin.name : "Admin User"} unread={real ? pending : d.adminUnread + pending} profileTo="/admin/settings"
    onBell={() => { if (!real) d.markAllRead("admin"); nav({ to: real ? "/admin/withdrawals" : "/admin/deposits" }); toast(`${pending} ${real ? "withdrawal" : "demo"} requests awaiting review`); }}
    onLogout={() => {
      if (real) {
        void api.post("/admin/auth/logout").catch(() => {});
        qc.clear();
      }
      toast("Signed out of admin"); nav({ to: "/login" });
    }}><Outlet /></PanelLayout>;
}
