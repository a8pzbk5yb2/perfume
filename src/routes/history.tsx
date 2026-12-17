import { SignedIn } from "@/components/pb/signed-in";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Eye } from "lucide-react";
import { useEffect, useState } from "react";
import { EmptyState, MobileShell, PageBar, Pills, meta } from "@/components/pb/shell";
import { WithdrawalDetails } from "@/components/pb/withdrawal-detail";
import { Status } from "@/components/panel/ui";
import { api, apiConfigured, errMessage, type ApiTransaction } from "@/lib/api";
import { inr } from "@/lib/demo-data";
import { fmtDate } from "@/lib/demo-store";
import { HISTORY_TABS, filterHistoryTransactions, isWithdrawalTx, parseHistoryTab, scrubGatewayBranding, txStatusLabel, type HistoryTab } from "@/lib/history";
import { usePreservedState } from "@/lib/navigation";
import { useMe } from "@/lib/use-me";

export const Route = createFileRoute("/history")({
  head: () => meta("Transaction History", "All your Fruitgo wallet transactions."),
  validateSearch: (search: Record<string, unknown>) => {
    const tab = parseHistoryTab(search["tab"]);
    return tab ? { tab } : {};
  },
  component: HistoryRoute,
});

function HistoryRoute() {
  const search = Route.useSearch();
  return <SignedIn title="Transaction History"><TransactionHistory initialTab={search.tab} /></SignedIn>;
}

type HistoryRow = {
  id: string;
  type: string;
  rawType?: ApiTransaction["rawType"];
  bucket?: ApiTransaction["bucket"];
  direction: "credit" | "debit";
  amount: number;
  ref: string;
  status: string;
  note?: string | null;
  date: string;
};

export function TransactionHistory({ initialTab }: { initialTab?: HistoryTab | undefined } = {}) {
  const { d, me } = useMe(); const real = apiConfigured();
  const [preservedTab, setPreservedTab] = usePreservedState<HistoryTab>("history-tab", "Deposit");
  const [t, setT] = useState<HistoryTab>(() => initialTab ?? preservedTab);
  const [detailId, setDetailId] = useState<string | null>(null);

  useEffect(() => {
    if (initialTab) {
      setT(initialTab);
      setPreservedTab(initialTab);
    }
  }, [initialTab, setPreservedTab]);

  const handleTabChange = (next: HistoryTab) => {
    setT(next);
    setPreservedTab(next);
  };

  const q = useQuery({
    queryKey: ["me-transactions"],
    queryFn: () => api.get<{ transactions: ApiTransaction[] }>("/me/transactions"),
    enabled: real,
    staleTime: 15_000,
    refetchInterval: real && t === "Withdrawal" ? 15_000 : false,
  });

  const all: HistoryRow[] = real
    ? (q.data?.transactions ?? [])
    : d.transactions
        .filter(x => x.userId === me.id)
        .map(x => ({
          ...x,
          direction: x.direction ?? (x.type === "Withdrawal" || x.type === "Investment" ? "debit" as const : "credit" as const),
          ...(x.bucket ? { bucket: x.bucket } : {}),
        }));
  const rows = filterHistoryTransactions(all, t);

  return <MobileShell>
    <header className="pb-green-header"><PageBar title="Transaction History" backTo="/wallet" /></header>
    <main className="pb-content">
      <Pills items={HISTORY_TABS} value={t} onChange={handleTabChange} />
      {real && q.isLoading ? <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p>
        : real && q.isError ? <p role="alert" className="py-6 text-center text-sm text-destructive">{errMessage(q.error)}</p>
        : rows.length ? <ul className="space-y-2">{rows.map(x => {
          const displayStatus = txStatusLabel(x.status);
          const isWdr = isWithdrawalTx(x);
          return <li key={x.id} className="rounded-2xl bg-card p-3 text-sm shadow-card">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate font-semibold">{x.type}</p>
                  <Status s={displayStatus} />
                </div>
                {scrubGatewayBranding(x.note) && <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{scrubGatewayBranding(x.note)}</p>}
                <p className="mt-0.5 text-xs text-muted-foreground">{x.ref} · {fmtDate(x.date, true)}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className={`font-bold ${x.direction === "credit" ? "text-success" : ""}`}>{x.direction === "credit" ? "+" : "-"}{inr(x.amount)}</p>
                {real && isWdr && x.ref && (
                  <button
                    type="button"
                    onClick={() => setDetailId(x.ref)}
                    className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                  >
                    <Eye className="h-3 w-3" />Details
                  </button>
                )}
              </div>
            </div>
          </li>;
        })}</ul>
        : <EmptyState text={`No ${t.toLowerCase()} transactions yet.`} />}
    </main>
    {detailId && <WithdrawalDetails id={detailId} onClose={() => setDetailId(null)} />}
  </MobileShell>;
}
