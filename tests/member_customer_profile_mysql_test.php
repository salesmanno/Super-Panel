<?php
declare(strict_types=1);
[$script,$root,$tmp]=$argv;
require_once $root.'/includes/member_customer_profile.php';
$socket=$tmp.'/mysql.sock';
$dsn='mysql:unix_socket='.$socket.';dbname=fixture';
$db=new PDO('mysql:unix_socket='.$socket,'root','',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$db->exec("CREATE DATABASE fixture CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci; USE fixture;
    CREATE TABLE tenant_companies(id CHAR(36) PRIMARY KEY,is_active TINYINT);
    INSERT INTO tenant_companies VALUES('a',1),('b',1);
    CREATE TABLE tenant_admins(id CHAR(36),company_id CHAR(36),is_active TINYINT,tenant_staff_id CHAR(36),tenant_supervisor TINYINT);
    INSERT INTO tenant_admins VALUES('admin','a',1,NULL,0);
    CREATE TABLE system_modules(id CHAR(36),module_key VARCHAR(50),name VARCHAR(100),is_active TINYINT);
    INSERT INTO system_modules VALUES('membership','membership','Medlemskap',1);
    CREATE TABLE tenant_admin_modules(tenant_admin_id CHAR(36),module_id CHAR(36));
    INSERT INTO tenant_admin_modules VALUES('admin','membership');
    CREATE TABLE tenant_company_modules(company_id CHAR(36),module_id CHAR(36),is_active TINYINT);
    CREATE TABLE membership_members(id CHAR(36),company_id CHAR(36),customer_id CHAR(36),status VARCHAR(20),expiration_date DATE);
    CREATE TABLE tenant_customers(id CHAR(36) PRIMARY KEY,company_id CHAR(36),customer_code VARCHAR(100),
        first_name VARCHAR(255),last_name VARCHAR(255),email VARCHAR(255),phone VARCHAR(50),date_of_birth DATE,
        company_name VARCHAR(255),address_street VARCHAR(255),address_city VARCHAR(255),address_zip VARCHAR(50),
        address_country VARCHAR(100),customer_type VARCHAR(20),status VARCHAR(50),source VARCHAR(100),
        payment_status TINYINT,notes TEXT,created_at DATETIME DEFAULT CURRENT_TIMESTAMP,updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO tenant_customers(id,company_id,customer_code,first_name,last_name,email,phone,customer_type,status,source,payment_status)
        VALUES('c1','a','C-1','Test','Medlem','legacy@example.test','12345678','individual','active','membership',1),
              ('foreign','b','C-2','Annen','Kunde','other@example.test','87654321','individual','active','membership',1);
    INSERT INTO membership_members VALUES('m1','a','c1','active','2027-01-01'),('m2','a','c1','active','2028-01-01'),
        ('foreign-member','b','foreign','active','2027-01-01'),('missing','a',NULL,'active','2027-01-01');
    CREATE TABLE unified_ledger(id INT,company_id CHAR(36),source_id CHAR(36),selling_price DECIMAL(12,2));
    INSERT INTO unified_ledger VALUES(1,'a','m1',250);
    CREATE TABLE historical_snapshot(id INT,email VARCHAR(255));INSERT INTO historical_snapshot VALUES(1,'history@example.test');");
$db->exec(file_get_contents($root.'/db_migrations/tenant_customer_contacts_setup.sql'));
$db->exec("INSERT INTO tenant_customer_contacts VALUES
    ('primary','c1','email','primary@example.test','primary@example.test',1,'2026-01-01','2026-01-01'),
    ('secondary','c1','email','extra@example.test','extra@example.test',0,NULL,'2026-01-01')");
$membershipBefore=$db->query('SELECT * FROM membership_members ORDER BY id')->fetchAll(PDO::FETCH_ASSOC);
$ledgerBefore=$db->query('SELECT * FROM unified_ledger')->fetchAll(PDO::FETCH_ASSOC);
$app=$tmp.'/app';
foreach (['api','config'] as $directory) mkdir($app.'/'.$directory,0700,true);
symlink($root.'/includes',$app.'/includes');
copy($root.'/api/member_customer_profile.php',$app.'/api/member_customer_profile.php');
file_put_contents($app.'/config/database.php','<?php function getDBConnection(){return new PDO('.var_export($dsn,true).',"root","",[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);}');
file_put_contents($app.'/session.php','<?php session_start();$_SESSION=["tenant_admin_id"=>"admin","company_id"=>"a"];echo "ok";');
$db=null; // No inherited live PDO socket.
$listener=stream_socket_server('tcp://127.0.0.1:0',$errno,$errstr);
$port=(int)substr(strrchr(stream_socket_get_name($listener,false),':'),1);fclose($listener);
$process=proc_open([PHP_BINARY,'-d','display_errors=0','-S','127.0.0.1:'.$port,'-t',$app],
    [0=>['pipe','r'],1=>['file',$tmp.'/php.log','a'],2=>['file',$tmp.'/php.log','a']],$pipes,$app);
fclose($pipes[0]);
$base='http://127.0.0.1:'.$port;
$checks=0;
$check=function(bool $ok,string $message)use(&$checks){if(!$ok)throw new RuntimeException($message);$checks++;};
try {
    for($n=0;$n<100;$n++){if(@file_get_contents($base.'/session.php')!==false)break;usleep(50000);}
    file_get_contents($base.'/session.php');$cookie='';
    foreach($http_response_header as $header) if(preg_match('/^Set-Cookie: ([^;]+)/i',$header,$m))$cookie=$m[1];
    $check($cookie!=='','Missing session');
    $request=function(?array $body=null,string $member='m1',bool $authenticated=true,string $method='')use($base,$cookie):array{
        $context=stream_context_create(['http'=>['method'=>$method?:($body===null?'GET':'POST'),
            'header'=>"Content-Type: application/json\r\n".($authenticated?"Cookie: $cookie\r\n":''),
            'content'=>$body===null?'':json_encode($body),'ignore_errors'=>true,'timeout'=>10]]);
        $raw=file_get_contents($base.'/api/member_customer_profile.php?member_id='.urlencode($member),false,$context);
        preg_match('/\s(\d{3})\s/',$http_response_header[0],$m);
        return [(int)$m[1],json_decode($raw,true,512,JSON_THROW_ON_ERROR)];
    };
    $db=new PDO($dsn,'root','',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
    [$status,$read]=$request();
    $check($status===200&&$read['profile']['email']==='primary@example.test','Primary contact missing');
    $check($read['profile']['customer_id']==='c1'&&!isset($read['profile']['company_id']),'Profile projection');
    $payload=['member_id'=>'m1','version'=>$read['version'],'csrf_token'=>$read['csrf_token'],'fields'=>[
        'first_name'=>'Oppdatert','last_name'=>'Medlem','date_of_birth'=>'1992-02-29','company_name'=>'Eksempel',
        'address_street'=>'Testveien 2','address_city'=>'Oslo','address_zip'=>'0123','address_country'=>'Norge',
        'customer_type'=>'individual','status'=>'active','notes'=>"Notat\nsudo rm -rf er tekst",
        'email'=>'updated@example.test','phone'=>'+47 12345678']];
    [$status,$saved]=$request($payload);
    $check($status===200&&$saved['success']&&$saved['changed'],'Batch save failed: '.json_encode($saved));
    foreach($payload['fields'] as $field=>$value)$check($saved['profile'][$field]===$value,'Field not persisted: '.$field);
    $check($db->query("SELECT email FROM tenant_customers WHERE id='c1'")->fetchColumn()==='updated@example.test','Legacy contact not synchronized');
    $check((int)$db->query("SELECT COUNT(*) FROM tenant_customer_contacts WHERE id='secondary'")->fetchColumn()===1,'Secondary contact lost');
    [$status,$otherPlan]=$request(null,'m2');
    $check($otherPlan['profile']['first_name']==='Oppdatert','Shared customer not updated across plans');
    $payload['version']=$saved['version'];
    [$status,$noop]=$request($payload);
    $check($status===200&&!$noop['changed']&&$noop['version']===$saved['version'],'No-op changed profile');
    $db->exec("UPDATE tenant_customers SET notes='Concurrent edit' WHERE id='c1'");
    [$status,$stale]=$request($payload);
    $check($status===409&&!$stale['success'],'Stale update not rejected');
    $check($db->query("SELECT notes FROM tenant_customers WHERE id='c1'")->fetchColumn()==='Concurrent edit','Stale write overwrote data');
    [$status,$current]=$request();$payload['version']=$current['version'];
    foreach ([
        ['date_of_birth'=>'1991-02-29'],['date_of_birth'=>'2099-01-01'],['date_of_birth'=>'01019012345'],
        ['email'=>'invalid'],['phone'=>str_repeat('1',51)],['notes'=>str_repeat('æ',5001)],['company_id'=>'b'],
        ['payment_status'=>'0'],['customer_code'=>'other'],['notes'=>['array']]
    ] as $bad) {
        [$status,$error]=$request(array_replace($payload,['fields'=>$bad]));
        $check($status===400&&!$error['success'],'Invalid/system field accepted: '.json_encode($bad));
    }
    [$status]=$request(array_replace($payload,['csrf_token'=>'wrong']));$check($status===403,'CSRF missing');
    [$status]=$request(null,'m1',false);$check($status===401,'Unauthenticated read');
    [$status]=$request(null,'foreign-member');$check($status===404,'Other tenant read');
    [$status]=$request(array_replace($payload,['member_id'=>'foreign-member']));$check($status===404,'Other tenant write');
    [$status]=$request(null,'missing');$check($status===404,'Missing customer link');
    [$status]=$request(null,'m1',true,'DELETE');$check($status===405,'Unexpected method');
    [$status,$cleared]=$request(array_replace($payload,['fields'=>['date_of_birth'=>'','email'=>'','phone'=>'','notes'=>'']]));
    $check($status===200&&$cleared['profile']['date_of_birth']===null&&empty($cleared['profile']['email'])&&empty($cleared['profile']['phone']),'Clearing optional values failed');
    $check($db->query('SELECT * FROM membership_members ORDER BY id')->fetchAll(PDO::FETCH_ASSOC)===$membershipBefore,'Membership changed');
    $check($db->query('SELECT * FROM unified_ledger')->fetchAll(PDO::FETCH_ASSOC)===$ledgerBefore,'Ledger changed');
    $check($db->query('SELECT email FROM historical_snapshot')->fetchColumn()==='history@example.test','Historical snapshot changed');
    $db->exec("DELETE FROM tenant_admin_modules WHERE tenant_admin_id='admin'");
    [$status]=$request();$check($status===403,'Revoked module still permits reading');
    [$status]=$request(array_replace($payload,['version'=>$cleared['version']]));$check($status===403,'Revoked module still permits editing');
    echo "Member customer profile: $checks checks passed (all fields, contacts, no-op, conflicts, validation, tenant/module/CSRF, unchanged membership and accounting).\n";
} finally {
    proc_terminate($process);proc_close($process);
}
