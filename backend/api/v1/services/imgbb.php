<?php
declare(strict_types=1);
/** Server-side ImgBB API v1 upload client (keeps IMGBB_API_KEY out of client code). */

function imgbb_config(): array {
  $cfg = app_config()['imgbb'] ?? [];
  $key = trim((string)(getenv('IMGBB_API_KEY') ?: ($cfg['api_key'] ?? '')));
  $endpoint = trim((string)(getenv('IMGBB_ENDPOINT') ?: ($cfg['endpoint'] ?? 'https://api.imgbb.com/1/upload')));
  if ($key === '' || $key === 'CHANGE_ME') {
    fail(500, 'config_missing', 'ImgBB API key is not configured on the server (IMGBB_API_KEY).');
  }
  return ['key' => $key, 'endpoint' => $endpoint !== '' ? $endpoint : 'https://api.imgbb.com/1/upload'];
}

/**
 * Upload an image file to ImgBB API v1 using multipart/form-data.
 * Returns normalized ImgBB metadata fields.
 */
function imgbb_upload_image(string $filePath, string $mimeType, string $originalName): array {
  if (!function_exists('curl_init')) {
    fail(500, 'server_error', 'PHP cURL extension is required for image uploads');
  }
  ['key' => $key, 'endpoint' => $endpoint] = imgbb_config();
  $url = $endpoint . (str_contains($endpoint, '?') ? '&' : '?') . 'key=' . rawurlencode($key);

  $ch = curl_init($url);
  curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => ['image' => new CURLFile($filePath, $mimeType, $originalName)],
    CURLOPT_TIMEOUT => 60,
    CURLOPT_CONNECTTIMEOUT => 15,
  ]);
  $raw = curl_exec($ch);
  $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
  $err = curl_error($ch);
  curl_close($ch);

  if (!is_string($raw)) {
    throw new RuntimeException("ImgBB HTTP request failed: $err");
  }
  $json = json_decode($raw, true);
  if ($code < 200 || $code >= 300 || !is_array($json) || ($json['success'] ?? false) !== true || empty($json['data']['url'])) {
    $msg = is_array($json) ? (string)($json['error']['message'] ?? $json['status_txt'] ?? 'ImgBB upload failed') : 'ImgBB upload failed';
    fail(502, 'gateway_error', $msg);
  }

  $d = $json['data'];
  return [
    'url' => (string)$d['url'],
    'displayUrl' => (string)($d['display_url'] ?? $d['url']),
    'viewerUrl' => (string)($d['url_viewer'] ?? ''),
    'deleteUrl' => (string)($d['delete_url'] ?? ''),
    'width' => (int)($d['width'] ?? 0),
    'height' => (int)($d['height'] ?? 0),
    'size' => (int)($d['size'] ?? filesize($filePath)),
  ];
}

const IMGBB_MAX_BYTES = 33554432;
const IMGBB_ALLOWED_MIMES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/bmp'];

/**
 * Inspect an uploaded image file array (matching PHP $_FILES['image'] shape).
 * Pure validation helper so CLI unit tests can exercise every error case.
 */
function imgbb_inspect_upload(?array $file, string $defaultName = 'upload.png', int $maxBytes = IMGBB_MAX_BYTES): array {
  if (!is_array($file)) {
    return ['ok' => false, 'code' => 'validation', 'message' => 'Select an image file to upload', 'field' => 'Image file is required'];
  }

  $err = (int)($file['error'] ?? UPLOAD_ERR_NO_FILE);
  if ($err === UPLOAD_ERR_INI_SIZE || $err === UPLOAD_ERR_FORM_SIZE) {
    return ['ok' => false, 'code' => 'file_too_large', 'message' => 'Image must be 32 MB or smaller', 'field' => 'Image must be 32 MB or smaller'];
  }
  if ($err !== UPLOAD_ERR_OK) {
    return ['ok' => false, 'code' => 'upload_error', 'message' => 'Image upload failed before processing', 'field' => 'Could not read uploaded file'];
  }

  $tmp = (string)($file['tmp_name'] ?? '');
  $size = array_key_exists('size', $file) ? (int)$file['size'] : ($tmp !== '' && is_file($tmp) ? (int)filesize($tmp) : 0);
  if ($tmp === '' || !is_file($tmp) || $size <= 0) {
    return ['ok' => false, 'code' => 'validation', 'message' => 'Uploaded image is empty', 'field' => 'Uploaded image is empty'];
  }
  if ($size > $maxBytes) {
    return ['ok' => false, 'code' => 'file_too_large', 'message' => 'Image must be 32 MB or smaller', 'field' => 'Image must be 32 MB or smaller'];
  }

  $info = @getimagesize($tmp);
  $mime = is_array($info) ? (string)($info['mime'] ?? '') : '';
  if (!in_array($mime, IMGBB_ALLOWED_MIMES, true)) {
    return ['ok' => false, 'code' => 'invalid_type', 'message' => 'Only JPG, PNG, GIF, WebP or BMP images are supported', 'field' => 'Unsupported image type'];
  }

  $origName = basename((string)($file['name'] ?? ''));
  if ($origName === '' || $origName === '.' || $origName === '..') $origName = $defaultName;

  return ['ok' => true, 'tmp' => $tmp, 'mime' => $mime, 'name' => $origName, 'size' => $size];
}

/** Validate a PHP uploaded image file and upload it to ImgBB. */
function imgbb_validate_and_upload(?array $file, string $defaultName = 'upload.png', int $maxBytes = IMGBB_MAX_BYTES): array {
  $checked = imgbb_inspect_upload($file, $defaultName, $maxBytes);
  if (!$checked['ok']) {
    fail(422, $checked['code'], $checked['message'], ['image' => $checked['field']]);
  }
  return imgbb_upload_image($checked['tmp'], $checked['mime'], $checked['name']);
}


