<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;
require dirname(__DIR__).'/api/v1/services/downline.php';
function iso_utc(?string $v): ?string { return $v; }
function paise_to_inr(int $v): float { return $v/100; }
function check(bool $ok, string $label): void { if (!$ok) throw new RuntimeException($label); }
$now=strtotime('2026-11-29 09:32:00 UTC');
check(!referral_plan_active(null,$now),'No active purchased plan means inactive');
check(referral_plan_active('2026-11-30 09:32:00',$now),'Unexpired active purchased plan means active');
check(!referral_plan_active('2026-11-29 09:32:00',$now),'Plan becomes inactive exactly at expiry');
check(!referral_plan_active('2026-11-28 09:32:00',$now),'Expired active row cannot show an active referral');
$make=fn($id,$until=null,$deleted=null)=>['id'=>$id,'public_id'=>"U$id",'full_name'=>"Member $id",'country_code'=>'+91','mobile'=>'9000000000','active_until'=>$until,'deleted_at'=>$deleted,'created_at'=>'2026-11-28','invested'=>10000,'earned'=>1000,'reward_paise'=>0];
$children=[1=>[$make(2,'2026-11-30'),$make(3)],2=>[$make(4,null,'2026-11-28')],4=>[$make(5,'2026-11-30')],5=>[$make(1)]];
$out=downline_levels(1,fn($parents)=>array_merge(...array_map(fn($id)=>$children[$id]??[],$parents)),$now);
check(count($out['B'])===2 && $out['B'][0]['status']==='active' && $out['B'][1]['status']==='inactive','B counts active and inactive members using plans');
check($out['C']===[] && count($out['D'])===1,'Deleted members excluded without promoting their children');
check($out['D'][0]['id']==='U5','Grandchildren retain Level D');
$out=downline_levels(1,fn($parents)=>[$make(1),$make(2)],$now);
check(count($out['B'])===1 && $out['C']===[],'Self and cyclic duplicate edges do not inflate counts');
echo "8 downline rules passed\n";
