<?php
ob_start();
register_shutdown_function(function() {
    $error = error_get_last();
    if ($error && in_array($error['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR])) {
        ob_end_clean();
        header('Content-Type: application/json');
        echo json_encode(['success' => false, 'error' => 'Server-feil: ' . $error['message']]);
        exit;
    }
});

session_start();
session_write_close();
header('Content-Type: application/json');
header('Cache-Control: no-store');

if (!isset($_SESSION['tenant_admin_id']) || !isset($_SESSION['company_id'])) {
    ob_end_clean();
    echo json_encode(['success' => false, 'error' => 'Ikke innlogget']);
    exit;
}

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../includes/tenant_customer_contacts.php';
require_once __DIR__ . '/../includes/event_email_recipients.php';

try {
    $db = getDBConnection();
    $companyId = $_SESSION['company_id'];
    $source = $_GET['source'] ?? 'customers';
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
        http_response_code(405); throw new InvalidArgumentException('Bruk GET.');
    }
    if (!is_string($source) || !in_array($source,['customers','members','events'],true)) {
        throw new InvalidArgumentException('Ugyldig mottakerkilde.');
    }
    $keys = portalModuleKeys($db,(string)$companyId);
    portalRequireEmailAccess($keys,$source === 'events');
    if ($source === 'events') {
        $eventId = $_GET['event_id'] ?? '';
        if (!is_string($eventId)) throw new InvalidArgumentException('Velg et arrangement.');
        if ($eventId === '') {
            $q = $db->prepare('SELECT id,title,start_date FROM events_eventdata WHERE company_id=? ORDER BY start_date DESC,title,id');
            $q->execute([$companyId]);
            $result = ['events'=>$q->fetchAll(PDO::FETCH_ASSOC),'recipients'=>[]];
        } else $result = eventEmailRecipients($db,(string)$companyId,$eventId);
        ob_end_clean();
        echo json_encode(['success'=>true,'source'=>'events']+$result,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
        exit;
    }
    $customerEmailSql = tenantCustomerContactSql('tc', 'email');

    if ($source === 'members') {
        $stmt = $db->prepare("
            SELECT DISTINCT
                tc.id,
                tc.first_name,
                tc.last_name,
                {$customerEmailSql} AS email
            FROM membership_members mm
            JOIN tenant_customers tc
              ON tc.id = mm.customer_id
             AND tc.company_id = mm.company_id
            WHERE mm.company_id = ?
              AND mm.status = 'active'
              AND (mm.cancellation_active IS NULL OR mm.cancellation_active = 0)
              AND (mm.expiration_date IS NULL OR mm.expiration_date >= CURDATE())
              AND {$customerEmailSql} IS NOT NULL
              AND {$customerEmailSql} != ''
            ORDER BY tc.last_name, tc.first_name
        ");
        $stmt->execute([$companyId]);
    } else {
        $stmt = $db->prepare("
            SELECT tc.id, tc.first_name, tc.last_name, {$customerEmailSql} AS email
            FROM tenant_customers tc
            WHERE tc.company_id = ?
              AND {$customerEmailSql} IS NOT NULL
              AND {$customerEmailSql} != ''
              AND tc.status = 'active'
            ORDER BY tc.last_name, tc.first_name
        ");
        $stmt->execute([$companyId]);
    }

    $recipients = $stmt->fetchAll(PDO::FETCH_ASSOC);

    ob_end_clean();
    echo json_encode([
        'success'    => true,
        'recipients' => $recipients,
        'source'     => $source
    ]);

} catch (\Throwable $e) {
    ob_end_clean();
    $expected = $e instanceof DomainException || $e instanceof InvalidArgumentException || $e instanceof OutOfBoundsException;
    if (http_response_code()<400) http_response_code($expected ? 400 : 500);
    if (!$expected) error_log('Recipient lookup failed: '.get_class($e));
    echo json_encode(['success' => false, 'error' => $expected ? $e->getMessage() : 'Mottakerne kunne ikke lastes. Prøv igjen.']);
}
