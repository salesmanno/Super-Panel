<?php
declare(strict_types=1);

require_once __DIR__ . '/../includes/portal_customers_ltv.php';
require_once __DIR__ . '/../includes/ledger_reporting.php';

function assertEq($exp, $act, string $label): void {
    if ($exp !== $act) {
        fwrite(STDERR, "FAIL [{$label}]: expected " . json_encode($exp) . ", got " . json_encode($act) . "\n");
        exit(1);
    }
}

$db = new PDO('sqlite::memory:');
$db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
$db->exec("
CREATE TABLE tenant_customers (id TEXT, company_id TEXT, customer_code TEXT, first_name TEXT, last_name TEXT, company_name TEXT, email TEXT, phone TEXT, date_of_birth TEXT, address_street TEXT, address_zip TEXT, address_city TEXT, address_country TEXT, customer_type TEXT, status TEXT, notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE tenant_customer_contacts (id TEXT, customer_id TEXT, contact_type TEXT, contact_value TEXT, normalized_value TEXT, is_primary INT, created_at TEXT);
CREATE TABLE unified_ledger (id TEXT, company_id TEXT, customer_id TEXT, order_id TEXT, module_source TEXT, item_type TEXT, source_id TEXT, item_name TEXT, quantity INT, selling_price REAL, cost_price REAL, payment_method TEXT, payment_status TEXT, status TEXT, is_test INT, transaction_type TEXT, transaction_date TEXT, created_at TEXT);
");

$db->exec("INSERT INTO tenant_customers VALUES ('cust1','c1','C-1','Ola','Nordmann',NULL,'ola@example.no','99999999',NULL,NULL,NULL,NULL,NULL,'private','active',NULL,'2026-01-01','2026-01-01')");
$db->exec("INSERT INTO unified_ledger VALUES
    ('l1','c1','cust1','MEM-RENEW-1','membership','membership_renewal','m1','Bergsøy Medlem - Fornyelse',1,250,0,'vipps','completed','active',0,'income','2026-03-03 14:00:00','2026-03-03 14:00:00'),
    ('l2','c1','cust1','MMR-1-20260303','membership','membership_renewal','m1','Bergsøy Medlem - Fornyelse',1,250,0,'vipps','completed','active',0,'income','2026-03-03 14:00:00','2026-03-04 00:32:00'),
    ('l3','c1','cust1','EVT-PEND-1','events','event_ticket','e1','Swingkurs',1,350,0,'vipps','pending','active',0,'income','2026-04-01 10:00:00','2026-04-01 10:00:00')
");

// 1. Duplicate scanner finds l1+l2
$dups = portalCustomersFindDuplicates($db, 'c1', ['economy']);
assertEq(1, $dups['total_groups'], 'finds 1 duplicate group');
assertEq(1, $dups['total_extra_rows'], 'finds 1 extra row');
assertEq(250, $dups['total_extra_amount'], 'finds 250 extra amount');

// 2. Marking l2 as duplicate excludes it from BOTH LTV and Economy reporting
$res = portalCustomerToggleDuplicateTransaction($db, 'c1', 'cust1', 'l2', true, ['economy']);
assertEq(250, $res['detail']['metrics']['ltv'], 'LTV drops from 500 to 250 after duplicate mark');
assertEq(1, $res['detail']['metrics']['orders'], 'orders drops to 1');
$rowL2 = $db->query("SELECT * FROM unified_ledger WHERE id='l2'")->fetch(PDO::FETCH_ASSOC);
$econ = ledger_reporting_amounts($rowL2);
assertEq(false, $econ['counts_as_paid'], 'Economy ledger_reporting_amounts excludes duplicate');
assertEq(0.0, $econ['income_amount'], 'Economy income_amount is 0 for duplicate');
$allCount = (int)$db->query("SELECT COUNT(*) FROM unified_ledger ul WHERE " . ledger_reporting_filter_sql('all', 'ul'))->fetchColumn();
assertEq(2, $allCount, 'Economy all-filter excludes marked duplicate');

// 3. Edit pending transaction l3 succeeds
$edited = portalCustomerEditPendingTransaction($db, 'c1', 'cust1', 'l3', [
    'item_name' => 'Swingkurs (justert)',
    'selling_price' => 300,
    'payment_method' => 'faktura',
    'payment_status' => 'pending',
], ['economy']);
$l3Row = $db->query("SELECT item_name, selling_price, payment_method, payment_status FROM unified_ledger WHERE id='l3'")->fetch(PDO::FETCH_ASSOC);
assertEq('Swingkurs (justert)', $l3Row['item_name'], 'pending edit updates item_name');
assertEq(300.0, (float)$l3Row['selling_price'], 'pending edit updates selling_price');
assertEq('faktura', $l3Row['payment_method'], 'pending edit updates payment_method');

// 4. Editing paid transaction l1 is rejected
$editBlocked = false;
try {
    portalCustomerEditPendingTransaction($db, 'c1', 'cust1', 'l1', ['selling_price' => 10], ['economy']);
} catch (DomainException) {
    $editBlocked = true;
}
assertEq(true, $editBlocked, 'cannot edit already paid transaction');

// 5. Deleting paid transaction l1 is rejected
$delBlocked = false;
try {
    portalCustomerDeletePendingTransaction($db, 'c1', 'cust1', 'l1', ['economy']);
} catch (DomainException) {
    $delBlocked = true;
}
assertEq(true, $delBlocked, 'cannot delete already paid transaction');

// 6. Deleting pending transaction l3 succeeds
portalCustomerDeletePendingTransaction($db, 'c1', 'cust1', 'l3', ['economy']);
$existsL3 = (int)$db->query("SELECT COUNT(*) FROM unified_ledger WHERE id='l3'")->fetchColumn();
assertEq(0, $existsL3, 'pending transaction deleted');

echo "ALL LTV DUPLICATE & PENDING TX TESTS PASSED\n";
