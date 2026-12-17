<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;

$name = getenv('PB_TEST_DB_NAME') ?: 'powerbank_community_popup_test';
if (!preg_match('/^[a-zA-Z0-9_]+_test$/', $name)) {
  throw new RuntimeException('Use an isolated _test database');
}

function app_config(): array {
  global $name;
  return ['db' => ['host' => '127.0.0.1', 'port' => (int)(getenv('PB_TEST_DB_PORT') ?: 33307), 'name' => $name, 'user' => 'root', 'pass' => '']];
}

require dirname(__DIR__) . '/api/v1/config/database.php';
require dirname(__DIR__) . '/api/v1/services/platform_settings.php';

$passed = 0;
function check(bool $ok, string $rule): void {
  global $passed;
  if (!$ok) throw new RuntimeException($rule);
  $passed++;
}

// Pure URL validation & public endpoint leak guard
$blank = validate_whatsapp_group_url('   ');
check($blank['ok'] && $blank['value'] === null, 'Blank WhatsApp group link clears setting');

$valid = validate_whatsapp_group_url('  https://chat.whatsapp.com/InviteAbc123  ');
check($valid['ok'] && $valid['value'] === 'https://chat.whatsapp.com/InviteAbc123', 'Valid HTTPS WhatsApp invite link normalized');

$jsUrl = validate_whatsapp_group_url('javascript:alert(1)');
check(!$jsUrl['ok'], 'Rejects javascript: URI for WhatsApp group link');

$spaces = validate_whatsapp_group_url('https://chat.whatsapp.com/my group');
check(!$spaces['ok'], 'Rejects group link containing spaces');

// Public /support payload must NEVER leak whatsapp_group_url
$pub = public_support_channels([
  'support_whatsapp' => '9876543210',
  'whatsapp_group_url' => 'https://chat.whatsapp.com/SecretDepositorsOnly',
]);
check(
  !array_key_exists('whatsapp_group_url', $pub) && !array_key_exists('communityGroupUrl', $pub),
  'Public /support response never exposes private WhatsApp group link'
);

check(
  resolved_whatsapp_group_url(['whatsapp_group_url' => 'https://chat.whatsapp.com/Group1']) === 'https://chat.whatsapp.com/Group1',
  'Resolves configured WhatsApp group link cleanly'
);
check(
  resolved_whatsapp_group_url(['whatsapp_group_url' => 'javascript:evil()']) === null,
  'Drops unsafe stored WhatsApp group link'
);

// Depositor-only gating check without requiring live DB rows
check(
  community_group_url_for_deposit_status(false, ['whatsapp_group_url' => 'https://chat.whatsapp.com/Group1']) === null,
  'Hides WhatsApp group link when user has not deposited'
);
check(
  community_group_url_for_deposit_status(true, ['whatsapp_group_url' => 'https://chat.whatsapp.com/Group1']) === 'https://chat.whatsapp.com/Group1',
  'Returns WhatsApp group link when user has confirmed deposit'
);
check(
  community_group_url_for_deposit_status(true, []) === null,
  'Returns null when group link is not configured even for depositors'
);

if (in_array('--with-db', $argv, true)) {
  $p = db();
  if ($p->query('SHOW TABLES')->fetchColumn()) throw new RuntimeException('Test database must be empty');
  foreach (['001_schema.sql', '002_settings.sql', '005_money_mxpay.sql'] as $file) {
    $p->exec((string)file_get_contents(dirname(__DIR__) . '/database/migrations/' . $file));
  }
  $u = $p->prepare('INSERT INTO users (id, public_id, full_name, mobile, password_hash) VALUES (?, ?, ?, ?, ?)');
  $u->execute([1, 'TEST0001', 'No Deposit', '9000000001', password_hash('pw', PASSWORD_DEFAULT)]);
  $u->execute([2, 'TEST0002', 'Pending Only', '9000000002', password_hash('pw', PASSWORD_DEFAULT)]);
  $u->execute([3, 'TEST0003', 'Deposited', '9000000003', password_hash('pw', PASSWORD_DEFAULT)]);
  $p->prepare('INSERT INTO wallets (user_id, total_deposited_paise) VALUES (?, ?)')->execute([1, 0]);
  $p->prepare('INSERT INTO wallets (user_id, total_deposited_paise) VALUES (?, ?)')->execute([2, 0]);
  $p->prepare('INSERT INTO wallets (user_id, total_deposited_paise) VALUES (?, ?)')->execute([3, 50000]);
  $p->prepare("INSERT INTO deposits (order_id, user_id, amount_paise, status) VALUES (?, ?, ?, ?)")
    ->execute(['DEP_PEND', 2, 50000, 'pending']);
  $p->prepare("INSERT INTO deposits (order_id, user_id, amount_paise, status) VALUES (?, ?, ?, ?)")
    ->execute(['DEP_OK', 3, 50000, 'success']);
  $p->prepare("INSERT INTO platform_settings (setting_key, setting_value) VALUES ('whatsapp_group_url', ?)")
    ->execute(['https://chat.whatsapp.com/DepositorGroup']);

  check(user_community_group_url($p, 1, ['total_deposited_paise' => 0]) === null, 'Zero-deposit user gets null group link');
  check(user_community_group_url($p, 2, ['total_deposited_paise' => 0]) === null, 'Pending-only deposit user gets null group link');
  check(
    user_community_group_url($p, 3, ['total_deposited_paise' => 50000]) === 'https://chat.whatsapp.com/DepositorGroup',
    'Confirmed depositor receives admin-configured WhatsApp group link'
  );
}

echo "ALL $passed COMMUNITY GROUP POPUP ASSERTIONS PASSED\n";

