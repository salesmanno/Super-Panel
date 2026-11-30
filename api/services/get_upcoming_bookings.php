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
    $csrfToken=entityFormCsrfToken();
    session_write_close();
    serviceBookingConfirmPaid($db,(string)$companyId);
    
    $today = date('Y-m-d');
    $currentTime = date('H:i:s');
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
            b.notes,
            b.form_answers_json,
            b.service_id,
            b.staff_id,
            b.customer_id,
            rs.service_name,
            rs.price,
            rs.duration_minutes,
            CONCAT(ts.first_name, ' ', ts.last_name) as staff_name,
            tc.first_name as customer_first_name,
            tc.last_name as customer_last_name,
            {$customerEmailSql} as customer_email,
            {$customerPhoneSql} as customer_phone
        FROM service_bookings b
        LEFT JOIN reservation_services rs ON b.service_id = rs.id AND rs.company_id=b.company_id
        LEFT JOIN tenant_staff ts ON b.staff_id = ts.id AND ts.company_id=b.company_id
        LEFT JOIN tenant_customers tc ON b.customer_id = tc.id AND tc.company_id = b.company_id
        WHERE b.company_id = ?
        AND b.booking_date IS NOT NULL
        AND b.start_time IS NOT NULL
        AND (
            (b.booking_date = ? AND b.start_time > ?)
            OR b.booking_date > ?
        )
        AND b.status NOT IN ('cancelled', 'completed')
        ORDER BY b.booking_date ASC, b.start_time ASC
        LIMIT 100
    ";
    
    $stmt = $db->prepare($sql);
    $stmt->execute([$companyId, $today, $currentTime, $today]);
    $bookings = attachBookingFormAnswers($db,$companyId,$stmt->fetchAll(PDO::FETCH_ASSOC));
    $bookings = enrichServiceBookings($db,(string)$companyId,$bookings);
    
    $nowDateTime = new DateTime();
    $validBookings = [];
    
    foreach ($bookings as $booking) {
        if (empty($booking['booking_date']) || empty($booking['start_time'])) {
            continue;
        }
        
        try {
            $bookingDateTime = new DateTime($booking['booking_date'] . ' ' . $booking['start_time']);
            $interval = $nowDateTime->diff($bookingDateTime);
            
            $totalMinutes = ($interval->days * 24 * 60) + ($interval->h * 60) + $interval->i;
            $hours = floor($totalMinutes / 60);
            $minutes = $totalMinutes % 60;
            
            $booking['time_until'] = [
                'hours' => $hours,
                'minutes' => $minutes,
                'total_minutes' => $totalMinutes
            ];
            
            $isPaid = in_array(strtolower($booking['payment_status'] ?? ''), ['paid', 'completed', 'betalt']);
            $booking['is_paid'] = $isPaid;
            
            $validBookings[] = $booking;
        } catch (Exception $e) {
            continue;
        }
    }
    
    echo json_encode([
        'success' => true,
        'csrf_token' => $csrfToken,
        'count' => count($validBookings),
        'bookings' => $validBookings
    ]);
    
} catch (Exception $e) {
    error_log("Error getting upcoming bookings: " . $e->getMessage());
    echo json_encode([
        'success' => false,
        'message' => 'Kunne ikke hente timebestillinger.'
    ]);
}
