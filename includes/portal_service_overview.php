<?php
declare(strict_types=1);

require_once __DIR__ . '/portal_module_access.php';
require_once __DIR__ . '/UnifiedLedgerService.php';
require_once __DIR__ . '/sales_online_order_storage.php';

/**
 * Normalize module keys so 'reservation', 'reservations', and 'services' map cleanly.
 */
function portalOverviewNormalizeModule(string $module): string {
    $m = strtolower(trim($module));
    if (in_array($m, ['reservation', 'reservations', 'services'], true)) {
        return 'reservations';
    }
    return $m;
}

function portalOverviewToday(): string {
    return (new DateTimeImmutable('now', new DateTimeZone('Europe/Oslo')))->format('Y-m-d');
}

function portalOverviewHasAccess(array $keys, string $module): bool {
    $norm = portalOverviewNormalizeModule($module);
    if ($norm === 'reservations') {
        return in_array('reservation', $keys, true) || in_array('reservations', $keys, true);
    }
    return in_array($norm, $keys, true);
}

function portalOverviewHasIsTestColumn(PDO $db): bool {
    static $cache = [];
    $key = spl_object_id($db);
    if (isset($cache[$key])) return $cache[$key];
    try {
        if ($db->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite') {
            $cols = $db->query('PRAGMA table_info(unified_ledger)')->fetchAll(PDO::FETCH_ASSOC);
            foreach ($cols as $c) {
                if (strcasecmp((string)($c['name'] ?? ''), 'is_test') === 0) {
                    return $cache[$key] = true;
                }
            }
            return $cache[$key] = false;
        }
        $q = $db->query("SHOW COLUMNS FROM unified_ledger LIKE 'is_test'");
        return $cache[$key] = (bool)$q->fetch(PDO::FETCH_ASSOC);
    } catch (Throwable) {
        return $cache[$key] = false;
    }
}

function portalOverviewLedgerTestSql(PDO $db, string $alias = 'ul'): string {
    return portalOverviewHasIsTestColumn($db)
        ? " AND COALESCE({$alias}.is_test, 0) = 0"
        : '';
}

function portalOverviewIsPaid(?string $status): bool {
    return in_array(strtolower(trim((string)$status)), ['paid', 'completed', 'betalt'], true);
}

function portalOverviewDayDiffInclusive(string $start, string $end): int {
    try {
        $s = new DateTimeImmutable($start);
        $e = new DateTimeImmutable($end);
        if ($e < $s) return 0;
        return (int)$s->diff($e)->days + 1;
    } catch (Throwable) {
        return 0;
    }
}

/**
 * Mark unique calendar days inside [$clampStart, $clampEnd] from date ranges.
 * Returns array of 'YYYY-MM-DD' => true.
 */
function portalOverviewCollectDays(array $ranges, string $clampStart, string $clampEnd): array {
    $days = [];
    try {
        $minD = new DateTimeImmutable($clampStart);
        $maxD = new DateTimeImmutable($clampEnd);
    } catch (Throwable) {
        return $days;
    }
    if ($maxD < $minD) return $days;
    foreach ($ranges as $r) {
        $rs = (string)($r['start_date'] ?? '');
        $re = (string)($r['end_date'] ?? $rs);
        if ($rs === '' || $re === '') continue;
        try {
            $cur = new DateTimeImmutable($rs);
            $end = new DateTimeImmutable($re);
        } catch (Throwable) {
            continue;
        }
        if ($end < $minD || $cur > $maxD) continue;
        if ($cur < $minD) $cur = $minD;
        if ($end > $maxD) $end = $maxD;
        $guard = 0;
        while ($cur <= $end && $guard < 1100) {
            $days[$cur->format('Y-m-d')] = true;
            $cur = $cur->modify('+1 day');
            $guard++;
        }
    }
    return $days;
}

function portalOverviewRental(PDO $db, string $company, string $objectId, string $today): array {
    $q = $db->prepare('SELECT id, object_name, category, rental_price, is_available FROM rental_objects WHERE id = ? AND company_id = ? LIMIT 1');
    $q->execute([$objectId, $company]);
    $obj = $q->fetch(PDO::FETCH_ASSOC);
    if (!$obj) {
        throw new InvalidArgumentException('Utleieobjektet ble ikke funnet i valgt bedrift.');
    }

    $q = $db->prepare("SELECT id, start_date, end_date, status, approved, payment_status, rental_fee, created_at
        FROM rental_schedule
        WHERE company_id = ? AND rental_object_id = ?
        ORDER BY start_date ASC, end_date ASC");
    $q->execute([$company, $objectId]);
    $rows = $q->fetchAll(PDO::FETCH_ASSOC);

    $approvedAll = [];
    $approvedUpcoming = [];
    $unavailableUpcoming = [];
    $pendingRequests = [];

    $unpaidApprovedIncome = 0.0;
    $unpaidApprovedCount = 0;
    $pendingUnpaidIncome = 0.0;
    $pendingCount = 0;

    foreach ($rows as $row) {
        $status = strtolower(trim((string)($row['status'] ?? '')));
        $approvedFlag = (int)($row['approved'] ?? 0) === 1;
        $start = substr((string)($row['start_date'] ?? ''), 0, 10);
        $end = substr((string)($row['end_date'] ?? $start), 0, 10);
        if ($start === '') continue;
        if ($end === '' || $end < $start) $end = $start;
        $fee = (float)($row['rental_fee'] ?? 0);
        $isPaid = portalOverviewIsPaid($row['payment_status'] ?? null);

        if ($status === 'unavailable') {
            if ($end >= $today) {
                $unavailableUpcoming[] = ['start_date' => $start, 'end_date' => $end];
            }
            continue;
        }
        if ($status === 'rejected' || $status === 'cancelled') {
            continue;
        }
        if ($status === 'pending' && !$approvedFlag) {
            $pendingCount++;
            if (!$isPaid) {
                $pendingUnpaidIncome += $fee;
            }
            $pendingRequests[] = [
                'start_date' => $start,
                'end_date' => $end,
                'fee' => $fee,
                'unpaid' => !$isPaid,
            ];
            continue;
        }
        if ($status === 'approved' || $approvedFlag) {
            $entry = [
                'start_date' => $start,
                'end_date' => $end,
                'fee' => $fee,
                'unpaid' => !$isPaid,
            ];
            $approvedAll[] = $entry;
            if ($end >= $today) {
                $approvedUpcoming[] = $entry;
                // Rental income rule: only count UNPAID planned rentals.
                if (!$isPaid) {
                    $unpaidApprovedIncome += $fee;
                    $unpaidApprovedCount++;
                }
            }
        }
    }

    $firstRentalDay = null;
    foreach ($approvedAll as $r) {
        if ($firstRentalDay === null || $r['start_date'] < $firstRentalDay) {
            $firstRentalDay = $r['start_date'];
        }
    }

    $nextRentalDay = null;
    $lastRentalDay = null;
    foreach ($approvedUpcoming as $r) {
        $effectiveStart = $r['start_date'] < $today ? $today : $r['start_date'];
        if ($nextRentalDay === null || $effectiveStart < $nextRentalDay) {
            $nextRentalDay = $effectiveStart;
        }
        if ($lastRentalDay === null || $r['end_date'] > $lastRentalDay) {
            $lastRentalDay = $r['end_date'];
        }
    }

    $periodStart = $today;
    $periodEnd = $lastRentalDay ?? (new DateTimeImmutable($today))->modify('+29 days')->format('Y-m-d');
    if ($periodEnd < $periodStart) $periodEnd = $periodStart;

    $reservedDayMap = portalOverviewCollectDays($approvedUpcoming, $periodStart, $periodEnd);
    $unavailableDayMap = portalOverviewCollectDays($unavailableUpcoming, $periodStart, $periodEnd);
    // Avoid double-counting a day that is both reserved and unavailable
    foreach (array_keys($reservedDayMap) as $d) {
        unset($unavailableDayMap[$d]);
    }

    $periodDays = portalOverviewDayDiffInclusive($periodStart, $periodEnd);
    $reservedDays = count($reservedDayMap);
    $unavailableDays = count($unavailableDayMap);
    $freeDays = max(0, $periodDays - $reservedDays - $unavailableDays);
    $utilizationPct = $periodDays > 0 ? round(($reservedDays / $periodDays) * 100, 1) : 0.0;

    // Build free gaps from today through last_rental_day (if there are upcoming bookings)
    $freeGaps = [];
    if ($lastRentalDay !== null && $lastRentalDay >= $today) {
        $busyMap = $reservedDayMap + $unavailableDayMap;
        $cur = new DateTimeImmutable($today);
        $endD = new DateTimeImmutable($lastRentalDay);
        $gapStart = null;
        $guard = 0;
        while ($cur <= $endD && $guard < 1100) {
            $key = $cur->format('Y-m-d');
            if (!isset($busyMap[$key])) {
                if ($gapStart === null) $gapStart = $key;
            } else {
                if ($gapStart !== null) {
                    $gapEnd = $cur->modify('-1 day')->format('Y-m-d');
                    $freeGaps[] = [
                        'start_date' => $gapStart,
                        'end_date' => $gapEnd,
                        'days' => portalOverviewDayDiffInclusive($gapStart, $gapEnd),
                    ];
                    $gapStart = null;
                }
            }
            $cur = $cur->modify('+1 day');
            $guard++;
        }
        if ($gapStart !== null) {
            $freeGaps[] = [
                'start_date' => $gapStart,
                'end_date' => $lastRentalDay,
                'days' => portalOverviewDayDiffInclusive($gapStart, $lastRentalDay),
            ];
        }
    }

    // Upcoming timeline entries (strictly no customer PII)
    $timeline = [];
    foreach ($approvedUpcoming as $r) {
        $timeline[] = [
            'kind' => 'rental',
            'start_date' => $r['start_date'],
            'end_date' => $r['end_date'],
            'days' => portalOverviewDayDiffInclusive($r['start_date'], $r['end_date']),
            'unpaid' => $r['unpaid'],
            'amount' => $r['unpaid'] ? round($r['fee'], 2) : null,
        ];
    }
    foreach ($unavailableUpcoming as $u) {
        $timeline[] = [
            'kind' => 'unavailable',
            'start_date' => $u['start_date'],
            'end_date' => $u['end_date'],
            'days' => portalOverviewDayDiffInclusive($u['start_date'], $u['end_date']),
            'unpaid' => false,
            'amount' => null,
        ];
    }
    usort($timeline, static fn($a, $b) => strcmp($a['start_date'], $b['start_date']) ?: strcmp($a['end_date'], $b['end_date']));

    return [
        'service' => [
            'id' => (string)$obj['id'],
            'name' => (string)$obj['object_name'],
            'category' => (string)($obj['category'] ?? ''),
            'price' => isset($obj['rental_price']) ? (float)$obj['rental_price'] : null,
        ],
        'pending_count' => $pendingCount,
        'tot' => [
            'reserved_days' => $reservedDays,
            'unavailable_days' => $unavailableDays,
            'free_days' => $freeDays,
            'period_days' => $periodDays,
            'period_start' => $periodStart,
            'period_end' => $periodEnd,
            'utilization_pct' => $utilizationPct,
            'unpaid_approved_income' => round($unpaidApprovedIncome, 2),
            'unpaid_approved_count' => $unpaidApprovedCount,
            'pending_request_income' => round($pendingUnpaidIncome, 2),
            'pending_request_count' => $pendingCount,
            'first_rental_day' => $firstRentalDay,
            'next_rental_day' => $nextRentalDay,
            'last_rental_day' => $lastRentalDay,
            'total_approved_bookings' => count($approvedAll),
            'upcoming_approved_bookings' => count($approvedUpcoming),
        ],
        'upcoming' => [
            'next_rental_day' => $nextRentalDay,
            'last_rental_day' => $lastRentalDay,
            'timeline' => array_slice($timeline, 0, 40),
            'free_gaps' => array_slice($freeGaps, 0, 20),
        ],
    ];
}

function portalOverviewMembership(PDO $db, string $company, string $planId, string $today): array {
    $q = $db->prepare('SELECT id, name, price, billing_cycle, is_active FROM membership_plans WHERE id = ? AND company_id = ? LIMIT 1');
    $q->execute([$planId, $company]);
    $plan = $q->fetch(PDO::FETCH_ASSOC);
    if (!$plan) {
        throw new InvalidArgumentException('Medlemskapsplanen ble ikke funnet i valgt bedrift.');
    }

    $planPrice = (float)($plan['price'] ?? 0);
    $dToday = new DateTimeImmutable($today);
    $currentYear = substr($today, 0, 4);
    $dYearStart = $currentYear . '-01-01';
    $dMinus30 = $dToday->modify('-30 days')->format('Y-m-d');
    $dPlus30 = $dToday->modify('+30 days')->format('Y-m-d');
    $dPlus60 = $dToday->modify('+60 days')->format('Y-m-d');
    $dPlus90 = $dToday->modify('+90 days')->format('Y-m-d');
    $dPlus365 = $dToday->modify('+364 days')->format('Y-m-d');
    $dHeatmapStart = $dToday->modify('-364 days')->format('Y-m-d');

    $q = $db->prepare("SELECT id, join_date, expiration_date, status, payment_status, cancellation_active, created_at
        FROM membership_members
        WHERE company_id = ? AND membership_plan_id = ?
          AND (cancellation_active IS NULL OR cancellation_active = 0)");
    $q->execute([$company, $planId]);
    $members = $q->fetchAll(PDO::FETCH_ASSOC);

    $activeCount = 0;
    $expiringSoon30 = 0;
    $expiredCount = 0;
    $newLast30 = 0;
    $newThisYear = 0;
    $latestSignupAt = null;
    $pendingMembers = 0;

    $win30 = 0;
    $win60 = 0;
    $win90 = 0;
    $upcomingHeatmap = [];
    $maxUpcomingExp = $dPlus365;
    $activeWithoutExpiry = 0;

    foreach ($members as $m) {
        $exp = substr((string)($m['expiration_date'] ?? ''), 0, 10);
        $join = substr((string)($m['join_date'] ?? $m['created_at'] ?? ''), 0, 10);
        $created = (string)($m['created_at'] ?? $m['join_date'] ?? '');
        $status = strtolower(trim((string)($m['status'] ?? '')));

        if ($status === 'pending') {
            $pendingMembers++;
        }

        if ($created !== '' && ($latestSignupAt === null || $created > $latestSignupAt)) {
            $latestSignupAt = $created;
        }
        if ($join !== '' && $join >= $dMinus30) {
            $newLast30++;
        }
        if ($join !== '' && $join >= $dYearStart && $join <= $today) {
            $newThisYear++;
        }

        if ($exp === '' || $exp >= $today) {
            $activeCount++;
            if ($exp === '') {
                $activeWithoutExpiry++;
            } else {
                $upcomingHeatmap[$exp] = ($upcomingHeatmap[$exp] ?? 0) + 1;
                if ($exp > $maxUpcomingExp) {
                    $maxUpcomingExp = $exp;
                }
            }
            if ($exp !== '' && $exp <= $dPlus90) {
                if ($exp <= $dPlus30) {
                    $expiringSoon30++;
                    $win30++;
                } elseif ($exp <= $dPlus60) {
                    $win60++;
                } else {
                    $win90++;
                }
            }
        } else {
            $expiredCount++;
        }
    }

    // Completed renewals for this plan
    $q = $db->prepare("SELECT mmr.id, mmr.membership_member_id, mmr.completed_at, mmr.created_at, mmr.expires_at, mmr.status, mmr.amount,
            mm.status AS member_status, mm.cancellation_active
        FROM membership_members_renew mmr
        INNER JOIN membership_members mm ON mm.id = mmr.membership_member_id AND mm.company_id = mmr.company_id
        WHERE mmr.company_id = ? AND mmr.membership_plan_id = ?");
    $q->execute([$company, $planId]);
    $renewals = $q->fetchAll(PDO::FETCH_ASSOC);

    $totalRenewals = 0;
    $uniqueRenewed = [];
    $renewalHeatmap = [];
    $latestRenewalAt = null;
    $pendingRenewals = 0;
    $nowTs = (new DateTimeImmutable('now', new DateTimeZone('Europe/Oslo')))->format('Y-m-d H:i:s');

    // First pass: collect completed renewals
    foreach ($renewals as $r) {
        $st = strtolower(trim((string)($r['status'] ?? '')));
        if ($st !== 'completed') continue;

        $totalRenewals++;
        $uniqueRenewed[(string)$r['membership_member_id']] = true;
        $ts = (string)($r['completed_at'] ?? $r['created_at'] ?? '');
        $day = substr($ts, 0, 10);
        if ($ts !== '' && ($latestRenewalAt === null || $ts > $latestRenewalAt)) {
            $latestRenewalAt = $ts;
        }
        if ($day !== '' && $day >= $dHeatmapStart && $day <= $today) {
            $renewalHeatmap[$day] = ($renewalHeatmap[$day] ?? 0) + 1;
        }
    }

    // Second pass: count only live, non-expired pending renewals for non-cancelled members without a completed renewal
    foreach ($renewals as $r) {
        $st = strtolower(trim((string)($r['status'] ?? '')));
        if (!in_array($st, ['pending', 'payment_pending'], true)) continue;
        if (!empty($r['cancellation_active']) || strtolower(trim((string)($r['member_status'] ?? ''))) === 'cancelled') continue;
        if (isset($uniqueRenewed[(string)$r['membership_member_id']])) continue;
        $expAt = trim((string)($r['expires_at'] ?? ''));
        if ($expAt !== '' && $expAt < $nowTs) continue;
        $pendingRenewals++;
    }

    ksort($renewalHeatmap);
    ksort($upcomingHeatmap);

    return [
        'service' => [
            'id' => (string)$plan['id'],
            'name' => (string)$plan['name'],
            'price' => $planPrice,
        ],
        'pending_count' => $pendingMembers + $pendingRenewals,
        'tot' => [
            'active_members' => $activeCount,
            'expiring_soon_30' => $expiringSoon30,
            'expired_members' => $expiredCount,
            'total_members' => count($members),
            'new_last_30_days' => $newLast30,
            'new_this_year' => $newThisYear,
            'current_year' => (int)$currentYear,
            'total_renewals' => $totalRenewals,
            'unique_renewed_members' => count($uniqueRenewed),
            'latest_signup_at' => $latestSignupAt,
            'latest_renewal_at' => $latestRenewalAt,
            'heatmap_start' => $dHeatmapStart,
            'heatmap_end' => $today,
            'renewal_heatmap' => (object)$renewalHeatmap,
        ],
        'upcoming' => [
            'heatmap_start' => $today,
            'heatmap_end' => $maxUpcomingExp,
            'upcoming_heatmap' => (object)$upcomingHeatmap,
            'active_total' => $activeCount,
            'active_without_expiry' => $activeWithoutExpiry,
            'windows' => [
                ['label' => 'Neste 30 dager', 'days' => 30, 'count' => $win30, 'expected_amount' => round($win30 * $planPrice, 2)],
                ['label' => '31–60 dager', 'days' => 60, 'count' => $win60, 'expected_amount' => round($win60 * $planPrice, 2)],
                ['label' => '61–90 dager', 'days' => 90, 'count' => $win90, 'expected_amount' => round($win90 * $planPrice, 2)],
            ],
            'total_upcoming_90' => $win30 + $win60 + $win90,
            'expected_amount_90' => round(($win30 + $win60 + $win90) * $planPrice, 2),
        ],
    ];
}

function portalOverviewEvent(PDO $db, string $company, string $eventId, string $today): array {
    $q = $db->prepare('SELECT id, title, start_date, end_date, start_time, end_time, ticket_price, max_attendees, is_active FROM events_eventdata WHERE id = ? AND company_id = ? LIMIT 1');
    $q->execute([$eventId, $company]);
    $ev = $q->fetch(PDO::FETCH_ASSOC);
    if (!$ev) {
        throw new InvalidArgumentException('Arrangementet ble ikke funnet i valgt bedrift.');
    }

    $testExcludeSql = portalOverviewHasIsTestColumn($db)
        ? " AND NOT EXISTS (
                SELECT 1 FROM unified_ledger ul
                WHERE ul.company_id = ?
                  AND ul.module_source = 'events'
                  AND COALESCE(ul.is_test, 0) = 1
                  AND (ul.source_id = ec.id OR (ec.registration_id IS NOT NULL AND ul.source_id = ec.registration_id))
            )"
        : '';

    $q = $db->prepare("SELECT
            COUNT(*) AS total_tickets,
            SUM(CASE WHEN ec.checked_in = 1 THEN 1 ELSE 0 END) AS checked_in_count,
            COALESCE(SUM(CASE WHEN LOWER(COALESCE(ec.payment_status, '')) IN ('paid', 'completed', 'betalt') THEN COALESCE(ec.ticket_price, 0) ELSE 0 END), 0) AS paid_income,
            COALESCE(SUM(COALESCE(ec.ticket_price, 0)), 0) AS projected_income,
            MAX(ec.created_at) AS latest_ticket_at
        FROM events_checkin ec
        LEFT JOIN event_registrations er ON er.id = ec.registration_id AND er.company_id = ?
        WHERE ec.event_id = ?
          AND LOWER(COALESCE(ec.payment_status, '')) NOT IN ('cancelled', 'canceled', 'refunded', 'failed')
          AND LOWER(COALESCE(er.approval_status, '')) NOT IN ('rejected', 'cancelled', 'canceled'){$testExcludeSql}");
    $checkinParams = [$company, $eventId];
    if ($testExcludeSql !== '') {
        $checkinParams[] = $company;
    }
    $q->execute($checkinParams);
    $checkin = $q->fetch(PDO::FETCH_ASSOC) ?: [];

    $q = $db->prepare("SELECT
            SUM(CASE WHEN approval_status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
            SUM(CASE WHEN approval_status = 'pending' THEN COALESCE(number_of_attendees, 1) ELSE 0 END) AS pending_attendees,
            MAX(created_at) AS latest_reg_at
        FROM event_registrations
        WHERE company_id = ? AND event_id = ?");
    $q->execute([$company, $eventId]);
    $regs = $q->fetch(PDO::FETCH_ASSOC) ?: [];

    $registered = (int)($checkin['total_tickets'] ?? 0);
    $checkedIn = (int)($checkin['checked_in_count'] ?? 0);
    $paidIncome = round((float)($checkin['paid_income'] ?? 0), 2);
    $projectedIncome = round((float)($checkin['projected_income'] ?? 0), 2);
    $pendingCount = (int)($regs['pending_count'] ?? 0);
    $capacity = isset($ev['max_attendees']) && (int)$ev['max_attendees'] > 0 ? (int)$ev['max_attendees'] : null;
    $fillPct = $capacity !== null ? min(100.0, round(($registered / $capacity) * 100, 1)) : null;
    $remaining = $capacity !== null ? max(0, $capacity - $registered) : null;

    $startDate = substr((string)($ev['start_date'] ?? ''), 0, 10);
    $endDate = substr((string)($ev['end_date'] ?? $startDate), 0, 10);
    $daysUntil = null;
    if ($startDate !== '') {
        try {
            $daysUntil = (int)(new DateTimeImmutable($today))->diff(new DateTimeImmutable($startDate))->format('%r%a');
        } catch (Throwable) {
            $daysUntil = null;
        }
    }

    $latest = max((string)($checkin['latest_ticket_at'] ?? ''), (string)($regs['latest_reg_at'] ?? '')) ?: null;

    return [
        'service' => [
            'id' => (string)$ev['id'],
            'name' => (string)$ev['title'],
            'price' => isset($ev['ticket_price']) ? (float)$ev['ticket_price'] : null,
        ],
        'pending_count' => $pendingCount,
        'tot' => [
            'registered_count' => $registered,
            'checked_in_count' => $checkedIn,
            'pending_count' => $pendingCount,
            'capacity' => $capacity,
            'fill_pct' => $fillPct,
            'paid_income' => $paidIncome,
            'projected_income' => $projectedIncome,
            'latest_signup_at' => $latest,
            'is_active' => (int)($ev['is_active'] ?? 1) === 1,
        ],
        'upcoming' => [
            'start_date' => $startDate ?: null,
            'end_date' => $endDate ?: null,
            'start_time' => $ev['start_time'] ?? null,
            'end_time' => $ev['end_time'] ?? null,
            'days_until' => $daysUntil,
            'remaining_spots' => $remaining,
            'capacity' => $capacity,
            'registered_count' => $registered,
            'checkin_ready' => $startDate !== '' && $startDate <= $today && ($endDate === '' || $endDate >= $today),
        ],
    ];
}

function portalOverviewReservation(PDO $db, string $company, string $serviceId, string $today): array {
    $q = $db->prepare('SELECT id, service_name, price, duration_minutes, is_active FROM reservation_services WHERE id = ? AND company_id = ? LIMIT 1');
    $q->execute([$serviceId, $company]);
    $svc = $q->fetch(PDO::FETCH_ASSOC);
    if (!$svc) {
        throw new InvalidArgumentException('Bestillingstjenesten ble ikke funnet i valgt bedrift.');
    }

    $price = (float)($svc['price'] ?? 0);
    $q = $db->prepare("SELECT booking_date, status, payment_status, created_at
        FROM service_bookings
        WHERE company_id = ? AND service_id = ?
        ORDER BY booking_date ASC");
    $q->execute([$company, $serviceId]);
    $rows = $q->fetchAll(PDO::FETCH_ASSOC);

    $completed = 0;
    $confirmed = 0;
    $pending = 0;
    $plannedRevenue = 0.0;
    $latestBookingAt = null;
    $monthly = [];
    $upcomingByDate = [];

    foreach ($rows as $r) {
        $st = strtolower(trim((string)($r['status'] ?? '')));
        if (in_array($st, ['cancelled', 'rejected', 'declined'], true)) continue;
        $bDate = substr((string)($r['booking_date'] ?? ''), 0, 10);
        $created = (string)($r['created_at'] ?? '');
        if ($created !== '' && ($latestBookingAt === null || $created > $latestBookingAt)) {
            $latestBookingAt = $created;
        }
        if ($st === 'completed') $completed++;
        elseif ($st === 'pending' || $st === 'waiting') $pending++;
        else $confirmed++;

        if ($bDate >= $today) {
            $plannedRevenue += $price;
            if (!isset($upcomingByDate[$bDate])) {
                $upcomingByDate[$bDate] = ['date' => $bDate, 'count' => 0, 'pending_count' => 0];
            }
            $upcomingByDate[$bDate]['count']++;
            if ($st === 'pending' || $st === 'waiting') {
                $upcomingByDate[$bDate]['pending_count']++;
            }
        }
        if ($bDate !== '') {
            $ym = substr($bDate, 0, 7);
            $monthly[$ym] = ($monthly[$ym] ?? 0) + 1;
        }
    }

    ksort($monthly);
    $periodBars = [];
    foreach (array_slice($monthly, -6, 6, true) as $ym => $cnt) {
        $periodBars[] = ['label' => $ym, 'value' => $cnt];
    }

    return [
        'service' => [
            'id' => (string)$svc['id'],
            'name' => (string)$svc['service_name'],
            'price' => $price,
        ],
        'pending_count' => $pending,
        'tot' => [
            'total_bookings' => $completed + $confirmed + $pending,
            'completed_count' => $completed,
            'confirmed_count' => $confirmed,
            'pending_count' => $pending,
            'planned_revenue' => round($plannedRevenue, 2),
            'latest_booking_at' => $latestBookingAt,
            'period_bars' => $periodBars,
        ],
        'upcoming' => [
            'days' => array_values(array_slice($upcomingByDate, 0, 20)),
            'total_upcoming' => array_sum(array_column($upcomingByDate, 'count')),
        ],
    ];
}

function portalOverviewSales(PDO $db, string $company, string $productId, string $today): array {
    $q = $db->prepare('SELECT id, name, selling_price, stock_quantity, visibility FROM sales_products WHERE id = ? AND company_id = ? LIMIT 1');
    $q->execute([$productId, $company]);
    $prod = $q->fetch(PDO::FETCH_ASSOC);
    if (!$prod) {
        throw new InvalidArgumentException('Salgsproduktet ble ikke funnet i valgt bedrift.');
    }

    $testFilter = portalOverviewHasIsTestColumn($db)
        ? " AND NOT EXISTS (SELECT 1 FROM unified_ledger ul WHERE ul.company_id = o.company_id AND ul.module_source = 'sales' AND ul.order_id = o.id AND COALESCE(ul.is_test, 0) = 1)"
        : '';

    $hasOnline = false;
    try {
        $hasOnline = salesOnlineStorageReady($db);
    } catch (Throwable) {
        $hasOnline = false;
    }
    $onlineJoin = $hasOnline
        ? " LEFT JOIN sales_online_order_details sod ON sod.order_id = o.id AND sod.company_id = o.company_id"
        : '';
    $fulfillmentCol = $hasOnline ? "COALESCE(sod.fulfillment_status, 'new')" : "'new'";

    $q = $db->prepare("SELECT o.id AS order_id, o.status, o.created_at, i.quantity, i.line_total, {$fulfillmentCol} AS fulfillment_status
        FROM sales_orders_items i
        INNER JOIN sales_orders o ON o.id = i.order_id
        {$onlineJoin}
        WHERE o.company_id = ? AND i.product_id = ?
          AND LOWER(COALESCE(o.status,'')) NOT IN ('cancelled','failed','declined'){$testFilter}
        ORDER BY o.created_at ASC");
    $q->execute([$company, $productId]);
    $rows = $q->fetchAll(PDO::FETCH_ASSOC);

    $orders = [];
    $unitsSold = 0;
    $revenue = 0.0;
    $shippedOrders = [];
    $unshippedOrders = [];
    $monthly = [];
    $latestOrderAt = null;

    foreach ($rows as $r) {
        $oid = (string)$r['order_id'];
        $orders[$oid] = true;
        $unitsSold += (int)($r['quantity'] ?? 0);
        $lineTotal = (float)($r['line_total'] ?? 0);
        $st = strtolower(trim((string)($r['status'] ?? '')));
        if (in_array($st, ['paid', 'completed'], true)) {
            $revenue += $lineTotal;
        }
        $fulf = strtolower(trim((string)($r['fulfillment_status'] ?? 'new')));
        if ($fulf === 'shipped' || $fulf === 'delivered') {
            $shippedOrders[$oid] = true;
        } else {
            $unshippedOrders[$oid] = true;
        }
        $created = (string)($r['created_at'] ?? '');
        if ($created !== '' && ($latestOrderAt === null || $created > $latestOrderAt)) {
            $latestOrderAt = $created;
        }
        $ym = substr($created, 0, 7);
        if ($ym !== '') {
            $monthly[$ym] = ($monthly[$ym] ?? 0.0) + $lineTotal;
        }
    }

    ksort($monthly);
    $periodBars = [];
    foreach (array_slice($monthly, -6, 6, true) as $ym => $val) {
        $periodBars[] = ['label' => $ym, 'value' => round($val, 2)];
    }

    $stock = isset($prod['stock_quantity']) ? (int)$prod['stock_quantity'] : null;

    return [
        'service' => [
            'id' => (string)$prod['id'],
            'name' => (string)$prod['name'],
            'price' => isset($prod['selling_price']) ? (float)$prod['selling_price'] : null,
        ],
        'pending_count' => count($unshippedOrders),
        'tot' => [
            'order_count' => count($orders),
            'units_sold' => $unitsSold,
            'revenue' => round($revenue, 2),
            'shipped_count' => count($shippedOrders),
            'unshipped_count' => count($unshippedOrders),
            'stock_quantity' => $stock,
            'latest_order_at' => $latestOrderAt,
            'period_bars' => $periodBars,
        ],
        'upcoming' => [
            'unshipped_count' => count($unshippedOrders),
            'stock_quantity' => $stock,
            'low_stock' => $stock !== null && $stock <= 5,
        ],
    ];
}

function portalServiceOverview(PDO $db, string $company, string $module, string $serviceId): array {
    $keys = portalModuleKeys($db, $company);
    $norm = portalOverviewNormalizeModule($module);
    if (!in_array($norm, ['rental', 'membership', 'events', 'reservations', 'sales'], true)) {
        throw new InvalidArgumentException('Ugyldig tjenestetype.');
    }
    if (!portalOverviewHasAccess($keys, $norm)) {
        throw new DomainException('Du har ikke tilgang til denne tjenestemodulen.');
    }
    if ($serviceId === '' || strlen($serviceId) > 100) {
        throw new InvalidArgumentException('Ugyldig tjeneste-ID.');
    }
    $today = portalOverviewToday();
    $payload = match ($norm) {
        'rental' => portalOverviewRental($db, $company, $serviceId, $today),
        'membership' => portalOverviewMembership($db, $company, $serviceId, $today),
        'events' => portalOverviewEvent($db, $company, $serviceId, $today),
        'reservations' => portalOverviewReservation($db, $company, $serviceId, $today),
        'sales' => portalOverviewSales($db, $company, $serviceId, $today),
    };
    return array_merge(['success' => true, 'today' => $today, 'module' => $norm], $payload);
}

/**
 * Cross-service visual summary scoped strictly to accessible modules.
 * Incompatible units (days, members, attendees, bookings, orders) stay in separate sections.
 */
function portalAllServicesOverview(PDO $db, string $company): array {
    $keys = portalModuleKeys($db, $company);
    $today = portalOverviewToday();
    $sections = [];

    if (portalOverviewHasAccess($keys, 'rental')) {
        $q = $db->prepare('SELECT id FROM rental_objects WHERE company_id = ? ORDER BY object_name ASC');
        $q->execute([$company]);
        $items = [];
        foreach ($q->fetchAll(PDO::FETCH_COLUMN) as $id) {
            $d = portalOverviewRental($db, $company, (string)$id, $today);
            $items[] = [
                'id' => $d['service']['id'],
                'name' => $d['service']['name'],
                'reserved_days' => $d['tot']['reserved_days'],
                'utilization_pct' => $d['tot']['utilization_pct'],
                'unpaid_planned_income' => $d['tot']['unpaid_approved_income'],
                'next_rental_day' => $d['tot']['next_rental_day'],
                'pending_count' => $d['pending_count'],
            ];
        }
        $sections['rental'] = ['label' => 'Utleie', 'unit' => 'reserverte dager', 'items' => $items];
    }

    if (portalOverviewHasAccess($keys, 'membership')) {
        $q = $db->prepare('SELECT id FROM membership_plans WHERE company_id = ? ORDER BY name ASC');
        $q->execute([$company]);
        $items = [];
        foreach ($q->fetchAll(PDO::FETCH_COLUMN) as $id) {
            $d = portalOverviewMembership($db, $company, (string)$id, $today);
            $items[] = [
                'id' => $d['service']['id'],
                'name' => $d['service']['name'],
                'active_members' => $d['tot']['active_members'],
                'total_renewals' => $d['tot']['total_renewals'],
                'upcoming_90' => $d['upcoming']['total_upcoming_90'],
                'pending_count' => $d['pending_count'],
            ];
        }
        $sections['membership'] = ['label' => 'Medlemskap', 'unit' => 'aktive medlemmer', 'items' => $items];
    }

    if (portalOverviewHasAccess($keys, 'events')) {
        $q = $db->prepare('SELECT id FROM events_eventdata WHERE company_id = ? ORDER BY COALESCE(start_date, created_at) DESC LIMIT 20');
        $q->execute([$company]);
        $items = [];
        foreach ($q->fetchAll(PDO::FETCH_COLUMN) as $id) {
            $d = portalOverviewEvent($db, $company, (string)$id, $today);
            $items[] = [
                'id' => $d['service']['id'],
                'name' => $d['service']['name'],
                'registered_count' => $d['tot']['registered_count'],
                'capacity' => $d['tot']['capacity'],
                'fill_pct' => $d['tot']['fill_pct'],
                'start_date' => $d['upcoming']['start_date'],
                'pending_count' => $d['pending_count'],
            ];
        }
        $sections['events'] = ['label' => 'Arrangementer', 'unit' => 'påmeldte', 'items' => $items];
    }

    if (portalOverviewHasAccess($keys, 'reservations')) {
        $q = $db->prepare('SELECT id FROM reservation_services WHERE company_id = ? ORDER BY service_name ASC');
        $q->execute([$company]);
        $items = [];
        foreach ($q->fetchAll(PDO::FETCH_COLUMN) as $id) {
            $d = portalOverviewReservation($db, $company, (string)$id, $today);
            $items[] = [
                'id' => $d['service']['id'],
                'name' => $d['service']['name'],
                'total_bookings' => $d['tot']['total_bookings'],
                'upcoming_count' => $d['upcoming']['total_upcoming'],
                'pending_count' => $d['pending_count'],
            ];
        }
        $sections['reservations'] = ['label' => 'Timebestilling', 'unit' => 'bestillinger', 'items' => $items];
    }

    if (portalOverviewHasAccess($keys, 'sales')) {
        $q = $db->prepare('SELECT id FROM sales_products WHERE company_id = ? ORDER BY name ASC LIMIT 25');
        $q->execute([$company]);
        $items = [];
        foreach ($q->fetchAll(PDO::FETCH_COLUMN) as $id) {
            $d = portalOverviewSales($db, $company, (string)$id, $today);
            $items[] = [
                'id' => $d['service']['id'],
                'name' => $d['service']['name'],
                'order_count' => $d['tot']['order_count'],
                'revenue' => $d['tot']['revenue'],
                'unshipped_count' => $d['tot']['unshipped_count'],
                'pending_count' => $d['pending_count'],
            ];
        }
        $sections['sales'] = ['label' => 'Salg', 'unit' => 'ordrer', 'items' => $items];
    }

    return [
        'success' => true,
        'today' => $today,
        'scope' => 'all',
        'sections' => $sections,
    ];
}
