<?php
session_start();
header('Content-Type: application/json');

if (!isset($_SESSION['tenant_admin_id'])) {
    echo json_encode(['success' => false, 'message' => 'Ikke autentisert']);
    exit;
}

require_once __DIR__ . '/../../config/database.php';
require_once __DIR__ . '/../../includes/booking_form_answers.php';
require_once __DIR__ . '/../../includes/service_booking_flow.php';

try {
    $db = getDBConnection();
    $companyId = $_SESSION['company_id'];
    entityFormRequireModuleAccess($db,(string)$companyId,'reservation_service');
    session_write_close();
    serviceBookingConfirmPaid($db,(string)$companyId);
    
    $today = date('Y-m-d');
    $currentTime = date('H:i:s');
    
    $sql = "
        SELECT 
            b.id,
            b.booking_date,
            b.start_time,
            b.end_time,
            b.status,
            b.payment_status,
            b.notes,
            b.service_id,
            b.customer_id,
            b.form_answers_json,
            rs.service_name,
            rs.price,
            CONCAT(ts.first_name, ' ', ts.last_name) as staff_name,
            tc.first_name as customer_first_name,
            tc.last_name as customer_last_name
        FROM service_bookings b
        LEFT JOIN reservation_services rs ON b.service_id = rs.id AND rs.company_id=b.company_id
        LEFT JOIN tenant_staff ts ON b.staff_id = ts.id AND ts.company_id=b.company_id
        LEFT JOIN tenant_customers tc ON b.customer_id = tc.id AND tc.company_id = b.company_id
        WHERE b.company_id = ?
        AND (
            (b.booking_date = ? AND b.start_time > ?)
            OR b.booking_date > ?
        )
        AND b.status NOT IN ('cancelled', 'completed')
        ORDER BY b.booking_date ASC, b.start_time ASC
        LIMIT 1
    ";
    
    $stmt = $db->prepare($sql);
    $stmt->execute([$companyId, $today, $currentTime, $today]);
    $nextBooking = $stmt->fetch(PDO::FETCH_ASSOC);
    
    if ($nextBooking) {
        $nextBooking=attachBookingFormAnswers($db,$companyId,[$nextBooking])[0];
        $nextBooking=enrichServiceBookings($db,(string)$companyId,[$nextBooking])[0];
        $bookingDateTime = new DateTime($nextBooking['booking_date'] . ' ' . $nextBooking['start_time']);
        $nowDateTime = new DateTime();
        $interval = $nowDateTime->diff($bookingDateTime);
        
        $totalMinutes = ($interval->days * 24 * 60) + ($interval->h * 60) + $interval->i;
        $hours = floor($totalMinutes / 60);
        $minutes = $totalMinutes % 60;
        
        $nextBooking['time_until'] = [
            'hours' => $hours,
            'minutes' => $minutes,
            'total_minutes' => $totalMinutes
        ];
        
        $isPaid = in_array(strtolower($nextBooking['payment_status'] ?? ''), ['paid', 'completed', 'betalt']);
        $nextBooking['is_paid'] = $isPaid;
    }
    
    echo json_encode([
        'success' => true,
        'has_next' => $nextBooking ? true : false,
        'next_booking' => $nextBooking
    ]);
    
} catch (Exception $e) {
    error_log("Error getting next booking: " . $e->getMessage());
    echo json_encode([
        'success' => false,
        'message' => 'Kunne ikke hente neste timebestilling.'
    ]);
}
