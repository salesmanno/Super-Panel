<?php
if (session_status() !== PHP_SESSION_ACTIVE) session_start();
header('Content-Type: application/json');

if (!isset($_SESSION['tenant_admin_id'])) {
    echo json_encode(['success' => false, 'message' => 'Ikke autentisert']);
    exit;
}

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../includes/ShareLinkService.php';
require_once __DIR__ . '/../includes/reservation_service_admin.php';

try {
    if (($_SERVER['REQUEST_METHOD']??'GET')!=='POST') throw new DomainException('Bruk POST.');
    $data = defined('PORTAL_CREATION_REQUEST') ? $portalCreationValues
        : ($reservationServiceValues??json_decode(file_get_contents('php://input'), true,64,JSON_THROW_ON_ERROR));
    if (!is_array($data)) throw new InvalidArgumentException('Ugyldig skjema.');
    entityFormRequireCsrf($data);
    $db = getDBConnection();
    $data=reservationServiceInput($db,(string)$_SESSION['company_id'],$data);
    
    if (empty($data['service_name'])) {
        echo json_encode(['success' => false, 'message' => 'Mangler tjenestenavn']);
        exit;
    }
    
    if (empty($data['duration'])) {
        echo json_encode(['success' => false, 'message' => 'Mangler varighet']);
        exit;
    }
    
    if (empty($data['assigned_staff']) || !is_array($data['assigned_staff'])) {
        echo json_encode(['success' => false, 'message' => 'Velg minst én ansatt']);
        exit;
    }
    
    // Validate img_url if provided
    $imgUrl = null;
    if (!empty($data['img_url'])) {
        $url = trim($data['img_url']);
        if (!filter_var($url, FILTER_VALIDATE_URL)) {
            echo json_encode(['success' => false, 'message' => 'Ugyldig bildeurl']);
            exit;
        }
        // Only allow http/https schemes
        $parsedUrl = parse_url($url);
        if (!isset($parsedUrl['scheme']) || !in_array(strtolower($parsedUrl['scheme']), ['http', 'https'])) {
            echo json_encode(['success' => false, 'message' => 'Bildeurl må bruke http eller https']);
            exit;
        }
        $imgUrl = $url;
    }

    $db->beginTransaction();
    $lock=$db->prepare('SELECT id FROM tenant_companies WHERE id=? FOR UPDATE');
    $lock->execute([$_SESSION['company_id']]);
    $data=reservationServiceInput($db,(string)$_SESSION['company_id'],$data);
    
    try {
        // Generate IDs
        $serviceId = bin2hex(random_bytes(16));
        $outputProductId = bin2hex(random_bytes(16));
        
        // Generate unique share_code for this service
        $shareLinkService = new ShareLinkService($db, $_SESSION['company_id']);
        $shareCode = $shareLinkService->generateCode();
        
        // Convert assigned staff array to JSON
        $assignedStaffJson = json_encode($data['assigned_staff']);
        
        // Get reservations module_id from system_modules, create if missing
        $moduleStmt = $db->prepare("SELECT id FROM system_modules WHERE module_key = 'reservations' LIMIT 1");
        $moduleStmt->execute();
        $moduleRow = $moduleStmt->fetch(PDO::FETCH_ASSOC);
        $reservationsModuleId = $moduleRow ? $moduleRow['id'] : null;
        
        if (!$reservationsModuleId) {
            // Module doesn't exist - create it
            $dbType = getDBType();
            
            if ($dbType === 'mysql') {
                // MySQL uses UUID
                $insertModuleStmt = $db->prepare("
                    INSERT INTO system_modules (id, module_key, name, description, icon, is_active, created_at) 
                    VALUES (UUID(), 'reservations', 'Reservasjoner', 'Reservasjonssystem', 'calendar-check', 1, NOW())
                ");
            } else {
                // PostgreSQL uses auto-increment
                $insertModuleStmt = $db->prepare("
                    INSERT INTO system_modules (module_key, name, description, icon, is_active, created_at) 
                    VALUES ('reservations', 'Reservasjoner', 'Reservasjonssystem', 'calendar-check', true, NOW())
                ");
            }
            
            $insertModuleStmt->execute();
            
            // Fetch the newly created module ID
            $moduleStmt->execute();
            $moduleRow = $moduleStmt->fetch(PDO::FETCH_ASSOC);
            $reservationsModuleId = $moduleRow ? $moduleRow['id'] : null;
            
            if (!$reservationsModuleId) {
                throw new Exception("Failed to create reservations module");
            }
        }
        
        // Cast module_id to string for VARCHAR compatibility (handles both UUID and INTEGER)
        $moduleIdStr = (string)$reservationsModuleId;
        
        // FIRST: Insert into output_products (parent table) with name, description
        $stmt = $db->prepare("
            INSERT INTO output_products (
                id, company_id, module_id, product_type, product_id,
                name, description,
                is_visible, is_public, is_marketplace_featured, discount_percent,
                created_at, created_by
            ) VALUES (?, ?, ?, 'service', ?, ?, ?, ?, ?, 0, 0, NOW(), ?)
        ");
        
        $stmt->execute([
            $outputProductId,
            $_SESSION['company_id'],
            $moduleIdStr,
            $serviceId,
            $data['service_name'],
            $data['description'] ?? null,
            (int)(bool)($data['is_active']??true),
            (int)(bool)($data['is_active']??true),
            $_SESSION['tenant_admin_id']
        ]);
        
        // THEN: Insert reservation service (child table with foreign key)
        $stmt = $db->prepare("
            INSERT INTO reservation_services (
                id, company_id, output_product_id, service_name, description,
                price, duration_minutes, service_type, available_from, available_to,
                assigned_staff_ids, capacity, is_active, img_url, share_code, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
        ");
        
        $stmt->execute([
            $serviceId,
            $_SESSION['company_id'],
            $outputProductId,
            $data['service_name'],
            $data['description'] ?? null,
            $data['price'] ?? 0,
            $data['duration'],
            $data['service_type'] ?? 'other',
            $data['available_from'] ?? '09:00',
            $data['available_to'] ?? '17:00',
            $assignedStaffJson,
            $data['capacity'] ?? 1,
            $data['is_active'] ?? 1,
            $imgUrl,
            $shareCode
        ]);
        
        reservationServiceExtras($db,(string)$_SESSION['company_id'],$serviceId,$data,true);
        $db->commit();
        
        echo json_encode([
            'success' => true,
            'message' => 'Tjeneste opprettet',
            'service_id' => $serviceId,
            'output_product_id' => $outputProductId
        ]);
        
    } catch (Exception $e) {
        $db->rollBack();
        throw $e;
    }
    
} catch (Throwable $e) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    if (defined('PORTAL_CREATION_REQUEST')) throw $e;
    $expected=$e instanceof InvalidArgumentException || $e instanceof DomainException || $e instanceof TenantAuditException;
    http_response_code($expected?400:500);
    if (!$expected) error_log("Error creating reservation service: " . get_class($e));
    echo json_encode([
        'success' => false,
        'message' => $expected?$e->getMessage():'Tjenesten kunne ikke opprettes.'
    ]);
}
