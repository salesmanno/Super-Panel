<?php
declare(strict_types=1);
require_once __DIR__.'/SalesMoney.php';
require_once __DIR__.'/tenant_customer_contacts.php';

function salesOnlineStorageReady(PDO $db): bool {
    try{$db->query('SELECT order_id FROM sales_online_order_details LIMIT 0')->closeCursor();return true;}
    catch(PDOException $e){if((int)($e->errorInfo[1]??0)===1146)return false;throw $e;}
}
function salesOnlineDetails(PDO $db,string $company,string $order,bool $lock=false): ?array {
    $q=$db->prepare('SELECT * FROM sales_online_order_details WHERE company_id=? AND order_id=?'.($lock?' FOR UPDATE':''));
    $q->execute([$company,$order]);return $q->fetch(PDO::FETCH_ASSOC)?:null;
}
function salesOnlineCustomer(PDO $db,string $company,array $order,?array $details): array {
    if($details) {
        $customer=json_decode($details['customer_snapshot'],true,32,JSON_THROW_ON_ERROR);
        if(!is_array($customer))throw new RuntimeException('Ordren har ugyldige kundeopplysninger.');
        return ['customer'=>$customer,'customer_source'=>$details['customer_source']??'snapshot'];
    }
    if(!empty($order['customer_id'])) {
        $email=tenantCustomerContactSql('tc','email');$phone=tenantCustomerContactSql('tc','phone');
        $q=$db->prepare("SELECT tc.*, $email AS resolved_email, $phone AS resolved_phone
            FROM tenant_customers tc WHERE tc.id=? AND tc.company_id=?");
        $q->execute([$order['customer_id'],$company]);$customer=$q->fetch(PDO::FETCH_ASSOC);
        if($customer) {
            $safe=array_intersect_key($customer,array_flip(['id','first_name','last_name','company_name','address_street','address_zip','address_city','address_country']));
            $safe['name']=trim(($customer['first_name']??'').' '.($customer['last_name']??''));
            $safe['email']=$customer['resolved_email']??'';$safe['phone']=$customer['resolved_phone']??'';
            return ['customer'=>$safe,'customer_source'=>'profile'];
        }
    }
    return ['customer'=>['id'=>null,'name'=>$order['guest_name']??'','phone'=>$order['guest_phone']??''],'customer_source'=>'guest'];
}
function salesOnlinePaymentState(array $order,array $items,array $ledger): string {
    if(in_array($order['status'],['cancelled','refunded'],true))return $order['status'];
    if(!$items)return 'unknown';
    if(!$ledger) {
        if(SalesMoney::minor($order['total'])===0 && in_array($order['status'],['paid','completed'],true))return 'paid';
        return $order['status']==='pending'?'pending':'unknown';
    }
    $states=array_unique(array_column($ledger,'payment_status'));
    $total=0;foreach($ledger as $line) {
        if(($line['status']??'')!=='active')return 'unknown';
        $total+=SalesMoney::minor($line['selling_price']);
    }
    if(count($ledger)!==count($items) || count($states)!==1 || $total!==SalesMoney::minor($order['total']))return 'unknown';
    $status=(string)reset($states);
    return in_array($status,['paid','completed'],true)?'paid':(in_array($status,['pending','authorized','failed','cancelled','refunded'],true)?$status:'unknown');
}
function salesOnlineShippingRevision(array $order,?array $details,string $paymentStatus): string {
    return hash('sha256',json_encode([$order['id'],$order['status'],$order['total'],$paymentStatus,
        $details['revision']??0,$details['fulfillment_status']??'new',$details['tracking_number']??null],JSON_THROW_ON_ERROR));
}
