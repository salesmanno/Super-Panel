<?php
declare(strict_types=1);
require_once __DIR__.'/tenant_customer_contacts.php';

/** A customer profile, reached through a membership in the selected company. */
function memberCustomerProfile(PDO $db, string $company, string $member, bool $lock = false): array {
    $q=$db->prepare('SELECT customer_id FROM membership_members WHERE id=? AND company_id=?'.($lock?' FOR UPDATE':''));
    $q->execute([$member,$company]);
    $membership=$q->fetch(PDO::FETCH_ASSOC);
    if (!$membership) throw new OutOfBoundsException('Medlemmet ble ikke funnet i valgt bedrift.');
    if (empty($membership['customer_id'])) throw new OutOfBoundsException('Medlemmet mangler kundekobling.');
    $email=tenantCustomerContactSql('c','email');
    $phone=tenantCustomerContactSql('c','phone');
    $q=$db->prepare("SELECT c.id AS customer_id,c.customer_code,c.first_name,c.last_name,
        {$email} AS email,{$phone} AS phone,c.date_of_birth,c.company_name,
        c.address_street,c.address_city,c.address_zip,c.address_country,c.customer_type,
        c.status,c.source,c.payment_status,c.notes,c.created_at,c.updated_at
        FROM tenant_customers c WHERE c.id=? AND c.company_id=?".($lock?' FOR UPDATE':''));
    $q->execute([$membership['customer_id'],$company]);
    $profile=$q->fetch(PDO::FETCH_ASSOC);
    if (!$profile) throw new OutOfBoundsException('Kundeprofilen ble ikke funnet i valgt bedrift.');
    $profile['member_id']=$member;
    $profile['customer_age']=null;
    if (!empty($profile['date_of_birth'])) {
        $birth=DateTimeImmutable::createFromFormat('!Y-m-d',(string)$profile['date_of_birth']);
        if ($birth && $birth<=new DateTimeImmutable('today')) $profile['customer_age']=$birth->diff(new DateTimeImmutable('today'))->y;
    }
    return $profile;
}

function memberCustomerProfileVersion(array $profile): string {
    // Derived age changes at midnight without a customer edit.
    unset($profile['customer_age']);
    return hash('sha256',json_encode($profile,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE));
}

function memberCustomerProfileFields(array $input): array {
    $limits=['first_name'=>255,'last_name'=>255,'email'=>255,'phone'=>50,'date_of_birth'=>10,
        'company_name'=>255,'address_street'=>255,'address_city'=>255,'address_zip'=>50,
        'address_country'=>100,'customer_type'=>20,'status'=>50,'notes'=>5000];
    $result=[];
    foreach ($input as $key=>$value) {
        if (!isset($limits[$key])) throw new InvalidArgumentException('Feltet kan ikke redigeres i kundeprofilen.');
        if (!is_string($value) || !mb_check_encoding($value,'UTF-8') || str_contains($value,"\0")) {
            throw new InvalidArgumentException('Ugyldig feltverdi.');
        }
        $value=trim($value);
        if (mb_strlen($value,'UTF-8')>$limits[$key]) throw new InvalidArgumentException('En feltverdi er for lang.');
        if ($key==='date_of_birth' && $value!=='') {
            $date=DateTimeImmutable::createFromFormat('!Y-m-d',$value);
            if (!$date || $date->format('Y-m-d')!==$value || $value>date('Y-m-d')) {
                throw new InvalidArgumentException('Oppgi en gyldig fødselsdato.');
            }
        }
        if (in_array($key,['email','phone'],true)) tenantCustomerValidateContact($key,$value,true);
        $result[$key]=$value;
    }
    return $result;
}

/** Caller owns the transaction. No membership, historic snapshot or ledger writes. */
function memberCustomerProfileSave(PDO $db,string $company,string $member,string $version,array $fields): array {
    if (!$db->inTransaction()) throw new LogicException('Profile save requires a transaction.');
    $fields=memberCustomerProfileFields($fields);
    $before=memberCustomerProfile($db,$company,$member,true);
    if (!hash_equals(memberCustomerProfileVersion($before),$version)) {
        throw new UnexpectedValueException('Kundeprofilen er endret siden du åpnet den. Behold endringene dine og hent profilen på nytt før du lagrer.');
    }
    $changed=[];
    foreach ($fields as $key=>$value) if ($value!==(string)($before[$key]??'')) $changed[$key]=$value;
    if (!$changed) return ['profile'=>$before,'version'=>memberCustomerProfileVersion($before),'changed'=>false];
    $set=[];$params=[];
    foreach ($changed as $key=>$value) {
        if (in_array($key,['email','phone'],true)) continue;
        // $key is a strict allowlisted column, values are always bound.
        $set[]="$key=?";$params[]=$value===''?null:$value;
    }
    if ($set) {
        $params[]=$before['customer_id'];$params[]=$company;
        $q=$db->prepare('UPDATE tenant_customers SET '.implode(',',$set).',updated_at=NOW() WHERE id=? AND company_id=?');
        $q->execute($params);
    }
    foreach (['email','phone'] as $type) if (array_key_exists($type,$changed)) {
        tenantCustomerSetPrimaryContact($db,$company,(string)$before['customer_id'],$type,$changed[$type]);
    }
    $profile=memberCustomerProfile($db,$company,$member);
    return ['profile'=>$profile,'version'=>memberCustomerProfileVersion($profile),'changed'=>true];
}
