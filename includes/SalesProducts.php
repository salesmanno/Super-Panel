<?php
declare(strict_types=1);

trait SalesProducts {
    private function product(string $id,bool $lock=false): array {
        $row=$this->q('SELECT * FROM sales_products WHERE id=? AND company_id=?'.($lock?' FOR UPDATE':''),[$id,$this->company])->fetch(PDO::FETCH_ASSOC);
        if (!$row) throw new OutOfBoundsException('Produktet finnes ikke');
        return $row;
    }
    private function productRevision(array $row,?array $images=null): string {
        ksort($row);
        return hash('sha256',self::json(['product'=>$row,'images'=>$images??$this->productImages($row['id'])]));
    }
    private function productView(array $row,?array $images=null): array {
        $hasFields=array_key_exists('_has_fields',$row)?(bool)$row['_has_fields']:null;
        unset($row['_has_fields']);
        $images??=$this->productImages($row['id']);
        $row['revision']=$this->productRevision($row,$images);
        $row['images']=$images?:(!empty($row['img_product'])?[['id'=>null,'image_url'=>$row['img_product'],'alt_text'=>'','sort_order'=>0,'is_primary'=>1]]:[]);
        $row['price_minor']=SalesMoney::line($row,1,$this->taxRegistered)['unit_price_minor'];
        $row['has_fields']=$hasFields??(bool)$this->q("SELECT COUNT(*) FROM dynamic_form_fields WHERE company_id=? AND entity_type='sales_product' AND entity_id=? AND field_name<>'__configured' AND is_visible=1",[$this->company,$row['id']])->fetchColumn();
        return $row;
    }
    public function fields(string $product): array {
        $loaded=entityFormLoad($this->db,$this->company,'sales_product',$product);
        return array_values(array_filter($loaded['fields'],static fn($f)=>!empty($f['is_visible'])));
    }
    private function productAnswerRows(string $product,$stored): array {
        $fields=$this->q("SELECT field_name,field_label,field_type FROM dynamic_form_fields
            WHERE company_id=? AND entity_type='sales_product' AND entity_id=? ORDER BY sort_order,id",
            [$this->company,$product])->fetchAll(PDO::FETCH_ASSOC);
        return submittedFormAnswerRows($fields,$stored);
    }
    private function salesEconomyAccess(): bool {
        return (bool)$this->q("SELECT sm.id FROM system_modules sm
            JOIN tenant_admin_modules am ON am.module_id=sm.id
            JOIN tenant_company_modules cm ON cm.module_id=sm.id AND cm.company_id=?
            WHERE am.tenant_admin_id=? AND sm.module_key IN ('economy','economy_module')
                AND sm.is_active=1 AND cm.is_active=1 LIMIT 1",[$this->company,$this->admin])->fetchColumn();
    }
    private static function salesPaymentType(?string $value): string {
        try {return activePaymentMethodName($value)??'unknown';}
        catch(InvalidArgumentException $e){return strtolower(trim($value??''))?:'unknown';}
    }
    private function paymentConfiguration(string $id,bool $forNewPayment=true): array {
        $row=$this->q('SELECT g.id,g.gateway_name,g.is_active AS gateway_active,g.configuration_id,
            c.company_id,c.gateway_type,c.test_mode,c.is_active AS configuration_active,c.config_name,
            c.client_id,c.client_secret_encrypted,c.subscription_key,c.merchant_serial_number
            FROM economy_payment_gateways g JOIN economy_configuration_data c ON c.id=g.configuration_id AND c.company_id=g.company_id
            WHERE g.id=? AND g.company_id=?',[$id,$this->company])->fetch(PDO::FETCH_ASSOC);
        if (!$row || self::salesPaymentType($row['gateway_type'])!=='vipps')
            throw new InvalidArgumentException('Betalingsoppsettet tilhører ikke firmaet eller støttes ikke');
        if ($forNewPayment) {
            if(!$this->salesEconomyAccess())throw new DomainException('Økonomimodulen må være aktiv for bedriften og tilgjengelig for brukeren');
            if(!in_array($row['test_mode'],[0,'0'],true))throw new InvalidArgumentException('Testoppsett kan ikke brukes til ordinære salg');
            if ((int)$row['gateway_active']!==1 || (int)$row['configuration_active']!==1)
                throw new InvalidArgumentException('Vipps-oppsettet eller den tilknyttede konfigureringen er deaktivert');
        }
        if (!$this->provider->configured($row,$this->company)) throw new RuntimeException('Vipps-nøkkelsettet i Økonomi er ufullstendig eller ugyldig');
        return $row;
    }
    private function hasConfiguredOnlineProductGateway(): bool {
        $rows=$this->q('SELECT g.id,c.id AS configuration_id,c.company_id,c.gateway_type,c.test_mode,
            c.client_id,c.client_secret_encrypted,c.subscription_key,c.merchant_serial_number,
            c.test_client_id,c.test_client_secret,c.test_subscription_key,c.test_merchant_serial_number
            FROM economy_payment_gateways g
            JOIN economy_configuration_data c ON c.id=g.configuration_id AND c.company_id=g.company_id
            WHERE g.company_id=? AND g.is_active=1 AND c.is_active=1
            ORDER BY g.created_at,g.id',[$this->company])->fetchAll(PDO::FETCH_ASSOC);
        foreach($rows as $row) {
            if(self::salesPaymentType($row['gateway_type'])!=='vipps')continue;
            // Product setup only needs a valid configuration for its selected
            // environment. A test gateway is valid for configuring online
            // products, but remains unavailable to the live checkout flow.
            if((int)$row['test_mode']===1) {
                $row['client_id']=$row['test_client_id'];
                $row['client_secret_encrypted']=$row['test_client_secret'];
                $row['subscription_key']=$row['test_subscription_key'];
                $row['merchant_serial_number']=$row['test_merchant_serial_number'];
            }
            if($this->provider->configured($row,$this->company))return true;
        }
        return false;
    }
    private function onlineProductPaymentAvailable(): bool {
        return $this->salesEconomyAccess() && $this->hasConfiguredOnlineProductGateway();
    }
    public function paymentMethods(): array {
        $result=[['id'=>null,'method_type'=>'cash','method_name'=>'Kontant','available'=>true,'is_demo'=>false,'reason'=>null]];
        try {
            $rows=$this->q('SELECT g.id,g.gateway_name,g.configuration_id,c.id AS config_id,c.is_active AS configuration_active,c.config_name,c.gateway_type,c.test_mode
                FROM economy_payment_gateways g LEFT JOIN economy_configuration_data c ON c.id=g.configuration_id AND c.company_id=g.company_id
                WHERE g.company_id=? AND g.is_active=1 ORDER BY g.created_at,g.id',[$this->company])->fetchAll(PDO::FETCH_ASSOC);
            foreach ($rows as $row) {
                $type=self::salesPaymentType($row['gateway_type']);
                if ($type==='cash') continue; // Sales has one unconditional cash default.
                $reason=!$row['config_id']?'Betalingsoppsettet mangler tilknyttet konfigurering for denne bedriften'
                    :((int)$row['configuration_active']!==1?'Den tilknyttede konfigureringen er deaktivert'
                    :($type!=='vipps'?'Denne betalingsintegrasjonen støttes ikke i kassen ennå':null));
                if ($reason===null) try {$this->paymentConfiguration($row['id']);}
                    catch(PDOException $e){throw $e;}
                    catch(InvalidArgumentException|DomainException|RuntimeException $e){$reason=$e->getMessage();}
                $result[]=['id'=>$row['id'],'method_type'=>$type,'gateway_name'=>$row['gateway_name'],'method_name'=>$row['config_name']?:($row['gateway_name']?:'Betalingsoppsett'),
                    'available'=>$reason===null,'is_demo'=>(bool)$row['test_mode'],'reason'=>$reason];
            }
            return ['methods'=>$result,'method_error'=>null];
        } catch(Throwable $e) {
            // Cash is an explicit Sales default, not a permissive gateway fallback.
            return ['methods'=>$result,'method_error'=>'Nettbetalingsoppsettet kunne ikke kontrolleres. Kontant er fortsatt tilgjengelig.'];
        }
    }
    public function productList(): array {
        $rows=$this->q("SELECT p.*,EXISTS(SELECT 1 FROM dynamic_form_fields f WHERE f.company_id=p.company_id AND f.entity_type='sales_product' AND f.entity_id=p.id AND f.is_visible=1) AS _has_fields FROM sales_products p WHERE p.company_id=? ORDER BY p.name,p.id",[$this->company])->fetchAll(PDO::FETCH_ASSOC);
        $images=[];
        foreach($this->q('SELECT product_id,id,image_url,alt_text,sort_order,is_primary FROM sales_product_images
            WHERE company_id=? ORDER BY sort_order,id',[$this->company])->fetchAll(PDO::FETCH_ASSOC) as $image) {
            $id=$image['product_id'];unset($image['product_id']);$images[$id][]=$image;
        }
        return ['products'=>array_map(fn($row)=>$this->productView($row,$images[$row['id']]??[]),$rows),
            'tax_registered'=>$this->taxRegistered,
            'online_product_payment_available'=>$this->onlineProductPaymentAvailable()]+$this->paymentMethods();
    }
    public function onlinePreview(): array {
        require_once __DIR__.'/announcement_preview.php';
        return announcement_preview_company($this->db,$this->company);
    }
    public function saveProduct(array $data): array {
        return $this->transaction(function() use($data) {
            $id=self::text($data['id']??'',36);$old=$id!==''?$this->product($id,true):null;
            if ($old && (!is_string($data['expected_revision']??null) || !hash_equals($this->productRevision($old),$data['expected_revision'])))
                throw new SalesConflict('Produktet er endret av en annen. Last inn siste versjon før lagring.');
            $row=$old??['id'=>self::uuid(),'company_id'=>$this->company,'category_id'=>null,
                'sku'=>'S-'.strtoupper(bin2hex(random_bytes(6))),'barcode'=>'SM'.strtoupper(bin2hex(random_bytes(6))),
                'name'=>'','description'=>null,'cost_price'=>'0.00','selling_price'=>'0.00','img_product'=>null,
                'discount_percent'=>'0.00','discount_starts_at'=>null,'discount_ends_at'=>null,
                'currency'=>'NOK','tax_class'=>$this->taxRegistered?'standard':'exempt','tax_rate'=>$this->taxRegistered?'25.00':'0.00','item_taxable'=>$this->taxRegistered?1:0,'unit'=>'stk',
                'reorder_level'=>0,'low_stock_threeshold'=>5,'stock_quantity'=>0,'is_active'=>1,'visibility'=>'kiosk','is_backorder'=>0,'weight_g'=>100];
            foreach (['name'=>255,'description'=>10000,'img_product'=>500,'unit'=>20] as $field=>$max) {
                if (array_key_exists($field,$data)) $row[$field]=self::text($data[$field]??'',$max);
            }
            if ($row['name']==='') throw new InvalidArgumentException('Produktnavn er påkrevd');
            if (!empty($row['img_product']) && (!preg_match('~^(?:https?://|/(?!/))~',$row['img_product']) || preg_match('/[\x00-\x20]/',$row['img_product'])))
                throw new InvalidArgumentException('Bruk en gyldig bildeadresse');
            $images=null;
            if(array_key_exists('images',$data)) {
                $images=self::normalizeProductImages($data['images']);
            } elseif(array_key_exists('img_product',$data) && (!$old || ($old['img_product']??'')!==$row['img_product'])) {
                // Keep older single-image editors compatible, preserving the other gallery pictures.
                $images=$old?$this->productImages($row['id']):[];
                $images=array_values(array_filter($images,static fn($image)=>!(int)$image['is_primary'] && $image['image_url']!==$row['img_product']));
                if($row['img_product'])array_unshift($images,['image_url'=>$row['img_product'],'alt_text'=>'','is_primary'=>1]);
                $images=self::normalizeProductImages($images);
            }
            if($images!==null) {
                $primary=array_values(array_filter($images,static fn($image)=>(int)$image['is_primary']===1));
                $row['img_product']=$primary[0]['image_url']??null;
            }
            if(!$old && !array_key_exists('selling_price',$data))throw new InvalidArgumentException('Salgspris er påkrevd');
            // Missing optional fields preserve existing/default values. Explicit
            // blanks clear optional numeric values to zero, never the sale price.
            foreach (['cost_price','selling_price','discount_percent'] as $field) if(array_key_exists($field,$data)) {
                $value=$data[$field];
                if($field!=='selling_price' && ($value===null || (is_string($value) && trim($value)==='')))$value=0;
                $row[$field]=SalesMoney::decimal(SalesMoney::minor($value));
            }
            foreach (['is_active','is_backorder','item_taxable'] as $field) if(array_key_exists($field,$data)) {
                if(!in_array($data[$field],[0,1,'0','1',true,false],true))throw new InvalidArgumentException('Ugyldig avkrysning');
                $row[$field]=(int)(bool)$data[$field];
            }
            foreach (['reorder_level','low_stock_threeshold'] as $field)if(array_key_exists($field,$data)) {
                $value=$data[$field];
                if($value===null || (is_string($value) && trim($value)===''))$value=0;
                $row[$field]=SalesMoney::integer($value);
            }
            if(array_key_exists('stock_quantity',$data)) {
                $quantity=SalesMoney::integer($data['stock_quantity']);
                if($old && $quantity!==(int)$old['stock_quantity'])throw new InvalidArgumentException('Endre lager med egen lagerjustering og begrunnelse');
                if(!$old)$row['stock_quantity']=$quantity;
            }
            if(array_key_exists('weight_g',$data)) {
                $weightRaw=$data['weight_g'];
                if($weightRaw===null || (is_string($weightRaw) && trim($weightRaw)===''))
                    throw new InvalidArgumentException('Vekt i gram må oppgis som et heltall større enn 0');
                $weight=SalesMoney::integer($weightRaw,1);
                $row['weight_g']=$weight;
            } elseif(!$old && array_key_exists('weight_g',$row)) {
                $row['weight_g']=max(1,(int)$row['weight_g']);
            }
            if(array_key_exists('visibility',$data))$row['visibility']=$data['visibility'];
            if(!in_array($row['visibility'],['kiosk','online','both'],true))throw new InvalidArgumentException('Ugyldig salgskanal');
            // Catalog preparation is independent of checkout configuration.
            // Actual payments still validate their gateway in the order flow.
            if(array_key_exists('tax_class',$data))$row['tax_class']=$data['tax_class'];
            if(!$this->taxRegistered)$row['tax_class']='exempt';
            if(!in_array($row['tax_class'],['standard','food','transport','exempt','custom'],true))throw new InvalidArgumentException('Ugyldig MVA-klasse');
            if($this->taxRegistered && array_key_exists('tax_class',$data) && (!$old || $row['tax_class']!==$old['tax_class'])) {
                if(!array_key_exists('item_taxable',$data))$row['item_taxable']=$row['tax_class']==='exempt'?0:1;
                if(!array_key_exists('tax_rate',$data) && (int)$row['item_taxable']===1) {
                    $row['tax_rate']=match($row['tax_class']) {
                        'standard'=>'25.00','food'=>'15.00','transport'=>'12.00',
                        default=>throw new InvalidArgumentException('Oppgi MVA-sats for egen sats / nullsats'),
                    };
                }
            }
            if(!$this->taxRegistered || $row['tax_class']==='exempt' || !(int)$row['item_taxable']) {
                $row['tax_class']='exempt';$row['tax_rate']='0.00';$row['item_taxable']=0;
            } elseif(array_key_exists('tax_rate',$data)) {
                $row['tax_rate']=SalesMoney::decimal(SalesMoney::minor($data['tax_rate']));
            }
            foreach (['discount_starts_at','discount_ends_at'] as $field)if(array_key_exists($field,$data)) {
                $value=self::text($data[$field]??'',19);
                $value=str_replace('T',' ',$value);if(strlen($value)===16)$value.=':00';
                if($value!=='' && !SalesMoney::date($value))throw new InvalidArgumentException('Ugyldig rabattdato');
                $row[$field]=$value?:null;
            }
            if($row['discount_starts_at'] && $row['discount_ends_at'] && $row['discount_ends_at']<$row['discount_starts_at'])
                throw new InvalidArgumentException('Rabattens sluttdato må være etter startdato');
            SalesMoney::line($row,1,$this->taxRegistered);
            if(empty($row['barcode']) || !preg_match('/^[\x20-\x7e]{1,100}$/D',(string)$row['barcode']))$row['barcode']='SM'.strtoupper(bin2hex(random_bytes(6)));
            if(!$old) {
                for($attempt=0;$attempt<5;$attempt++) {
                    if(!$this->q('SELECT id FROM sales_products WHERE company_id=? AND (sku=? OR barcode=?) LIMIT 1',[$this->company,$row['sku'],$row['barcode']])->fetchColumn())break;
                    $row['sku']='S-'.strtoupper(bin2hex(random_bytes(6)));$row['barcode']='SM'.strtoupper(bin2hex(random_bytes(6)));
                }
                if($attempt===5)throw new RuntimeException('En unik produktkode kunne ikke genereres');
            }
            if($old) {
                $changes=array_diff_assoc($row,$old);
                if($changes) {
                    $keys=array_keys($changes);
                    $this->q('UPDATE sales_products SET '.implode(',',array_map(static fn($key)=>"`$key`=?",$keys)).',updated_at=NOW() WHERE id=? AND company_id=?',[...array_values($changes),$id,$this->company]);
                }
            } else {
                $keys=array_keys($row);
                $this->q('INSERT INTO sales_products (`'.implode('`,`',$keys).'`) VALUES ('.implode(',',array_fill(0,count($keys),'?')).')',array_values($row));
            }
            if($images!==null)$this->saveProductImages($row['id'],$images);
            if(!$old || !empty($changes)) {
                $this->registerProductEvent($old?'product.changed':'product.created',
                    ['product_id'=>$row['id'],'before'=>$old?array_intersect_key($old,$changes):null,'after'=>$old?$changes:$row]);
            }
            // Repair missing links even when a user saves unchanged product data.
            require_once __DIR__.'/source_catalog_links.php';
            ensureSourceCatalogLink($this->db,$this->company,'sales',(string)$row['id'],$this->admin,
                !$old || array_key_exists('is_active',$changes??[]) || array_key_exists('visibility',$changes??[]));
            if (array_key_exists('form_fields',$data)) {
                if (!is_array($data['form_fields'])) throw new InvalidArgumentException('Ugyldige skjemafelt');
                if ($old && !is_string($data['fields_revision']??null)) {
                    throw new InvalidArgumentException('Åpne skjemafeltene på nytt før du lagrer.');
                }
                entityFormSave($this->db,$this->company,'sales_product',(string)$row['id'],
                    $data['form_fields'],$old?$data['fields_revision']:null);
            }
            return ['product'=>$this->productView($this->product($row['id']))];
        });
    }
    public function removeProduct(array $data): array {
        return $this->transaction(function()use($data){
            $id=self::text($data['id']??'',36);$old=$this->product($id,true);
            if(!is_string($data['expected_revision']??null) || !hash_equals($this->productRevision($old),$data['expected_revision']))
                throw new SalesConflict('Varen er endret. Åpne redigeringen på nytt før fjerning.');
            if($this->q("SELECT i.id FROM sales_cart_items i JOIN sales_cart c ON c.id=i.cart_id
                WHERE i.product_id=? AND c.company_id=? AND c.status='active' LIMIT 1",[$id,$this->company])->fetchColumn()
                || $this->q("SELECT i.id FROM sales_orders_items i JOIN sales_orders o ON o.id=i.order_id
                WHERE i.product_id=? AND o.company_id=? AND o.status='pending' LIMIT 1",[$id,$this->company])->fetchColumn())
                throw new SalesConflict('Varen er i en aktiv kurv eller ventende betaling. Avklar salget før varen fjernes.');
            $catalog=$this->q("SELECT id FROM output_products WHERE company_id=? AND product_id=? AND product_type IN('product','sales_item')",
                [$this->company,$id])->fetchAll(PDO::FETCH_COLUMN);
            $retained=(int)$old['stock_quantity']!==0;
            // Check both logical references and declared FKs before any physical
            // removal. In particular ON DELETE CASCADE must never erase history.
            $references=$this->q("SELECT DISTINCT c.TABLE_NAME,c.COLUMN_NAME FROM information_schema.COLUMNS c
                JOIN information_schema.TABLES t ON t.TABLE_SCHEMA=c.TABLE_SCHEMA AND t.TABLE_NAME=c.TABLE_NAME AND t.TABLE_TYPE='BASE TABLE'
                LEFT JOIN information_schema.KEY_COLUMN_USAGE k ON k.TABLE_SCHEMA=c.TABLE_SCHEMA AND k.TABLE_NAME=c.TABLE_NAME AND k.COLUMN_NAME=c.COLUMN_NAME
                WHERE c.TABLE_SCHEMA=DATABASE() AND (c.COLUMN_NAME IN ('product_id','output_product_id','sales_product_id')
                OR k.REFERENCED_TABLE_NAME IN ('sales_products','output_products'))")->fetchAll(PDO::FETCH_ASSOC);
            $ids=array_values(array_unique([$id,...$catalog]));
            foreach($references as $reference) {
                $table=$reference['TABLE_NAME'];$column=$reference['COLUMN_NAME'];
                if(in_array($table,['sales_products','output_products','sales_product_images'],true))continue;
                $quoted=fn(string $v)=>'`'.str_replace('`','``',$v).'`';
                if($this->q('SELECT 1 FROM '.$quoted($table).' WHERE '.$quoted($column).' IN ('.implode(',',array_fill(0,count($ids),'?')).') LIMIT 1',$ids)->fetchColumn())
                    $retained=true;
            }
            if($this->q("SELECT id FROM audit_logs WHERE company_id=? AND resource_id=? AND action='sales.stock_adjusted' LIMIT 1",
                [$this->company,$id])->fetchColumn())$retained=true;
            if($this->q('SELECT id FROM unified_ledger WHERE company_id=? AND source_id=? LIMIT 1',[$this->company,$id])->fetchColumn())$retained=true;
            if(!$retained) {
                // No other catalogue reference may be removed accidentally.
                if($this->q("SELECT id FROM output_products WHERE product_id=? AND (company_id<>? OR product_type NOT IN('product','sales_item')) LIMIT 1",
                    [$id,$this->company])->fetchColumn())$retained=true;
            }
            $catalogVisible=(bool)$this->q("SELECT id FROM output_products WHERE company_id=? AND product_id=?
                AND product_type IN('product','sales_item') AND (is_visible<>0 OR is_public<>0) LIMIT 1",[$this->company,$id])->fetchColumn();
            $changed=!$retained || (int)$old['is_active']!==0 || $catalogVisible;
            $write=function()use($retained,$id,$catalog){
                if($retained)$this->q('UPDATE sales_products SET is_active=0,updated_at=NOW() WHERE company_id=? AND id=? AND is_active<>0',[$this->company,$id]);
                else {
                    $this->q("DELETE FROM dynamic_form_fields WHERE company_id=? AND entity_type='sales_product' AND entity_id=?",[$this->company,$id]);
                    $this->q('DELETE FROM sales_product_images WHERE company_id=? AND product_id=?',[$this->company,$id]);
                    // Break the source-to-catalogue link before deleting either end.
                    $this->q('UPDATE sales_products SET output_product_id=NULL WHERE company_id=? AND id=?',[$this->company,$id]);
                }
                foreach($catalog as $entry) {
                    if($retained)$this->q('UPDATE output_products SET is_visible=0,is_public=0 WHERE company_id=? AND id=? AND (is_visible<>0 OR is_public<>0)',[$this->company,$entry]);
                    else $this->q('DELETE FROM output_products WHERE company_id=? AND id=?',[$this->company,$entry]);
                }
                if(!$retained)$this->q('DELETE FROM sales_products WHERE company_id=? AND id=?',[$this->company,$id]);
            };
            if(method_exists($this->db,'withExplicitAudit'))$this->db->withExplicitAudit($write);else$write();
            if($changed) {
                tenantAuditChange($this->db,$this->company,'sales',$retained?'sales.product_deactivated':'sales.product_deleted','sales_products',$id,$old['name'],
                    ['is_active'=>(int)$old['is_active'],'is_visible'=>$catalogVisible?1:0],$retained?['is_active'=>0,'is_visible'=>0]:[],[],$this->actor);
                $this->registerProductEvent($retained?'product.deactivated':'product.deleted',['product_id'=>$id,'name'=>$old['name']]);
            }
            return ['mode'=>$retained?'deactivated':'deleted','message'=>$retained
                ?'Varen er deaktivert og skjult. Beholdning, koblinger og historikk er bevart.'
                :'Varen uten beholdning eller historikk er slettet.'];
        });
    }
    public function adjustStock(array $data): array {
        return $this->transaction(function()use($data){
            $old=$this->product(self::text($data['product_id']??'',36),true);
            $quantity=SalesMoney::integer($data['quantity']??null);$expected=SalesMoney::integer($data['expected_quantity']??null);
            if((int)$old['stock_quantity']!==$expected)throw new SalesConflict('Lageret er endret. Last oppdatert beholdning før justering.');
            $reason=self::text($data['reason']??'',500);if($reason==='')throw new InvalidArgumentException('Oppgi begrunnelse for lagerjusteringen');
            if($quantity!==$expected) {
                $this->applyStockQuantity($old,$quantity);
                tenantAuditChange($this->db,$this->company,'sales','sales.stock_adjusted','sales_products',$old['id'],$old['name'],
                    ['stock_quantity'=>$expected],['stock_quantity'=>$quantity,'stock_adjustment_reason'=>$reason],
                    ['unit_cost'=>$old['cost_price']],$this->actor);
                $this->registerProductEvent('product.stock_adjusted',['product_id'=>$old['id'],'before'=>$expected,'after'=>$quantity,'reason'=>$reason]);
            }
            return ['product'=>$this->productView($this->product($old['id']))];
        });
    }

    /** Conservative compensation of an explicit stock correction, never of a sale/payment. */
    public function reverseStockAdjustment(string $auditId, bool $apply = false, string $revision = ''): array {
        return $this->transaction(function () use ($auditId, $apply, $revision): array {
            if (!tenantIsSupervisor($this->db, $this->company, true)) {
                throw new TenantAuditException('Kun firmaveileder kan reversere handlinger.');
            }
            $log = $this->q('SELECT * FROM audit_logs WHERE id=? AND company_id=? FOR UPDATE',
                [$auditId,$this->company])->fetch(PDO::FETCH_ASSOC);
            if (!$log) throw new OutOfBoundsException('Hendelsen ble ikke funnet.');
            $safe = tenantAuditPublicRow($log);
            if (!$safe['reversal_candidate']) throw new DomainException($safe['reversal_reason']);
            $before = $safe['before']['stock_quantity'] ?? null;
            $after = $safe['after']['stock_quantity'] ?? null;
            if (!is_numeric($before) || !is_numeric($after) || (float)$before < 0 || (float)$after < 0
                || (float)$before !== (float)(int)$before || (float)$after !== (float)(int)$after || (int)$before === (int)$after) {
                throw new DomainException('Loggen inneholder ikke et fullstendig grunnlag for lagerreversering.');
            }
            $product = $this->product((string)$log['resource_id'], true);
            // Product lock also serialises concurrent stock writes; original audit lock serialises repeat reversals.
            $already = $this->q("SELECT id FROM audit_logs WHERE company_id=? AND action='audit.stock_reversed'
                AND JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(new_values),new_values,'{}'),'$._audit.links.reverses_audit_id'))=? LIMIT 1 FOR UPDATE",
                [$this->company,$auditId])->fetchColumn();
            if ($already) throw new SalesConflict('Denne lagerjusteringen er allerede reversert.');
            if ((int)$product['stock_quantity'] !== (int)$after) throw new SalesConflict('Beholdningen er endret etter handlingen. Reversering er blokkert.');
            // Seconds-only timestamps have no unambiguous intra-second order. Reject ties rather than guessing.
            $later = $this->q('SELECT id FROM audit_logs WHERE company_id=? AND resource_type=? AND resource_id=?
                AND id<>? AND performed_at>=? LIMIT 1 FOR UPDATE',
                [$this->company,'sales_products',$product['id'],$auditId,$log['performed_at']])->fetchColumn();
            if ($later) throw new SalesConflict('Varen har senere eller samtidige loggposter. Kontroller historikken og bruk vanlig lagerjustering.');
            $token = hash('sha256', $auditId . ':' . $this->productRevision($product) . ':' . $before . ':' . $after);
            $preview = ['name'=>$product['name'],'from'=>(int)$after,'to'=>(int)$before,'revision'=>$token,
                'message'=>'Bare beholdningen korrigeres. Salg, betaling, journal og kvitteringer endres ikke.'];
            if (!$apply) return $preview;
            if ($revision === '' || !hash_equals($token,$revision)) throw new SalesConflict('Forhåndsvisningen er utdatert. Åpne reversering på nytt.');
            $this->applyStockQuantity($product, (int)$before);
            $id = tenantAuditChange($this->db,$this->company,'sales','audit.stock_reversed','sales_products',
                $product['id'],$product['name'],['stock_quantity'=>$after],['stock_quantity'=>$before],
                ['reverses_audit_id'=>$auditId],$this->actor);
            $this->registerProductEvent('product.stock_adjusted',
                ['product_id'=>$product['id'],'before'=>(int)$after,'after'=>(int)$before,'reason'=>'Reversering av '.$auditId]);
            return $preview + ['audit_id'=>$id];
        });
    }

    private function applyStockQuantity(array $product, int $quantity): void {
        $write = fn() => $this->q('UPDATE sales_products SET stock_quantity=?,updated_at=NOW() WHERE id=? AND company_id=?',
            [$quantity,$product['id'],$this->company]);
        if (method_exists($this->db,'withExplicitAudit')) $this->db->withExplicitAudit($write); else $write();
    }
}
