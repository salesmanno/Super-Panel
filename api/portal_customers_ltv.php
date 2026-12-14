<?php
declare(strict_types=1);
session_start();
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: private, no-store');

require_once __DIR__ . '/../includes/portal_customers_ltv.php';
require_once __DIR__ . '/../includes/portal_module_access.php';
require_once __DIR__ . '/../includes/entity_form_fields.php';

$db = null;
try {
    if (empty($_SESSION['tenant_admin_id']) || empty($_SESSION['company_id'])) {
        http_response_code(401);
        throw new DomainException('Logg inn på nytt.');
    }

    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if (!in_array($method, ['GET', 'POST'], true)) {
        header('Allow: GET, POST');
        http_response_code(405);
        throw new InvalidArgumentException('Bruk GET eller POST.');
    }

    $input = [];
    if ($method === 'POST') {
        $input = json_decode(file_get_contents('php://input'), true, 32, JSON_THROW_ON_ERROR);
        if (!is_array($input)) {
            throw new InvalidArgumentException('Ugyldig forespørsel.');
        }
        entityFormRequireCsrf($input);
    }

    $company = (string)$_SESSION['company_id'];
    if ($method === 'GET') {
        session_write_close();
    }

    require_once __DIR__ . '/../config/database.php';
    $db = getDBConnection();
    require_once __DIR__ . '/../includes/company_login.php';
    if (!empty($_SESSION['company_auth_version'])) {
        companyLoginRequire($db);
    }

    $moduleKeys = portalModuleKeys($db, $company);

    if ($method === 'GET') {
        $action = trim((string)($_GET['action'] ?? 'top'));
        if ($action === 'top') {
            $filters = [];
            $dateFrom = trim((string)($_GET['date_from'] ?? ''));
            $dateTo = trim((string)($_GET['date_to'] ?? ''));
            if ($dateFrom !== '') {
                $filters['date_from'] = $dateFrom;
            }
            if ($dateTo !== '') {
                $filters['date_to'] = $dateTo;
            }
            $rawMethods = trim((string)($_GET['payment_methods'] ?? ''));
            if ($rawMethods !== '') {
                $filters['payment_methods'] = array_values(array_filter(array_map('trim', explode(',', $rawMethods))));
            }
            $result = portalCustomersTop($db, $company, $moduleKeys, null, $filters);
            echo json_encode(['success' => true] + $result, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
            exit;
        }
        if ($action === 'overview') {
            $q = (string)($_GET['q'] ?? '');
            $filter = (string)($_GET['filter'] ?? 'highest_ltv');
            $limit = isset($_GET['limit']) ? (int)$_GET['limit'] : 50;
            $result = portalCustomersOverview($db, $company, $moduleKeys, $q, $filter, $limit);
            echo json_encode(['success' => true] + $result, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
            exit;
        }
        if ($action === 'detail') {
            $customerId = (string)($_GET['id'] ?? '');
            $result = portalCustomerDetail($db, $company, $customerId, $moduleKeys);
            echo json_encode(['success' => true] + $result, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
            exit;
        }
        if ($action === 'duplicates') {
            $result = portalCustomersFindDuplicates($db, $company, $moduleKeys);
            echo json_encode(['success' => true] + $result, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
            exit;
        }
        throw new InvalidArgumentException('Ukjent handling.');
    }

    $action = trim((string)($input['action'] ?? ''));
    if ($action === 'resend_email') {
        $result = portalCustomerResendEmail(
            $db,
            $company,
            (string)($input['customer_id'] ?? ''),
            (string)($input['email_id'] ?? ''),
            (string)($input['source'] ?? 'log'),
            $moduleKeys
        );
        echo json_encode(['success' => true] + $result, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        exit;
    }
    if ($action === 'toggle_test_transaction') {
        $result = portalCustomerToggleTestTransaction(
            $db,
            $company,
            (string)($input['customer_id'] ?? ''),
            (string)($input['ledger_id'] ?? ''),
            !empty($input['is_test']),
            $moduleKeys
        );
        echo json_encode(['success' => true] + $result, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        exit;
    }
    if ($action === 'toggle_duplicate_transaction') {
        $result = portalCustomerToggleDuplicateTransaction(
            $db,
            $company,
            (string)($input['customer_id'] ?? ''),
            (string)($input['ledger_id'] ?? ''),
            !empty($input['is_duplicate']),
            $moduleKeys
        );
        echo json_encode(['success' => true] + $result, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        exit;
    }
    if ($action === 'edit_pending_transaction') {
        $result = portalCustomerEditPendingTransaction(
            $db,
            $company,
            (string)($input['customer_id'] ?? ''),
            (string)($input['ledger_id'] ?? ''),
            $input,
            $moduleKeys
        );
        echo json_encode(['success' => true] + $result, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        exit;
    }
    if ($action === 'delete_pending_transaction') {
        $result = portalCustomerDeletePendingTransaction(
            $db,
            $company,
            (string)($input['customer_id'] ?? ''),
            (string)($input['ledger_id'] ?? ''),
            $moduleKeys
        );
        echo json_encode(['success' => true] + $result, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        exit;
    }

    throw new InvalidArgumentException('Ukjent handling.');
} catch (Throwable $e) {
    if ($db instanceof PDO && $db->inTransaction()) {
        $db->rollBack();
    }
    $expected = $e instanceof DomainException
        || $e instanceof InvalidArgumentException
        || $e instanceof OutOfBoundsException
        || $e instanceof JsonException;
    if (http_response_code() < 400) {
        http_response_code(match (true) {
            $e instanceof CompanySessionFailure => $e->status,
            $e instanceof OutOfBoundsException => 404,
            $e instanceof DomainException => 403,
            $expected => 400,
            default => 500,
        });
    }
    if (!$expected) {
        error_log('Portal customers LTV: ' . get_class($e) . ': ' . $e->getMessage());
    }
    echo json_encode([
        'success' => false,
        'message' => $expected ? $e->getMessage() : 'Kunne ikke hente kundedata. Prøv igjen.',
    ], JSON_UNESCAPED_UNICODE);
}
