import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { WithdrawalSettingsFormValues } from "@/lib/withdrawal";

/** Shared admin form controls for global withdrawal limits, fees, and pause switch. */
export function WithdrawalSettingsFields({
  values,
  onChange,
  idPrefix = "wdr",
}: {
  values: WithdrawalSettingsFormValues;
  onChange: (next: WithdrawalSettingsFormValues) => void;
  idPrefix?: string;
}) {
  const enableId = `${idPrefix}-enabled`;
  const feeToggleId = `${idPrefix}-fees`;
  const feeId = `${idPrefix}-fee-percent`;
  const minId = `${idPrefix}-minimum`;
  const maxId = `${idPrefix}-maximum`;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={enableId} className="text-sm font-semibold">Allow Withdrawals</Label>
        <Switch
          id={enableId}
          checked={values.withdrawalsEnabled}
          onCheckedChange={withdrawalsEnabled => onChange({ ...values, withdrawalsEnabled })}
        />
      </div>
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={feeToggleId} className="text-sm font-semibold">Enable Withdrawal Fees</Label>
        <Switch
          id={feeToggleId}
          checked={values.feeEnabled}
          onCheckedChange={feeEnabled => onChange({ ...values, feeEnabled })}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor={feeId} className="text-xs font-semibold">Fee Percentage (%)</Label>
          <Input
            id={feeId}
            inputMode="decimal"
            value={values.fee}
            onChange={e => onChange({ ...values, fee: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={minId} className="text-xs font-semibold">Minimum (₹)</Label>
          <Input
            id={minId}
            inputMode="decimal"
            value={values.minimum}
            onChange={e => onChange({ ...values, minimum: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={maxId} className="text-xs font-semibold">Maximum (₹)</Label>
          <Input
            id={maxId}
            inputMode="decimal"
            value={values.maximum}
            onChange={e => onChange({ ...values, maximum: e.target.value })}
          />
        </div>
      </div>
      <p className="text-[11px] text-muted-foreground">
        Applies to new requests only. Existing requests keep their saved fee and amount.
      </p>
    </div>
  );
}

