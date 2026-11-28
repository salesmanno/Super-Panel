<?php
declare(strict_types=1);
require_once __DIR__.'/../includes/portal_promotion.php';
require_once __DIR__.'/../includes/event_email_recipients.php';

// All writes are in an in-memory fixture. Never loads the application DB config.
class PromotionFixturePDO extends PDO {
    public array $sql = [];
    public function __construct() {
        parent::__construct('sqlite::memory:');
        $this->setAttribute(PDO::ATTR_ERRMODE,PDO::ERRMODE_EXCEPTION);
        $this->sqliteCreateFunction('NOW',static fn()=>date('Y-m-d H:i:s'));
    }
    public function prepare(string $query,array $options=[]): PDOStatement|false {
        $this->sql[]=$query;
        return parent::prepare(str_replace(' FOR UPDATE','',$query),$options);
    }
}
function check(bool $ok,string $why): void {if(!$ok)throw new RuntimeException($why);}
function rejects(callable $run,string $why): void {
    try {$run();} catch (DomainException|InvalidArgumentException|OutOfBoundsException|TenantAuditException $e) {return;}
    throw new RuntimeException($why);
}
$db=new PromotionFixturePDO;
foreach ([
    'tenant_companies(id TEXT PRIMARY KEY,name TEXT,is_active INT)',
    'tenant_admins(id TEXT,company_id TEXT,username TEXT,role TEXT,tenant_staff_id TEXT,is_active INT)',
    'tenant_staff(id TEXT,company_id TEXT,first_name TEXT,last_name TEXT)',
    'system_modules(id TEXT,module_key TEXT,is_active INT)',
    'tenant_admin_modules(tenant_admin_id TEXT,module_id TEXT)',
    'tenant_company_modules(company_id TEXT,module_id TEXT,is_active INT)',
    'tenant_website_general(company_id TEXT)',
    'tenant_announcements(id TEXT,company_id TEXT,title TEXT,content TEXT,image_url TEXT,is_published INT,publish_at TEXT,expire_at TEXT,is_pinned INT,priority INT)',
    'events_eventdata(id TEXT PRIMARY KEY,company_id TEXT,title TEXT,start_date TEXT,end_date TEXT,is_active INT)',
    'output_products(id TEXT PRIMARY KEY,company_id TEXT,product_type TEXT,product_id TEXT,name TEXT,description TEXT,is_visible INT,is_public INT,promotional_service INT,created_at TEXT)',
    'audit_logs(id TEXT,company_id TEXT,user_id TEXT,user_type TEXT,user_email TEXT,action TEXT,resource_type TEXT,resource_id TEXT,resource_name TEXT,old_values TEXT,new_values TEXT,severity TEXT,performed_at TEXT,module TEXT)',
    'tenant_customers(id TEXT,company_id TEXT,first_name TEXT,last_name TEXT,email TEXT)',
    'tenant_customer_contacts(id TEXT,customer_id TEXT,contact_type TEXT,contact_value TEXT,is_primary INT,created_at TEXT)',
    'event_registrations(id TEXT,event_id TEXT,company_id TEXT,customer_id TEXT,approval_status TEXT)',
    'events_checkin(id TEXT,registration_id TEXT,event_id TEXT,customer_id TEXT,payment_status TEXT)',
] as $table) $db->exec("CREATE TABLE $table");
$db->exec("INSERT INTO tenant_companies VALUES ('a','Firma A',1),('b','Firma B',1);
    INSERT INTO tenant_admins VALUES ('admin','a','Administrator','admin',NULL,1);
    INSERT INTO system_modules VALUES ('events','events',1),('mail','email',1);
    INSERT INTO tenant_admin_modules VALUES ('admin','events'),('admin','mail');
    INSERT INTO tenant_company_modules VALUES ('a','events',1),('a','mail',1),('b','events',1);
    INSERT INTO events_eventdata VALUES ('event-1','a','Sommerdans','2099-06-01','2099-06-01',1),
      ('event-2','a','Julekonsert','2099-12-20','2099-12-20',1),('other-event','b','Annen bedrift','2099-12-22','2099-12-22',1);
    INSERT INTO output_products VALUES
      ('p1','a','events','event-1','Sommerdans','',1,1,0,'2026-01-01'),
      ('p2','a','events','event-2','Julekonsert','',1,1,0,'2026-01-01'),
      ('p3','b','events','other-event','Annen bedrift','',1,1,1,'2026-01-01'),
      ('hidden','a','events','event-1','Skjult','',0,1,0,'2026-01-01');");
$_SESSION=['tenant_admin_id'=>'admin','company_id'=>'a','entity_form_csrf'=>'fixture'];
$_SERVER['REQUEST_METHOD']='POST';
rejects(fn()=>entityFormRequireCsrf(['csrf_token'=>'wrong']),'CSRF accepted');
entityFormRequireCsrf(['csrf_token'=>'fixture']);
$initial=portalPromotion($db,'a');
check(count($initial['products'])===2 && $initial['selected']==='','Initial catalogue');
check(!$db->query('SELECT COUNT(*) FROM audit_logs')->fetchColumn(),'GET wrote audit');
$save=function(array $input)use($db):array{
    $db->beginTransaction();
    try {$r=portalPromotion($db,'a',$input);$db->commit();return $r;}
    catch(Throwable $e){$db->rollBack();throw $e;}
};
$r=$save(['version'=>$initial['version'],'id'=>'p1']);
check($r['changed'] && $r['selected']==='p1','Save failed');
check($db->query("SELECT promotional_service FROM output_products WHERE id='p3'")->fetchColumn()==1,'Other tenant changed');
$count=$db->query('SELECT COUNT(*) FROM audit_logs')->fetchColumn();
$noop=$save(['version'=>$r['version'],'id'=>'p1']);
check(!$noop['changed'] && $db->query('SELECT COUNT(*) FROM audit_logs')->fetchColumn()==$count,'No-op wrote');
rejects(fn()=>$save(['version'=>$initial['version'],'id'=>'p2']),'Stale write accepted');
rejects(fn()=>$save(['version'=>$r['version'],'id'=>'p3']),'Other company accepted');
rejects(fn()=>$save(['version'=>$r['version'],'id'=>'hidden']),'Hidden accepted');
$r=$save(['version'=>$r['version'],'id'=>'p2']);
check($db->query("SELECT SUM(promotional_service) FROM output_products WHERE company_id='a'")->fetchColumn()==1,'Multiple selected');
$lock=array_values(array_filter($db->sql,static fn($q)=>str_contains($q,'FOR UPDATE')));
check(str_contains($lock[0],'tenant_companies') && str_contains($lock[1],'output_products'),'Stable tenant lock must precede current flag read');
$db->exec("UPDATE tenant_company_modules SET is_active=0 WHERE company_id='a' AND module_id='events'");
rejects(fn()=>portalPromotion($db,'a'),'Disabled module accepted');
$db->exec("UPDATE tenant_company_modules SET is_active=1 WHERE company_id='a' AND module_id='events'");
$db->exec('DROP TABLE audit_logs');
rejects(fn()=>$save(['version'=>$r['version'],'id'=>'p1']),'Audit failure accepted');
check($db->query("SELECT promotional_service FROM output_products WHERE id='p2'")->fetchColumn()==1,'Audit failure did not roll back');
$db->exec("CREATE TABLE audit_logs(id TEXT,company_id TEXT,user_id TEXT,user_type TEXT,user_email TEXT,action TEXT,resource_type TEXT,resource_id TEXT,resource_name TEXT,old_values TEXT,new_values TEXT,severity TEXT,performed_at TEXT,module TEXT)");
$cleared=$save(['version'=>$r['version'],'id'=>'']);
check($cleared['selected']==='' && $cleared['changed'],'Clear failed');

$event=static fn($id,$start,$end=null)=>['id'=>$id,'module'=>'events','start_date'=>$start,'end_date'=>$end ?? $start];
foreach (['rental','membership','sales','reservations'] as $module) {
    $service = ['id'=>'service','module'=>$module,'promotional_service'=>1];
    check(portalPromotionPhrase($service,[$service],null,'Firma A')==='Firma A tilbyr','Non-event service phrase');
    check(portalPromotionDisplay([$service],null,'Firma A')['promotion_phrase']==='Firma A tilbyr','Top service must use shared phrase');
    check(portalPromotionDisplay([$service],null,'Firma B')['promotion_phrase']==='Firma B tilbyr','Company name must not leak between tenants');
    $stale = $service + ['promotion_phrase'=>'Vi tilbyr'];
    check(portalPromotionDisplay([$stale],null,'Firma A')['promotion_phrase']==='Firma A tilbyr','Recompute outdated phrases');
    rejects(fn()=>portalPromotionPhrase($service,[$service]),'Missing company silently accepted');
}
$calendar=[$event('spring','2026-03-01'),$event('next','2026-12-05'),$event('later','2026-12-20')];
check(portalPromotionPhrase($calendar[0],$calendar,'2026-11-28')==='Vårt siste arrangement','Past label');
check(portalPromotionPhrase($calendar[1],$calendar,'2026-11-28')==='Vårt neste arrangement','Next label');
check(portalPromotionPhrase($calendar[2],$calendar,'2026-11-28')==='Årets siste arrangement','Latest December start must be year end');
check(portalPromotionPhrase($calendar[0],$calendar,'2026-01-01')==='Årets første arrangement','First label');
check(portalPromotionPhrase($event('ongoing','2026-11-27','2026-11-29'),$calendar,'2026-11-28')==='Arrangement nå','Multi-day label');
check(portalPromotionPhrase($event('newyear','2027-01-01'),$calendar,'2026-12-31')!=='Årets første arrangement','Wrong year');
for ($i=0;$i<12;$i++) {
    check(in_array(portalPromotionDisplay($calendar,'2026-11-28')['id'],['next','later'],true),'Random fallback must be an unexpired eligible service');
}
$rental=['id'=>'rental','module'=>'rental','promotional_service'=>0];
$expiredOnly=[$event('expired','2026-01-01')];
check(portalPromotionDisplay($expiredOnly,'2026-11-28')===null,'Expired event must not be randomly highlighted');
check(portalPromotionDisplay([...$expiredOnly,$rental],'2026-11-28','Firma A')['id']==='rental','Random pool must include non-event services');
check($rental['promotional_service']===0,'Random fallback must not persist or mutate flags');
$marked=$calendar;$marked[0]['promotional_service']=1;
check(portalPromotionDisplay($marked,'2026-11-28')['id']==='spring','Manual retrospective ignored');
check(portalPromotionDisplay([])===null,'Empty catalogue');
check(portalPromotionPhrase($calendar[1],$calendar,'2026-01-01')!=='Årets siste arrangement','Earlier December date incorrectly year end');
check(portalPromotionPhrase($calendar[2],$calendar,'2026-01-01')==='Årets siste arrangement','No requirement for today to be December');
check(portalPromotionPhrase($calendar[2],$calendar,'2026-12-31')==='Årets siste arrangement','Completed December finale lost year-end label');
check(portalPromotionPhrase($calendar[2],$calendar,'2027-01-01')!=='Årets siste arrangement','Previous year mislabeled as current year');
$noDecember=[$event('november','2026-11-30','2026-12-02')];
check(portalPromotionPhrase($noDecember[0],$noDecember,'2026-11-28')!=='Årets siste arrangement','End date must not qualify November start');
$withNextYear=[...$calendar,$event('january','2027-01-01')];
check(portalPromotionPhrase($calendar[2],$withNextYear,'2026-11-28')==='Årets siste arrangement','Next January must not block December finale');
$sameDay=[$event('early','2026-12-31')+['start_time'=>'18:00:00'],$event('late','2026-12-31')+['start_time'=>'22:00:00']];
check(portalPromotionPhrase($sameDay[0],$sameDay,'2026-11-28')!=='Årets siste arrangement'
    && portalPromotionPhrase($sameDay[1],$sameDay,'2026-11-28')==='Årets siste arrangement','Latest start time breaks same-day tie');

$db->exec("INSERT INTO tenant_customers VALUES
    ('c1','a','Første','Person','payer@example.invalid'),
    ('c2','a','Andre','Person','old@example.invalid'),
    ('c3','a','Tredje','Person','PAYER@example.invalid'),
    ('c4','a','Uten','Adresse','invalid'),
    ('c5','a','Avvist','Person','rejected@example.invalid'),
    ('c6','b','Annen','Bedrift','foreign@example.invalid');
    INSERT INTO tenant_customer_contacts VALUES ('contact','c2','email','secondary@example.invalid',1,'2026-01-01');
    INSERT INTO event_registrations VALUES
    ('r1','event-1','a','c1','approved'),('r2','event-1','a','c3','pending'),
    ('r3','event-1','a','c4','approved'),('r4','event-1','a','c5','rejected'),
    ('r5','event-1','a','c5','approved'),('r6','other-event','b','c6','approved');
    INSERT INTO events_checkin VALUES
    ('t1','r1','event-1','c1','paid'),('t2','r1','event-1','c2','unpaid'),
    ('t4','r4','event-1','c5','paid'),('t5','r5','event-1','c5','cancelled'),
    ('t6','r6','other-event','c6','paid');");
$result=eventEmailRecipients($db,'a','event-1');
check(count($result['recipients'])===2,'Secondary/duplicate/filter counts wrong');
check($result['omitted']===1 && $result['participant_count']===4,'Omitted/count wrong');
check(in_array('secondary@example.invalid',array_column($result['recipients'],'email'),true),'Primary contact or unpaid attendee omitted');
rejects(fn()=>eventEmailRecipients($db,'a','other-event'),'Cross-company recipients accepted');
portalRequireEmailAccess(['email','events'],true);
rejects(fn()=>portalRequireEmailAccess(['events'],true),'Missing email accepted');
rejects(fn()=>portalRequireEmailAccess(['email'],true),'Missing events accepted');
$db->exec("DELETE FROM tenant_admin_modules WHERE module_id='mail'");
rejects(fn()=>portalRequireEmailAccess(portalModuleKeys($db,'a'),true),'Revoked email access accepted');
echo "Promotion and event recipients: isolated SQL, tenant/module scope, locks, stale/no-op/rollback, labels, attendees and contacts passed.\n";
