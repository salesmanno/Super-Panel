<?php
declare(strict_types=1);

require_once __DIR__ . '/../includes/portal_service_overview.php';
require_once __DIR__ . '/../includes/membership_renewal_guard.php';

function assertSameValue($expected, $actual, string $label): void {
    if ($expected !== $actual) {
        fwrite(STDERR, "FAIL [{$label}]: expected " . json_encode($expected) . ', got ' . json_encode($actual) . "\n");
        exit(1);
    }
}

function assertTrueValue(bool $cond, string $label): void {
    if (!$cond) {
        fwrite(STDERR, "FAIL [{$label}]\n");
        exit(1);
    }
}

$db = new PDO('sqlite::memory:');
$db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);

$db->exec("
CREATE TABLE rental_objects (id TEXT, company_id TEXT, object_name TEXT, category TEXT, rental_price REAL, is_available INT);
CREATE TABLE rental_schedule (id TEXT, company_id TEXT, rental_object_id TEXT, start_date TEXT, end_date TEXT, status TEXT, approved INT, payment_status TEXT, rental_fee REAL, customer_name TEXT, customer_email TEXT, created_at TEXT);
CREATE TABLE membership_plans (id TEXT, company_id TEXT, name TEXT, price REAL, billing_cycle INT, is_active INT);
CREATE TABLE membership_members (id TEXT, company_id TEXT, membership_plan_id TEXT, customer_id TEXT, join_date TEXT, expiration_date TEXT, status TEXT, payment_status TEXT, cancellation_active INT, created_at TEXT);
CREATE TABLE membership_members_renew (id TEXT, company_id TEXT, membership_member_id TEXT, membership_plan_id TEXT, order_id TEXT, payment_method TEXT, status TEXT, amount REAL, completed_at TEXT, expires_at TEXT, created_at TEXT);
CREATE TABLE sales_products (id TEXT, company_id TEXT, name TEXT, selling_price REAL, stock_quantity INT, visibility TEXT);
CREATE TABLE sales_orders (id TEXT, company_id TEXT, status TEXT, created_at TEXT);
CREATE TABLE sales_orders_items (id TEXT, order_id TEXT, product_id TEXT, quantity INT, line_total REAL);
CREATE TABLE events_eventdata (id TEXT, company_id TEXT, title TEXT, start_date TEXT, end_date TEXT, start_time TEXT, end_time TEXT, ticket_price REAL, max_attendees INT, is_active INT);
CREATE TABLE event_registrations (id TEXT, company_id TEXT, event_id TEXT, approval_status TEXT, number_of_attendees INT, created_at TEXT);
CREATE TABLE events_checkin (id TEXT, registration_id TEXT, event_id TEXT, ticket_price REAL, payment_status TEXT, checked_in INT, created_at TEXT);
CREATE TABLE unified_ledger (id TEXT, company_id TEXT, module_source TEXT, source_id TEXT, order_id TEXT, selling_price REAL, payment_status TEXT, status TEXT, is_test INT);
");

$today = '2026-12-14';

// 1. Rental fixture: ongoing unpaid, future paid (must be excluded from unpaid income!), future unpaid, pending unpaid, unavailable closure, cross-company row
$db->exec("INSERT INTO rental_objects VALUES ('r1','c1','Høgtun Sal','venue',2500,1),('r2','c2','Annet Lokale','venue',1000,1)");
$db->exec("INSERT INTO rental_schedule VALUES
    ('s0','c1','r1','2026-11-01','2026-11-02','approved',1,'paid',2000,'Ola Nordmann','ola@example.no','2026-10-01 10:00:00'),
    ('s1','c1','r1','2026-12-13','2026-12-15','approved',1,'unpaid',3000,'Kari Nordmann','kari@example.no','2026-12-01 10:00:00'),
    ('s2','c1','r1','2026-12-18','2026-12-19','approved',1,'paid',4000,'Betalt Kunde','betalt@example.no','2026-12-02 10:00:00'),
    ('s3','c1','r1','2026-12-22','2026-12-23','approved',1,'unpaid',3500,'Ubetalt Kunde','ubetalt@example.no','2026-12-03 10:00:00'),
    ('s4','c1','r1','2026-12-20','2026-12-20','unavailable',0,'unpaid',0,'','','2026-12-04 10:00:00'),
    ('s5','c1','r1','2026-12-21','2026-12-21','pending',0,'unpaid',1500,'Ventende Kunde','vent@example.no','2026-12-05 10:00:00'),
    ('s6','c1','r1','2026-12-25','2026-12-26','rejected',0,'unpaid',9999,'Avslått','avslatt@example.no','2026-12-06 10:00:00')
");

$rental = portalOverviewRental($db, 'c1', 'r1', $today);
// Period: 2026-12-14 .. 2026-12-23 (10 days)
// Reserved days: Dec 14, 15 (2) + Dec 18, 19 (2) + Dec 22, 23 (2) = 6 days
// Unavailable: Dec 20 (1 day) -> Free: Dec 16, 17, 21 (3 days)
assertSameValue(6, $rental['tot']['reserved_days'], 'rental reserved_days');
assertSameValue(1, $rental['tot']['unavailable_days'], 'rental unavailable_days');
assertSameValue(3, $rental['tot']['free_days'], 'rental free_days');
assertSameValue(10, $rental['tot']['period_days'], 'rental period_days');
assertSameValue(60.0, $rental['tot']['utilization_pct'], 'rental utilization_pct');
// Unpaid-only planned income: s1 (3000) + s3 (3500) = 6500 (s2 paid=4000 MUST NOT be included!)
assertSameValue(6500.0, $rental['tot']['unpaid_approved_income'], 'rental unpaid_approved_income excludes paid');
assertSameValue(2, $rental['tot']['unpaid_approved_count'], 'rental unpaid_approved_count');
assertSameValue(1500.0, $rental['tot']['pending_request_income'], 'rental pending_request_income');
assertSameValue(1, $rental['pending_count'], 'rental pending_count');
assertSameValue('2026-11-01', $rental['tot']['first_rental_day'], 'rental first_rental_day');
assertSameValue('2026-12-14', $rental['tot']['next_rental_day'], 'rental next_rental_day');
assertSameValue('2026-12-23', $rental['tot']['last_rental_day'], 'rental last_rental_day');
assertSameValue(2, count($rental['upcoming']['free_gaps']), 'rental free_gaps count');
$rentalJson = json_encode($rental);
assertTrueValue(!str_contains($rentalJson, 'Nordmann') && !str_contains($rentalJson, '@example.no'), 'rental overview has zero PII');

// Cross-company isolation
$denied = false;
try { portalOverviewRental($db, 'c1', 'r2', $today); } catch (InvalidArgumentException) { $denied = true; }
assertTrueValue($denied, 'rental cross-company denied');

// 2. Membership fixture: active, expiring in 15d, expiring in 45d, expiring in 75d, expired, cancelled + renewals heatmap
$db->exec("INSERT INTO membership_plans VALUES ('p1','c1','Hovedmedlem',500,12,1)");
$db->exec("INSERT INTO membership_members VALUES
    ('m1','c1','p1','cust1','2026-12-01','2026-12-29','active','paid',0,'2026-12-01 09:00:00'),
    ('m2','c1','p1','cust2','2026-01-10','2027-01-28','active','paid',0,'2026-01-10 09:00:00'),
    ('m3','c1','p1','cust3','2026-02-10','2027-02-27','active','paid',0,'2026-02-10 09:00:00'),
    ('m4','c1','p1','cust4','2025-01-01','2026-11-01','expired','paid',0,'2025-01-01 09:00:00'),
    ('m5','c1','p1','cust5','2026-05-01','2027-05-01','cancelled','paid',1,'2026-05-01 09:00:00')
");
$db->exec("INSERT INTO membership_members_renew VALUES
    ('rn1','c1','m1','p1','ORD-1','vipps','completed',500,'2026-11-15 12:00:00',NULL,'2026-11-15 11:00:00'),
    ('rn2','c1','m1','p1','ORD-2','vipps','completed',500,'2026-12-10 12:00:00',NULL,'2026-12-10 11:00:00'),
    ('rn3','c1','m2','p1','ORD-3','vipps','completed',500,'2026-12-10 14:00:00',NULL,'2026-12-10 13:00:00'),
    ('rn4','c1','m3','p1','ORD-4','vipps','pending',500,NULL,'2026-12-31 23:59:59','2026-12-12 10:00:00'),
    ('rn5','c1','m3','p1','ORD-5','vipps','payment_pending',500,NULL,'2026-03-03 10:00:00','2026-03-03 08:00:00')
");

$mem = portalOverviewMembership($db, 'c1', 'p1', $today);
assertSameValue(3, $mem['tot']['active_members'], 'membership active_members');
assertSameValue(1, $mem['tot']['expiring_soon_30'], 'membership expiring_soon_30');
assertSameValue(1, $mem['tot']['expired_members'], 'membership expired_members');
assertSameValue(1, $mem['tot']['new_last_30_days'], 'membership new_last_30_days');
assertSameValue(3, $mem['tot']['new_this_year'], 'membership new_this_year');
assertSameValue(2026, $mem['tot']['current_year'], 'membership current_year');
assertSameValue(3, $mem['tot']['total_renewals'], 'membership total_renewals');
assertSameValue(2, $mem['tot']['unique_renewed_members'], 'membership unique_renewed_members');
assertSameValue(1, $mem['pending_count'], 'membership pending_count');
$hm = (array)$mem['tot']['renewal_heatmap'];
assertSameValue(2, $hm['2026-12-10'] ?? 0, 'membership completed renewal heatmap count');
$upHm = (array)$mem['upcoming']['upcoming_heatmap'];
assertSameValue(1, $upHm['2026-12-29'] ?? 0, 'membership upcoming heatmap count');
assertSameValue(3, $mem['upcoming']['total_upcoming_90'], 'membership total_upcoming_90');
assertSameValue(1500.0, $mem['upcoming']['expected_amount_90'], 'membership expected_amount_90');

// 3. Sales fixture: 1 real paid order + 1 test order (is_test=1 MUST be excluded)
$db->exec("INSERT INTO sales_products VALUES ('sp1','c1','Klubbgenser',450,12,'online')");
$db->exec("INSERT INTO sales_orders VALUES ('o1','c1','paid','2026-12-05 10:00:00'),('o2','c1','paid','2026-12-06 10:00:00')");
$db->exec("INSERT INTO sales_orders_items VALUES ('oi1','o1','sp1',2,900),('oi2','o2','sp1',5,2250)");
$db->exec("INSERT INTO unified_ledger VALUES ('l1','c1','sales','o1','o1',900,'completed','active',0),('l2','c1','sales','o2','o2',2250,'completed','active',1)");

$sales = portalOverviewSales($db, 'c1', 'sp1', $today);
assertSameValue(1, $sales['tot']['order_count'], 'sales excludes test order');
assertSameValue(2, $sales['tot']['units_sold'], 'sales units_sold excludes test');
assertSameValue(900.0, $sales['tot']['revenue'], 'sales revenue excludes test');

// 4. Events fixture: paid + pending + cancelled + rejected + test ticket
$db->exec("INSERT INTO events_eventdata VALUES ('e1','c1','Romjulsdans','2026-12-28','2026-12-28','20:00','23:59',400,180,1)");
$db->exec("INSERT INTO event_registrations VALUES
    ('er1','c1','e1','approved',1,'2026-12-01 10:00:00'),
    ('er2','c1','e1','approved',1,'2026-12-02 10:00:00'),
    ('er3','c1','e1','rejected',1,'2026-12-03 10:00:00'),
    ('er4','c1','e1','approved',1,'2026-12-04 10:00:00')
");
$db->exec("INSERT INTO events_checkin VALUES
    ('ec1','er1','e1',1,'paid',0,'2026-12-01 10:00:00'),
    ('ec2','er2','e1',400,'pending',0,'2026-12-02 10:00:00'),
    ('ec3',NULL,'e1',350,'cancelled',0,'2026-12-02 11:00:00'),
    ('ec4','er3','e1',400,'pending',0,'2026-12-03 10:00:00'),
    ('ec5','er4','e1',999,'paid',0,'2026-12-04 10:00:00')
");
$db->exec("INSERT INTO unified_ledger VALUES ('le1','c1','events','ec5',NULL,999,'completed','active',1)");

$ev = portalOverviewEvent($db, 'c1', 'e1', $today);
assertSameValue(2, $ev['tot']['registered_count'], 'event excludes cancelled, rejected, and test tickets');
assertSameValue(1.0, $ev['tot']['paid_income'], 'event paid_income sums active paid tickets');
assertSameValue(401.0, $ev['tot']['projected_income'], 'event projected_income sums paid + pending ticket prices');

// 5. Renewal duplicate guard test
$dupHit = membershipFindRecentCompletedRenewal($db, 'c1', 'm1', 'p1');
assertTrueValue($dupHit !== null, 'renewal guard detects existing completed renewal for member');
$dupSelfOnly = membershipFindRecentCompletedRenewal($db, 'c1', 'm2', 'p1', 'rn3');
assertTrueValue($dupSelfOnly === null, 'renewal guard excludes the row itself when updating');

echo "ALL PORTAL SERVICE OVERVIEW TESTS PASSED\n";
