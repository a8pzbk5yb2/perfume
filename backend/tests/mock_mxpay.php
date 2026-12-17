<?php
declare(strict_types=1);
/** Local mock MxPay + ImgBB v1 server for PHP integration tests. */
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
header('Content-Type: application/json');

if ($path === '/1/upload') {
  if (($_GET['key'] ?? '') !== 'test_imgbb_key') {
    http_response_code(400);
    echo json_encode(['status_code' => 400, 'error' => ['message' => 'Invalid API v1 key.', 'code' => 100], 'status_txt' => 'Bad Request']);
    exit;
  }
  $f = $_FILES['image'] ?? null;
  if (!is_array($f) || empty($f['tmp_name']) || !is_file($f['tmp_name'])) {
    http_response_code(400);
    echo json_encode(['status_code' => 400, 'error' => ['message' => 'Empty upload source.', 'code' => 120], 'status_txt' => 'Bad Request']);
    exit;
  }
  $info = @getimagesize($f['tmp_name']);
  echo json_encode([
    'data' => [
      'id' => 'testImg123',
      'url_viewer' => 'https://ibb.co/testImg123',
      'url' => 'https://i.ibb.co/testImg123/product.png',
      'display_url' => 'https://i.ibb.co/testImg123/product.png',
      'delete_url' => 'https://ibb.co/testImg123/deleteHash',
      'width' => (string)($info[0] ?? 1),
      'height' => (string)($info[1] ?? 1),
      'size' => (int)($f['size'] ?? filesize($f['tmp_name'])),
    ],
    'success' => true,
    'status' => 200,
  ]);
  exit;
}

$apiKey = $_POST['api_key'] ?? '';
if ($apiKey !== 'test_mxpay_key') {
  echo json_encode(['status' => false, 'message' => 'Invalid API key']);
  exit;
}

if ($path === '/api/web') {
  $orderId = (string)($_POST['order_id'] ?? '');
  echo json_encode([
    'status' => true,
    'message' => 'Payment link created',
    'payment_link' => 'http://127.0.0.1:8788/checkout/' . $orderId,
    'orderNo' => 'MX' . substr($orderId, 3),
  ]);
  exit;
}

if ($path === '/api/payout') {
  $orderId = (string)($_POST['order_id'] ?? '');
  $ifsc = (string)($_POST['ifsc'] ?? '');
  if ($ifsc === 'FAIL0000000') {
    echo json_encode(['status' => false, 'message' => 'Simulated payout rejection']);
    exit;
  }
  echo json_encode([
    'status' => true,
    'message' => 'Payout initiated',
    'order_id' => $orderId,
    'bank_name' => $_POST['bank_name'] ?? '',
    'acc_number' => $_POST['account_number'] ?? '',
    'acc_name' => $_POST['account_name'] ?? '',
    'ifsc' => $ifsc,
  ]);
  exit;
}

http_response_code(404);
echo json_encode(['status' => false, 'message' => 'Not found']);

