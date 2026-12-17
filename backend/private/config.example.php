<?php
// Copy to config.php OUTSIDE public_html in a folder named powerbank_private next to public_html.
return [
  'db' => ['host' => 'localhost', 'port' => 3306, 'name' => 'u000_powerbank', 'user' => 'u000_pbapi', 'pass' => 'CHANGE_ME'],
  'jwt_secret' => 'CHANGE_ME_64_RANDOM_CHARS',      // php -r "echo bin2hex(random_bytes(32));"
  // Optional dedicated AES-256 key for Admin Settings secrets; if omitted, derived via HKDF from jwt_secret.
  // 'encryption_key' => 'CHANGE_ME_OPTIONAL_64_RANDOM_CHARS',
  'allowed_origins' => ['https://app.yourdomain.com'],
  // Leave '' when using the app's same-site /api/public/v1 proxy; set '.yourdomain.com' only for direct cross-subdomain cookies.
  'cookie_domain' => '',
  // provider: 'log' (test mode, codes go to storage/logs/otp-*.log) or 'blacksms'
  'sms' => ['provider' => 'log', 'blacksms' => ['api_key' => 'CHANGE_ME', 'sender_id' => 'YOUR_SENDER_ID', 'route' => 1]],
  // MxPay payment collection & payouts (https://docs.mxpay.one/)
  'mxpay' => [
    'api_key' => 'CHANGE_ME',
    'chid' => 'CHANGE_ME',
    'base_url' => 'https://mxpay.one',
    'webhook_token' => 'CHANGE_ME_RANDOM_HEX', // php -r "echo bin2hex(random_bytes(24));"
    'public_base_url' => 'https://yourdomain.com/api/v1',
    'app_url' => 'https://app.yourdomain.com',
    'allowed_ips' => [],
    // Payout credentials are read ONLY from MXPAY_API_KEY and MXPAY_PAYOUT_CALLBACK_SECRET environment variables.
    // Do not enable until MXPay confirms authentication and final-status/status-query contract.
    'payout_verification_confirmed' => false,
    'payout_callback_auth' => '', // provider-confirmed 'hmac_sha256' or 'callback_token' (MXPay POSTs form data to passed callback URL)
    'payout_callback_url' => 'https://app.yourdomain.com/api/public/v1/mxpay/callback',
    'payout_status_path' => '', // leave '' when provider has no status-check API; reconcile will fail closed safely
    'payout_success_values' => ['success'], // MXPay sends lowercase 'success' / 'failed' with payamount + tradeId
    'payout_failure_values' => ['failed'],
    'payout_processing_values' => ['PROCESSING'],
    'payout_debug_log' => false, // Temporary diagnostic: logs sanitized callback payload to storage/logs/mxpay-payout-callback.txt
  ],
  // ImgBB API v1 image hosting (or set IMGBB_API_KEY server environment variable)
  'imgbb' => [
    'api_key' => 'CHANGE_ME',
    'endpoint' => 'https://api.imgbb.com/1/upload',
  ],
  'debug' => false,
];

