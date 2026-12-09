<?php
declare(strict_types=1);
require_once __DIR__.'/service_booking_flow.php';
require_once __DIR__.'/sales_online_order_storage.php';

/** Batch lookups only. Every source row is rechecked against the selected company. */
function tenantNoticeDetailSources(PDO $db,string $company,string $kind,array $ids): array {
    if (!$ids) return [];
    $from=[
        'event_registration'=>'event_registrations r WHERE r.company_id=?',
        'event_ticket'=>'events_checkin r JOIN events_eventdata s ON s.id=r.event_id WHERE s.company_id=?',
        'rental_request'=>'rental_schedule r WHERE r.company_id=?',
        'rental_contract'=>'rental_contracts r WHERE r.company_id=?',
        'membership'=>'membership_members r WHERE r.company_id=?',
        'membership_renewal'=>'membership_members_renew r WHERE r.company_id=?',
        'service_booking'=>'service_bookings r WHERE r.company_id=?',
        'sales_order'=>'sales_orders_items r JOIN sales_orders o ON o.id=r.order_id WHERE o.company_id=?',
    ][$kind]??null;
    if (!$from) throw new InvalidArgumentException('Ukjent registreringstype.');
    $marks=implode(',',array_fill(0,count($ids),'?'));
    $q=$db->prepare("SELECT r.* FROM $from AND r.id IN ($marks)");
    $q->execute(array_merge([$company],$ids));
    return array_column($q->fetchAll(PDO::FETCH_ASSOC),null,'id');
}

function tenantNoticeEnrichDetails(PDO $db,string $company,array $rows): array {
    if (!$rows) return [];
    $sources=[];
    foreach (array_unique(array_column($rows,'source_type')) as $kind) {
        $ids=array_column(array_filter($rows,static fn($r)=>$r['source_type']===$kind),'resource_id');
        $sources[$kind]=tenantNoticeDetailSources($db,$company,$kind,$ids);
    }
    $registrationIds=array_values(array_unique(array_filter(array_column($sources['event_ticket']??[],'registration_id'))));
    $registrations=tenantNoticeDetailSources($db,$company,'event_registration',$registrationIds);
    $customerIds=array_values(array_unique(array_filter(array_column($rows,'customer_id'))));
    $customers=[];
    if ($customerIds) {
        $marks=implode(',',array_fill(0,count($customerIds),'?'));
        $q=$db->prepare("SELECT id,first_name,last_name,address_street,address_zip,address_city
            FROM tenant_customers WHERE company_id=? AND id IN ($marks)");
        $q->execute(array_merge([$company],$customerIds));
        $customers=array_column($q->fetchAll(PDO::FETCH_ASSOC),null,'id');
    }
    $bookings=array_values($sources['service_booking']??[]);
    $staff=[];
    if ($bookings) {
        $staffIds=array_values(array_unique(array_filter(array_column($bookings,'staff_id'))));
        if ($staffIds) {
            $marks=implode(',',array_fill(0,count($staffIds),'?'));
            $q=$db->prepare("SELECT id,first_name,last_name FROM tenant_staff WHERE company_id=? AND id IN ($marks)");
            $q->execute(array_merge([$company],$staffIds));
            $staff=array_column($q->fetchAll(PDO::FETCH_ASSOC),null,'id');
        }
        $bookings=attachBookingFormAnswers($db,$company,$bookings);
        $bookings=enrichServiceBookings($db,$company,$bookings);
        $sources['service_booking']=array_column($bookings,null,'id');
    }
    $orders=[];$orderItems=[];$online=[];
    $orderIds=array_values(array_unique(array_filter(array_column($sources['sales_order']??[],'order_id'))));
    if ($orderIds) {
        $marks=implode(',',array_fill(0,count($orderIds),'?'));
        $q=$db->prepare("SELECT * FROM sales_orders WHERE company_id=? AND id IN ($marks)");
        $q->execute(array_merge([$company],$orderIds));
        $orders=array_column($q->fetchAll(PDO::FETCH_ASSOC),null,'id');
        $q=$db->prepare("SELECT i.* FROM sales_orders_items i JOIN sales_orders o ON o.id=i.order_id
            WHERE o.company_id=? AND o.id IN ($marks) ORDER BY i.created_at,i.id");
        $q->execute(array_merge([$company],$orderIds));
        foreach ($q->fetchAll(PDO::FETCH_ASSOC) as $item) $orderItems[$item['order_id']][]=$item;
        if (salesOnlineStorageReady($db)) {
            $q=$db->prepare("SELECT * FROM sales_online_order_details WHERE company_id=? AND order_id IN ($marks)");
            $q->execute(array_merge([$company],$orderIds));
            $online=array_column($q->fetchAll(PDO::FETCH_ASSOC),null,'order_id');
        }
    }
    // Use the existing ledger relation. Never infer shared payments from a customer or timestamp.
    $ids=array_column($rows,'resource_id');
    foreach ($sources['membership']??[] as $member) if (!empty($member['member_code'])) $ids[]='MEM-'.$member['member_code'];
    $ids=array_values(array_unique(array_merge($ids,$orderIds)));
    $marks=implode(',',array_fill(0,count($ids),'?'));
    $q=$db->prepare("SELECT source_id,order_id,module_source,item_type,selling_price,payment_status,status
        FROM unified_ledger WHERE company_id=? AND (source_id IN ($marks) OR order_id IN ($marks))
        AND module_source IN ('events','membership','sales','reservation','rental')");
    $q->execute(array_merge([$company],$ids,$ids));
    $ledger=$q->fetchAll(PDO::FETCH_ASSOC);
    foreach ($rows as &$row) {
        $row['_notice_created_at']=$row['created_at'];
        $source=$sources[$row['source_type']][$row['resource_id']]??[];
        $customer=$customers[$row['customer_id']??'']??[];
        $row['customer_name']=trim(($customer['first_name']??$row['first_name']??'').' '.($customer['last_name']??$row['last_name']??''))
            ?: ($row['guest_name']?:'Kunde');
        $row['address']=null;$row['payment_group']=null;
        $row['ticket_price']=null;$row['amount_due']=null;
        if (in_array($row['source_type'],['event_ticket','event_registration'],true)) {
            $row['registration_id']=$row['source_type']==='event_registration'?$row['resource_id']:($source['registration_id']??null);
            $row['ticket_price']=$source['ticket_price']??$row['amount'];
            $row['amount_due']=in_array(strtolower((string)$row['payment_status']),['paid','completed','betalt'],true)
                ? '0.00' : (float)$row['amount']*(float)$row['quantity'];
            if (!empty($source['attendee_name'])) $row['customer_name']=$source['attendee_name'];
            foreach (['email','phone'] as $key) if (!empty($source['attendee_'.$key])) $row[$key]=$source['attendee_'.$key];
            $row['created_at']=$registrations[$source['registration_id']??'']['created_at']??$row['created_at'];
        }
        if ($row['source_type']==='service_booking') {
            $performer=$staff[$source['staff_id']??'']??[];
            $row['staff_name']=trim(($performer['first_name']??'').' '.($performer['last_name']??''))?:null;
            $row['customer_name']=($source['customer_name']??'')?:$row['customer_name'];
            foreach (['email','phone'] as $key) if (!empty($source['customer_'.$key])) $row[$key]=$source['customer_'.$key];
            $row['booking_date']=$source['booking_date']??null;
            $row['start_time']=$source['start_time']??null;$row['end_time']=$source['end_time']??null;
            $row['address']=($source['work_address']['kind']??'')==='customer'?$source['work_address']['address']:null;
            $row['show_address']=($source['work_address']['kind']??'')==='customer';
        }
        if (in_array($row['source_type'],['rental_request','rental_contract'],true)) {
            foreach (['start_date','start_time','end_date','end_time'] as $key) $row[$key]=$source[$key]??null;
            if (!empty($source['customer_name'])) $row['customer_name']=$source['customer_name'];
            foreach (['email','phone'] as $key) if (!empty($source['customer_'.$key])) $row[$key]=$source['customer_'.$key];
        }
        if ($row['source_type']==='sales_order') {
            $order=$orders[$source['order_id']]??[];
            $details=$online[$source['order_id']]??null;
            $snapshot=$details?json_decode($details['customer_snapshot'],true,32,JSON_THROW_ON_ERROR):[];
            $customer=array_replace($customer,is_array($snapshot)?$snapshot:[]);
            $row['customer_name']=trim(($customer['first_name']??'').' '.($customer['last_name']??''))
                ?: ($customer['name']??$order['guest_name']??$row['customer_name']);
            foreach (['email','phone'] as $key) $row[$key]=$customer[$key]??$order['guest_'.$key]??$row[$key];
            $row['created_at']=$order['created_at']??$row['created_at'];
            $row['address']=tenantNoticeAddress($customer);
            $row['order_id']=$source['order_id']??null;
            $row['order_number']=salesShortOrderNumber($order['order_number']??'');
            $row['order_total']=$order['total']??null;
            $row['fulfillment_status']=$details['fulfillment_status']??'new';
            $row['freighter']=$order['freighter']??null;
            $row['order_items']=array_map(static fn($item)=>[
                'name'=>$item['description']??'Vare','quantity'=>$item['quantity'],'amount'=>$item['line_total']
            ],$orderItems[$source['order_id']]??[]);
            $row['selected_product_id']=$source['product_id']??null;
            $row['payment_group']=$source['order_id'];
            $orderLedger=array_values(array_filter($ledger,static fn($entry)=>$entry['module_source']==='sales' && $entry['order_id']===$source['order_id']));
            $row['payment_status']=salesOnlinePaymentState($order,$orderItems[$source['order_id']]??[],$orderLedger);
        }
        // Preserve the original payment linkage for separate tickets/memberships.
        $references=[];$memberPrices=[];
        foreach ($ledger as $entry) {
            if ($entry['module_source']!==$row['module_key']) continue;
            // A later renewal is not part of the original membership purchase.
            if ($row['source_type']==='membership' && $entry['item_type']==='membership_renewal') continue;
            $matches=(string)$entry['source_id']===(string)$row['resource_id']
                || (string)$entry['order_id']===(string)$row['resource_id']
                || ($row['source_type']==='membership' && !empty($source['member_code']) && $entry['order_id']==='MEM-'.$source['member_code']);
            if ($matches && $entry['status']==='active' && !empty($entry['order_id'])) {
                $references[]=$entry['order_id'];
                if ($row['source_type']==='membership' && $entry['item_type']==='membership') $memberPrices[]=$entry['selling_price'];
            }
        }
        // Never sum lifetime payments or guess between duplicate ledger entries.
        if (count($memberPrices)===1) $row['amount']=$memberPrices[0];
        $references=array_values(array_unique($references));
        if (count($references)===1 && !$row['payment_group']) $row['payment_group']=$references[0];
        if (!empty($source['payment_reference'])) $row['payment_group']=$source['payment_reference'];
        if ($row['payment_group']) $row['payment_group']=hash('sha256',$row['module_key'].':'.$row['payment_group']);
    }
    unset($row);
    return $rows;
}

function tenantNoticeAddress(array $customer): ?string {
    $address=implode(', ',array_filter([trim((string)($customer['address_street']??'')),
        trim(($customer['address_zip']??'').' '.($customer['address_city']??''))],static fn($v)=>$v!==''));
    return $address!==''?$address:null;
}
