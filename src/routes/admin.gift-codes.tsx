import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Gift, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { meta } from "@/components/pb/shell";
import { Demo, Section, Status, Table, money } from "@/components/panel/ui";
import { api, apiConfigured, errMessage, invalidateAdminMoneyQueries, type ApiAdminGiftCode } from "@/lib/api";
import { fmtDate, useDemo } from "@/lib/demo-store";

export const Route = createFileRoute("/admin/gift-codes")({
  head: () => meta("Gift Codes", "Create and manage Fruitgo gift codes."),
  component: GiftCodesAdmin,
});

type GiftCodeFormState = {
  id?: string;
  code: string;
  title: string;
  reward: number;
  maxUses: string;
  expiresAt: string;
  status: "active" | "paused";
};

function generateCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(6);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let suffix = "";
  for (const b of bytes) suffix += alphabet[b % alphabet.length];
  return `FG${suffix}`;
}

function toDatetimeLocal(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function GiftCodesAdmin() {
  const d = useDemo();
  const qc = useQueryClient();
  const real = apiConfigured();
  const [edit, setEdit] = useState<GiftCodeFormState | null>(null);

  const apiQ = useQuery({
    queryKey: ["admin-gift-codes"],
    queryFn: () => api.get<{ giftCodes: ApiAdminGiftCode[] }>("/admin/gift-codes"),
    enabled: real,
    staleTime: 15_000,
  });

  const rows: ApiAdminGiftCode[] = real
    ? (apiQ.data?.giftCodes ?? [])
    : d.giftCodes.map(g => ({
        id: g.id,
        code: g.code,
        title: g.title,
        reward: g.reward,
        maxUses: g.maxUses,
        uses: g.redeemedBy.length,
        expiresAt: g.expiresAt,
        status: g.status,
        createdAt: null,
      }));

  const remove = async (g: ApiAdminGiftCode) => {
    if (!real) {
      d.deleteGiftCode(g.id);
      toast.success("Gift code deleted");
      return;
    }
    try {
      await api.del(`/admin/gift-codes/${g.id}`);
      invalidateAdminMoneyQueries(qc);
      toast.success("Gift code deleted");
    } catch (er) {
      toast.error(errMessage(er));
    }
  };

  const openCreate = () => {
    setEdit({
      code: generateCode(),
      title: "",
      reward: 50,
      maxUses: "",
      expiresAt: "",
      status: "active",
    });
  };

  const openEdit = (g: ApiAdminGiftCode) => {
    setEdit({
      id: g.id,
      code: g.code,
      title: g.title,
      reward: g.reward,
      maxUses: g.maxUses !== null ? String(g.maxUses) : "",
      expiresAt: toDatetimeLocal(g.expiresAt),
      status: g.status,
    });
  };

  return (
    <Section
      title="Gift Codes"
      icon={Gift}
      action={<Button className="rounded-xl" onClick={openCreate}><Plus />Create Gift Code</Button>}
    >
      {real && apiQ.isLoading ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Loading gift codes…</p>
      ) : (
        <Table empty={!rows.length} head={["Code", "Title", "Reward", "Redemptions", "Expires", "Status", "Actions"]}>
          {rows.map(g => {
            const pct = g.maxUses ? Math.min(100, Math.round((g.uses / g.maxUses) * 100)) : 0;
            return (
              <tr key={g.id}>
                <td className="px-3 py-3">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-md bg-primary/10 px-2 py-0.5 font-mono text-xs font-bold text-primary">{g.code}</span>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      aria-label={`Copy ${g.code}`}
                      onClick={() => { void navigator.clipboard?.writeText(g.code); toast.success("Code copied"); }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </td>
                <td className="px-3 font-medium">{g.title}</td>
                <td className="px-3 font-semibold">{money(g.reward)}<Demo /></td>
                <td className="px-3">
                  {g.maxUses ? (
                    <div className="flex items-center gap-2">
                      <Progress value={pct} className="h-2 w-24" />
                      <span className="text-xs">{g.uses} / {g.maxUses}</span>
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground">{g.uses} / Unlimited</span>
                  )}
                </td>
                <td className="px-3 text-xs text-muted-foreground">{g.expiresAt ? fmtDate(g.expiresAt, true) : "Never"}</td>
                <td className="px-3"><Status s={g.status} /></td>
                <td className="px-3 whitespace-nowrap">
                  <Button size="icon" variant="ghost" aria-label="Edit" onClick={() => openEdit(g)}><Pencil /></Button>
                  <Button size="icon" variant="ghost" aria-label="Delete" className="text-destructive" onClick={() => void remove(g)}><Trash2 /></Button>
                </td>
              </tr>
            );
          })}
        </Table>
      )}
      {edit && <GiftCodeForm initial={edit} real={real} close={() => setEdit(null)} />}
    </Section>
  );
}

function GiftCodeForm({ initial, real, close }: { initial: GiftCodeFormState; real: boolean; close: () => void }) {
  const d = useDemo();
  const qc = useQueryClient();
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const code = f.code.trim().toUpperCase();
    const title = f.title.trim();
    if (!/^[A-Z0-9_-]{3,40}$/.test(code)) {
      toast.error("Code must be 3–40 letters, numbers, - or _");
      return;
    }
    if (title.length < 2) {
      toast.error("Title must be at least 2 characters");
      return;
    }
    if (!Number.isFinite(f.reward) || f.reward < 1) {
      toast.error("Reward must be at least ₹1");
      return;
    }

    const maxUsesVal = f.maxUses.trim() === "" ? null : Math.trunc(Number(f.maxUses));
    if (maxUsesVal !== null && (!Number.isFinite(maxUsesVal) || maxUsesVal < 1)) {
      toast.error("Max uses must be a positive number");
      return;
    }

    let expiresAtIso: string | null = null;
    if (f.expiresAt.trim() !== "") {
      const dt = new Date(f.expiresAt);
      if (Number.isNaN(dt.getTime())) {
        toast.error("Enter a valid expiry date and time");
        return;
      }
      expiresAtIso = dt.toISOString();
    }

    if (!real) {
      const dup = d.giftCodes.find(x => x.code === code && x.id !== f.id);
      if (dup) { toast.error("Gift code already exists"); return; }
      const existing = f.id ? d.giftCodes.find(x => x.id === f.id) : undefined;
      d.saveGiftCode({
        id: f.id ?? d.newId("GC"),
        code,
        title,
        reward: Math.round(f.reward),
        maxUses: maxUsesVal,
        expiresAt: expiresAtIso,
        status: f.status,
        redeemedBy: existing?.redeemedBy ?? [],
      });
      toast.success("Gift code saved");
      close();
      return;
    }

    setBusy(true);
    try {
      const payload = {
        code,
        title,
        reward: Math.round(f.reward),
        maxUses: maxUsesVal,
        expiresAt: expiresAtIso,
        status: f.status,
      };
      if (f.id) await api.put(`/admin/gift-codes/${f.id}`, payload);
      else await api.post("/admin/gift-codes", payload);
      invalidateAdminMoneyQueries(qc);
      toast.success("Gift code saved");
      close();
    } catch (er) {
      toast.error(errMessage(er));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={o => !o && !busy && close()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{f.id ? "Edit Gift Code" : "Create Gift Code"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Code</Label>
            <div className="mt-1 flex gap-2">
              <Input
                value={f.code}
                maxLength={40}
                className="min-w-0 flex-1 font-mono uppercase tracking-wider"
                placeholder="FESTIVAL50"
                onChange={e => setF({ ...f, code: e.target.value.toUpperCase() })}
              />
              <Button type="button" variant="outline" onClick={() => setF({ ...f, code: generateCode() })} title="Generate code">
                <RefreshCw className="h-4 w-4" />
              </Button>
            </div>
          </div>
          <div>
            <Label>Title</Label>
            <Input value={f.title} maxLength={160} placeholder="Welcome Bonus" onChange={e => setF({ ...f, title: e.target.value })} />
          </div>
          <div>
            <Label>{real ? "Reward (₹)" : "Demo reward (₹, visual only)"}</Label>
            <Input type="number" min={1} max={100000} value={f.reward} onChange={e => setF({ ...f, reward: Number(e.target.value) })} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>Max Uses (blank = unlimited)</Label>
              <Input type="number" min={1} placeholder="Unlimited" value={f.maxUses} onChange={e => setF({ ...f, maxUses: e.target.value })} />
            </div>
            <div>
              <Label>Status</Label>
              <select className="h-10 w-full rounded-md border bg-card px-3" value={f.status} onChange={e => setF({ ...f, status: e.target.value as "active" | "paused" })}>
                <option value="active">active</option>
                <option value="paused">paused</option>
              </select>
            </div>
          </div>
          <div>
            <Label>Expires At (optional)</Label>
            <Input type="datetime-local" value={f.expiresAt} onChange={e => setF({ ...f, expiresAt: e.target.value })} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={close}>Cancel</Button>
          <Button disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

