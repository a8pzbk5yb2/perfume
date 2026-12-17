<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(403); exit("CLI only\n"); }

/**
 * Integration & security test suite for PowerBank PHP + MySQL API.
 * Usage: php backend/tests/run_tests.php <base_url> <otp_log_dir>
 * Example:
 *   PB_CONFIG=... php -S 127.0.0.1:8787 -t backend/api/v1
 *   php backend/tests/run_tests.php http://127.0.0.1:8787/api/v1 backend/api/v1/storage/logs
 */
$base = rtrim($argv[1] ?? 'http://127.0.0.1:8787/api/v1', '/');
$logDir = $argv[2] ?? dirname(__DIR__) . '/api/v1/storage/logs';

final class Client {
  public array $cookies = [];
  public string $csrf = '';

  public function req(string $method, string $path, ?array $body = null, bool $sendCsrf = true): array {
    global $base;
    $ch = curl_init($base . $path);
    $headers = ['Accept: application/json'];
    if ($body !== null) $headers[] = 'Content-Type: application/json';
    if ($sendCsrf && $method !== 'GET' && $this->csrf !== '') $headers[] = 'X-CSRF-Token: ' . $this->csrf;
    if ($this->cookies) {
      $pairs = [];
      foreach ($this->cookies as $k => $v) $pairs[] = "$k=$v";
      $headers[] = 'Cookie: ' . implode('; ', $pairs);
    }
    $resHeaders = [];
    curl_setopt_array($ch, [
      CURLOPT_RETURNTRANSFER => true,
      CURLOPT_CUSTOMREQUEST => $method,
      CURLOPT_HTTPHEADER => $headers,
      CURLOPT_TIMEOUT => 10,
      CURLOPT_HEADERFUNCTION => function ($ch, string $line) use (&$resHeaders) {
        $resHeaders[] = $line;
        if (stripos($line, 'Set-Cookie:') === 0) {
          $cookiePart = trim(substr($line, 11));
          $nv = explode(';', $cookiePart)[0] ?? '';
          if (str_contains($nv, '=')) {
            [$k, $v] = explode('=', $nv, 2);
            $k = trim($k); $v = trim($v);
            if ($v === '' || str_contains(strtolower($cookiePart), 'expires=thu, 01 jan 1970')) unset($this->cookies[$k]);
            else $this->cookies[$k] = $v;
          }
        }
        return strlen($line);
      },
    ]);
    if ($body !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
    $raw = curl_exec($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    curl_close($ch);
    if (!is_string($raw)) throw new RuntimeException("HTTP error $method $path: $err");
    $json = json_decode($raw, true);
    return ['status' => $status, 'json' => $json, 'raw' => $raw, 'headers' => $resHeaders];
  }

  public function upload(string $path, string $field, string $filePath, string $mime, string $name): array {
    global $base;
    $ch = curl_init($base . $path);
    $headers = ['Accept: application/json'];
    if ($this->csrf !== '') $headers[] = 'X-CSRF-Token: ' . $this->csrf;
    if ($this->cookies) {
      $pairs = [];
      foreach ($this->cookies as $k => $v) $pairs[] = "$k=$v";
      $headers[] = 'Cookie: ' . implode('; ', $pairs);
    }
    curl_setopt_array($ch, [
      CURLOPT_RETURNTRANSFER => true,
      CURLOPT_POST => true,
      CURLOPT_HTTPHEADER => $headers,
      CURLOPT_POSTFIELDS => [$field => new CURLFile($filePath, $mime, $name)],
      CURLOPT_TIMEOUT => 10,
    ]);
    $raw = curl_exec($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    curl_close($ch);
    if (!is_string($raw)) throw new RuntimeException("HTTP upload error $path: $err");
    return ['status' => $status, 'json' => json_decode($raw, true), 'raw' => $raw];
  }

  public function fetchCsrf(): void {
    $r = $this->req('GET', '/auth/csrf');
    assert_ok($r['status'] === 200 && ($r['json']['success'] ?? false), 'fetchCsrf failed: ' . $r['raw']);
    $this->csrf = $r['json']['data']['csrfToken'];
  }
}

$passed = 0;
function assert_ok(bool $cond, string $msg): void {
  global $passed;
  if (!$cond) { fwrite(STDERR, "FAIL: $msg\n"); exit(1); }
  $passed++;
}

function read_latest_otp(string $logDir, string $mobile): string {
  $file = $logDir . '/otp-' . gmdate('Y-m-d') . '.log';
  assert_ok(is_file($file), "OTP log missing at $file");
  $lines = file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [];
  for ($i = count($lines) - 1; $i >= 0; $i--) {
    if (preg_match('/\+91' . preg_quote($mobile, '/') . '\s+(\d{6})/', $lines[$i], $m)) return $m[1];
  }
  throw new RuntimeException("No OTP found for $mobile");
}

// 1. Health check confirms DB connected
$c = new Client();
$h = $c->req('GET', '/health');
assert_ok($h['status'] === 200 && ($h['json']['data']['db'] ?? '') === 'connected', 'health DB check: ' . $h['raw']);

// 2. CSRF enforcement
$noCsrf = $c->req('POST', '/auth/login', ['mobile' => '9876500001', 'password' => 'secret1'], false);
assert_ok($noCsrf['status'] === 403 && ($noCsrf['json']['error']['code'] ?? '') === 'csrf', 'CSRF guard');

$c->fetchCsrf();

// 3. Invalid invite rejected
$badInv = $c->req('POST', '/auth/register/start', [
  'name' => 'Asha Rao', 'mobile' => '9876500001', 'password' => 'secret1', 'confirm' => 'secret1', 'invite' => 'NOPE', 'agree' => true,
]);
assert_ok($badInv['status'] === 422 && isset($badInv['json']['error']['fields']['invite']), 'Reject invalid invite');

// 4. Register user 1 via OTP + verify wrong code attempt counting
$start1 = $c->req('POST', '/auth/register/start', [
  'name' => 'Asha Rao', 'mobile' => '9876500001', 'password' => 'secret1', 'confirm' => 'secret1', 'invite' => 'POWER100', 'agree' => true,
]);
assert_ok($start1['status'] === 200, 'register/start 1: ' . $start1['raw']);

$wrong = $c->req('POST', '/auth/register/verify', [
  'name' => 'Asha Rao', 'mobile' => '9876500001', 'password' => 'secret1', 'confirm' => 'secret1', 'invite' => 'POWER100', 'agree' => true, 'code' => '000000',
]);
assert_ok($wrong['status'] === 422, 'Wrong OTP rejected');

$otp1 = read_latest_otp($logDir, '9876500001');
$ver1 = $c->req('POST', '/auth/register/verify', [
  'name' => 'Asha Rao', 'mobile' => '9876500001', 'password' => 'secret1', 'confirm' => 'secret1', 'invite' => 'POWER100', 'agree' => true, 'code' => $otp1,
]);
assert_ok($ver1['status'] === 201 && !empty($c->cookies['pb_at']) && !empty($c->cookies['pb_rt']), 'register/verify 1: ' . $ver1['raw']);
$u1Id = $ver1['json']['data']['user']['id'];

// 5. Duplicate mobile rejected
$dup = $c->req('POST', '/auth/register/start', [
  'name' => 'Asha Two', 'mobile' => '9876500001', 'password' => 'secret1', 'confirm' => 'secret1', 'invite' => 'POWER100', 'agree' => true,
]);
assert_ok($dup['status'] === 422 && isset($dup['json']['error']['fields']['mobile']), 'Duplicate mobile rejected');

// 6. User dashboard, plans, profile, settings
$dash = $c->req('GET', '/me/dashboard');
assert_ok($dash['status'] === 200 && count($dash['json']['data']['plans'] ?? []) >= 4, 'User dashboard + seeded plans: ' . $dash['raw']);
$u1Invite = $dash['json']['data']['inviteCode'];

$profUp = $c->req('PUT', '/me/profile', ['name' => 'Asha Patel', 'displayName' => 'Asha P', 'city' => 'Pune']);
assert_ok($profUp['status'] === 200 && $profUp['json']['data']['user']['name'] === 'Asha Patel', 'Profile update');

$setUp = $c->req('PUT', '/me/settings', ['notifyPush' => false, 'notifySms' => true, 'language' => 'hi']);
assert_ok($setUp['status'] === 200 && $setUp['json']['data']['settings']['language'] === 'hi', 'Settings update');

// 7. Register user 2 with user 1 invite code -> user 1 sees referral
$c2 = new Client();
$c2->fetchCsrf();
$s2 = $c2->req('POST', '/auth/register/start', [
  'name' => 'Ravi Kumar', 'mobile' => '9876500002', 'password' => 'secret2', 'confirm' => 'secret2', 'invite' => $u1Invite, 'agree' => true,
]);
assert_ok($s2['status'] === 200, 'register/start 2');
$otp2 = read_latest_otp($logDir, '9876500002');
$v2 = $c2->req('POST', '/auth/register/verify', [
  'name' => 'Ravi Kumar', 'mobile' => '9876500002', 'password' => 'secret2', 'confirm' => 'secret2', 'invite' => $u1Invite, 'agree' => true, 'code' => $otp2,
]);
assert_ok($v2['status'] === 201, 'register/verify 2');

$refs1 = $c->req('GET', '/me/referrals');
assert_ok($refs1['status'] === 200 && count($refs1['json']['data']['referrals']) === 1, 'User 1 referral recorded');

// 8. Refresh token rotation + reuse detection
$oldRt = $c->cookies['pb_rt'];
$refOk = $c->req('POST', '/auth/refresh', []);
assert_ok($refOk['status'] === 200 && $c->cookies['pb_rt'] !== $oldRt, 'Refresh rotates token');
$cReuse = new Client();
$cReuse->cookies = $c->cookies;
$cReuse->cookies['pb_rt'] = $oldRt;
$cReuse->csrf = $c->csrf;
$refReuse = $cReuse->req('POST', '/auth/refresh', []);
assert_ok($refReuse['status'] === 401, 'Refresh token reuse rejected and family revoked');

// 9. Password reset by SMS (must verify account exists before sending SMS)
$rsMissing = $c2->req('POST', '/auth/reset/start', ['mobile' => '9876599999']);
assert_ok($rsMissing['status'] === 422 && ($rsMissing['json']['error']['code'] ?? '') === 'account_not_found', 'reset/start rejects unregistered mobile before sending SMS');
$rs = $c2->req('POST', '/auth/reset/start', ['mobile' => '9876500002']);
assert_ok($rs['status'] === 200, 'reset/start');
$rOtp = read_latest_otp($logDir, '9876500002');
$rv = $c2->req('POST', '/auth/reset/verify', ['mobile' => '9876500002', 'code' => $rOtp, 'password' => 'newpass1', 'confirm' => 'newpass1']);
assert_ok($rv['status'] === 200, 'reset/verify: ' . $rv['raw']);
$loginNew = $c2->req('POST', '/auth/login', ['mobile' => '9876500002', 'password' => 'newpass1', 'remember' => false]);
assert_ok($loginNew['status'] === 200, 'Login with reset password');

// 10. User cookie cannot access admin endpoints
$unauthAdmin = $c->req('GET', '/admin/users');
assert_ok($unauthAdmin['status'] === 401, 'User blocked from admin API');

// 11. Admin viewer vs super_admin RBAC, SQLi safety, CRUD, notifications, reports, logs
$av = new Client();
$av->fetchCsrf();
$avLogin = $av->req('POST', '/admin/auth/login', ['username' => 'viewer1', 'password' => 'ViewerPass123!', 'remember' => false]);
assert_ok($avLogin['status'] === 200 && $avLogin['json']['data']['admin']['role'] === 'viewer', 'Viewer login: ' . $avLogin['raw']);
$avRead = $av->req('GET', '/admin/users?q=' . urlencode("' OR 1=1 --"));
assert_ok($avRead['status'] === 200 && count($avRead['json']['data']['items']) === 0, 'SQLi search safe');
$avWrite = $av->req('POST', '/admin/users', ['name' => 'Blocked', 'mobile' => '9876500099']);
assert_ok($avWrite['status'] === 403, 'Viewer forbidden from admin write');

$adm = new Client();
$adm->fetchCsrf();
$admLogin = $adm->req('POST', '/admin/auth/login', ['username' => 'super1', 'password' => 'AdminPass123!', 'remember' => true]);
assert_ok($admLogin['status'] === 200 && $admLogin['json']['data']['admin']['role'] === 'super_admin', 'Super admin login');

$blockU1 = $adm->req('PUT', "/admin/users/$u1Id", ['status' => 'blocked']);
assert_ok($blockU1['status'] === 200 && $blockU1['json']['data']['user']['status'] === 'blocked', 'Admin blocked user');
$viewerImpersonate = $av->req('POST', "/admin/users/$u1Id/login");
assert_ok($viewerImpersonate['status'] === 403, 'Viewer cannot direct-login into a user account');
$blockedImpersonate = $adm->req('POST', "/admin/users/$u1Id/login");
assert_ok($blockedImpersonate['status'] === 409, 'Admin cannot direct-login into a blocked user account');
$u1AfterBlock = $c2->req('GET', '/me/dashboard'); // c2 is user 2 (active)
assert_ok($u1AfterBlock['status'] === 200, 'Active user 2 still works');

$pCreate = $adm->req('POST', '/admin/plans', ['name' => 'Platinum', 'icon' => 'gem', 'price' => 5000, 'daily' => 600, 'duration' => 90, 'description' => 'Sample', 'status' => 'active']);
assert_ok($pCreate['status'] === 201, 'Admin created plan');
$pid = $pCreate['json']['data']['plan']['id'];
assert_ok($adm->req('PUT', "/admin/plans/$pid", ['status' => 'inactive'])['status'] === 200, 'Admin toggled plan');
assert_ok($adm->req('DELETE', "/admin/plans/$pid")['status'] === 200, 'Admin deleted plan');

$invCreate = $adm->req('POST', '/admin/invitation-codes', ['code' => 'VIP2026', 'maxUses' => 10]);
assert_ok($invCreate['status'] === 201, 'Admin created invite code');
$invId = $invCreate['json']['data']['id'];
assert_ok($adm->req('PUT', "/admin/invitation-codes/$invId", ['status' => 'disabled'])['status'] === 200, 'Admin disabled invite code');

$nSend = $adm->req('POST', '/admin/notifications', ['title' => 'Hello', 'body' => 'Welcome live', 'audience' => 'all']);
assert_ok($nSend['status'] === 201, 'Admin sent notification');
$u2Notes = $c2->req('GET', '/me/notifications');
assert_ok($u2Notes['status'] === 200 && count($u2Notes['json']['data']['notifications']) >= 1, 'User sees notification');
$nid = $u2Notes['json']['data']['notifications'][0]['id'];
assert_ok($c2->req('POST', "/me/notifications/$nid/read", [])['status'] === 200, 'User marked notification read');

$ov = $adm->req('GET', '/admin/overview');
assert_ok($ov['status'] === 200 && $ov['json']['data']['users']['total'] === 2, 'Admin overview user count');
$rep = $adm->req('GET', '/admin/reports?kind=Users');
assert_ok($rep['status'] === 200 && count($rep['json']['data']['records']) === 2, 'Admin Users report');
$logs = $adm->req('GET', '/admin/activity-logs');
assert_ok($logs['status'] === 200 && count($logs['json']['data']['items']) >= 5, 'Admin activity logs recorded');
$settPut = $adm->req('PUT', '/admin/settings', ['site_name' => 'PowerBank Live', 'registration_open' => true]);
assert_ok($settPut['status'] === 200 && ($settPut['json']['data']['settings']['site_name'] ?? '') === 'PowerBank Live', 'Admin settings updated');

// Encrypted gateway & SMS API key settings (ciphertexts stay in MySQL, never echoed plaintext)
$secPut = $adm->req('PUT', '/admin/settings', [
  'mxpay_api_key' => 'mx_db_live_secret_9999',
  'sms_provider' => 'log',
  'sms_api_key' => 'bsms_db_secret_7777',
  'sms_sender_id' => 'FRUTGO',
  'sms_route' => 1,
]);
assert_ok($secPut['status'] === 200, 'Encrypted gateway/SMS settings updated');
$secGet = $adm->req('GET', '/admin/settings');
assert_ok(
  ($secGet['json']['data']['secrets']['mxpay_api_key']['source'] ?? '') === 'database_encrypted'
  && ($secGet['json']['data']['secrets']['mxpay_api_key']['masked'] ?? '') === '••••9999'
  && !isset($secGet['json']['data']['settings']['mxpay_api_key'])
  && !str_contains($secGet['raw'], 'mx_db_live_secret_9999')
  && !str_contains($secGet['raw'], 'enc:v1:'),
  'GET /admin/settings returns masked metadata only and never leaks secret plaintext or ciphertext'
);
$adm->req('PUT', '/admin/settings', ['clear_secrets' => ['mxpay_api_key', 'sms_api_key']]);

// 12. Real Money + MXPay Deposits, Webhook Idempotency, Referral Bonus, Investments, Tasks & Withdrawals
assert_ok($adm->req('PUT', "/admin/users/$u1Id", ['status' => 'active'])['status'] === 200, 'Admin unblocked user 1');
assert_ok(
  $adm->req('PUT', '/admin/settings', ['whatsapp_group_url' => 'https://chat.whatsapp.com/FruitgoDepositors'])['status'] === 200,
  'Admin configured WhatsApp group link'
);
$pubSupportGroup = $c2->req('GET', '/support');
assert_ok(
  $pubSupportGroup['status'] === 200 && !array_key_exists('communityGroupUrl', $pubSupportGroup['json']['data'] ?? []),
  'Public /support does not expose community group link'
);
$c2DashBeforeDeposit = $c2->req('GET', '/me/dashboard');
assert_ok(
  $c2DashBeforeDeposit['status'] === 200
  && ($c2DashBeforeDeposit['json']['data']['hasDeposited'] ?? true) === false
  && ($c2DashBeforeDeposit['json']['data']['communityGroupUrl'] ?? 'non-null') === null,
  'User 2 does not receive WhatsApp group link before confirmed deposit'
);
$impRes = $adm->req('POST', "/admin/users/$u1Id/login");
assert_ok(
  $impRes['status'] === 200
  && ($impRes['json']['data']['user']['id'] ?? '') === $u1Id
  && !empty($adm->cookies['pb_at'])
  && !empty($adm->cookies['pb_admin_at']),
  'Admin direct-login issues user session cookies without dropping admin session: ' . $impRes['raw']
);
$impDash = $adm->req('GET', '/me/dashboard');
$impAdminMe = $adm->req('GET', '/admin/me');
assert_ok(
  $impDash['status'] === 200
  && ($impDash['json']['data']['user']['id'] ?? '') === $u1Id
  && $impAdminMe['status'] === 200,
  'Direct-login user dashboard and admin session both stay authenticated'
);
unset($adm->cookies['pb_at'], $adm->cookies['pb_rt']);
$c1Fresh = new Client();
$c1Fresh->fetchCsrf();
assert_ok($c1Fresh->req('POST', '/auth/login', ['mobile' => '9876500001', 'password' => 'secret1', 'remember' => false])['status'] === 200, 'User 1 re-login');

// Deposit via MXPay /api/web
$depCreate = $c2->req('POST', '/me/deposits', ['amount' => 500]);
assert_ok($depCreate['status'] === 201 && str_contains($depCreate['json']['data']['paymentLink'] ?? '', 'checkout/'), 'Deposit MXPay order created: ' . $depCreate['raw']);
$depId = $depCreate['json']['data']['deposit']['id'];

// Admin can mark User 1 pending deposit failed and block duplicate fail, while users can create new deposits freely
$u1DepCreate = $c1Fresh->req('POST', '/me/deposits', ['amount' => 300]);
assert_ok($u1DepCreate['status'] === 201, 'User 1 deposit created for admin fail test');
$u1DepCreate2 = $c1Fresh->req('POST', '/me/deposits', ['amount' => 400]);
assert_ok($u1DepCreate2['status'] === 201, 'User 1 can create another deposit without 1-hour limitation');
$u1DepId = $u1DepCreate['json']['data']['deposit']['id'];
$adminFailRes = $adm->req('POST', "/admin/deposits/$u1DepId/fail", ['note' => 'Unpaid UPI order']);
assert_ok(
  $adminFailRes['status'] === 200
  && ($adminFailRes['json']['data']['deposit']['status'] ?? '') === 'failed'
  && ($adminFailRes['json']['data']['deposit']['note'] ?? '') === 'Unpaid UPI order',
  'Admin marked pending deposit failed: ' . $adminFailRes['raw']
);
$adminFailAgain = $adm->req('POST', "/admin/deposits/$u1DepId/fail", []);
assert_ok($adminFailAgain['status'] === 409, 'Admin cannot fail an already failed deposit');

// Bad webhook token rejected
$badHook = (new Client())->req('POST', '/webhooks/mxpay/deposit/wrongtoken', ['status' => true, 'amount' => 500, 'platform_id' => 'PF1', 'order_id' => $depId], false);
assert_ok($badHook['status'] === 403, 'Invalid webhook token rejected');

// Deposit confirmation must not pay the inviter; only a valid first purchase does.
$hook = (new Client())->req('POST', '/webhooks/mxpay/deposit/test_hook_token_123456', ['status' => true, 'amount' => 500, 'platform_id' => 'PF100', 'order_id' => $depId], false);
assert_ok($hook['status'] === 200, 'Deposit webhook accepted: ' . $hook['raw']);
// Duplicate webhook is idempotent (no double credit!)
$hookDup = (new Client())->req('POST', '/webhooks/mxpay/deposit/test_hook_token_123456', ['status' => true, 'amount' => 500, 'platform_id' => 'PF100', 'order_id' => $depId], false);
assert_ok($hookDup['status'] === 200 && ($hookDup['json']['data']['duplicate'] ?? false) === true, 'Duplicate deposit webhook idempotent');

$w2 = $c2->req('GET', '/me/wallet');
assert_ok($w2['status'] === 200 && (float)$w2['json']['data']['wallet']['depositBalance'] === 500.0, 'User 2 depositBalance is 500: ' . $w2['raw']);
$c2DashAfterDeposit = $c2->req('GET', '/me/dashboard');
assert_ok(
  $c2DashAfterDeposit['status'] === 200
  && ($c2DashAfterDeposit['json']['data']['hasDeposited'] ?? false) === true
  && ($c2DashAfterDeposit['json']['data']['communityGroupUrl'] ?? '') === 'https://chat.whatsapp.com/FruitgoDepositors',
  'User 2 receives WhatsApp group link once deposit is confirmed'
);
$adm->req('PUT', '/admin/settings', ['whatsapp_group_url' => '']);
$w1 = $c1Fresh->req('GET', '/me/wallet');
assert_ok($w1['status'] === 200 && (float)$w1['json']['data']['wallet']['withdrawableBalance'] === 0.0, 'Deposit alone pays no invite bonus: ' . $w1['raw']);

// User 2 invests ₹100 in plan 1 -> gets first-investment ₹110 joining bonus; no upfront purchase invite reward
$plans = $c2->req('GET', '/plans');
$plan1Id = (int)$plans['json']['data']['plans'][0]['id'];
$invRes = $c2->req('POST', '/me/investments', ['planId' => $plan1Id]);
assert_ok(
  $invRes['status'] === 201
  && (float)$invRes['json']['data']['wallet']['depositBalance'] === 400.0
  && (float)$invRes['json']['data']['wallet']['withdrawableBalance'] === 110.0
  && ($invRes['json']['data']['joiningBonus']['credited'] ?? false) === true
  && (int)($invRes['json']['data']['joiningBonus']['amount'] ?? 0) === 110,
  'First investment deducted from depositBalance and credited ₹110 joining bonus'
);
$txRes = $c2->req('GET', '/me/transactions');
$jbTx = array_values(array_filter($txRes['json']['data']['transactions'] ?? [], fn($x) => ($x['rawType'] ?? '') === 'joining_bonus'));
assert_ok(count($jbTx) === 1 && (float)$jbTx[0]['amount'] === 110.0 && ($jbTx[0]['type'] ?? '') === 'Joining Bonus', 'Joining bonus recorded in transaction history');
$inv2Res = $c2->req('POST', '/me/investments', ['planId' => $plan1Id]);
assert_ok(
  $inv2Res['status'] === 201
  && (float)$inv2Res['json']['data']['wallet']['depositBalance'] === 300.0
  && (float)$inv2Res['json']['data']['wallet']['withdrawableBalance'] === 110.0
  && ($inv2Res['json']['data']['joiningBonus']['credited'] ?? true) === false,
  'Second investment does not double-credit joining bonus'
);
$w1 = $c1Fresh->req('GET', '/me/wallet');
assert_ok($w1['status'] === 200 && (float)$w1['json']['data']['wallet']['withdrawableBalance'] === 0.0, 'Referral commissions accrue only on daily earnings, not upfront on purchase');

// Admin creates Gift Code + User 2 redeems to withdrawableBalance + blocks repeat redemption
$admGift = $adm->req('POST', '/admin/gift-codes', ['code' => 'fruit120', 'title' => 'Launch Gift', 'reward' => 120, 'maxUses' => 2, 'status' => 'active']);
assert_ok($admGift['status'] === 201 && ($admGift['json']['data']['giftCode']['code'] ?? '') === 'FRUIT120', 'Admin created gift code');
$giftId = $admGift['json']['data']['giftCode']['id'];

$gr1 = $c2->req('POST', '/me/gift-codes/redeem', ['code' => ' fruit120 ']);
assert_ok($gr1['status'] === 200 && (float)$gr1['json']['data']['reward'] === 120.0 && (float)$gr1['json']['data']['wallet']['withdrawableBalance'] === 230.0, 'Gift code credited ₹120 to withdrawableBalance');
$grDup = $c2->req('POST', '/me/gift-codes/redeem', ['code' => 'FRUIT120']);
assert_ok($grDup['status'] === 409, 'Duplicate gift code redemption blocked');

$gList = $c2->req('GET', '/me/gift-codes');
assert_ok($gList['status'] === 200 && count($gList['json']['data']['redemptions'] ?? []) === 1, 'Gift code redemption history listed');

$txAfterGift = $c2->req('GET', '/me/transactions');
$gcTx = array_values(array_filter($txAfterGift['json']['data']['transactions'] ?? [], fn($x) => ($x['rawType'] ?? '') === 'gift_code'));
assert_ok(count($gcTx) === 1 && (float)$gcTx[0]['amount'] === 120.0 && ($gcTx[0]['type'] ?? '') === 'Gift Code', 'Gift code recorded in transaction history');

$admGiftPause = $adm->req('PUT', "/admin/gift-codes/$giftId", ['code' => 'FRUIT120', 'title' => 'Launch Gift', 'reward' => 120, 'maxUses' => 2, 'status' => 'paused']);
assert_ok($admGiftPause['status'] === 200 && ($admGiftPause['json']['data']['giftCode']['status'] ?? '') === 'paused', 'Admin paused gift code');
$grPaused = $c1Fresh->req('POST', '/me/gift-codes/redeem', ['code' => 'FRUIT120']);
assert_ok($grPaused['status'] === 409, 'Paused gift code cannot be redeemed');

// Bank account add + withdrawal request + admin reject refunds + admin approve calls MXPay payout + payout webhook
$bankOk = $c2->req('POST', '/me/bank-accounts', ['bankName' => 'State Bank of India', 'accountNumber' => '123456789012', 'accountName' => 'Ravi Kumar', 'ifsc' => 'SBIN0001234']);
assert_ok($bankOk['status'] === 201, 'Bank account saved');
$bankOkId = (int)$bankOk['json']['data']['bankAccount']['id'];

$wdr1 = $c2->req('POST', '/me/withdrawals', ['amount' => 100, 'bankAccountId' => $bankOkId]);
assert_ok($wdr1['status'] === 201, 'Withdrawal requested: ' . $wdr1['raw']);
$wdr1Id = $wdr1['json']['data']['withdrawal']['id'];
$wdrRej = $adm->req('POST', "/admin/withdrawals/$wdr1Id/reject", ['note' => 'Test reject']);
assert_ok($wdrRej['status'] === 200 && $wdrRej['json']['data']['withdrawal']['status'] === 'rejected', 'Admin rejected withdrawal');
$w2AfterRej = $c2->req('GET', '/me/wallet');
assert_ok((float)$w2AfterRej['json']['data']['wallet']['withdrawableBalance'] >= 122.0, 'Rejected withdrawal refunded to withdrawableBalance');

// Withdrawal approved -> MXPay /api/payout -> success webhook
$wdr2 = $c2->req('POST', '/me/withdrawals', ['amount' => 100, 'bankAccountId' => $bankOkId]);
assert_ok($wdr2['status'] === 201, 'Second withdrawal requested');
$wdr2Id = $wdr2['json']['data']['withdrawal']['id'];
$wdrApp = $adm->req('POST', "/admin/withdrawals/$wdr2Id/approve", []);
assert_ok($wdrApp['status'] === 200 && $wdrApp['json']['data']['withdrawal']['status'] === 'processing', 'Admin approved withdrawal -> MXPay payout processing');
$pHook = (new Client())->req('POST', '/webhooks/mxpay/payout/test_hook_token_123456', ['order_id' => $wdr2Id, 'status' => true, 'amount' => 100], false);
assert_ok($pHook['status'] === 200, 'Payout webhook accepted');

// Admin money views + reports
assert_ok($adm->req('GET', '/admin/deposits')['status'] === 200, 'Admin deposits list');
assert_ok($adm->req('GET', '/admin/withdrawals')['status'] === 200, 'Admin withdrawals list');
assert_ok($adm->req('GET', '/admin/investments')['status'] === 200, 'Admin investments list');
assert_ok($adm->req('GET', '/admin/transactions')['status'] === 200, 'Admin transactions list');
$repDep = $adm->req('GET', '/admin/reports?kind=Deposits');
assert_ok($repDep['status'] === 200 && count($repDep['json']['data']['records']) === 1, 'Admin Deposits report live');
$ovMoney = $adm->req('GET', '/admin/overview');
assert_ok($ovMoney['status'] === 200 && (float)$ovMoney['json']['data']['totalDeposited'] === 500.0 && (float)$ovMoney['json']['data']['totalWithdrawn'] === 100.0, 'Admin overview live totals: ' . $ovMoney['raw']);

// 13. ImgBB plan product image upload & plan image persistence
$tmpPng = tempnam(sys_get_temp_dir(), 'pbimg');
file_put_contents($tmpPng, base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='));
$tmpTxt = tempnam(sys_get_temp_dir(), 'pbtxt');
file_put_contents($tmpTxt, 'not an image');

try {
  assert_ok((new Client())->upload('/admin/plans/image', 'image', $tmpPng, 'image/png', 'p.png')['status'] === 403, 'Image upload enforces CSRF/auth');
  $badUpload = $adm->upload('/admin/plans/image', 'image', $tmpTxt, 'text/plain', 'bad.txt');
  assert_ok($badUpload['status'] === 422, 'Non-image rejected: ' . $badUpload['raw']);

  $imgUp = $adm->upload('/admin/plans/image', 'image', $tmpPng, 'image/png', 'product.png');
  assert_ok($imgUp['status'] === 201 && ($imgUp['json']['data']['image']['url'] ?? '') === 'https://i.ibb.co/testImg123/product.png', 'ImgBB upload succeeded: ' . $imgUp['raw']);
  $imgData = $imgUp['json']['data']['image'];
  assert_ok(
    ($imgData['displayUrl'] ?? '') === 'https://i.ibb.co/testImg123/product.png'
    && ($imgData['viewerUrl'] ?? '') === 'https://ibb.co/testImg123'
    && ($imgData['deleteUrl'] ?? '') === 'https://ibb.co/testImg123/deleteHash'
    && (int)($imgData['width'] ?? 0) === 1
    && (int)($imgData['height'] ?? 0) === 1
    && (int)($imgData['size'] ?? 0) > 0,
    'ImgBB upload returned complete metadata'
  );

  $newPlan = $adm->req('POST', '/admin/plans', [
    'name' => 'Img Plan', 'icon' => 'gem', 'imageUrl' => $imgData['url'], 'price' => 750, 'daily' => 90, 'duration' => 30, 'description' => 'With product image', 'status' => 'active',
  ]);
  assert_ok($newPlan['status'] === 201 && ($newPlan['json']['data']['plan']['imageUrl'] ?? '') === $imgData['url'], 'Created plan with imageUrl: ' . $newPlan['raw']);
  $newPlanId = $newPlan['json']['data']['plan']['id'];

  $pubPlans = $c2->req('GET', '/plans');
  $found = array_values(array_filter($pubPlans['json']['data']['plans'] ?? [], fn($x) => $x['id'] === $newPlanId));
  assert_ok(count($found) === 1 && ($found[0]['imageUrl'] ?? '') === $imgData['url'], 'Public /plans exposes plan imageUrl');

  $clrPlan = $adm->req('PUT', "/admin/plans/$newPlanId", [
    'name' => 'Img Plan', 'icon' => 'gem', 'imageUrl' => '', 'price' => 750, 'daily' => 90, 'duration' => 30, 'description' => 'With product image', 'status' => 'active',
  ]);
  assert_ok(
    $clrPlan['status'] === 200
    && array_key_exists('imageUrl', $clrPlan['json']['data']['plan'] ?? [])
    && $clrPlan['json']['data']['plan']['imageUrl'] === null,
    'Cleared plan imageUrl to null: ' . $clrPlan['raw']
  );
} finally {
  @unlink($tmpPng);
  @unlink($tmpTxt);
}

echo "ALL $passed PHP + MYSQL ASSERTIONS PASSED\n";

