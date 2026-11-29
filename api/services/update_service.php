<?php
declare(strict_types=1);
session_start();
header('Content-Type: application/json; charset=utf-8');
require_once __DIR__.'/../../config/database.php';
require_once __DIR__.'/../../includes/reservation_service_admin.php';
try {
    if ($_SERVER['REQUEST_METHOD']!=='POST') throw new DomainException('Bruk POST.');
    $data=json_decode(file_get_contents('php://input'),true,64,JSON_THROW_ON_ERROR);
    if (!is_array($data)) throw new InvalidArgumentException('Ugyldig skjema.');
    entityFormRequireCsrf($data);
    $company=(string)($_SESSION['company_id']??'');
    $id=$data['id']??'';
    if (!is_string($id) || $id==='') throw new InvalidArgumentException('Tjeneste-ID mangler.');
    $db=getDBConnection();
    entityFormRequireModuleAccess($db,$company,'reservation_service');
    $db->beginTransaction();
    $q=$db->prepare('SELECT id FROM tenant_companies WHERE id=? FOR UPDATE');
    $q->execute([$company]);
    $q=$db->prepare('SELECT * FROM reservation_services WHERE company_id=? AND id=? FOR UPDATE');
    $q->execute([$company,$id]); $old=$q->fetch(PDO::FETCH_ASSOC);
    if (!$old) throw new OutOfBoundsException('Tjenesten finnes ikke i valgt bedrift.');
    // Preserve omitted values, including assigned staff and optional settings.
    $defaults=$old;
    $defaults['assigned_staff']=json_decode($old['assigned_staff_ids']??'[]',true)?:[];
    if (!$defaults['assigned_staff']) {
        $q=$db->prepare('SELECT staff_id FROM staff_services WHERE company_id=? AND service_id=? AND is_active=1');
        $q->execute([$company,$id]); $defaults['assigned_staff']=$q->fetchAll(PDO::FETCH_COLUMN);
    }
    foreach (['name'=>'service_name','duration_minutes'=>'duration','category'=>'service_type','staff_ids'=>'assigned_staff'] as $from=>$to) {
        if (array_key_exists($from,$data)) $data[$to]=$data[$from];
    }
    $data=reservationServiceInput($db,$company,array_replace($defaults,$data));
    $q=$db->prepare('UPDATE reservation_services SET service_name=?,description=?,price=?,duration_minutes=?,
        service_type=?,available_from=?,available_to=?,capacity=?,img_url=?,is_active=?,updated_at=NOW()
        WHERE id=? AND company_id=?');
    $active=(int)(bool)($data['is_active']??true);
    $q->execute([$data['service_name'],$data['description']??null,$data['price'],$data['duration'],
        $data['service_type'],$data['available_from'],$data['available_to'],$data['capacity'],
        $data['img_url']?:null,$active,$id,$company]);
    $q=$db->prepare("UPDATE output_products SET name=?,description=? WHERE company_id=? AND product_id=? AND product_type='service'");
    $q->execute([$data['service_name'],$data['description']??null,$company,$id]);
    if ((int)$old['is_active']!==$active) {
        $db->prepare("UPDATE output_products SET is_visible=?,is_public=? WHERE company_id=? AND product_id=? AND product_type='service'")
            ->execute([$active,$active,$company,$id]);
    }
    reservationServiceExtras($db,$company,$id,$data);
    $db->commit();
    header('X-Portal-Changed: 1');
    echo json_encode(['success'=>true,'service_id'=>$id,'message'=>'Tjenesten er lagret.'],JSON_THROW_ON_ERROR);
} catch (Throwable $e) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    $expected=$e instanceof InvalidArgumentException || $e instanceof DomainException || $e instanceof TenantAuditException || $e instanceof OutOfBoundsException || $e instanceof JsonException;
    http_response_code($e instanceof EntityFormConflictException?409:($expected?400:500));
    if (!$expected) error_log('Service update: '.get_class($e));
    echo json_encode(['success'=>false,'message'=>$expected?$e->getMessage():'Tjenesten kunne ikke lagres.'],JSON_UNESCAPED_UNICODE);
}
