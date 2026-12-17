import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, CirclePause, Ban, CheckCircle2, ChevronLeft, ChevronRight, LogIn, MinusCircle, MoreHorizontal, Plus, PlusCircle, Users, Wallet } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { meta } from "@/components/pb/shell";
import { Avatar, DateRange, Demo, Detail, ExportBtn, FilterSelect, SearchBox, Section, StatCard, Status, Table, Toolbar, inRange, money, usePaged } from "@/components/panel/ui";
import { ApiError, api, apiConfigured, errMessage, invalidateAdminMoneyQueries, resetUserSessionQueries, type ApiAdmin, type ApiAdminUser, type ApiAdminUsersPage, type ApiTransaction, type ApiUser, type ApiWallet } from "@/lib/api";
import { downloadCsv, fmtDate, useDemo, type DemoUser, type Kyc, type UserStatus } from "@/lib/demo-store";

export const Route = createFileRoute("/admin/users")({ head: () => meta("Users", "Manage Fruitgo users and account status."), component: UsersPage });
type RowUser = { id: string; name: string; mobile: string; status: UserStatus; joined: string; city?: string; inviteCode?: string; email?: string; balance?: number; depositBalance?: number; withdrawableBalance?: number; kyc?: Kyc };
type Mode = { kind: "view" | "edit" | "wallet" | "history" | "add"; u?: RowUser } | null;

export function UsersPage() {
  const d = useDemo(); const qc = useQueryClient(); const nav = useNavigate();
  const real = apiConfigured();
  const [q, setQ] = useState(""); const [dq, setDq] = useState("");
  const [st, setSt] = useState("all"); const [kyc, setKyc] = useState("all");
  const [from, setFrom] = useState(""); const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [mode, setMode] = useState<Mode>(null);
  const [loginBusyId, setLoginBusyId] = useState<string | null>(null);

  useEffect(() => { const t = setTimeout(() => { setDq(q); setPage(1); }, 250); return () => clearTimeout(t); }, [q]);

  const params = new URLSearchParams({ page: String(page), perPage: "15", status: st });
  if (dq.trim()) params.set("q", dq.trim());
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const adminQ = useQuery({ queryKey: ["admin-me"], queryFn: () => api.get<{ admin: ApiAdmin }>("/admin/me"), enabled: real, staleTime: 30_000 });
  const canManageAdmin = !real || adminQ.data?.admin.role === "admin" || adminQ.data?.admin.role === "super_admin";
  const apiQ = useQuery({ queryKey: ["admin-users", dq, st, from, to, page], queryFn: () => api.get<ApiAdminUsersPage>(`/admin/users?${params}`), enabled: real, staleTime: 15_000 });

  const demoRows = useMemo(() => [...d.users].reverse().filter(u => (st === "all" || u.status === st) && (kyc === "all" || u.kyc === kyc) && inRange(u.joined, from, to) && [u.name, u.mobile, u.id].some(x => x.toLowerCase().includes(q.toLowerCase()))), [d.users, q, st, kyc, from, to]);
  const demoPaged = usePaged(demoRows);
  const rows: RowUser[] = real ? (apiQ.data?.items ?? []) : demoPaged.slice;
  const counts = real && apiQ.data ? apiQ.data.counts : { total: d.users.length, active: d.users.filter(u => u.status === "active").length, inactive: d.users.filter(u => u.status === "inactive").length, blocked: d.users.filter(u => u.status === "blocked").length };
  const totalPages = real && apiQ.data ? Math.max(1, Math.ceil(apiQ.data.total / apiQ.data.perPage)) : 1;

  const setStatus = async (u: RowUser, s: UserStatus) => {
    if (!real) { d.updateUser(u.id, { status: s }); toast.success(`${u.name} is now ${s}`); return; }
    try { await api.put(`/admin/users/${u.id}`, { status: s }); void qc.invalidateQueries({ queryKey: ["admin-users"] }); void qc.invalidateQueries({ queryKey: ["admin-overview"] }); toast.success(`${u.name} is now ${s}`); }
    catch (er) { toast.error(errMessage(er)); }
  };

  const directLogin = async (u: RowUser) => {
    if (loginBusyId) return;
    if (u.status === "blocked") {
      toast.error("Unblock this user before logging in as them");
      return;
    }
    if (!real) {
      const err = d.impersonateDemoUser(u.id);
      if (err) { toast.error(err); return; }
      setMode(null);
      toast.success(`Logged in as ${u.name} (demo)`);
      void nav({ to: "/" });
      return;
    }
    setLoginBusyId(u.id);
    try {
      const res = await api.post<{ user: ApiUser }>(`/admin/users/${u.id}/login`);
      d.setApiUser(res.user);
      resetUserSessionQueries(qc);
      setMode(null);
      toast.success(`Logged in as ${res.user.name}`);
      void nav({ to: "/" });
    } catch (er) {
      toast.error(errMessage(er));
    } finally {
      setLoginBusyId(null);
    }
  };

  return <>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard icon={Users} label="Total Users" value={counts.total} /><StatCard icon={CircleCheck} label="Active Users" value={counts.active} />
      <StatCard icon={CirclePause} color="bg-warning/15 text-orange" label="Inactive Users" value={counts.inactive} /><StatCard icon={Ban} color="bg-destructive/12 text-destructive" label="Blocked Users" value={counts.blocked} />
    </div>
    <Section title="All Users" icon={Users} action={<div className="flex flex-wrap gap-2"><ExportBtn onClick={() => downloadCsv(real ? "fruitgo-users.csv" : "fruitgo-users-demo.csv", rows.map(u => ({ id: u.id, name: u.name, mobile: u.mobile, joined: fmtDate(u.joined), status: u.status, balance: u.balance ?? 0, ...(real ? { city: u.city ?? "", inviteCode: u.inviteCode ?? "" } : { email: u.email ?? "", kyc: u.kyc ?? "pending" }) })))} /><Button className="h-10 shrink-0 rounded-xl" onClick={() => setMode({ kind: "add" })}><Plus />Add User</Button></div>}>
      <Toolbar><SearchBox value={q} onChange={setQ} placeholder="Search name, mobile or ID" /><FilterSelect label="Status" value={st} onChange={v => { setSt(v); setPage(1); }} options={["active","inactive","blocked"]} />{!real && <FilterSelect label="KYC" value={kyc} onChange={setKyc} options={["verified","pending","rejected"]} />}<DateRange from={from} to={to} onFrom={v => { setFrom(v); setPage(1); }} onTo={v => { setTo(v); setPage(1); }} /></Toolbar>
      {real && apiQ.isLoading && <p className="py-8 text-center text-sm text-muted-foreground">Loading users…</p>}
      {real && apiQ.isError && <p className="py-8 text-center text-sm text-destructive">{errMessage(apiQ.error, "Failed to load users.")}</p>}
      {(!real || (!apiQ.isLoading && !apiQ.isError)) && <>
        <Table empty={!rows.length} head={real ? ["User","User ID","Full Name","Mobile","Balance","City","Joined","Invite Code","Status","Actions"] : ["User","User ID","Full Name","Mobile","Email","Joined","Demo Balance","Status","KYC","Actions"]}>{rows.map(u => <tr key={u.id} className="hover:bg-muted/40">
          <td className="px-3 py-2"><Avatar name={u.name} /></td><td className="px-3 font-medium">{u.id}</td><td className="px-3">{u.name}</td><td className="px-3">+91 {u.mobile}</td>
          {real ? <><td className="px-3 font-semibold">{money(u.balance ?? 0)}</td><td className="px-3 text-muted-foreground">{u.city || "—"}</td><td className="px-3 whitespace-nowrap">{fmtDate(u.joined)}</td><td className="px-3 font-mono text-xs">{u.inviteCode ?? "—"}</td><td className="px-3"><Status s={u.status} /></td></>
            : <><td className="px-3 text-muted-foreground">{u.email ?? "—"}</td><td className="px-3 whitespace-nowrap">{fmtDate(u.joined)}</td><td className="px-3 font-semibold">{money(u.balance ?? 0)}</td><td className="px-3"><Status s={u.status} /></td><td className="px-3"><Status s={u.kyc ?? "pending"} /></td></>}
          <td className="px-3"><div className="flex items-center gap-1">{canManageAdmin && <Button size="sm" variant="outline" className="h-8 rounded-lg px-2.5 text-xs" disabled={loginBusyId === u.id} aria-label={`Direct login ${u.name}`} onClick={() => void directLogin(u)}><LogIn className="h-3.5 w-3.5" />{loginBusyId === u.id ? "Opening…" : "Login"}</Button>}<DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Actions for ${u.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger><DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => setMode({ kind: "view", u })}>View Profile</DropdownMenuItem>{canManageAdmin && <DropdownMenuItem disabled={loginBusyId === u.id} onClick={() => void directLogin(u)}>Login as User</DropdownMenuItem>}<DropdownMenuItem onClick={() => setMode({ kind: "edit", u })}>Edit User</DropdownMenuItem>
            <DropdownMenuItem onClick={() => setMode({ kind: "wallet", u })}>{real ? "Manage Wallet (Credit / Debit)" : "Demo Wallet (Credit / Debit)"}</DropdownMenuItem><DropdownMenuItem onClick={() => setMode({ kind: "history", u })}>{real ? "View History" : "View Demo History"}</DropdownMenuItem><DropdownMenuSeparator />
            {u.status === "blocked" ? <DropdownMenuItem onClick={() => void setStatus(u, "active")}>Unblock User</DropdownMenuItem> : <DropdownMenuItem className="text-destructive" onClick={() => void setStatus(u, "blocked")}>Block User</DropdownMenuItem>}
            {u.status === "active" ? <DropdownMenuItem onClick={() => void setStatus(u, "inactive")}>Deactivate User</DropdownMenuItem> : <DropdownMenuItem onClick={() => void setStatus(u, "active")}>Activate User</DropdownMenuItem>}
          </DropdownMenuContent></DropdownMenu></div></td></tr>)}</Table>
        {real && apiQ.data ? <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"><span>{apiQ.data.total ? `Showing ${(page - 1) * apiQ.data.perPage + 1}–${Math.min(page * apiQ.data.perPage, apiQ.data.total)} of ${apiQ.data.total} users` : "No users"}</span>
          <div className="flex items-center gap-1"><Button variant="outline" size="icon" className="h-8 w-8" disabled={page <= 1} onClick={() => setPage(p => p - 1)} aria-label="Previous page"><ChevronLeft /></Button><span className="px-2 font-semibold text-foreground">{page} / {totalPages}</span><Button variant="outline" size="icon" className="h-8 w-8" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)} aria-label="Next page"><ChevronRight /></Button></div></div>
          : demoPaged.pager}
      </>}
    </Section>
    <UserDialog mode={mode} real={real} canManageAdmin={canManageAdmin} loginBusy={!!mode?.u && loginBusyId === mode.u.id} onDirectLogin={directLogin} close={() => setMode(null)} />
  </>;
}

export function UserDialog({ mode, real, canManageAdmin = false, loginBusy = false, onDirectLogin, close }: { mode: Mode; real: boolean; canManageAdmin?: boolean; loginBusy?: boolean; onDirectLogin?: (u: RowUser) => void | Promise<void>; close: () => void }) {
  const d = useDemo(); const qc = useQueryClient();
  const [name, setName] = useState(""); const [mobile, setMobile] = useState(""); const [email, setEmail] = useState(""); const [city, setCity] = useState(""); const [pw, setPw] = useState(""); const [kyc, setKyc] = useState<Kyc>("pending"); const [status, setStatus] = useState<UserStatus>("active"); const [busy, setBusy] = useState(false);
  const [adjDir, setAdjDir] = useState<"credit" | "debit">("credit");
  const [adjBucket, setAdjBucket] = useState<"deposit" | "withdrawable">("deposit");
  const [adjAmt, setAdjAmt] = useState("");
  const [adjNote, setAdjNote] = useState("");
  const [adjErr, setAdjErr] = useState("");
  const [adjBusy, setAdjBusy] = useState(false);

  const detailQ = useQuery({
    queryKey: ["admin-user", mode?.u?.id],
    queryFn: () => api.get<{ user: ApiAdminUser & { invitedWith: string | null; referredBy: string | null; referralCount: number } }>(`/admin/users/${mode!.u!.id}`),
    enabled: real && (mode?.kind === "view" || mode?.kind === "wallet" || mode?.kind === "history") && !!mode.u?.id,
  });

  useEffect(() => {
    if (!mode) return;
    if (mode.kind === "edit" && mode.u) {
      setName(mode.u.name); setMobile(mode.u.mobile); setEmail(mode.u.email ?? ""); setCity(mode.u.city ?? ""); setKyc(mode.u.kyc ?? "pending"); setStatus(mode.u.status); setPw("");
    } else if (mode.kind === "add") {
      setName(""); setMobile(""); setEmail(""); setCity(""); setKyc("pending"); setStatus("active"); setPw("");
    } else if (mode.kind === "wallet") {
      setAdjDir("credit"); setAdjBucket("deposit"); setAdjAmt(""); setAdjNote(""); setAdjErr("");
    }
  }, [mode]);

  if (!mode) return null;
  if (mode.kind === "edit" || mode.kind === "add") {
    const save = async () => {
      if (!name.trim() || !/^[6-9]\d{9}$/.test(mobile)) { toast.error("Enter a name and a valid 10-digit mobile"); return; }
      if (!real) {
        const p = { name: name.trim(), mobile, kyc, ...(email ? { email } : {}) };
        if (mode.kind === "edit" && mode.u) d.updateUser(mode.u.id, p); else d.addUser({ ...p, balance: 0, status: "active" } as Omit<DemoUser, "id" | "joined" | "password" | "inviteCode">);
        toast.success(mode.kind === "edit" ? "User updated" : "Demo user added"); close(); return;
      }
      if (mode.kind === "add" && pw && pw.length < 6) { toast.error("Password must be at least 6 characters"); return; }
      setBusy(true);
      try {
        if (mode.kind === "edit" && mode.u) {
          await api.put(`/admin/users/${mode.u.id}`, { name: name.trim(), mobile, status, city: city.trim() });
          toast.success("User updated");
        } else {
          await api.post("/admin/users", { name: name.trim(), mobile, status, city: city.trim(), ...(pw ? { password: pw } : {}) });
          toast.success("User created");
        }
        void qc.invalidateQueries({ queryKey: ["admin-users"] });
        void qc.invalidateQueries({ queryKey: ["admin-overview"] });
        close();
      } catch (er) { toast.error(errMessage(er)); }
      finally { setBusy(false); }
    };
    return <Dialog open onOpenChange={o => !o && close()}><DialogContent><DialogHeader><DialogTitle>{mode.kind === "edit" ? "Edit User" : real ? "Add User" : "Add Demo User"}</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div><Label>Full Name</Label><Input value={name} maxLength={60} onChange={e => setName(e.target.value)} /></div>
        <div><Label>Mobile (+91)</Label><Input value={mobile} inputMode="numeric" maxLength={10} onChange={e => setMobile(e.target.value.replace(/\D/g, ""))} /></div>
        {real ? <>
          <div><Label>City (optional)</Label><Input value={city} maxLength={80} onChange={e => setCity(e.target.value)} /></div>
          {mode.kind === "add" && <div><Label>Initial Password (optional — random if blank)</Label><Input type="password" value={pw} onChange={e => setPw(e.target.value)} /></div>}
          <div><Label>Status</Label><select className="h-10 w-full rounded-md border bg-card px-3" value={status} onChange={e => setStatus(e.target.value as UserStatus)}><option value="active">active</option><option value="inactive">inactive</option><option value="blocked">blocked</option></select></div>
        </> : <>
          <div><Label>Email (optional, fictional)</Label><Input value={email} onChange={e => setEmail(e.target.value)} /></div>
          <div><Label>KYC status</Label><select className="h-10 w-full rounded-md border bg-card px-3" value={kyc} onChange={e => setKyc(e.target.value as Kyc)}><option value="verified">verified</option><option value="pending">pending</option><option value="rejected">rejected</option></select></div>
        </>}
      </div>
      <DialogFooter><Button variant="outline" onClick={close}>Cancel</Button><Button disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</Button></DialogFooter></DialogContent></Dialog>;
  }

  const u = mode.u;
  if (!u) return null;
  const det = detailQ.data?.user;
  const liveDemo = !real ? d.users.find(x => x.id === u.id) : undefined;
  const tx = real ? (det?.transactions ?? []) : d.transactions.filter(t => t.userId === u.id).map(t => ({ ...t, direction: "credit" as const }));
  const w = det?.wallet;
  const depBal = real ? (w?.depositBalance ?? 0) : (liveDemo?.depositBalance ?? 0);
  const wdrBal = real ? (w?.withdrawableBalance ?? 0) : (liveDemo?.withdrawableBalance ?? liveDemo?.balance ?? u.balance ?? 0);
  const totalBal = real ? (w?.availableBalance ?? u.balance ?? 0) : Number((depBal + wdrBal).toFixed(2));

  const submitWalletAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adjBusy) return;
    const parsed = Number(adjAmt);
    if (!Number.isFinite(parsed) || parsed < 0.01 || parsed > 10_000_000) {
      setAdjErr("Enter a valid amount from ₹0.01 to ₹1,00,00,000");
      return;
    }
    const cleanAmt = Number(parsed.toFixed(2));
    if (adjDir === "debit") {
      const availBucket = adjBucket === "deposit" ? depBal : wdrBal;
      if (cleanAmt > availBucket) {
        setAdjErr(`Insufficient ${adjBucket} balance to debit`);
        return;
      }
    }
    setAdjErr("");
    if (!real) {
      const err = d.adjustDemoWallet?.(u.id, adjDir, adjBucket, cleanAmt, adjNote);
      if (err) { setAdjErr(err); return; }
      toast.success(`${adjDir === "credit" ? "Credited" : "Debited"} ${money(cleanAmt)} (${adjBucket}) in demo`);
      setAdjAmt(""); setAdjNote("");
      return;
    }
    setAdjBusy(true);
    try {
      const res = await api.post<{ wallet: ApiWallet; balance: number; transaction: ApiTransaction }>(`/admin/users/${u.id}/wallet`, {
        direction: adjDir,
        bucket: adjBucket,
        amount: cleanAmt,
        ...(adjNote.trim() ? { note: adjNote.trim() } : {}),
      });
      qc.setQueryData<{ user: ApiAdminUser & { invitedWith: string | null; referredBy: string | null; referralCount: number } }>(
        ["admin-user", u.id],
        prev => (prev ? { ...prev, user: { ...prev.user, balance: res.balance, wallet: res.wallet, transactions: [res.transaction, ...(prev.user.transactions ?? [])] } } : prev),
      );
      invalidateAdminMoneyQueries(qc);
      void qc.invalidateQueries({ queryKey: ["admin-user", u.id] });
      toast.success(`${adjDir === "credit" ? "Credited" : "Debited"} ${money(cleanAmt)} ${adjDir === "credit" ? "to" : "from"} ${adjBucket === "deposit" ? "Deposit" : "Withdrawable"} wallet`);
      setAdjAmt(""); setAdjNote("");
    } catch (er) {
      const firstField = er instanceof ApiError ? Object.values(er.fields)[0] : undefined;
      setAdjErr(firstField ?? errMessage(er));
    } finally {
      setAdjBusy(false);
    }
  };

  return <Dialog open onOpenChange={o => !o && !adjBusy && close()}><DialogContent className="max-h-[88dvh] max-w-lg overflow-y-auto"><DialogHeader><DialogTitle className="flex items-center gap-3"><Avatar name={u.name} />{u.name}</DialogTitle><DialogDescription className="sr-only">User account details and wallet management</DialogDescription></DialogHeader>
    {mode.kind === "view" && (
      <>
        {real
          ? (detailQ.isLoading ? <p className="py-4 text-sm text-muted-foreground">Loading details…</p> : <Detail rows={[["User ID", det?.id ?? u.id], ["Mobile", `+91 ${det?.mobile ?? u.mobile}`], ["City", det?.city || "—"], ["Joined", fmtDate(det?.joined ?? u.joined)], ["Last login", det?.lastLogin ? fmtDate(det.lastLogin, true) : "—"], ["Status", <Status key="s" s={det?.status ?? u.status} />], ["Invited with", det?.invitedWith ?? "—"], ["Own invite code", det?.inviteCode ?? u.inviteCode ?? "—"], ["Referrals", String(det?.referralCount ?? 0)]]} />)
          : <Detail rows={[["User ID", u.id], ["Mobile", `+91 ${u.mobile}`], ["Email", u.email ?? "—"], ["Joined", fmtDate(u.joined)], ["Status", <Status key="s" s={u.status} />], ["KYC", <Status key="k" s={u.kyc ?? "pending"} />], ["Own invite code", u.inviteCode ?? "—"]]} />}
        {canManageAdmin && onDirectLogin && (
          <DialogFooter>
            <Button type="button" disabled={loginBusy} onClick={() => void onDirectLogin(u)}>
              <LogIn className="h-4 w-4" />
              {loginBusy ? "Logging in…" : "Login as User"}
            </Button>
          </DialogFooter>
        )}
      </>
    )}
    {mode.kind === "wallet" && (real && detailQ.isLoading ? <p className="py-4 text-sm text-muted-foreground">Loading wallet…</p> : <>
      <div className="rounded-2xl bg-banner-gradient p-5 text-primary-foreground"><p className="text-sm">Available Balance</p><p className="text-3xl font-extrabold">{money(totalBal)}</p><p className="mt-2 text-xs opacity-90">Deposit: {money(depBal)} · Withdrawable: {money(wdrBal)}</p></div>
      {real && <div className="grid grid-cols-3 gap-2 text-center text-xs"><div className="min-w-0 rounded-xl border p-2"><p className="truncate text-muted-foreground">Deposited</p><p className="truncate font-bold">{money(w?.totalDeposited ?? 0)}</p></div><div className="min-w-0 rounded-xl border p-2"><p className="truncate text-muted-foreground">Earned</p><p className="truncate font-bold">{money(w?.totalEarned ?? 0)}</p></div><div className="min-w-0 rounded-xl border p-2"><p className="truncate text-muted-foreground">Withdrawn</p><p className="truncate font-bold">{money(w?.totalWithdrawn ?? 0)}</p></div></div>}
      <form onSubmit={e => void submitWalletAdjust(e)} className="space-y-3 rounded-2xl border bg-muted/20 p-4">
        <div className="flex items-center gap-2 text-sm font-bold"><Wallet className="h-4 w-4 text-primary" />Credit / Debit Wallet</div>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Wallet action">
          <Button type="button" variant="outline" aria-pressed={adjDir === "credit"} onClick={() => { setAdjDir("credit"); setAdjErr(""); }} className={adjDir === "credit" ? "border-primary bg-primary/10 font-bold text-primary" : ""}>
            <PlusCircle className="mr-1.5 h-4 w-4" />Credit (+)
          </Button>
          <Button type="button" variant="outline" aria-pressed={adjDir === "debit"} onClick={() => { setAdjDir("debit"); setAdjErr(""); }} className={adjDir === "debit" ? "border-destructive bg-destructive/10 font-bold text-destructive" : ""}>
            <MinusCircle className="mr-1.5 h-4 w-4" />Debit (-)
          </Button>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Select Wallet Fund</Label>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Select wallet fund">
            <button type="button" aria-pressed={adjBucket === "deposit"} onClick={() => { setAdjBucket("deposit"); setAdjErr(""); }} className={`rounded-xl border p-2.5 text-left text-xs transition-colors ${adjBucket === "deposit" ? "border-primary bg-primary/10 ring-1 ring-primary" : "bg-card hover:bg-muted/40"}`}>
              <p className="font-bold">Deposit</p>
              <p className="mt-0.5 font-semibold text-foreground">{money(depBal)}</p>
              <p className="text-[10px] text-muted-foreground">Plan purchases only</p>
            </button>
            <button type="button" aria-pressed={adjBucket === "withdrawable"} onClick={() => { setAdjBucket("withdrawable"); setAdjErr(""); }} className={`rounded-xl border p-2.5 text-left text-xs transition-colors ${adjBucket === "withdrawable" ? "border-primary bg-primary/10 ring-1 ring-primary" : "bg-card hover:bg-muted/40"}`}>
              <p className="font-bold">Withdrawable</p>
              <p className="mt-0.5 font-semibold text-foreground">{money(wdrBal)}</p>
              <p className="text-[10px] text-muted-foreground">Withdrawals &amp; plans</p>
            </button>
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="wallet-adjust-amount" className="text-xs">Amount (₹)</Label>
            <Input id="wallet-adjust-amount" inputMode="decimal" placeholder="e.g. 500" value={adjAmt} onChange={e => { const val = e.target.value; if (/^\d*(\.\d{0,2})?$/.test(val)) setAdjAmt(val); }} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="wallet-adjust-note" className="text-xs">Reason / Note (optional)</Label>
            <Input id="wallet-adjust-note" maxLength={120} placeholder="e.g. Manual top-up" value={adjNote} onChange={e => setAdjNote(e.target.value)} />
          </div>
        </div>
        {adjErr && <p role="alert" className="text-xs font-medium text-destructive">{adjErr}</p>}
        <Button type="submit" disabled={adjBusy} className={`w-full rounded-full ${adjDir === "debit" ? "bg-destructive text-destructive-foreground hover:bg-destructive/90" : ""}`}>
          {adjBusy ? "Applying…" : `${adjDir === "credit" ? "Credit" : "Debit"} ${adjBucket === "deposit" ? "Deposit" : "Withdrawable"} Wallet`}
        </Button>
      </form>
    </>)}
    {mode.kind === "history" && (real && detailQ.isLoading ? <p className="py-4 text-sm text-muted-foreground">Loading history…</p> : <ul className="max-h-72 space-y-2 overflow-y-auto">{tx.length ? tx.map(t => <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2 text-sm"><span className="min-w-0">{t.type} · {fmtDate(t.date, real)}</span><span className="flex shrink-0 items-center gap-2 font-semibold">{real ? (t.direction === "credit" ? "+" : "-") : ""}{money(t.amount)}<Status s={t.status} /></span></li>) : <p className="py-6 text-center text-sm text-muted-foreground"><CheckCircle2 className="mx-auto mb-1" />{real ? "No wallet transactions yet." : "No demo history yet."}</p>}</ul>)}
    {!real && <p className="text-xs text-muted-foreground"><Demo /> Sample financial data only.</p>}
  </DialogContent></Dialog>;
}
