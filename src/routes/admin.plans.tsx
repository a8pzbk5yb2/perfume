import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, Gem, Pencil, Plus, Power, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { meta } from "@/components/pb/shell";
import { ImgbbImageUploader } from "@/components/panel/image-uploader";
import { PlanCard } from "@/components/panel/plan-card";
import { Detail, FilterSelect, SearchBox, Section, Status, Table, money } from "@/components/panel/ui";
import { api, apiConfigured, errMessage, invalidatePlanReferralQueries, type ApiPlan } from "@/lib/api";
import { useDemo, type DemoPlan } from "@/lib/demo-store";
import {
  emptyPlanReferralConfig,
  extractPlanReferralFieldErrors,
  parseTierValue,
  PLAN_REFERRAL_MAX_INR,
  validatePlanReferralConfig,
  type PlanReferralConfig,
  type PlanReferralValidationErrors,
} from "@/lib/plan-referral-rewards";

export const Route = createFileRoute("/admin/plans")({ head: () => meta("Plans", "Manage the illustrative plan cards shown across Fruitgo."), component: Plans });

function normalizePlanReferralConfig(cfg?: PlanReferralConfig): PlanReferralConfig {
  return cfg
    ? {
        enabled: !!cfg.enabled,
        reward1: Number(cfg.reward1 ?? 0),
        reward2: Number(cfg.reward2 ?? 0),
        reward3: Number(cfg.reward3 ?? 0),
      }
    : emptyPlanReferralConfig();
}

function PlanReferralPill({ config }: { config?: PlanReferralConfig | undefined }) {
  const cfg = normalizePlanReferralConfig(config);
  if (!cfg.enabled) {
    return (
      <span className="inline-flex max-w-full flex-wrap items-center rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
        Referral Off
      </span>
    );
  }
  return (
    <span className="inline-flex max-w-full flex-wrap items-center rounded-full bg-primary/12 px-2.5 py-0.5 text-[11px] font-semibold text-primary-deep">
      {`Referral: ${money(cfg.reward1)} / ${money(cfg.reward2)} / ${money(cfg.reward3)}`}
    </span>
  );
}

export function Plans() {
  const d = useDemo(); const qc = useQueryClient();
  const real = apiConfigured();
  const [q, setQ] = useState(""); const [st, setSt] = useState("all");
  const [edit, setEdit] = useState<DemoPlan | null>(null); const [view, setView] = useState<DemoPlan | null>(null); const [del, setDel] = useState<DemoPlan | null>(null);
  const apiQ = useQuery({ queryKey: ["admin-plans"], queryFn: () => api.get<{ plans: ApiPlan[] }>("/admin/plans"), enabled: real, staleTime: 30_000 });

  const allPlans = real ? (apiQ.data?.plans ?? []) : d.plans;
  const rows = allPlans.filter(p => (st === "all" || p.status === st) && p.name.toLowerCase().includes(q.toLowerCase()));

  const toggle = async (p: DemoPlan) => {
    const next = p.status === "active" ? "inactive" : "active";
    if (!real) {
      d.savePlan({ ...p, status: next, referralRewards: normalizePlanReferralConfig(p.referralRewards) });
      toast.success(`${p.name} ${next === "inactive" ? "deactivated" : "activated"}`);
      return;
    }
    try {
      await api.put(`/admin/plans/${p.id}`, { status: next });
      invalidatePlanReferralQueries(qc);
      toast.success(`${p.name} ${next}`);
    } catch (er) {
      toast.error(errMessage(er));
    }
  };

  const remove = async (p: DemoPlan) => {
    if (!real) { d.deletePlan(p.id); toast.success("Plan deleted"); return; }
    try {
      await api.del(`/admin/plans/${p.id}`);
      invalidatePlanReferralQueries(qc);
      toast.success("Plan deleted");
    } catch (er) {
      toast.error(errMessage(er));
    }
  };

  const blank: DemoPlan = {
    id: "",
    name: "",
    icon: "zap",
    imageUrl: "",
    price: 100,
    daily: 10,
    duration: 30,
    validity: "30 days",
    description: "",
    status: "active",
    referralRewards: emptyPlanReferralConfig(),
  };
  const viewRefCfg = view ? normalizePlanReferralConfig(view.referralRewards) : emptyPlanReferralConfig();
  return <>
    <div className="flex flex-wrap items-center gap-2"><SearchBox value={q} onChange={setQ} placeholder="Search plans" /><FilterSelect label="Status" value={st} onChange={setSt} options={["active","inactive"]} /><Button className="ml-auto h-10 shrink-0 rounded-xl" onClick={() => setEdit(real ? blank : { ...blank, id: d.newPlanId() })}><Plus />Add New Plan</Button></div>
    {real && apiQ.isLoading && <p className="panel-card p-8 text-center text-sm text-muted-foreground">Loading plans…</p>}
    {real && apiQ.isError && <p className="panel-card p-8 text-center text-sm text-destructive">{errMessage(apiQ.error, "Failed to load plans.")}</p>}
    {(!real || (!apiQ.isLoading && !apiQ.isError)) && <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {rows.map(p => (
          <PlanCard key={p.id} p={p}>
            <div className="w-full">
              <PlanReferralPill config={p.referralRewards} />
            </div>
            <Button size="sm" variant="outline" onClick={() => setView(p)}><Eye />View</Button>
            <Button size="sm" variant="outline" onClick={() => setEdit(p)}><Pencil />Edit</Button>
          </PlanCard>
        ))}
      </div>
      {!rows.length && <p className="panel-card p-8 text-center text-sm text-muted-foreground">No plans match.</p>}
      <Section title="Plans Table" icon={Gem}>
        <Table empty={!rows.length} head={["Plan","Reference Price","Illustrative Label","Duration","Validity","Referral Rewards","Status","Actions"]}>
          {rows.map(p => (
            <tr key={p.id}>
              <td className="px-3 py-2.5 font-semibold"><div className="flex items-center gap-2">{p.imageUrl && <img src={p.imageUrl} alt={p.name} className="h-8 w-8 rounded-md border object-contain bg-muted/20" />}<span>{p.name}</span></div></td>
              <td className="px-3">{money(p.price)}</td>
              <td className="px-3">{money(p.daily)}/day</td>
              <td className="px-3">{p.duration} days</td>
              <td className="px-3">{p.validity}</td>
              <td className="px-3 whitespace-nowrap"><PlanReferralPill config={p.referralRewards} /></td>
              <td className="px-3"><Status s={p.status} /></td>
              <td className="px-3"><div className="flex gap-1"><Button size="icon" variant="ghost" aria-label="View" onClick={() => setView(p)}><Eye /></Button><Button size="icon" variant="ghost" aria-label="Edit" onClick={() => setEdit(p)}><Pencil /></Button><Button size="icon" variant="ghost" aria-label="Toggle status" onClick={() => void toggle(p)}><Power /></Button><Button size="icon" variant="ghost" aria-label="Delete" className="text-destructive" onClick={() => setDel(p)}><Trash2 /></Button></div></td>
            </tr>
          ))}
        </Table>
      </Section>
    </>}
    {edit && <PlanForm key={edit.id || "new"} plan={edit} existingIds={allPlans.map(p => p.id)} real={real} close={() => setEdit(null)} />}
    {view && <Dialog open onOpenChange={o => !o && setView(null)}><DialogContent><DialogHeader><DialogTitle>{view.name}</DialogTitle></DialogHeader>{view.imageUrl && <div className="flex h-40 w-full items-center justify-center overflow-hidden rounded-xl border bg-muted/20 p-2"><img src={view.imageUrl} alt={view.name} className="h-full w-full object-contain" /></div>}<Detail rows={[["Reference price", money(view.price)], ["Illustrative label", `${money(view.daily)}/day`], ["Duration", `${view.duration} days`], ["Validity", view.validity], ["Referral rewards", viewRefCfg.enabled ? `${money(viewRefCfg.reward1)} / ${money(viewRefCfg.reward2)} / ${money(viewRefCfg.reward3)}` : "Off"], ["Status", <Status key="s" s={view.status} />], ["Description", view.description]]} /></DialogContent></Dialog>}
    <AlertDialog open={!!del} onOpenChange={o => !o && setDel(null)}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Delete {del?.name}?</AlertDialogTitle><AlertDialogDescription>{real ? "The plan will be deactivated and hidden from users." : "The sample plan disappears from both panels until you refresh."}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => { if (del) void remove(del); }}>Delete</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </>;
}
function PlanForm({ plan, existingIds, real, close }: { plan: DemoPlan; existingIds: string[]; real: boolean; close: () => void }) {
  const d = useDemo(); const qc = useQueryClient();
  const initialRef = normalizePlanReferralConfig(plan.referralRewards);
  const [f, setF] = useState<DemoPlan>(() => ({ ...plan, referralRewards: initialRef }));
  const [refEnabled, setRefEnabled] = useState<boolean>(initialRef.enabled);
  const [refDraft, setRefDraft] = useState<{ reward1: string; reward2: string; reward3: string }>(() => ({
    reward1: String(initialRef.reward1),
    reward2: String(initialRef.reward2),
    reward3: String(initialRef.reward3),
  }));
  const [refErrs, setRefErrs] = useState<PlanReferralValidationErrors>({});
  const [refGeneralErr, setRefGeneralErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const nextRef = normalizePlanReferralConfig(plan.referralRewards);
    setF({ ...plan, referralRewards: nextRef });
    setRefEnabled(nextRef.enabled);
    setRefDraft({
      reward1: String(nextRef.reward1),
      reward2: String(nextRef.reward2),
      reward3: String(nextRef.reward3),
    });
    setRefErrs({});
    setRefGeneralErr("");
  }, [plan]);

  const isEdit = existingIds.includes(plan.id);
  const save = async () => {
    if (!f.name.trim()) { toast.error("Plan name is required"); return; }
    if (f.price <= 0 || f.daily < 0 || f.duration <= 0) { toast.error("Enter positive numbers"); return; }
    const parsedRef: PlanReferralConfig = {
      enabled: refEnabled,
      reward1: parseTierValue(refDraft.reward1),
      reward2: parseTierValue(refDraft.reward2),
      reward3: parseTierValue(refDraft.reward3),
    };
    const errs = validatePlanReferralConfig(parsedRef);
    if (Object.keys(errs).length > 0) {
      setRefErrs(errs);
      const msg = errs.reward1 ?? errs.reward2 ?? errs.reward3 ?? "Enter valid referral reward amounts";
      setRefGeneralErr(msg);
      toast.error(msg);
      return;
    }
    setRefErrs({});
    setRefGeneralErr("");
    if (!real) {
      d.savePlan({ ...f, name: f.name.trim(), validity: `${f.duration} days`, referralRewards: parsedRef });
      toast.success("Plan saved — updated everywhere");
      close();
      return;
    }
    setBusy(true);
    try {
      const body = {
        name: f.name.trim(),
        icon: f.icon,
        imageUrl: f.imageUrl?.trim() || null,
        price: Math.round(f.price),
        daily: Math.round(f.daily),
        duration: Math.round(f.duration),
        description: f.description.trim(),
        status: f.status,
        referralRewards: parsedRef,
      };
      if (isEdit) await api.put(`/admin/plans/${plan.id}`, body);
      else await api.post("/admin/plans", body);
      invalidatePlanReferralQueries(qc);
      toast.success("Plan saved");
      close();
    } catch (er) {
      const { fieldErrors, generalError, firstError } = extractPlanReferralFieldErrors(er);
      if (Object.keys(fieldErrors).length > 0) setRefErrs(fieldErrors);
      if (generalError) setRefGeneralErr(generalError);
      toast.error(firstError || errMessage(er));
    } finally {
      setBusy(false);
    }
  };
  const num = (k: "price" | "daily" | "duration") => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Number(e.target.value) });
  return <Dialog open onOpenChange={o => !o && close()}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg"><DialogHeader><DialogTitle>{isEdit ? "Edit Plan" : "Add New Plan"}</DialogTitle></DialogHeader>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><div className="sm:col-span-2"><Label>Plan Name</Label><Input value={f.name} maxLength={60} onChange={e => setF({ ...f, name: e.target.value })} /></div>
      <div className="sm:col-span-2"><ImgbbImageUploader value={f.imageUrl ?? ""} onChange={imageUrl => setF(prev => ({ ...prev, imageUrl }))} /></div>
      <div><Label>Plan Icon</Label><select className="h-10 w-full rounded-md border bg-card px-3" value={f.icon} onChange={e => setF({ ...f, icon: e.target.value as DemoPlan["icon"] })}><option value="zap">Bolt</option><option value="star">Star</option><option value="crown">Crown</option><option value="gem">Diamond</option></select></div>
      <div><Label>Status</Label><select className="h-10 w-full rounded-md border bg-card px-3" value={f.status} onChange={e => setF({ ...f, status: e.target.value as DemoPlan["status"] })}><option value="active">active</option><option value="inactive">inactive</option></select></div>
      <div><Label>Reference Price (₹)</Label><Input type="number" value={f.price} onChange={num("price")} /></div><div><Label>Illustrative ₹/day</Label><Input type="number" value={f.daily} onChange={num("daily")} /></div>
      <div><Label>Duration (days)</Label><Input type="number" value={f.duration} onChange={num("duration")} /></div><div><Label>Validity</Label><Input value={`${f.duration} days`} readOnly className="bg-muted" /></div>
      <div className="sm:col-span-2 space-y-3 rounded-xl border bg-muted/20 p-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold">Referral Rewards (Daily 1st / 2nd / 3rd)</p>
            <p className="text-xs text-muted-foreground">Daily IST cycle rewards credited on an invited user&apos;s first paid purchase of this plan.</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Label htmlFor="plan-referral-enabled" className="text-xs text-muted-foreground">{refEnabled ? "Enabled" : "Disabled"}</Label>
            <Switch
              id="plan-referral-enabled"
              aria-label="Enable referral rewards"
              checked={refEnabled}
              onCheckedChange={checked => {
                setRefEnabled(checked);
                setRefErrs({});
                setRefGeneralErr("");
              }}
            />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {([["reward1", "1st Referral (₹)"], ["reward2", "2nd Referral (₹)"], ["reward3", "3rd Referral (₹)"]] as const).map(([key, label]) => (
            <div key={key} className="min-w-0">
              <Label htmlFor={`plan-${key}`} className="text-xs">{label}</Label>
              <Input
                id={`plan-${key}`}
                type="number"
                min={refEnabled ? 1 : 0}
                max={PLAN_REFERRAL_MAX_INR}
                step={1}
                aria-label={label}
                value={refDraft[key]}
                onChange={e => {
                  const val = e.target.value;
                  setRefDraft(prev => ({ ...prev, [key]: val }));
                  setRefErrs(prev => ({ ...prev, [key]: undefined }));
                  setRefGeneralErr("");
                }}
              />
              {refErrs[key] && <p role="alert" className="mt-1 text-[11px] leading-tight text-destructive">{refErrs[key]}</p>}
            </div>
          ))}
        </div>
        {refGeneralErr && !refErrs.reward1 && !refErrs.reward2 && !refErrs.reward3 && <p role="alert" className="text-xs text-destructive">{refGeneralErr}</p>}
      </div>
      <div className="sm:col-span-2"><Label>Description</Label><Textarea value={f.description} maxLength={255} onChange={e => setF({ ...f, description: e.target.value })} /></div></div>
    <DialogFooter><Button variant="outline" onClick={close}>Cancel</Button><Button disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save Plan"}</Button></DialogFooter></DialogContent></Dialog>;
}
