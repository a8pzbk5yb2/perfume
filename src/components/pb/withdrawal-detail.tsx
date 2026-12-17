import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Clock } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, errMessage, type WithdrawalDetail } from "@/lib/api";
import { inr } from "@/lib/demo-data";
import { scrubGatewayBranding, txStatusLabel } from "@/lib/history";
import { withdrawalStatusLabel } from "@/lib/withdrawal";

export function WithdrawalDetails({ id, admin = false, onClose }: { id: string | null; admin?: boolean; onClose: () => void }) {
  const q = useQuery({ queryKey: ["withdrawal-detail", admin, id], queryFn: () => api.get<WithdrawalDetail>(`${admin ? "/admin" : "/me"}/withdrawals/${id}`), enabled: !!id, refetchInterval: 15_000, retry: false });
  const w = q.data?.withdrawal;
  const note = w ? (admin ? w.note : scrubGatewayBranding(w.note, w.status)) : "";
  return <Dialog open={!!id} onOpenChange={o => !o && onClose()}><DialogContent className="pb-withdrawal-dialog overflow-y-auto"><DialogHeader><DialogTitle>Withdrawal Details</DialogTitle><DialogDescription>{id}</DialogDescription></DialogHeader>
    {q.isError && <p role="alert" className="text-sm text-destructive">{errMessage(q.error)}</p>}
    {q.isLoading && <p className="text-sm text-muted-foreground">Loading withdrawal…</p>}
    {w && <><dl className="space-y-2 text-sm">{[["Requested Amount",inr(w.amount)],[`Processing Fee (${w.feePercent ?? 0}%)`,inr(w.feeAmount ?? 0)],["Net Bank Payout",inr(w.netPayout ?? w.amount)],["Bank",w.bankName],["Account Holder",w.accountName],["Account",w.accountNumber],["IFSC",w.ifsc],["Status",admin ? withdrawalStatusLabel(w.status) : txStatusLabel(w.status)],["Requested",new Date(w.date).toLocaleString("en-IN")],[admin ? "MXPay Transaction ID" : "Transaction ID",w.gatewayTransactionId ?? "Awaiting confirmation"],["Refunded",inr(w.refundedAmount ?? 0)],["Completion",w.completedAt ? new Date(w.completedAt).toLocaleString("en-IN") : "Not completed"]].map(([k,v])=><div className="flex justify-between gap-4" key={k}><dt className="text-muted-foreground">{k}</dt><dd className="max-w-[60%] break-words text-right font-semibold capitalize">{v}</dd></div>)}</dl>
    {note && <p role={["API_UNKNOWN", "FAILED", "REJECTED"].includes(w.status) ? "alert" : undefined} className={`break-words rounded-xl p-3 text-sm ${["API_UNKNOWN", "FAILED", "REJECTED"].includes(w.status) ? "border border-destructive/30 bg-destructive/10 text-destructive" : "bg-muted"}`}>{note}</p>}
    <h3 className="mt-3 font-bold">Withdrawal Timeline</h3><ol className="space-y-4">{q.data?.timeline.map((e,i)=><li key={`${e.date}-${i}`} className="flex gap-3"><span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">{e.status === "SUCCESS" ? <CheckCircle2 className="size-4"/> : <Clock className="size-4"/>}</span><div><p className="text-sm font-semibold">{admin ? e.description : scrubGatewayBranding(e.description, e.status)}</p><p className="text-xs text-muted-foreground">{new Date(e.date).toLocaleString("en-IN")}</p></div></li>)}</ol></>}
  </DialogContent></Dialog>;
}