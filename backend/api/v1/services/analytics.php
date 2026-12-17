<?php
declare(strict_types=1);
/** IST (Asia/Kolkata) day-wise and monthly analytics series helpers for Admin dashboards and reports. */

require_once __DIR__ . '/ledger.php';

if (!defined('ANALYTICS_IST_OFFSET_MIN')) {
  define('ANALYTICS_IST_OFFSET_MIN', 330);

  function analytics_ist_tz(): DateTimeZone {
    return new DateTimeZone('Asia/Kolkata');
  }

  function analytics_utc_tz(): DateTimeZone {
    return new DateTimeZone('UTC');
  }

  /** Computes continuous IST calendar-day window and UTC query bounds `[startUtc, endUtc)`. */
  function analytics_daily_window_bounds(int $days = 365, ?DateTimeImmutable $now = null): array {
    $safeDays = max(1, min(366, $days));
    $ist = analytics_ist_tz();
    $utc = analytics_utc_tz();
    $todayIst = ($now ?? new DateTimeImmutable('now', $ist))->setTimezone($ist)->setTime(0, 0, 0);
    $startIst = $todayIst->modify('-' . ($safeDays - 1) . ' days');
    return [
      'days' => $safeDays,
      'startIst' => $startIst,
      'todayIst' => $todayIst,
      'startUtc' => $startIst->setTimezone($utc)->format('Y-m-d H:i:s'),
      'endUtc' => $todayIst->modify('+1 day')->setTimezone($utc)->format('Y-m-d H:i:s'),
    ];
  }

  /** Builds a zero-padded continuous daily series `[{m: 'YYYY-MM-DD', v: float|int}]` in IST. */
  function analytics_build_daily_series(
    array $dayValues,
    int $days = 365,
    ?DateTimeImmutable $now = null,
    bool $asRupees = false
  ): array {
    $bounds = analytics_daily_window_bounds($days, $now);
    $out = [];
    for ($i = 0; $i < $bounds['days']; $i++) {
      $d = $bounds['startIst']->modify("+$i days")->format('Y-m-d');
      $raw = max(0, (int)($dayValues[$d] ?? 0));
      $out[] = ['m' => $d, 'v' => $asRupees ? paise_to_inr($raw) : $raw];
    }
    return $out;
  }

  /** Builds continuous daily investment growth series with all-time running cumulative value in INR. */
  function analytics_build_daily_investment_series(
    array $dayBuckets,
    int $priorPaise = 0,
    int $days = 365,
    ?DateTimeImmutable $now = null
  ): array {
    $bounds = analytics_daily_window_bounds($days, $now);
    $runningPaise = max(0, $priorPaise);
    $out = [];
    for ($i = 0; $i < $bounds['days']; $i++) {
      $d = $bounds['startIst']->modify("+$i days")->format('Y-m-d');
      $b = $dayBuckets[$d] ?? ['count' => 0, 'paise' => 0];
      $count = max(0, (int)($b['count'] ?? 0));
      $dayPaise = max(0, (int)($b['paise'] ?? 0));
      $runningPaise += $dayPaise;
      $out[] = [
        'm' => $d,
        'count' => $count,
        'value' => paise_to_inr($dayPaise),
        'cum' => paise_to_inr($runningPaise),
      ];
    }
    return $out;
  }

  /** Builds continuous N-month IST series ending at the current IST calendar month. */
  function analytics_build_monthly_investment_series(
    array $monthBuckets,
    int $months = 12,
    ?DateTimeImmutable $now = null
  ): array {
    $safeMonths = max(1, min(36, $months));
    $ist = analytics_ist_tz();
    $curMonthStart = ($now ?? new DateTimeImmutable('now', $ist))
      ->setTimezone($ist)
      ->modify('first day of this month')
      ->setTime(0, 0, 0);
    $startMonth = $curMonthStart->modify('-' . ($safeMonths - 1) . ' months');
    $out = [];
    for ($i = 0; $i < $safeMonths; $i++) {
      $ym = $startMonth->modify("+$i months")->format('Y-m');
      $b = $monthBuckets[$ym] ?? ['count' => 0, 'paise' => 0];
      $out[] = [
        'm' => $ym,
        'count' => max(0, (int)($b['count'] ?? 0)),
        'value' => paise_to_inr(max(0, (int)($b['paise'] ?? 0))),
      ];
    }
    return $out;
  }

  /** Converts a UTC ISO-8601 timestamp into its Asia/Kolkata YYYY-MM month key. */
  function analytics_iso_to_ist_month(string $isoUtc): string {
    try {
      return (new DateTimeImmutable($isoUtc, analytics_utc_tz()))
        ->setTimezone(analytics_ist_tz())
        ->format('Y-m');
    } catch (Throwable) {
      return substr($isoUtc, 0, 7);
    }
  }

  /** Converts YYYY-MM-DD IST filter bounds into inclusive UTC SQL datetime bounds. */
  function analytics_ist_date_range_utc(?string $fromIst, ?string $toIst): array {
    $ist = analytics_ist_tz();
    $utc = analytics_utc_tz();
    $fromUtc = null;
    $toUtc = null;
    if (is_string($fromIst) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $fromIst)) {
      $fromUtc = (new DateTimeImmutable("$fromIst 00:00:00", $ist))->setTimezone($utc)->format('Y-m-d H:i:s');
    }
    if (is_string($toIst) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $toIst)) {
      $toUtc = (new DateTimeImmutable("$toIst 23:59:59", $ist))->setTimezone($utc)->format('Y-m-d H:i:s');
    }
    return ['fromUtc' => $fromUtc, 'toUtc' => $toUtc];
  }

  /** Queries day-wise IST Platform Revenue and User Growth series for Admin Overview. */
  function admin_overview_daily_series(PDO $p, int $days = 365, ?DateTimeImmutable $now = null): array {
    $bounds = analytics_daily_window_bounds($days, $now);
    $startUtc = $bounds['startUtc'];
    $endUtc = $bounds['endUtc'];

    $revSt = $p->prepare(
      "SELECT DATE_FORMAT(DATE_ADD(COALESCE(paid_at, created_at), INTERVAL 330 MINUTE), '%Y-%m-%d') AS d,
              COALESCE(SUM(amount_paise), 0) AS amt
       FROM deposits
       WHERE status = 'success'
         AND COALESCE(paid_at, created_at) >= ?
         AND COALESCE(paid_at, created_at) < ?
       GROUP BY d
       ORDER BY d ASC"
    );
    $revSt->execute([$startUtc, $endUtc]);
    $revMap = [];
    foreach ($revSt->fetchAll() as $r) {
      $revMap[(string)$r['d']] = (int)$r['amt'];
    }

    $ugSt = $p->prepare(
      "SELECT DATE_FORMAT(DATE_ADD(created_at, INTERVAL 330 MINUTE), '%Y-%m-%d') AS d,
              COUNT(*) AS c
       FROM users
       WHERE deleted_at IS NULL
         AND created_at >= ?
         AND created_at < ?
       GROUP BY d
       ORDER BY d ASC"
    );
    $ugSt->execute([$startUtc, $endUtc]);
    $ugMap = [];
    foreach ($ugSt->fetchAll() as $r) {
      $ugMap[(string)$r['d']] = (int)$r['c'];
    }

    return [
      'revenueSeries' => analytics_build_daily_series($revMap, $bounds['days'], $now, true),
      'userGrowthSeries' => analytics_build_daily_series($ugMap, $bounds['days'], $now, false),
    ];
  }

  /** Queries day-wise Investment Growth and continuous Monthly Statistics in IST. */
  function admin_investments_series(PDO $p, int $days = 365, int $months = 12, ?DateTimeImmutable $now = null): array {
    $bounds = analytics_daily_window_bounds($days, $now);
    $startUtc = $bounds['startUtc'];
    $endUtc = $bounds['endUtc'];

    $priorSt = $p->prepare('SELECT COALESCE(SUM(amount_paise), 0) FROM investments WHERE started_at < ?');
    $priorSt->execute([$startUtc]);
    $priorPaise = (int)$priorSt->fetchColumn();

    $dailySt = $p->prepare(
      "SELECT DATE_FORMAT(DATE_ADD(started_at, INTERVAL 330 MINUTE), '%Y-%m-%d') AS d,
              COUNT(*) AS c,
              COALESCE(SUM(amount_paise), 0) AS amt
       FROM investments
       WHERE started_at >= ? AND started_at < ?
       GROUP BY d
       ORDER BY d ASC"
    );
    $dailySt->execute([$startUtc, $endUtc]);
    $dayMap = [];
    foreach ($dailySt->fetchAll() as $r) {
      $dayMap[(string)$r['d']] = ['count' => (int)$r['c'], 'paise' => (int)$r['amt']];
    }

    $safeMonths = max(1, min(36, $months));
    $ist = analytics_ist_tz();
    $utc = analytics_utc_tz();
    $curMonthStart = ($now ?? new DateTimeImmutable('now', $ist))
      ->setTimezone($ist)
      ->modify('first day of this month')
      ->setTime(0, 0, 0);
    $mStartUtc = $curMonthStart->modify('-' . ($safeMonths - 1) . ' months')->setTimezone($utc)->format('Y-m-d H:i:s');
    $mEndUtc = $curMonthStart->modify('+1 month')->setTimezone($utc)->format('Y-m-d H:i:s');

    $monthlySt = $p->prepare(
      "SELECT DATE_FORMAT(DATE_ADD(started_at, INTERVAL 330 MINUTE), '%Y-%m') AS ym,
              COUNT(*) AS c,
              COALESCE(SUM(amount_paise), 0) AS amt
       FROM investments
       WHERE started_at >= ? AND started_at < ?
       GROUP BY ym
       ORDER BY ym ASC"
    );
    $monthlySt->execute([$mStartUtc, $mEndUtc]);
    $monthMap = [];
    foreach ($monthlySt->fetchAll() as $r) {
      $monthMap[(string)$r['ym']] = ['count' => (int)$r['c'], 'paise' => (int)$r['amt']];
    }

    return [
      'daily' => analytics_build_daily_investment_series($dayMap, $priorPaise, $bounds['days'], $now),
      'monthly' => analytics_build_monthly_investment_series($monthMap, $safeMonths, $now),
    ];
  }
}

