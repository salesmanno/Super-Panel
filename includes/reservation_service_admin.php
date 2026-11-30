<?php
declare(strict_types=1);
require_once __DIR__.'/entity_form_fields.php';
require_once __DIR__.'/service_booking_flow.php';

/** Shared validation and staff links for both service creation entry points. */
function reservationServiceInput(PDO $db, string $company, array $data): array {
    entityFormRequireModuleAccess($db,$company,'reservation_service');
    $data['service_name']=trim((string)($data['service_name']??$data['name']??''));
    if ($data['service_name']==='' || mb_strlen($data['service_name'])>255) {
        throw new InvalidArgumentException('Oppgi et tjenestenavn på inntil 255 tegn.');
    }
    foreach (['duration'=>['duration_minutes',1,1440,60],'capacity'=>['capacity',1,100000,1],
        'buffer_before_minutes'=>['buffer_before_minutes',0,1440,0],
        'buffer_after_minutes'=>['buffer_after_minutes',0,1440,0]] as $key=>[$alias,$min,$max,$default]) {
        $value=$data[$key]??$data[$alias]??$default;
        $number=filter_var($value,FILTER_VALIDATE_INT);
        if ($number===false || $number<$min || $number>$max) throw new InvalidArgumentException('Ugyldig varighet, kapasitet eller pausetid.');
        $data[$key]=$number;
    }
    $price=$data['price']??0;
    if (!is_numeric($price) || !is_finite((float)$price) || $price<0 || $price>99999999.99) throw new InvalidArgumentException('Ugyldig pris.');
    $data['price']=number_format((float)$price,2,'.','');
    if (array_key_exists('requires_address',$data)) {
        if (!in_array($data['requires_address'],[true,false,0,1,'0','1'],true)) {
            throw new InvalidArgumentException('Velg ja eller nei for bedriftens adresse.');
        }
        $data['requires_address']=(int)(bool)$data['requires_address'];
        if (!serviceRequiredAddressAvailable($db)) {
            throw new DomainException('Adressevalget krever databaseoppdateringen services_booking_flow.sql.');
        }
    }
    foreach (['available_from'=>'09:00','available_to'=>'17:00'] as $key=>$default) {
        $value=$data[$key]??$default;
        if (!is_string($value) || !preg_match('/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/D',$value)) throw new InvalidArgumentException('Oppgi gyldige klokkeslett.');
        $data[$key]=strlen($value)===5?$value.':00':$value;
    }
    if ($data['available_from']>=$data['available_to']) throw new InvalidArgumentException('Tilgjengelig til må være etter tilgjengelig fra.');
    $data['service_type']=trim((string)($data['service_type']??$data['category']??'other'))?:'other';
    if (mb_strlen($data['service_type'])>50) throw new InvalidArgumentException('Kategorien er for lang.');
    $data['img_url']=trim((string)($data['img_url']??''));
    if ($data['img_url']!=='' && (strlen($data['img_url'])>255 || !filter_var($data['img_url'],FILTER_VALIDATE_URL)
        || !in_array(strtolower(parse_url($data['img_url'],PHP_URL_SCHEME)??''),['http','https'],true))) {
        throw new InvalidArgumentException('Bruk en gyldig bildeurl med http eller https.');
    }
    $ids=$data['assigned_staff']??$data['staff_ids']??[];
    if (!is_array($ids) || !$ids || count($ids)>200) throw new InvalidArgumentException('Velg minst én aktiv ansatt.');
    foreach ($ids as $id) if (!is_string($id) || $id==='') throw new InvalidArgumentException('Ugyldig ansattvalg.');
    $ids=array_values(array_unique($ids));
    $q=$db->prepare('SELECT id FROM tenant_staff WHERE company_id=? AND is_active=1');
    $q->execute([$company]); $valid=$q->fetchAll(PDO::FETCH_COLUMN);
    if (array_diff($ids,$valid)) throw new DomainException('Velg bare aktive ansatte fra denne bedriften.');
    $primary=$data['primary_staff_id']??null;
    if ($primary!==null && $primary!=='' && !in_array($primary,$ids,true)) throw new InvalidArgumentException('Primæransatt må være valgt.');
    $data['assigned_staff']=$ids;
    $data['primary_staff_id']=$primary?:$ids[0];
    if (isset($data['form_fields']) && !is_array($data['form_fields'])) throw new InvalidArgumentException('Ugyldige skjemafelt.');
    if (array_key_exists('form_fields',$data)) entityFormNormalize('reservation_service',$data['form_fields']);
    $max=$data['max_daily_bookings']??null;
    if ($max!==null && $max!=='' && (filter_var($max,FILTER_VALIDATE_INT)===false || (int)$max<1)) {
        throw new InvalidArgumentException('Maks antall daglige bestillinger må være minst én.');
    }
    $data['max_daily_bookings']=$max===null || $max===''?null:(int)$max;
    if (isset($data['payment_methods'])) {
        require_once __DIR__.'/active_payment_methods.php';
        $methods=$data['payment_methods'];
        if (!is_array($methods)) throw new InvalidArgumentException('Ugyldige betalingsmetoder.');
        $available=array_column(array_filter(activePaymentMethods($db,$company),static fn($m)=>!empty($m['is_configured'])),'method_type');
        foreach ($methods as $method) if (!is_string($method) || !in_array($method,$available,true)) throw new InvalidArgumentException('Velg en konfigurert betalingsmetode.');
        $data['payment_methods']=array_values(array_unique($methods));
    }
    return $data;
}

/** Caller owns the transaction, including the service and its catalogue entry. */
function reservationServiceExtras(PDO $db,string $company,string $id,array $data,bool $new=false): void {
    if (!$db->inTransaction()) throw new LogicException('Tjenestelagring krever transaksjon.');
    if (array_key_exists('requires_address',$data)) {
        $db->prepare('UPDATE reservation_services SET requires_address=? WHERE id=? AND company_id=?')
            ->execute([$data['requires_address'],$id,$company]);
    }
    $q=$db->prepare('UPDATE reservation_services SET assigned_staff_ids=?,assigned_staff_mode=?,
        buffer_before_minutes=?,buffer_after_minutes=?,max_daily_bookings=? WHERE id=? AND company_id=?');
    $q->execute([json_encode($data['assigned_staff'],JSON_THROW_ON_ERROR),count($data['assigned_staff'])>1?'multiple':'single',
        $data['buffer_before_minutes'],$data['buffer_after_minutes'],$data['max_daily_bookings'],$id,$company]);
    if (isset($data['payment_methods'])) {
        $db->prepare('UPDATE reservation_services SET payment_methods_json=? WHERE id=? AND company_id=?')
            ->execute([json_encode($data['payment_methods'],JSON_THROW_ON_ERROR),$id,$company]);
    }
    $db->prepare('UPDATE staff_services SET is_active=0,worker_primary=0 WHERE service_id=? AND company_id=?')->execute([$id,$company]);
    foreach ($data['assigned_staff'] as $staff) {
        $q=$db->prepare('SELECT id FROM staff_services WHERE service_id=? AND company_id=? AND staff_id=? FOR UPDATE');
        $q->execute([$id,$company,$staff]); $existing=$q->fetchColumn();
        $primary=(int)($staff===$data['primary_staff_id']);
        if ($existing) {
            $db->prepare('UPDATE staff_services SET is_active=1,worker_primary=? WHERE id=? AND company_id=?')->execute([$primary,$existing,$company]);
        } else {
            $db->prepare('INSERT INTO staff_services (id,company_id,staff_id,service_id,is_active,worker_primary) VALUES (?,?,?,?,1,?)')
                ->execute([bin2hex(random_bytes(16)),$company,$staff,$id,$primary]);
        }
    }
    if (array_key_exists('form_fields',$data)) {
        if (!$new && !is_string($data['fields_revision']??null)) throw new InvalidArgumentException('Åpne skjemafeltene på nytt før du lagrer.');
        entityFormSave($db,$company,'reservation_service',$id,$data['form_fields'],$new?null:$data['fields_revision']);
    }
}
