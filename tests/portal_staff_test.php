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
    'tenant_staff(id VARCHAR(36) PRIMARY KEY,company_id TEXT,name TEXT,first_name TEXT,last_name TEXT,email TEXT,phone TEXT,job_title TEXT,department TEXT,is_active INT)',
    'tenant_admins(id VARCHAR(36) PRIMARY KEY,company_id TEXT,tenant_staff_id TEXT,username TEXT,role TEXT,is_active INT,tenant_supervisor INT)',
    'tenant_admin_sessions(tenant_admin_id TEXT,is_active INT,logout_at TEXT)',
    'system_modules(id TEXT,name TEXT,module_key TEXT,is_active INT)',
    'tenant_company_modules(company_id TEXT,module_id TEXT,is_active INT)',
    'tenant_admin_modules(tenant_admin_id TEXT,module_id TEXT)',
    'audit_logs(id TEXT,company_id TEXT,user_id TEXT,user_type TEXT,user_email TEXT,action TEXT,resource_type TEXT,resource_id TEXT,resource_name TEXT,old_values TEXT,new_values TEXT,severity TEXT,performed_at TEXT,module TEXT)',
] as $definition)$db->exec('CREATE TABLE '.$definition);
$db->exec("INSERT INTO tenant_companies VALUES('a','Firma A',1),('b','Firma B',1);
INSERT INTO tenant_staff VALUES
('boss','a','Veileder','Vei','Leder','boss@example.test','','','',1),
('staff','a','Gammelt navn','Ada','Eksempel','ada@example.test','','','',1),
('other','b','Annen','Annen','Bedrift','other@example.test','','','',1);
INSERT INTO tenant_admins VALUES
('admin','a','boss','veileder','admin',1,1),
('account','a','staff','ada','admin',1,0);
INSERT INTO tenant_admin_sessions VALUES('account',1,NULL);");
$db->exec("INSERT INTO system_modules VALUES('web','Website','website',1),('site','Ditt Nettsted','ditt_nettsted',1);
INSERT INTO tenant_company_modules VALUES('a','web',1),('a','site',1)");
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
ok(count(portalStaffList($db,'a'))===2,'Cross-tenant staff leaked');
refuse(fn()=>portalStaffList($db,'b'),'Cross-tenant supervisor allowed');
refuse(fn()=>entityFormRequireCsrf(['csrf_token'=>'wrong']),'CSRF accepted');
entityFormRequireCsrf(['csrf_token'=>'fixture']);
$values=['first_name'=>'Ada','last_name'=>'Endret','email'=>'ada@example.test','phone'=>'12345678','job_title'=>'Medarbeider','department'=>'Drift'];
$result=change($db,['action'=>'update','id'=>'staff','version'=>version($db,'staff'),'values'=>$values]);
ok($result['changed'] && row($db,'staff')['name']==='Ada Endret','Staff names did not update');
$audits=(int)$db->query('SELECT COUNT(*) FROM audit_logs')->fetchColumn();
$result=change($db,['action'=>'update','id'=>'staff','version'=>version($db,'staff'),'values'=>$values]);
ok(!$result['changed'] && (int)$db->query('SELECT COUNT(*) FROM audit_logs')->fetchColumn()===$audits,'No-op created audit');
refuse(fn()=>change($db,['action'=>'update','id'=>'staff','version'=>'stale','values'=>$values]),'Stale edit accepted');
refuse(fn()=>change($db,['action'=>'update','id'=>'other','version'=>version($db,'other'),'values'=>$values]),'Foreign staff changed');
refuse(fn()=>change($db,['action'=>'deactivate','id'=>'boss','version'=>version($db,'boss')]),'Supervisor/self removed');
refuse(fn()=>change($db,['action'=>'create','values'=>array_replace($values,['email'=>'not email'])]),'Invalid email accepted');
$new=change($db,['action'=>'create','values'=>$values]);
ok(strlen($new['id'])===36 && row($db,$new['id'])['company_id']==='a','Wrong new staff scope/id');
$removed=change($db,['action'=>'deactivate','id'=>'staff','version'=>version($db,'staff')]);
ok($removed['changed'] && (int)row($db,'staff')['is_active']===0,'Staff not deactivated');
ok((int)$db->query("SELECT is_active FROM tenant_admins WHERE id='account'")->fetchColumn()===0,'Linked login stayed active');
ok((int)$db->query("SELECT is_active FROM tenant_admin_sessions WHERE tenant_admin_id='account'")->fetchColumn()===0,'Linked session stayed active');
ok(row($db,'other')['first_name']==='Annen','Other company modified');
$_SESSION['tenant_admin_id']='account';
refuse(fn()=>portalStaffList($db,'a'),'Inactive non-supervisor allowed');
$_SESSION['tenant_admin_id']='admin';
$db->exec('DROP TABLE audit_logs');
refuse(fn()=>change($db,['action'=>'update','id'=>$new['id'],'version'=>version($db,$new['id']),
    'values'=>array_replace($values,['first_name'=>'Rollback'])]),'Audit failure accepted');
ok(row($db,$new['id'])['first_name']==='Ada','Audit failure did not roll back edit');
echo "Staff fixture passed: tenant scope, CSRF, supervisor, validation, stale edits, no-op, CRUD, login deactivation and audit rollback.\n";
