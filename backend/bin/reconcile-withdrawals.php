<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(403); exit; }
require dirname(__DIR__).'/api/v1/config/app.php';
require dirname(__DIR__).'/api/v1/config/database.php';
foreach (['response','validator','jwt','crypto'] as $file) require dirname(__DIR__)."/api/v1/helpers/$file.php";
foreach (glob(dirname(__DIR__).'/api/v1/services/*.php') ?: [] as $file) require_once $file;
withdrawal_gateway_ready();
if (empty(app_config()['mxpay']['payout_status_path'])) { fwrite(STDERR,"MXPay status verification contract is not configured; no payments retried or refunded.\n"); exit(1); }
$rows=db()->query("SELECT order_id FROM withdrawals WHERE status IN ('APPROVED','PROCESSING','API_UNKNOWN') AND payout_started_at<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 2 MINUTE) AND (last_checked_at IS NULL OR last_checked_at<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 5 MINUTE)) ORDER BY id LIMIT 100")->fetchAll();
foreach ($rows as $row) {
  try { withdrawal_reconcile($row['order_id']); }
  catch (Throwable $e) { fwrite(STDERR,"Withdrawal reconciliation failed; funds remain held.\n"); }
}
echo 'Checked '.count($rows)." withdrawals; never resubmitted a payout.\n";