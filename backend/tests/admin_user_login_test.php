<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;

$name = getenv('PB_TEST_DB_NAME') ?: 'powerbank_admin_user_login_test';
if (!preg_match('/^[a-zA-Z0-9_]+_test$/', $name)) {
  throw new RuntimeException('Use an isolated _test database');
}

function app_config(): array {
  global $name;
  return [
    'db' => ['host' => '127.0.0.1', 'port' => (int)(getenv('PB_TEST_DB_PORT') ?: 33307), 'name' => $name, 'user' => 'root', 'pass' => ''],
    'jwt_secret' => 'isolated-test-secret-key',
  ];
}

require dirname(__DIR__) . '/api/v1/helpers/response.php';
require dirname(__DIR__) . '/api/v1/helpers/validator.php';
require dirname(__DIR__) . '/api/v1/helpers/jwt.php';
require dirname(__DIR__) . '/api/v1/config/database.php';
require dirname(__DIR__) . '/api/v1/middleware/admin.php';
require dirname(__DIR__) . '/api/v1/controllers/AuthController.php';
require dirname(__DIR__) . '/api/v1/controllers/AdminUsersController.php';

$passed = 0;
function check(bool $ok, string $rule): void {
  global $passed;
  if (!$ok) throw new RuntimeException($rule);
  $passed++;
}

$admin = ['id' => 1, 'username' => 'admin1', 'role' => 'admin'];
$super = ['id' => 2, 'username' => 'super1', 'role' => 'super_admin'];
$viewer = ['id' => 3, 'username' => 'viewer1', 'role' => 'viewer'];

try {
  admin_impersonate_guard($viewer, ['id' => 10, 'public_id' => 'PB1001', 'status' => 'active']);
  throw new LogicException('Expected 403 for viewer');
} catch (ApiError $e) {
  check($e->status === 403 && $e->errCode === 'forbidden', 'Viewer role cannot direct-login into users');
}

try {
  admin_impersonate_guard($admin, null);
  throw new LogicException('Expected 404 for missing user');
} catch (ApiError $e) {
  check($e->status === 404 && $e->errCode === 'not_found', 'Missing or deleted user returns 404');
}

try {
  admin_impersonate_guard($admin, ['id' => 11, 'public_id' => 'PB1002', 'status' => 'blocked']);
  throw new LogicException('Expected 409 for blocked user');
} catch (ApiError $e) {
  check($e->status === 409 && $e->errCode === 'user_blocked', 'Blocked user cannot be logged into before unblocking');
}

$active = admin_impersonate_guard($admin, ['id' => 12, 'public_id' => 'PB1003', 'status' => 'active']);
check($active['public_id'] === 'PB1003', 'Admin role allowed for active user');

$inactive = admin_impersonate_guard($super, ['id' => 13, 'public_id' => 'PB1004', 'status' => 'inactive']);
check($inactive['public_id'] === 'PB1004', 'Super admin allowed for inactive non-blocked user');

echo "ALL $passed ADMIN USER DIRECT LOGIN ASSERTIONS PASSED\n";

