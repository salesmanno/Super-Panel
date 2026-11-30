<?php
declare(strict_types=1);
session_start();
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: private, no-store');
require_once __DIR__.'/../config/database.php';
require_once __DIR__.'/../includes/entity_form_fields.php';
require_once __DIR__.'/../includes/event_card_admin.php';
try {
    $method=$_SERVER['REQUEST_METHOD']??'GET';
    if (!in_array($method,['GET','POST'],true)) {
        http_response_code(405); header('Allow: GET, POST');
        echo json_encode(['success'=>false,'message'=>'Bruk GET eller POST.']); exit;
    }
    $data=$method==='POST'?json_decode(file_get_contents('php://input'),true,16,JSON_THROW_ON_ERROR):$_GET;
    if (!is_array($data)) throw new InvalidArgumentException('Ugyldig forespørsel.');
    $id=$data['event_id']??null;
    if (!is_string($id) || $id==='' || strlen($id)>36) throw new InvalidArgumentException('Velg et arrangement.');
    $company=(string)($_SESSION['company_id']??'');
    $db=getDBConnection();
    entityFormRequireModuleAccess($db,$company,'event');
    if ($method==='POST') entityFormRequireCsrf($data);
    $token=entityFormCsrfToken();
    session_write_close();
    if ($method==='GET') {
        $response=['success'=>true,'csrf_token'=>$token]+eventCardOverview($db,$company,$id);
    } else {
        $db->beginTransaction();
        $message=eventCardWrite($db,$company,$id,$data);
        $db->commit();
        header('X-Portal-Changed: 1');
        $response=['success'=>true,'message'=>$message];
    }
    echo json_encode($response,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
} catch (Throwable $e) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    $status=match(true) {
        $e instanceof TenantAuditException=>403,
        $e instanceof OutOfBoundsException=>404,
        $e instanceof InvalidArgumentException,$e instanceof DomainException,$e instanceof JsonException=>400,
        default=>500
    };
    http_response_code($status);
    if ($status===500) error_log('Event card admin failed: '.$e->getMessage());
    echo json_encode(['success'=>false,'message'=>$status===500?'Kunne ikke lagre eller hente arrangementsdata. Prøv igjen.':$e->getMessage()],JSON_UNESCAPED_UNICODE);
}
