<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(403); exit; }
require dirname(__DIR__).'/api/v1/config/app.php';
require dirname(__DIR__).'/api/v1/config/database.php';
foreach (['response','jwt','crypto'] as $file) require dirname(__DIR__)."/api/v1/helpers/$file.php";
require dirname(__DIR__).'/api/v1/services/withdrawals.php';
$count=0;
foreach (['bank_accounts','withdrawals'] as $table) {
  $ids=db()->query("SELECT id FROM $table")->fetchAll(PDO::FETCH_COLUMN);
  foreach ($ids as $id) {
    tx(function(PDO $p) use($table,$id,&$count) {
      $s=$p->prepare("SELECT * FROM $table WHERE id=? FOR UPDATE"); $s->execute([$id]); $row=$s->fetch();
      if (!$row) return;
      $updates=[]; $values=[];
      foreach (['bank_name','account_number','account_name','ifsc'] as $field) {
        if (str_starts_with($row[$field],'enc:v1:')) continue;
        $updates[]="$field=?"; $values[]=secret_encrypt($row[$field],'bank:'.$row['user_id'].':'.$field);
      }
      if ($updates) { $values[]=$id; $p->prepare("UPDATE $table SET ".implode(',',$updates).' WHERE id=?')->execute($values); $count++; }
    });
  }
}
echo "Encrypted $count bank snapshots; keep the server encryption key stable and backed up.\n";