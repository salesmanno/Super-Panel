<?php
declare(strict_types=1);
session_start();
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: private, no-store');
if (empty($_SESSION['tenant_admin_id']) || empty($_SESSION['company_id'])) {
    http_response_code(401);echo json_encode(['success'=>false,'message'=>'Innloggingen er utløpt.']);exit;
}
require_once __DIR__.'/../config/database.php';
require_once __DIR__.'/../includes/registration_notices.php';
try {
    $db=getDBConnection();$company=(string)$_SESSION['company_id'];
    $_SESSION['notification_csrf']??=bin2hex(random_bytes(32));
    $_SESSION['notice_signing_key']??=bin2hex(random_bytes(32));
    $csrf=(string)$_SESSION['notification_csrf'];
    // Decision endpoints already own their domain transaction, audit and mail rules.
    $_SESSION['rental_lifecycle_csrf']??=bin2hex(random_bytes(32));
    require_once __DIR__.'/../includes/entity_form_fields.php';
    $decisionTokens=['rental'=>$_SESSION['rental_lifecycle_csrf'],'service'=>entityFormCsrfToken()];
    session_write_close();
    if (($_SERVER['REQUEST_METHOD']??'GET')==='POST') {
        $body=json_decode(file_get_contents('php://input'),true,32,JSON_THROW_ON_ERROR);
        if (!is_array($body) || !is_string($body['csrf_token']??null) || !hash_equals($csrf,$body['csrf_token'])) throw new TenantAuditException('Sikkerhetskontrollen feilet.');
        if (!is_array($body['receipts']??null)) throw new InvalidArgumentException('Ugyldig kvittering.');
        tenantNoticeAcknowledge($db,$company,$body['receipts']??[]);
        echo json_encode(['success'=>true]);exit;
    }
    if (($_SERVER['REQUEST_METHOD']??'GET')!=='GET') {http_response_code(405);exit;}
    $service=null;
    if (isset($_GET['module'],$_GET['service_id'])) {
        if (!is_string($_GET['module']) || !is_string($_GET['service_id']) || strlen($_GET['service_id'])>36) throw new InvalidArgumentException('Ugyldig tjeneste.');
        $service=['module'=>$_GET['module'],'id'=>$_GET['service_id']];
    }
    if (isset($_GET['snapshot']) && (!is_string($_GET['snapshot']) || strlen($_GET['snapshot'])>5000)) throw new InvalidArgumentException('Ugyldig liste.');
    $includePending = isset($_GET['include_pending']) && $_GET['include_pending'] === '1';
    $details=$service?tenantNoticeDetails($db,$company,$service,min(100000,max(0,(int)($_GET['offset']??0))),$_GET['snapshot']??null,$includePending):null;
    $otherPolls=$service?[]:array_values(array_filter(tenantPendingNotifications($db,$company),
        static fn($p)=>!in_array($p['action_type'],['new_booking','new_reservation','ticket_purchase','new_member','rental_booking','event_registration'],true)));
    echo json_encode(['success'=>true,'services'=>$service?null:tenantNoticeSummary($db,$company),
        'details'=>$details,'other_polls'=>$otherPolls,'csrf_token'=>$csrf,'decision_tokens'=>$decisionTokens],JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE);
} catch(TenantAuditException $e) {
    http_response_code(403);echo json_encode(['success'=>false,'message'=>$e->getMessage()]);
} catch(InvalidArgumentException $e) {
    http_response_code(400);echo json_encode(['success'=>false,'message'=>$e->getMessage()]);
} catch(Throwable $e) {
    error_log('Notice feed failed: '.$e->getMessage());
    http_response_code(503);echo json_encode(['success'=>false,'message'=>'Kunne ikke hente registreringsvarsler. Prøv igjen.']);
}
