<?php
declare(strict_types=1);
session_start();
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: private, no-store');
require_once __DIR__.'/../includes/portal_staff.php';
require_once __DIR__.'/../includes/entity_form_fields.php';
$db=null;
try {
    if (empty($_SESSION['tenant_admin_id']) || empty($_SESSION['company_id'])) {
        http_response_code(401); throw new DomainException('Logg inn på nytt.');
    }
    $method=$_SERVER['REQUEST_METHOD']??'GET';
    if (!in_array($method,['GET','POST'],true)) {
        header('Allow: GET, POST'); http_response_code(405); throw new InvalidArgumentException('Bruk GET eller POST.');
    }
    $input=[];
    if ($method==='POST') {
        $input=json_decode(file_get_contents('php://input'),true,64,JSON_THROW_ON_ERROR);
        if (!is_array($input)) throw new InvalidArgumentException('Ugyldig forespørsel.');
        entityFormRequireCsrf($input);
    }
    require_once __DIR__.'/../config/database.php';
    $db=getDBConnection();
    require_once __DIR__.'/../includes/company_login.php';
    if (!empty($_SESSION['company_auth_version'])) companyLoginRequire($db);
    $company=(string)$_SESSION['company_id'];
    tenantRequireCompanyManager($db,$company);
    $result=['changed'=>false];
    if ($method==='POST') {
        $db->beginTransaction();
        $result=portalStaffChange($db,$company,$input);
        $db->commit();
        if ($result['changed']) header('X-Portal-Changed: 1');
    }
    $staff=portalStaffList($db,$company);
    // The edit version covers the full row, including fields not exposed in UI.
    foreach($staff as &$row) {
        $q=$db->prepare('SELECT * FROM tenant_staff WHERE id=? AND company_id=?');
        $q->execute([$row['id'],$company]);
        $row['version']=hash('sha256',json_encode($q->fetch(PDO::FETCH_ASSOC),JSON_THROW_ON_ERROR));
    }
    unset($row);
    echo json_encode(['success'=>true,'staff'=>$staff]+$result,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
} catch(Throwable $e) {
    if ($db instanceof PDO && $db->inTransaction()) $db->rollBack();
    $expected=$e instanceof DomainException || $e instanceof InvalidArgumentException || $e instanceof JsonException;
    if (http_response_code()<400) http_response_code($expected?400:500);
    if (!$expected) error_log('Portal staff: '.get_class($e));
    echo json_encode(['success'=>false,'message'=>$expected?$e->getMessage():'Ansattendringen kunne ikke bekreftes. Åpne oversikten på nytt før du prøver igjen.'],JSON_UNESCAPED_UNICODE);
}
