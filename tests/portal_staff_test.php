<?php
declare(strict_types=1);
// Disposable SQLite/MySQL fixtures only: no app DB config or real customer data.
require_once __DIR__.'/../includes/portal_staff.php';
require_once __DIR__.'/../includes/entity_form_fields.php';
class StaffFixturePDO extends PDO {
    public function __construct() {
        $temp=$GLOBALS['argv'][1]??'';
        if ($temp!=='') {
            if (!str_starts_with($temp,'/tmp/portal-users-mysql.')) throw new RuntimeException('Disposable database only.');
            parent::__construct('mysql:unix_socket='.$temp.'/mysql.sock','root','');
            $this->exec('CREATE DATABASE portal_staff_fixture');
            $this->exec('USE portal_staff_fixture');
        } else parent::__construct('sqlite::memory:');
        $this->setAttribute(PDO::ATTR_ERRMODE,PDO::ERRMODE_EXCEPTION);
    }
    public function prepare(string $query,array $options=[]): PDOStatement|false {
        return parent::prepare($this->getAttribute(PDO::ATTR_DRIVER_NAME)==='sqlite'?str_replace(' FOR UPDATE','',$query):$query,$options);
    }
}
function ok(bool $value,string $message): void { if(!$value)throw new RuntimeException($message); }
function refuse(callable $run,string $message): void {
    try{$run();}catch(DomainException|InvalidArgumentException|TenantAuditException $e){return;}
    throw new RuntimeException($message);
}
$db=new StaffFixturePDO;
foreach([
    'tenant_companies(id VARCHAR(36) PRIMARY KEY,name TEXT,is_active INT)',
    'tenant_staff(id VARCHAR(36) PRIMARY KEY,company_id TEXT,name TEXT,first_name TEXT,last_name TEXT,email TEXT,phone TEXT,job_title TEXT,department TEXT,address_street TEXT,address_zip TEXT,address_city TEXT,address_country TEXT,is_active INT,noreply_recipient INT DEFAULT 0)',
    'tenant_admins(id VARCHAR(36) PRIMARY KEY,company_id TEXT,tenant_staff_id TEXT,username TEXT,email TEXT,password_hash TEXT,role TEXT,is_active INT,tenant_supervisor INT)',
    'tenant_admin_sessions(tenant_admin_id TEXT,session_id TEXT,is_active INT,logout_at TEXT)',
    'system_modules(id TEXT,name TEXT,module_key TEXT,is_active INT)',
    'tenant_company_modules(company_id TEXT,module_id TEXT,is_active INT)',
    'tenant_admin_modules(tenant_admin_id TEXT,module_id TEXT,granted_by TEXT,granted_at TEXT)',
    'email_queue(id VARCHAR(36) PRIMARY KEY,company_id TEXT,recipient_email TEXT,subject TEXT,body TEXT,module_source TEXT,source_id TEXT,status TEXT,priority INT)',
    'audit_logs(id TEXT,company_id TEXT,user_id TEXT,user_type TEXT,user_email TEXT,action TEXT,resource_type TEXT,resource_id TEXT,resource_name TEXT,old_values TEXT,new_values TEXT,severity TEXT,performed_at TEXT,module TEXT)',
] as $definition)$db->exec('CREATE TABLE '.$definition);
$bossHash=password_hash('BossPassword123!',PASSWORD_DEFAULT);
$adaHash=password_hash('AdaPassword123!',PASSWORD_DEFAULT);
$db->exec("INSERT INTO tenant_companies VALUES('a','Firma A',1),('b','Firma B',1);
INSERT INTO tenant_staff VALUES
('boss','a','Veileder','Vei','Leder','boss@example.test','','','','','','','',1,0),
('staff','a','Gammelt navn','Ada','Eksempel','ada@example.test','','','','Storgata 1','0150','Oslo','Norge',1,0),
('other','b','Annen','Annen','Bedrift','other@example.test','','','','','','','',1,1);");
$stmt=$db->prepare("INSERT INTO tenant_admins VALUES(?,?,?,?,?,?,?,?,?)");
$stmt->execute(['admin','a','boss','veileder','boss@example.test',$bossHash,'admin',1,1]);
$stmt->execute(['account','a','staff','ada','ada@example.test',$adaHash,'admin',1,0]);
$db->exec("INSERT INTO tenant_admin_sessions VALUES('account','other-sess',1,NULL),('admin','boss-sess',1,NULL);");
$db->exec("INSERT INTO system_modules VALUES('web','Website','website',1),('site','Ditt Nettsted','ditt_nettsted',1),('sales','Salg','sales',1),('events','Arrangementer','events',1),('rental','Utleie','rental',1);
INSERT INTO tenant_company_modules VALUES('a','web',1),('a','site',1),('a','sales',1),('a','events',1),('b','rental',1);");
$db->exec("INSERT INTO audit_logs VALUES
('log-1','a','account','tenant_admin','ada@example.test','sales.order_created','sales_orders','ord-1','Ordre #1','{}','{}','info','2026-12-09 14:15:00','sales'),
('log-2','b','account','tenant_admin','ada@example.test','rental.update','rental_objects','r-1','Fremmed firma','{}','{}','info','2026-12-09 14:20:00','rental');");
$_SESSION=['tenant_admin_id'=>'admin','company_id'=>'a','entity_form_csrf'=>'fixture'];
$_SERVER['REQUEST_METHOD']='POST';
function row(PDO $db,string $id): array {
    $q=$db->prepare('SELECT * FROM tenant_staff WHERE id=?');$q->execute([$id]);return $q->fetch(PDO::FETCH_ASSOC);
}
function version(PDO $db,string $id): string {return hash('sha256',json_encode(row($db,$id),JSON_THROW_ON_ERROR));}
function change(PDO $db,array $input): array {
    $db->beginTransaction();
    try{$result=portalStaffChange($db,'a',$input);$db->commit();return $result;}
    catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
}

// Existing supervisor CRUD & tenant isolation tests
ok(count(portalStaffList($db,'a'))===2,'Cross-tenant staff leaked');
refuse(fn()=>portalStaffList($db,'b'),'Cross-tenant supervisor allowed');
refuse(fn()=>entityFormRequireCsrf(['csrf_token'=>'wrong']),'CSRF accepted');
entityFormRequireCsrf(['csrf_token'=>'fixture']);
$values=['first_name'=>'Ada','last_name'=>'Endret','email'=>'ada@example.test','phone'=>'12345678','job_title'=>'Medarbeider','department'=>'Drift','address_street'=>'Nyveien 9','address_zip'=>'5000','address_city'=>'Bergen','address_country'=>'Norge'];
$result=change($db,['action'=>'update','id'=>'staff','version'=>version($db,'staff'),'values'=>$values]);
ok($result['changed'] && row($db,'staff')['name']==='Ada Endret' && row($db,'staff')['address_city']==='Bergen','Staff names/address did not update');
$audits=(int)$db->query('SELECT COUNT(*) FROM audit_logs')->fetchColumn();
$result=change($db,['action'=>'update','id'=>'staff','version'=>version($db,'staff'),'values'=>$values]);
ok(!$result['changed'] && (int)$db->query('SELECT COUNT(*) FROM audit_logs')->fetchColumn()===$audits,'No-op created audit');
refuse(fn()=>change($db,['action'=>'update','id'=>'staff','version'=>'stale','values'=>$values]),'Stale edit accepted');
refuse(fn()=>change($db,['action'=>'update','id'=>'other','version'=>version($db,'other'),'values'=>$values]),'Foreign staff changed');
refuse(fn()=>change($db,['action'=>'deactivate','id'=>'boss','version'=>version($db,'boss')]),'Supervisor/self removed');
refuse(fn()=>change($db,['action'=>'create','values'=>array_replace($values,['email'=>'not email'])]),'Invalid email accepted');

// Supervisor views another staff profile: module grant/revoke, bulk modules_set, activity log, password reset request, set password
$profile=portalStaffProfile($db,'a','staff');
ok($profile['viewer_is_supervisor'] && !$profile['is_self'] && $profile['can_manage_modules'] && $profile['can_transfer_supervisor'],'Supervisor profile flags wrong');
ok($profile['account']['tenant_supervisor']===0,'Target supervisor flag wrong');
ok($profile['activity_total']===1 && count($profile['activity'])===1 && $profile['activity'][0]['id']==='log-1','Supervisor activity log missing or leaked cross-tenant row');
refuse(fn()=>change($db,['action'=>'module_grant','id'=>'staff','module_id'=>'web']),'Website module delegation allowed');
refuse(fn()=>change($db,['action'=>'modules_set','id'=>'staff','module_ids'=>['sales','rental']]),'Out-of-company module allowed in modules_set');
refuse(fn()=>change($db,['action'=>'modules_set','id'=>'staff','module_ids'=>['sales','web']]),'Website module allowed in modules_set');
$bulkGrant=change($db,['action'=>'modules_set','id'=>'staff','module_ids'=>['sales','events']]);
ok($bulkGrant['changed'],'Bulk modules_set grant failed');
$profile=portalStaffProfile($db,'a','staff');
ok(in_array('sales',$profile['account']['modules'],true) && in_array('events',$profile['account']['modules'],true),'Bulk granted modules missing');
$bulkTrim=change($db,['action'=>'modules_set','id'=>'staff','module_ids'=>['sales']]);
ok($bulkTrim['changed'],'Bulk modules_set trim failed');
$profile=portalStaffProfile($db,'a','staff');
ok($profile['account']['modules']===['sales'],'Bulk trim did not leave only sales');
$reqReset=change($db,['action'=>'request_password_reset','id'=>'staff']);
ok($reqReset['changed'] && (int)$db->query("SELECT COUNT(*) FROM email_queue WHERE source_id='account' AND module_source='staff_password_reset'")->fetchColumn()===1,'Password reset request not queued');
$setPw=change($db,['action'=>'set_password','id'=>'staff','new_password'=>'NewSupervisorPass123!']);
ok($setPw['changed'] && password_verify('NewSupervisorPass123!',(string)$db->query("SELECT password_hash FROM tenant_admins WHERE id='account'")->fetchColumn()),'Supervisor set_password failed');

// Non-supervisor self profile & self edit & self password change
$_SESSION['tenant_admin_id']='account';
$selfProfile=portalStaffProfile($db,'a','staff');
ok($selfProfile['is_self'] && !$selfProfile['viewer_is_supervisor'] && !$selfProfile['can_manage_modules'] && !$selfProfile['can_transfer_supervisor'] && $selfProfile['can_change_own_password'],'Self profile flags wrong');
ok(empty($selfProfile['activity']) && $selfProfile['activity_total']===0,'Non-supervisor received activity logs');
refuse(fn()=>portalStaffProfile($db,'a','boss'),'Non-supervisor allowed to view boss profile');
refuse(fn()=>change($db,['action'=>'update','id'=>'boss','version'=>version($db,'boss'),'values'=>$values]),'Non-supervisor allowed to edit boss');
refuse(fn()=>change($db,['action'=>'module_grant','id'=>'staff','module_id'=>'sales']),'Non-supervisor allowed module_grant');
refuse(fn()=>change($db,['action'=>'transfer_supervisor','id'=>'boss']),'Non-supervisor allowed transfer_supervisor');
$selfEdit=change($db,['action'=>'update','id'=>'staff','version'=>version($db,'staff'),'values'=>array_replace($values,['phone'=>'99887766','address_street'=>'Selvgata 4'])]);
ok($selfEdit['changed'] && row($db,'staff')['phone']==='99887766' && row($db,'staff')['address_street']==='Selvgata 4','Self staff update failed');
refuse(fn()=>change($db,['action'=>'change_password','id'=>'staff','current_password'=>'wrong','new_password'=>'AdaNewSecret123!','confirm_password'=>'AdaNewSecret123!']),'Wrong current password accepted');
$pwChanged=change($db,['action'=>'change_password','id'=>'staff','current_password'=>'NewSupervisorPass123!','new_password'=>'AdaNewSecret123!','confirm_password'=>'AdaNewSecret123!']);
ok($pwChanged['changed'] && password_verify('AdaNewSecret123!',(string)$db->query("SELECT password_hash FROM tenant_admins WHERE id='account'")->fetchColumn()),'Self password change failed');

// Supervisor transfer (self = 0, target = 1)
$_SESSION['tenant_admin_id']='admin';
$transferred=change($db,['action'=>'transfer_supervisor','id'=>'staff']);
ok($transferred['changed'] && !empty($transferred['transferred_supervisor']),'Supervisor transfer failed');
ok((int)$db->query("SELECT tenant_supervisor FROM tenant_admins WHERE id='admin'")->fetchColumn()===0,'Old supervisor was not set to 0');
ok((int)$db->query("SELECT tenant_supervisor FROM tenant_admins WHERE id='account'")->fetchColumn()===1,'New supervisor was not set to 1');
// Old supervisor can no longer view target profile
refuse(fn()=>portalStaffProfile($db,'a','staff'),'Demoted supervisor still allowed to view other staff');

// New supervisor can now create & deactivate other staff and view boss
$_SESSION['tenant_admin_id']='account';
$bossProfile=portalStaffProfile($db,'a','boss');
ok($bossProfile['viewer_is_supervisor'] && $bossProfile['can_transfer_supervisor'],'New supervisor cannot view/transfer back');
$new=change($db,['action'=>'create','values'=>array_replace($values,['noreply_recipient'=>1])]);
ok(strlen($new['id'])===36 && row($db,$new['id'])['company_id']==='a','Wrong new staff scope/id');
ok((int)row($db,$new['id'])['noreply_recipient']===1,'New staff noreply_recipient not set');
ok((int)row($db,'other')['noreply_recipient']===1,'Other company noreply_recipient was modified');

// Switching noreply_recipient to another active staff clears the previous one in the same company
$sw=change($db,['action'=>'set_noreply_recipient','id'=>'boss','enabled'=>true]);
ok($sw['changed'] && (int)row($db,'boss')['noreply_recipient']===1 && (int)row($db,$new['id'])['noreply_recipient']===0,'Only one noreply_recipient per company allowed');
ok((int)row($db,'other')['noreply_recipient']===1,'Cross-tenant noreply_recipient leaked');
$pNew=portalStaffProfile($db,'a',$new['id']);
ok($pNew['can_manage_noreply'] && $pNew['current_noreply_recipient']['id']==='boss','current_noreply_recipient profile info wrong');

// Switching back via update clears boss, and deactivating clears noreply_recipient
$updNr=change($db,['action'=>'update','id'=>$new['id'],'version'=>version($db,$new['id']),'values'=>array_replace($values,['noreply_recipient'=>1])]);
ok($updNr['changed'] && (int)row($db,$new['id'])['noreply_recipient']===1 && (int)row($db,'boss')['noreply_recipient']===0,'Update did not transfer noreply_recipient');
$removed=change($db,['action'=>'deactivate','id'=>$new['id'],'version'=>version($db,$new['id'])]);
ok($removed['changed'] && (int)row($db,$new['id'])['is_active']===0 && (int)row($db,$new['id'])['noreply_recipient']===0,'Staff not deactivated or noreply_recipient not cleared');
refuse(fn()=>change($db,['action'=>'set_noreply_recipient','id'=>$new['id'],'enabled'=>true]),'Inactive staff allowed as noreply_recipient');

// Non-manager cannot change noreply_recipient
$_SESSION['tenant_admin_id']='admin';
refuse(fn()=>change($db,['action'=>'set_noreply_recipient','id'=>'boss','enabled'=>true]),'Non-manager allowed set_noreply_recipient');
refuse(fn()=>change($db,['action'=>'update','id'=>'boss','version'=>version($db,'boss'),'values'=>array_replace($values,['first_name'=>'Vei','last_name'=>'Leder','email'=>'boss@example.test','noreply_recipient'=>1])]),'Non-manager allowed noreply_recipient via update');
$_SESSION['tenant_admin_id']='account';

ok(row($db,'other')['first_name']==='Annen','Other company modified');
$db->exec('DROP TABLE audit_logs');
refuse(fn()=>change($db,['action'=>'update','id'=>$new['id'],'version'=>version($db,$new['id']),
    'values'=>array_replace($values,['first_name'=>'Rollback'])]),'Audit failure accepted');
ok(row($db,$new['id'])['first_name']==='Ada','Audit failure did not roll back edit');
echo "Staff fixture passed: self/supervisor profile, noreply_recipient (1 per company), address fields, module grants, password change/reset, supervisor transfer, tenant scope, CSRF, stale edits, CRUD, and audit rollback.\n";
