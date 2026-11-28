<?php
declare(strict_types=1);
session_start();
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
require_once __DIR__.'/../includes/portal_promotion.php';
$db = null;
try {
    if (empty($_SESSION['tenant_admin_id']) || empty($_SESSION['company_id'])) {
        http_response_code(401); throw new DomainException('Logg inn på nytt.');
    }
    $method = $_SERVER['REQUEST_METHOD'] ?? '';
    if (!in_array($method,['GET','POST'],true)) {
        http_response_code(405); header('Allow: GET, POST'); throw new InvalidArgumentException('Bruk GET eller POST.');
    }
    $input = null;
    if ($method === 'POST') {
        $input = json_decode(file_get_contents('php://input'),true,512,JSON_THROW_ON_ERROR);
        if (!is_array($input)) throw new InvalidArgumentException('Ugyldig forespørsel.');
        entityFormRequireCsrf($input);
    }
    session_write_close();
    require_once __DIR__.'/../config/database.php';
    $db = getDBConnection();
    if ($method === 'POST') $db->beginTransaction();
    $result = portalPromotion($db,(string)$_SESSION['company_id'],$input);
    if ($method === 'POST') $db->commit();
    if ($result['changed']) header('X-Portal-Changed: 1');
    echo json_encode(['success'=>true]+$result,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
} catch (Throwable $e) {
    if ($db instanceof PDO && $db->inTransaction()) $db->rollBack();
    $expected = $e instanceof DomainException || $e instanceof InvalidArgumentException
        || $e instanceof OutOfBoundsException || $e instanceof JsonException || $e instanceof TenantAuditException;
    if (http_response_code()<400) http_response_code($expected ? 400 : 500);
    if (!$expected) error_log('Promotion failed: '.get_class($e));
    echo json_encode(['success'=>false,'message'=>$expected ? $e->getMessage() : 'Toppvisningen kunne ikke lastes eller lagres. Ingen endring er bekreftet.'],JSON_UNESCAPED_UNICODE);
}
