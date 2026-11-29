<?php
declare(strict_types=1);
require_once __DIR__.'/sales_online_order_storage.php';

trait SalesOnlineOrders {
    private function onlineOrderView(array $row,array $ledger,array $items): array {
        $ready=salesOnlineStorageReady($this->db);
        $details=$ready?salesOnlineDetails($this->db,$this->company,$row['id']):null;
        $payment=salesOnlinePaymentState($row,$items,$ledger);
        $saved=$details?json_decode($details['form_snapshots'],true,32,JSON_THROW_ON_ERROR):[];
        $view=['id'=>$row['id'],'order_number'=>$row['order_number'],'channel'=>'online',
            'created_at'=>$row['created_at'],'status'=>$row['status'],'payment_status'=>$payment,
            'payment_method'=>$ledger[0]['payment_method']??null,'fulfillment_type'=>$row['fulfillment_type']??'ship',
            'total_minor'=>SalesMoney::minor($row['total']),'subtotal_minor'=>SalesMoney::minor($row['subtotal']),
            'tax_minor'=>SalesMoney::minor($row['tax_total']),'currency'=>$row['currency'],'notes'=>$row['notes']??'',
            'fulfillment_status'=>$details['fulfillment_status']??'new','tracking_number'=>$details['tracking_number']??'',
            'shipped_at'=>$details['shipped_at']??null,'shipped_by'=>$details['shipped_by_name']??null,
            'shipping_available'=>$ready,'shipping_revision'=>salesOnlineShippingRevision($row,$details,$payment),
            'can_ship'=>$ready && in_array($row['status'],['pending','paid','completed'],true),
            'warning'=>!$ready?'Installer sql/sales_online_orders.sql for å behandle forsendelser.':
                ($payment==='unknown'?'Betalingen er ikke avstemt. Registrering av forsendelse bekrefter ikke betaling.':null),'items'=>[]];
        $view+=salesOnlineCustomer($this->db,$this->company,$row,$details);
        foreach($items as $item) {
            $view['items'][]=['id'=>$item['id'],'product_id'=>$item['product_id'],'description'=>$item['description'],
                'sku'=>$item['sku'],'unit'=>$item['unit'],'quantity'=>$item['quantity'],'notes'=>$item['notes'],
                'form_data'=>json_decode($item['form_data']??'{}',true,32,JSON_THROW_ON_ERROR),
                'form_answers'=>$saved[$item['id']]??$this->productAnswerRows((string)$item['product_id'],$item['form_data']??'{}'),
                'unit_price_minor'=>SalesMoney::minor($item['unit_price']),
                'total_minor'=>SalesMoney::minor($item['line_total'])];
        }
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
}
