<?php
function salesOnlineOrderCases(SalesService $sales,PDO $db,PDO $setup,array $base,string $root): void {
    require_once $root.'/includes/SalesOnlineOrderIntake.php';
    salesAssert(!salesOnlineStorageReady($db),'Online storage migration is not silently installed');
    salesAssert(is_array($sales->orders()),'Existing till order list works without online migration');
    $sql=file_get_contents($root.'/sql/sales_online_orders.sql');
    $sql=preg_replace('/^\\s*--.*$/m','',$sql);
    for($pass=0;$pass<2;$pass++)foreach(array_filter(array_map('trim',explode(';',$sql))) as $statement)$setup->exec($statement);
    $fields=[['field_name'=>'area','field_label'=>'Kvadratmeter','field_type'=>'number','is_required'=>1,'is_visible'=>1,
        'validation_rules'=>['min'=>1]]];
    $product=$sales->saveProduct(array_replace($base,['name'=>'Nettvare','visibility'=>'online','stock_quantity'=>20,'form_fields'=>$fields]))['product'];
    $writer=new SalesOnlineOrderIntake($setup,'a');
    $purchase=['source_reference'=>'checkout-fixture-001','fulfillment_type'=>'ship',
        'customer'=>['first_name'=>'Test','last_name'=>'Kunde','email'=>'customer@example.test','phone'=>'40000000',
            'address_street'=>'Testveien 1','address_zip'=>'0001','address_city'=>'Oslo'],
        'items'=>[['product_id'=>$product['id'],'quantity'=>2,'form_data'=>['area'=>'120']]]];
    $adminSession=$_SESSION;$_SESSION=[];
    try{$created=$writer->receive($purchase);}finally{$_SESSION=$adminSession;}
    $id=$created['order_id'];
    $view=$sales->orderView($id);
    salesAssert($view['channel']==='online' && $view['payment_status']==='pending' && $view['can_ship'],'New web order retains unpaid status independently of manual shipment');
    salesAssert($view['customer']['name']==='Test Kunde' && $view['customer']['address_street']==='Testveien 1' && $view['customer']['email']==='customer@example.test','Order preserves full checkout customer snapshot');
    salesAssert($view['items'][0]['form_answers'][0]['label']==='Kvadratmeter' && $view['items'][0]['form_answers'][0]['value']==='120','Online item preserves readable custom answers');
    $listed=array_values(array_filter($sales->orders(),static fn($o)=>$o['id']===$id));
    salesAssert(count($listed)===1 && $listed[0]['channel']==='online' && $listed[0]['payment_status']==='pending','Unpaid online order is visible in same sales order list');
    $q=$setup->prepare('SELECT stock_quantity FROM sales_products WHERE id=?');$q->execute([$product['id']]);
    salesAssert((int)$q->fetchColumn()===18,'Web order reserves stock once');
    $again=$writer->receive($purchase);
    $q->execute([$product['id']]);salesAssert($again['order_id']===$id && $again['reused'] && (int)$q->fetchColumn()===18,'Repeated checkout cannot duplicate order or stock deduction');
    $changed=$purchase;$changed['items'][0]['quantity']=1;
    salesReject(fn()=>$writer->receive($changed),'Same checkout reference with changed payload rejected');
    salesReject(fn()=>$writer->receive($purchase+['payment_status'=>'paid']),'Client cannot claim payment was successful');
    $unpaidSent=$sales->shipOnlineOrder(['order_id'=>$id,'expected_revision'=>$view['shipping_revision'],'tracking_number'=>'UNPAID'])['order'];
    salesAssert($unpaidSent['fulfillment_status']==='shipped' && $unpaidSent['payment_status']==='pending','Manual shipment of unpaid order never fabricates successful payment');
    $fresh=entityFormLoad($db,'a','sales_product',$product['id']);
    $fresh['fields'][0]['field_label']='Nytt feltnavn';
    entityFormSave($db,'a','sales_product',$product['id'],$fresh['fields'],entityFormRevision(entityFormLoad($db,'a','sales_product',$product['id'])));
    salesAssert($sales->orderView($id)['items'][0]['form_answers'][0]['label']==='Kvadratmeter','Historical online answer label survives later field editing');
    // Simulate the separate customer project's VERIFIED provider callback, not a browser flag.
    $setup->prepare("UPDATE unified_ledger SET payment_status='completed',payment_method='vipps',transaction_type='income' WHERE company_id='a' AND order_id=?")->execute([$id]);
    $setup->prepare("UPDATE sales_orders SET status='paid' WHERE company_id='a' AND id=?")->execute([$id]);
    $paid=$sales->orderView($id);
    salesAssert($paid['payment_status']==='paid' && $paid['can_ship'],'Verified payment makes online order shippable');
    salesReject(fn()=>$sales->shipOnlineOrder(['order_id'=>$id,'expected_revision'=>$view['shipping_revision']]),'Payment changes invalidate stale shipping revisions');
    $shipped=$sales->shipOnlineOrder(['order_id'=>$id,'expected_revision'=>$paid['shipping_revision'],'tracking_number'=>'TEST123456'])['order'];
    salesAssert($shipped['fulfillment_status']==='shipped' && $shipped['tracking_number']==='TEST123456' && $shipped['shipped_at'] && $shipped['shipped_by'],'Shipping persists tracking, timestamp and operator');
    $repeated=$sales->shipOnlineOrder(['order_id'=>$id,'expected_revision'=>$paid['shipping_revision'],'tracking_number'=>'TEST123456'])['order'];
    salesAssert($repeated['shipping_revision']===$shipped['shipping_revision'],'Retrying identical shipment is idempotent');
    salesReject(fn()=>$sales->shipOnlineOrder(['order_id'=>$id,'expected_revision'=>$paid['shipping_revision'],'tracking_number'=>'DIFFERENT']),'Stale tracking changes rejected');
    $updated=$sales->shipOnlineOrder(['order_id'=>$id,'expected_revision'=>$shipped['shipping_revision'],'tracking_number'=>''])['order'];
    salesAssert($updated['tracking_number']==='' && $updated['shipped_at']===$shipped['shipped_at'],'Tracking is optional and editable without changing original sent time');
    global $port;
    $http=static function(string $action,?array $data=null,string $company='a')use($port): array {
        $c=curl_init('http://127.0.0.1:'.$port.'/sales.php?action='.$action);
        curl_setopt_array($c,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_TIMEOUT=>10,
            CURLOPT_COOKIE=>'PHPSESSID=salesfixture-e2e-'.$company.'-online']);
        if($data!==null)curl_setopt_array($c,[CURLOPT_POST=>true,CURLOPT_HTTPHEADER=>['Content-Type: application/json'],CURLOPT_POSTFIELDS=>json_encode($data)]);
        $body=curl_exec($c);$status=curl_getinfo($c,CURLINFO_HTTP_CODE);curl_close($c);
        return [$status,json_decode((string)$body,true,32,JSON_THROW_ON_ERROR)];
    };
    [$code,$response]=$http('order&order_id='.rawurlencode($id));
    salesAssert($code===200 && $response['order']['customer']['email']==='customer@example.test','Order API returns scoped customer snapshot and detail');
    [$code]=$http('online_order_ship',['order_id'=>$id,'expected_revision'=>$updated['shipping_revision']]);
    salesAssert($code===403,'Shipping API requires CSRF');
    [$code]=$http('online_order_ship');
    salesAssert($code>=400,'Shipping API rejects GET writes');
    [$code]=$http('online_order_ship',['csrf_token'=>'fixture-token','order_id'=>$id,'expected_revision'=>$updated['shipping_revision']],'b');
    salesAssert($code===404,'Shipping API rejects foreign tenant order');
    [$code,$response]=$http('online_order_ship',['csrf_token'=>'fixture-token','order_id'=>$id,'expected_revision'=>$updated['shipping_revision'],'tracking_number'=>'HTTP-TRACK']);
    salesAssert($code===200 && $response['order']['tracking_number']==='HTTP-TRACK' && $response['order']['payment_status']==='paid','Shipping API saves tracking without modifying payment');
    $_SESSION=['company_id'=>'b','tenant_admin_id'=>'admin-b'];
    $other=new SalesService($db,'b','admin-b','foreign-online-orders');
    salesReject(fn()=>$other->orderView($id),'Foreign company cannot read full online customer data');
    salesReject(fn()=>$other->shipOnlineOrder(['order_id'=>$id,'expected_revision'=>$updated['shipping_revision']]),'Foreign company cannot ship order');
    $_SESSION=['company_id'=>'a','tenant_admin_id'=>'admin'];
    $bad=$purchase;$bad['source_reference']='checkout-fixture-invalid';$bad['items'][0]['form_data']=['area'=>'bad'];
    salesReject(fn()=>$writer->receive($bad),'Invalid custom answer rejects whole checkout');
    $q->execute([$product['id']]);salesAssert((int)$q->fetchColumn()===18,'Invalid checkout leaves stock unchanged');
    $bad=$purchase;$bad['source_reference']='checkout-fixture-stock';$bad['items'][0]['quantity']=100;
    salesReject(fn()=>$writer->receive($bad),'Overselling rejects whole checkout');
    $q->execute([$product['id']]);salesAssert((int)$q->fetchColumn()===18,'Failed stock reservation rolls back order');
    $setup->prepare("UPDATE unified_ledger SET status='cancelled' WHERE order_id=?")->execute([$id]);
    salesAssert($sales->orderView($id)['payment_status']==='unknown','Inactive ledger cannot authorize shipping');
    $unsettled=$sales->orderView($id);
    salesAssert($unsettled['warning'] && $unsettled['can_ship'],'Unsettled payment remains a visible warning, independent of manual fulfillment');
    $multi=$purchase;$multi['source_reference']='checkout-fixture-multiple';
    $multi['items']=[
        ['product_id'=>$product['id'],'quantity'=>1,'form_data'=>['area'=>'120']],
        ['product_id'=>$product['id'],'quantity'=>1,'form_data'=>['area'=>'80']],
    ];
    $multiId=$writer->receive($multi)['order_id'];$multiView=$sales->orderView($multiId);
    $values=array_map(static fn($item)=>$item['form_answers'][0]['value'],$multiView['items']);sort($values,SORT_STRING);
    salesAssert($values===['120','80'],'Different customizations of same product retain their own line answers');
    $setup->prepare("UPDATE sales_orders SET status='paid' WHERE id=?")->execute([$multiId]);
    $setup->prepare("UPDATE unified_ledger SET payment_status='completed',selling_price=selling_price+1 WHERE order_id=?")->execute([$multiId]);
    salesAssert($sales->orderView($multiId)['payment_status']==='unknown','Ledger amount mismatch is never presented as paid');
    $setup->prepare("UPDATE unified_ledger SET selling_price=selling_price-1 WHERE order_id=?")->execute([$multiId]);
    // An existing order without checkout snapshots must still be readable and shippable.
    $setup->exec("CREATE TABLE IF NOT EXISTS tenant_customers(id CHAR(36) PRIMARY KEY,company_id CHAR(36),first_name VARCHAR(255),last_name VARCHAR(255),
        email VARCHAR(255),phone VARCHAR(50),company_name VARCHAR(255),address_street VARCHAR(255),address_zip VARCHAR(32),address_city VARCHAR(255),address_country VARCHAR(100))");
    $setup->exec("CREATE TABLE IF NOT EXISTS tenant_customer_contacts(id CHAR(36) PRIMARY KEY,company_id CHAR(36),customer_id CHAR(36),contact_type VARCHAR(20),
        contact_value VARCHAR(255),is_primary INT,created_at DATETIME,updated_at DATETIME)");
    $setup->exec("INSERT INTO tenant_customers VALUES('web-customer','a','Profil','Kunde','old@example.test','40000000',NULL,'Profilveien 2','0001','Oslo','NO')");
    $setup->exec("INSERT INTO tenant_customer_contacts VALUES('primary-email','a','web-customer','email','primary@example.test',1,NOW(),NOW())");
    $setup->prepare('DELETE FROM sales_online_order_details WHERE order_id=?')->execute([$multiId]);
    $setup->prepare("UPDATE sales_orders SET customer_id='web-customer' WHERE id=?")->execute([$multiId]);
    $legacy=$sales->orderView($multiId);
    salesAssert($legacy['customer_source']==='profile' && $legacy['customer']['email']==='primary@example.test','Historical online order uses current primary contact, clearly identified as profile data');
    $legacySent=$sales->shipOnlineOrder(['order_id'=>$multiId,'expected_revision'=>$legacy['shipping_revision']])['order'];
    salesAssert($legacySent['fulfillment_status']==='shipped' && $legacySent['customer_source']==='profile','First shipment of historical order saves origin honestly and supports optional tracking');
    $free=$sales->saveProduct(array_replace($base,['name'=>'Gratis nettvare','selling_price'=>'0.00','visibility'=>'online','stock_quantity'=>1,'form_fields'=>[]]))['product'];
    $freePurchase=$purchase;$freePurchase['source_reference']='checkout-fixture-free';
    $freePurchase['items']=[['product_id'=>$free['id'],'quantity'=>1]];
    $freeId=$writer->receive($freePurchase)['order_id'];
    salesAssert($sales->orderView($freeId)['payment_status']==='paid','Real zero-amount order needs no fabricated payment');
    echo "Online orders: intake, answers, customer snapshots, unpaid list, payment safety, shipping, idempotency and tenant isolation passed\n";
}
