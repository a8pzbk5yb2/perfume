<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
  http_response_code(403);
  exit("CLI only\n");
}

require dirname(__DIR__) . '/api/v1/config/app.php';
require dirname(__DIR__) . '/api/v1/config/database.php';

/**
 * Split a SQL file into individual executable statements while respecting
 * quotes, backticks, and SQL comments (--, #, /* ... *\/).
 *
 * @return string[]
 */
function split_sql_statements(string $sql): array {
  $statements = [];
  $current = '';
  $len = strlen($sql);
  $inSingle = false;
  $inDouble = false;
  $inBacktick = false;
  $inLineComment = false;
  $inBlockComment = false;

  for ($i = 0; $i < $len; $i++) {
    $ch = $sql[$i];
    $next = $i + 1 < $len ? $sql[$i + 1] : '';

    if ($inLineComment) {
      if ($ch === "\n") {
        $inLineComment = false;
      }
      continue;
    }

    if ($inBlockComment) {
      if ($ch === '*' && $next === '/') {
        $inBlockComment = false;
        $i++;
      }
      continue;
    }

    if (!$inSingle && !$inDouble && !$inBacktick) {
      if ($ch === '-' && $next === '-' && ($i + 2 >= $len || ctype_space($sql[$i + 2]))) {
        $inLineComment = true;
        $i++;
        continue;
      }
      if ($ch === '#') {
        $inLineComment = true;
        continue;
      }
      if ($ch === '/' && $next === '*') {
        $inBlockComment = true;
        $i++;
        continue;
      }
    }

    if ($ch === "'" && !$inDouble && !$inBacktick) {
      $escaped = $i > 0 && $sql[$i - 1] === '\\';
      if (!$escaped) {
        $inSingle = !$inSingle;
      }
    } elseif ($ch === '"' && !$inSingle && !$inBacktick) {
      $escaped = $i > 0 && $sql[$i - 1] === '\\';
      if (!$escaped) {
        $inDouble = !$inDouble;
      }
    } elseif ($ch === '`' && !$inSingle && !$inDouble) {
      $inBacktick = !$inBacktick;
    }

    if ($ch === ';' && !$inSingle && !$inDouble && !$inBacktick) {
      $trimmed = trim($current);
      if ($trimmed !== '') {
        $statements[] = $trimmed;
      }
      $current = '';
      continue;
    }

    $current .= $ch;
  }

  $trimmed = trim($current);
  if ($trimmed !== '') {
    $statements[] = $trimmed;
  }

  return $statements;
}

$baselineAll = false;
$baselinePrefix = null;
foreach (array_slice($argv, 1) as $arg) {
  if ($arg === '--baseline') {
    $baselineAll = true;
  } elseif (str_starts_with($arg, '--baseline=')) {
    $baselinePrefix = substr($arg, strlen('--baseline='));
  } elseif ($arg === '--help' || $arg === '-h') {
    echo "Usage: php bin/update-db.php [--baseline | --baseline=<prefix>]\n";
    echo "  --baseline           Mark all existing migrations as applied without running them.\n";
    echo "  --baseline=<prefix>  Mark migrations up to <prefix> (e.g. 014) as applied.\n";
    exit(0);
  }
}

$migrationsDir = dirname(__DIR__) . '/database/migrations';
if (!is_dir($migrationsDir)) {
  fwrite(STDERR, "Migrations directory not found: {$migrationsDir}\n");
  exit(1);
}

$files = glob($migrationsDir . '/*.sql') ?: [];
sort($files, SORT_STRING);

if ($files === []) {
  echo "No migration files found.\n";
  exit(0);
}

$pdo = db();
$pdo->exec(
  "CREATE TABLE IF NOT EXISTS schema_migrations (
    migration VARCHAR(255) NOT NULL PRIMARY KEY,
    applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
);

$appliedRows = $pdo->query('SELECT migration FROM schema_migrations')->fetchAll(PDO::FETCH_COLUMN);
$applied = array_flip($appliedRows);

$appliedCount = 0;
$skippedCount = 0;

foreach ($files as $file) {
  $name = basename($file);
  if (isset($applied[$name])) {
    echo "[SKIP] {$name} (already applied)\n";
    $skippedCount++;
    continue;
  }

  if ($baselineAll || ($baselinePrefix !== null && strcmp($name, $baselinePrefix) <= 0)) {
    $stmt = $pdo->prepare('INSERT INTO schema_migrations (migration) VALUES (?)');
    $stmt->execute([$name]);
    echo "[BASELINE] {$name} marked as applied\n";
    $appliedCount++;
    continue;
  }

  $sql = file_get_contents($file);
  if ($sql === false) {
    fwrite(STDERR, "[FAIL] Could not read {$name}\n");
    exit(1);
  }

  $statements = split_sql_statements($sql);
  echo "[APPLY] {$name} (" . count($statements) . " statements)...\n";

  try {
    foreach ($statements as $statement) {
      $pdo->exec($statement);
    }
    $stmt = $pdo->prepare('INSERT INTO schema_migrations (migration) VALUES (?)');
    $stmt->execute([$name]);
    echo "[OK] {$name}\n";
    $appliedCount++;
  } catch (Throwable $e) {
    fwrite(STDERR, "[FAIL] {$name}: " . $e->getMessage() . "\n");
    exit(1);
  }
}

echo "Done. Applied: {$appliedCount}, Skipped: {$skippedCount}.\n";

