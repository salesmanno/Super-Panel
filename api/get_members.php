<?php
session_start();
if (isset($_SESSION['tenant_admin_id'], $_SESSION['company_id']) && empty($_SESSION['entity_form_csrf'])) {
    $_SESSION['entity_form_csrf'] = bin2hex(random_bytes(32));
}
session_write_close();
header('Content-Type: application/json');
header('Cache-Control: no-store');

if (!isset($_SESSION['tenant_admin_id'])) {
    echo json_encode(['success' => false, 'message' => 'Ikke autentisert']);
    exit;
}

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../includes/tenant_customer_contacts.php';

try {
    $db        = getDBConnection();
    $companyId = $_SESSION['company_id'];
    $customerEmailSql = tenantCustomerContactSql('c', 'email');
    $customerPhoneSql = tenantCustomerContactSql('c', 'phone');

    if (isset($_GET['stats']) && $_GET['stats'] == '1') {
        $totalStmt = $db->prepare("
            SELECT COUNT(*) FROM membership_members
            WHERE company_id = ?
              AND (cancellation_active IS NULL OR cancellation_active = 0)
              AND payment_status = 'paid'
              AND expiration_date > CURDATE()
        ");
        $totalStmt->execute([$companyId]);
        $total = (int)$totalStmt->fetchColumn();

        $expiredStmt = $db->prepare("
            SELECT COUNT(*) FROM membership_members
            WHERE company_id = ?
              AND (cancellation_active IS NULL OR cancellation_active = 0)
              AND expiration_date < CURDATE()
        ");
        $expiredStmt->execute([$companyId]);
        $expired = (int)$expiredStmt->fetchColumn();

        $renewedStmt = $db->prepare("
            SELECT COUNT(*) FROM membership_members_renew mmr
            JOIN membership_members mm ON mm.id = mmr.membership_member_id
            WHERE mm.company_id = ?
              AND mmr.status = 'completed'
              AND YEAR(mmr.completed_at) = YEAR(CURDATE())
        ");
        $renewedStmt->execute([$companyId]);
        $renewedThisYear = (int)$renewedStmt->fetchColumn();

        echo json_encode([
            'success'           => true,
            'total'             => $total,
            'expired'           => $expired,
            'renewed_this_year' => $renewedThisYear,
        ]);
        exit;
    }

    $cancelled = isset($_GET['cancelled']) && $_GET['cancelled'] == '1';

    $cancelFilter = $cancelled
        ? "AND mm.cancellation_active = 1"
        : "AND (mm.cancellation_active IS NULL OR mm.cancellation_active = 0)";

    $stmt = $db->prepare("
        SELECT
            mm.id as member_id,
            mm.member_code,
            mm.membership_plan_id,
            mm.join_date,
            mm.expiration_date as expiry_date,
            mm.auto_renew,
            mm.my_membership_page_active,
            mm.status,
            mm.payment_status,
            mm.Automailer_Sent,
            mm.cancellation_active,
            mm.cancellation_reasoning,
            c.id as customer_id,
            c.first_name,
            c.last_name,
            {$customerEmailSql} AS email,
            {$customerPhoneSql} AS phone,
            c.address_street as address,
            c.address_zip,
            c.address_city as poststed,
            c.date_of_birth as dateofbirth,
            c.notes,
            p.name as membership_type,
            p.price as plan_price,
            p.share_code
        FROM membership_members mm
        LEFT JOIN tenant_customers c ON mm.customer_id = c.id AND c.company_id = mm.company_id
        LEFT JOIN membership_plans p ON mm.membership_plan_id = p.id
        WHERE mm.company_id = ?
          {$cancelFilter}
        ORDER BY mm.created_at DESC
    ");

    $stmt->execute([$companyId]);
    $members = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $subStmt = $db->prepare("SELECT subdomain FROM tenant_companies WHERE id = ? LIMIT 1");
    $subStmt->execute([$companyId]);
    $subdomain = $subStmt->fetchColumn() ?: '';

    echo json_encode(['success' => true, 'members' => $members, 'subdomain' => $subdomain,
        'csrf_token' => $_SESSION['entity_form_csrf']]);

} catch (Exception $e) {
    error_log("Error fetching members: " . $e->getMessage());
    echo json_encode(['success' => false, 'message' => 'Feil ved henting av medlemmer: ' . $e->getMessage()]);
}
