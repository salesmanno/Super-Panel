<?php
declare(strict_types=1);
require_once __DIR__.'/tenant_customer_contacts.php';

/** Never attribute one customer's other plans to this membership. */
function portalMembershipOverview(PDO $db,string $company):array {
    $email=tenantCustomerContactSql('c','email');
    $phone=tenantCustomerContactSql('c','phone');
    $q=$db->prepare("SELECT mm.id AS member_id,mm.member_code,mm.membership_plan_id,
        mm.join_date,mm.expiration_date,mm.status,mm.payment_status,mm.cancellation_active,
        mm.auto_renew,mm.my_membership_page_active,
        c.id AS customer_id,c.first_name,c.last_name,{$email} AS email,{$phone} AS phone,
        c.address_street,c.address_zip,c.address_city,c.date_of_birth,c.notes,
        p.name AS plan_name,p.price AS plan_price
        FROM membership_members mm
        LEFT JOIN tenant_customers c ON c.id=mm.customer_id AND c.company_id=mm.company_id
        LEFT JOIN membership_plans p ON p.id=mm.membership_plan_id AND p.company_id=mm.company_id
        WHERE mm.company_id=? ORDER BY mm.created_at DESC");
    $q->execute([$company]);
    $members=$q->fetchAll(PDO::FETCH_ASSOC);
    $byId=[];
    foreach($members as $index=>&$member) {
        $member['payments']=[]; $member['total_paid']=0;
        $byId[(string)$member['member_id']]=$index;
    }
    unset($member);
    $q=$db->prepare("SELECT ul.source_id,ul.item_name,ul.selling_price,ul.cost_price,
        ul.payment_method,ul.payment_status,ul.transaction_date
        FROM unified_ledger ul
        JOIN membership_members mm ON mm.id=ul.source_id AND mm.company_id=ul.company_id
        WHERE ul.company_id=? AND ul.module_source='membership' AND ul.status='active'
        ORDER BY ul.transaction_date DESC");
    $q->execute([$company]);
    while($payment=$q->fetch(PDO::FETCH_ASSOC)) {
        $key=(string)$payment['source_id'];
        if (!isset($byId[$key])) continue;
        $index=$byId[$key];
        unset($payment['source_id']);
        $members[$index]['payments'][]=$payment;
        if ($payment['payment_status']==='completed') $members[$index]['total_paid']+=(float)$payment['selling_price'];
    }
    return $members;
}
