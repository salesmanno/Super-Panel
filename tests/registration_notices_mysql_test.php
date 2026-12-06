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
// Extend only the disposable fixture with the application's existing detail columns.
$db->exec("ALTER TABLE tenant_companies ADD address_street TEXT, ADD address_zip TEXT, ADD address_city TEXT;
    ALTER TABLE tenant_customers ADD address_street TEXT, ADD address_zip TEXT, ADD address_city TEXT;
    ALTER TABLE reservation_services ADD requires_address TINYINT DEFAULT 1;
    ALTER TABLE service_bookings ADD booking_date DATE, ADD start_time TIME, ADD end_time TIME, ADD form_answers_json TEXT, ADD staff_id CHAR(36);
    ALTER TABLE rental_schedule ADD start_date DATE, ADD start_time TIME, ADD end_date DATE, ADD end_time TIME, ADD customer_email TEXT, ADD customer_phone TEXT;
    ALTER TABLE rental_contracts ADD start_date DATE, ADD start_time TIME, ADD end_date DATE, ADD end_time TIME;
    ALTER TABLE events_checkin ADD payment_reference VARCHAR(100), ADD attendee_name TEXT, ADD attendee_email TEXT, ADD attendee_phone TEXT;
    ALTER TABLE membership_members ADD member_code VARCHAR(50), ADD payment_reference VARCHAR(100);
    ALTER TABLE sales_orders ADD total DECIMAL(12,2) DEFAULT 99, ADD created_at DATETIME, ADD order_number VARCHAR(50);
    ALTER TABLE sales_orders_items ADD description TEXT;
    CREATE TABLE dynamic_form_fields (id CHAR(36),company_id CHAR(36),entity_type VARCHAR(50),entity_id CHAR(36),field_name TEXT,field_label TEXT,field_type VARCHAR(30),sort_order INT);
    CREATE TABLE unified_ledger (company_id CHAR(36),module_source VARCHAR(30),source_id CHAR(36),order_id VARCHAR(100),selling_price DECIMAL(12,2),payment_status VARCHAR(20),status VARCHAR(20),item_type VARCHAR(40) DEFAULT 'membership');
    UPDATE tenant_customers SET address_street='Profilveien 1',address_zip='4000',address_city='Stavanger';
    UPDATE reservation_services SET requires_address=0 WHERE id='service';
    INSERT INTO tenant_staff VALUES('performer','a','Anne','Utfører'),('foreign-staff','b','Skjult','Ansatt');
    UPDATE service_bookings SET staff_id='performer' WHERE id='booking';
    UPDATE service_bookings SET staff_id='foreign-staff' WHERE id='paid-booking';
    UPDATE service_bookings SET booking_date='2026-12-10',start_time='13:00',end_time='14:00',
        form_answers_json='{\"first_name\":\"Hele\",\"last_name\":\"Kundenavnet\",\"street_address\":\"Kundeveien 9\",\"postal_code\":\"4010\",\"city\":\"Stavanger\",\"kvadratmeter\":\"90\"}';
    UPDATE rental_schedule SET start_date='2026-12-12',start_time='16:00',end_date='2026-12-13',end_time='11:00',customer_email='snapshot@example.invalid',customer_phone='99999999';
    UPDATE sales_orders SET created_at='2026-03-01 16:55:00',order_number='NETT-1';
    UPDATE sales_orders_items SET description='Historisk produktnavn';");
$_SESSION=['tenant_admin_id'=>'one','company_id'=>'a','notice_previous_login'=>'2026-02-28 12:40:00','notification_csrf'=>'fixture-csrf','notice_signing_key'=>'private-fixture-key'];
require_once $root.'/includes/registration_notices.php';
function expect($ok,$message){if(!$ok)throw new RuntimeException($message);echo "PASS $message\n";}
$summary=tenantNoticeSummary($db,'a');
expect(array_sum(array_column($summary,'count'))===12,'Every real source, including pending; no old, duplicate-linked ticket, foreign company or closure');
$details=tenantNoticeDetails($db,'a',['module'=>'events','id'=>'event']);
expect(count($details['rows'])===4,'One selected service contains all its new registrations including boundary');
$byId=array_column($details['rows'],null,'resource_id');
expect($byId['pending']['can_decide']&&!$byId['linked']['can_decide']&&!$byId['direct']['can_decide'],'Paid/approved rows read-only; pending approval available');
expect($byId['linked']['ticket_price']==200 && $byId['linked']['amount_due']==0,'Individual issued ticket retains price and zero due when paid');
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
expect($book['rows'][0]['customer_name']==='Hele Kundenavnet' && $book['rows'][0]['address']==='Kundeveien 9, 4010 Stavanger','Booking snapshot supplies full name and customer work address before profile');
expect($book['rows'][0]['booking_date']==='2026-12-10' && $book['rows'][0]['start_time']==='13:00:00' && $book['rows'][0]['end_time']==='14:00:00','Booked timeslot is separate from order creation time');
expect(!$paidBook['rows'][0]['show_address'] && $paidBook['rows'][0]['address']===null,'Company-address services do not disclose customer address');
expect($book['rows'][0]['staff_name']==='Anne Utfører','Booking notice identifies the assigned employee by full name');
expect($paidBook['rows'][0]['staff_name']===null,'Booking notice never exposes an employee from another company');
$rental=tenantNoticeDetails($db,'a',['module'=>'rental','id'=>'rental']);
$rentalRows=array_column($rental['rows'],null,'resource_id');
expect($rentalRows['request']['start_date']==='2026-12-12' && $rentalRows['request']['end_time']==='11:00:00' && $rentalRows['request']['email']==='snapshot@example.invalid','Rental notice preserves period and submitted contact details');
$sale=tenantNoticeDetails($db,'a',['module'=>'sales','id'=>'product']);
expect($sale['rows'][0]['order_items'][0]['name']==='Historisk produktnavn' && $sale['rows'][0]['address']==='Profilveien 1, 4000 Stavanger','Sales notice contains full order contents and customer address');
expect($sale['rows'][0]['created_at']==='2026-03-01 16:55:00','Order date comes from the order, not the item creation');
tenantNoticeAcknowledge($db,'a',[$sale['receipt']]);
expect(!tenantNoticeDetails($db,'a',['module'=>'sales','id'=>'product'])['rows'],'Display order date does not break signed acknowledgement of item source time');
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
// Group purchases keep their source relation but never merge individual people.
$db->exec("INSERT INTO events_eventdata VALUES('group-event','a','Gruppebestilling',250);
    INSERT INTO event_registrations VALUES('group-reg','a','group-event','customer','pending','2026-03-01 17:30:00',2);
    INSERT INTO events_checkin(id,event_id,registration_id,customer_id,payment_status,ticket_price,created_at,payment_reference,attendee_name)
        VALUES('ticket-a','group-event','group-reg','customer','unpaid',150,'2026-03-01 17:31:00','shared-payment','Deltaker En'),
        ('ticket-b','group-event','group-reg','customer','paid',100,'2026-03-01 17:31:00','shared-payment','Deltaker To');
    INSERT INTO membership_members(id,company_id,membership_plan_id,customer_id,status,payment_status,created_at,member_code)
        VALUES('group-member-a','a','plan','customer','active','paid','2026-03-01 17:30:00','A'),
        ('group-member-b','a','plan','customer','active','paid','2026-03-01 17:30:00','B');
    INSERT INTO unified_ledger VALUES('a','membership','group-member-a','member-group',249,'completed','active','membership'),
        ('a','membership','group-member-b','member-group',249,'completed','active','membership'),
        ('a','membership','group-member-a','later-renewal',300,'completed','active','membership_renewal'),
        ('b','membership','member','foreign-group',900,'completed','active','membership');");
$group=tenantNoticeDetails($db,'a',['module'=>'events','id'=>'group-event']);
$groupById=array_column($group['rows'],null,'resource_id');
expect(count($group['rows'])===2 && $groupById['ticket-a']['customer_name']==='Deltaker En' && $groupById['ticket-b']['customer_name']==='Deltaker To','Shared registration expands to individual participants with their own full names');
expect($groupById['ticket-a']['payment_group']===$groupById['ticket-b']['payment_group'] && strlen($groupById['ticket-a']['payment_group'])===64,'Individual tickets retain the same opaque shared payment reference');
expect($groupById['ticket-a']['amount_due']==150 && $groupById['ticket-b']['amount_due']==0 && $groupById['ticket-a']['can_decide'] && !$groupById['ticket-b']['can_decide'],'Shared transaction does not make an unpaid participant paid or change individual ticket prices');
expect($groupById['ticket-a']['registration_id']==='group-reg' && $groupById['ticket-a']['created_at']==='2026-03-01 17:30:00','Ticket approval targets original registration and displays booking time');
tenantNoticeAcknowledge($db,'a',[$groupById['ticket-a']['receipt']]);
expect(array_column(tenantNoticeDetails($db,'a',['module'=>'events','id'=>'group-event'])['rows'],'resource_id')===['ticket-b'],'Acknowledging one participant does not dismiss siblings in the same payment');
$_SESSION['tenant_admin_id']='one';
$memberRows=array_column(tenantNoticeDetails($db,'a',['module'=>'membership','id'=>'plan'])['rows'],null,'resource_id');
expect($memberRows['group-member-a']['payment_group']===$memberRows['group-member-b']['payment_group'] && $memberRows['group-member-a']['amount']==249,'Each membership retains its purchase price and shared ledger order without including later renewals');
expect($memberRows['member']['payment_group']===null,'A foreign company payment can never be attached to a local membership');
echo "Registration notice MySQL tests passed; existing tables only.\n";
