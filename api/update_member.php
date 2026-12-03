<?php
session_start();
header('Content-Type: application/json');

if (!isset($_SESSION['tenant_admin_id'])) {
    echo json_encode(['success' => false, 'message' => 'Ikke autentisert']);
    exit;
}

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../includes/tenant_customer_contacts.php';

try {
    $data = json_decode(file_get_contents('php://input'), true);
    
    if (empty($data['member_id'])) {
        echo json_encode(['success' => false, 'message' => 'Medlem-ID mangler']);
        exit;
    }

    $db = getDBConnection();
    $db->beginTransaction();
    
    $memberId = $data['member_id'];
    $companyId = $_SESSION['company_id'];
    
    // Get the member record to find customer_id
    $memberStmt = $db->prepare("SELECT customer_id FROM membership_members WHERE id = ? AND company_id = ?");
    $memberStmt->execute([$memberId, $companyId]);
    $member = $memberStmt->fetch(PDO::FETCH_ASSOC);
    
    if (!$member) {
        $db->rollBack();
        echo json_encode(['success' => false, 'message' => 'Medlem ikke funnet']);
        exit;
    }
    
    $customerId = $member['customer_id'];
    if (!$customerId && (array_key_exists('email', $data) || array_key_exists('phone', $data))) {
        throw new InvalidArgumentException('Medlemmet mangler kundekobling. Kontaktopplysninger kan ikke lagres.');
    }
    
    // Fields that belong to tenant_customers
    $customerFieldMapping = [
        'first_name' => 'first_name',
        'last_name' => 'last_name',
        'address' => 'address_street',
        'address_zip' => 'address_zip',
        'poststed' => 'address_city',
        'dateofbirth' => 'date_of_birth',
        'notes' => 'notes'
    ];
    
    // Fields that belong to membership_members
    $memberFields = ['membership_plan_id', 'status', 'auto_renew'];
    
    $customerUpdates = [];
    $customerParams = [];
    $memberUpdates = [];
    $memberParams = [];

    if (array_key_exists('dateofbirth', $data) && $data['dateofbirth'] !== '' && $data['dateofbirth'] !== null) {
        $value = $data['dateofbirth'];
        $date = is_string($value) ? DateTimeImmutable::createFromFormat('!Y-m-d', $value) : false;
        if (!$date || $date->format('Y-m-d') !== $value || $value > date('Y-m-d')) {
            throw new InvalidArgumentException('Oppgi en gyldig fødselsdato, ikke et fødselsnummer.');
        }
    }
    if (!$customerId && array_intersect(array_keys($data), array_keys($customerFieldMapping))) {
        throw new InvalidArgumentException('Medlemmet mangler kundekobling. Personopplysninger kan ikke lagres.');
    }
    
    // Build customer updates
    foreach ($customerFieldMapping as $inputField => $dbField) {
        if (array_key_exists($inputField, $data)) {
            if ($data[$inputField] !== null && !is_string($data[$inputField])) {
                throw new InvalidArgumentException('Ugyldig feltverdi.');
            }
            $customerUpdates[] = "$dbField = ?";
            $customerParams[] = $data[$inputField] === '' ? null : $data[$inputField];
        }
    }
    
    // Build member updates
    foreach ($memberFields as $field) {
        if (isset($data[$field])) {
            $memberUpdates[] = "$field = ?";
            $memberParams[] = $data[$field] ?: null;
        }
    }
    
    $updatedCustomer = false;
    $updatedMember = false;
    
    // Update tenant_customers if there are customer field changes
    if (!empty($customerUpdates) && $customerId) {
        $customerParams[] = $customerId;
        $customerParams[] = $companyId;
        
        $sql = "UPDATE tenant_customers SET " . implode(', ', $customerUpdates) . " WHERE id = ? AND company_id = ?";
        $stmt = $db->prepare($sql);
        $stmt->execute($customerParams);
        $updatedCustomer = true;
    }

    foreach (['email', 'phone'] as $contactType) {
        if (array_key_exists($contactType, $data)) {
            tenantCustomerSetPrimaryContact(
                $db,
                (string) $companyId,
                (string) $customerId,
                $contactType,
                (string) ($data[$contactType] ?? '')
            );
            $updatedCustomer = true;
        }
    }
    
    // Update membership_members if there are member field changes
    if (!empty($memberUpdates)) {
        $memberParams[] = $memberId;
        $memberParams[] = $companyId;
        
        $sql = "UPDATE membership_members SET " . implode(', ', $memberUpdates) . " WHERE id = ? AND company_id = ?";
        $stmt = $db->prepare($sql);
        $stmt->execute($memberParams);
        $updatedMember = true;
    }
    
    if (!$updatedCustomer && !$updatedMember) {
        $db->rollBack();
        echo json_encode(['success' => false, 'message' => 'Ingen felt å oppdatere']);
        exit;
    }
    
    $db->commit();
    
    echo json_encode([
        'success' => true,
        'message' => 'Medlem oppdatert',
        'updated_customer' => $updatedCustomer,
        'updated_member' => $updatedMember
    ]);
    
} catch (Exception $e) {
    if (isset($db) && $db->inTransaction()) {
        $db->rollBack();
    }
    error_log("Error updating member: " . $e->getMessage());
    echo json_encode([
        'success' => false,
        'message' => 'Feil ved oppdatering: ' . $e->getMessage()
    ]);
}
