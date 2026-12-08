<?php
declare(strict_types=1);
require_once __DIR__.'/sales_online_order_storage.php';

trait SalesOnlineOrders {
    private function senderCompanyInfo(): array {
        $row=$this->q('SELECT name,legal_name,org_number,logo_url,address_street,address_zip,address_city,address_country,contact_phone,contact_email
            FROM tenant_companies WHERE id=?',[$this->company])->fetch(PDO::FETCH_ASSOC) ?: [];
        return [
            'name'=>(string)($row['name']??$row['legal_name']??''),
            'legal_name'=>(string)($row['legal_name']??''),
            'org_number'=>(string)($row['org_number']??''),
            'logo_url'=>(string)($row['logo_url']??''),
            'address_street'=>(string)($row['address_street']??''),
            'address_zip'=>(string)($row['address_zip']??''),
            'address_city'=>(string)($row['address_city']??''),
            'address_country'=>(string)($row['address_country']??'Norge'),
            'contact_phone'=>(string)($row['contact_phone']??''),
            'contact_email'=>(string)($row['contact_email']??''),
        ];
    }
    private function onlineOrderView(array $row,array $ledger,array $items): array {
        $ready=salesOnlineStorageReady($this->db);
        $details=$ready?salesOnlineDetails($this->db,$this->company,$row['id']):null;
        $payment=salesOnlinePaymentState($row,$items,$ledger);
        $parsedNotes=salesOnlineParsePublicNotes($row['notes']??null);
        $fulfillment=(string)($row['fulfillment_type']??'');
        if(!$details && $parsedNotes['fulfillment_type'] && in_array($fulfillment,['','in_store','digital'],true) && $parsedNotes['fulfillment_type']==='ship') {
            $fulfillment='ship';
        }
        if($fulfillment==='')$fulfillment='ship';
        $saved=$details?json_decode($details['form_snapshots'],true,32,JSON_THROW_ON_ERROR):[];
        $view=['id'=>$row['id'],'order_number'=>salesShortOrderNumber($row['order_number']),'order_number_full'=>$row['order_number'],'channel'=>'online',
            'created_at'=>$row['created_at'],'status'=>$row['status'],'payment_status'=>$payment,
            'payment_method'=>$ledger[0]['payment_method']??$parsedNotes['payment_method']??null,'fulfillment_type'=>$fulfillment,
            'total_minor'=>SalesMoney::minor($row['total']),'subtotal_minor'=>SalesMoney::minor($row['subtotal']),
            'tax_minor'=>SalesMoney::minor($row['tax_total']),'currency'=>$row['currency'],'notes'=>$parsedNotes['display_notes'],
            'fulfillment_status'=>$details['fulfillment_status']??'new','tracking_number'=>$details['tracking_number']??'',
            'shipped_at'=>$details['shipped_at']??null,'shipped_by'=>$details['shipped_by_name']??null,
            'shipping_available'=>$ready,'shipping_revision'=>salesOnlineShippingRevision($row,$details,$payment),
            'can_ship'=>$ready && in_array($row['status'],['pending','paid','completed'],true),
            'can_change_payment_status'=>$payment==='pending' && $row['status']==='pending',
            'company'=>$this->senderCompanyInfo(),
            'warning'=>!$ready?'Installer sql/sales_online_orders.sql for å behandle forsendelser.':
                ($payment==='unknown'?'Betalingen er ikke avstemt. Registrering av forsendelse bekrefter ikke betaling.':null),'items'=>[]];
        $view+=salesOnlineCustomer($this->db,$this->company,$row,$details);
        $totalWeightG=0;
        foreach($items as $item) {
            $unitWeightG=(isset($item['weight_g']) && (int)$item['weight_g']>0)?(int)$item['weight_g']:((isset($item['product_weight_g']) && (int)$item['product_weight_g']>0)?(int)$item['product_weight_g']:null);
            $qty=(int)$item['quantity'];
            $lineWeightG=$unitWeightG!==null?$unitWeightG*$qty:null;
            if($lineWeightG!==null)$totalWeightG+=$lineWeightG;
            $view['items'][]=['id'=>$item['id'],'product_id'=>$item['product_id'],'description'=>$item['description'],
                'sku'=>$item['sku'],'unit'=>$item['unit'],'quantity'=>$qty,'weight_g'=>$unitWeightG,'line_weight_g'=>$lineWeightG,'notes'=>$item['notes'],
                'form_data'=>json_decode($item['form_data']??'{}',true,32,JSON_THROW_ON_ERROR),
                'form_answers'=>$saved[$item['id']]??$this->productAnswerRows((string)$item['product_id'],$item['form_data']??'{}'),
                'unit_price_minor'=>SalesMoney::minor($item['unit_price']),
                'total_minor'=>SalesMoney::minor($item['line_total'])];
        }
        $view['total_weight_g']=$totalWeightG>0?$totalWeightG:null;
        return $view;
    }
    public function shipOnlineOrder(array $data): array {
        $id=self::text($data['order_id']??'',36);
        $this->transaction(function()use($data,$id) {
            if(!salesOnlineStorageReady($this->db))throw new DomainException('Installer sql/sales_online_orders.sql før forsendelser behandles.');
            $row=$this->orderRow($id,true);
            if($row['channel']!=='online')throw new InvalidArgumentException('Bare nettordrer kan behandles som forsendelse.');
            $ledger=$this->orderLedger($id,true);$items=$this->orderItems($id);
            $payment=salesOnlinePaymentState($row,$items,$ledger);
            if(!in_array($row['status'],['pending','paid','completed'],true))
                throw new DomainException('En kansellert eller refundert ordre kan ikke merkes som sendt.');
            $tracking=$data['tracking_number']??'';
            if(!is_string($tracking) || mb_strlen(trim($tracking))>100 || preg_match('/[\x00-\x1f\x7f]/',$tracking))
                throw new InvalidArgumentException('Sporingsnummeret kan ha maksimalt 100 tegn uten kontrolltegn.');
            $tracking=trim($tracking);$details=salesOnlineDetails($this->db,$this->company,$id,true);
            if(($details['fulfillment_status']??'')==='shipped' && ($details['tracking_number']??'')===$tracking)return;
            $expected=$data['expected_revision']??null;
            if(!is_string($expected) || !hash_equals(salesOnlineShippingRevision($row,$details,$payment),$expected))
                throw new SalesConflict('Ordren er endret. Last inn siste versjon før du bekrefter forsendelsen.');
            if(!$details) {
                $contact=salesOnlineCustomer($this->db,$this->company,$row,null);
                $customer=$contact['customer'];$snapshots=[];
                foreach($items as $item)$snapshots[$item['id']]=$this->productAnswerRows((string)$item['product_id'],$item['form_data']??'{}');
                $this->q('INSERT INTO sales_online_order_details(order_id,company_id,customer_snapshot,form_snapshots,customer_source) VALUES(?,?,?,?,?)',
                    [$id,$this->company,self::json($customer),self::json($snapshots),$contact['customer_source']]);
            }
            $before=['fulfillment_status'=>$details['fulfillment_status']??'new','tracking_number'=>$details['tracking_number']??null];
            $this->q("UPDATE sales_online_order_details SET fulfillment_status='shipped',tracking_number=?,
                shipped_at=COALESCE(shipped_at,NOW()),shipped_by=COALESCE(shipped_by,?),shipped_by_name=COALESCE(shipped_by_name,?),
                revision=revision+1,updated_at=NOW() WHERE company_id=? AND order_id=?",
                [$tracking?:null,$this->admin,$this->actor['name'],$this->company,$id]);
            tenantAuditChange($this->db,$this->company,'sales','update','sales_orders',$id,$row['order_number'],
                $before,['fulfillment_status'=>'shipped','tracking_number'=>$tracking?:null],[],$this->actor);
        });
        return ['order'=>$this->orderView($id)];
    }
    public function updateOnlineOrderDetails(array $data): array {
        $id=self::text($data['order_id']??'',36);
        $this->transaction(function()use($data,$id) {
            if(!salesOnlineStorageReady($this->db))throw new DomainException('Installer sql/sales_online_orders.sql før ordredetaljer endres.');
            $row=$this->orderRow($id,true);
            if($row['channel']!=='online')throw new InvalidArgumentException('Bare nettordrer kan oppdateres her.');
            $ledger=$this->orderLedger($id,true);$items=$this->orderItems($id);
            $payment=salesOnlinePaymentState($row,$items,$ledger);
            $details=salesOnlineDetails($this->db,$this->company,$id,true);
            $expected=$data['expected_revision']??null;
            if(!is_string($expected) || !hash_equals(salesOnlineShippingRevision($row,$details,$payment),$expected))
                throw new SalesConflict('Ordren er endret. Last inn siste versjon før du lagrer endringer.');
            $fulfillment=strtolower(trim((string)($data['fulfillment_type']??'ship')));
            if(!in_array($fulfillment,['ship','in_store','pickup','digital'],true))
                throw new InvalidArgumentException('Ugyldig leveringsmåte.');
            $existingContact=salesOnlineCustomer($this->db,$this->company,$row,$details);
            $customer=$existingContact['customer'];
            unset($customer['company_name']);
            foreach(['first_name'=>120,'last_name'=>120,'email'=>255,'phone'=>50,'address_street'=>255,'address_zip'=>32,'address_city'=>120,'address_country'=>100] as $key=>$max) {
                if(array_key_exists($key,$data)) {
                    $customer[$key]=self::text((string)($data[$key]??''),$max);
                }
            }
            $customer['name']=trim(($customer['first_name']??'').' '.($customer['last_name']??''));
            if($customer['name']==='')throw new InvalidArgumentException('Mottakerens navn må oppgis.');
            if(!empty($customer['email']) && !filter_var($customer['email'],FILTER_VALIDATE_EMAIL))
                throw new InvalidArgumentException('Oppgi en gyldig e-postadresse.');
            if($fulfillment==='ship' && (empty($customer['address_street']) || empty($customer['address_zip']) || empty($customer['address_city'])))
                throw new InvalidArgumentException('Gateadresse, postnummer og poststed må oppgis når varen skal sendes.');
            $before=['fulfillment_type'=>$row['fulfillment_type']??'','customer'=>$existingContact['customer']];
            $this->q('UPDATE sales_orders SET fulfillment_type=?,guest_name=?,guest_phone=?,updated_at=NOW() WHERE company_id=? AND id=?',
                [$fulfillment,$customer['name'],$customer['phone']??'',$this->company,$id]);
            if(!$details) {
                $snapshots=[];
                foreach($items as $item)$snapshots[$item['id']]=$this->productAnswerRows((string)$item['product_id'],$item['form_data']??'{}');
                $this->q('INSERT INTO sales_online_order_details(order_id,company_id,customer_snapshot,form_snapshots,customer_source,revision) VALUES(?,?,?,?,?,1)',
                    [$id,$this->company,self::json($customer),self::json($snapshots),'snapshot']);
            } else {
                $this->q('UPDATE sales_online_order_details SET customer_snapshot=?,customer_source=?,revision=revision+1,updated_at=NOW() WHERE company_id=? AND order_id=?',
                    [self::json($customer),'snapshot',$this->company,$id]);
            }
            tenantAuditChange($this->db,$this->company,'sales','update','sales_orders',$id,$row['order_number'],
                $before,['fulfillment_type'=>$fulfillment,'customer'=>$customer],[],$this->actor);
        });
        return ['order'=>$this->orderView($id)];
    }
    public function updateOnlineOrderPaymentStatus(array $data): array {
        $id=self::text($data['order_id']??'',36);
        $this->transaction(function()use($data,$id) {
            $row=$this->orderRow($id,true);
            if($row['channel']!=='online')throw new InvalidArgumentException('Bare nettordrer støtter manuell betalingsstatus her.');
            $ledger=$this->orderLedger($id,true);$items=$this->orderItems($id);
            $payment=salesOnlinePaymentState($row,$items,$ledger);
            if($payment!=='pending' || $row['status']!=='pending')
                throw new DomainException('Betalingsstatus kan bare endres manuelt når ordren står som ventende.');
            $details=salesOnlineStorageReady($this->db)?salesOnlineDetails($this->db,$this->company,$id,true):null;
            $expected=$data['expected_revision']??null;
            if(!is_string($expected) || !hash_equals(salesOnlineShippingRevision($row,$details,$payment),$expected))
                throw new SalesConflict('Ordren er endret. Last inn siste versjon før du endrer betalingsstatus.');
            $target=strtolower(trim((string)($data['payment_status']??'')));
            if(!in_array($target,['paid','cancelled'],true))
                throw new InvalidArgumentException('Velg enten Betalt eller Avbrutt.');
            $method=strtolower(trim((string)($data['payment_method']??($ledger[0]['payment_method']??'cash'))));
            if(!in_array($method,['cash','vipps','card','bank_transfer'],true))$method='cash';
            $before=['status'=>$row['status'],'payment_status'=>$payment];
            $this->q('UPDATE sales_orders SET status=?,updated_at=NOW() WHERE company_id=? AND id=?',
                [$target,$this->company,$id]);
            if($ledger) {
                if($target==='paid') {
                    $this->q("UPDATE unified_ledger SET payment_status='completed',payment_method=?,status='active',updated_at=NOW() WHERE company_id=? AND order_id=? AND module_source='sales'",
                        [$method,$this->company,$id]);
                } else {
                    $this->q("UPDATE unified_ledger SET payment_status='cancelled',status='cancelled',updated_at=NOW() WHERE company_id=? AND order_id=? AND module_source='sales'",
                        [$this->company,$id]);
                }
            } elseif($target==='paid' && $items) {
                $ledgerService=new UnifiedLedgerService($this->db,$this->company);
                foreach($items as $item) {
                    $ledgerService->logTransaction([
                        'order_id'=>$id,'module_source'=>'sales','item_type'=>'product','source_id'=>$item['id'],
                        'item_name'=>$item['description'],'quantity'=>(int)$item['quantity'],
                        'selling_price'=>$item['line_total'],'cost_price'=>$item['cost_price']??'0.00',
                        'customer_id'=>$row['customer_id']?:null,'payment_method'=>$method,'payment_status'=>'completed',
                        'status'=>'active','transaction_type'=>'income','category'=>'Nettsalg',
                        'metadata'=>['manual_payment_status'=>true,'order_number'=>$row['order_number']]
                    ]);
                }
            }
            tenantAuditChange($this->db,$this->company,'sales','update','sales_orders',$id,$row['order_number'],
                $before,['status'=>$target,'payment_status'=>$target,'payment_method'=>$target==='paid'?$method:null],[],$this->actor);
        });
        return ['order'=>$this->orderView($id)];
    }
}
