<?php
declare(strict_types=1);
require_once __DIR__.'/booking_form_answers.php';

/** Submitted answers take precedence over the customer's current profile. */
function serviceBookingCustomerData(array $booking, array $customer): array {
    $values=[];
    foreach ($booking['form_answers']??[] as $row) {
        $values[(string)$row['field_name']]=trim((string)($row['value']??''));
    }
    $aliases=[
        'first_name'=>['first_name'],'last_name'=>['last_name'],
        'email'=>['email'],'phone'=>['phone','telephone'],
        'address_street'=>['street_address','street','address_street','address'],
        'address_zip'=>['postal_code','zip','address_zip'],
        'address_city'=>['city','postal_city','poststed','address_city'],
    ];
    $result=[];
    foreach ($aliases as $key=>$names) {
        $result[$key]=(string)($customer[$key]??'');
        foreach ($names as $name) if (($values[$name]??'')!=='') {
            $result[$key]=$values[$name]; break;
        }
    }
    return $result;
}

function serviceBookingWorkAddress(bool $atCompany,array $company,array $customer): array {
    $source=$atCompany?$company:$customer;
    $street=trim((string)($source['address_street']??''));
    $locality=trim(($source['address_zip']??'').' '.($source['address_city']??''));
    $address=implode(', ',array_filter([$street,$locality],static fn($v)=>$v!==''));
    return ['kind'=>$atCompany?'company':'customer','address'=>$address,
        'map_url'=>$address!==''?'https://www.google.com/maps/search/?api=1&query='.rawurlencode($address):null];
}

/** Booking intake must enforce the workplace rule, not merely hide/show fields. */
function serviceBookingRequireCustomerAddress(PDO $db,string $company,string $service,array $submitted,?string $customerId=null): void {
    if (!serviceRequiredAddressAvailable($db)) return;
    $q=$db->prepare('SELECT requires_address FROM reservation_services WHERE id=? AND company_id=?');
    $q->execute([$service,$company]); $atCompany=$q->fetchColumn();
    if ($atCompany===false) throw new OutOfBoundsException('Tjenesten finnes ikke.');
    if ((bool)$atCompany) return;
    $customer=[];
    if ($customerId!==null && $customerId!=='') {
        $q=$db->prepare('SELECT address_street,address_zip,address_city FROM tenant_customers WHERE id=? AND company_id=?');
        $q->execute([$customerId,$company]); $customer=$q->fetch(PDO::FETCH_ASSOC)?:[];
    }
    $rows=[];
    foreach ($submitted as $name=>$value) if (is_scalar($value)) $rows[]=['field_name'=>$name,'value'=>$value];
    $customer=serviceBookingCustomerData(['form_answers'=>$rows],$customer);
    foreach (['address_street','address_zip','address_city'] as $key) {
        if (trim($customer[$key])==='') throw new InvalidArgumentException('Oppgi gateadresse, postnummer og poststed for arbeid hos kunden.');
    }
}

function serviceBookingIsPaid(array $booking): bool {
    return in_array(strtolower((string)($booking['payment_status']??'')),['paid','completed','betalt'],true);
}

/** No client-supplied payment amount/status participates in this decision. */
function serviceBookingCanRespond(array $booking): bool {
    return ($booking['status']??'')==='pending'
        && isset($booking['price']) && (float)$booking['price']===0.0
        && !serviceBookingIsPaid($booking);
}

function serviceRequiredAddressAvailable(PDO $db): bool {
    static $cache;
    $cache??=new WeakMap();
    if (!isset($cache[$db])) {
        $q=$db->query("SHOW COLUMNS FROM reservation_services LIKE 'requires_address'");
        $cache[$db]=(bool)$q->fetch(PDO::FETCH_ASSOC);
    }
    return $cache[$db];
}

/** Same resolver is used by the carousel, daily agenda and response emails. */
function enrichServiceBookings(PDO $db,string $company,array $bookings): array {
    $q=$db->prepare('SELECT address_street,address_zip,address_city FROM tenant_companies WHERE id=?');
    $q->execute([$company]); $companyData=$q->fetch(PDO::FETCH_ASSOC)?:[];
    $ids=array_values(array_unique(array_filter(array_column($bookings,'customer_id'))));
    $customers=[];
    if ($ids) {
        $marks=implode(',',array_fill(0,count($ids),'?'));
        $q=$db->prepare("SELECT id,first_name,last_name,address_street,address_zip,address_city
            FROM tenant_customers WHERE company_id=? AND id IN ($marks)");
        $q->execute(array_merge([$company],$ids));
        foreach ($q->fetchAll(PDO::FETCH_ASSOC) as $row) $customers[$row['id']]=$row;
    }
    $services=[];
    $serviceIds=array_values(array_unique(array_filter(array_column($bookings,'service_id'))));
    if ($serviceIds && serviceRequiredAddressAvailable($db)) {
        $marks=implode(',',array_fill(0,count($serviceIds),'?'));
        $q=$db->prepare("SELECT id,requires_address FROM reservation_services WHERE company_id=? AND id IN ($marks)");
        $q->execute(array_merge([$company],$serviceIds));
        foreach ($q->fetchAll(PDO::FETCH_ASSOC) as $row) $services[$row['id']]=(bool)$row['requires_address'];
    }
    foreach ($bookings as &$booking) {
        $customer=$customers[$booking['customer_id']??'']??[];
        foreach (['first_name','last_name','email','phone'] as $key) {
            $customer[$key]=$booking['customer_'.$key]??$customer[$key]??'';
        }
        $customer=serviceBookingCustomerData($booking,$customer);
        foreach (['first_name','last_name','email','phone'] as $key) $booking['customer_'.$key]=$customer[$key];
        $booking['customer_name']=trim($customer['first_name'].' '.$customer['last_name']);
        $booking['work_address']=serviceBookingWorkAddress($services[$booking['service_id']??'']??true,$companyData,$customer);
        $booking['price']=$booking['price']??$booking['service_price']??null;
        $booking['can_respond']=serviceBookingCanRespond($booking);
    }
    unset($booking);
    return $bookings;
}

/** Database payment_status is written by payment intake, never by this endpoint. */
function serviceBookingConfirmPaid(PDO $db,string $company): void {
    $db->prepare("UPDATE service_bookings SET status='confirmed',updated_at=NOW()
        WHERE company_id=? AND status='pending' AND LOWER(payment_status) IN ('paid','completed','betalt')")
        ->execute([$company]);
}
