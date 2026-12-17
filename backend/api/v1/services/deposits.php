<?php
declare(strict_types=1);
/** Admin deposit failure helpers and metadata decoding. */

/** Validates that a locked deposit row exists and is currently pending before marking it failed. */
function deposit_fail_guard(?array $dep): void {
  if (!$dep) fail(404, 'not_found', 'Deposit order not found');
  if (($dep['status'] ?? '') !== 'pending') {
    fail(409, 'invalid_state', 'Only pending deposits can be marked as failed');
  }
}

/** Extracts an optional admin failure reason stored in raw_callback JSON. */
function deposit_decode_admin_note(?string $rawCallback): ?string {
  if (!$rawCallback) return null;
  $decoded = json_decode($rawCallback, true);
  if (!is_array($decoded) || ($decoded['adminAction'] ?? '') !== 'failed') return null;
  $reason = is_string($decoded['reason'] ?? null) ? trim($decoded['reason']) : '';
  return $reason !== '' ? $reason : null;
}

/** Atomically transitions a pending deposit to failed and notifies the user. */
function deposit_mark_failed(PDO $p, string $orderId, ?string $reason = null, ?int $adminId = null): array {
  if (!preg_match('/^[A-Za-z0-9_-]{3,32}$/', $orderId)) {
    fail(404, 'not_found', 'Deposit order not found');
  }
  $s = $p->prepare('SELECT * FROM deposits WHERE order_id = ? FOR UPDATE');
  $s->execute([$orderId]);
  $dep = $s->fetch() ?: null;
  deposit_fail_guard($dep);

  $cleanReason = is_string($reason) ? substr(trim($reason), 0, 255) : '';
  $storedReason = $cleanReason !== '' ? $cleanReason : 'Marked failed by admin';
  $metaJson = json_encode([
    'adminAction' => 'failed',
    'adminId' => $adminId,
    'reason' => $storedReason,
    'at' => gmdate('c'),
  ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

  $p->prepare("UPDATE deposits SET status = 'failed', raw_callback = ? WHERE id = ?")
    ->execute([$metaJson, (int)$dep['id']]);

  $notifyBody = $cleanReason !== ''
    ? "Deposit $orderId was marked failed: $cleanReason"
    : "Deposit $orderId was marked failed by admin.";
  $p->prepare("INSERT INTO notifications (title, body, audience, user_id, created_by_admin_id) VALUES (?, ?, 'user', ?, ?)")
    ->execute(['Deposit ' . $orderId, substr($notifyBody, 0, 1000), (int)$dep['user_id'], $adminId]);

  $s2 = $p->prepare('SELECT * FROM deposits WHERE id = ?');
  $s2->execute([(int)$dep['id']]);
  return $s2->fetch();
}
