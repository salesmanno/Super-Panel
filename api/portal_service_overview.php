<?php
declare(strict_types=1);

session_start();
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: private, no-store');

if (empty($_SESSION['tenant_admin_id']) || empty($_SESSION['company_id'])) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => 'Innloggingen er utløpt.']);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Kun lesing er tillatt.']);
    exit;
}

$companyId = (string)$_SESSION['company_id'];
session_write_close();

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../includes/portal_service_overview.php';

try {
    $db = getDBConnection();
    $scope = isset($_GET['scope']) ? trim((string)$_GET['scope']) : '';
    if ($scope === 'all') {
        $result = portalAllServicesOverview($db, $companyId);
    } else {
        $module = isset($_GET['module']) ? (string)$_GET['module'] : '';
        $serviceId = isset($_GET['service_id']) ? (string)$_GET['service_id'] : '';
        $result = portalServiceOverview($db, $companyId, $module, $serviceId);
    }
    echo json_encode($result, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
} catch (DomainException $e) {
    http_response_code(403);
    echo json_encode(['success' => false, 'message' => $e->getMessage()]);
} catch (InvalidArgumentException $e) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => $e->getMessage()]);
} catch (Throwable $e) {
    error_log('portal_service_overview failed: ' . $e->getMessage());
    http_response_code(503);
    echo json_encode(['success' => false, 'message' => 'Kunne ikke hente tjenesteoversikten. Prøv igjen.']);
}
