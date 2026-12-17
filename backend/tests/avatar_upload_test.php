<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;

$name = getenv('PB_TEST_DB_NAME') ?: 'powerbank_avatar_test';
if (!preg_match('/^[a-zA-Z0-9_]+_test$/', $name)) {
  throw new RuntimeException('Use an isolated _test database');
}

function app_config(): array {
  global $name;
  return ['db' => ['host' => '127.0.0.1', 'port' => (int)(getenv('PB_TEST_DB_PORT') ?: 33307), 'name' => $name, 'user' => 'root', 'pass' => '']];
}

require dirname(__DIR__) . '/api/v1/config/database.php';
require dirname(__DIR__) . '/api/v1/services/imgbb.php';

$passed = 0;
function check(bool $ok, string $rule): void {
  global $passed;
  if (!$ok) throw new RuntimeException($rule);
  $passed++;
}

function fail(int $status, string $code, string $message, array $fields = []): never {
  throw new RuntimeException($code);
}

// Pure validation assertions (always verified without requiring MySQL or live ImgBB HTTP calls)
$missing = imgbb_inspect_upload(null, 'avatar.png');
check($missing['ok'] === false && $missing['code'] === 'validation', 'Rejects missing file upload');

$iniTooLarge = imgbb_inspect_upload(['error' => UPLOAD_ERR_INI_SIZE], 'avatar.png');
check($iniTooLarge['ok'] === false && $iniTooLarge['code'] === 'file_too_large', 'Rejects INI oversized upload');

$partial = imgbb_inspect_upload(['error' => UPLOAD_ERR_PARTIAL], 'avatar.png');
check($partial['ok'] === false && $partial['code'] === 'upload_error', 'Rejects interrupted upload error');

$emptyFile = tempnam(sys_get_temp_dir(), 'pb_empty_');
$textFile = tempnam(sys_get_temp_dir(), 'pb_txt_');
$pngFile = tempnam(sys_get_temp_dir(), 'pb_png_');
if ($emptyFile === false || $textFile === false || $pngFile === false) {
  throw new RuntimeException('Failed to create temp files for upload validation test');
}

try {
  file_put_contents($textFile, 'not a real image');
  // 1x1 transparent PNG
  file_put_contents($pngFile, base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='));

  $emptyRes = imgbb_inspect_upload(['error' => UPLOAD_ERR_OK, 'tmp_name' => $emptyFile, 'size' => 0, 'name' => 'empty.png'], 'avatar.png');
  check($emptyRes['ok'] === false && $emptyRes['code'] === 'validation', 'Rejects empty file upload');

  $tooBigRes = imgbb_inspect_upload(['error' => UPLOAD_ERR_OK, 'tmp_name' => $pngFile, 'size' => IMGBB_MAX_BYTES + 1, 'name' => 'huge.png'], 'avatar.png');
  check($tooBigRes['ok'] === false && $tooBigRes['code'] === 'file_too_large', 'Rejects file exceeding 32 MB');

  $fakeImg = imgbb_inspect_upload(['error' => UPLOAD_ERR_OK, 'tmp_name' => $textFile, 'size' => filesize($textFile), 'name' => 'spoofed.png'], 'avatar.png');
  check($fakeImg['ok'] === false && $fakeImg['code'] === 'invalid_type', 'Rejects spoofed non-image bytes');

  $valid = imgbb_inspect_upload(['error' => UPLOAD_ERR_OK, 'tmp_name' => $pngFile, 'size' => filesize($pngFile), 'name' => '../folder/my-avatar.png'], 'avatar.png');
  check($valid['ok'] === true && $valid['mime'] === 'image/png' && $valid['name'] === 'my-avatar.png', 'Accepts valid PNG and sanitizes basename');

  $fallbackName = imgbb_inspect_upload(['error' => UPLOAD_ERR_OK, 'tmp_name' => $pngFile, 'size' => filesize($pngFile), 'name' => '..'], 'avatar.png');
  check($fallbackName['ok'] === true && $fallbackName['name'] === 'avatar.png', 'Falls back to default filename on dot basename');
} finally {
  @unlink($emptyFile);
  @unlink($textFile);
  @unlink($pngFile);
}

if (in_array('--with-db', $argv, true)) {
  $p = db();
  if ($p->query('SHOW TABLES')->fetchColumn()) throw new RuntimeException('Test database must be empty');
  foreach (['001_schema.sql', '013_user_avatar_url.sql'] as $file) {
    $p->exec((string)file_get_contents(dirname(__DIR__) . '/database/migrations/' . $file));
  }
  $p->prepare('INSERT INTO users (id, public_id, full_name, mobile, password_hash) VALUES (?, ?, ?, ?, ?)')
    ->execute([1, 'TEST0001', 'Avatar Tester', '9000000011', password_hash('local-test-only', PASSWORD_DEFAULT)]);
  $longUrl = 'https://i.ibb.co/abc1234/' . str_repeat('a', 320) . '.png';
  $p->prepare('INSERT INTO user_profiles (user_id, display_name, avatar_url) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE avatar_url = VALUES(avatar_url)')
    ->execute([1, 'Avatar Tester', $longUrl]);
  $stored = (string)$p->query('SELECT avatar_url FROM user_profiles WHERE user_id = 1')->fetchColumn();
  check($stored === $longUrl, 'Widened avatar_url stores full ImgBB URL without truncation');
  $p->prepare('UPDATE user_profiles SET avatar_url = NULL WHERE user_id = 1')->execute();
  check($p->query('SELECT avatar_url FROM user_profiles WHERE user_id = 1')->fetchColumn() === null, 'Clearing avatar resets avatar_url to NULL');
}

echo "OK ($passed assertions)\n";

