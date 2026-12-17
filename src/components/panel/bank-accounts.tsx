import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Landmark, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, api, apiConfigured, errMessage, invalidateMoneyQueries, type ApiBankAccount } from "@/lib/api";

const NAME_RE = /^[\p{L} .'-]+$/u;

export function AddBankForm({
  onAdded,
  onDone,
  onCancel,
  onBusyChange,
}: {
  onAdded?: (b: ApiBankAccount) => void;
  onDone: () => void;
  onCancel?: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const qc = useQueryClient();
  const [bankName, setBankName] = useState("");
  const [accountName, setAccountName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const setSaving = (next: boolean) => {
    setBusy(next);
    onBusyChange?.(next);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!apiConfigured()) {
      setErr("Preview mode — connect a backend server to save bank accounts.");
      return;
    }
    const bn = bankName.trim();
    const an = accountName.trim();
    const num = accountNumber.replace(/\D/g, "");
    const code = ifsc.trim().toUpperCase();
    if (bn.length < 2) { setErr("Enter a valid bank name"); return; }
    if (an.length < 2) { setErr("Enter account holder name"); return; }
    if (!NAME_RE.test(an)) { setErr("Account holder name can only include letters, spaces, dots, hyphens or apostrophes"); return; }
    if (!/^[0-9]{6,34}$/.test(num)) { setErr("Enter a valid bank account number (6–34 digits)"); return; }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(code)) { setErr("Enter a valid 11-character IFSC code (e.g. SBIN0001234)"); return; }

    setErr("");
    setSaving(true);
    try {
      const res = await api.post<{ bankAccount: ApiBankAccount }>("/me/bank-accounts", {
        bankName: bn,
        accountName: an,
        accountNumber: num,
        ifsc: code,
      });
      invalidateMoneyQueries(qc);
      toast.success("Bank account added");
      setBankName("");
      setAccountName("");
      setAccountNumber("");
      setIfsc("");
      onAdded?.(res.bankAccount);
      onDone();
    } catch (er) {
      const firstField = er instanceof ApiError ? Object.values(er.fields)[0] : undefined;
      setErr(firstField ?? errMessage(er));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="space-y-3" onSubmit={e => void submit(e)}>
      <div className="space-y-1">
        <Label htmlFor="bank-name">Bank Name</Label>
        <Input
          id="bank-name"
          value={bankName}
          maxLength={120}
          autoComplete="organization"
          placeholder="e.g. State Bank of India"
          onChange={e => setBankName(e.target.value)}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="account-holder">Account Holder Name</Label>
        <Input
          id="account-holder"
          value={accountName}
          maxLength={100}
          autoComplete="name"
          placeholder="As per bank passbook"
          onChange={e => setAccountName(e.target.value)}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="account-number">Account Number</Label>
        <Input
          id="account-number"
          inputMode="numeric"
          autoComplete="off"
          value={accountNumber}
          maxLength={34}
          placeholder="Digits only"
          onChange={e => setAccountNumber(e.target.value.replace(/\D/g, ""))}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="bank-ifsc">IFSC Code</Label>
        <Input
          id="bank-ifsc"
          autoComplete="off"
          className="uppercase"
          value={ifsc}
          maxLength={11}
          placeholder="e.g. SBIN0001234"
          onChange={e => setIfsc(e.target.value.toUpperCase())}
        />
      </div>
      {err && (
        <p role="alert" className="text-xs font-medium text-destructive">
          {err}
        </p>
      )}
      <div className="flex flex-col gap-2 pt-1">
        <Button type="submit" disabled={busy} className="w-full rounded-full">
          {busy ? "Saving…" : "Save Bank Account"}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel} className="w-full rounded-full">
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

export function AddBankDialog({ open, onOpenChange, onAdded }: { open: boolean; onOpenChange: (v: boolean) => void; onAdded?: (b: ApiBankAccount) => void }) {
  const [busy, setBusy] = useState(false);
  const [formKey, setFormKey] = useState(0);

  const handleOpenChange = (next: boolean) => {
    if (busy) return;
    if (!next) setFormKey(k => k + 1);
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="w-[calc(100%-2rem)] max-w-[390px] max-h-[88dvh] overflow-y-auto rounded-2xl p-5"
        onEscapeKeyDown={e => { if (busy) e.preventDefault(); }}
        onPointerDownOutside={e => { if (busy) e.preventDefault(); }}
      >
        <DialogHeader>
          <DialogTitle>Add Bank Account</DialogTitle>
          <DialogDescription>Enter your bank details to receive withdrawals.</DialogDescription>
        </DialogHeader>
        <AddBankForm
          key={formKey}
          {...(onAdded ? { onAdded } : {})}
          onBusyChange={setBusy}
          onDone={() => handleOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

export function BankAccountsManager({ accounts, inlineAdd = false }: { accounts: ApiBankAccount[]; inlineAdd?: boolean }) {
  const qc = useQueryClient();
  const [addOpen, setAddOpen] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  const remove = async (id: string) => {
    if (!apiConfigured()) {
      toast.error("Preview mode — connect a backend server to manage bank accounts.");
      return;
    }
    setDeleting(id);
    try {
      await api.del(`/me/bank-accounts/${id}`);
      invalidateMoneyQueries(qc);
      toast.success("Bank account removed");
    } catch (er) { toast.error(errMessage(er)); }
    finally { setDeleting(null); }
  };

  if (inlineAdd && addOpen) {
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-2 border-b pb-2.5">
          <Button type="button" size="sm" variant="ghost" className="h-8 px-2" onClick={() => setAddOpen(false)}>
            <ArrowLeft className="mr-1 h-4 w-4" />Back
          </Button>
          <p className="text-sm font-semibold">Add Bank Account</p>
        </div>
        <AddBankForm onDone={() => setAddOpen(false)} onCancel={() => setAddOpen(false)} />
      </div>
    );
  }

  return <div className="space-y-3">
    <div className="flex items-center justify-between gap-2">
      <p className="text-xs text-muted-foreground">Used for real-money bank withdrawals.</p>
      <Button type="button" size="sm" variant="outline" className="shrink-0 rounded-xl" onClick={() => setAddOpen(true)}><Plus className="h-4 w-4" />Add Bank</Button>
    </div>
    {accounts.length ? <ul className="space-y-2">{accounts.map(b => <li key={b.id} className="flex items-center justify-between gap-3 rounded-xl border p-3 text-sm">
      <div className="flex min-w-0 items-center gap-3">
        <Landmark className="h-5 w-5 shrink-0 text-sky" />
        <div className="min-w-0"><p className="truncate font-semibold">{b.bankName} · {b.accountNumber}</p><p className="truncate text-xs text-muted-foreground">{b.accountName} · IFSC {b.ifsc}{b.isDefault ? " · Default" : ""}</p></div>
      </div>
      <Button type="button" size="icon" variant="ghost" aria-label="Remove bank account" disabled={deleting === b.id} onClick={() => void remove(b.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
    </li>)}</ul> : <p className="rounded-xl border border-dashed p-4 text-center text-xs text-muted-foreground">No bank account added yet. Add one to withdraw funds.</p>}
    {!inlineAdd && <AddBankDialog open={addOpen} onOpenChange={setAddOpen} />}
  </div>;
}
