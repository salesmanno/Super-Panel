<?php
declare(strict_types=1);
require_once __DIR__.'/../includes/portal_membership_overview.php';
$db=new PDO('sqlite::memory:',null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$db->exec("CREATE TABLE tenant_customers(id TEXT,company_id TEXT,first_name TEXT,last_name TEXT,email TEXT,phone TEXT,address_street TEXT,address_zip TEXT,address_city TEXT,date_of_birth TEXT,notes TEXT);
CREATE TABLE tenant_customer_contacts(id TEXT,customer_id TEXT,contact_type TEXT,contact_value TEXT,is_primary INTEGER,created_at TEXT);
CREATE TABLE membership_plans(id TEXT,company_id TEXT,name TEXT,price REAL);
CREATE TABLE membership_members(id TEXT,company_id TEXT,member_code TEXT,membership_plan_id TEXT,customer_id TEXT,join_date TEXT,expiration_date TEXT,status TEXT,payment_status TEXT,cancellation_active INTEGER,auto_renew INTEGER,my_membership_page_active INTEGER,created_at TEXT);
CREATE TABLE unified_ledger(company_id TEXT,source_id TEXT,module_source TEXT,item_name TEXT,selling_price REAL,cost_price REAL,payment_method TEXT,payment_status TEXT,transaction_date TEXT,status TEXT);
INSERT INTO tenant_customers VALUES('c1','a','Test','Medlem','old@example.test','12345678','Testveien 1','1234','Teststed','1990-01-01','Merknad');
INSERT INTO tenant_customer_contacts VALUES('contact1','c1','email','current@example.test',1,'2026-01-01');
INSERT INTO membership_plans VALUES('p1','a','Plan A',500),('p2','a','Plan B',700);
INSERT INTO membership_members VALUES('m1','a','MBR-A','p1','c1','2026-01-01','2027-01-01','active','paid',0,0,1,'2026-01-01'),
('m2','a','MBR-B','p2','c1','2026-01-01','2027-01-01','pending','unpaid',0,0,0,'2026-01-02'),
('other','b','FOREIGN','p1','c1','2026-01-01','2027-01-01','active','paid',0,0,0,'2026-01-03');
INSERT INTO unified_ledger VALUES
('a','m1','membership','Plan A',500,5,'vipps','completed','2026-01-01','active'),
('a','m1','membership','Forsøk',500,NULL,'vipps','pending','2026-01-02','active'),
('a','m2','membership','Plan B',700,NULL,'cash','completed','2026-01-03','active'),
('b','m1','membership','Foreign',9000,NULL,'vipps','completed','2026-01-04','active'),
('a','m1','events','Arrangement',1000,NULL,'vipps','completed','2026-01-05','active'),
('a','m1','membership','Inaktiv',2000,NULL,'vipps','completed','2026-01-06','void');");
$rows=portalMembershipOverview($db,'a');
if (count($rows)!==2) throw new RuntimeException('Tenant scope failed.');
$indexed=array_column($rows,null,'member_id');
if ($indexed['m1']['total_paid']!==500.0 || count($indexed['m1']['payments'])!==2) throw new RuntimeException('Membership payment attribution failed.');
if ($indexed['m2']['total_paid']!==700.0) throw new RuntimeException('Other plan payment mixed in.');
if ($indexed['m1']['email']!=='current@example.test' || $indexed['m1']['address_zip']!=='1234') throw new RuntimeException('Person data missing.');
if (portalMembershipOverview($db,'empty')!==[]) throw new RuntimeException('Empty company leaked data.');
echo "Membership people and ledger: tenant/plan scope, pending/completed, contact priority, empty state passed.\n";
