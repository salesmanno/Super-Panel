<?php
function bookingFormAnswerCases(PDO $db,PDO $setup,string $root,string $serverDir,string $bootstrap): void {
    require_once $root.'/includes/booking_form_answers.php';
    $fields=[
        ['field_name'=>'area','field_label'=>'Kvadratmeter','field_type'=>'number','is_visible'=>1,'is_required'=>1,'validation_rules'=>['min'=>0]],
        ['field_name'=>'access','field_label'=>'Nøkkel tilgjengelig','field_type'=>'checkbox','is_visible'=>1,'is_required'=>0],
        ['field_name'=>'comment','field_label'=>'Kommentar','field_type'=>'textarea','is_visible'=>1,'is_required'=>0],
    ];
    entityFormSave($db,'a','reservation_service','service',$fields);
    $json=bookingFormAnswersJson($db,'a','service',['area'=>'120.5','access'=>'1','comment'=>'<script>alert(1)</script>']);
    $decoded=json_decode($json,true,32,JSON_THROW_ON_ERROR);
    formsAssert($decoded['values']['area']==='120.5' && $decoded['fields'][0]['field_label']==='Kvadratmeter','Answers preserve numeric value and readable label snapshot');
    foreach([[],['area'=>'wrong'],['area'=>'-1'],['area'=>'12','unknown'=>'x']] as $answers) {
        $blocked=false;
        try{bookingFormAnswersJson($db,'a','service',$answers);}catch(InvalidArgumentException $e){$blocked=true;}
        formsAssert($blocked,'Required, numeric, range and unknown field validation rejects bad answers');
    }
    $blocked=false;
    try{bookingFormAnswersJson($db,'b','service',['area'=>'120']);}catch(OutOfBoundsException $e){$blocked=true;}
    formsAssert($blocked,'Answer submission cannot reference another company service');
    // A saved answer is not lost or relabelled when its definition is later changed.
    $fields[0]['field_label']='Nytt arealnavn';$fields[0]['is_visible']=0;$fields[0]['is_required']=0;
    entityFormSave($db,'a','reservation_service','service',$fields);
    $rows=submittedFormAnswerRows(entityFormLoad($db,'a','reservation_service','service')['fields'],$json);
    formsAssert($rows[0]['label']==='Kvadratmeter' && $rows[0]['value']==='120.5' && $rows[1]['display_value']==='Ja','Historical label and checkbox meaning survive later field edits');
    $blocked=false;
    try{bookingFormAnswersJson($db,'a','service',['area'=>'120']);}catch(InvalidArgumentException $e){$blocked=true;}
    formsAssert($blocked,'New submissions cannot use a hidden field');
    $fields[0]['field_label']='Kvadratmeter';$fields[0]['is_visible']=1;$fields[0]['is_required']=1;
    entityFormSave($db,'a','reservation_service','service',$fields);
    $legacy=submittedFormAnswerRows(entityFormLoad($db,'a','reservation_service','service')['fields'],'{"area":"80","removed_field":"gammelt svar"}');
    formsAssert($legacy[0]['label']==='Kvadratmeter' && $legacy[1]['value']==='gammelt svar','Legacy answers keep values and use available labels');
    $setup->exec("CREATE TABLE service_bookings(id CHAR(36) PRIMARY KEY,company_id CHAR(36),service_id CHAR(36),customer_id CHAR(36),staff_id CHAR(36),
        booking_date DATE,start_time TIME,end_time TIME,status VARCHAR(20),payment_status VARCHAR(20),payment_method VARCHAR(50),notes TEXT,form_answers_json TEXT,updated_at DATETIME)");
    $insert=$setup->prepare("INSERT INTO service_bookings(id,company_id,service_id,customer_id,staff_id,booking_date,start_time,end_time,status,payment_status,payment_method,notes,form_answers_json)
        VALUES(?,?,?,'c','person','2035-01-01','10:00','11:00','confirmed','pending','on_arrival','',?)");
    $insert->execute(['booking-a','a','service',$json]);
    $insert->execute(['booking-b','b','foreign-service','{"area":"999"}']);
    $booking=$setup->query("SELECT * FROM service_bookings WHERE id='booking-a'")->fetch(PDO::FETCH_ASSOC);
    $read=attachBookingFormAnswers($db,'a',[$booking])[0];
    formsAssert($read['form_answers'][0]['label']==='Kvadratmeter' && $read['form_answers'][0]['value']==='120.5','Database booking round trip retains custom answers');
    // Exercise the actual read endpoints with isolated fixture contacts and company session.
    $setup->exec("CREATE TABLE IF NOT EXISTS tenant_customers(id CHAR(36),company_id CHAR(36),first_name VARCHAR(255),last_name VARCHAR(255),email VARCHAR(255),phone VARCHAR(50))");
    $setup->exec("CREATE TABLE IF NOT EXISTS tenant_customer_contacts(id CHAR(36),customer_id CHAR(36),contact_type VARCHAR(20),contact_value VARCHAR(255),is_primary INT,created_at DATETIME)");
    $setup->exec("ALTER TABLE tenant_customers ADD address_street VARCHAR(255),ADD address_zip VARCHAR(50),ADD address_city VARCHAR(255)");
    $setup->exec("ALTER TABLE tenant_companies ADD address_street VARCHAR(255),ADD address_zip VARCHAR(50),ADD address_city VARCHAR(255)");
    foreach(['get_schedule.php','get_upcoming_bookings.php','get_next_booking.php'] as $file) {
        $source=file_get_contents($root.'/api/services/'.$file);
        $source=str_replace('session_start();','session_start();$_SESSION["company_id"]="a";$_SESSION["tenant_admin_id"]="admin";',$source);
        $source=preg_replace("~require_once __DIR__\\s*\\.\\s*'/(?:\\.\\./)+config/database.php';~",$bootstrap,$source);
        $source=preg_replace_callback("~__DIR__\\s*\\.\\s*'/(?:\\.\\./)+includes/([^']+)'~",static fn($m)=>var_export($root.'/includes/'.$m[1],true),$source);
        file_put_contents($serverDir.'/services/'.$file,$source);
    }
    foreach(['get_schedule.php?date=2035-01-01','get_upcoming_bookings.php','get_next_booking.php'] as $url) {
        $response=formsHttp('services/'.$url);
        $bookings=isset($response['next_booking'])?[$response['next_booking']]:($response['bookings']??[]);
        formsAssert(!empty($response['success']) && count($bookings)===1,'Actual booking read endpoint stays company scoped: '.$url);
        formsAssert($bookings[0]['form_answers'][0]['label']==='Kvadratmeter' && $bookings[0]['form_answers'][0]['value']==='120.5','Read endpoint exposes readable saved custom answer: '.$url);
    }
    // Use actual decision endpoint against disposable tables, never live mail.
    $setup->exec("CREATE TABLE email_configs(company_id CHAR(36),from_email VARCHAR(255))");
    $setup->exec("INSERT INTO email_configs VALUES('a','sender@example.test')");
    $setup->exec("CREATE TABLE email_templates(id CHAR(36),company_id CHAR(36),template_key VARCHAR(100),subject_template TEXT,body_template TEXT,is_active INT)");
    $setup->exec("INSERT INTO email_templates VALUES('template','a','services_response','{{service_name}}: {{response_status}}','{{customer_name}} {{status}} {{address}}',1)");
    $setup->exec("CREATE TABLE email_queue(id CHAR(36),company_id CHAR(36),recipient_email VARCHAR(255),from_email VARCHAR(255),
        subject TEXT,body TEXT,template_id CHAR(36),module_source VARCHAR(50),source_id CHAR(36),status VARCHAR(20),
        priority INT,scheduled_at DATETIME,created_at DATETIME,updated_at DATETIME)");
    $setup->exec("INSERT INTO tenant_customers(id,company_id,first_name,last_name,email,phone,address_street,address_zip,address_city)
        VALUES('c','a','Test','Kunde','kunde@example.test','12345678','Kundegata 2','0123','Oslo')");
    $setup->exec("UPDATE reservation_services SET required_address=0,price=0 WHERE id='service' AND company_id='a'");
    require_once $root.'/includes/service_booking_flow.php';
    serviceBookingRequireCustomerAddress($db,'a','service',[],'c');
    $missingAddress=false;
    try { serviceBookingRequireCustomerAddress($db,'a','service',['street_address'=>'Ny gate'],'unknown'); }
    catch (InvalidArgumentException $e) { $missingAddress=true; }
    formsAssert($missingAddress,'Customer workplace requires a complete submitted or saved address');
    serviceBookingRequireCustomerAddress($db,'a','service',[
        'street_address'=>'Ny gate','postal_code'=>'0456','city'=>'Bergen'
    ]);
    $setup->exec("UPDATE service_bookings SET status='pending' WHERE id='booking-a'");
    $source=file_get_contents($root.'/api/services/respond_booking.php');
    $source=str_replace('session_start();','session_start();$_SESSION["company_id"]="a";$_SESSION["tenant_admin_id"]="admin";',$source);
    $source=preg_replace("~require_once __DIR__\\s*\\.\\s*'/(?:\\.\\./)+config/database.php';~",$bootstrap,$source);
    $source=preg_replace_callback("~__DIR__\\s*\\.\\s*'/(?:\\.\\./)+includes/([^']+)'~",static fn($m)=>var_export($root.'/includes/'.$m[1],true),$source);
    file_put_contents($serverDir.'/services/respond_booking.php',$source);
    $upcoming=formsHttp('services/get_upcoming_bookings.php');
    $booking=$upcoming['bookings'][0];
    formsAssert($booking['can_respond'] && $booking['work_address']['kind']==='customer'
        && str_contains($booking['work_address']['address'],'Kundegata 2'),'Free booking uses customer profile and can respond');
    $payload=['booking_id'=>'booking-a','action'=>'approve','csrf_token'=>$upcoming['csrf_token']];
    $bad=formsHttp('services/respond_booking.php',array_replace($payload,['csrf_token'=>'bad']));
    formsAssert(empty($bad['success']),'Response rejects CSRF');
    $bad=formsHttp('services/respond_booking.php',array_replace($payload,['booking_id'=>'booking-b']));
    formsAssert(empty($bad['success']),'Response rejects foreign tenant');
    $setup->exec("UPDATE email_templates SET is_active=0");
    $bad=formsHttp('services/respond_booking.php',$payload);
    formsAssert(empty($bad['success']) && $setup->query("SELECT status FROM service_bookings WHERE id='booking-a'")->fetchColumn()==='pending','No template rolls back decision');
    $setup->exec("UPDATE email_templates SET is_active=1");
    $ok=formsHttp('services/respond_booking.php',$payload);
    formsAssert(!empty($ok['success']),'Actual free booking approval');
    formsAssert($setup->query("SELECT status FROM service_bookings WHERE id='booking-a'")->fetchColumn()==='confirmed','Approval persisted');
    $mail=$setup->query('SELECT * FROM email_queue')->fetchAll(PDO::FETCH_ASSOC);
    formsAssert(count($mail)===1 && str_contains($mail[0]['body'],'Godkjent') && $mail[0]['template_id']==='template','Correct response template queued');
    $again=formsHttp('services/respond_booking.php',$payload);
    formsAssert(!empty($again['success']) && (int)$setup->query('SELECT COUNT(*) FROM email_queue')->fetchColumn()===1,'Repeat approval does not resend');
    $setup->exec("UPDATE service_bookings SET status='pending' WHERE id='booking-a'");
    $rejected=formsHttp('services/respond_booking.php',array_replace($payload,['action'=>'reject']));
    formsAssert(!empty($rejected['success']) && $setup->query("SELECT status FROM service_bookings WHERE id='booking-a'")->fetchColumn()==='cancelled','Free booking rejection');
    formsAssert(str_contains((string)$setup->query("SELECT body FROM email_queue WHERE body LIKE '%Avslått%'")->fetchColumn(),'Avslått'),'Rejection uses same response template');
    $setup->exec("UPDATE service_bookings SET status='pending',payment_status='paid' WHERE id='booking-a'");
    $bad=formsHttp('services/respond_booking.php',array_replace($payload,['action'=>'reject']));
    formsAssert(empty($bad['success']),'Paid booking cannot be rejected through free decision');
    formsHttp('services/get_upcoming_bookings.php');
    formsAssert($setup->query("SELECT status FROM service_bookings WHERE id='booking-a'")->fetchColumn()==='confirmed','Persisted paid booking automatically confirms');
    formsAssert($setup->query("SELECT status FROM service_bookings WHERE id='booking-b'")->fetchColumn()==='confirmed','Foreign booking untouched');
}
