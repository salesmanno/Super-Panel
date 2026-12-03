<?php
declare(strict_types=1);
session_start();
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: private, no-store');
$db=null;
try {
    if (empty($_SESSION['tenant_admin_id']) || empty($_SESSION['company_id'])) {
        http_response_code(401); throw new DomainException('Logg inn på nytt.');
    }
    $method=$_SERVER['REQUEST_METHOD']??'GET';
    if (!in_array($method,['GET','POST'],true)) {
        http_response_code(405);header('Allow: GET, POST');throw new DomainException('Bruk GET eller POST.');
    }
    if (empty($_SESSION['entity_form_csrf'])) $_SESSION['entity_form_csrf']=bin2hex(random_bytes(32));
    $csrf=(string)$_SESSION['entity_form_csrf'];
    $company=(string)$_SESSION['company_id'];
    $input=$method==='POST'?json_decode(file_get_contents('php://input'),true,32,JSON_THROW_ON_ERROR):$_GET;
    if (!is_array($input) || !is_string($input['member_id']??null) || trim($input['member_id'])==='' || strlen($input['member_id'])>100) {
        throw new InvalidArgumentException('Velg et medlem.');
    }
    if ($method==='POST') {
        $token=$_SERVER['HTTP_X_CSRF_TOKEN']??$input['csrf_token']??'';
        if (!is_string($token) || !hash_equals($csrf,$token)) {
            http_response_code(403);throw new DomainException('Sikkerhetskontrollen feilet. Åpne kundeprofilen på nytt.');
        }
        if (!is_string($input['version']??null) || !is_array($input['fields']??null)) throw new InvalidArgumentException('Ufullstendig lagringsforespørsel.');
    }
    session_write_close();
    require_once __DIR__.'/../config/database.php';
    require_once __DIR__.'/../includes/portal_module_access.php';
    require_once __DIR__.'/../includes/company_login.php';
    require_once __DIR__.'/../includes/member_customer_profile.php';
    $db=getDBConnection();
    if (!empty($_SESSION['company_auth_version'])) companyLoginRequire($db);
    if (!in_array('membership',portalModuleKeys($db,$company),true)) {
        http_response_code(403);throw new DomainException('Du mangler tilgang til Medlemskap.');
    }
    if ($method==='POST') {
        $db->beginTransaction();
        $result=memberCustomerProfileSave($db,$company,$input['member_id'],$input['version'],$input['fields']);
        $db->commit();
    } else {
        $profile=memberCustomerProfile($db,$company,$input['member_id']);
        $result=['profile'=>$profile,'version'=>memberCustomerProfileVersion($profile)];
    }
    echo json_encode(['success'=>true,'csrf_token'=>$csrf]+$result,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE);
} catch (Throwable $e) {
    if ($db instanceof PDO && $db->inTransaction()) $db->rollBack();
    $expected=$e instanceof DomainException || $e instanceof InvalidArgumentException ||
        $e instanceof OutOfBoundsException || $e instanceof UnexpectedValueException || $e instanceof JsonException;
    if (http_response_code()<400) http_response_code(match(true) {
        $e instanceof CompanySessionFailure=>$e->status,
        $e instanceof OutOfBoundsException=>404,
        $e instanceof UnexpectedValueException=>409,
        $expected=>400,default=>500
    });
    if (!$expected) error_log('Member customer profile: '.get_class($e));
    echo json_encode(['success'=>false,'message'=>$expected?$e->getMessage():'Kundeprofilen kunne ikke behandles. Prøv igjen.'],JSON_UNESCAPED_UNICODE);
}
