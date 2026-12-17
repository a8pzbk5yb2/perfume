# FruitGo withdrawal system

## User experience
- Keep the current green mobile design and rename visible PowerBank branding to FruitGo.
- Upgrade Withdraw with withdrawable/pending balances, configurable limits, bank details, amount entry, and a clear fee/net-payout review before submission.
- Add withdrawal history with masked bank details, status, gateway reference, reasons, and a timeline.

## Admin experience
- Expand Withdrawal Management with request/user/bank/fee details, filters, statistics, detail view, and confirmation before approval or rejection.
- Add withdrawal settings for fee enable/percentage and minimum/maximum amounts; existing requests keep their saved calculation.
- Show successful payout, earned fee, refunded amount, and other totals from backend data.

## Backend and money safety
- Add a MySQL migration for pending wallet holds, immutable fee snapshots, encrypted bank snapshots, seven withdrawal states, payout attempts/responses, notifications, settings, and audit fields.
- Submit requests atomically: lock wallet, validate limits/balance/bank details, move the full amount to pending, and create `PENDING_ADMIN_APPROVAL`; no payout yet.
- Rejection and verified permanent failure refund the full original amount once. Success clears pending and earns the saved fee only then. Processing and `API_UNKNOWN` keep funds locked.
- On approval, lock and mark the request before one MXPay payout for the net amount. Save complete responses; uncertain outcomes never auto-refund or auto-retry.
- Verify MXPay callbacks with the configured server-side secret, validate order/amount/status, and process callbacks idempotently. Add reconciliation for missing/uncertain callbacks without treating API acceptance as success.

## Verification and deployment
- Add focused PHP accounting/security tests and frontend rule tests; run existing regressions and browser checks for user/admin flows.
- Document the Hostinger migration, environment credentials, callback URL, and reconciliation scheduling. Live MXPay money movement will remain unverified until real credentials and callback verification are available.
