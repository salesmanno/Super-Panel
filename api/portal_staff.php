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

    if ($method==='GET' && isset($_GET['id']) && $_GET['id']!=='') {
        $profile=portalStaffProfile($db,$company,(string)$_GET['id']);
        echo json_encode(['success'=>true,'profile'=>$profile],JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
        exit;
    }

    $result=['changed'=>false];
    if ($method==='POST') {
        $db->beginTransaction();
        $result=portalStaffChange($db,$company,$input);
        $db->commit();
        if (!empty($result['changed'])) header('X-Portal-Changed: 1');
        $targetId=(string)($result['id'] ?? $input['id'] ?? '');
        $response=['success'=>true]+$result;
        if ($targetId!=='') {
            try {
                $response['profile']=portalStaffProfile($db,$company,$targetId);
            } catch (DomainException $ignored) {
                // E.g. after transferring supervisor away from self while viewing another staff member.
                $response['profile']=null;
            }
        }
        $viewer=portalStaffViewer($db,$company);
        if ((int)$viewer['tenant_supervisor']===1 || tenantCompanyManagerAllowed($db,$company)) {
            $staff=portalStaffList($db,$company);
            foreach($staff as &$row) $row['version']=portalStaffRowVersion($db,$company,(string)$row['id']);
            unset($row);
            $response['staff']=$staff;
        }
        echo json_encode($response,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
        exit;
    }

    $staff=portalStaffList($db,$company);
    foreach($staff as &$row) $row['version']=portalStaffRowVersion($db,$company,(string)$row['id']);
    unset($row);
    echo json_encode(['success'=>true,'staff'=>$staff]+$result,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
} catch(Throwable $e) {
    if ($db instanceof PDO && $db->inTransaction()) $db->rollBack();
    $expected=$e instanceof DomainException || $e instanceof InvalidArgumentException || $e instanceof JsonException;
    if (http_response_code()<400) http_response_code($expected?($e instanceof DomainException?403:400):500);
    if (!$expected) error_log('Portal staff: '.get_class($e).': '.$e->getMessage());
    echo json_encode(['success'=>false,'message'=>$expected?$e->getMessage():'Ansattendringen kunne ikke bekreftes. Åpne oversikten på nytt før du prøver igjen.'],JSON_UNESCAPED_UNICODE);
}
