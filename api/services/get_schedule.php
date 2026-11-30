<?php
session_start();
header('Content-Type: application/json');

if (!isset($_SESSION['tenant_admin_id'])) {
    echo json_encode(['success' => false, 'message' => 'Ikke autentisert']);
    exit;
}

require_once __DIR__ . '/../../config/database.php';
require_once __DIR__ . '/../../includes/tenant_customer_contacts.php';
require_once __DIR__ . '/../../includes/booking_form_answers.php';
require_once __DIR__ . '/../../includes/service_booking_flow.php';

try {
    $db = getDBConnection();
    $companyId = $_SESSION['company_id'];
    entityFormRequireModuleAccess($db,(string)$companyId,'reservation_service');
    session_write_close();
    serviceBookingConfirmPaid($db,(string)$companyId);
    
    $date = $_GET['date'] ?? date('Y-m-d');
    $staffId = $_GET['staff_id'] ?? null;
    $serviceId = $_GET['service_id'] ?? null;
    $customerEmailSql = tenantCustomerContactSql('tc', 'email');
    $customerPhoneSql = tenantCustomerContactSql('tc', 'phone');
    
    $sql = "
        SELECT 
            b.id,
            b.booking_date,
            b.start_time,
            b.end_time,
            b.status,
            b.payment_status,
            b.payment_method,
            b.notes,
            b.service_id,
            b.customer_id,
            b.form_answers_json,
            rs.service_name,
            rs.price as service_price,
            rs.duration_minutes,
            CONCAT(ts.first_name, ' ', ts.last_name) as staff_name,
            tc.first_name as customer_first_name,
            tc.last_name as customer_last_name,
            {$customerEmailSql} as customer_email,
            {$customerPhoneSql} as customer_phone,
            CONCAT(tc.first_name, ' ', tc.last_name) as customer_name
        FROM service_bookings b
        LEFT JOIN reservation_services rs ON b.service_id = rs.id AND rs.company_id=b.company_id
        LEFT JOIN tenant_staff ts ON b.staff_id = ts.id AND ts.company_id=b.company_id
        LEFT JOIN tenant_customers tc ON b.customer_id = tc.id AND tc.company_id = b.company_id
        WHERE b.company_id = ?
        AND b.booking_date = ?
    ";
    
    $params = [$companyId, $date];
    
    if ($staffId) {
        $sql .= " AND b.staff_id = ?";
        $params[] = $staffId;
    }
    
    if ($serviceId) {
        $sql .= " AND b.service_id = ?";
        $params[] = $serviceId;
    }
    
    $sql .= " ORDER BY b.start_time ASC";
    
    $stmt = $db->prepare($sql);
    $stmt->execute($params);
    $bookings = attachBookingFormAnswers($db,$companyId,$stmt->fetchAll(PDO::FETCH_ASSOC));
    $bookings = enrichServiceBookings($db,(string)$companyId,$bookings);
    
    echo json_encode([
        'success' => true,
        'bookings' => $bookings,
        'date' => $date,
        'count' => count($bookings)
    ]);
    
} catch (Exception $e) {
    error_log("Error getting schedule: " . $e->getMessage());
    echo json_encode([
        'success' => false,
        'message' => 'Kunne ikke hente timeoversikten.'
    ]);
}
