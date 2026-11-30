<?php
session_start();
require_once '../config/database.php';
require_once '../includes/UnifiedLedgerService.php';
require_once '../includes/request_date_time.php';
require_once __DIR__ . '/../includes/tenant_customer_contacts.php';
require_once __DIR__ . '/../includes/booking_form_answers.php';
require_once __DIR__ . '/../includes/service_booking_flow.php';

header('Content-Type: application/json');

if (!isset($_SESSION['tenant_admin_id']) || !isset($_SESSION['company_id'])) {
    echo json_encode(['success' => false, 'message' => 'Ikke autentisert']);
    exit;
}

$db = getDBConnection();
$admin_id = $_SESSION['tenant_admin_id'];
$company_id = $_SESSION['company_id'];

$data = json_decode(file_get_contents('php://input'), true);

$output_product_id = $data['output_product_id'] ?? null;
$service_type = $data['service_type'] ?? null;
$quantity = intval($data['quantity'] ?? 1);
$customer_first_name = trim($data['customer_first_name'] ?? '');
$customer_last_name = trim($data['customer_last_name'] ?? '');
$customer_email = trim($data['customer_email'] ?? '');
$customer_phone = trim($data['customer_phone'] ?? '');
$payment_method = $data['payment_method'] ?? 'cash';
$notes = $data['notes'] ?? '';

// Membership-specific fields
$join_date = $data['join_date'] ?? null;
$expiry_date = $data['expiry_date'] ?? null;
$auto_renew = isset($data['auto_renew']) ? (bool)$data['auto_renew'] : false;

$customer_full_name = trim($customer_first_name . ' ' . $customer_last_name);

if (!$output_product_id || !$service_type || !$customer_first_name || !$customer_last_name || !$customer_email) {
    echo json_encode(['success' => false, 'message' => 'Mangler påkrevd informasjon']);
    exit;
}

try {
    $join_date = normalizeRequestDate($join_date, 'Innmeldingsdato');
    $expiry_date = normalizeRequestDate($expiry_date, 'Utløpsdato');
    if (array_key_exists('customer_birth_date', $data)) {
        $data['customer_birth_date'] = normalizeRequestDate(
            $data['customer_birth_date'],
            'Fødselsdato'
        );
    }

    $db->beginTransaction();
    
    // Check if this is a member price purchase (output_product_id ends with _member)
    $is_member_price = false;
    $actual_output_product_id = $output_product_id;
    
    if (str_ends_with($output_product_id, '_member')) {
        $is_member_price = true;
        $actual_output_product_id = str_replace('_member', '', $output_product_id);
    }
    
    // Get output_product first
    $stmt = $db->prepare("SELECT product_id, product_type FROM output_products WHERE id = ? AND company_id = ?");
    $stmt->execute([$actual_output_product_id, $company_id]);
    $outputProduct = $stmt->fetch();
    
    if (!$outputProduct || $outputProduct['product_type'] !== $service_type) {
        $db->rollBack();
        echo json_encode(['success' => false, 'message' => 'Produkt ikke funnet']);
        exit;
    }
    
    $product_id = $outputProduct['product_id'];
    $service = null;
    
    // Fetch service details based on type (separate queries to avoid column conflicts)
    switch ($service_type) {
        case 'event':
            $stmt = $db->prepare("SELECT id, title as service_name, ticket_price as price FROM events_eventdata WHERE id = ?");
            $stmt->execute([$product_id]);
            $service = $stmt->fetch();
            
            // Use member price if this is a member purchase
            if ($is_member_price && !empty($service['ticket_price'])) {
                $service['price'] = $service['ticket_price'];
                $service['service_name'] .= ' (Medlemspris)';
            }
            break;
            
        case 'membership':
            $dbType = getDBType();
            if ($dbType === 'mysql') {
                $stmt = $db->prepare("SELECT id as plan_id, name as service_name, price, billing_cycle FROM membership_plans WHERE id = ?");
            } else {
                $stmt = $db->prepare("SELECT plan_id, plan_name as service_name, price, duration_months FROM membership_plans WHERE plan_id = ?");
            }
            $stmt->execute([$product_id]);
            $service = $stmt->fetch();
            break;
            
        case 'rental':
            $stmt = $db->prepare("SELECT object_id as id, object_name as service_name, daily_price as price FROM rental_objects WHERE object_id = ?");
            $stmt->execute([$product_id]);
            $service = $stmt->fetch();
            break;
            
        case 'service':
            $stmt = $db->prepare("SELECT id, service_name, price FROM reservation_services WHERE id = ?");
            $stmt->execute([$product_id]);
            $service = $stmt->fetch();
            break;
            
        default:
            $db->rollBack();
            echo json_encode(['success' => false, 'message' => 'Ukjent tjenestetype']);
            exit;
    }
    
    if (!$service || !$service['price']) {
        $db->rollBack();
        echo json_encode(['success' => false, 'message' => 'Tjeneste ikke funnet eller mangler pris']);
        exit;
    }
    
    $total = floatval($service['price']) * $quantity;
    
    // Initialize unified ledger service
    $ledgerService = new UnifiedLedgerService($db, $company_id);
    $orderId = strtoupper($service_type) . '-' . date('Ymd') . '-' . strtoupper(substr(bin2hex(random_bytes(3)), 0, 6));
    $transactionId = null;
    
    // Check if customer exists in tenant_customers, if not create
    $customer_id = null;
    $existing_customer = tenantCustomerFindByContact(
        $db,
        (string) $company_id,
        'email',
        $customer_email,
        true
    );
    
    if ($existing_customer) {
        $customer_id = $existing_customer['id'];
    } else {
        // Generate customer_code
        $customer_code = 'CUST-' . time() . '-' . rand(1000, 9999);
        $customer_id = bin2hex(random_bytes(18));
        
        $stmt = $db->prepare("
            INSERT INTO tenant_customers 
            (id, company_id, customer_code, first_name, last_name, email, phone, customer_type, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'individual', 'active', NOW(), NOW())
        ");
        $stmt->execute([
            $customer_id,
            $company_id,
            $customer_code,
            $customer_first_name,
            $customer_last_name,
            $customer_email,
            $customer_phone
        ]);
        tenantCustomerSetPrimaryContact($db, (string) $company_id, (string) $customer_id, 'email', $customer_email);
        if ($customer_phone !== '') {
            tenantCustomerSetPrimaryContact($db, (string) $company_id, (string) $customer_id, 'phone', $customer_phone);
        }
    }
    
    // Create appropriate transaction based on service type
    switch ($service_type) {
        case 'event':
            // Record event check-in or registration (customer already created in tenant_customers)
            $checkin_id = bin2hex(random_bytes(16));
            $transactionId = $checkin_id;
            
            // Generate barcode
            require_once '../includes/BarcodeService.php';
            $barcodeService = new BarcodeService();
            $barcode = $barcodeService->generateEAN13($checkin_id, $product_id);
            
            // Add member price indicator to notes
            $event_notes = $notes;
            if ($is_member_price) {
                $event_notes = "Medlemspris brukt. " . $notes;
            }
            
            // Payment status for accurate financial tracking
            // on_arrival means payment not yet received
            $event_payment_status = ($payment_method === 'on_arrival') ? 'pending' : 'paid';
            
            $stmt = $db->prepare("
                INSERT INTO events_checkin 
                (id, event_id, customer_id, ticket_price, payment_method, payment_status, 
                 checked_in, checked_in_by, barcode, notes, created_at, updated_at) 
                VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, NOW(), NOW())
            ");
            $stmt->execute([
                $checkin_id,
                $product_id,
                $customer_id,
                $total,
                $payment_method,
                $event_payment_status,
                $admin_id,
                $barcode,
                $event_notes
            ]);
            
            // Log to unified_ledger (always, even for pending payments)
            // Get event cost_price
            $costStmt = $db->prepare("SELECT cost_price FROM events_eventdata WHERE id = ?");
            $costStmt->execute([$product_id]);
            $costResult = $costStmt->fetch(PDO::FETCH_ASSOC);
            $costPrice = ($costResult && $costResult['cost_price']) ? ($costResult['cost_price'] * $quantity) : null;
            
            // Set ledger payment_status based on payment_method
            $ledger_payment_status = ($payment_method === 'on_arrival') ? 'pending' : 'completed';
            
            $ledgerResult = $ledgerService->logTransaction([
                'order_id' => $orderId,
                'module_source' => 'events',
                'item_type' => 'event',
                'source_id' => $checkin_id,
                'item_name' => $service['service_name'],
                'quantity' => $quantity,
                'selling_price' => $total,
                'cost_price' => $costPrice,
                'customer_id' => $customer_id,
                'payment_method' => $payment_method,
                'payment_status' => $ledger_payment_status,
                'status' => 'active',
                'transaction_date' => date('Y-m-d H:i:s'),
                'transaction_type' => $ledger_payment_status === 'completed' ? 'income' : null,
                'category' => 'Arrangement',
                'metadata' => [
                    'event_id' => $product_id,
                    'is_member_price' => $is_member_price,
                    'customer_name' => $customer_full_name,
                    'customer_email' => $customer_email
                ]
            ]);
            
            if (!$ledgerResult['success']) {
                $db->rollBack();
                error_log("Failed to log transaction (events): " . $ledgerResult['message']);
                echo json_encode(['success' => false, 'message' => 'Feil ved logging']);
                exit;
            }
            break;
            
        case 'membership':
            // Create member record (active membership)
            // Use provided dates or calculate from plan duration
            $finalJoinDate = $join_date ?: date('Y-m-d');
            $finalExpiryDate = $expiry_date;
            
            // If no expiry date provided, calculate it from plan duration
            if (!$finalExpiryDate) {
                if (isset($service['duration_months'])) {
                    $durationMonths = $service['duration_months'];
                } elseif (isset($service['billing_cycle'])) {
                    $durationMonths = match($service['billing_cycle']) {
                        'monthly' => 1,
                        'quarterly' => 3,
                        'yearly' => 12,
                        default => 12
                    };
                } else {
                    $durationMonths = 12;
                }
                $finalExpiryDate = date('Y-m-d', strtotime("+{$durationMonths} months", strtotime($finalJoinDate)));
            }
            
            // Generate member_code
            $member_code = 'MEM-' . date('Ymd') . '-' . strtoupper(substr(bin2hex(random_bytes(3)), 0, 6));
            
            // Update customer record with is_member flag and additional info
            $updateCustomerStmt = $db->prepare("
                UPDATE tenant_customers 
                SET is_member = 1,
                    date_of_birth = COALESCE(date_of_birth, ?),
                    address_street = COALESCE(address_street, ?),
                    address_zip = COALESCE(address_zip, ?),
                    address_city = COALESCE(address_city, ?),
                    notes = CASE 
                        WHEN notes IS NULL OR notes = '' THEN ? 
                        ELSE CONCAT(notes, '\n', ?) 
                    END,
                    updated_at = NOW()
                WHERE id = ?
            ");
            
            $membershipNote = "Medlemskap kjøpt " . date('Y-m-d') . " - Plan: " . $service['service_name'] . " - Betalt: {$total} NOK ({$payment_method})";
            
            $updateCustomerStmt->execute([
                $data['customer_birth_date'] ?? null,
                $data['customer_address'] ?? null,
                $data['customer_postal_code'] ?? null,
                $data['customer_city'] ?? null,
                $membershipNote,
                $membershipNote,
                $customer_id
            ]);
            
            // Insert membership record with correct column names
            if ($dbType === 'mysql') {
                $stmt = $db->prepare("
                    INSERT INTO membership_members 
                    (company_id, customer_id, membership_plan_id, member_code, 
                     join_date, expiration_date, auto_renew, status, created_at) 
                    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', NOW())
                ");
                $stmt->execute([
                    $company_id,
                    $customer_id,
                    $product_id,
                    $member_code,
                    $finalJoinDate,
                    $finalExpiryDate,
                    $auto_renew ? 1 : 0
                ]);
                $transactionId = $db->lastInsertId();
            } else {
                $stmt = $db->prepare("
                    INSERT INTO membership_members 
                    (company_id, customer_id, membership_plan_id, member_code, 
                     join_date, expiration_date, auto_renew, status, created_at) 
                    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', NOW())
                ");
                $stmt->execute([
                    $company_id,
                    $customer_id,
                    $product_id,
                    $member_code,
                    $finalJoinDate,
                    $finalExpiryDate,
                    $auto_renew
                ]);
                $memberResult = $stmt->fetch(PDO::FETCH_ASSOC);
                $transactionId = $memberResult['id'] ?? bin2hex(random_bytes(16));
            }
            
            // membership_plans doesn't have cost_price field
            $costPrice = null;
            
            // Set ledger payment_status based on payment_method
            $ledger_payment_status = ($payment_method === 'on_arrival') ? 'pending' : 'completed';
            
            $ledgerResult = $ledgerService->logTransaction([
                'order_id' => $orderId,
                'module_source' => 'membership',
                'item_type' => 'membership',
                'source_id' => $transactionId,
                'item_name' => $service['service_name'],
                'quantity' => $quantity,
                'selling_price' => $total,
                'cost_price' => $costPrice,
                'customer_id' => $customer_id,
                'payment_method' => $payment_method,
                'payment_status' => $ledger_payment_status,
                'status' => 'active',
                'transaction_date' => date('Y-m-d H:i:s'),
                'transaction_type' => $ledger_payment_status === 'completed' ? 'income' : null,
                'category' => 'Medlemskap',
                'metadata' => [
                    'plan_id' => $product_id,
                    'customer_name' => $customer_full_name,
                    'customer_email' => $customer_email
                ]
            ]);
            
            if (!$ledgerResult['success']) {
                $db->rollBack();
                error_log("Failed to log transaction (membership): " . $ledgerResult['message']);
                echo json_encode(['success' => false, 'message' => 'Feil ved logging']);
                exit;
            }
            break;
            
        case 'rental':
            // Create rental reservation
            $stmt = $db->prepare("
                INSERT INTO rental_reservations 
                (company_id, object_id, customer_name, customer_email, customer_phone, 
                 start_date, end_date, daily_price, total_price, deposit_paid, status, notes, created_at, updated_at) 
                VALUES (?, ?, ?, ?, ?, NOW(), NOW() + INTERVAL '1 day', ?, ?, 0, 'confirmed', ?, NOW(), NOW())
            ");
            
            // Calculate daily price from total (assuming 1 day rental by default)
            $daily_price = $total / $quantity;
            
            $stmt->execute([
                $company_id,
                $product_id,
                $customer_full_name,
                $customer_email,
                $customer_phone,
                $daily_price,
                $total,
                "Kjøpt via varesalg - Betalingsmetode: {$payment_method}. " . $notes
            ]);
            $rentalResult = $stmt->fetch(PDO::FETCH_ASSOC);
            $transactionId = $rentalResult['reservation_id'] ?? bin2hex(random_bytes(16));
            
            // Log to unified_ledger
            // Get rental object cost_price if available
            $costStmt = $db->prepare("SELECT cost_price FROM rental_objects WHERE object_id = ?");
            $costStmt->execute([$product_id]);
            $costResult = $costStmt->fetch(PDO::FETCH_ASSOC);
            $costPrice = ($costResult && $costResult['cost_price']) ? ($costResult['cost_price'] * $quantity) : null;
            
            // Set ledger payment_status based on payment_method
            $ledger_payment_status = ($payment_method === 'on_arrival') ? 'pending' : 'completed';
            
            $ledgerResult = $ledgerService->logTransaction([
                'order_id' => $orderId,
                'module_source' => 'rental',
                'item_type' => 'rental',
                'source_id' => $transactionId,
                'item_name' => $service['service_name'],
                'quantity' => $quantity,
                'selling_price' => $total,
                'cost_price' => $costPrice,
                'customer_id' => $customer_id,
                'payment_method' => $payment_method,
                'payment_status' => $ledger_payment_status,
                'status' => 'active',
                'transaction_date' => date('Y-m-d H:i:s'),
                'transaction_type' => $ledger_payment_status === 'completed' ? 'income' : null,
                'category' => 'Utleie',
                'metadata' => [
                    'object_id' => $product_id,
                    'daily_price' => $daily_price,
                    'customer_name' => $customer_full_name,
                    'customer_email' => $customer_email
                ]
            ]);
            
            if (!$ledgerResult['success']) {
                $db->rollBack();
                error_log("Failed to log transaction (rental): " . $ledgerResult['message']);
                echo json_encode(['success' => false, 'message' => 'Feil ved logging']);
                exit;
            }
            break;
            
        case 'service':
            // Handle reservation service booking
            if (!isset($data['is_reservation']) || !$data['is_reservation']) {
                $db->rollBack();
                echo json_encode(['success' => false, 'message' => 'Ugyldig tjenestedata']);
                exit;
            }
            
            $reservation_date = $data['reservation_date'] ?? null;
            $reservation_time = $data['reservation_time'] ?? null;
            $reservation_staff_id = $data['reservation_staff_id'] ?? null;
            
            if (!$reservation_date || !$reservation_time || !$reservation_staff_id) {
                $db->rollBack();
                echo json_encode(['success' => false, 'message' => 'Mangler booking-informasjon']);
                exit;
            }

            $reservation_date = normalizeRequestDate($reservation_date, 'Reservasjonsdato', false);
            $reservation_time = normalizeRequestTime($reservation_time, 'Reservasjonstid', false);
            
            // SECURITY: Validate that product_id matches the reservation service and get authoritative data
            // Never trust client-supplied duration or service_id - fetch from database
            $stmt = $db->prepare("
                SELECT id, service_name, price, duration_minutes, assigned_staff_ids
                FROM reservation_services 
                WHERE id = ? AND company_id = ?
            ");
            $stmt->execute([$product_id, $company_id]);
            $service = $stmt->fetch();
            
            if (!$service) {
                $db->rollBack();
                echo json_encode(['success' => false, 'message' => 'Reserverbar tjeneste ikke funnet']);
                exit;
            }
            
            // Use authoritative duration from database, not client input
            $reservation_duration = intval($service['duration_minutes']);
            $reservation_service_id = $service['id'];
            $answers=$data['form_answers']??$data['form_data']??[];
            if(!is_array($answers))throw new InvalidArgumentException('Ugyldige bestillingsopplysninger.');
            // Contact details belong to the existing customer; custom answers remain on this booking.
            $submitted=array_replace([
                'first_name'=>$customer_first_name,'last_name'=>$customer_last_name,
                'email'=>$customer_email,'phone'=>$customer_phone
            ],$answers);
            $definitions=entityFormLoad($db,$company_id,'reservation_service',$reservation_service_id)['fields'];
            $visibleNames=array_column(array_filter($definitions,static fn($f)=>!empty($f['is_visible'])),'field_name');
            // Ignore only the automatically supplied contact keys, not unknown submitted fields.
            foreach(['first_name','last_name','email','phone'] as $key) {
                if(!in_array($key,$visibleNames,true) && !array_key_exists($key,$answers))unset($submitted[$key]);
            }
            $formAnswersJson=bookingFormAnswersJson($db,$company_id,$reservation_service_id,$submitted);
            serviceBookingRequireCustomerAddress($db,(string)$company_id,(string)$reservation_service_id,$submitted,(string)$customer_id);
            
            // Validate that selected staff is assigned to this service
            $assigned_staff_array = json_decode($service['assigned_staff_ids'], true) ?? [];
            if (!in_array($reservation_staff_id, $assigned_staff_array)) {
                $db->rollBack();
                echo json_encode(['success' => false, 'message' => 'Valgt ansatt er ikke tilgjengelig for denne tjenesten']);
                exit;
            }
            
            $total = floatval($service['price']);
            
            // Calculate end date and time
            $startDateTime = new DateTime($reservation_date . ' ' . $reservation_time);
            $endDateTime = clone $startDateTime;
            $endDateTime->add(new DateInterval('PT' . $reservation_duration . 'M'));
            if($endDateTime->format('Y-m-d')!==$reservation_date)
                throw new InvalidArgumentException('Timebestillingen må avsluttes samme dag.');
            
            // Check if time slot is still available
            $checkStmt = $db->prepare("
                SELECT COUNT(*) as count
                FROM service_bookings
                WHERE company_id = ?
                AND staff_id = ?
                AND booking_date = ?
                AND status NOT IN ('cancelled', 'completed')
                AND (
                    (start_time < ? AND end_time > ?) OR
                    (start_time >= ? AND start_time < ?) OR
                    (end_time > ? AND end_time <= ?)
                )
            ");
            
            $startTime = $startDateTime->format('H:i:s');
            $endTime = $endDateTime->format('H:i:s');
            
            $checkStmt->execute([
                $company_id,
                $reservation_staff_id,
                $reservation_date,
                $endTime, $startTime,
                $startTime, $endTime,
                $startTime, $endTime
            ]);
            
            $availabilityResult = $checkStmt->fetch(PDO::FETCH_ASSOC);
            if ($availabilityResult['count'] > 0) {
                $db->rollBack();
                echo json_encode(['success' => false, 'message' => 'Valgt tidspunkt er ikke lenger ledig']);
                exit;
            }
            
            // Create service booking
            $booking_id = bin2hex(random_bytes(16));
            $transactionId = $booking_id;
            
            $freeBooking=(float)$total===0.0;
            $booking_payment_status = ($freeBooking || $payment_method === 'on_arrival') ? 'pending' : 'paid';
            $bookingStatus=$freeBooking?'pending':'confirmed';
            
            $stmt = $db->prepare("
                INSERT INTO service_bookings (
                    id, company_id, service_id, customer_id, staff_id,
                    booking_date, start_time, end_time, status, payment_status,
                    payment_method, notes, form_answers_json, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
            ");
            
            $stmt->execute([
                $booking_id,
                $company_id,
                $reservation_service_id,
                $customer_id,
                $reservation_staff_id,
                $reservation_date,
                $startTime,
                $endTime,
                $bookingStatus,
                $booking_payment_status,
                $payment_method,
                $notes,
                $formAnswersJson
            ]);
            
            // Log to unified_ledger
            $ledger_payment_status = ($payment_method === 'on_arrival') ? 'pending' : 'completed';
            
            $ledgerResult = $ledgerService->logTransaction([
                'order_id' => $orderId,
                'module_source' => 'reservations',
                'item_type' => 'service',
                'source_id' => $booking_id,
                'item_name' => $service['service_name'],
                'quantity' => 1,
                'selling_price' => $total,
                'cost_price' => $service['cost_price'] ?? null,
                'customer_id' => $customer_id,
                'payment_method' => $payment_method,
                'payment_status' => $ledger_payment_status,
                'status' => 'active',
                'transaction_date' => date('Y-m-d H:i:s'),
                'transaction_type' => $ledger_payment_status === 'completed' ? 'income' : null,
                'category' => 'Reservasjon',
                'metadata' => [
                    'reservation_service_id' => $reservation_service_id,
                    'booking_date' => $reservation_date,
                    'booking_time' => $reservation_time,
                    'staff_id' => $reservation_staff_id,
                    'duration_minutes' => $reservation_duration,
                    'customer_name' => $customer_full_name,
                    'customer_email' => $customer_email
                ]
            ]);
            
            if (!$ledgerResult['success']) {
                $db->rollBack();
                error_log("Failed to log transaction (reservations): " . $ledgerResult['message']);
                echo json_encode(['success' => false, 'message' => 'Feil ved logging']);
                exit;
            }
            break;
            
        default:
            $db->rollBack();
            echo json_encode(['success' => false, 'message' => 'Ukjent tjenestetype']);
            exit;
    }
    
    $db->commit();
    
    echo json_encode([
        'success' => true,
        'message' => 'Tjeneste solgt',
        'total' => $total,
        'customer' => $customer_full_name,
        'customer_id' => $customer_id,
        'service_type' => $service_type
    ]);
    
} catch (InvalidArgumentException $e) {
    if ($db->inTransaction()) {
        $db->rollBack();
    }
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => $e->getMessage()]);
} catch (Exception $e) {
    if ($db->inTransaction()) {
        $db->rollBack();
    }
    error_log("Service sale error: " . $e->getMessage());
    echo json_encode(['success' => false, 'message' => 'Feil ved salg av tjeneste: ' . $e->getMessage()]);
}
