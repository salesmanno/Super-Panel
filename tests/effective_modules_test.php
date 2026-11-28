<?php
declare(strict_types=1);
require_once __DIR__.'/../includes/effective_modules.php';
$db=new PDO('sqlite::memory:',null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$db->exec("CREATE TABLE tenant_companies(id TEXT,is_active INT);
CREATE TABLE tenant_admins(id TEXT,company_id TEXT,tenant_staff_id TEXT,tenant_supervisor INT,is_active INT);
CREATE TABLE system_modules(id TEXT,name TEXT,module_key TEXT,is_active INT);
CREATE TABLE tenant_company_modules(company_id TEXT,module_id TEXT,is_active INT);
CREATE TABLE tenant_admin_modules(tenant_admin_id TEXT,module_id TEXT);
INSERT INTO tenant_companies VALUES('a',1),('off',0);
INSERT INTO tenant_admins VALUES('boss','a','staff',1,1),('person','a','staff2',0,1),
('independent','a',NULL,0,1),('inactive','a',NULL,1,0),('off','off',NULL,1,1);
INSERT INTO system_modules VALUES('rental','Rental','rental',1),('events','Events','events',1),
('website','Website','website',1),('ditt_nettsted','Ditt Nettsted','ditt_nettsted',1),('hidden','Hidden','hidden',0);
INSERT INTO tenant_company_modules VALUES('a','rental',1),('a','website',1),('a','ditt_nettsted',1),('a','events',0);
INSERT INTO tenant_admin_modules VALUES('person','rental'),('person','events'),('person','website'),
('person','ditt_nettsted'),('independent','events'),('independent','website'),('independent','ditt_nettsted'),
('independent','hidden');");
function checkEffective(bool $pass,string $why):void {if(!$pass)throw new RuntimeException($why);}
$keys=fn($id)=>array_column(tenantEffectiveModules($db,$id),'module_key');
checkEffective(count($keys('boss'))===3,'Supervisor must inherit licensed company modules without explicit grants');
checkEffective(!in_array('events',$keys('person'),true),'Employee cannot use unlicensed module');
checkEffective(in_array('events',$keys('independent'),true),'Independent account lost its own grant');
checkEffective(!in_array('hidden',$keys('independent'),true),'Disabled system module leaked');
checkEffective($keys('inactive')===[] && $keys('off')===[],'Inactive account/company allowed');
$_SESSION=['tenant_admin_id'=>'boss','company_id'=>'a'];
checkEffective(tenantCompanyManagerAllowed($db,'a'),'Supervisor denied company/website access');
$_SESSION['tenant_admin_id']='person';
checkEffective(!tenantCompanyManagerAllowed($db,'a'),'Ordinary employee with historic settings grants allowed');
$_SESSION['tenant_admin_id']='independent';
checkEffective(tenantCompanyManagerAllowed($db,'a'),'Independent settings grants denied');
checkEffective(!tenantCompanyManagerAllowed($db,'other'),'Cross-company access');
$db->exec("DELETE FROM tenant_company_modules WHERE module_id='website'");
$_SESSION['tenant_admin_id']='boss';
checkEffective(!tenantCompanyManagerAllowed($db,'a'),'Supervisor needs both company settings modules');
$_SESSION['tenant_admin_id']='independent';
checkEffective(tenantCompanyManagerAllowed($db,'a'),'Independent settings incorrectly restricted by company licenses');
echo "Effective modules: supervisor inheritance, employee intersection, independent grants, protected settings and tenant boundaries passed.\n";
