import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { History, Users, WalletCards } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { meta } from "@/components/pb/shell";
import { Button } from "@/components/ui/button";
import { SearchBox, StatCard, Table, Toolbar, money } from "@/components/panel/ui";
import { api, apiConfigured, errMessage, type ApiMissingCommissions } from "@/lib/api";

export const Route = createFileRoute("/admin/commission-recovery")({
  head: () => meta("Missing Commissions", "Fruitgo admin view of missed level commissions with one-click wallet credit."),
  component: MissingCommissions,
});

function MissingCommissions() {
  const qc = useQueryClient(); const real = apiConfigured();
  const [busy, setBusy] = useState(""); const [search, setSearch] = useState("");
  const q = useQuery({ queryKey: ["admin-missing-commissions"], queryFn: () => api.get<ApiMissingCommissions>("/admin/missing-commissions"), enabled: real, retry: false, staleTime: 0 });
  const users = (q.data?.users ?? []).filter(u => [u.name, u.id, u.mobile].some(v => v.toLowerCase().includes(search.toLowerCase())));
  async function credit(ids: string[], label: string) {
    if (!window.confirm(`Credit missing commission to ${label}'s wallet?`)) return;
    setBusy(ids[0] ?? "all");
    try { const r = await api.post<{ credited: number }>("/admin/missing-commissions/credit", { userIds: ids }); toast.success(`${money(r.credited)} credited to wallet`); await qc.invalidateQueries({ queryKey: ["admin-missing-commissions"] }); }
    catch (e) { toast.error(errMessage(e)); }
    finally { setBusy(""); }
  }
  return <>
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-forest-gradient p-5 text-primary-foreground">
      <div><h2 className="flex items-center gap-2 text-xl font-bold"><History />Missing Commissions</h2><p className="mt-1 text-sm opacity-90">Level B 8% · C 4% · D 2% of daily earnings that were not paid</p></div>
      <Button variant="secondary" disabled={!real || !q.data?.users.length || !!busy} onClick={() => void credit([], "all users")}><WalletCards />{busy === "all" ? "Crediting…" : "Credit All to Wallets"}</Button>
    </div>
    {!real && <p role="alert" className="rounded-md border border-warning bg-warning/10 p-3 text-sm">This needs the connected PHP server.</p>}
    {real && q.isLoading && <p role="status">Loading…</p>}
    {q.isError && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{errMessage(q.error)} <Button variant="outline" size="sm" onClick={() => void q.refetch()}>Retry</Button></p>}
    <div className="grid gap-3 sm:grid-cols-2"><StatCard icon={Users} label="Users with missing commission" value={q.data?.users.length ?? 0} /><StatCard icon={WalletCards} label="Total missing" value={money(q.data?.total ?? 0)} /></div>
    <section className="min-w-0 space-y-3">
      <Toolbar><SearchBox value={search} onChange={setSearch} placeholder="Search name, ID or mobile" /></Toolbar>
      <Table empty={!users.length} head={["User (receives)", "Level B", "Level C", "Level D", "From members", "Missing", ""]}>{users.map(u => <tr key={u.id}>
        <td className="px-3 py-3"><p className="font-semibold">{u.name}</p><p className="text-xs text-muted-foreground">{u.id} · {u.mobile}</p></td>
        <td className="px-3">{money(u.byLevel.B)}</td><td className="px-3">{money(u.byLevel.C)}</td><td className="px-3">{money(u.byLevel.D)}</td>
        <td className="px-3 py-3 text-xs">{u.items.map((i, n) => <p key={n}>{i.from} ({i.fromId}) · Level {i.level} · {i.days} day(s) · {money(i.amount)}</p>)}</td>
        <td className="px-3 font-bold text-primary">{money(u.total)}</td>
        <td className="px-3"><Button size="sm" disabled={!!busy} onClick={() => void credit([u.id], u.name)}>{busy === u.id ? "Crediting…" : "Credit to Wallet"}</Button></td>
      </tr>)}</Table>
      <p className="text-sm text-muted-foreground">Credited amounts appear in the user's withdrawable balance and Transaction History as Referral Bonus. Each day is paid only once.</p>
    </section>
  </>;
}
