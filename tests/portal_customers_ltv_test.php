<?php
declare(strict_types=1);

require_once __DIR__ . '/../includes/portal_customers_ltv.php';

function assertSameValue($expected, $actual, string $label): void {
    if ($expected !== $actual) {
        fwrite(STDERR, "FAIL: {$label}\n  Expected: " . json_encode($expected, JSON_UNESCAPED_UNICODE) . "\n  Actual:   " . json_encode($actual, JSON_UNESCAPED_UNICODE) . "\n");
        exit(1);
    }
    echo "PASS: {$label}\n";
}

function assertTrueValue(bool $cond, string $label): void {
    if (!$cond) {
        fwrite(STDERR, "FAIL: {$label}\n");
        exit(1);
    }
    echo "PASS: {$label}\n";
}

$db = new PDO('sqlite::memory:');
$db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);

$db->exec("
CREATE TABLE tenant_companies (
    id TEXT PRIMARY KEY,
    name TEXT,
    logo_url TEXT
);
CREATE TABLE tenant_website_general (
    company_id TEXT PRIMARY KEY,
    header_bg_color TEXT
);
CREATE TABLE tenant_customers (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    customer_code TEXT,
    first_name TEXT,
    last_name TEXT,
    email TEXT,
    phone TEXT,
    date_of_birth TEXT,
    company_name TEXT,
    address_street TEXT,
    address_city TEXT,
    address_zip TEXT,
    address_country TEXT,
    customer_type TEXT,
    status TEXT,
    notes TEXT,
    created_at TEXT,
    updated_at TEXT
);
CREATE TABLE tenant_customer_contacts (
    id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL,
    contact_type TEXT NOT NULL,
    contact_value TEXT,
    normalized_value TEXT,
    is_primary INTEGER DEFAULT 0,
    created_at TEXT
);
CREATE TABLE unified_ledger (
    id TEXT PRIMARY KEY,
    order_id TEXT,
    company_id TEXT NOT NULL,
    module_source TEXT,
    item_type TEXT,
    source_id TEXT,
    item_name TEXT,
    quantity INTEGER DEFAULT 1,
    selling_price REAL DEFAULT 0,
    cost_price REAL DEFAULT 0,
    payment_method TEXT,
    payment_status TEXT,
    status TEXT DEFAULT 'active',
    is_test INTEGER DEFAULT 0,
    transaction_type TEXT,
    transaction_date TEXT,
    created_at TEXT,
    customer_id TEXT
);
CREATE TABLE membership_plans (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    name TEXT
);
CREATE TABLE membership_members (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    customer_id TEXT NOT NULL,
    membership_plan_id TEXT,
    member_code TEXT,
    status TEXT,
    join_date TEXT,
    expiration_date TEXT,
    cancellation_active INTEGER DEFAULT 0,
    created_at TEXT
);
CREATE TABLE email_logs (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    from_email TEXT,
    from_name TEXT,
    to_email TEXT,
    to_name TEXT,
    subject TEXT,
    body_text TEXT,
    body_html TEXT,
    template_used TEXT,
    module_source TEXT,
    status TEXT,
    error_message TEXT,
    sent_at TEXT
);
CREATE TABLE email_queue (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    recipient_email TEXT,
    subject TEXT,
    body TEXT,
    module_source TEXT,
    status TEXT,
    error_message TEXT,
    scheduled_at TEXT,
    sent_at TEXT,
    created_at TEXT
);
");

$nowTs = strtotime('2026-12-10 12:00:00');
$compA = 'comp-a';
$compB = 'comp-b';
$compEmpty = 'comp-empty';

$db->prepare("INSERT INTO tenant_companies VALUES (?, ?, '')")->execute([$compA, 'Testfirma AS']);
$db->prepare("INSERT INTO tenant_companies VALUES (?, ?, '')")->execute([$compB, 'Annet Firma AS']);
$db->prepare("INSERT INTO tenant_companies VALUES (?, ?, '')")->execute([$compEmpty, 'Tomt Firma AS']);

$db->prepare("INSERT INTO membership_plans VALUES ('plan-1', ?, 'Gullmedlem')")->execute([$compA]);

// Customers in compA
$insCust = $db->prepare("INSERT INTO tenant_customers (id, company_id, customer_code, first_name, last_name, email, phone, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
$insCust->execute(['cust-1', $compA, 'K-001', 'Kari', 'Nordmann', 'kari@example.no', '90011223', '2026-01-01 10:00:00']);
$insCust->execute(['cust-2', $compA, 'K-002', 'Ola', 'Hansen', 'ola@example.no', '91122334', '2026-01-02 10:00:00']);
$insCust->execute(['cust-3', $compA, 'K-003', 'Per', 'Olsen', 'per@example.no', '92233445', '2026-01-03 10:00:00']);
$insCust->execute(['cust-4', $compA, 'K-004', 'Anne', 'Berg', 'anne@example.no', '93344556', '2026-01-04 10:00:00']);
// Customer in compB (must never leak into compA)
$insCust->execute(['cust-b', $compB, 'K-999', 'Hemmelig', 'Kunde', 'secret@other.no', '99999999', '2026-01-01 10:00:00']);

// Memberships
$insMem = $db->prepare("INSERT INTO membership_members (id, company_id, customer_id, membership_plan_id, member_code, status, join_date, expiration_date, cancellation_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
$insMem->execute(['mem-1', $compA, 'cust-1', 'plan-1', 'MED-1001', 'active', '2026-01-01', '2027-01-01', 0, '2026-01-01']);
$insMem->execute(['mem-2', $compA, 'cust-2', 'plan-1', 'MED-1002', 'active', '2025-12-20', '2026-12-20', 0, '2025-12-20']); // expiring within 30 days

// Ledger rows
$insLed = $db->prepare("INSERT INTO unified_ledger (id, order_id, company_id, module_source, item_type, source_id, item_name, quantity, selling_price, payment_method, payment_status, status, transaction_type, transaction_date, created_at, customer_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");

// cust-1: 2 paid orders (events 1000 + membership 500 = 1500), plus 1 pending Vipps draft (800 - excluded), 1 refunded (400 - excluded), 1 expense (200 - excluded)
$insLed->execute(['l1', 'ord-1', $compA, 'events', 'ticket', 'ev-1', 'Julebord', 2, 1000, 'vipps', 'completed', 'active', 'income', '2026-11-14 18:00:00', '2026-11-14 18:00:00', 'cust-1']);
$insLed->execute(['l2', 'ord-2', $compA, 'membership', 'membership', 'mem-1', 'Gullmedlem', 1, 500, 'stripe', 'paid', 'active', null, '2026-11-01 10:00:00', '2026-11-01 10:00:00', 'cust-1']);
$insLed->execute(['l3', 'ord-3', $compA, 'events', 'ticket', 'ev-2', 'Avbrutt Vipps-utkast', 1, 800, 'vipps', 'pending', 'active', 'income', '2026-12-01 10:00:00', '2026-12-01 10:00:00', 'cust-1']);
$insLed->execute(['l4', 'ord-4', $compA, 'sales', 'product', 'p-1', 'Refundert vare', 1, 400, 'vipps', 'completed', 'refunded', 'income', '2026-11-20 10:00:00', '2026-11-20 10:00:00', 'cust-1']);
$insLed->execute(['l5', 'ord-5', $compA, 'economy', 'expense', 'ex-1', 'Utgift', 1, 200, 'bank', 'completed', 'active', 'expense', '2026-11-21 10:00:00', '2026-11-21 10:00:00', 'cust-1']);

// cust-2: 1 paid order with 2 line items sharing ord-6 (300 + 200 = 500, 1 order), recent
$insLed->execute(['l6a', 'ord-6', $compA, 'sales', 'product', 'p-1', 'Kaffe', 1, 300, 'cash', 'completed', 'active', 'income', '2026-12-08 09:00:00', '2026-12-08 09:00:00', 'cust-2']);
$insLed->execute(['l6b', 'ord-6', $compA, 'sales', 'product', 'p-2', 'Kake', 1, 200, 'cash', 'completed', 'active', 'income', '2026-12-08 09:00:00', '2026-12-08 09:00:00', 'cust-2']);

// cust-3: 1 paid order >90 days ago (needs_followup: inactive)
$insLed->execute(['l7', 'ord-7', $compA, 'events', 'ticket', 'ev-0', 'Sommerfest', 1, 700, 'vipps', 'completed', 'active', 'income', '2026-06-15 12:00:00', '2026-06-15 12:00:00', 'cust-3']);

// compB huge spend (must not affect compA)
$insLed->execute(['lb', 'ord-b', $compB, 'events', 'ticket', 'ev-b', 'Annen bedrift', 1, 99999, 'vipps', 'completed', 'active', 'income', '2026-12-09 12:00:00', '2026-12-09 12:00:00', 'cust-b']);

// Emails
$insLog = $db->prepare("INSERT INTO email_logs (id, company_id, from_email, from_name, to_email, subject, body_text, body_html, template_used, module_source, status, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
$insLog->execute(['log-1', $compA, 'post@test.no', 'Testfirma', 'kari@example.no', 'Bekreftelse Julebord', 'Hei Kari', '<p>Hei Kari</p>', 'event_confirmation', 'events', 'sent', '2026-11-14 18:01:00']);
$insLog->execute(['log-b', $compB, 'post@other.no', 'Annet', 'secret@other.no', 'Hemmelig', 'Secret', '<p>Secret</p>', null, 'events', 'sent', '2026-12-09 12:01:00']);

$allMods = ['events', 'membership', 'sales', 'rental', 'reservations', 'economy', 'email'];

// 1. Top 5 + summary
$top = portalCustomersTop($db, $compA, $allMods, $nowTs);
assertSameValue(3, $top['summary']['total_customers'], 'summary counts only paying customers in compA');
assertSameValue(2700, $top['summary']['total_ltv'], 'summary total_ltv excludes pending, refunded, expense, and compB');
assertSameValue(900, $top['summary']['avg_ltv'], 'summary avg_ltv');
assertSameValue(33, $top['summary']['repeat_rate'], 'summary repeat_rate (1 of 3 customers has >=2 distinct orders)');
assertSameValue(3, count($top['customers']), 'top customers count');
assertSameValue('cust-1', $top['customers'][0]['id'], 'top #1 is cust-1');
assertSameValue(1500, $top['customers'][0]['ltv'], 'cust-1 confirmed LTV is 1500');
assertSameValue(2, $top['customers'][0]['orders'], 'cust-1 confirmed orders is 2');
assertSameValue('14. nov', $top['customers'][0]['last_active'], 'cust-1 Norwegian short date');
assertSameValue('2026-11-14', $top['customers'][0]['last_active_iso'], 'cust-1 ISO date for local bridge filtering');
assertTrueValue(in_array('vipps', $top['payment_methods'], true) && in_array('cash', $top['payment_methods'], true), 'top includes available payment_methods');
assertTrueValue(in_array('vipps', $top['customers'][0]['payment_methods'], true), 'customer row includes its payment_methods');
assertSameValue(1, $top['customers'][0]['pending_count'], 'cust-1 has 1 pending payment');
assertSameValue(true, $top['customers'][0]['has_pending_payment'], 'cust-1 has_pending_payment is true');
assertSameValue(0, $top['customers'][1]['pending_count'], 'cust-3 has 0 pending payments');
assertSameValue(false, $top['customers'][1]['has_pending_payment'], 'cust-3 has_pending_payment is false');
assertSameValue('Aktivt medlem', $top['customers'][0]['badge'], 'cust-1 has Aktivt medlem badge');

// 1b. Date range and payment_methods filters
$filteredDate = portalCustomersTop($db, $compA, $allMods, $nowTs, ['date_from' => '2026-12-01', 'date_to' => '2026-12-31']);
assertSameValue(1, count($filteredDate['customers']), 'date_from/date_to filters to December paying customers only');
assertSameValue('cust-2', $filteredDate['customers'][0]['id'], 'December filter returns cust-2');
assertSameValue(500, $filteredDate['summary']['total_ltv'], 'filtered summary reflects December LTV only');

$filteredMethod = portalCustomersTop($db, $compA, $allMods, $nowTs, ['payment_methods' => ['cash']]);
assertSameValue(1, count($filteredMethod['customers']), 'payment_methods=cash returns only cash customer');
assertSameValue('cust-2', $filteredMethod['customers'][0]['id'], 'payment_methods=cash returns cust-2');
assertSameValue('cust-3', $top['customers'][1]['id'], 'top #2 is cust-3 (700)');
assertTrueValue(!array_key_exists('badge', $top['customers'][1]), 'non-member omits badge');
assertSameValue(1, $top['customers'][2]['orders'], 'cust-2 grouped 2 line items under same order_id as 1 order');

// 2. Empty company
$emptyTop = portalCustomersTop($db, $compEmpty, $allMods, $nowTs);
assertSameValue([], $emptyTop['customers'], 'empty company sends customers: []');
assertSameValue(null, $emptyTop['summary'], 'empty company omits summary');

// 3. Overview search by member_code & quick filters
$searchMem = portalCustomersOverview($db, $compA, $allMods, 'MED-1001', 'highest_ltv', 50, $nowTs);
assertSameValue(1, count($searchMem['customers']), 'search by member_code finds cust-1');
assertSameValue('cust-1', $searchMem['customers'][0]['id'], 'search by member_code matched cust-1');

$recent = portalCustomersOverview($db, $compA, $allMods, '', 'recent', 50, $nowTs);
assertSameValue('cust-2', $recent['customers'][0]['id'], 'recent filter puts cust-2 (6. des) first');

$followup = portalCustomersOverview($db, $compA, $allMods, '', 'needs_followup', 50, $nowTs);
$followupIds = array_column($followup['customers'], 'id');
assertTrueValue(in_array('cust-1', $followupIds, true), 'needs_followup includes cust-1 (pending payment)');
assertTrueValue(in_array('cust-2', $followupIds, true), 'needs_followup includes cust-2 (membership expiring within 30d)');
assertTrueValue(in_array('cust-3', $followupIds, true), 'needs_followup includes cust-3 (inactive >90d)');
assertTrueValue(!in_array('cust-4', $followupIds, true), 'needs_followup excludes cust-4 (no spend/pending/expiry)');

// 4. Module access scoping (events-only admin)
$eventsOnly = ['events'];
$eventsDetail = portalCustomerDetail($db, $compA, 'cust-1', $eventsOnly, $nowTs);
assertSameValue(1000, $eventsDetail['metrics']['ltv'], 'events-only admin sees only events LTV (1000)');
assertSameValue(1, count($eventsDetail['breakdown']), 'events-only admin sees only events in breakdown');
assertSameValue(null, $eventsDetail['membership'], 'events-only admin does not see membership');
assertSameValue([], $eventsDetail['emails'], 'events-only admin does not see emails');
assertSameValue(false, $eventsDetail['permissions']['can_see_email'], 'can_see_email is false without email module');

$denied = false;
try {
    portalCustomerResendEmail($db, $compA, 'cust-1', 'log-1', 'log', $eventsOnly);
} catch (DomainException $e) {
    $denied = true;
}
assertTrueValue($denied, 'events-only admin is blocked from resending email');

// 5. Full detail & resend email
$fullDetail = portalCustomerDetail($db, $compA, 'cust-1', $allMods, $nowTs);
assertSameValue(1500, $fullDetail['metrics']['ltv'], 'full admin sees combined LTV 1500');
assertSameValue(2, count($fullDetail['breakdown']), 'full admin sees 2 modules in breakdown');
assertSameValue(1, count($fullDetail['emails']), 'full admin sees 1 sent email');

$sentPayload = null;
$resend = portalCustomerResendEmail($db, $compA, 'cust-1', 'log-1', 'log', $allMods, function ($fromEmail, $fromName, $to, $subject, $html) use (&$sentPayload) {
    $sentPayload = compact('to', 'subject', 'html');
    return ['success' => true];
});
assertSameValue('kari@example.no', $sentPayload['to'], 'resend sends to customer email');
assertSameValue('Bekreftelse Julebord', $sentPayload['subject'], 'resend preserves subject');
assertSameValue(2, count($resend['emails']), 'resend inserts a new email_logs entry');

// Cross-company isolation check
$crossBlocked = false;
try {
    portalCustomerDetail($db, $compA, 'cust-b', $allMods, $nowTs);
} catch (OutOfBoundsException $e) {
    $crossBlocked = true;
}
assertTrueValue($crossBlocked, 'compA cannot open compB customer');

// 6. Toggle test transaction (is_test) excludes from LTV, pending_count, and top customers
assertSameValue(true, $fullDetail['permissions']['can_toggle_test'], 'can_toggle_test is true when is_test column exists');
$togglePaid = portalCustomerToggleTestTransaction($db, $compA, 'cust-1', 'l1', true, $allMods, $nowTs);
assertSameValue(true, $togglePaid['is_test'], 'toggle marks l1 as test');
assertSameValue(500, $togglePaid['detail']['metrics']['ltv'], 'marking 1000kr paid tx as test drops cust-1 LTV to 500');
assertSameValue(1, $togglePaid['detail']['metrics']['orders'], 'marking l1 as test drops paid orders to 1');
$l1Row = array_values(array_filter($togglePaid['detail']['history'], static fn($h) => $h['id'] === 'l1'))[0] ?? null;
assertTrueValue($l1Row !== null && $l1Row['is_test'] === true && $l1Row['is_paid'] === false, 'l1 stays in history with is_test=true and is_paid=false');

$topAfterTest = portalCustomersTop($db, $compA, $allMods, $nowTs);
assertSameValue(1700, $topAfterTest['summary']['total_ltv'], 'top summary total_ltv drops by 1000 when l1 is test');
assertSameValue('cust-3', $topAfterTest['customers'][0]['id'], 'cust-3 (700) overtakes cust-1 (500) in Kundetopp');

// Marking pending tx (l3) as test clears pending_count
$togglePend = portalCustomerToggleTestTransaction($db, $compA, 'cust-1', 'l3', true, $allMods, $nowTs);
$topAfterPendTest = portalCustomersTop($db, $compA, $allMods, $nowTs);
$cust1Top = array_values(array_filter($topAfterPendTest['customers'], static fn($c) => $c['id'] === 'cust-1'))[0] ?? null;
assertTrueValue($cust1Top !== null && $cust1Top['pending_count'] === 0 && $cust1Top['has_pending_payment'] === false, 'marking pending tx as test clears has_pending_payment');

// Module scope and cross-company isolation for toggle
$wrongModBlocked = false;
try {
    portalCustomerToggleTestTransaction($db, $compA, 'cust-1', 'l2', true, ['events'], $nowTs);
} catch (OutOfBoundsException $e) {
    $wrongModBlocked = true;
}
assertTrueValue($wrongModBlocked, 'events-only admin cannot toggle membership transaction');

$crossToggleBlocked = false;
try {
    portalCustomerToggleTestTransaction($db, $compA, 'cust-b', 'lb', true, $allMods, $nowTs);
} catch (OutOfBoundsException $e) {
    $crossToggleBlocked = true;
}
assertTrueValue($crossToggleBlocked, 'compA cannot toggle compB transaction');

// Unmarking restores original LTV and pending_count
portalCustomerToggleTestTransaction($db, $compA, 'cust-1', 'l1', false, $allMods, $nowTs);
$restored = portalCustomerToggleTestTransaction($db, $compA, 'cust-1', 'l3', false, $allMods, $nowTs);
assertSameValue(1500, $restored['detail']['metrics']['ltv'], 'unmarking l1 restores cust-1 LTV to 1500');
$topRestored = portalCustomersTop($db, $compA, $allMods, $nowTs);
assertSameValue(2700, $topRestored['summary']['total_ltv'], 'unmarking restores top summary total_ltv to 2700');
assertSameValue(1, $topRestored['customers'][0]['pending_count'], 'unmarking l3 restores pending_count to 1');

echo "ALL PORTAL CUSTOMERS LTV TESTS PASSED\n";
