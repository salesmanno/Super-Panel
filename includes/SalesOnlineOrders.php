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
    private function resolveOnlinePaymentMethod(array $row,array $ledger,array $parsedNotes): ?string {
        if(!empty($ledger[0]['payment_method']))return strtolower(trim((string)$ledger[0]['payment_method']));
        if(!empty($parsedNotes['payment_method']))return strtolower(trim((string)$parsedNotes['payment_method']));
        if(!empty($row['payment_gateway_id'])) {
            $type=$this->q('SELECT c.gateway_type FROM economy_payment_gateways g JOIN economy_configuration_data c ON c.id=g.configuration_id AND c.company_id=g.company_id WHERE g.id=? AND g.company_id=? LIMIT 1',
                [$row['payment_gateway_id'],$this->company])->fetchColumn();
            if(is_string($type) && trim($type)!=='')return strtolower(trim($type));
        }
        return null;
    }
    private function onlineCustomerHistory(array $row,array $customer): array {
        $customerId=!empty($customer['id'])?(string)$customer['id']:(!empty($row['customer_id'])?(string)$row['customer_id']:null);
        $email=strtolower(trim((string)($customer['email']??'')));
        $phone=trim((string)($customer['phone']??($row['guest_phone']??'')));
        if(!$customerId && ($email!=='' || $phone!=='')) {
            $emailSql=tenantCustomerContactSql('tc','email');
            $phoneSql=tenantCustomerContactSql('tc','phone');
            $where=[];$params=[$this->company];
            if($email!==''){$where[]="LOWER($emailSql)=?";$params[]=$email;}
            if($phone!==''){$where[]="$phoneSql=?";$params[]=$phone;}
            if($where) {
                $found=$this->q("SELECT tc.id FROM tenant_customers tc WHERE tc.company_id=? AND (".implode(' OR ',$where).") LIMIT 1",$params)->fetchColumn();
                if(is_string($found) && $found!=='')$customerId=$found;
            }
        }
        $conds=[];$params=[$this->company];
        if($customerId){$conds[]='o.customer_id=?';$params[]=$customerId;}
        if($phone!==''){$conds[]='o.guest_phone=?';$params[]=$phone;}
        if($email!==''){$conds[]='o.notes LIKE ?';$params[]='%'.$email.'%';}
        $orders=[];
        if($conds) {
            $orders=$this->q("SELECT o.id,o.order_number,o.channel,o.status,o.total,o.created_at
                FROM sales_orders o
                WHERE o.company_id=? AND (".implode(' OR ',$conds).")
                ORDER BY o.created_at DESC, o.id DESC LIMIT 50",$params)->fetchAll(PDO::FETCH_ASSOC);
        }
        $previousCount=0;$totalCount=0;$ltvMinor=0;$recent=[];
        foreach($orders as $o) {
            $st=strtolower((string)($o['status']??''));
            $isCancelled=in_array($st,['cancelled','refunded'],true);
            if(!$isCancelled) {
                $totalCount++;
                if($o['id']!==$row['id'])$previousCount++;
            }
            if(in_array($st,['paid','completed'],true)) {
                $ltvMinor+=SalesMoney::minor($o['total']);
            }
            if(count($recent)<12) {
                $recent[]=[
                    'id'=>$o['id'],
                    'order_number'=>salesShortOrderNumber($o['order_number']),
                    'channel'=>$o['channel']??'online',
                    'status'=>$o['status'],
                    'total_minor'=>SalesMoney::minor($o['total']),
                    'created_at'=>$o['created_at'],
                    'is_current'=>$o['id']===$row['id'],
                ];
            }
        }
        return [
            'customer_profile_id'=>$customerId,
            'is_existing'=>$previousCount>0,
            'previous_orders'=>$previousCount,
            'total_orders'=>max(1,$totalCount),
            'ltv_minor'=>$ltvMinor,
            'recent_orders'=>$recent,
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
        $paymentMethod=$this->resolveOnlinePaymentMethod($row,$ledger,$parsedNotes);
        $freighter=trim((string)($row['freighter']??'')) ?: ($parsedNotes['shipping_carrier']??null);
        $shippingReceipts=[];
        try {
            $shippingReceipts=$this->q("SELECT id,recipient_email,status,created_at FROM email_queue WHERE company_id=? AND module_source='sales_shipping' AND source_id=? ORDER BY created_at DESC LIMIT 5",
                [$this->company,$row['id']])->fetchAll(PDO::FETCH_ASSOC);
        } catch(PDOException $e) {
            $shippingReceipts=[];
        }
        $fulfillmentStatus=$details['fulfillment_status']??'new';
        $view=['id'=>$row['id'],'order_number'=>salesShortOrderNumber($row['order_number']),'order_number_full'=>$row['order_number'],'channel'=>'online',
            'created_at'=>$row['created_at'],'status'=>$row['status'],'payment_status'=>$payment,
            'payment_method'=>$paymentMethod,'fulfillment_type'=>$fulfillment,
            'freighter'=>$freighter,'shipping_carrier'=>$freighter,
            'shipping_minor'=>$parsedNotes['shipping_minor']??($fulfillment==='ship'?0:null),
            'tax_registered'=>$this->taxRegistered,
            'total_minor'=>SalesMoney::minor($row['total']),'subtotal_minor'=>SalesMoney::minor($row['subtotal']),
            'tax_minor'=>SalesMoney::minor($row['tax_total']),'currency'=>$row['currency'],'notes'=>$parsedNotes['display_notes'],
            'fulfillment_status'=>$fulfillmentStatus,'tracking_number'=>$details['tracking_number']??'',
            'shipped_at'=>$details['shipped_at']??null,'shipped_by'=>$details['shipped_by_name']??null,
            'shipping_receipts'=>$shippingReceipts,
            'can_send_shipping_receipt'=>$ready && $fulfillmentStatus==='shipped',
            'shipping_available'=>$ready,'shipping_revision'=>salesOnlineShippingRevision($row,$details,$payment),
            'can_ship'=>$ready && in_array($row['status'],['pending','paid','completed'],true),
            'can_change_payment_status'=>$payment==='pending' && $row['status']==='pending',
            'company'=>$this->senderCompanyInfo(),
            'warning'=>!$ready?'Installer sql/sales_online_orders.sql for å behandle forsendelser.':
                ($payment==='unknown'?'Betalingen er ikke avstemt. Registrering av forsendelse bekrefter ikke betaling.':null),'items'=>[]];
        $view+=salesOnlineCustomer($this->db,$this->company,$row,$details);
        $view['customer_history']=$this->onlineCustomerHistory($row,$view['customer']??[]);
        if(empty($view['customer']['id']) && !empty($view['customer_history']['customer_profile_id'])) {
            $view['customer']['id']=$view['customer_history']['customer_profile_id'];
        }
        $totalWeightG=0;
        foreach($items as $item) {
            $unitWeightG=(isset($item['weight_g']) && (int)$item['weight_g']>0)?(int)$item['weight_g']:((isset($item['product_weight_g']) && (int)$item['product_weight_g']>0)?(int)$item['product_weight_g']:null);
            $qty=(int)$item['quantity'];
            $lineWeightG=$unitWeightG!==null?$unitWeightG*$qty:null;
            if($lineWeightG!==null)$totalWeightG+=$lineWeightG;
            $sku=(string)($item['sku']??'');
            if($sku==='' && !empty($item['product_sku']))$sku=(string)$item['product_sku'];
            $view['items'][]=['id'=>$item['id'],'product_id'=>$item['product_id'],'description'=>$item['description'],
                'sku'=>$sku,'unit'=>$item['unit'],'quantity'=>$qty,'weight_g'=>$unitWeightG,'line_weight_g'=>$lineWeightG,
                'stock_quantity'=>isset($item['product_stock_quantity'])?(int)$item['product_stock_quantity']:null,
                'product_active'=>isset($item['product_is_active'])?((int)$item['product_is_active']===1):null,
                'tax_rate'=>$item['tax_rate']??null,'tax_minor'=>SalesMoney::minor($item['tax_amount']??'0'),
                'subtotal_minor'=>SalesMoney::minor($item['line_subtotal']??$item['line_total']??'0'),
                'notes'=>$item['notes'],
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
        $transitionedToShipped=false;
        $this->transaction(function()use($data,$id,&$transitionedToShipped) {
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
            $tracking=trim($tracking);
            $hasFreighterCol=salesOrdersHasFreighterColumn($this->db);
            $freighterProvided=array_key_exists('freighter',$data);
            $freighter=$freighterProvided?($data['freighter']??''):((string)($row['freighter']??''));
            if(!is_string($freighter) || mb_strlen(trim($freighter))>250 || preg_match('/[\x00-\x1f\x7f]/',$freighter))
                throw new InvalidArgumentException('Fraktør kan ha maksimalt 250 tegn uten kontrolltegn.');
            $freighter=trim($freighter);
            $details=salesOnlineDetails($this->db,$this->company,$id,true);
            $currentFreighter=trim((string)($row['freighter']??''));
            $wasShipped=($details['fulfillment_status']??'')==='shipped';
            if($wasShipped && ($details['tracking_number']??'')===$tracking && (!$hasFreighterCol || $currentFreighter===$freighter))return;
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
            $before=['fulfillment_status'=>$details['fulfillment_status']??'new','tracking_number'=>$details['tracking_number']??null,'freighter'=>$currentFreighter?:null];
            if($hasFreighterCol && $freighterProvided) {
                $this->q('UPDATE sales_orders SET freighter=?,updated_at=NOW() WHERE company_id=? AND id=?',
                    [$freighter?:null,$this->company,$id]);
            }
            $this->q("UPDATE sales_online_order_details SET fulfillment_status='shipped',tracking_number=?,
                shipped_at=COALESCE(shipped_at,NOW()),shipped_by=COALESCE(shipped_by,?),shipped_by_name=COALESCE(shipped_by_name,?),
                revision=revision+1,updated_at=NOW() WHERE company_id=? AND order_id=?",
                [$tracking?:null,$this->admin,$this->actor['name'],$this->company,$id]);
            tenantAuditChange($this->db,$this->company,'sales','update','sales_orders',$id,$row['order_number'],
                $before,['fulfillment_status'=>'shipped','tracking_number'=>$tracking?:null,'freighter'=>$freighter?:null],[],$this->actor);
            if(!$wasShipped)$transitionedToShipped=true;
        });
        $extra=[];
        if($transitionedToShipped) {
            $extra=$this->maybeQueueAutomailParcelSent($id);
        }
        return ['order'=>$this->orderView($id)]+$extra;
    }
    private function onlineShippingTemplateVariables(array $view,string $note=''): array {
        $company=$view['company']??[];
        $companyName=$company['name']?:($company['legal_name']?:'Bedriften');
        $orderNo=salesShortOrderNumber($view['order_number_full']??$view['order_number']??'');
        $customerName=$view['customer']['name']??trim(($view['customer']['first_name']??'').' '.($view['customer']['last_name']??''));
        $freighter=trim((string)($view['freighter']??''));
        $tracking=trim((string)($view['tracking_number']??''));
        $shippedAt=$view['shipped_at']?(new DateTimeImmutable($view['shipped_at']))->format('d.m.Y H:i'):date('d.m.Y H:i');
        $escape=static fn($v)=>htmlspecialchars((string)$v,ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8');
        $money=static fn($minor)=>number_format(((int)$minor)/100,2,',',' ').' kr';
        $rowsHtml='';
        foreach($view['items'] as $item) {
            $skuLine=!empty($item['sku'])?' <span style="color:#64748b;font-size:12px">('.$escape($item['sku']).')</span>':'';
            $weightText=!empty($item['line_weight_g'])?' · '.salesFormatWeightGrams((int)$item['line_weight_g']):'';
            $rowsHtml.='<tr><td style="padding:8px 6px;border-bottom:1px solid #e2e8f0">'.$escape($item['description']).$skuLine.'</td>'
                .'<td style="padding:8px 6px;border-bottom:1px solid #e2e8f0;text-align:center">'.(int)$item['quantity'].' '.$escape($item['unit']??'stk.').$escape($weightText).'</td>'
                .'<td style="padding:8px 6px;border-bottom:1px solid #e2e8f0;text-align:right">'.$money($item['total_minor']).'</td></tr>';
        }
        $itemsTable='<table style="width:100%;border-collapse:collapse;margin:12px 0"><thead><tr><th align="left" style="padding:8px 6px;border-bottom:2px solid #cbd5e1">Vare</th><th style="padding:8px 6px;border-bottom:2px solid #cbd5e1">Antall</th><th align="right" style="padding:8px 6px;border-bottom:2px solid #cbd5e1">Sum</th></tr></thead><tbody>'.$rowsHtml.'</tbody></table>';
        $totalWeightText=!empty($view['total_weight_g'])?salesFormatWeightGrams((int)$view['total_weight_g']):'';
        $customer=$view['customer']??[];
        $shipName=trim((string)($customer['name']??(($customer['first_name']??'').' '.($customer['last_name']??''))));
        $shipStreet=trim((string)($customer['address_street']??''));
        $shipZip=trim((string)($customer['address_zip']??''));
        $shipCity=trim((string)($customer['address_city']??''));
        $shipCountry=trim((string)($customer['address_country']??'Norge'));
        $shipAddressLines=array_values(array_filter([$shipName,$shipStreet,trim($shipZip.' '.$shipCity),$shipCountry]));
        $payStatus=strtolower(trim((string)($view['payment_status']??$view['status']??'unknown')));
        $payStatusLabels=['paid'=>'Betalt','pending'=>'Venter på betaling','authorized'=>'Reservert','refunded'=>'Refundert','cancelled'=>'Avbrutt','failed'=>'Betaling feilet','unknown'=>'Uavklart'];
        $payMethodMap=['vipps'=>'Vipps','cash'=>'Kontant','card'=>'Kort','klarna'=>'Klarna','invoice'=>'Faktura','faktura'=>'Faktura','bank_transfer'=>'Bankoverføring','stripe'=>'Kort (Stripe)','paypal'=>'PayPal'];
        $payMethodRaw=strtolower(trim((string)($view['payment_method']??'')));
        return [
            'company_name'=>$escape($companyName),
            'logo_url'=>$escape($company['logo_url']??''),
            'contact_email'=>$escape($company['contact_email']??''),
            'customer_name'=>$escape($customerName?:'kunde'),
            'first_name'=>$escape($customer['first_name']??$customerName?:'kunde'),
            'order_number'=>$escape($orderNo),
            'shipped_at'=>$escape($shippedAt),
            'freighter'=>$escape($freighter?:'Egen utsending'),
            'tracking_number'=>$escape($tracking),
            'total_weight'=>$escape($totalWeightText),
            'total_amount'=>$money($view['total_minor']),
            'payment_status'=>$payStatus,
            'payment_status_label'=>$escape($payStatusLabels[$payStatus]??$payStatus),
            'payment_method'=>$escape($payMethodMap[$payMethodRaw]??($payMethodRaw?:'Ikke oppgitt')),
            'shipping_name'=>$escape($shipName),
            'shipping_street'=>$escape($shipStreet),
            'shipping_zip'=>$escape($shipZip),
            'shipping_city'=>$escape($shipCity),
            'shipping_country'=>$escape($shipCountry),
            'shipping_address'=>implode('<br />',array_map($escape,$shipAddressLines)),
            'message'=>$escape($note),
            'items_table'=>$itemsTable,
            'items'=>$itemsTable,
        ];
    }
    private function maybeQueueAutomailParcelSent(string $orderId): array {
        try {
            $cfg=$this->q('SELECT * FROM email_configs WHERE company_id=? LIMIT 1',[$this->company])->fetch(PDO::FETCH_ASSOC);
        } catch(PDOException $e) {
            return [];
        }
        if(!$cfg || (int)($cfg['automail_parcel_sent']??0)!==1)return [];
        $view=$this->orderView($orderId);
        $to=trim((string)($view['customer']['email']??''));
        if(!filter_var($to,FILTER_VALIDATE_EMAIL)) {
            return ['parcel_sent_email_queued'=>false,'parcel_sent_email_warning'=>'Automail for sendt pakke er aktivert, men kunden mangler gyldig e-postadresse.'];
        }
        $template=$this->q("SELECT id FROM email_templates WHERE company_id=? AND template_key='sales_parcel_sent' AND is_active=1 LIMIT 1",[$this->company])->fetch(PDO::FETCH_ASSOC);
        if(!$template) {
            return ['parcel_sent_email_queued'=>false,'parcel_sent_email_warning'=>'Automail for sendt pakke er aktivert, men aktiv e-postmal «sales_parcel_sent» mangler.'];
        }
        $mailer=new EmailService($this->db,$this->company);
        $sent=$mailer->send([
            'template'=>'sales_parcel_sent',
            'to'=>$to,
            'module_source'=>'sales_shipping',
            'source_id'=>$orderId,
            'data'=>$this->onlineShippingTemplateVariables($view),
        ]);
        if(empty($sent['success'])) {
            return ['parcel_sent_email_queued'=>false,'parcel_sent_email_warning'=>'Kunne ikke legge automatisk sendingsvarsel i e-postkøen: '.($sent['message']??'E-postoppsettet kunne ikke brukes')];
        }
        return ['parcel_sent_email_queued'=>true,'parcel_sent_email_message'=>'Automatisk sendingsvarsel (sales_parcel_sent) ble lagt i e-postkøen til '.$to];
    }
    public function sendOnlineShippingReceipt(array $data): array {
        $id=self::text($data['order_id']??'',36);
        $result=$this->transaction(function()use($data,$id) {
            if(!salesOnlineStorageReady($this->db))throw new DomainException('Installer sql/sales_online_orders.sql før utsendingskvittering kan sendes.');
            $row=$this->orderRow($id,true);
            if($row['channel']!=='online')throw new InvalidArgumentException('Bare nettordrer støtter utsendingskvittering.');
            $details=salesOnlineDetails($this->db,$this->company,$id,true);
            if(($details['fulfillment_status']??'new')!=='shipped')
                throw new DomainException('Ordren må merkes som sendt før utsendingskvittering kan sendes.');
            $view=$this->orderView($id);
            $to=self::text($data['email']??($view['customer']['email']??''),254);
            if(!filter_var($to,FILTER_VALIDATE_EMAIL))throw new InvalidArgumentException('Oppgi en gyldig e-postadresse for mottakeren.');
            $note=self::text($data['message']??'',500);
            $smtpConfig=$this->q('SELECT * FROM email_configs WHERE company_id=? LIMIT 1',[$this->company])->fetch(PDO::FETCH_ASSOC);
            if(!$smtpConfig)throw new DomainException('E-post er ikke konfigurert for bedriften. Sett opp e-postkonfigurasjon først.');
            $fromEmail=trim((string)($smtpConfig['from_email']??$smtpConfig['email']??''));
            if($fromEmail==='')throw new DomainException('Avsenderadresse mangler i bedriftens e-postoppsett.');
            $company=$view['company']??[];
            $companyName=$company['name']?:($company['legal_name']?:'Bedriften');
            $orderNo=salesShortOrderNumber($row['order_number']);
            $customerName=$view['customer']['name']??trim(($view['customer']['first_name']??'').' '.($view['customer']['last_name']??''));
            $freighter=trim((string)($view['freighter']??''));
            $tracking=trim((string)($view['tracking_number']??''));
            $shippedAt=$view['shipped_at']?(new DateTimeImmutable($view['shipped_at']))->format('d.m.Y H:i'):date('d.m.Y H:i');
            $escape=static fn($v)=>htmlspecialchars((string)$v,ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8');
            $money=static fn($minor)=>number_format(((int)$minor)/100,2,',',' ').' kr';
            $templateVars=$this->onlineShippingTemplateVariables($view,$note);
            $itemsTable=$templateVars['items_table'];
            $totalWeightText=!empty($view['total_weight_g'])?salesFormatWeightGrams((int)$view['total_weight_g']):'';
            $template=$this->q("SELECT id FROM email_templates WHERE company_id=? AND template_key='sales_parcel_sent' AND is_active=1 LIMIT 1",[$this->company])->fetch(PDO::FETCH_ASSOC);
            if($template) {
                $mailer=new EmailService($this->db,$this->company);
                $sent=$mailer->send([
                    'template'=>'sales_parcel_sent',
                    'to'=>$to,
                    'module_source'=>'sales_shipping',
                    'source_id'=>$id,
                    'data'=>$templateVars,
                ]);
                if(empty($sent['success']))throw new RuntimeException('Utsendingskvittering ble ikke lagt i kø: '.($sent['message']??'E-postoppsettet kunne ikke brukes'));
                $queueId=$sent['queue_id'];
            } else {
                $subject='Utsendingskvittering for ordre '.$orderNo.' – '.$companyName;
                $greeting=$customerName?'Hei '.$escape($customerName).',':'Hei,';
                $shipFacts='<p style="margin:0 0 12px;padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;line-height:1.6">'
                    .'<strong>Ordrenummer:</strong> '.$escape($orderNo).'<br>'
                    .'<strong>Sendt:</strong> '.$escape($shippedAt).'<br>'
                    .'<strong>Fraktør:</strong> '.$escape($freighter?:'Egen utsending').'<br>'
                    .($tracking!==''?'<strong>Sporingsnummer:</strong> '.$escape($tracking).'<br>':'')
                    .($totalWeightText!==''?'<strong>Total vekt:</strong> '.$escape($totalWeightText).'<br>':'')
                    .'<strong>Ordresum:</strong> '.$money($view['total_minor'])
                    .'</p>';
                $noteHtml=$note!==''?'<p style="margin:0 0 12px;padding:10px 12px;border-left:3px solid #176c69;background:#f4f9f8">'.$escape($note).'</p>':'';
                $body='<p>'.$greeting.'</p>'
                    .'<p>Din bestilling <strong>'.$escape($orderNo).'</strong> fra '.$escape($companyName).' er nå markert som sendt.</p>'
                    .$shipFacts
                    .$noteHtml
                    .$itemsTable
                    .'<p style="color:#475569;font-size:13px">Ta gjerne kontakt med oss dersom du har spørsmål om leveransen.</p>';
                $queueId=bin2hex(random_bytes(18));
                $stmt=$this->db->prepare("INSERT INTO email_queue (id,company_id,recipient_email,from_email,subject,body,template_id,module_source,source_id,status,priority,scheduled_at,created_at,updated_at)
                    VALUES (?,?,?,?,?,?,NULL,'sales_shipping',?,'queued',5,NOW(),NOW(),NOW())");
                $bindings=[$queueId,$this->company,$to,$fromEmail,$subject,$body,$id];
                if(method_exists($this->db,'withAuditLinks')) {
                    $this->db->withAuditLinks([
                        'message_subject_sha256'=>hash('sha256',$subject),
                        'message_body_sha256'=>hash('sha256',$body),
                    ],static fn()=>$stmt->execute($bindings));
                } else {
                    $stmt->execute($bindings);
                }
            }
            tenantAuditChange($this->db,$this->company,'sales','update','sales_orders',$id,$row['order_number'],
                [],['shipping_receipt_queued'=>true,'recipient_email'=>$to,'freighter'=>$freighter?:null,'tracking_number'=>$tracking?:null],[],$this->actor);
            return ['queued'=>true,'queue_id'=>$queueId,'recipient_email'=>$to,'message'=>'Utsendingskvittering er lagt i e-postkøen til '.$to];
        });
        return $result+['order'=>$this->orderView($id)];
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
            $hasFreighterCol=salesOrdersHasFreighterColumn($this->db);
            $freighterProvided=array_key_exists('freighter',$data);
            $freighter=$freighterProvided?trim((string)($data['freighter']??'')):trim((string)($row['freighter']??''));
            if(mb_strlen($freighter)>250 || preg_match('/[\x00-\x1f\x7f]/',$freighter))
                throw new InvalidArgumentException('Fraktør kan ha maksimalt 250 tegn uten kontrolltegn.');
            $before=['fulfillment_type'=>$row['fulfillment_type']??'','freighter'=>$row['freighter']??null,'customer'=>$existingContact['customer']];
            if($hasFreighterCol && $freighterProvided) {
                $this->q('UPDATE sales_orders SET fulfillment_type=?,freighter=?,guest_name=?,guest_phone=?,updated_at=NOW() WHERE company_id=? AND id=?',
                    [$fulfillment,$freighter?:null,$customer['name'],$customer['phone']??'',$this->company,$id]);
            } else {
                $this->q('UPDATE sales_orders SET fulfillment_type=?,guest_name=?,guest_phone=?,updated_at=NOW() WHERE company_id=? AND id=?',
                    [$fulfillment,$customer['name'],$customer['phone']??'',$this->company,$id]);
            }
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
