<?php
declare(strict_types=1);

/** Derive a 32-byte AES-256 key from config or fallback deterministically from jwt_secret. */
function settings_encryption_key(): string {
  $cfg = app_config();
  $explicit = trim((string)(getenv('PB_SETTINGS_KEY') ?: ($cfg['encryption_key'] ?? '')));
  if ($explicit !== '' && $explicit !== 'CHANGE_ME_64_RANDOM_CHARS') {
    return hash('sha256', $explicit, true);
  }
  $jwt = trim((string)($cfg['jwt_secret'] ?? ''));
  if ($jwt === '' || $jwt === 'CHANGE_ME_64_RANDOM_CHARS') {
    fail(500, 'encryption_unconfigured', 'Server encryption key is not configured.');
  }
  return hash_hkdf('sha256', $jwt, 32, 'fruitgo-platform-settings-v1');
}

/** Encrypts sensitive setting values using AES-256-GCM with AAD context binding. */
function secret_encrypt(string $plaintext, string $context = ''): string {
  if (!function_exists('openssl_encrypt')) {
    fail(500, 'encryption_unavailable', 'OpenSSL extension is required on the server.');
  }
  $iv = random_bytes(12);
  $tag = '';
  $cipher = openssl_encrypt($plaintext, 'aes-256-gcm', settings_encryption_key(), OPENSSL_RAW_DATA, $iv, $tag, $context, 16);
  if (!is_string($cipher) || strlen($tag) !== 16) {
    fail(500, 'encryption_failed', 'Could not encrypt secret setting.');
  }
  return 'enc:v1:' . b64u($iv) . ':' . b64u($tag) . ':' . b64u($cipher);
}

/** Decrypts an AES-256-GCM value previously produced by secret_encrypt(). */
function secret_decrypt(string $stored, string $context = ''): string {
  if (!str_starts_with($stored, 'enc:v1:')) {
    throw new RuntimeException('Encrypted secret has invalid format');
  }
  $parts = explode(':', $stored, 5);
  if (count($parts) !== 5) {
    throw new RuntimeException('Encrypted secret payload is malformed');
  }
  $iv = b64u_dec($parts[2]);
  $tag = b64u_dec($parts[3]);
  $cipher = b64u_dec($parts[4]);
  if (!is_string($iv) || strlen($iv) !== 12 || !is_string($tag) || strlen($tag) !== 16 || !is_string($cipher)) {
    throw new RuntimeException('Encrypted secret encoding is invalid');
  }
  $plain = openssl_decrypt($cipher, 'aes-256-gcm', settings_encryption_key(), OPENSSL_RAW_DATA, $iv, $tag, $context);
  if (!is_string($plain)) {
    throw new RuntimeException('Encrypted secret failed authentication');
  }
  return $plain;
}

function secret_mask(string $plaintext): string {
  $len = strlen($plaintext);
  if ($len <= 6) return str_repeat('•', max(4, $len));
  return '••••' . substr($plaintext, -4);
}

