<?php
declare(strict_types=1);

function withdrawal_stats(PDO $p, string $where = '1=1', array $params = []): array {
  $s = $p->prepare("SELECT w.status,COUNT(*) AS count,COALESCE(SUM(w.amount_paise),0) AS requested,COALESCE(SUM(CASE WHEN w.status='SUCCESS' THEN w.net_paise ELSE 0 END),0) AS paid,COALESCE(SUM(w.earned_fee_paise),0) AS fees,COALESCE(SUM(w.refunded_paise),0) AS refunded FROM withdrawals w JOIN users u ON u.id=w.user_id WHERE $where GROUP BY w.status");
  $s->execute($params);
  $counts = array_fill_keys(WITHDRAWAL_STATUSES,0);
  $totals = ['requests'=>0,'requestedAmount'=>0,'successfulBankPayouts'=>0,'feesEarned'=>0,'amountRefunded'=>0];
  foreach ($s->fetchAll() as $r) {
    $counts[$r['status']] = (int)$r['count'];
    $totals['requests'] += (int)$r['count'];
    $totals['requestedAmount'] += paise_to_inr((int)$r['requested']);
    $totals['successfulBankPayouts'] += paise_to_inr((int)$r['paid']);
    $totals['feesEarned'] += paise_to_inr((int)$r['fees']);
    $totals['amountRefunded'] += paise_to_inr((int)$r['refunded']);
  }
  foreach (['pending'=>'PENDING_ADMIN_APPROVAL','processing'=>'PROCESSING','success'=>'SUCCESS','rejected'=>'REJECTED','failed'=>'FAILED'] as $old=>$new) $counts[$old]=$counts[$new];
  return ['counts'=>$counts,'totals'=>$totals];
}

function admin_withdrawal_dashboard(): never {
  require_admin('viewer');
  $v = new V($_GET);
  $q = $v->optStr('q',100) ?? '';
  $status = $v->optStr('status',32) ?? 'all';
  $from = $v->optStr('from',10,'/^\d{4}-\d{2}-\d{2}$/','Invalid date') ?? '';
  $to = $v->optStr('to',10,'/^\d{4}-\d{2}-\d{2}$/','Invalid date') ?? '';
  if ($status!=='all' && !in_array($status,WITHDRAWAL_STATUSES,true)) $v->error('status','Invalid withdrawal status');
  if ($from!=='' && $to!=='' && $from>$to) $v->error('to','End date must follow start date');
  $v->done();
  $where = ['1=1']; $params = [];
  if ($q!=='') { $where[]='(w.order_id LIKE ? OR u.public_id LIKE ? OR u.full_name LIKE ?)'; $like=like_esc($q); array_push($params,$like,$like,$like); }
  if ($status!=='all') { $where[]='w.status=?'; $params[]=$status; }
  if ($from!=='') { $where[]='w.created_at>=?'; $params[]=$from.' 00:00:00'; }
  if ($to!=='') { $where[]='w.created_at<=?'; $params[]=$to.' 23:59:59'; }
  $p = db(); $sql=implode(' AND ',$where);
  $page = max(1,min(100000,(int)($_GET['page'] ?? 1))); $perPage=50; $offset=($page-1)*$perPage;
  $s=$p->prepare("SELECT w.*,u.public_id AS user_public_id,u.full_name AS user_name FROM withdrawals w JOIN users u ON u.id=w.user_id WHERE $sql ORDER BY w.id DESC LIMIT $perPage OFFSET $offset");
  $s->execute($params);
  $items=array_map(fn($r)=>withdrawal_out($r, true)+['userId'=>$r['user_public_id'],'userName'=>$r['user_name']],$s->fetchAll());
  $ready=true; $message='';
  try { withdrawal_gateway_ready(); } catch (ApiError $e) { $ready=false; $message=$e->getMessage(); }
  ok(['items'=>$items,'page'=>$page,'perPage'=>$perPage,'payoutReady'=>$ready,'payoutMessage'=>$message,'settings'=>withdrawal_settings($p)]+withdrawal_stats($p,$sql,$params));
}

function admin_withdrawal_detail(string $order): never {
  require_admin('viewer');
  $w=withdrawal_row(db(),$order);
  $s=db()->prepare('SELECT public_id,full_name FROM users WHERE id=?'); $s->execute([(int)$w['user_id']]); $user=$s->fetch();
  ok(['withdrawal'=>withdrawal_out($w, true)+['userId'=>$user['public_id'],'userName'=>$user['full_name']],'timeline'=>withdrawal_timeline(db(),(int)$w['id'], true)]);
}

function admin_withdrawal_settings_get(): never {
  require_admin('viewer');
  ok(['settings'=>withdrawal_settings(db()),'totals'=>withdrawal_stats(db())['totals']]);
}

function admin_withdrawal_settings_update(): never {
  $a=require_admin('admin'); $b=body(); $v=new V($b);
  if (array_key_exists('withdrawalsEnabled', $b) && !is_bool($b['withdrawalsEnabled'])) $v->error('withdrawalsEnabled','Choose whether withdrawals are enabled');
  if (!is_bool($b['feeEnabled'] ?? null)) $v->error('feeEnabled','Choose whether fees are enabled');
  $bps=$v->int('feeBasisPoints',0,9999);
  $min=withdrawal_amount($b['minimum'] ?? null); $max=withdrawal_amount($b['maximum'] ?? null);
  if ($min<100 || $max<$min || $max>50000000) $v->error('maximum','Minimum must be at least ₹1; maximum must be at least minimum and at most ₹500,000');
  $v->done();
  tx(function(PDO $p) use($a,$b,$bps,$min,$max) {
    $cur=withdrawal_settings($p,true);
    $enabled=array_key_exists('withdrawalsEnabled', $b) ? (bool)$b['withdrawalsEnabled'] : (bool)($cur['withdrawalsEnabled'] ?? true);
    $s=$p->prepare('INSERT INTO platform_settings (setting_key,setting_value,updated_by_admin_id) VALUES (?,?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value),updated_by_admin_id=VALUES(updated_by_admin_id)');
    foreach (['withdrawal_enabled'=>$enabled?'1':'0','withdrawal_fee_enabled'=>$b['feeEnabled']?'1':'0','withdrawal_fee_basis_points'=>(string)$bps,'withdrawal_min_paise'=>(string)$min,'withdrawal_max_paise'=>(string)$max] as $key=>$val) $s->execute([$key,$val,(int)$a['id']]);
    admin_log($a,'withdrawal_settings','platform_settings',null,['withdrawalsEnabled'=>$enabled,'feeEnabled'=>$b['feeEnabled'],'feeBasisPoints'=>$bps,'minimumPaise'=>$min,'maximumPaise'=>$max]);
  });
  admin_withdrawal_settings_get();
}

function admin_withdrawal_reconcile(string $order): never {
  $a=require_admin('admin');
  $w=withdrawal_reconcile($order);
  admin_log($a,'withdrawal_status_check','withdrawal',$order,['status'=>$w['status']]);
  ok(['withdrawal'=>withdrawal_out($w, true)]);
}