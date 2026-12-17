<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;

$name = getenv('PB_TEST_DB_NAME') ?: 'powerbank_support_test';
if (!preg_match('/^[a-zA-Z0-9_]+_test$/', $name)) {
  throw new RuntimeException('Use an isolated _test database');
}

function app_config(): array {
  global $name;
  return ['db' => ['host' => '127.0.0.1', 'port' => (int)(getenv('PB_TEST_DB_PORT') ?: 33307), 'name' => $name, 'user' => 'root', 'pass' => '']];
}

require dirname(__DIR__) . '/api/v1/services/platform_settings.php';

$passed = 0;
function check(bool $ok, string $rule): void {
  global $passed;
  if (!$ok) throw new RuntimeException($rule);
  $passed++;
}

// Pure WhatsApp validation & URL normalization
$waBlank = validate_support_whatsapp('   ');
check($waBlank['ok'] && $waBlank['value'] === null, 'Blank WhatsApp clears setting');
$waNum = validate_support_whatsapp('+91 98765 43210');
check($waNum['ok'] && $waNum['value'] === '+919876543210', 'Normalizes phone number');
$waUrl = validate_support_whatsapp('https://wa.me/919876543210?text=hi');
check($waUrl['ok'] && $waUrl['value'] === 'https://wa.me/919876543210', 'Normalizes wa.me link');
$waBad = validate_support_whatsapp('not-a-phone');
check(!$waBad['ok'], 'Rejects invalid WhatsApp value');

check(support_whatsapp_url('9876543210') === 'https://wa.me/919876543210', 'Prefixes 91 for 10-digit WhatsApp mobile');
check(support_whatsapp_url('+919876543210') === 'https://wa.me/919876543210', 'Strips + for wa.me link');

// Pure Telegram validation & URL normalization
$tgBlank = validate_support_telegram('');
check($tgBlank['ok'] && $tgBlank['value'] === null, 'Blank Telegram clears setting');
$tgHandle = validate_support_telegram('Fruitgo_Support');
check($tgHandle['ok'] && $tgHandle['value'] === '@Fruitgo_Support', 'Adds @ prefix for bare handle');
$tgUrl = validate_support_telegram('https://t.me/FruitgoHelp');
check($tgUrl['ok'] && $tgUrl['value'] === '@FruitgoHelp', 'Extracts handle from t.me URL');
$tgInvite = validate_support_telegram('https://t.me/+AbCdEf12345');
check($tgInvite['ok'] && $tgInvite['value'] === 'https://t.me/+AbCdEf12345', 'Preserves t.me invite link');
$tgBad = validate_support_telegram('a b');
check(!$tgBad['ok'], 'Rejects invalid Telegram ID with spaces');

check(support_telegram_url('@FruitgoHelp') === 'https://t.me/FruitgoHelp', 'Builds t.me URL from @handle');

$pub = public_support_channels([
  'support_whatsapp' => '9876543210',
  'support_telegram' => '@FruitgoHelp',
  'support_contact' => 'help@fruitgo.in',
  'pdf_url' => 'https://cdn.fruitgo.in/docs/fruitgo-guide.pdf',
  'mxpay_api_key' => 'enc:v1:shouldneverleak',
]);
check(
  $pub['whatsappUrl'] === 'https://wa.me/919876543210'
  && $pub['telegramUrl'] === 'https://t.me/FruitgoHelp'
  && $pub['supportContact'] === 'help@fruitgo.in'
  && $pub['pdfUrl'] === 'https://cdn.fruitgo.in/docs/fruitgo-guide.pdf'
  && !array_key_exists('mxpay_api_key', $pub),
  'Public support payload includes only safe support fields and pdfUrl'
);

// Pure PDF download URL validation
$pdfBlank = validate_pdf_url('   ');
check($pdfBlank['ok'] && $pdfBlank['value'] === null, 'Blank PDF URL clears setting');
$pdfValid = validate_pdf_url('  https://example.com/files/brochure.pdf?v=2  ');
check($pdfValid['ok'] && $pdfValid['value'] === 'https://example.com/files/brochure.pdf?v=2', 'Trims valid HTTPS PDF URL');
$pdfJs = validate_pdf_url('javascript:alert(1)');
check(!$pdfJs['ok'], 'Rejects javascript: URI for PDF link');
$pdfNoScheme = validate_pdf_url('example.com/guide.pdf');
check(!$pdfNoScheme['ok'], 'Rejects PDF link without http/https scheme');
$pdfSpaces = validate_pdf_url('https://example.com/my guide.pdf');
check(!$pdfSpaces['ok'], 'Rejects PDF link with spaces');
$pubBadPdf = public_support_channels(['pdf_url' => 'javascript:alert(1)']);
check($pubBadPdf['pdfUrl'] === null, 'Public payload drops invalid stored PDF URL');

echo "ALL $passed SUPPORT SETTINGS ASSERTIONS PASSED\n";

