import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownToLine, CheckCircle2, Clock, Eye, RefreshCw, Save, Settings, ShieldCheck, Wallet, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { meta } from "@/components/pb/shell";
import { WithdrawalDetails } from "@/components/pb/withdrawal-detail";
import { DateRange, SearchBox, StatCard, Table, Toolbar, money } from "@/components/panel/ui";
import { WithdrawalSettingsFields } from "@/components/panel/withdrawal-settings-fields";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, apiConfigured, errMessage, invalidateAdminMoneyQueries, invalidateMoneyQueries, WITHDRAWAL_STATUSES, type ApiAdmin, type ApiAdminWithdrawal, type ApiAdminWithdrawalsPage, type WithdrawalSettings } from "@/lib/api";
import { validateWithdrawalSettingsForm, withdrawalSettingsToForm, withdrawalStatusLabel, type WithdrawalSettingsFormValues } from "@/lib/withdrawal";
export const Route = createFileRoute("/admin/withdrawals")({head:()=>meta("Withdrawal Management","Manage FruitGo withdrawal approval, MXPay bank payouts, fees and refunds."),component:WithdrawalManagement});
export function WithdrawalManagement() {
  const qc=useQueryClient(); const lock=useRef(false);
  const [search,setSearch]=useState(""); const [status,setStatus]=useState("all"); const [from,setFrom]=useState(""); const [to,setTo]=useState(""); const [page,setPage]=useState(1);
  const [detail,setDetail]=useState<string|null>(null); const [decision,setDecision]=useState<{row:ApiAdminWithdrawal;action:"approve"|"reject"}|null>(null); const [reason,setReason]=useState(""); const [busy,setBusy]=useState(false);
  const [pageError,setPageError]=useState<string|null>(null); const [dialogError,setDialogError]=useState<string|null>(null); const [settingsError,setSettingsError]=useState<string|null>(null);
  const [settingsOpen,setSettingsOpen]=useState(false); const [wdrForm,setWdrForm]=useState<WithdrawalSettingsFormValues>(()=>withdrawalSettingsToForm());
  const params=new URLSearchParams({q:search,status,from,to,page:String(page)});
  const q=useQuery({queryKey:["admin-withdrawals",search,status,from,to,page],queryFn:()=>api.get<ApiAdminWithdrawalsPage>(`/admin/withdrawals?${params}`),enabled:apiConfigured(),refetchInterval:15_000,retry:false});
  const adminQ=useQuery({queryKey:["admin-me"],queryFn:()=>api.get<{admin:ApiAdmin}>("/admin/me"),enabled:apiConfigured(),staleTime:30_000});
  const canManage=adminQ.data?.admin.role==="admin"||adminQ.data?.admin.role==="super_admin";
  useEffect(()=>{const s=q.data?.settings;if(s)setWdrForm(withdrawalSettingsToForm(s));},[q.data?.settings]);
  const counts=q.data?.counts; const totals=q.data?.totals;
  const refresh=()=>{invalidateAdminMoneyQueries(qc);invalidateMoneyQueries(qc);void qc.invalidateQueries({queryKey:["withdrawal-detail"]});};
  const decide=async()=>{
    if(!decision||lock.current)return;
    if(decision.action==="reject"&&reason.trim().length<3){const msg="Enter a rejection reason (3–255 characters)";setDialogError(msg);toast.error(msg);return;}
    lock.current=true;setBusy(true);setDialogError(null);setPageError(null);
    try{
      const r=await api.post<{withdrawal:ApiAdminWithdrawal}>(`/admin/withdrawals/${decision.row.id}/${decision.action}`,decision.action==="reject"?{note:reason.trim()}:{});
      if(decision.action==="reject"){
        toast.success("Rejected — full amount refunded, no fee charged");
      }else if(r.withdrawal.status==="API_UNKNOWN"){
        const msg=r.withdrawal.note||"MXPay payout returned an uncertain error. Funds remain locked; verify status before retrying.";
        setPageError(msg);toast.error(msg);
      }else{
        toast.success(`Withdrawal ${withdrawalStatusLabel(r.withdrawal.status)}`);
      }
      setDecision(null);setReason("");refresh();
    }catch(e){const msg=errMessage(e);setDialogError(msg);setPageError(msg);toast.error(msg);}finally{lock.current=false;setBusy(false);}
  };
  const reconcile=async(id:string)=>{if(lock.current)return;lock.current=true;setBusy(true);setPageError(null);try{const r=await api.post<{withdrawal:ApiAdminWithdrawal}>(`/admin/withdrawals/${id}/reconcile`);if(r.withdrawal.status==="API_UNKNOWN"){const msg=r.withdrawal.note||"Status check remained uncertain.";setPageError(msg);toast.error(msg);}else{toast.success(`Status: ${withdrawalStatusLabel(r.withdrawal.status)}`);}refresh();}catch(e){const msg=errMessage(e);setPageError(msg);toast.error(msg);}finally{lock.current=false;setBusy(false);}};
  const saveSettings=async()=>{
    const parsed=validateWithdrawalSettingsForm(wdrForm);
    if(!parsed.ok){setSettingsError(parsed.error);toast.error(parsed.error);return;}
    if(lock.current)return;lock.current=true;setBusy(true);setSettingsError(null);
    try{await api.put<{settings:WithdrawalSettings}>("/admin/withdrawal-settings",parsed.payload);toast.success("Withdrawal settings saved for new requests only");setSettingsOpen(false);setPageError(null);refresh();void qc.invalidateQueries({queryKey:["withdrawal-settings"]});void qc.invalidateQueries({queryKey:["admin-withdrawal-settings"]});}catch(e){const msg=errMessage(e);setSettingsError(msg);toast.error(msg);}finally{lock.current=false;setBusy(false);}
  };
  const stats=[
    {label:"Total Requests",value:totals?.requests??0,icon:Wallet},{label:"Pending Admin Approval",value:counts?.PENDING_ADMIN_APPROVAL??0,icon:Clock},
    {label:"Approved Requests",value:counts?.APPROVED??0,icon:ShieldCheck},{label:"Processing Payouts",value:counts?.PROCESSING??0,icon:RefreshCw},
    {label:"Successful Payouts",value:counts?.SUCCESS??0,icon:CheckCircle2},{label:"Failed Payouts",value:counts?.FAILED??0,icon:XCircle},
    {label:"Total Requested",value:money(totals?.requestedAmount??0),icon:ArrowDownToLine},{label:"Successful Bank Payouts",value:money(totals?.successfulBankPayouts??0),icon:CheckCircle2},
    {label:"Withdrawal Fees Earned",value:money(totals?.feesEarned??0),icon:Wallet},{label:"Full Amounts Refunded",value:money(totals?.amountRefunded??0),icon:RefreshCw}
  ];
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-banner-gradient p-5 text-primary-foreground"><div><h2 className="text-xl font-extrabold">Withdrawal Management</h2><p className="mt-1 text-sm">Approval, bank payouts &amp; fee accounting</p></div><Button variant="secondary" disabled={!canManage} onClick={()=>{setSettingsError(null);setSettingsOpen(true);}}><Settings/>Withdrawal Settings</Button></div>
    {q.data?.payoutReady===false&&<p role="status" className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">{q.data.payoutMessage} Requests and full-refund rejections remain available.</p>}
    {pageError&&<div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"><span className="min-w-0 break-words">{pageError}</span><Button variant="ghost" size="sm" className="h-7 shrink-0 px-2 text-destructive hover:bg-destructive/10" onClick={()=>setPageError(null)}>Dismiss</Button></div>}
    {q.isError&&<div role="alert" className="flex items-center justify-between gap-2 rounded-xl bg-destructive/10 p-3 text-sm text-destructive"><span>{errMessage(q.error)}</span><Button variant="outline" size="sm" onClick={()=>void q.refetch()}>Retry</Button></div>}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{stats.map(s=><StatCard key={s.label} label={s.label} value={s.value} icon={s.icon}/>)}</div>
    <section className="space-y-3"><Toolbar><SearchBox value={search} onChange={v=>{setSearch(v);setPage(1);}} placeholder="Search user ID, name or order ID"/><select aria-label="Withdrawal status" className="h-10 max-w-full rounded-xl border bg-card px-3 text-sm" value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="all">All Statuses</option>{WITHDRAWAL_STATUSES.map(s=><option value={s} key={s}>{withdrawalStatusLabel(s)}</option>)}</select><DateRange from={from} to={to} onFrom={v=>{setFrom(v);setPage(1);}} onTo={v=>{setTo(v);setPage(1);}}/><Button variant="outline" size="icon" aria-label="Refresh withdrawals" onClick={()=>void q.refetch()}><RefreshCw/></Button></Toolbar>
    {q.isLoading?<p className="py-8 text-center text-muted-foreground">Loading withdrawals…</p>:<Table head={["Order ID / Date","User","Requested","Fee","Net Payout","Bank / Holder","Account / IFSC","Status","Actions"]} empty={!q.data?.items.length}>{q.data?.items.map(w=><tr key={w.id} className="hover:bg-muted/40"><td className="px-3 py-3"><b className="text-xs">{w.id}</b><p className="mt-1 whitespace-nowrap text-xs text-muted-foreground">{new Date(w.date).toLocaleString("en-IN")}</p></td><td className="px-3"><p className="font-semibold">{w.userName}</p><span className="text-xs text-muted-foreground">{w.userId}</span></td><td className="px-3 font-semibold">{money(w.amount)}</td><td className="px-3 whitespace-nowrap">{money(w.feeAmount??0)}<p className="text-xs text-muted-foreground">{w.feePercent??0}%</p></td><td className="px-3 font-bold text-primary">{money(w.netPayout??w.amount)}</td><td className="px-3"><p>{w.bankName}</p><p className="text-xs text-muted-foreground">{w.accountName}</p></td><td className="px-3 whitespace-nowrap"><p>{w.accountNumber}</p><p className="text-xs text-muted-foreground">{w.ifsc}</p></td><td className="px-3"><span className={`inline-flex rounded-full px-2 py-1 text-xs font-semibold capitalize ${w.status==="SUCCESS"?"bg-primary/10 text-primary":w.status==="REJECTED"||w.status==="FAILED"||w.status==="API_UNKNOWN"?"bg-destructive/10 text-destructive":"bg-muted text-muted-foreground"}`}>{withdrawalStatusLabel(w.status)}</span>{["API_UNKNOWN","FAILED","REJECTED"].includes(w.status)&&w.note&&<p className="mt-1 max-w-[220px] break-words text-xs font-medium text-destructive">{w.note}</p>}</td><td className="px-3"><div className="flex flex-wrap gap-1 py-2"><Button variant="ghost" size="sm" onClick={()=>setDetail(w.id)}><Eye/>View Details</Button>{w.status==="PENDING_ADMIN_APPROVAL"&&canManage&&<><Button size="sm" disabled={busy||q.data?.payoutReady!==true} title={q.data?.payoutReady!==true?q.data?.payoutMessage:undefined} onClick={()=>{setDialogError(null);setDecision({row:w,action:"approve"});}}>Approve</Button><Button variant="outline" size="sm" disabled={busy} onClick={()=>{setReason("");setDialogError(null);setDecision({row:w,action:"reject"});}}>Reject</Button></>}{["APPROVED","PROCESSING","API_UNKNOWN"].includes(w.status)&&canManage&&<Button variant="outline" size="sm" disabled={busy} onClick={()=>void reconcile(w.id)}><RefreshCw/>Verify Status</Button>}</div></td></tr>)}</Table>}
    <div className="flex items-center justify-between text-xs text-muted-foreground"><span>Page {page} · {totals?.requests??0} matching requests</span><div className="flex gap-2"><Button variant="outline" size="sm" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>Previous</Button><Button variant="outline" size="sm" disabled={page*50>=(totals?.requests??0)} onClick={()=>setPage(p=>p+1)}>Next</Button></div></div></section>
    <WithdrawalDetails id={detail} admin onClose={()=>setDetail(null)}/>
    <Dialog open={!!decision} onOpenChange={o=>{if(!o&&!busy){setDecision(null);setDialogError(null);}}}><DialogContent className="pb-withdrawal-dialog"><DialogHeader><DialogTitle>{decision?.action==="approve"?"Approve Withdrawal?":"Reject & Refund Withdrawal?"}</DialogTitle><DialogDescription>{decision?.row.id}</DialogDescription></DialogHeader>{decision&&<><div className="space-y-2 text-sm"><p><b>{decision.row.userName}</b> · {decision.row.userId}</p><p>Requested: <b>{money(decision.row.amount)}</b></p><p>Fee ({decision.row.feePercent??0}%): <b>{money(decision.row.feeAmount??0)}</b></p><p>Bank receives: <b>{money(decision.row.netPayout??decision.row.amount)}</b></p></div>{decision.action==="reject"?<div className="space-y-2"><Label htmlFor="reject-reason">Rejection Reason</Label><Input id="reject-reason" value={reason} maxLength={255} onChange={e=>setReason(e.target.value)} placeholder="Reason shown to the user"/><p className="text-sm text-muted-foreground">The full {money(decision.row.amount)} is refunded; no processing fee is charged.</p></div>:<p className="text-sm text-muted-foreground">Send only {money(decision.row.netPayout??decision.row.amount)} to MXPay. Funds remain pending until verified final payment.</p>}{dialogError&&<p role="alert" className="break-words rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{dialogError}</p>}</>}<DialogFooter><Button variant="outline" disabled={busy} onClick={()=>{setDecision(null);setDialogError(null);}}>Cancel</Button><Button disabled={busy||decision?.action==="reject"&&reason.trim().length<3} onClick={()=>void decide()}>{busy?"Please wait…":decision?.action==="approve"?"Confirm Approval":"Confirm Rejection & Full Refund"}</Button></DialogFooter></DialogContent></Dialog>
    <Dialog open={settingsOpen} onOpenChange={o=>{if(!busy){setSettingsOpen(o);if(!o)setSettingsError(null);}}}><DialogContent className="pb-withdrawal-dialog"><DialogHeader><DialogTitle>Withdrawal Settings</DialogTitle><DialogDescription>Only new requests use these settings. Existing fees and amounts never change.</DialogDescription></DialogHeader><WithdrawalSettingsFields values={wdrForm} onChange={setWdrForm} idPrefix="modal-wdr" /><p className="text-sm">Total Fees Earned: <b className="text-primary">{money(totals?.feesEarned??0)}</b></p>{settingsError&&<p role="alert" className="break-words rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{settingsError}</p>}<DialogFooter><Button disabled={busy} onClick={()=>void saveSettings()}><Save/>{busy?"Saving…":"Save Settings"}</Button></DialogFooter></DialogContent></Dialog>
  </>;
}
