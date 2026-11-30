<?php
declare(strict_types=1);
session_start();
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: private, no-store');
require_once __DIR__.'/../../config/database.php';
require_once __DIR__.'/../../includes/entity_form_fields.php';
require_once __DIR__.'/../../includes/service_booking_flow.php';
require_once __DIR__.'/../../includes/tenant_customer_contacts.php';
require_once __DIR__.'/../../includes/EmailService.php';
try {
    if (($_SERVER['REQUEST_METHOD']??'')!=='POST') throw new DomainException('Bruk POST.');
    $data=json_decode(file_get_contents('php://input'),true,16,JSON_THROW_ON_ERROR);
    if (!is_array($data)) throw new InvalidArgumentException('Ugyldig forespørsel.');
    entityFormRequireCsrf($data);
    $company=(string)($_SESSION['company_id']??'');
    $id=$data['booking_id']??null;
    $action=$data['action']??null;
    if (!is_string($id) || $id==='' || !in_array($action,['approve','reject'],true)) throw new InvalidArgumentException('Velg en time og godkjenning eller avslag.');
    $db=getDBConnection();
    entityFormRequireModuleAccess($db,$company,'reservation_service');
    session_write_close();
    $db->beginTransaction();
    // The booking row serializes repeat clicks and competing decisions.
    $q=$db->prepare('SELECT b.*,rs.price,rs.service_name FROM service_bookings b
        JOIN reservation_services rs ON rs.id=b.service_id AND rs.company_id=b.company_id
        WHERE b.id=? AND b.company_id=? FOR UPDATE');
    $q->execute([$id,$company]); $booking=$q->fetch(PDO::FETCH_ASSOC);
    if (!$booking) throw new OutOfBoundsException('Fant ikke timebestillingen.');
    $target=$action==='approve'?'confirmed':'cancelled';
    if ($booking['status']===$target) {
        $db->commit();
        echo json_encode(['success'=>true,'message'=>'Timebestillingen er allerede behandlet.']); exit;
    }
    if (!serviceBookingCanRespond($booking)) throw new DomainException('Bare ubehandlede gratisbestillinger kan godkjennes eller avslås her. Oppdater oversikten.');
    $emailSql=tenantCustomerContactSql('tc','email');
    $phoneSql=tenantCustomerContactSql('tc','phone');
    $q=$db->prepare("SELECT first_name AS customer_first_name,last_name AS customer_last_name,
        $emailSql AS customer_email,$phoneSql AS customer_phone FROM tenant_customers tc WHERE tc.id=? AND tc.company_id=?");
    $q->execute([$booking['customer_id'],$company]);
    $booking=array_replace($booking,$q->fetch(PDO::FETCH_ASSOC)?:[]);
    $booking=attachBookingFormAnswers($db,$company,[$booking])[0];
    $booking=enrichServiceBookings($db,$company,[$booking])[0];
    $recipient=$booking['customer_email']??'';
    if (!filter_var($recipient,FILTER_VALIDATE_EMAIL)) {
        throw new DomainException('Kunden mangler gyldig e-post. Oppdater kundedata før du svarer.');
    }
    $status=$action==='approve'?'Godkjent':'Avslått';
    $q=$db->prepare('SELECT name FROM tenant_companies WHERE id=?');
    $q->execute([$company]); $companyName=(string)$q->fetchColumn();
    $variables=[
        'first_name'=>$booking['customer_first_name'],'last_name'=>$booking['customer_last_name'],
        'customer_name'=>$booking['customer_name'],'customer_email'=>$recipient,
        'customer_phone'=>$booking['customer_phone'],'company_name'=>$companyName,
        'service_name'=>$booking['service_name'],'booking_date'=>date('d.m.Y',strtotime($booking['booking_date'])),
        'start_time'=>substr($booking['start_time'],0,5),'end_time'=>substr($booking['end_time'],0,5),
        'status'=>$status,'response_status'=>$status,'booking_status'=>$status,
        'address'=>$booking['work_address']['address'],'map_url'=>$booking['work_address']['map_url']??'',
    ];
    // Escape submitted data, not the administrator's authoritative template.
    $variables=array_map(static fn($v)=>htmlspecialchars((string)$v,ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8'),$variables);
    $mail=(new EmailService($db,$company))->send(['template'=>'services_response','to'=>$recipient,
        'data'=>$variables,'module_source'=>'reservations','source_id'=>$id]);
    if (empty($mail['success'])) throw new DomainException('Svaret ble ikke lagret. Kontroller aktiv services_response-mal og e-postoppsett.');
    $q=$db->prepare('UPDATE service_bookings SET status=?,updated_at=NOW() WHERE id=? AND company_id=?');
    $q->execute([$target,$id,$company]);
    $db->commit();
    header('X-Portal-Changed: 1');
    echo json_encode(['success'=>true,'message'=>$status.'. E-post er lagt i sendekø.'],JSON_UNESCAPED_UNICODE);
} catch (Throwable $e) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    $expected=$e instanceof DomainException || $e instanceof InvalidArgumentException || $e instanceof OutOfBoundsException || $e instanceof JsonException || $e instanceof TenantAuditException;
    http_response_code($e instanceof TenantAuditException?403:($expected?400:500));
    if (!$expected) error_log('Service booking response failed: '.get_class($e));
    echo json_encode(['success'=>false,'message'=>$expected?$e->getMessage():'Kunne ikke behandle timebestillingen.'],JSON_UNESCAPED_UNICODE);
}
