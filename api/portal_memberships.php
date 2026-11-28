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
        http_response_code(405); throw new DomainException('Bruk GET.');
    }
    require_once __DIR__.'/../config/database.php';
    require_once __DIR__.'/../includes/portal_module_access.php';
    require_once __DIR__.'/../includes/company_login.php';
    require_once __DIR__.'/../includes/portal_membership_overview.php';
    $db=getDBConnection();
    if (!empty($_SESSION['company_auth_version'])) companyLoginRequire($db);
    $company=(string)$_SESSION['company_id'];
    if (!in_array('membership',portalModuleKeys($db,$company),true)) {
        http_response_code(403); throw new DomainException('Du mangler tilgang til Memberships.');
    }
    session_write_close();
    echo json_encode(['success'=>true,'members'=>portalMembershipOverview($db,$company)],JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE);
} catch(Throwable $e) {
    $expected=$e instanceof DomainException;
    if (http_response_code()<400) http_response_code($expected?403:500);
    if (!$expected) error_log('Membership overview: '.get_class($e));
    echo json_encode(['success'=>false,'message'=>$expected?$e->getMessage():'Medlemmer og betalinger kunne ikke hentes. Prøv igjen.']);
}
