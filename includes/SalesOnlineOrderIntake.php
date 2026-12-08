<?php
declare(strict_types=1);
require_once __DIR__.'/sales_online_order_storage.php';
require_once __DIR__.'/entity_form_input.php';
require_once __DIR__.'/booking_form_answers.php';
require_once __DIR__.'/UnifiedLedgerService.php';

/**
 * Server-side checkout writer for the separate customer website.
 * Not an HTTP endpoint. Tenant/customer identity must be resolved by its controller.
 * This records an UNPAID order, never a client assertion that payment succeeded.
 */
final class SalesOnlineOrderIntake {
    public function __construct(private PDO $db,private string $company,private ?string $customerId=null) {}
    private function q(string $sql,array $args=[]): PDOStatement {
        $q=$this->db->prepare($sql);$q->execute($args);return $q;
    }
    private static function uuid(): string {
        $h=bin2hex(random_bytes(16));return substr($h,0,8).'-'.substr($h,8,4).'-4'.substr($h,13,3).'-a'.substr($h,17,3).'-'.substr($h,20,12);
    }
    private static function text($value,int $max): string {
        if(!is_string($value) || mb_strlen(trim($value))>$max || preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/',$value))
            throw new InvalidArgumentException('Ugyldige ordreopplysninger.');
        return trim($value);
    }
    private static function json(array $value): string {return json_encode($value,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE);}
    private function customer(array $input,string $fulfillment): array {
        $profile=[];
        if($this->customerId!==null) {
            $row=['customer_id'=>$this->customerId];
            $profile=salesOnlineCustomer($this->db,$this->company,$row,null);
            if($profile['customer_source']!=='profile')throw new InvalidArgumentException('Kunden finnes ikke i valgt bedrift.');
            $profile=$profile['customer'];
        }
        $customer=['id'=>$this->customerId];
        foreach(['first_name'=>255,'last_name'=>255,'name'=>255,'email'=>255,'phone'=>50,'company_name'=>255,
            'address_street'=>255,'address_zip'=>32,'address_city'=>255,'address_country'=>100] as $key=>$max)
            $customer[$key]=self::text($input[$key]??$profile[$key]??($key==='address_country'?'NO':''),$max);
        $customer['name']=self::text($customer['name']?:trim($customer['first_name'].' '.$customer['last_name']),255);
        if($customer['name']==='' || !filter_var($customer['email'],FILTER_VALIDATE_EMAIL))
            throw new InvalidArgumentException('Kundens navn og gyldige e-postadresse må oppgis.');
        if($fulfillment==='ship')foreach(['address_street','address_zip','address_city'] as $key)
            if($customer[$key]==='')throw new InvalidArgumentException('Leveringsadresse og poststed må oppgis.');
        return $customer;
    }
    public function receive(array $purchase): array {
        if($this->db->inTransaction())throw new LogicException('Nettordremottaket krever en egen transaksjon.');
        if(!salesOnlineStorageReady($this->db))throw new RuntimeException('Installer sql/sales_online_orders.sql før nettordrer mottas.');
        foreach(['paid','payment_status','status','total','subtotal','tax_total'] as $forbidden)
            if(array_key_exists($forbidden,$purchase))throw new InvalidArgumentException('Betalingsstatus og beløp kan ikke sendes fra kunden.');
        $reference=self::text($purchase['source_reference']??'',90);
        if(!preg_match('/^[a-zA-Z0-9_.:-]{8,90}$/D',$reference))throw new InvalidArgumentException('En unik bestillingsreferanse må oppgis.');
        $source='web:'.$reference;
        $fulfillment=$purchase['fulfillment_type']??'ship';
        if(!in_array($fulfillment,['ship','pickup','digital'],true))throw new InvalidArgumentException('Ugyldig leveringsmåte.');
        if(!is_array($purchase['customer']??null))throw new InvalidArgumentException('Kundeopplysninger mangler.');
        $items=$purchase['items']??null;
        if(!is_array($items) || !array_is_list($items) || !$items || count($items)>100)
            throw new InvalidArgumentException('Ordren må inneholde mellom 1 og 100 varelinjer.');
        $notes=self::text($purchase['notes']??'',5000);
        $normalized=[];
        foreach($items as $item) {
            if(!is_array($item) || !is_array($item['form_data']??[]))throw new InvalidArgumentException('Ugyldig varelinje.');
            $answers=$item['form_data']??[];ksort($answers);
            $normalized[]=['product_id'=>self::text($item['product_id']??'',36),
                'quantity'=>SalesMoney::integer($item['quantity']??1,1),'form_data'=>$answers,
                'notes'=>self::text($item['notes']??'',500)];
        }
        $this->db->beginTransaction();
        try {
            $company=$this->q('SELECT id,tax_registered FROM tenant_companies WHERE id=? AND is_active=1 FOR UPDATE',[$this->company])->fetch(PDO::FETCH_ASSOC);
            if(!$company || !$this->q("SELECT sm.id FROM tenant_company_modules cm JOIN system_modules sm ON sm.id=cm.module_id
                WHERE cm.company_id=? AND cm.is_active=1 AND sm.is_active=1 AND sm.module_key='sales'",[$this->company])->fetchColumn())
                throw new DomainException('Nettvarer er ikke tilgjengelig for denne bedriften.');
            $customer=$this->customer($purchase['customer'],$fulfillment);
            $hash=hash('sha256',self::json([$customer,$normalized,$fulfillment,$notes]));
            $existing=$this->q('SELECT * FROM sales_orders WHERE company_id=? AND source_reference=? FOR UPDATE',[$this->company,$source])->fetchAll(PDO::FETCH_ASSOC);
            if($existing) {
                $detail=salesOnlineDetails($this->db,$this->company,$existing[0]['id'],true);
                if(count($existing)!==1 || $existing[0]['channel']!=='online' || !$detail || !hash_equals((string)$detail['request_hash'],$hash))
                    throw new DomainException('Bestillingsreferansen er allerede brukt med andre opplysninger.');
                $old=$existing[0];
                $oldItems=$this->q('SELECT * FROM sales_orders_items WHERE order_id=? FOR UPDATE',[$old['id']])->fetchAll(PDO::FETCH_ASSOC);
                $oldLedger=$this->q("SELECT * FROM unified_ledger WHERE company_id=? AND order_id=? AND module_source='sales' FOR UPDATE",[$this->company,$old['id']])->fetchAll(PDO::FETCH_ASSOC);
                $state=salesOnlinePaymentState($old,$oldItems,$oldLedger);
                $this->db->commit();return ['order_id'=>$old['id'],'order_number'=>$old['order_number'],
                    'total_minor'=>SalesMoney::minor($old['total']),'payment_status'=>$state,'reused'=>true];
            }
            $snapshots=[];$total=0;$net=0;$tax=0;$quantities=[];
            foreach($normalized as $line) {
                $p=$this->q('SELECT * FROM sales_products WHERE company_id=? AND id=? FOR UPDATE',[$this->company,$line['product_id']])->fetch(PDO::FETCH_ASSOC);
                if(!$p || !(int)$p['is_active'] || !in_array($p['visibility'],['online','both'],true) || $p['currency']!=='NOK')
                    throw new InvalidArgumentException('En vare er ikke tilgjengelig for nettkjøp.');
                $catalog=$this->q("SELECT id FROM output_products WHERE company_id=? AND product_id=?
                    AND product_type IN ('product','sales_item') AND is_visible=1 AND is_public=1 LIMIT 1",[$this->company,$p['id']])->fetchColumn();
                if(!$catalog || !empty($p['member_exclusive']) || !empty($p['memberverification']))
                    throw new DomainException('Varen krever særskilt tilgang og kan ikke bestilles i denne standardflyten.');
                $definitions=entityFormLoad($this->db,$this->company,'sales_product',$p['id'])['fields'];
                $answers=validateEntityFormValues($definitions,$line['form_data']);
                if(strlen(self::json($answers))>16000)throw new InvalidArgumentException('For omfattende produkttilpasninger.');
                $money=SalesMoney::line($p,$line['quantity'],(int)$company['tax_registered']===1);
                if(SalesMoney::minor($p['cost_price']??'0')*$line['quantity']>SalesMoney::MAX)
                    throw new InvalidArgumentException('Varelinjens kostbeløp er for stort.');
                $total+=$money['total_minor'];$net+=$money['subtotal_minor'];$tax+=$money['tax_minor'];
                if($total>SalesMoney::MAX)throw new InvalidArgumentException('Ordresummen er for stor.');
                $quantities[$p['id']]=($quantities[$p['id']]??0)+$line['quantity'];
                $snapshots[]=['id'=>self::uuid(),'product'=>$p,'line'=>$line,'answers'=>$answers,
                    'form_answers'=>submittedFormAnswerRows($definitions,$answers),'money'=>$money];
            }
            foreach($quantities as $product=>$quantity) {
                if($this->q('UPDATE sales_products SET stock_quantity=stock_quantity-?,updated_at=NOW()
                    WHERE company_id=? AND id=? AND stock_quantity>=?',[$quantity,$this->company,$product,$quantity])->rowCount()!==1)
                    throw new DomainException('En vare har ikke tilstrekkelig lagerbeholdning.');
            }
            $id=self::uuid();$number='N-'.date('Ymd').'-'.strtoupper(str_replace('-','',$id));
            $this->q('INSERT INTO sales_orders(id,company_id,order_number,customer_id,guest_name,guest_phone,channel,fulfillment_type,status,
                source_reference,subtotal,tax_total,total,currency,notes,created_by) VALUES(?,?,?,?,?,?,?, ?,?,?,?,?,?,?,?,NULL)',
                [$id,$this->company,$number,$this->customerId,$customer['name'],$customer['phone'],'online',$fulfillment,
                    $total===0?'paid':'pending',$source,SalesMoney::decimal($net),SalesMoney::decimal($tax),SalesMoney::decimal($total),'NOK',$notes]);
            $forms=[];$ledger=new UnifiedLedgerService($this->db,$this->company);
            $storeWeight=salesOrderItemsHasWeightColumn($this->db);
            foreach($snapshots as $s) {
                $p=$s['product'];$m=$s['money'];$line=$s['line'];$forms[$s['id']]=$s['form_answers'];
                $unitWeightG=(isset($p['weight_g']) && (int)$p['weight_g']>0)?(int)$p['weight_g']:null;
                if($storeWeight) {
                    $this->q('INSERT INTO sales_orders_items(id,order_id,product_id,description,sku,unit,quantity,weight_g,list_price,discount_percent,
                        unit_price,tax_rate,tax_amount,line_subtotal,line_total,cost_price,notes,form_data) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                        [$s['id'],$id,$p['id'],$p['name'],$p['sku'],$p['unit'],$line['quantity'],$unitWeightG,SalesMoney::decimal($m['list_price_minor']),
                            $m['discount_percent'],SalesMoney::decimal($m['unit_price_minor']),$m['tax_rate'],SalesMoney::decimal($m['tax_minor']),
                            SalesMoney::decimal($m['subtotal_minor']),SalesMoney::decimal($m['total_minor']),$p['cost_price'],$line['notes'],self::json($s['answers'])]);
                } else {
                    $this->q('INSERT INTO sales_orders_items(id,order_id,product_id,description,sku,unit,quantity,list_price,discount_percent,
                        unit_price,tax_rate,tax_amount,line_subtotal,line_total,cost_price,notes,form_data) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                        [$s['id'],$id,$p['id'],$p['name'],$p['sku'],$p['unit'],$line['quantity'],SalesMoney::decimal($m['list_price_minor']),
                            $m['discount_percent'],SalesMoney::decimal($m['unit_price_minor']),$m['tax_rate'],SalesMoney::decimal($m['tax_minor']),
                            SalesMoney::decimal($m['subtotal_minor']),SalesMoney::decimal($m['total_minor']),$p['cost_price'],$line['notes'],self::json($s['answers'])]);
                }
                $logged=$ledger->logTransaction(['order_id'=>$id,'module_source'=>'sales','item_type'=>'product','source_id'=>$s['id'],
                    'item_name'=>$p['name'],'quantity'=>$line['quantity'],'selling_price'=>SalesMoney::decimal($m['total_minor']),
                    'cost_price'=>SalesMoney::decimal(SalesMoney::minor($p['cost_price']??'0')*$line['quantity']),
                    'customer_id'=>$this->customerId,'payment_method'=>null,'payment_status'=>$total===0?'completed':'pending',
                    'transaction_type'=>$total===0?'income':null,'category'=>'sales',
                    'metadata'=>['online_order'=>['version'=>1,'source_reference'=>$source]]]);
                if(empty($logged['success']))throw new RuntimeException('Kunne ikke registrere betalingsgrunnlaget for nettordren.');
            }
            $this->q('INSERT INTO sales_online_order_details(order_id,company_id,customer_snapshot,form_snapshots,request_hash) VALUES(?,?,?,?,?)',
                [$id,$this->company,self::json($customer),self::json($forms),$hash]);
            $this->db->commit();return ['order_id'=>$id,'order_number'=>$number,'total_minor'=>$total,'payment_status'=>$total===0?'paid':'pending','reused'=>false];
        } catch(Throwable $e){if($this->db->inTransaction())$this->db->rollBack();throw $e;}
    }
}
