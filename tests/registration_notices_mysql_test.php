<?php
declare(strict_types=1);
[$script,$root,$temp]=$argv;
if(!str_starts_with($temp,'/tmp/rental-unavailable-mysql.'))throw new RuntimeException('Disposable MySQL required');
$db=new PDO('mysql:unix_socket='.$temp.'/mysql.sock','root','',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);
$db->exec('CREATE DATABASE notice_fixture');$db->exec('USE notice_fixture');
foreach([
    'tenant_companies'=>'id CHAR(36),name TEXT,is_active INT',
    'tenant_staff'=>'id CHAR(36),company_id CHAR(36),first_name TEXT,last_name TEXT',
    'tenant_admins'=>'id CHAR(36),company_id CHAR(36),tenant_staff_id CHAR(36),username TEXT,role TEXT,is_active INT,last_login DATETIME',
    'tenant_admin_sessions'=>'id INT,tenant_admin_id CHAR(36),session_id VARCHAR(255),login_at DATETIME',
    'system_modules'=>'id CHAR(36),module_key VARCHAR(30),is_active INT',
    'tenant_admin_modules'=>'tenant_admin_id CHAR(36),module_id CHAR(36)',
    'tenant_customers'=>'id CHAR(36),company_id CHAR(36),first_name TEXT,last_name TEXT,email TEXT,phone TEXT',
    'tenant_customer_contacts'=>'id CHAR(36),customer_id CHAR(36),contact_type VARCHAR(20),contact_value TEXT,is_primary INT,created_at DATETIME',
    'tenant_polling_tracker'=>"id CHAR(36) PRIMARY KEY,company_id CHAR(36),module_source VARCHAR(50),action_type VARCHAR(50),polling_source VARCHAR(100),polling_type VARCHAR(50),polling_status VARCHAR(20),metadata TEXT,last_successful_poll DATETIME,UNIQUE KEY transport(company_id,module_source,polling_source)",
    'events_eventdata'=>'id CHAR(36),company_id CHAR(36),title TEXT,ticket_price DECIMAL(12,2)',
    'event_registrations'=>'id CHAR(36),company_id CHAR(36),event_id CHAR(36),customer_id CHAR(36),approval_status VARCHAR(20),created_at DATETIME,number_of_attendees INT',
    'events_checkin'=>'id CHAR(36),event_id CHAR(36),registration_id CHAR(36),customer_id CHAR(36),payment_status VARCHAR(20),ticket_price DECIMAL(12,2),created_at DATETIME',
    'rental_objects'=>'id CHAR(36),company_id CHAR(36),object_name TEXT',
    'rental_schedule'=>'id CHAR(36),company_id CHAR(36),rental_object_id CHAR(36),customer_id CHAR(36),customer_name TEXT,status VARCHAR(20),payment_status VARCHAR(20),rental_fee DECIMAL(12,2),created_at DATETIME',
    'rental_contracts'=>'id CHAR(36),company_id CHAR(36),rental_object_id CHAR(36),customer_id CHAR(36),customer_name TEXT,status VARCHAR(20),payment_status VARCHAR(20),total_amount DECIMAL(12,2),created_at DATETIME',
    'membership_plans'=>'id CHAR(36),company_id CHAR(36),name TEXT,price DECIMAL(12,2)',
    'membership_members'=>'id CHAR(36),company_id CHAR(36),membership_plan_id CHAR(36),customer_id CHAR(36),status VARCHAR(20),payment_status VARCHAR(20),created_at DATETIME',
    'membership_members_renew'=>'id CHAR(36),company_id CHAR(36),membership_plan_id CHAR(36),membership_member_id CHAR(36),status VARCHAR(20),amount DECIMAL(12,2),created_at DATETIME',
    'reservation_services'=>'id CHAR(36),company_id CHAR(36),service_name TEXT,price DECIMAL(12,2)',
    'service_bookings'=>'id CHAR(36),company_id CHAR(36),service_id CHAR(36),customer_id CHAR(36),status VARCHAR(20),payment_status VARCHAR(20),created_at DATETIME',
    'sales_products'=>'id CHAR(36),company_id CHAR(36),name TEXT',
    'sales_orders'=>'id CHAR(36),company_id CHAR(36),customer_id CHAR(36),guest_name TEXT,status VARCHAR(20)',
    'sales_orders_items'=>'id CHAR(36),order_id CHAR(36),product_id CHAR(36),line_total DECIMAL(12,2),quantity INT,created_at DATETIME',
] as $table=>$columns)$db->exec("CREATE TABLE $table ($columns) ENGINE=InnoDB");
$db->exec("INSERT INTO tenant_companies VALUES('a','Firma A',1),('b','Firma B',1);
    INSERT INTO tenant_admins VALUES('one','a',NULL,'one','admin',1,'2026-03-01 18:00:00'),('two','a',NULL,'two','admin',1,'2026-03-01 18:00:00');
    INSERT INTO tenant_customers VALUES('customer','a','Test','Kunde','test@example.invalid','12345678');
    INSERT INTO events_eventdata VALUES('event','a','Arrangement',200),('other-event','a','Et annet arrangement',100),('foreign-event','b','Privat arrangement',100);
    INSERT INTO rental_objects VALUES('rental','a','Lokale');
    INSERT INTO membership_plans VALUES('plan','a','Årsmedlem',300);
    INSERT INTO reservation_services VALUES('service','a','Gratis time',0),('paid-service','a','Betalt time',200);
    INSERT INTO sales_products VALUES('product','a','Nettvare')");
foreach(['events','rental','membership','reservation','sales'] as $module){
    $db->prepare('INSERT INTO system_modules VALUES(?,?,1)')->execute([$module,$module]);
    foreach(['one','two'] as $admin)$db->prepare('INSERT INTO tenant_admin_modules VALUES(?,?)')->execute([$admin,$module]);
}
$db->exec("INSERT INTO event_registrations VALUES
    ('old','a','event','customer','pending','2026-02-28 12:39:59',1),
    ('boundary','a','event','customer','pending','2026-02-28 12:40:00',1),
    ('pending','a','event','customer','pending','2026-03-01 13:00:00',2),
    ('paid','a','event','customer','approved','2026-03-01 14:00:00',1),
    ('other','a','other-event','customer','pending','2026-03-01 14:00:00',1),
    ('foreign','b','foreign-event','customer','pending','2026-03-01 14:00:00',1);
    INSERT INTO events_checkin VALUES('linked','event','paid','customer','paid',200,'2026-03-01 14:00:00'),
    ('direct','event',NULL,'customer','paid',200,'2026-03-01 14:30:00');
    INSERT INTO rental_schedule VALUES('request','a','rental','customer','Test Kunde','pending','unpaid',500,'2026-03-01 15:00:00'),
    ('blocked','a','rental',NULL,'','unavailable','unpaid',0,'2026-03-01 15:00:00');
    INSERT INTO rental_contracts VALUES('contract','a','rental','customer','Test Kunde','active','paid',500,'2026-03-01 15:01:00');
    INSERT INTO membership_members VALUES('member','a','plan','customer','active','paid','2026-03-01 16:00:00');
    INSERT INTO membership_members_renew VALUES('renew','a','plan','member','pending',300,'2026-03-01 16:01:00');
    INSERT INTO service_bookings VALUES('booking','a','service','customer','pending','unpaid','2026-03-01 16:10:00'),
    ('paid-booking','a','paid-service','customer','pending','paid','2026-03-01 16:11:00');
    INSERT INTO sales_orders VALUES('order','a','customer',NULL,'pending');
    INSERT INTO sales_orders_items VALUES('line','order','product',99,1,'2026-03-01 17:00:00')");
$_SESSION=['tenant_admin_id'=>'one','company_id'=>'a','notice_previous_login'=>'2026-02-28 12:40:00','notification_csrf'=>'fixture-csrf','notice_signing_key'=>'private-fixture-key'];
require_once $root.'/includes/registration_notices.php';
function expect($ok,$message){if(!$ok)throw new RuntimeException($message);echo "PASS $message\n";}
$summary=tenantNoticeSummary($db,'a');
expect(array_sum(array_column($summary,'count'))===12,'Every real source, including pending; no old, duplicate-linked ticket, foreign company or closure');
$details=tenantNoticeDetails($db,'a',['module'=>'events','id'=>'event']);
expect(count($details['rows'])===4,'One selected service contains all its new registrations including boundary');
$byId=array_column($details['rows'],null,'resource_id');
expect($byId['pending']['can_decide']&&!$byId['paid']['can_decide']&&!$byId['direct']['can_decide'],'Paid/approved rows read-only; pending approval available');
expect($byId['pending']['customer_name']==='Test Kunde','Customer contact loaded with company scope');
$savedToken=$details['receipt'];
$db->exec("INSERT INTO event_registrations VALUES('later','a','event','customer','pending','2026-03-01 17:30:00',1)");
tenantNoticeAcknowledge($db,'a',[$savedToken]);
$remaining=tenantNoticeDetails($db,'a',['module'=>'events','id'=>'event']);
expect(array_column($remaining['rows'],'resource_id')===['later'],'New row after opening survives acknowledgement even with older timestamp');
expect(count(tenantNoticeDetails($db,'a',['module'=>'events','id'=>'other-event'])['rows'])===1,'Another service remains unread');
tenantNoticeAcknowledge($db,'a',[$savedToken]);
expect(count(tenantNoticeDetails($db,'a',['module'=>'events','id'=>'event'])['rows'])===1,'Repeat acknowledgement idempotent');
expect($db->query("SELECT last_login>'2026-03-01 18:00:00' FROM tenant_admins WHERE id='one'")->fetchColumn()==1,'Acknowledgement updates last_login');
$_SESSION['tenant_admin_id']='two';
expect(count(tenantNoticeDetails($db,'a',['module'=>'events','id'=>'event'])['rows'])===5,'Other user retains own unread entries');
$_SESSION['tenant_admin_id']='one';
try{tenantNoticeAcknowledge($db,'a',[$savedToken.'x']);throw new RuntimeException('Forged token accepted');}
catch(TenantAuditException $e){echo "PASS forged receipt rejected\n";}
$body=explode('.',$savedToken)[0];
try{tenantNoticeAcknowledge($db,'a',[$body.'.'.hash_hmac('sha256',$body,$_SESSION['notification_csrf'])]);throw new RuntimeException('CSRF must not sign receipts');}
catch(TenantAuditException $e){echo "PASS client-visible CSRF cannot forge server receipts\n";}
$db->exec("DELETE FROM tenant_admin_modules WHERE tenant_admin_id='one' AND module_id='events'");
try{tenantNoticeAcknowledge($db,'a',[$savedToken]);throw new RuntimeException('Revoked permission accepted');}
catch(TenantAuditException $e){echo "PASS permissions rechecked at acknowledgement\n";}
expect(!in_array('events',array_column(tenantNoticeSummary($db,'a'),'module_key'),true),'No visibility after module revocation');
$db->exec("INSERT INTO tenant_admin_modules VALUES('one','events')");
$book=tenantNoticeDetails($db,'a',['module'=>'reservation','id'=>'service']);
$paidBook=tenantNoticeDetails($db,'a',['module'=>'reservation','id'=>'paid-service']);
expect($book['rows'][0]['can_decide']&&!$paidBook['rows'][0]['can_decide'],'Free booking actionable and paid booking read-only');
// A frozen page boundary cannot absorb new incoming records during pagination.
$snapshot=$remaining['snapshot'];
$db->exec("INSERT INTO event_registrations VALUES('live','a','event','customer','pending',NOW(),1)");
$frozen=tenantNoticeDetails($db,'a',['module'=>'events','id'=>'event'],0,$snapshot);
expect(!in_array('live',array_column($frozen['rows'],'resource_id'),true),'Frozen snapshot excludes arrivals while viewing');
tenantNoticeAcknowledge($db,'a',[$remaining['receipt']]);
sleep(1);
expect(in_array('live',array_column(tenantNoticeDetails($db,'a',['module'=>'events','id'=>'event'])['rows'],'resource_id'),true),'Same-second arrival survives compaction and becomes visible');
$stateCount=(int)$db->query("SELECT COUNT(*) FROM tenant_polling_tracker WHERE polling_status='pending'")->fetchColumn();
expect($stateCount===0,'Private read markers never become company-wide pending notifications');
$db->exec("INSERT INTO events_eventdata VALUES('bulk','a','Mange nye påmeldinger',0)");
$insert=$db->prepare("INSERT INTO event_registrations VALUES(?,'a','bulk','customer','approved','2026-03-01 17:00:00',1)");
for($i=0;$i<1001;$i++)$insert->execute(['bulk-'.str_pad((string)$i,8,'0',STR_PAD_LEFT)]);
$tokens=[];$snapshot=null;
for($offset=0;$offset<700;$offset+=100){
    $page=tenantNoticeDetails($db,'a',['module'=>'events','id'=>'bulk'],$offset,$snapshot);
    $snapshot=$page['snapshot'];$tokens[]=$page['receipt'];
}
tenantNoticeAcknowledge($db,'a',$tokens);
$q=$db->query("SELECT metadata FROM tenant_polling_tracker WHERE polling_source='notice-read:one:bulk'");
$state=json_decode($q->fetchColumn(),true);
expect($state['chunks']===3,'Large partial reviews use bounded metadata in the existing table');
$page=tenantNoticeDetails($db,'a',['module'=>'events','id'=>'bulk']);
expect(count($page['rows'])===100&&$page['more'],'Chunked read markers exclude previously reviewed rows');
$tokens=[$page['receipt']];$offset=$page['next_offset'];$snapshot=$page['snapshot'];
while($page['more']){
    $page=tenantNoticeDetails($db,'a',['module'=>'events','id'=>'bulk'],$offset,$snapshot);
    $offset=$page['next_offset'];$tokens[]=$page['receipt'];
}
tenantNoticeAcknowledge($db,'a',$tokens);
expect(count(tenantNoticeDetails($db,'a',['module'=>'events','id'=>'bulk'])['rows'])===0,'Entire large backlog can be reviewed without losing entries');
expect((int)$db->query("SELECT COUNT(*) FROM tenant_polling_tracker WHERE polling_source LIKE 'notice-read:one:bulk:%'")->fetchColumn()===0,'Obsolete private chunks removed after review');
$db->exec("INSERT INTO tenant_admins VALUES('three','a',NULL,'three','admin',1,'2026-03-01 18:00:00');
    INSERT INTO tenant_admin_modules VALUES('three','events');
    INSERT INTO tenant_admin_sessions VALUES(1,'three','previous-session','2026-02-28 12:40:00'),(2,'three','current-session','2026-03-01 18:00:00')");
$_SESSION=['tenant_admin_id'=>'three','company_id'=>'a','session_id'=>'current-session','notification_csrf'=>'fixture-csrf','notice_signing_key'=>'private-fixture-key'];
expect(tenantNoticeBaseline($db,'a','events')==='2026-02-28 12:40:00','Already-signed-in sessions recover previous login from existing session history');
echo "Registration notice MySQL tests passed; existing tables only.\n";
