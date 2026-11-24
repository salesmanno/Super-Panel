<?php
session_start();
header('Content-Type: application/json');

if (!isset($_SESSION['tenant_admin_id'],$_SESSION['company_id'])) {
    echo json_encode(['success' => false, 'message' => 'Ikke autentisert']);
    exit;
}

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../includes/UnifiedLedgerService.php';
require_once __DIR__ . '/../includes/active_payment_methods.php';
require_once __DIR__ . '/../includes/tenant_customer_contacts.php';

try {
    $data = json_decode(file_get_contents('php://input'), true);
    
    if (empty($data['first_name']) || empty($data['last_name'])) {
        echo json_encode(['success' => false, 'message' => 'Mangler obligatoriske felt (fornavn og etternavn)']);
        exit;
    }

    $db = getDBConnection();
    $companyId = $_SESSION['company_id'];
    $db->beginTransaction();
    activePaymentMethodsLock($db,(string)$companyId);
    $planStmt = $db->prepare('SELECT price FROM membership_plans WHERE id=? AND company_id=? FOR UPDATE');
    $planStmt->execute([$data['membership_plan_id']??null,$companyId]);
    $price = $planStmt->fetchColumn();
    if ($price === false) throw new InvalidArgumentException('Velg en medlemskapsplan fra ditt firma.');
    $paymentStatus = $data['payment_status'] ?? 'unpaid';
    if (!in_array($paymentStatus,['paid','unpaid'],true)) throw new InvalidArgumentException('Ugyldig betalingsstatus.');
    $paymentMethod = null;
    if (!empty($data['paymentMethod']) || ($paymentStatus === 'paid' && (float)$price > 0)) {
        $paymentMethod = requireActivePaymentMethod($db,(string)$companyId,$data['paymentMethod']??null);
    }
    
    $existingCustomer = null;
    foreach (['email', 'phone'] as $type) {
        $value = trim((string) ($data[$type] ?? ''));
        if ($value === '') continue;
        tenantCustomerValidateContact($type, $value);
        $existing = tenantCustomerFindByContact($db, (string) $companyId, $type, $value, true);
        if ($existing) {
            if ($existingCustomer && $existingCustomer['id'] !== $existing['id']) {
                throw new InvalidArgumentException('E-post og telefon tilhører forskjellige kunder. Kontroller kontaktopplysningene før registrering.');
            }
            $existingCustomer = $existing;
        }
    }

    $customerId = $existingCustomer['id'] ?? null;
    $existingMember = null;
    if ($existingCustomer) {
        // Shared household contacts must not silently register the wrong person.
        $normalizeName = static fn($value) => mb_strtolower(
            preg_replace('/\s+/u', ' ', trim((string) $value)), 'UTF-8'
        );
        foreach (['first_name', 'last_name'] as $namePart) {
            if ($normalizeName($existingCustomer[$namePart]) !== $normalizeName($data[$namePart])) {
                throw new InvalidArgumentException('Kontaktopplysningene er knyttet til en kunde med et annet navn. Kontroller at du registrerer riktig person.');
            }
        }
        $memberCheck = $db->prepare(
            'SELECT id, member_code, share_code, status, membership_plan_id, cancellation_active
             FROM membership_members
             WHERE company_id = ? AND customer_id = ? LIMIT 1 FOR UPDATE'
        );
        $memberCheck->execute([$companyId, $customerId]);
        $existingMember = $memberCheck->fetch(PDO::FETCH_ASSOC);
        if ($existingMember && !in_array($existingMember['status'], ['cancelled', 'inactive', 'expired'], true)
            && !(int)$existingMember['cancellation_active']) {
            if ($existingMember['membership_plan_id'] !== $data['membership_plan_id']) {
                throw new InvalidArgumentException('Kunden har allerede et medlemskap på en annen plan. Endre planen på det eksisterende medlemskapet.');
            }
            $db->commit();
            echo json_encode([
                'success' => true,
                'message' => 'Kunden har allerede denne medlemskapsplanen. Eksisterende medlemskap er beholdt; ingen ny betaling eller fornyelse er registrert.',
                'member_id' => $existingMember['id'],
                'member_code' => $existingMember['member_code'],
                'already_member' => true,
            ]);
            exit;
        }
    } else {
        // Create new customer in tenant_customers
        $customerId = bin2hex(random_bytes(18));
        $customerCode = 'CUST-' . date('Y') . '-' . strtoupper(substr(bin2hex(random_bytes(3)), 0, 6));
        
        $stmt = $db->prepare("
            INSERT INTO tenant_customers (
                id, company_id, customer_code, first_name, last_name, email, phone,
                address_street, address_city, address_zip, date_of_birth, notes, customer_type, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'individual', 'active', NOW(), NOW())
        ");
        $stmt->execute([
            $customerId,
            $companyId,
            $customerCode,
            $data['first_name'],
            $data['last_name'],
            $data['email'] ?? null,
            $data['phone'] ?? null,
            $data['address_street'] ?? null,
            $data['address_city'] ?? null,
            $data['address_zip'] ?? null,
            ($data['dateofbirth'] ?? '') ?: null,
            $data['notes'] ?? null
        ]);
        foreach (['email', 'phone'] as $contactType) {
            tenantCustomerSetPrimaryContact(
                $db,
                (string) $companyId,
                (string) $customerId,
                $contactType,
                (string) ($data[$contactType] ?? '')
            );
        }
    }
    
    // Handle join date - validate and use provided date or default to today
    $joinDate = date('Y-m-d');
    if (!empty($data['join_date'])) {
        $parsedDate = date_create($data['join_date']);
        if ($parsedDate) {
            $joinDate = date_format($parsedDate, 'Y-m-d');
        }
    }
    
    // Calculate expiration date based on plan - validate plan belongs to company
    $expirationDate = null;
    $validPlanId = null;
    
    $planName = 'Medlemskap';
    $planPrice = 0;
    
    if (!empty($data['membership_plan_id'])) {
        $planStmt = $db->prepare("SELECT id, name, price, billing_cycle FROM membership_plans WHERE id = ? AND company_id = ?");
        $planStmt->execute([$data['membership_plan_id'], $companyId]);
        $plan = $planStmt->fetch(PDO::FETCH_ASSOC);
        
        if ($plan) {
            // Plan validated - use its ID
            $validPlanId = $plan['id'];
            $planName = $plan['name'] ?? 'Medlemskap';
            $planPrice = floatval($plan['price'] ?? 0);
            $durationMonths = match($plan['billing_cycle'] ?? 'yearly') {
                'monthly' => 1,
                'quarterly' => 3,
                'yearly' => 12,
                default => 12
            };
            $expirationDate = date('Y-m-d', strtotime($joinDate . " +{$durationMonths} months"));
        }
        // If plan not found for this company, validPlanId stays null (safe)
    }
    
    // Generate member code and share code
    $memberCode = $existingMember['member_code'] ?? ('MBR-' . date('Y') . '-' . strtoupper(substr(bin2hex(random_bytes(3)), 0, 6)));
    $shareCode = $existingMember['share_code'] ?? strtoupper(substr(bin2hex(random_bytes(8)), 0, 12));
    $memberId = $existingMember['id'] ?? bin2hex(random_bytes(18));
    
    
    // Create membership record
    if ($existingMember) {
        $stmt = $db->prepare("
            UPDATE membership_members
            SET membership_plan_id = ?, status = 'active', join_date = ?, expiration_date = ?,
                payment_status = ?, paymentMethod = ?, cancellation_active = 0,
                cancellation_reasoning = NULL, auto_renew = 1
            WHERE id = ? AND company_id = ? AND customer_id = ?
        ");
        $stmt->execute([
            $validPlanId, $joinDate, $expirationDate, $paymentStatus, $paymentMethod,
            $memberId, $companyId, $customerId,
        ]);
    } else {
        $stmt = $db->prepare("
        INSERT INTO membership_members (
            id, company_id, customer_id, membership_plan_id, member_code, share_code,
            status, join_date, expiration_date, payment_status, paymentMethod, auto_renew, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, 1, NOW())
    ");
    
    $stmt->execute([
        $memberId,
        $companyId,
        $customerId,
        $validPlanId,
        $memberCode,
        $shareCode,
        $joinDate,
        $expirationDate,
        $paymentStatus,
        $paymentMethod
    ]);
    }
    
    // Log to unified_ledger when payment is confirmed as paid
    if ($paymentStatus === 'paid' && $planPrice > 0) {
        $ledger = new UnifiedLedgerService($db, $companyId);
        $result = $ledger->logTransaction([
            'order_id'         => 'MEM-' . $memberCode,
            'module_source'    => 'membership',
            'item_type'        => 'membership',
            'source_id'        => $memberId,
            'item_name'        => $planName,
            'quantity'         => 1,
            'selling_price'    => $planPrice,
            'customer_id'      => $customerId,
            'payment_method'   => $paymentMethod,
            'payment_status'   => 'completed',
            'transaction_type' => 'income',
            'category'         => 'Medlemskap',
        ]);
        if (!$result['success']) throw new RuntimeException('Kunne ikke lagre medlemsbetalingen.');
    }
    $db->commit();
    
    echo json_encode([
        'success' => true,
        'message' => $existingMember ? 'Eksisterende medlemskap er reaktivert med valgt periode og betalingsstatus.'
            : ($existingCustomer ? 'Medlem lagt til med eksisterende kundeopplysninger.' : 'Medlem lagt til'),
        'member_id' => $memberId,
        'member_code' => $memberCode
    ]);
    
} catch (Exception $e) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    http_response_code($e instanceof InvalidArgumentException ? 400 : 500);
    error_log("Error creating member: " . $e->getMessage());
    echo json_encode([
        'success' => false,
        'message' => 'Feil ved opprettelse: ' . $e->getMessage()
    ]);
}
