<?php
declare(strict_types=1);
/** Sends a one-time code. Our server generates, hashes and verifies the code; BlackSMS only delivers it. */
function send_otp_sms(string $mobile10, string $code): void {
  $rows = platform_settings_raw_map();
  $provider = platform_setting_resolved('sms_provider', $rows) ?: 'log';
  if ($provider === 'log') {
    @file_put_contents(dirname(__DIR__) . '/storage/logs/otp-' . gmdate('Y-m-d') . '.log', gmdate('c') . " +91$mobile10 $code\n", FILE_APPEND | LOCK_EX);
    return;
  }
  if ($provider !== 'blacksms') throw new RuntimeException('Unknown SMS provider');
  $apiKey = platform_secret_resolved('sms_api_key', $rows)['value'];
  $senderId = platform_setting_resolved('sms_sender_id', $rows);
  $route = max(1, (int)platform_setting_resolved('sms_route', $rows));
  if ($apiKey === '' || $senderId === '') {
    log_error(new RuntimeException('BlackSMS API key or Sender ID is missing.'));
    fail(500, 'sms_not_configured', 'BlackSMS API key and Sender ID must be configured in Admin Settings or config.php.');
  }
  $ch = curl_init('https://blacksms.in/sms');
  curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true, CURLOPT_POST => true, CURLOPT_TIMEOUT => 10,
    CURLOPT_POSTFIELDS => json_encode(['sender_id' => $senderId, 'variables_values' => $code, 'numbers' => $mobile10, 'route' => $route]),
    CURLOPT_HTTPHEADER => ['Authorization: ' . $apiKey, 'Content-Type: application/json'],
  ]);
  $res = curl_exec($ch); $err = curl_error($ch); curl_close($ch);
  $j = is_string($res) ? json_decode($res, true) : null;
  if (!is_array($j) || (int)($j['status'] ?? 0) !== 1) {
    log_error(new RuntimeException('BlackSMS failed: ' . ($err ?: (is_array($j) ? ($j['message'] ?? '') : 'bad response'))));
    fail(502, 'sms_failed', "We couldn't send the code. Please try again in a minute.");
  }
}
