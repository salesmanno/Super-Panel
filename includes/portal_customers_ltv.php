<?php
declare(strict_types=1);

require_once __DIR__ . '/tenant_customer_contacts.php';

/**
 * Customer LTV, overview search, customer card, and email resend service
 * for the Om oss preview centerpiece and Super customer modals.
 */

function portalCustomersModuleLabel(string $module): string {
    $key = strtolower(trim($module));
    return match ($key) {
        'events' => 'Arrangementer',
        'membership' => 'Medlemskap',
        'rental' => 'Utleie',
        'sales' => 'Salgsvarer',
        'reservation', 'reservations', 'services' => 'Timebestilling',
        'economy', 'invoice', 'invoices' => 'Økonomi / faktura',
        'email', 'webmail' => 'E-post',
        default => $module !== '' ? ucfirst($module) : 'Annet',
    };
}

function portalCustomersNormalizeModuleKey(string $module): string {
    $key = strtolower(trim($module));
    return match ($key) {
        'reservation', 'services' => 'reservations',
        'invoice', 'invoices' => 'economy',
        'webmail' => 'email',
        default => $key,
    };
}

function portalCustomersNormalizePaymentMethod(?string $raw): ?string {
    $val = mb_strtolower(trim((string)$raw), 'UTF-8');
    if ($val === '') {
        return null;
    }
    return match ($val) {
        'cash', 'kontant', 'pay_on_arrival', 'oppmote', 'oppmøte', 'betaling ved oppmøte', 'on_arrival' => 'cash',
        'vipps' => 'vipps',
        'stripe', 'kort', 'card' => 'stripe',
        'paypal' => 'paypal',
        'klarna' => 'klarna',
        'bank', 'bank_transfer', 'bankoverføring', 'bankoverforing' => 'bank',
        'faktura', 'invoice' => 'faktura',
        default => $val,
    };
}

/**
 * Expand canonical payment method keys to all raw values that may appear in unified_ledger.payment_method.
 *
 * @param string[] $methods
 * @return string[]
 */
function portalCustomersExpandPaymentMethods(array $methods): array {
    $map = [
        'cash' => ['cash', 'kontant', 'pay_on_arrival', 'oppmote', 'oppmøte', 'on_arrival'],
        'vipps' => ['vipps'],
        'stripe' => ['stripe', 'kort', 'card'],
        'paypal' => ['paypal'],
        'klarna' => ['klarna'],
        'bank' => ['bank', 'bank_transfer', 'bankoverføring', 'bankoverforing'],
        'faktura' => ['faktura', 'invoice'],
    ];
    $out = [];
    foreach ($methods as $m) {
        $norm = portalCustomersNormalizePaymentMethod(is_string($m) ? $m : '');
        if ($norm === null) {
            continue;
        }
        foreach ($map[$norm] ?? [$norm] as $alias) {
            $out[$alias] = true;
        }
    }
    return array_keys($out);
}

/**
 * Build optional date_from / date_to / payment_methods filter SQL + params for unified_ledger alias `l`.
 *
 * @param array{date_from?:string,date_to?:string,payment_methods?:array<int,string>} $filters
 * @return array{0: string, 1: array<int, string>}
 */
function portalCustomersFilterClause(array $filters, string $alias = 'l'): array {
    $sql = '';
    $params = [];
    $dateFrom = trim((string)($filters['date_from'] ?? ''));
    if ($dateFrom !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateFrom)) {
        $sql .= " AND COALESCE({$alias}.transaction_date, {$alias}.created_at) >= ?";
        $params[] = $dateFrom . ' 00:00:00';
    }
    $dateTo = trim((string)($filters['date_to'] ?? ''));
    if ($dateTo !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateTo)) {
        $sql .= " AND COALESCE({$alias}.transaction_date, {$alias}.created_at) <= ?";
        $params[] = $dateTo . ' 23:59:59';
    }
    if (isset($filters['payment_methods']) && is_array($filters['payment_methods']) && count($filters['payment_methods']) > 0) {
        $expanded = portalCustomersExpandPaymentMethods($filters['payment_methods']);
        if ($expanded !== []) {
            $marks = implode(',', array_fill(0, count($expanded), '?'));
            $sql .= " AND LOWER(COALESCE({$alias}.payment_method, '')) IN ({$marks})";
            $params = array_merge($params, $expanded);
        }
    }
    return [$sql, $params];
}

/**
 * Collect the company's configured active payment methods plus any methods observed in paid ledger rows.
 *
 * @param string[] $moduleKeys
 * @return string[]
 */
function portalCustomersAvailablePaymentMethods(PDO $db, string $companyId, array $moduleKeys): array {
    $methods = [];
    try {
        require_once __DIR__ . '/active_payment_methods.php';
        foreach (activePaymentMethods($db, $companyId) as $m) {
            $norm = portalCustomersNormalizePaymentMethod($m['method_type'] ?? null);
            if ($norm !== null) {
                $methods[$norm] = true;
            }
        }
    } catch (Throwable $ignored) {
        // Minimal test schemas without economy_configuration_data still work via ledger methods below.
    }

    $allowedSources = portalCustomersAllowedLedgerSources($moduleKeys);
    [$scopeSql, $scopeParams, $blocked] = portalCustomersLedgerScopeClause($allowedSources, 'l');
    if (!$blocked) {
        $paidSql = portalCustomersPaidLedgerPredicate('l', portalCustomersLedgerHasIsTest($db));
        $stmt = $db->prepare("
            SELECT DISTINCT l.payment_method
            FROM unified_ledger l
            WHERE l.company_id = ?
              AND l.customer_id IS NOT NULL
              AND l.customer_id <> ''
              AND l.payment_method IS NOT NULL
              AND TRIM(l.payment_method) <> ''
              AND {$paidSql}
              {$scopeSql}
        ");
        $stmt->execute(array_merge([$companyId], $scopeParams));
        foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) as $raw) {
            $norm = portalCustomersNormalizePaymentMethod((string)$raw);
            if ($norm !== null) {
                $methods[$norm] = true;
            }
        }
    }

    return array_keys($methods);
}

/**
 * Resolve which unified_ledger.module_source values this admin may inspect.
 * Returns null if the admin has economy access (full company ledger access),
 * or a list of allowed lowercase module_source values (possibly empty).
 *
 * @param string[] $moduleKeys
 * @return string[]|null
 */
function portalCustomersAllowedLedgerSources(array $moduleKeys): ?array {
    $norm = array_values(array_unique(array_map('strtolower', $moduleKeys)));
    if (in_array('economy', $norm, true)) {
        return null;
    }
    $allowed = [];
    if (in_array('events', $norm, true)) {
        $allowed[] = 'events';
    }
    if (in_array('membership', $norm, true)) {
        $allowed[] = 'membership';
    }
    if (in_array('rental', $norm, true)) {
        $allowed[] = 'rental';
    }
    if (in_array('sales', $norm, true)) {
        $allowed[] = 'sales';
    }
    if (in_array('reservation', $norm, true) || in_array('reservations', $norm, true)) {
        $allowed[] = 'reservation';
        $allowed[] = 'reservations';
        $allowed[] = 'services';
    }
    return array_values(array_unique($allowed));
}

function portalCustomersHasMembershipAccess(array $moduleKeys): bool {
    $norm = array_map('strtolower', $moduleKeys);
    return in_array('membership', $norm, true);
}

function portalCustomersHasEmailAccess(array $moduleKeys): bool {
    $norm = array_map('strtolower', $moduleKeys);
    return in_array('email', $norm, true) || in_array('webmail', $norm, true);
}

/**
 * Check if unified_ledger has the is_test column (cached per PDO instance).
 */
function portalCustomersLedgerHasIsTest(PDO $db): bool {
    static $cache = [];
    $key = spl_object_id($db);
    if (!array_key_exists($key, $cache)) {
        $cache[$key] = portalCustomersTableHasColumn($db, 'unified_ledger', 'is_test');
    }
    return $cache[$key];
}

/**
 * Confirmed/paid customer spend condition for unified_ledger alias `l`.
 * Excludes expenses, refunds, test transactions, and pending/unpaid/declined/draft/cancelled rows.
 */
function portalCustomersPaidLedgerPredicate(string $alias = 'l', bool $excludeTest = true): string {
    $testSql = $excludeTest ? " AND COALESCE({$alias}.is_test, 0) = 0" : '';
    return "({$alias}.transaction_type IS NULL OR LOWER({$alias}.transaction_type) = 'income')"
        . " AND LOWER(COALESCE({$alias}.payment_status, '')) IN ('completed', 'paid')"
        . " AND LOWER(COALESCE({$alias}.status, 'active')) NOT IN ('cancelled', 'canceled', 'refunded', 'void', 'deleted', 'inactive', 'duplicate')"
        . $testSql
        . " AND COALESCE({$alias}.selling_price, 0) > 0";
}

/**
 * Build optional module_source IN (...) clause + params for unified_ledger.
 *
 * @param string[]|null $allowedSources
 * @return array{0: string, 1: array<int, string>, 2: bool} [sqlFragment, params, blockedAll]
 */
function portalCustomersLedgerScopeClause(?array $allowedSources, string $alias = 'l'): array {
    if ($allowedSources === null) {
        return ['', [], false];
    }
    if ($allowedSources === []) {
        return [' AND 1 = 0', [], true];
    }
    $marks = implode(',', array_fill(0, count($allowedSources), '?'));
    return [" AND LOWER(COALESCE({$alias}.module_source, '')) IN ({$marks})", $allowedSources, false];
}

function portalCustomersFormatShortDate(?string $raw, ?int $nowTs = null): ?string {
    if ($raw === null || trim($raw) === '') {
        return null;
    }
    $ts = strtotime($raw);
    if ($ts === false) {
        return null;
    }
    $months = [
        1 => 'jan', 2 => 'feb', 3 => 'mar', 4 => 'apr',
        5 => 'mai', 6 => 'jun', 7 => 'jul', 8 => 'aug',
        9 => 'sep', 10 => 'okt', 11 => 'nov', 12 => 'des',
    ];
    $day = (int)date('j', $ts);
    $month = $months[(int)date('n', $ts)] ?? date('M', $ts);
    $year = (int)date('Y', $ts);
    $currentYear = (int)date('Y', $nowTs ?? time());
    if ($year !== $currentYear) {
        return "{$day}. {$month} {$year}";
    }
    return "{$day}. {$month}";
}

function portalCustomersFormatNorwegianDateTime(?string $raw): ?string {
    if ($raw === null || trim($raw) === '') {
        return null;
    }
    if (preg_match('/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/', $raw, $m)) {
        return "{$m[3]}.{$m[2]}.{$m[1]} {$m[4]}:{$m[5]}";
    }
    if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $raw, $m)) {
        return "{$m[3]}.{$m[2]}.{$m[1]}";
    }
    return $raw;
}

function portalCustomersFormatDisplayName(array $row): string {
    $full = trim(((string)($row['first_name'] ?? '')) . ' ' . ((string)($row['last_name'] ?? '')));
    if ($full !== '') {
        return $full;
    }
    $companyName = trim((string)($row['company_name'] ?? ''));
    if ($companyName !== '') {
        return $companyName;
    }
    $email = trim((string)($row['email'] ?? ''));
    if ($email !== '') {
        return $email;
    }
    return 'Ukjent kunde';
}

function portalCustomersPaymentStatusLabel(?string $paymentStatus, ?string $ledgerStatus = null): array {
    $ps = strtolower(trim((string)$paymentStatus));
    $st = strtolower(trim((string)$ledgerStatus));
    if ($st === 'duplicate') {
        return ['label' => 'Duplikat (utelatt)', 'tone' => 'muted'];
    }
    if (in_array($st, ['refunded'], true) || $ps === 'refunded') {
        return ['label' => 'Refundert', 'tone' => 'muted'];
    }
    if (in_array($st, ['cancelled', 'canceled', 'void'], true) || in_array($ps, ['cancelled', 'canceled'], true)) {
        return ['label' => 'Kansellert', 'tone' => 'muted'];
    }
    if (in_array($ps, ['completed', 'paid'], true)) {
        return ['label' => 'Betalt', 'tone' => 'ok'];
    }
    if (in_array($ps, ['pending', 'unpaid', 'initiated', 'draft'], true)) {
        return ['label' => 'Venter på betaling', 'tone' => 'warn'];
    }
    if (in_array($ps, ['declined', 'failed'], true)) {
        return ['label' => 'Avslått', 'tone' => 'danger'];
    }
    return ['label' => 'Registrert', 'tone' => 'muted'];
}

function portalCustomersUuid(): string {
    $bytes = random_bytes(16);
    $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
    $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($bytes), 4));
}

/**
 * Fetch active membership map for a set of customer IDs in the company.
 *
 * @param string[] $customerIds
 * @return array<string, array<string, mixed>>
 */
function portalCustomersMembershipMap(PDO $db, string $companyId, array $customerIds, string $today): array {
    if ($customerIds === []) {
        return [];
    }
    $marks = implode(',', array_fill(0, count($customerIds), '?'));
    $stmt = $db->prepare("
        SELECT m.customer_id, m.id AS member_id, m.member_code, m.status,
               m.expiration_date, m.cancellation_active, m.join_date,
               p.name AS plan_name
        FROM membership_members m
        LEFT JOIN membership_plans p ON p.id = m.membership_plan_id AND p.company_id = m.company_id
        WHERE m.company_id = ?
          AND m.customer_id IN ({$marks})
        ORDER BY
            CASE WHEN LOWER(COALESCE(m.status, '')) = 'active' AND COALESCE(m.cancellation_active, 0) = 0 THEN 0 ELSE 1 END,
            m.expiration_date DESC,
            m.created_at DESC
    ");
    $stmt->execute(array_merge([$companyId], array_values($customerIds)));
    $map = [];
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
        $cid = (string)$row['customer_id'];
        if (isset($map[$cid])) {
            continue;
        }
        $isActive = strtolower((string)($row['status'] ?? '')) === 'active'
            && (int)($row['cancellation_active'] ?? 0) === 0
            && (empty($row['expiration_date']) || (string)$row['expiration_date'] >= $today);
        $row['is_active_member'] = $isActive;
        $map[$cid] = $row;
    }
    return $map;
}

/**
 * Compute company LTV summary (paying customers only, scoped to allowed modules and optional filters).
 *
 * @param string[] $moduleKeys
 * @param array{date_from?:string,date_to?:string,payment_methods?:array<int,string>} $filters
 */
function portalCustomersSummary(PDO $db, string $companyId, array $moduleKeys, array $filters = []): ?array {
    $allowedSources = portalCustomersAllowedLedgerSources($moduleKeys);
    [$scopeSql, $scopeParams, $blocked] = portalCustomersLedgerScopeClause($allowedSources, 'l');
    if ($blocked) {
        return null;
    }
    [$filterSql, $filterParams] = portalCustomersFilterClause($filters, 'l');
    $paidSql = portalCustomersPaidLedgerPredicate('l', portalCustomersLedgerHasIsTest($db));
    $stmt = $db->prepare("
        SELECT
            COUNT(*) AS total_customers,
            COALESCE(SUM(t.ltv), 0) AS total_ltv,
            SUM(CASE WHEN t.orders >= 2 THEN 1 ELSE 0 END) AS repeat_customers
        FROM (
            SELECT
                l.customer_id,
                SUM(l.selling_price) AS ltv,
                COUNT(DISTINCT COALESCE(NULLIF(l.order_id, ''), l.id)) AS orders
            FROM unified_ledger l
            INNER JOIN tenant_customers c ON c.id = l.customer_id AND c.company_id = l.company_id
            WHERE l.company_id = ?
              AND l.customer_id IS NOT NULL
              AND l.customer_id <> ''
              AND {$paidSql}
              {$scopeSql}
              {$filterSql}
            GROUP BY l.customer_id
            HAVING SUM(l.selling_price) > 0
        ) t
    ");
    $stmt->execute(array_merge([$companyId], $scopeParams, $filterParams));
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    $totalCustomers = (int)($row['total_customers'] ?? 0);
    if ($totalCustomers <= 0) {
        return null;
    }
    $totalLtv = (int)round((float)($row['total_ltv'] ?? 0));
    $repeatCustomers = (int)($row['repeat_customers'] ?? 0);
    return [
        'total_customers' => $totalCustomers,
        'total_ltv' => $totalLtv,
        'avg_ltv' => (int)round($totalLtv / $totalCustomers),
        'repeat_rate' => (int)round(($repeatCustomers / $totalCustomers) * 100),
    ];
}

/**
 * Top 5 paying customers + summary + available payment_methods for the Om oss preview postMessage.
 *
 * @param string[] $moduleKeys
 * @param array{date_from?:string,date_to?:string,payment_methods?:array<int,string>} $filters
 */
function portalCustomersTop(PDO $db, string $companyId, array $moduleKeys, ?int $nowTs = null, array $filters = []): array {
    $today = date('Y-m-d', $nowTs ?? time());
    $availableMethods = portalCustomersAvailablePaymentMethods($db, $companyId, $moduleKeys);
    $allowedSources = portalCustomersAllowedLedgerSources($moduleKeys);
    [$scopeSql, $scopeParams, $blocked] = portalCustomersLedgerScopeClause($allowedSources, 'l');
    if ($blocked) {
        return ['summary' => null, 'customers' => [], 'payment_methods' => $availableMethods];
    }
    $summary = portalCustomersSummary($db, $companyId, $moduleKeys, $filters);
    if ($summary === null) {
        return ['summary' => null, 'customers' => [], 'payment_methods' => $availableMethods];
    }

    [$filterSql, $filterParams] = portalCustomersFilterClause($filters, 'l');
    $hasIsTest = portalCustomersLedgerHasIsTest($db);
    $notTestSql = $hasIsTest ? " AND COALESCE(l.is_test, 0) = 0" : '';
    $paidSql = portalCustomersPaidLedgerPredicate('l', $hasIsTest);
    $emailSql = tenantCustomerContactSql('c', 'email');
    $stmt = $db->prepare("
        SELECT
            c.id,
            c.first_name,
            c.last_name,
            c.company_name,
            {$emailSql} AS email,
            SUM(l.selling_price) AS ltv,
            COUNT(DISTINCT COALESCE(NULLIF(l.order_id, ''), l.id)) AS orders,
            MAX(COALESCE(l.transaction_date, l.created_at)) AS last_active_at
        FROM unified_ledger l
        INNER JOIN tenant_customers c ON c.id = l.customer_id AND c.company_id = l.company_id
        WHERE l.company_id = ?
          AND l.customer_id IS NOT NULL
          AND l.customer_id <> ''
          AND {$paidSql}
          {$scopeSql}
          {$filterSql}
        GROUP BY c.id, c.first_name, c.last_name, c.company_name, c.email
        HAVING SUM(l.selling_price) > 0
        ORDER BY ltv DESC, last_active_at DESC
        LIMIT 5
    ");
    $stmt->execute(array_merge([$companyId], $scopeParams, $filterParams));
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $customerIds = array_column($rows, 'id');
    $canSeeMembership = portalCustomersHasMembershipAccess($moduleKeys);
    $memberMap = $canSeeMembership
        ? portalCustomersMembershipMap($db, $companyId, $customerIds, $today)
        : [];

    // Collect per-customer payment methods and pending-payment counts for the preview bridge
    $custMethodsMap = [];
    $pendingCountMap = [];
    if ($customerIds !== []) {
        $cMarks = implode(',', array_fill(0, count($customerIds), '?'));
        $pmStmt = $db->prepare("
            SELECT DISTINCT l.customer_id, l.payment_method
            FROM unified_ledger l
            WHERE l.company_id = ?
              AND l.customer_id IN ({$cMarks})
              AND l.payment_method IS NOT NULL
              AND TRIM(l.payment_method) <> ''
              AND {$paidSql}
              {$scopeSql}
              {$filterSql}
        ");
        $pmStmt->execute(array_merge([$companyId], array_values($customerIds), $scopeParams, $filterParams));
        foreach ($pmStmt->fetchAll(PDO::FETCH_ASSOC) as $pmRow) {
            $norm = portalCustomersNormalizePaymentMethod($pmRow['payment_method'] ?? null);
            if ($norm !== null) {
                $custMethodsMap[(string)$pmRow['customer_id']][$norm] = true;
            }
        }

        $pendStmt = $db->prepare("
            SELECT l.customer_id, COUNT(*) AS pending_count
            FROM unified_ledger l
            WHERE l.company_id = ?
              AND l.customer_id IN ({$cMarks})
              AND (l.transaction_type IS NULL OR LOWER(l.transaction_type) = 'income')
              AND LOWER(COALESCE(l.payment_status, '')) IN ('pending', 'unpaid', 'initiated', 'declined', 'failed')
              AND LOWER(COALESCE(l.status, 'active')) NOT IN ('cancelled', 'canceled', 'refunded', 'void', 'deleted', 'inactive', 'duplicate')
              {$notTestSql}
              {$scopeSql}
            GROUP BY l.customer_id
        ");
        $pendStmt->execute(array_merge([$companyId], array_values($customerIds), $scopeParams));
        foreach ($pendStmt->fetchAll(PDO::FETCH_ASSOC) as $pRow) {
            $pendingCountMap[(string)$pRow['customer_id']] = (int)($pRow['pending_count'] ?? 0);
        }
    }

    $customers = [];
    foreach ($rows as $row) {
        $cid = (string)$row['id'];
        $pendingCount = (int)($pendingCountMap[$cid] ?? 0);
        $entry = [
            'id' => $cid,
            'name' => portalCustomersFormatDisplayName($row),
            'ltv' => (int)round((float)$row['ltv']),
            'pending_count' => $pendingCount,
            'has_pending_payment' => $pendingCount > 0,
        ];
        $orders = (int)($row['orders'] ?? 0);
        if ($orders > 0) {
            $entry['orders'] = $orders;
        }
        $lastActive = portalCustomersFormatShortDate($row['last_active_at'] ?? null, $nowTs);
        if ($lastActive !== null) {
            $entry['last_active'] = $lastActive;
        }
        if (!empty($row['last_active_at']) && preg_match('/^(\d{4}-\d{2}-\d{2})/', (string)$row['last_active_at'], $dm)) {
            $entry['last_active_iso'] = $dm[1];
        }
        if (!empty($custMethodsMap[$cid])) {
            $entry['payment_methods'] = array_keys($custMethodsMap[$cid]);
        }
        if ($canSeeMembership && !empty($memberMap[$cid]['is_active_member'])) {
            $entry['badge'] = 'Aktivt medlem';
        }
        $customers[] = $entry;
    }

    return [
        'summary' => $summary,
        'customers' => $customers,
        'payment_methods' => $availableMethods,
    ];
}

/**
 * Searchable customer LTV overview with quick filters:
 * - highest_ltv (default)
 * - recent
 * - needs_followup
 *
 * @param string[] $moduleKeys
 */
function portalCustomersOverview(
    PDO $db,
    string $companyId,
    array $moduleKeys,
    string $query = '',
    string $filter = 'highest_ltv',
    int $limit = 50,
    ?int $nowTs = null
): array {
    $now = $nowTs ?? time();
    $today = date('Y-m-d', $now);
    $soon30 = date('Y-m-d', strtotime('+30 days', $now));
    $inactiveCutoff = date('Y-m-d H:i:s', strtotime('-90 days', $now));
    $limit = max(1, min(100, $limit));
    if (!in_array($filter, ['highest_ltv', 'recent', 'needs_followup'], true)) {
        $filter = 'highest_ltv';
    }

    $allowedSources = portalCustomersAllowedLedgerSources($moduleKeys);
    [$scopeSql, $scopeParams, $blockedLedger] = portalCustomersLedgerScopeClause($allowedSources, 'l');
    $canSeeMembership = portalCustomersHasMembershipAccess($moduleKeys);
    $summary = portalCustomersSummary($db, $companyId, $moduleKeys);

    $emailSql = tenantCustomerContactSql('c', 'email');
    $phoneSql = tenantCustomerContactSql('c', 'phone');
    $hasIsTest = portalCustomersLedgerHasIsTest($db);
    $notTestSql = $hasIsTest ? " AND COALESCE(l.is_test, 0) = 0" : '';
    $paidSql = portalCustomersPaidLedgerPredicate('l', $hasIsTest);

    $where = ['c.company_id = ?'];
    $params = [$companyId];

    $trimmedQuery = trim($query);
    if ($trimmedQuery !== '') {
        $like = '%' . mb_strtolower($trimmedQuery, 'UTF-8') . '%';
        $phoneDigits = preg_replace('/[\s().-]+/u', '', $trimmedQuery) ?? $trimmedQuery;
        $phoneLike = '%' . $phoneDigits . '%';
        $searchParts = [
            "LOWER(COALESCE(c.first_name, '')) LIKE ?",
            "LOWER(COALESCE(c.last_name, '')) LIKE ?",
            "LOWER(CONCAT(COALESCE(c.first_name, ''), ' ', COALESCE(c.last_name, ''))) LIKE ?",
            "LOWER(COALESCE(c.company_name, '')) LIKE ?",
            "LOWER(COALESCE(c.customer_code, '')) LIKE ?",
            "LOWER(COALESCE(c.email, '')) LIKE ?",
            "LOWER(COALESCE(c.phone, '')) LIKE ?",
            "EXISTS (SELECT 1 FROM tenant_customer_contacts tcc WHERE tcc.customer_id = c.id AND (LOWER(COALESCE(tcc.contact_value, '')) LIKE ? OR LOWER(COALESCE(tcc.normalized_value, '')) LIKE ?))",
        ];
        array_push($params, $like, $like, $like, $like, $like, $like, $phoneLike, $like, $phoneLike);
        if ($canSeeMembership) {
            $searchParts[] = "EXISTS (SELECT 1 FROM membership_members mm WHERE mm.customer_id = c.id AND mm.company_id = c.company_id AND LOWER(COALESCE(mm.member_code, '')) LIKE ?)";
            $params[] = $like;
        }
        $where[] = '(' . implode(' OR ', $searchParts) . ')';
    }

    $ledgerJoinParams = [];
    if ($blockedLedger) {
        $ledgerSubquery = "SELECT '' AS customer_id, 0 AS ltv, 0 AS orders, NULL AS last_active_at, 0 AS pending_count WHERE 1 = 0";
    } else {
        $ledgerSubquery = "
            SELECT
                l.customer_id,
                SUM(CASE WHEN {$paidSql} THEN l.selling_price ELSE 0 END) AS ltv,
                COUNT(DISTINCT CASE WHEN {$paidSql} THEN COALESCE(NULLIF(l.order_id, ''), l.id) END) AS orders,
                MAX(CASE WHEN {$paidSql} THEN COALESCE(l.transaction_date, l.created_at) END) AS last_active_at,
                SUM(CASE WHEN (l.transaction_type IS NULL OR LOWER(l.transaction_type) = 'income')
                              AND LOWER(COALESCE(l.payment_status, '')) IN ('pending', 'declined', 'failed')
                              AND LOWER(COALESCE(l.status, 'active')) NOT IN ('cancelled', 'canceled', 'refunded', 'void', 'deleted', 'inactive', 'duplicate')
                              {$notTestSql}
                         THEN 1 ELSE 0 END) AS pending_count
            FROM unified_ledger l
            WHERE l.company_id = ?
              AND l.customer_id IS NOT NULL
              AND l.customer_id <> ''
              {$scopeSql}
            GROUP BY l.customer_id
        ";
        $ledgerJoinParams = array_merge([$companyId], $scopeParams);
    }

    $allParams = array_merge($ledgerJoinParams, $params);

    $sql = "
        SELECT
            c.id,
            c.customer_code,
            c.first_name,
            c.last_name,
            c.company_name,
            {$emailSql} AS email,
            {$phoneSql} AS phone,
            c.created_at,
            COALESCE(agg.ltv, 0) AS ltv,
            COALESCE(agg.orders, 0) AS orders,
            agg.last_active_at,
            COALESCE(agg.pending_count, 0) AS pending_count
        FROM tenant_customers c
        LEFT JOIN ({$ledgerSubquery}) agg ON agg.customer_id = c.id
        WHERE " . implode(' AND ', $where);

    if ($filter === 'recent') {
        $sql .= " ORDER BY (agg.last_active_at IS NULL) ASC, agg.last_active_at DESC, COALESCE(agg.ltv, 0) DESC, c.created_at DESC";
    } elseif ($filter === 'needs_followup') {
        $sql .= " ORDER BY COALESCE(agg.pending_count, 0) DESC, COALESCE(agg.ltv, 0) DESC, agg.last_active_at ASC";
    } else {
        $sql .= " ORDER BY COALESCE(agg.ltv, 0) DESC, (agg.last_active_at IS NULL) ASC, agg.last_active_at DESC, c.created_at DESC";
    }

    // Fetch a generous pool when filtering needs_followup so membership expiry rules can be evaluated cleanly in PHP
    $fetchLimit = $filter === 'needs_followup' ? 250 : $limit;
    $sql .= " LIMIT " . (int)$fetchLimit;

    $stmt = $db->prepare($sql);
    $stmt->execute($allParams);
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $memberMap = $canSeeMembership
        ? portalCustomersMembershipMap($db, $companyId, array_column($rows, 'id'), $today)
        : [];

    $items = [];
    foreach ($rows as $row) {
        $cid = (string)$row['id'];
        $ltv = (int)round((float)($row['ltv'] ?? 0));
        $orders = (int)($row['orders'] ?? 0);
        $pendingCount = (int)($row['pending_count'] ?? 0);
        $lastActiveAt = $row['last_active_at'] ?? null;
        $member = $memberMap[$cid] ?? null;

        $followupReason = null;
        if ($pendingCount > 0) {
            $followupReason = $pendingCount === 1 ? 'Ubetalt / ventende post' : "{$pendingCount} ventende poster";
        } elseif ($canSeeMembership && $member !== null) {
            $exp = (string)($member['expiration_date'] ?? '');
            $isCancelled = (int)($member['cancellation_active'] ?? 0) === 1;
            if (!$isCancelled && $exp !== '' && $exp < $today) {
                $followupReason = 'Utløpt medlemskap';
            } elseif (!$isCancelled && $exp !== '' && $exp >= $today && $exp <= $soon30) {
                $followupReason = 'Medlemskap utløper snart';
            }
        }
        if ($followupReason === null && $ltv > 0 && $lastActiveAt !== null && (string)$lastActiveAt < $inactiveCutoff) {
            $followupReason = 'Inaktiv over 90 dager';
        }

        if ($filter === 'needs_followup' && $followupReason === null) {
            continue;
        }

        $badge = null;
        if ($canSeeMembership && $member !== null && !empty($member['is_active_member'])) {
            $badge = 'Aktivt medlem';
        }

        $items[] = [
            'id' => $cid,
            'name' => portalCustomersFormatDisplayName($row),
            'customer_code' => $row['customer_code'] ?: null,
            'member_code' => ($canSeeMembership && $member !== null) ? ($member['member_code'] ?: null) : null,
            'email' => $row['email'] ?: null,
            'phone' => $row['phone'] ?: null,
            'ltv' => $ltv,
            'orders' => $orders,
            'last_active' => portalCustomersFormatShortDate($lastActiveAt, $now),
            'last_active_full' => portalCustomersFormatNorwegianDateTime($lastActiveAt),
            'badge' => $badge,
            'followup_reason' => $followupReason,
            'pending_count' => $pendingCount,
        ];

        if (count($items) >= $limit) {
            break;
        }
    }

    return [
        'summary' => $summary,
        'customers' => $items,
        'filter' => $filter,
        'query' => $trimmedQuery,
        'can_see_membership' => $canSeeMembership,
        'can_see_email' => portalCustomersHasEmailAccess($moduleKeys),
    ];
}

/**
 * Check if a table has a given column (works on both MySQL and SQLite).
 */
function portalCustomersTableHasColumn(PDO $db, string $table, string $column): bool {
    $driver = (string)$db->getAttribute(PDO::ATTR_DRIVER_NAME);
    if ($driver === 'sqlite') {
        $rows = $db->query("PRAGMA table_info({$table})")->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as $row) {
            if (strcasecmp((string)($row['name'] ?? ''), $column) === 0) {
                return true;
            }
        }
        return false;
    }
    $stmt = $db->prepare("
        SELECT COUNT(*) FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?
    ");
    $stmt->execute([$table, $column]);
    return (int)$stmt->fetchColumn() > 0;
}

/**
 * Collect all known normalized email addresses for a customer in this company.
 *
 * @return string[]
 */
function portalCustomersAllEmails(PDO $db, string $companyId, string $customerId, ?string $primaryEmail = null): array {
    $emails = [];
    if ($primaryEmail !== null && trim($primaryEmail) !== '') {
        $emails[mb_strtolower(trim($primaryEmail), 'UTF-8')] = trim($primaryEmail);
    }
    $stmt = $db->prepare("SELECT email FROM tenant_customers WHERE id = ? AND company_id = ? LIMIT 1");
    $stmt->execute([$customerId, $companyId]);
    $legacy = trim((string)($stmt->fetchColumn() ?: ''));
    if ($legacy !== '') {
        $emails[mb_strtolower($legacy, 'UTF-8')] = $legacy;
    }
    try {
        $cStmt = $db->prepare("
            SELECT contact_value FROM tenant_customer_contacts
            WHERE customer_id = ? AND contact_type = 'email' AND TRIM(COALESCE(contact_value, '')) <> ''
        ");
        $cStmt->execute([$customerId]);
        foreach ($cStmt->fetchAll(PDO::FETCH_COLUMN) as $val) {
            $clean = trim((string)$val);
            if ($clean !== '') {
                $emails[mb_strtolower($clean, 'UTF-8')] = $clean;
            }
        }
    } catch (Throwable $ignored) {
        // Fallback gracefully if contacts table is absent in a minimal test schema.
    }
    return array_values($emails);
}

/**
 * Fetch sent/queued emails for a customer's email address(es) within this company.
 *
 * @param string[] $emails
 */
function portalCustomersEmailHistory(PDO $db, string $companyId, array $emails): array {
    if ($emails === []) {
        return [];
    }
    $lowerEmails = array_values(array_unique(array_map(static fn($e) => mb_strtolower($e, 'UTF-8'), $emails)));
    $marks = implode(',', array_fill(0, count($lowerEmails), '?'));

    $items = [];
    $hasModuleSource = portalCustomersTableHasColumn($db, 'email_logs', 'module_source');
    $moduleCol = $hasModuleSource ? 'module_source' : 'NULL AS module_source';
    $stmt = $db->prepare("
        SELECT id, {$moduleCol}, to_email, subject, body_text, body_html, template_used, status, error_message, sent_at
        FROM email_logs
        WHERE company_id = ?
          AND LOWER(TRIM(to_email)) IN ({$marks})
        ORDER BY sent_at DESC
        LIMIT 50
    ");
    $stmt->execute(array_merge([$companyId], $lowerEmails));
    foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
        $previewSource = trim((string)($row['body_text'] ?? ''));
        if ($previewSource === '' && !empty($row['body_html'])) {
            $previewSource = trim(preg_replace('/\s+/u', ' ', strip_tags((string)$row['body_html'])) ?? '');
        }
        $statusRaw = strtolower((string)($row['status'] ?? 'sent'));
        $items[] = [
            'id' => (string)$row['id'],
            'source' => 'log',
            'to_email' => (string)$row['to_email'],
            'subject' => (string)($row['subject'] ?? '(Uten emne)'),
            'module_source' => $row['module_source'] ?: null,
            'module_label' => $row['module_source'] ? portalCustomersModuleLabel((string)$row['module_source']) : 'E-post',
            'template_used' => $row['template_used'] ?: null,
            'status' => $statusRaw,
            'status_label' => match ($statusRaw) {
                'sent', 'delivered' => 'Sendt',
                'failed', 'error' => 'Feilet',
                default => ucfirst($statusRaw),
            },
            'error_message' => $row['error_message'] ?: null,
            'sent_at' => $row['sent_at'] ?: null,
            'sent_at_label' => portalCustomersFormatNorwegianDateTime($row['sent_at'] ?? null),
            'preview' => mb_substr($previewSource, 0, 280, 'UTF-8'),
            'can_resend' => true,
        ];
    }

    try {
        $qStmt = $db->prepare("
            SELECT id, module_source, recipient_email, subject, body, status, error_message, COALESCE(sent_at, scheduled_at, created_at) AS event_at
            FROM email_queue
            WHERE company_id = ?
              AND LOWER(TRIM(recipient_email)) IN ({$marks})
              AND LOWER(COALESCE(status, '')) IN ('pending', 'failed', 'retry')
            ORDER BY created_at DESC
            LIMIT 20
        ");
        $qStmt->execute(array_merge([$companyId], $lowerEmails));
        foreach ($qStmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $previewSource = trim(preg_replace('/\s+/u', ' ', strip_tags((string)($row['body'] ?? ''))) ?? '');
            $statusRaw = strtolower((string)($row['status'] ?? 'pending'));
            $items[] = [
                'id' => (string)$row['id'],
                'source' => 'queue',
                'to_email' => (string)$row['recipient_email'],
                'subject' => (string)($row['subject'] ?? '(Uten emne)'),
                'module_source' => $row['module_source'] ?: null,
                'module_label' => $row['module_source'] ? portalCustomersModuleLabel((string)$row['module_source']) : 'E-postkø',
                'template_used' => null,
                'status' => $statusRaw,
                'status_label' => $statusRaw === 'failed' ? 'Feilet i kø' : 'I kø',
                'error_message' => $row['error_message'] ?: null,
                'sent_at' => $row['event_at'] ?: null,
                'sent_at_label' => portalCustomersFormatNorwegianDateTime($row['event_at'] ?? null),
                'preview' => mb_substr($previewSource, 0, 280, 'UTF-8'),
                'can_resend' => true,
            ];
        }
    } catch (Throwable $ignored) {
        // email_queue optional in minimal test schemas.
    }

    usort($items, static fn(array $a, array $b): int => strcmp((string)($b['sent_at'] ?? ''), (string)($a['sent_at'] ?? '')));
    return $items;
}

/**
 * Full customer card data: overview, module breakdown, cross-module history, and email history.
 *
 * @param string[] $moduleKeys
 */
function portalCustomerDetail(PDO $db, string $companyId, string $customerId, array $moduleKeys, ?int $nowTs = null): array {
    $customerId = trim($customerId);
    if ($customerId === '' || strlen($customerId) > 100) {
        throw new InvalidArgumentException('Velg en gyldig kunde.');
    }

    $today = date('Y-m-d', $nowTs ?? time());
    $emailSql = tenantCustomerContactSql('c', 'email');
    $phoneSql = tenantCustomerContactSql('c', 'phone');
    $stmt = $db->prepare("
        SELECT
            c.id, c.customer_code, c.first_name, c.last_name, c.company_name,
            {$emailSql} AS email, {$phoneSql} AS phone,
            c.date_of_birth, c.address_street, c.address_zip, c.address_city, c.address_country,
            c.customer_type, c.status, c.notes, c.created_at, c.updated_at
        FROM tenant_customers c
        WHERE c.id = ? AND c.company_id = ?
        LIMIT 1
    ");
    $stmt->execute([$customerId, $companyId]);
    $customer = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$customer) {
        throw new OutOfBoundsException('Kunden ble ikke funnet i aktiv bedrift.');
    }

    $allowedSources = portalCustomersAllowedLedgerSources($moduleKeys);
    [$scopeSql, $scopeParams, $blockedLedger] = portalCustomersLedgerScopeClause($allowedSources, 'l');
    $canSeeMembership = portalCustomersHasMembershipAccess($moduleKeys);
    $canSeeEmail = portalCustomersHasEmailAccess($moduleKeys);

    $hasIsTest = portalCustomersLedgerHasIsTest($db);
    $isTestSelect = $hasIsTest ? 'COALESCE(l.is_test, 0) AS is_test,' : '0 AS is_test,';
    $breakdown = [];
    $history = [];
    $totalLtv = 0.0;
    $paidOrdersSet = [];
    $lastActiveAt = null;

    if (!$blockedLedger) {
        $lStmt = $db->prepare("
            SELECT
                l.id,
                l.order_id,
                l.module_source,
                l.item_type,
                l.item_name,
                l.quantity,
                l.selling_price,
                l.payment_method,
                l.payment_status,
                l.status,
                {$isTestSelect}
                l.transaction_type,
                COALESCE(l.transaction_date, l.created_at) AS event_date
            FROM unified_ledger l
            WHERE l.company_id = ?
              AND l.customer_id = ?
              AND (l.transaction_type IS NULL OR LOWER(l.transaction_type) = 'income')
              {$scopeSql}
            ORDER BY COALESCE(l.transaction_date, l.created_at) DESC, l.id DESC
            LIMIT 120
        ");
        $lStmt->execute(array_merge([$companyId, $customerId], $scopeParams));
        $ledgerRows = $lStmt->fetchAll(PDO::FETCH_ASSOC);

        $moduleBuckets = [];
        // Pre-scan active non-test rows to detect suspected duplicates within this customer's history
        $orderCounts = [];
        $dayKeyCounts = [];
        foreach ($ledgerRows as $r0) {
            $st0 = strtolower(trim((string)($r0['status'] ?? 'active')));
            if (!empty($r0['is_test']) || in_array($st0, ['cancelled', 'canceled', 'refunded', 'void', 'deleted', 'inactive', 'duplicate'], true)) {
                continue;
            }
            $oid0 = trim((string)($r0['order_id'] ?? ''));
            if ($oid0 !== '') {
                $orderCounts[$oid0] = ($orderCounts[$oid0] ?? 0) + 1;
            }
            $p0 = round((float)($r0['selling_price'] ?? 0), 2);
            $d0 = substr((string)($r0['event_date'] ?? ''), 0, 10);
            if ($p0 > 0 && $d0 !== '') {
                $dk0 = portalCustomersNormalizeModuleKey((string)($r0['module_source'] ?? '')) . '|' . number_format($p0, 2, '.', '') . '|' . $d0;
                $dayKeyCounts[$dk0] = ($dayKeyCounts[$dk0] ?? 0) + 1;
            }
        }

        foreach ($ledgerRows as $row) {
            $rawModule = (string)($row['module_source'] ?? '');
            $normModule = portalCustomersNormalizeModuleKey($rawModule);
            $moduleLabel = portalCustomersModuleLabel($rawModule);
            $price = (float)($row['selling_price'] ?? 0);
            $ps = strtolower(trim((string)($row['payment_status'] ?? '')));
            $st = strtolower(trim((string)($row['status'] ?? 'active')));
            $isTest = !empty($row['is_test']);
            $isDuplicate = ($st === 'duplicate');
            $isInactive = in_array($st, ['cancelled', 'canceled', 'refunded', 'void', 'deleted', 'inactive', 'duplicate'], true);
            $isPaid = !$isTest
                && !$isInactive
                && in_array($ps, ['completed', 'paid'], true)
                && $price > 0;
            $isPending = !$isTest
                && !$isInactive
                && in_array($ps, ['pending', 'unpaid', 'initiated', 'draft'], true);

            $oid = trim((string)($row['order_id'] ?? ''));
            $dayStr = substr((string)($row['event_date'] ?? ''), 0, 10);
            $dayKey = $normModule . '|' . number_format(round($price, 2), 2, '.', '') . '|' . $dayStr;
            $suspectedDup = !$isTest && !$isInactive && (
                ($oid !== '' && ($orderCounts[$oid] ?? 0) > 1)
                || ($price > 0 && $dayStr !== '' && ($dayKeyCounts[$dayKey] ?? 0) > 1)
            );

            $orderKey = $oid !== '' ? $oid : (string)$row['id'];
            if ($isPaid) {
                $totalLtv += $price;
                $paidOrdersSet[$orderKey] = true;
                if ($lastActiveAt === null && !empty($row['event_date'])) {
                    $lastActiveAt = (string)$row['event_date'];
                }
                if (!isset($moduleBuckets[$normModule])) {
                    $moduleBuckets[$normModule] = [
                        'module' => $normModule,
                        'label' => $moduleLabel,
                        'amount' => 0.0,
                        'orders' => [],
                    ];
                }
                $moduleBuckets[$normModule]['amount'] += $price;
                $moduleBuckets[$normModule]['orders'][$orderKey] = true;
            }

            $statusInfo = portalCustomersPaymentStatusLabel($row['payment_status'] ?? null, $row['status'] ?? null);
            $history[] = [
                'id' => (string)$row['id'],
                'order_id' => $oid ?: null,
                'module' => $normModule,
                'module_label' => $moduleLabel,
                'item_name' => (string)($row['item_name'] ?? 'Kjøp'),
                'quantity' => max(1, (int)($row['quantity'] ?? 1)),
                'amount' => (int)round($price),
                'selling_price' => round($price, 2),
                'payment_method' => $row['payment_method'] ?: null,
                'payment_status' => $ps,
                'ledger_status' => $st,
                'payment_status_label' => $statusInfo['label'],
                'payment_status_tone' => $statusInfo['tone'],
                'is_paid' => $isPaid,
                'is_pending' => $isPending,
                'is_test' => $isTest,
                'is_duplicate' => $isDuplicate,
                'suspected_duplicate' => $suspectedDup,
                'can_edit_pending' => $isPending,
                'date_label' => portalCustomersFormatNorwegianDateTime($row['event_date'] ?? null),
            ];
        }

        foreach ($moduleBuckets as $bucket) {
            $amt = (int)round($bucket['amount']);
            $breakdown[] = [
                'module' => $bucket['module'],
                'label' => $bucket['label'],
                'amount' => $amt,
                'orders' => count($bucket['orders']),
                'share' => $totalLtv > 0 ? (int)round(($bucket['amount'] / $totalLtv) * 100) : 0,
            ];
        }
        usort($breakdown, static fn(array $a, array $b): int => $b['amount'] <=> $a['amount']);
    }

    $membership = null;
    if ($canSeeMembership) {
        $map = portalCustomersMembershipMap($db, $companyId, [$customerId], $today);
        if (isset($map[$customerId])) {
            $m = $map[$customerId];
            $membership = [
                'member_code' => $m['member_code'] ?: null,
                'plan_name' => $m['plan_name'] ?: null,
                'is_active' => !empty($m['is_active_member']),
                'status_label' => !empty($m['is_active_member'])
                    ? 'Aktivt medlem'
                    : ((int)($m['cancellation_active'] ?? 0) === 1 ? 'Kansellert medlemskap' : 'Utløpt medlemskap'),
                'join_date' => portalCustomersFormatNorwegianDateTime($m['join_date'] ?? null),
                'expiration_date' => portalCustomersFormatNorwegianDateTime($m['expiration_date'] ?? null),
            ];
        }
    }

    $emails = [];
    if ($canSeeEmail) {
        $customerEmails = portalCustomersAllEmails($db, $companyId, $customerId, $customer['email'] ?? null);
        $emails = portalCustomersEmailHistory($db, $companyId, $customerEmails);
    }

    $paidOrderCount = count($paidOrdersSet);
    $ltvInt = (int)round($totalLtv);

    return [
        'customer' => [
            'id' => (string)$customer['id'],
            'name' => portalCustomersFormatDisplayName($customer),
            'first_name' => $customer['first_name'] ?: null,
            'last_name' => $customer['last_name'] ?: null,
            'company_name' => $customer['company_name'] ?: null,
            'customer_code' => $customer['customer_code'] ?: null,
            'email' => $customer['email'] ?: null,
            'phone' => $customer['phone'] ?: null,
            'date_of_birth' => portalCustomersFormatNorwegianDateTime($customer['date_of_birth'] ?? null),
            'address' => implode(', ', array_filter([
                trim((string)($customer['address_street'] ?? '')),
                trim(implode(' ', array_filter([
                    trim((string)($customer['address_zip'] ?? '')),
                    trim((string)($customer['address_city'] ?? '')),
                ]))),
                trim((string)($customer['address_country'] ?? '')),
            ])),
            'notes' => $customer['notes'] ?: null,
            'created_at' => portalCustomersFormatNorwegianDateTime($customer['created_at'] ?? null),
        ],
        'metrics' => [
            'ltv' => $ltvInt,
            'orders' => $paidOrderCount,
            'avg_order' => $paidOrderCount > 0 ? (int)round($ltvInt / $paidOrderCount) : 0,
            'last_active' => portalCustomersFormatShortDate($lastActiveAt, $nowTs),
            'last_active_full' => portalCustomersFormatNorwegianDateTime($lastActiveAt),
        ],
        'membership' => $membership,
        'breakdown' => $breakdown,
        'history' => $history,
        'emails' => $emails,
        'permissions' => [
            'can_see_membership' => $canSeeMembership,
            'can_see_email' => $canSeeEmail,
            'has_ledger_access' => !$blockedLedger,
            'can_toggle_test' => !$blockedLedger && $hasIsTest,
            'can_toggle_duplicate' => !$blockedLedger,
            'can_manage_pending' => !$blockedLedger,
        ],
    ];
}

/**
 * Mark or unmark a customer's unified_ledger transaction as a test transaction.
 *
 * @param string[] $moduleKeys
 */
function portalCustomerToggleTestTransaction(
    PDO $db,
    string $companyId,
    string $customerId,
    string $ledgerId,
    bool $isTest,
    array $moduleKeys,
    ?int $nowTs = null
): array {
    $customerId = trim($customerId);
    $ledgerId = trim($ledgerId);
    if ($customerId === '' || strlen($customerId) > 100 || $ledgerId === '' || strlen($ledgerId) > 100) {
        throw new InvalidArgumentException('Ugyldig transaksjon eller kunde.');
    }
    if (!portalCustomersLedgerHasIsTest($db)) {
        throw new DomainException('Testmerking krever at kolonnen is_test er opprettet på unified_ledger.');
    }

    $allowedSources = portalCustomersAllowedLedgerSources($moduleKeys);
    [$scopeSql, $scopeParams, $blockedLedger] = portalCustomersLedgerScopeClause($allowedSources, 'l');
    if ($blockedLedger) {
        throw new DomainException('Du har ikke tilgang til å endre transaksjoner.');
    }

    $findStmt = $db->prepare("
        SELECT l.id, l.item_name, l.module_source, COALESCE(l.is_test, 0) AS is_test
        FROM unified_ledger l
        WHERE l.id = ?
          AND l.company_id = ?
          AND l.customer_id = ?
          {$scopeSql}
        LIMIT 1
    ");
    $findStmt->execute(array_merge([$ledgerId, $companyId, $customerId], $scopeParams));
    $row = $findStmt->fetch(PDO::FETCH_ASSOC);
    if (!$row) {
        throw new OutOfBoundsException('Transaksjonen ble ikke funnet for valgt kunde.');
    }

    $nextVal = $isTest ? 1 : 0;
    $prevVal = (int)($row['is_test'] ?? 0);
    if ($nextVal !== $prevVal) {
        $updStmt = $db->prepare("
            UPDATE unified_ledger
            SET is_test = ?
            WHERE id = ? AND company_id = ? AND customer_id = ?
        ");
        $updStmt->execute([$nextVal, $ledgerId, $companyId, $customerId]);

        try {
            require_once __DIR__ . '/tenant_audit.php';
            tenantAuditChange(
                $db,
                $companyId,
                (string)($row['module_source'] ?: 'economy'),
                'update',
                'unified_ledger',
                $ledgerId,
                (string)($row['item_name'] ?? 'Transaksjon'),
                ['is_test' => $prevVal],
                ['is_test' => $nextVal]
            );
        } catch (Throwable $ignored) {
            // Minimal test schemas without tenant_audit_logs still succeed.
        }
    }

    $detail = portalCustomerDetail($db, $companyId, $customerId, $moduleKeys, $nowTs);
    return [
        'message' => $isTest
            ? 'Transaksjonen er merket som test-transaksjon.'
            : 'Testmerket er fjernet fra transaksjonen.',
        'ledger_id' => $ledgerId,
        'is_test' => $isTest,
        'detail' => $detail,
    ];
}

/**
 * Mark or unmark a unified_ledger transaction as a duplicate (status = 'duplicate' vs 'active').
 * Marked duplicates are excluded from both Economy reporting and LTV calculations.
 *
 * @param string[] $moduleKeys
 */
function portalCustomerToggleDuplicateTransaction(
    PDO $db,
    string $companyId,
    string $customerId,
    string $ledgerId,
    bool $isDuplicate,
    array $moduleKeys,
    ?int $nowTs = null
): array {
    $customerId = trim($customerId);
    $ledgerId = trim($ledgerId);
    if ($customerId === '' || strlen($customerId) > 100 || $ledgerId === '' || strlen($ledgerId) > 100) {
        throw new InvalidArgumentException('Ugyldig transaksjon eller kunde.');
    }

    $allowedSources = portalCustomersAllowedLedgerSources($moduleKeys);
    [$scopeSql, $scopeParams, $blockedLedger] = portalCustomersLedgerScopeClause($allowedSources, 'l');
    if ($blockedLedger) {
        throw new DomainException('Du har ikke tilgang til å endre transaksjoner.');
    }

    $findStmt = $db->prepare("
        SELECT l.id, l.item_name, l.module_source, COALESCE(l.status, 'active') AS status
        FROM unified_ledger l
        WHERE l.id = ?
          AND l.company_id = ?
          AND l.customer_id = ?
          {$scopeSql}
        LIMIT 1
    ");
    $findStmt->execute(array_merge([$ledgerId, $companyId, $customerId], $scopeParams));
    $row = $findStmt->fetch(PDO::FETCH_ASSOC);
    if (!$row) {
        throw new OutOfBoundsException('Transaksjonen ble ikke funnet for valgt kunde.');
    }

    $prevStatus = strtolower(trim((string)($row['status'] ?? 'active')));
    $nextStatus = $isDuplicate ? 'duplicate' : 'active';
    if ($nextStatus !== $prevStatus) {
        $updStmt = $db->prepare("
            UPDATE unified_ledger
            SET status = ?
            WHERE id = ? AND company_id = ? AND customer_id = ?
        ");
        $updStmt->execute([$nextStatus, $ledgerId, $companyId, $customerId]);

        try {
            require_once __DIR__ . '/tenant_audit.php';
            tenantAuditChange(
                $db,
                $companyId,
                (string)($row['module_source'] ?: 'economy'),
                'update',
                'unified_ledger',
                $ledgerId,
                (string)($row['item_name'] ?? 'Transaksjon'),
                ['status' => $prevStatus],
                ['status' => $nextStatus]
            );
        } catch (Throwable $ignored) {
        }
    }

    $detail = portalCustomerDetail($db, $companyId, $customerId, $moduleKeys, $nowTs);
    return [
        'message' => $isDuplicate
            ? 'Transaksjonen er merket som duplikat og utelatt fra økonomi og LTV.'
            : 'Duplikatmerket er fjernet fra transaksjonen.',
        'ledger_id' => $ledgerId,
        'is_duplicate' => $isDuplicate,
        'detail' => $detail,
    ];
}

/**
 * Edit a pending/unpaid unified_ledger transaction from LTV.
 * Already paid/completed transactions cannot be edited here.
 *
 * @param string[] $moduleKeys
 * @param array<string, mixed> $changes
 */
function portalCustomerEditPendingTransaction(
    PDO $db,
    string $companyId,
    string $customerId,
    string $ledgerId,
    array $changes,
    array $moduleKeys,
    ?int $nowTs = null
): array {
    $customerId = trim($customerId);
    $ledgerId = trim($ledgerId);
    if ($customerId === '' || strlen($customerId) > 100 || $ledgerId === '' || strlen($ledgerId) > 100) {
        throw new InvalidArgumentException('Ugyldig transaksjon eller kunde.');
    }

    $allowedSources = portalCustomersAllowedLedgerSources($moduleKeys);
    [$scopeSql, $scopeParams, $blockedLedger] = portalCustomersLedgerScopeClause($allowedSources, 'l');
    if ($blockedLedger) {
        throw new DomainException('Du har ikke tilgang til å redigere transaksjoner.');
    }

    $findStmt = $db->prepare("
        SELECT l.id, l.item_name, l.selling_price, l.payment_method, l.payment_status, l.status, l.module_source
        FROM unified_ledger l
        WHERE l.id = ? AND l.company_id = ? AND l.customer_id = ?
          {$scopeSql}
        LIMIT 1
    ");
    $findStmt->execute(array_merge([$ledgerId, $companyId, $customerId], $scopeParams));
    $row = $findStmt->fetch(PDO::FETCH_ASSOC);
    if (!$row) {
        throw new OutOfBoundsException('Transaksjonen ble ikke funnet for valgt kunde.');
    }

    $curPs = strtolower(trim((string)($row['payment_status'] ?? '')));
    $curSt = strtolower(trim((string)($row['status'] ?? 'active')));
    if (!in_array($curPs, ['pending', 'unpaid', 'initiated', 'draft'], true) || $curSt !== 'active') {
        throw new DomainException('Bare ventende transaksjoner kan redigeres her.');
    }

    $itemName = trim((string)($changes['item_name'] ?? $row['item_name']));
    if ($itemName === '' || mb_strlen($itemName, 'UTF-8') > 255) {
        throw new InvalidArgumentException('Beskrivelse må være mellom 1 og 255 tegn.');
    }

    $priceRaw = $changes['selling_price'] ?? $row['selling_price'];
    if (!is_numeric($priceRaw) || (float)$priceRaw < 0) {
        throw new InvalidArgumentException('Beløp må være et gyldig tall (0 eller høyere).');
    }
    $price = round((float)$priceRaw, 2);

    $paymentMethod = trim((string)($changes['payment_method'] ?? ($row['payment_method'] ?? '')));
    if (mb_strlen($paymentMethod, 'UTF-8') > 50) {
        throw new InvalidArgumentException('Ugyldig betalingsmetode.');
    }

    $nextPs = strtolower(trim((string)($changes['payment_status'] ?? $curPs)));
    if (!in_array($nextPs, ['pending', 'completed', 'declined'], true)) {
        throw new InvalidArgumentException('Ugyldig betalingsstatus.');
    }

    $upd = $db->prepare("
        UPDATE unified_ledger
        SET item_name = ?, selling_price = ?, payment_method = ?, payment_status = ?
        WHERE id = ? AND company_id = ? AND customer_id = ?
    ");
    $upd->execute([$itemName, $price, $paymentMethod !== '' ? $paymentMethod : null, $nextPs, $ledgerId, $companyId, $customerId]);

    try {
        require_once __DIR__ . '/tenant_audit.php';
        tenantAuditChange(
            $db,
            $companyId,
            (string)($row['module_source'] ?: 'economy'),
            'update',
            'unified_ledger',
            $ledgerId,
            $itemName,
            [
                'item_name' => $row['item_name'],
                'selling_price' => (float)$row['selling_price'],
                'payment_method' => $row['payment_method'],
                'payment_status' => $curPs,
            ],
            [
                'item_name' => $itemName,
                'selling_price' => $price,
                'payment_method' => $paymentMethod !== '' ? $paymentMethod : null,
                'payment_status' => $nextPs,
            ]
        );
    } catch (Throwable $ignored) {
    }

    $detail = portalCustomerDetail($db, $companyId, $customerId, $moduleKeys, $nowTs);
    return [
        'message' => 'Ventende transaksjon er oppdatert.',
        'ledger_id' => $ledgerId,
        'detail' => $detail,
    ];
}

/**
 * Delete a pending/unpaid unified_ledger transaction from LTV.
 * Already paid/completed transactions cannot be deleted.
 *
 * @param string[] $moduleKeys
 */
function portalCustomerDeletePendingTransaction(
    PDO $db,
    string $companyId,
    string $customerId,
    string $ledgerId,
    array $moduleKeys,
    ?int $nowTs = null
): array {
    $customerId = trim($customerId);
    $ledgerId = trim($ledgerId);
    if ($customerId === '' || strlen($customerId) > 100 || $ledgerId === '' || strlen($ledgerId) > 100) {
        throw new InvalidArgumentException('Ugyldig transaksjon eller kunde.');
    }

    $allowedSources = portalCustomersAllowedLedgerSources($moduleKeys);
    [$scopeSql, $scopeParams, $blockedLedger] = portalCustomersLedgerScopeClause($allowedSources, 'l');
    if ($blockedLedger) {
        throw new DomainException('Du har ikke tilgang til å slette transaksjoner.');
    }

    $findStmt = $db->prepare("
        SELECT l.id, l.item_name, l.selling_price, l.payment_status, l.status, l.module_source
        FROM unified_ledger l
        WHERE l.id = ? AND l.company_id = ? AND l.customer_id = ?
          {$scopeSql}
        LIMIT 1
    ");
    $findStmt->execute(array_merge([$ledgerId, $companyId, $customerId], $scopeParams));
    $row = $findStmt->fetch(PDO::FETCH_ASSOC);
    if (!$row) {
        throw new OutOfBoundsException('Transaksjonen ble ikke funnet for valgt kunde.');
    }

    $curPs = strtolower(trim((string)($row['payment_status'] ?? '')));
    $curSt = strtolower(trim((string)($row['status'] ?? 'active')));
    if (!in_array($curPs, ['pending', 'unpaid', 'initiated', 'draft'], true) || $curSt !== 'active') {
        throw new DomainException('Bare ventende transaksjoner kan slettes her.');
    }

    $del = $db->prepare("DELETE FROM unified_ledger WHERE id = ? AND company_id = ? AND customer_id = ?");
    $del->execute([$ledgerId, $companyId, $customerId]);

    try {
        require_once __DIR__ . '/tenant_audit.php';
        tenantAuditChange(
            $db,
            $companyId,
            (string)($row['module_source'] ?: 'economy'),
            'delete',
            'unified_ledger',
            $ledgerId,
            (string)($row['item_name'] ?? 'Ventende transaksjon'),
            ['selling_price' => (float)$row['selling_price'], 'payment_status' => $curPs, 'status' => $curSt],
            null
        );
    } catch (Throwable $ignored) {
    }

    $detail = portalCustomerDetail($db, $companyId, $customerId, $moduleKeys, $nowTs);
    return [
        'message' => 'Ventende transaksjon er slettet.',
        'ledger_id' => $ledgerId,
        'detail' => $detail,
    ];
}

/**
 * Find suspected duplicate active transactions across the company's allowed modules
 * so admins can review and mark them as duplicates right from LTV.
 *
 * @param string[] $moduleKeys
 */
function portalCustomersFindDuplicates(PDO $db, string $companyId, array $moduleKeys): array {
    $allowedSources = portalCustomersAllowedLedgerSources($moduleKeys);
    [$scopeSql, $scopeParams, $blockedLedger] = portalCustomersLedgerScopeClause($allowedSources, 'l');
    if ($blockedLedger) {
        return ['groups' => [], 'total_extra_rows' => 0, 'total_extra_amount' => 0];
    }

    $hasIsTest = portalCustomersLedgerHasIsTest($db);
    $notTestSql = $hasIsTest ? " AND COALESCE(l.is_test, 0) = 0" : '';
    $emailSql = tenantCustomerContactSql('c', 'email');

    $stmt = $db->prepare("
        SELECT
            l.id, l.customer_id, l.order_id, l.module_source, l.item_name,
            l.selling_price, l.payment_method, l.payment_status, l.status,
            COALESCE(l.transaction_date, l.created_at) AS event_date,
            l.created_at,
            c.first_name, c.last_name, c.company_name, {$emailSql} AS email
        FROM unified_ledger l
        INNER JOIN tenant_customers c ON c.id = l.customer_id AND c.company_id = l.company_id
        WHERE l.company_id = ?
          AND l.customer_id IS NOT NULL AND l.customer_id <> ''
          AND (l.transaction_type IS NULL OR LOWER(l.transaction_type) = 'income')
          AND LOWER(COALESCE(l.status, 'active')) = 'active'
          AND COALESCE(l.selling_price, 0) > 0
          {$notTestSql}
          {$scopeSql}
        ORDER BY COALESCE(l.transaction_date, l.created_at) ASC, l.created_at ASC, l.id ASC
    ");
    $stmt->execute(array_merge([$companyId], $scopeParams));
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $buckets = [];
    foreach ($rows as $r) {
        $cid = (string)$r['customer_id'];
        $mod = portalCustomersNormalizeModuleKey((string)($r['module_source'] ?? ''));
        $amt = number_format(round((float)$r['selling_price'], 2), 2, '.', '');
        $day = substr((string)($r['event_date'] ?? ''), 0, 10);
        $key = "{$cid}|{$mod}|{$amt}|{$day}";
        $buckets[$key][] = $r;
    }

    $groups = [];
    $extraRows = 0;
    $extraAmount = 0.0;
    foreach ($buckets as $key => $list) {
        if (count($list) < 2) {
            continue;
        }
        $first = $list[0];
        $amt = round((float)$first['selling_price'], 2);
        $extraRows += count($list) - 1;
        $extraAmount += (count($list) - 1) * $amt;
        $entries = [];
        foreach ($list as $idx => $r) {
            $statusInfo = portalCustomersPaymentStatusLabel($r['payment_status'] ?? null, $r['status'] ?? null);
            $oid = (string)($r['order_id'] ?? '');
            $entries[] = [
                'id' => (string)$r['id'],
                'order_id' => $oid ?: null,
                'item_name' => (string)($r['item_name'] ?? 'Kjøp'),
                'amount' => (int)round((float)$r['selling_price']),
                'payment_method' => $r['payment_method'] ?: null,
                'payment_status_label' => $statusInfo['label'],
                'date_label' => portalCustomersFormatNorwegianDateTime($r['event_date'] ?? null),
                'created_label' => portalCustomersFormatNorwegianDateTime($r['created_at'] ?? null),
                'recommended_duplicate' => $idx > 0 || str_starts_with($oid, 'MMR-'),
            ];
        }
        $groups[] = [
            'customer_id' => (string)$first['customer_id'],
            'customer_name' => portalCustomersFormatDisplayName($first),
            'module' => portalCustomersNormalizeModuleKey((string)($first['module_source'] ?? '')),
            'module_label' => portalCustomersModuleLabel((string)($first['module_source'] ?? '')),
            'date' => portalCustomersFormatNorwegianDateTime(substr((string)($first['event_date'] ?? ''), 0, 10)),
            'amount' => (int)round($amt),
            'count' => count($list),
            'entries' => $entries,
        ];
    }

    usort($groups, static fn(array $a, array $b): int => ($b['amount'] * $b['count']) <=> ($a['amount'] * $a['count']));
    return [
        'groups' => array_slice($groups, 0, 80),
        'total_groups' => count($groups),
        'total_extra_rows' => $extraRows,
        'total_extra_amount' => (int)round($extraAmount),
    ];
}

/**
 * Resend a previous email (from email_logs or email_queue) to this customer.
 *
 * @param string[] $moduleKeys
 * @param callable|null $sender Optional custom sender for unit tests: fn(string $fromEmail, string $fromName, string $to, string $subject, string $htmlBody): array{success:bool,error?:string}
 */
function portalCustomerResendEmail(
    PDO $db,
    string $companyId,
    string $customerId,
    string $emailId,
    string $source,
    array $moduleKeys,
    ?callable $sender = null
): array {
    if (!portalCustomersHasEmailAccess($moduleKeys)) {
        throw new DomainException('Du trenger tilgang til E-post for å sende bekreftelser på nytt.');
    }
    $customerId = trim($customerId);
    $emailId = trim($emailId);
    if ($customerId === '' || $emailId === '' || !in_array($source, ['log', 'queue'], true)) {
        throw new InvalidArgumentException('Ugyldig forespørsel for ny utsendelse.');
    }

    $customerEmails = portalCustomersAllEmails($db, $companyId, $customerId);
    if ($customerEmails === []) {
        throw new OutOfBoundsException('Kunden har ingen registrert e-postadresse.');
    }
    $allowedRecipientSet = array_fill_keys(array_map(static fn($e) => mb_strtolower($e, 'UTF-8'), $customerEmails), true);

    if ($source === 'log') {
        $hasModuleSource = portalCustomersTableHasColumn($db, 'email_logs', 'module_source');
        $moduleCol = $hasModuleSource ? 'module_source' : 'NULL AS module_source';
        $stmt = $db->prepare("
            SELECT id, {$moduleCol}, to_email, to_name, subject, body_text, body_html, template_used
            FROM email_logs
            WHERE id = ? AND company_id = ?
            LIMIT 1
        ");
        $stmt->execute([$emailId, $companyId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            throw new OutOfBoundsException('E-posten ble ikke funnet i aktiv bedrift.');
        }
        $toEmail = trim((string)$row['to_email']);
        $subject = trim((string)($row['subject'] ?? ''));
        $htmlBody = (string)($row['body_html'] ?? '');
        $textBody = (string)($row['body_text'] ?? '');
        $moduleSource = $row['module_source'] ?: 'webmail';
        $templateUsed = $row['template_used'] ?: null;
    } else {
        $stmt = $db->prepare("
            SELECT id, module_source, recipient_email, subject, body
            FROM email_queue
            WHERE id = ? AND company_id = ?
            LIMIT 1
        ");
        $stmt->execute([$emailId, $companyId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            throw new OutOfBoundsException('E-posten ble ikke funnet i e-postkøen.');
        }
        $toEmail = trim((string)$row['recipient_email']);
        $subject = trim((string)($row['subject'] ?? ''));
        $htmlBody = (string)($row['body'] ?? '');
        $textBody = '';
        $moduleSource = $row['module_source'] ?: 'webmail';
        $templateUsed = null;
    }

    if (!isset($allowedRecipientSet[mb_strtolower($toEmail, 'UTF-8')])) {
        throw new DomainException('E-posten tilhører ikke valgt kunde.');
    }
    if (!filter_var($toEmail, FILTER_VALIDATE_EMAIL) || $subject === '') {
        throw new InvalidArgumentException('E-posten mangler gyldig mottaker eller emne.');
    }

    if (trim($htmlBody) === '') {
        require_once __DIR__ . '/EmailTemplate.php';
        $companyStmt = $db->prepare("
            SELECT tc.name, tc.logo_url, COALESCE(twg.header_bg_color, '#ffffff') AS header_bg_color
            FROM tenant_companies tc
            LEFT JOIN tenant_website_general twg ON twg.company_id = tc.id
            WHERE tc.id = ?
            LIMIT 1
        ");
        $companyStmt->execute([$companyId]);
        $company = $companyStmt->fetch(PDO::FETCH_ASSOC) ?: [];
        $htmlBody = EmailTemplate::wrap(
            nl2br(htmlspecialchars($textBody, ENT_QUOTES, 'UTF-8')),
            (string)($company['name'] ?? ''),
            (string)($company['logo_url'] ?? ''),
            (string)($company['header_bg_color'] ?? '#ffffff')
        );
    }

    if ($sender === null) {
        $cfgStmt = $db->prepare("
            SELECT smtp_host, smtp_address, smtp_port, smtp_username, smtp_password_encrypted, email, display_name
            FROM email_configs
            WHERE company_id = ?
            LIMIT 1
        ");
        $cfgStmt->execute([$companyId]);
        $config = $cfgStmt->fetch(PDO::FETCH_ASSOC);
        $smtpHost = trim((string)($config['smtp_address'] ?? $config['smtp_host'] ?? ''));
        if (!$config || $smtpHost === '' || empty($config['smtp_username'])) {
            throw new DomainException('SMTP er ikke konfigurert for denne bedriften.');
        }
        require_once __DIR__ . '/SMTPClient.php';
        $fromEmail = (string)($config['email'] ?: $config['smtp_username']);
        $fromName = (string)($config['display_name'] ?: '');
        $smtp = new SMTPClient(
            $smtpHost,
            (int)($config['smtp_port'] ?? 465),
            (string)$config['smtp_username'],
            (string)$config['smtp_password_encrypted']
        );
        $sendResult = $smtp->send($fromEmail, $fromName, $toEmail, $subject, $htmlBody);
    } else {
        $fromEmail = 'noreply@salesman.no';
        $fromName = 'Salesman';
        $sendResult = $sender($fromEmail, $fromName, $toEmail, $subject, $htmlBody);
    }

    if (empty($sendResult['success'])) {
        throw new DomainException((string)($sendResult['error'] ?? 'E-posten kunne ikke sendes på nytt.'));
    }

    $newLogId = portalCustomersUuid();
    $nowSql = date('Y-m-d H:i:s');
    $hasModuleSource = portalCustomersTableHasColumn($db, 'email_logs', 'module_source');
    if ($hasModuleSource) {
        $ins = $db->prepare("
            INSERT INTO email_logs (id, company_id, from_email, from_name, to_email, subject, body_text, body_html, template_used, module_source, status, sent_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sent', ?)
        ");
        $ins->execute([$newLogId, $companyId, $fromEmail, $fromName, $toEmail, $subject, $textBody !== '' ? $textBody : null, $htmlBody, $templateUsed, $moduleSource, $nowSql]);
    } else {
        $ins = $db->prepare("
            INSERT INTO email_logs (id, company_id, from_email, from_name, to_email, subject, body_text, body_html, template_used, status, sent_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'sent', ?)
        ");
        $ins->execute([$newLogId, $companyId, $fromEmail, $fromName, $toEmail, $subject, $textBody !== '' ? $textBody : null, $htmlBody, $templateUsed, $nowSql]);
    }

    return [
        'message' => 'E-posten er sendt på nytt til ' . $toEmail . '.',
        'log_id' => $newLogId,
        'emails' => portalCustomersEmailHistory($db, $companyId, $customerEmails),
    ];
}
