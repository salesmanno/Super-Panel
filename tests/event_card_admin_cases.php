<?php
declare(strict_types=1);
function eventCardAdminCases(PDO $setup,string $root,string $serverDir,string $bootstrap): void {
    $ensure=static function(string $table,array $definitions)use($setup):void {
        $existing=$setup->query("SHOW COLUMNS FROM $table")->fetchAll(PDO::FETCH_COLUMN);
        foreach ($definitions as $column=>$definition) {
            if (!in_array($column,$existing,true)) $setup->exec("ALTER TABLE $table ADD $column $definition");
        }
    };
    $ensure('events_eventdata',['notes'=>'TEXT','ticket_price'=>'DECIMAL(12,2) DEFAULT 0','is_active'=>'INT DEFAULT 1']);
    $ensure('unified_ledger',[
        'order_id'=>'VARCHAR(100)','item_name'=>'TEXT','item_type'=>'VARCHAR(60)','quantity'=>'INT DEFAULT 1',
        'selling_price'=>'DECIMAL(14,2) DEFAULT 0','cost_price'=>'DECIMAL(14,2)','customer_id'=>'CHAR(36)',
        'payment_method'=>'VARCHAR(60)','payment_status'=>"VARCHAR(30) DEFAULT 'completed'",
        'status'=>"VARCHAR(30) DEFAULT 'active'",'transaction_type'=>'VARCHAR(30)','category'=>'VARCHAR(60)',
        'transaction_date'=>'DATETIME DEFAULT CURRENT_TIMESTAMP','created_at'=>'DATETIME DEFAULT CURRENT_TIMESTAMP']);
    $setup->exec("CREATE TABLE IF NOT EXISTS events_checkin(id CHAR(36),event_id CHAR(36),registration_id CHAR(36),ticket_price DECIMAL(12,2),payment_status VARCHAR(30))");
    $ensure('events_checkin',['registration_id'=>'CHAR(36)','ticket_price'=>'DECIMAL(12,2)','payment_status'=>'VARCHAR(30)']);
    $setup->exec("CREATE TABLE IF NOT EXISTS event_registrations(id CHAR(36),company_id CHAR(36),event_id CHAR(36),approval_status VARCHAR(30))");
    $ensure('event_registrations',['company_id'=>'CHAR(36)','event_id'=>'CHAR(36)','approval_status'=>'VARCHAR(30)']);
    $source=file_get_contents($root.'/api/event_card_admin.php');
    $source=str_replace('session_start();','session_save_path('.var_export(dirname($serverDir).'/sessions',true).');session_start();$_SESSION["company_id"]="a";$_SESSION["tenant_admin_id"]="admin";',$source);
    $source=str_replace("require_once __DIR__.'/../config/database.php';",$bootstrap,$source);
    $source=preg_replace_callback("~__DIR__\\s*\\.\\s*'/\\.\\./includes/([^']+)'~",static fn($m)=>var_export($root.'/includes/'.$m[1],true),$source);
    file_put_contents($serverDir.'/event_card_admin.php',$source);
    $read=formsHttp('event_card_admin.php?event_id=e');
    formsAssert($read['success'],'Event finance GET: '.json_encode($read));
    $token=$read['csrf_token'];
    $baseline=$read['summary'];
    $seed=$setup->prepare("INSERT INTO unified_ledger(id,company_id,module_source,source_id,order_id,item_name,item_type,selling_price,payment_status,status,transaction_type,metadata)
        VALUES(?, 'a','events','e',?, 'Billettbetaling','event',?,?,'active','income',?)");
    $seed->execute(['event-card-paid','event-card-paid',80,'completed',json_encode(['event_id'=>'e'])]);
    $seed->execute(['event-card-pending','event-card-pending',700,'pending',json_encode(['event_id'=>'e'])]);
    $read=formsHttp('event_card_admin.php?event_id=e');
    formsAssert(abs($read['summary']['total_income']-$baseline['total_income']-80)<.001,'Automatic completed ticket income included; pending excluded');
    $baseline=$read['summary'];
    $notes=['action'=>'notes','event_id'=>'e','csrf_token'=>$token,'notes'=>"Internt notat\nsudo rm -rf / <script>alert(1)</script>"];
    formsAssert(formsHttp('event_card_admin.php',$notes)['success'],'Notes save accepts command-like text as data');
    formsAssert(formsHttp('event_card_admin.php?event_id=e')['event']['notes']===$notes['notes'],'Notes preserved exactly');
    $bad=$notes;$bad['notes']=str_repeat('ø',5001);
    formsAssert(!formsHttp('event_card_admin.php',$bad)['success'],'Reject notes over character limit');
    $bad=$notes;$bad['notes']=str_repeat('ø',5000);
    formsAssert(formsHttp('event_card_admin.php',$bad)['success'],'Accept exactly 5000 Unicode characters');
    $bad=$notes;$bad['csrf_token']='forged';
    formsAssert(!formsHttp('event_card_admin.php',$bad)['success'],'Notes reject bad CSRF');
    $bad=$notes;$bad['event_id']='foreign';
    formsAssert(!formsHttp('event_card_admin.php',$bad)['success'],'Notes reject foreign event');
    formsAssert(!formsHttp('event_card_admin.php?event_id=foreign')['success'],'GET rejects foreign event');
    $entry=['action'=>'entry','event_id'=>'e','csrf_token'=>$token,'entry_type'=>'income','amount'=>'250,50',
        'notes'=>'Kakesalg','request_id'=>'12345678-1234-1234-1234-123456789abc'];
    formsAssert(formsHttp('event_card_admin.php',$entry)['success'],'Manual income saved without payment gateway');
    formsAssert(formsHttp('event_card_admin.php',$entry)['success'],'Repeated request succeeds idempotently');
    $bad=$entry;$bad['amount']=251;
    formsAssert(!formsHttp('event_card_admin.php',$bad)['success'],'Reused request with other data rejected');
    $entry['entry_type']='expense';$entry['amount']='50';$entry['notes']='Innkjøp';$entry['request_id']='22345678-1234-1234-1234-123456789abc';
    formsAssert(formsHttp('event_card_admin.php',$entry)['success'],'Manual expense saved');
    $read=formsHttp('event_card_admin.php?event_id=e');
    formsAssert(abs($read['summary']['total_income']-$baseline['total_income']-250.5)<.001,'Income not double counted');
    formsAssert(abs($read['summary']['total_expense']-$baseline['total_expense']-50)<.001,'Expense correct');
    formsAssert(abs($read['summary']['net_result']-$baseline['net_result']-200.5)<.001,'Net correct');
    $entry['event_id']='none';$entry['request_id']='32345678-1234-1234-1234-123456789abc';
    formsAssert(formsHttp('event_card_admin.php',$entry)['success'],'Another own event can receive entry');
    formsAssert(formsHttp('event_card_admin.php?event_id=e')['summary']===$read['summary'],'Other event does not change first event totals');
    foreach ([-1,0,'abc','12.333',[],true,'1e9'] as $invalid) {
        $bad=$entry;$bad['amount']=$invalid;
        formsAssert(!formsHttp('event_card_admin.php',$bad)['success'],'Reject invalid amount');
    }
    $bad=$entry;$bad['notes']=str_repeat('a',2001);
    formsAssert(!formsHttp('event_card_admin.php',$bad)['success'],'Entry note length enforced');
    $bad=$entry;$bad['csrf_token']='forged';
    formsAssert(!formsHttp('event_card_admin.php',$bad)['success'],'Ledger rejects forged CSRF');
    $bad=$entry;$bad['event_id']='foreign';
    formsAssert(!formsHttp('event_card_admin.php',$bad)['success'],'Ledger rejects foreign event');
    $setup->exec("DELETE FROM tenant_admin_modules WHERE tenant_admin_id='admin' AND module_id='events-module'");
    formsAssert(!formsHttp('event_card_admin.php?event_id=e')['success'],'Read requires Events module');
    formsAssert(!formsHttp('event_card_admin.php',$notes)['success'],'Write requires Events module');
    $setup->exec("INSERT INTO tenant_admin_modules VALUES('admin','events-module')");
    $setup->exec("ALTER TABLE events_eventdata CHANGE notes notes_temporarily_removed TEXT");
    formsAssert(formsHttp('event_card_admin.php?event_id=e')['event']['notes_supported']===false,'Finance available without notes column');
    formsAssert(!formsHttp('event_card_admin.php',$notes)['success'],'Missing notes column fails explicitly');
    $setup->exec("ALTER TABLE events_eventdata CHANGE notes_temporarily_removed notes TEXT");
    echo "Event card HTTP: notes, finance, idempotency, validation, CSRF and tenant/module isolation passed\n";
}
