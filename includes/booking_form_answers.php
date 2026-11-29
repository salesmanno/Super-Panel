<?php
declare(strict_types=1);
require_once __DIR__.'/entity_form_input.php';

/**
 * Validate answers, then preserve labels/types as they were at submission time.
 * The caller writes this JSON in the SAME transaction as the booking.
 */
function bookingFormAnswersJson(PDO $db,string $company,string $service,array $submitted): string {
    $loaded=entityFormLoad($db,$company,'reservation_service',$service);
    $values=validateEntityFormValues($loaded['fields'],$submitted);
    $fields=[];
    foreach($loaded['fields'] as $field) {
        $name=$field['field_name'];
        if(!array_key_exists($name,$values))continue;
        $fields[]=['field_name'=>$name,'field_label'=>$field['field_label'],'field_type'=>$field['field_type']];
    }
    $json=json_encode(['version'=>1,'values'=>$values,'fields'=>$fields],JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
    if(strlen($json)>60000)throw new InvalidArgumentException('For omfattende bestillingsopplysninger.');
    return $json;
}

/** Also accepts existing plain name/value JSON; never assumes field_name is the label. */
function submittedFormAnswerRows(array $definitions,$stored): array {
    if(is_string($stored)) {
        try{$stored=json_decode($stored,true,32,JSON_THROW_ON_ERROR);}
        catch(JsonException $e){return [];}
    }
    if(!is_array($stored))return [];
    $snapshot=($stored['version']??null)===1 && is_array($stored['values']??null);
    $values=$snapshot?$stored['values']:$stored;
    $labels=[];
    foreach($definitions as $field)$labels[(string)$field['field_name']]=$field;
    if($snapshot && is_array($stored['fields']??null))foreach($stored['fields'] as $field) {
        if(is_array($field) && isset($field['field_name'],$field['field_label']))$labels[(string)$field['field_name']]=$field;
    }
    $rows=[];
    foreach($values as $name=>$value) {
        if($name==='__configured' || !is_scalar($value) || $value==='')continue;
        $field=$labels[$name]??[];
        $type=(string)($field['field_type']??'text');
        $rows[]=['field_name'=>(string)$name,'label'=>(string)($field['field_label']??$name),
            'value'=>(string)$value,'display_value'=>$type==='checkbox'?((string)$value==='1'?'Ja':'Nei'):(string)$value,
            'field_type'=>$type];
    }
    return $rows;
}

/** Batch reads are company scoped; historical answers remain visible even if fields are hidden/deleted. */
function attachBookingFormAnswers(PDO $db,string $company,array $bookings): array {
    $ids=array_values(array_unique(array_filter(array_column($bookings,'service_id'))));
    $definitions=[];
    if($ids) {
        $marks=implode(',',array_fill(0,count($ids),'?'));
        $q=$db->prepare("SELECT entity_id,field_name,field_label,field_type FROM dynamic_form_fields
            WHERE company_id=? AND entity_type='reservation_service' AND entity_id IN ($marks) ORDER BY sort_order,id");
        $q->execute(array_merge([$company],$ids));
        foreach($q->fetchAll(PDO::FETCH_ASSOC) as $field)$definitions[$field['entity_id']][]=$field;
    }
    foreach($bookings as &$booking) {
        $booking['form_answers']=submittedFormAnswerRows($definitions[$booking['service_id']??'']??[],$booking['form_answers_json']??null);
        unset($booking['form_answers_json']);
    }
    unset($booking);
    return $bookings;
}
