<?php
declare(strict_types=1);
session_start();
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: private, no-store');
require_once __DIR__.'/../includes/portal_service_catalogue.php';
try {
    if (empty($_SESSION['tenant_admin_id']) || empty($_SESSION['company_id'])) {
        http_response_code(401); throw new DomainException('Logg inn på nytt.');
    }
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if (!in_array($method,['GET','POST'],true)) {
        http_response_code(405); header('Allow: GET, POST'); throw new DomainException('Bruk GET eller POST.');
    }
    $input = null;
    if ($method === 'POST') {
        $input = json_decode(file_get_contents('php://input'),true,64,JSON_THROW_ON_ERROR);
        if (!is_array($input)) throw new InvalidArgumentException('Ugyldig forespørsel.');
        entityFormRequireCsrf($input);
    }
    $csrf = entityFormCsrfToken();
    $company = (string)$_SESSION['company_id'];
    session_write_close();
    require_once __DIR__.'/../config/database.php';
    $db = getDBConnection();
    $changed = false;
    if ($input !== null) {
        $db->beginTransaction();
        $changed = portalServiceCatalogueWrite($db,$company,$input);
        // Read the response inside the same transaction; failures never report a partial save.
        $items = portalServiceCatalogue($db,$company);
        $db->commit();
    } else {
        $items = portalServiceCatalogue($db,$company);
    }
    if ($changed) header('X-Portal-Changed: 1');
    echo json_encode(['success'=>true,'items'=>$items,'csrf_token'=>$csrf,'changed'=>$changed],JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE);
} catch (Throwable $e) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    $expected = $e instanceof DomainException || $e instanceof InvalidArgumentException || $e instanceof OutOfBoundsException
        || $e instanceof TenantAuditException || $e instanceof JsonException;
    if (http_response_code() < 400) http_response_code($expected ? 400 : 500);
    if (!$expected) error_log('Portal service catalogue: '.get_class($e));
    echo json_encode(['success'=>false,'message'=>$expected ? $e->getMessage() : 'Tjenestelisten kunne ikke lastes eller lagres.'],JSON_UNESCAPED_UNICODE);
}
