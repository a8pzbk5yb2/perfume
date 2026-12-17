<?php
return [
  'GET /me/wallet' => fn() => money_wallet(),
  'GET /me/bank-accounts' => fn() => money_bank_list(),
  'POST /me/bank-accounts' => fn() => money_bank_add(),
  'DELETE /me/bank-accounts/{id}' => fn(array $p) => money_bank_delete($p['id'] ?? ''),

  'GET /me/deposits' => fn() => money_deposits_list(),
  'POST /me/deposits' => fn() => money_deposit_create(),

  'GET /me/withdrawals' => fn() => money_withdrawals_list(),
  'POST /me/withdrawals' => fn() => money_withdrawal_create(),
  'GET /me/withdrawal-settings' => fn() => money_withdrawal_settings(),
  'POST /me/withdrawals/quote' => fn() => money_withdrawal_quote(),
  'GET /me/withdrawals/{id}' => fn(array $p) => money_withdrawal_detail($p['id'] ?? ''),
  'POST /mxpay/callback' => fn() => webhook_withdrawal_callback(),

  'GET /me/investments' => fn() => money_investments_list(),
  'POST /me/investments' => fn() => money_investment_create(),
  'POST /me/investments/{id}/claim' => fn(array $p) => money_investment_claim($p['id'] ?? ''),

  'GET /me/transactions' => fn() => money_transactions_list(),
  'GET /me/gift-codes' => fn() => money_gift_codes_list(),
  'POST /me/gift-codes/redeem' => fn() => money_gift_code_redeem(),

  'POST /webhooks/mxpay/deposit/{token}' => fn(array $p) => webhook_mxpay_deposit($p['token'] ?? ''),
  'POST /webhooks/mxpay/payout/{token}' => fn(array $p) => webhook_mxpay_payout($p['token'] ?? ''),
  'GET /webhooks/mxpay/payout-debug/{token}' => fn(array $p) => webhook_mxpay_payout_debug($p['token'] ?? ''),
  'POST /webhooks/mxpay/payout-debug/{token}' => fn(array $p) => webhook_mxpay_payout_debug($p['token'] ?? ''),
];

