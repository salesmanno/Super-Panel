<?php
declare(strict_types=1);
require_once __DIR__.'/portal_module_access.php';
require_once __DIR__.'/tenant_customer_contacts.php';

/** Case-insensitive mailbox identity; keep names from the first usable contact. */
function eventEmailRecipientList(array $rows): array {
    $unique = []; $omitted = 0;
    foreach ($rows as $row) {
        $email = trim((string)($row['email'] ?? ''));
        if (!filter_var($email,FILTER_VALIDATE_EMAIL)) { $omitted++; continue; }
        $key = strtolower($email);
        if (!isset($unique[$key])) $unique[$key] = [
            'id'=>(string)$row['id'],'first_name'=>(string)($row['first_name'] ?? ''),
            'last_name'=>(string)($row['last_name'] ?? ''),'email'=>$email,
        ];
    }
    return ['recipients'=>array_values($unique),'omitted'=>$omitted,'participant_count'=>count($rows)];
}

function eventEmailRecipients(PDO $db, string $company, string $event): array {
    if ($event === '' || strlen($event)>100) throw new InvalidArgumentException('Velg et arrangement.');
    $q = $db->prepare('SELECT id,title FROM events_eventdata WHERE id=? AND company_id=?');
    $q->execute([$event,$company]);
    $row = $q->fetch(PDO::FETCH_ASSOC);
    if (!$row) throw new OutOfBoundsException('Arrangementet finnes ikke i denne bedriften.');
    $email = tenantCustomerContactSql('tc','email');
    // Check-in rows include secondary attendees, not just the registration's payer.
    // Registrations awaiting ticket issuance are included once, without inventing guests.
    $q = $db->prepare("SELECT ec.id,tc.first_name,tc.last_name,{$email} AS email
        FROM events_checkin ec
        JOIN tenant_customers tc ON tc.id=ec.customer_id AND tc.company_id=?
        LEFT JOIN event_registrations er ON er.id=ec.registration_id AND er.company_id=tc.company_id AND er.event_id=ec.event_id
        WHERE ec.event_id=?
          AND LOWER(COALESCE(ec.payment_status,'')) NOT IN ('cancelled','canceled','rejected')
          AND ((ec.registration_id IS NULL OR ec.registration_id='') OR
               (er.id IS NOT NULL AND LOWER(COALESCE(er.approval_status,'')) NOT IN ('cancelled','canceled','rejected')))
        UNION ALL
        SELECT er.id,tc.first_name,tc.last_name,{$email} AS email
        FROM event_registrations er
        JOIN tenant_customers tc ON tc.id=er.customer_id AND tc.company_id=er.company_id
        WHERE er.company_id=? AND er.event_id=?
          AND LOWER(COALESCE(er.approval_status,'')) NOT IN ('cancelled','canceled','rejected')
          AND NOT EXISTS (SELECT 1 FROM events_checkin ec WHERE ec.registration_id=er.id AND ec.event_id=er.event_id)
        ORDER BY last_name,first_name");
    $q->execute([$company,$event,$company,$event]);
    return ['event'=>['id'=>(string)$row['id'],'title'=>(string)$row['title']]] + eventEmailRecipientList($q->fetchAll(PDO::FETCH_ASSOC));
}
