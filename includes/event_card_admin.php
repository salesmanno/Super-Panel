<?php
declare(strict_types=1);
require_once __DIR__.'/event_results_data.php';
require_once __DIR__.'/UnifiedLedgerService.php';

function eventCardText(mixed $value,int $limit,string $label): string {
    if (!is_string($value)) throw new InvalidArgumentException($label.' må være tekst.');
    if (!mb_check_encoding($value,'UTF-8') || mb_strlen($value,'UTF-8')>$limit) {
        throw new InvalidArgumentException($label.' kan være maks '.$limit.' tegn.');
    }
    return $value;
}

function eventCardHasNotes(PDO $db): bool {
    return (bool)$db->query("SHOW COLUMNS FROM events_eventdata LIKE 'notes'")->fetch(PDO::FETCH_ASSOC);
}

function eventCardEvent(PDO $db,string $company,string $id,bool $lock=false): array {
    $notes=eventCardHasNotes($db);
    $q=$db->prepare('SELECT id,company_id,title,ticket_price,is_active,'.($notes?'notes':"'' AS notes").
        ' FROM events_eventdata WHERE id=? AND company_id=?'.($lock?' FOR UPDATE':''));
    $q->execute([$id,$company]);
    $event=$q->fetch(PDO::FETCH_ASSOC);
    if (!$event) throw new OutOfBoundsException('Arrangementet finnes ikke i denne bedriften.');
    $event['notes_supported']=$notes;
    return $event;
}

function eventCardOverview(PDO $db,string $company,string $id): array {
    $event=eventCardEvent($db,$company,$id);
    $report=event_results_load($db,$company,[$event]);
    $rows=[]; $income=0.0; $expense=0.0;
    foreach ($report['transactions'][$id]??[] as $row) {
        $amounts=event_results_ledger_amounts($row);
        $meta=is_array($row['metadata']??null)?$row['metadata']:json_decode((string)($row['metadata']??'{}'),true);
        foreach (['income','expense'] as $type) {
            $amount=round((float)$amounts[$type],2);
            if ($amount<=0) continue;
            $rows[]=['entry_type'=>$type,'item_name'=>$row['item_name']??'',
                'amount'=>$amount,'date'=>$row['transaction_date']??'','notes'=>$meta['notes']??''];
            if ($type==='income') $income+=$amount; else $expense+=$amount;
        }
    }
    return ['event'=>['id'=>$event['id'],'title'=>$event['title'],'notes'=>$event['notes']??'',
            'notes_supported'=>$event['notes_supported']],
        'transactions'=>$rows,'summary'=>['total_income'=>round($income,2),
            'total_expense'=>round($expense,2),'net_result'=>round($income-$expense,2)]];
}

/** Caller holds the scoped event row lock and commits ledger and notes atomically. */
function eventCardWrite(PDO $db,string $company,string $id,array $data): string {
    if (!$db->inTransaction()) throw new LogicException('Lagring krever en transaksjon.');
    $event=eventCardEvent($db,$company,$id,true);
    if (($data['action']??'')==='notes') {
        if (!$event['notes_supported']) throw new DomainException('Notatkolonnen mangler. Innfør events_eventdata.notes TEXT før notater lagres.');
        $notes=eventCardText($data['notes']??null,5000,'Arrangementsnotater');
        $q=$db->prepare('UPDATE events_eventdata SET notes=? WHERE id=? AND company_id=?');
        $q->execute([$notes,$id,$company]);
        return 'Arrangementsnotatene er lagret.';
    }
    if (($data['action']??'')!=='entry') throw new InvalidArgumentException('Velg en gyldig handling.');
    $type=$data['entry_type']??null;
    if (!in_array($type,['income','expense'],true)) throw new InvalidArgumentException('Velg inntekt eller utgift.');
    $raw=$data['amount']??null;
    if ((!is_string($raw) && !is_int($raw) && !is_float($raw))
        || !preg_match('/^\d{1,9}(?:[.,]\d{1,2})?$/D',(string)$raw)) {
        throw new InvalidArgumentException('Oppgi et positivt beløp med maks to desimaler.');
    }
    $amount=round((float)str_replace(',','.',(string)$raw),2);
    if ($amount<=0 || $amount>999999999.99) throw new InvalidArgumentException('Beløpet må være større enn null.');
    $notes=eventCardText($data['notes']??'',2000,'Notat');
    $request=$data['request_id']??null;
    if (!is_string($request) || !preg_match('/^[a-zA-Z0-9-]{16,80}$/D',$request)) {
        throw new InvalidArgumentException('Lagringsreferanse mangler. Åpne registreringen på nytt.');
    }
    $order='EC-'.substr(hash('sha256',$company.'|'.$id.'|'.$request),0,32);
    $fingerprint=hash('sha256',json_encode([$type,number_format($amount,2,'.',''),$notes],JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR));
    $q=$db->prepare("SELECT metadata FROM unified_ledger WHERE company_id=? AND module_source='events' AND source_id=? AND order_id=? FOR UPDATE");
    $q->execute([$company,$id,$order]);
    $previous=$q->fetch(PDO::FETCH_ASSOC);
    if ($previous) {
        $meta=json_decode((string)$previous['metadata'],true);
        if (($meta['request_hash']??'')!==$fingerprint) throw new DomainException('Denne lagringen er allerede brukt med andre verdier. Åpne en ny post.');
        return 'Posten er allerede registrert.';
    }
    $result=(new UnifiedLedgerService($db,$company))->logTransaction([
        'order_id'=>$order,'module_source'=>'events','item_type'=>'event_'.$type,'source_id'=>$id,
        'item_name'=>$type==='income'?'Manuell arrangementsinntekt':'Manuell arrangementsutgift',
        'quantity'=>1,'selling_price'=>$type==='income'?$amount:-$amount,
        'cost_price'=>null,'payment_method'=>'manual','payment_status'=>'completed','status'=>'active',
        'transaction_type'=>$type,'category'=>'Arrangement',
        'metadata'=>['event_id'=>$id,'event_title'=>$event['title'],'manual_entry'=>true,
            'notes'=>$notes,'request_hash'=>$fingerprint]]);
    if (empty($result['success'])) throw new RuntimeException('Hovedbokføringen mislyktes.');
    return 'Posten er registrert.';
}
