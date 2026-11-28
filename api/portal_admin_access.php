<?php
declare(strict_types=1);
session_start();
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: private, no-store');
try {
    if (empty($_SESSION['tenant_admin_id']) || empty($_SESSION['company_id'])) {
        http_response_code(401); throw new DomainException('Logg inn på nytt.');
    }
    if (($_SERVER['REQUEST_METHOD']??'GET')!=='GET') {
        header('Allow: GET'); http_response_code(405); throw new DomainException('Bruk GET.');
    }
    require_once __DIR__.'/../config/database.php';
    require_once __DIR__.'/../includes/portal_module_access.php';
    require_once __DIR__.'/../includes/tenant_supervisor.php';
    require_once __DIR__.'/../includes/company_login.php';
    $db=getDBConnection();
    if (!empty($_SESSION['company_auth_version'])) companyLoginRequire($db);
    $company=(string)$_SESSION['company_id'];
    $module=$_GET['module']??'';
    if ($module === 'services') $module = 'reservations';
    if (!is_string($module) || !in_array($module,['membership','events','rental','email','economy','company','website','staff','sales','reservations'],true)) {
        throw new DomainException('Ukjent administrasjonsområde.');
    }
    if (in_array($module,['company','staff'],true)) tenantRequireSupervisor($db,$company);
    else {
        $keys=portalModuleKeys($db,$company);
        $allowed=$module==='email'?array_intersect(['email','webmail'],$keys)
            :($module==='website'?(tenantIsSupervisor($db,$company)||in_array('ditt_nettsted',$keys,true))
            :($module==='reservations'?array_intersect(['reservations','reservation'],$keys):in_array($module,$keys,true)));
        if (!$allowed) throw new DomainException('Du har ikke lenger tilgang til denne modulen.');
    }
    echo json_encode(['success'=>true]);
} catch(Throwable $e) {
    $expected=$e instanceof DomainException;
    if (http_response_code()<400) http_response_code($expected?403:500);
    if (!$expected) error_log('Portal workspace access: '.get_class($e));
    echo json_encode(['success'=>false,'message'=>$expected?$e->getMessage():'Tilgangen kunne ikke kontrolleres. Prøv igjen.']);
}
