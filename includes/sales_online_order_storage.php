<?php
declare(strict_types=1);
require_once __DIR__.'/SalesMoney.php';
require_once __DIR__.'/tenant_customer_contacts.php';

function salesShortOrderNumber(?string $number): string {
    $raw=trim((string)$number);
    if($raw==='')return '';
    if(preg_match('/^SVC[_-]SALES-([A-Za-z0-9]{5,})$/i',$raw,$m)) {
        $token=strtoupper(substr($m[1],0,5));
    } elseif(preg_match('/^(?:N|S)-\d{8}-([A-Fa-f0-9]{32})$/',$raw,$m)) {
        $token=strtoupper(substr($m[1],0,5));
    } else {
        $compact=strtoupper(preg_replace('/[^A-Za-z0-9]/','',$raw)??'');
        $token=substr($compact,-5);
        if(strlen($token)<5)$token=str_pad($token,5,'0',STR_PAD_LEFT);
    }
    return 'SVC_SALES-'.$token;
}
function salesFormatWeightGrams(?int $grams): string {
    if($grams===null || $grams<=0)return '';
    if($grams<1000)return $grams.' g';
    $kg=$grams/1000;
    if($grams%1000===0)return (string)($grams/1000).' kg';
    return rtrim(rtrim(number_format($kg,2,',',''),'0'),',').' kg';
}
function salesOrderItemsHasWeightColumn(PDO $db): bool {
    static $cache=[];
    $key=spl_object_id($db);
    if(array_key_exists($key,$cache))return $cache[$key];
    try {
        $db->query('SELECT weight_g FROM sales_orders_items LIMIT 0')->closeCursor();
        return $cache[$key]=true;
    } catch(PDOException $e) {
        if((int)($e->errorInfo[1]??0)===1054 || ($e->errorInfo[0]??'')==='42S22')return $cache[$key]=false;
        throw $e;
    }
}
function salesOrdersHasFreighterColumn(PDO $db): bool {
    static $cache=[];
    $key=spl_object_id($db);
    if(array_key_exists($key,$cache))return $cache[$key];
    try {
        $db->query('SELECT freighter FROM sales_orders LIMIT 0')->closeCursor();
        return $cache[$key]=true;
    } catch(PDOException $e) {
        if((int)($e->errorInfo[1]??0)===1054 || ($e->errorInfo[0]??'')==='42S22')return $cache[$key]=false;
        throw $e;
    }
}
function salesOnlineParsePublicNotes(?string $notes): array {
    $raw=trim((string)$notes);
    $empty=['is_machine'=>false,'display_notes'=>$raw,'payment_method'=>null,'fulfillment_type'=>null,'shipping_carrier'=>null,'shipping_minor'=>null,'customer'=>[]];
    if($raw==='' || $raw[0]!=='{')return $empty;
    try {$decoded=json_decode($raw,true,16,JSON_THROW_ON_ERROR);} catch(Throwable $e) {return $empty;}
    if(!is_array($decoded) || ($decoded['source']??'')!=='public_sales')return $empty;
    $answer=[];
    if(is_array($decoded['answers']??null)) {
        foreach($decoded['answers'] as $entry) {
            if(is_array($entry)) {$answer=$entry;break;}
        }
    }
    $customer=[];
    foreach(['first_name','last_name','email','phone','address_street','address_zip','address_city','address_country'] as $key) {
        if(isset($answer[$key]) && is_scalar($answer[$key]) && trim((string)$answer[$key])!=='') {
            $customer[$key]=trim((string)$answer[$key]);
        }
    }
    if(!empty($customer['first_name']) || !empty($customer['last_name'])) {
        $customer['name']=trim(($customer['first_name']??'').' '.($customer['last_name']??''));
    }
    $fulfillment=is_string($answer['fulfillment_type']??null)?strtolower(trim($answer['fulfillment_type'])):null;
    if(!in_array($fulfillment,['ship','pickup','in_store','digital'],true))$fulfillment=null;
    $method=is_string($decoded['payment_method']??null)?strtolower(trim($decoded['payment_method'])):null;
    $carrier=null;
    foreach([$decoded['shipping_carrier']??null,$decoded['carrier']??null,$answer['shipping_carrier']??null,$answer['carrier']??null] as $cand) {
        if(is_string($cand) && trim($cand)!=='') {$carrier=trim($cand);break;}
    }
    $shippingMinor=null;
    if(isset($decoded['shipping_minor']) && is_numeric($decoded['shipping_minor'])) {
        $shippingMinor=max(0,(int)$decoded['shipping_minor']);
    } elseif(isset($decoded['shipping_cost']) && is_numeric($decoded['shipping_cost'])) {
        $shippingMinor=SalesMoney::minor($decoded['shipping_cost']);
    }
    return ['is_machine'=>true,'display_notes'=>'','payment_method'=>$method?:null,'fulfillment_type'=>$fulfillment,'shipping_carrier'=>$carrier,'shipping_minor'=>$shippingMinor,'customer'=>$customer];
}
function salesOnlineStorageReady(PDO $db): bool {
    try{$db->query('SELECT order_id FROM sales_online_order_details LIMIT 0')->closeCursor();return true;}
    catch(PDOException $e){if((int)($e->errorInfo[1]??0)===1146)return false;throw $e;}
}
function salesOnlineDetails(PDO $db,string $company,string $order,bool $lock=false): ?array {
    $q=$db->prepare('SELECT * FROM sales_online_order_details WHERE company_id=? AND order_id=?'.($lock?' FOR UPDATE':''));
    $q->execute([$company,$order]);return $q->fetch(PDO::FETCH_ASSOC)?:null;
}
function salesOnlineCustomer(PDO $db,string $company,array $order,?array $details): array {
    $parsed=salesOnlineParsePublicNotes($order['notes']??null);
    $noteCustomer=$parsed['customer']??[];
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
            $safe=array_intersect_key($customer,array_flip(['id','first_name','last_name','address_street','address_zip','address_city','address_country']));
            $safe['name']=trim(($customer['first_name']??'').' '.($customer['last_name']??''));
            $safe['email']=$customer['resolved_email']??'';$safe['phone']=$customer['resolved_phone']??'';
            foreach($noteCustomer as $k=>$v)if(empty($safe[$k]))$safe[$k]=$v;
            return ['customer'=>$safe,'customer_source'=>'profile'];
        }
    }
    $guest=['id'=>null,'name'=>$order['guest_name']??'','phone'=>$order['guest_phone']??''];
    foreach($noteCustomer as $k=>$v)$guest[$k]=$v;
    if(empty($guest['name']))$guest['name']=trim(($guest['first_name']??'').' '.($guest['last_name']??''));
    return ['customer'=>$guest,'customer_source'=>$noteCustomer?'snapshot':'guest'];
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
    return hash('sha256',json_encode([$order['id'],$order['status'],$order['total'],$order['fulfillment_type']??'',
        $order['freighter']??null,$paymentStatus,$details['revision']??0,$details['fulfillment_status']??'new',$details['tracking_number']??null],JSON_THROW_ON_ERROR));
}
