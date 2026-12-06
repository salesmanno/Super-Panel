<?php
declare(strict_types=1);
function portalServiceCatalogueCases(PDO $setup,string $root,string $serverDir,string $bootstrap): void {
    $add = static function(string $table,string $column,string $type) use ($setup): void {
        if (!$setup->query("SHOW COLUMNS FROM {$table} LIKE '{$column}'")->fetch()) {
            $setup->exec("ALTER TABLE {$table} ADD {$column} {$type}");
        }
    };
    foreach (['created_at'=>'DATETIME','updated_at'=>'DATETIME'] as $column=>$type) $add('output_products',$column,$type);
    $add('tenant_admins','tenant_supervisor','INT DEFAULT 0');
    $add('system_modules','name','VARCHAR(100)');
    $setup->exec('CREATE TABLE IF NOT EXISTS tenant_company_modules(company_id CHAR(36),module_id CHAR(36),is_active INT)');
    foreach (['is_active'=>'INT DEFAULT 1','start_date'=>'DATE','end_date'=>'DATE','end_time'=>'TIME','created_at'=>'DATETIME'] as $column=>$type) $add('events_eventdata',$column,$type);
    foreach (['for_sale'=>'INT DEFAULT 1','created_at'=>'DATETIME'] as $column=>$type) $add('membership_plans',$column,$type);
    $setup->exec("CREATE TABLE IF NOT EXISTS sales_products(id CHAR(36) PRIMARY KEY,company_id CHAR(36),name VARCHAR(255),
        visibility VARCHAR(20),stock_quantity INT,is_active INT DEFAULT 1,created_at DATETIME)");
    // Independent authenticated actor with precisely delegated modules.
    $setup->exec("INSERT INTO tenant_admins(id,company_id,tenant_staff_id,username,role,is_active) VALUES('catalog-admin','a',NULL,'catalogue','admin',1)");
    foreach (['events','rental','membership','sales','reservations'] as $key) {
        $id = 'cat-'.$key;
        $setup->prepare('INSERT INTO system_modules(id,module_key,is_active) VALUES(?,?,1)')->execute([$id,$key]);
        $setup->prepare('INSERT INTO tenant_admin_modules(tenant_admin_id,module_id) VALUES(?,?)')->execute(['catalog-admin',$id]);
    }
    $setup->exec("INSERT INTO events_eventdata(id,company_id,title,is_active,start_date,end_date,end_time,created_at) VALUES
        ('cat-future','a','Kommende',1,'2099-01-01','2099-01-01','20:00','2026-01-01'),
        ('cat-past','a','Utløpt',1,'2000-01-01','2000-01-01','20:00','2026-02-01'),
        ('cat-foreign','b','Annen bedrift',1,'2099-01-01','2099-01-01','20:00','2026-03-01')");
    $setup->exec("INSERT INTO sales_products(id,company_id,name,visibility,stock_quantity,is_active,created_at) VALUES
        ('cat-stock','a','På lager','both',3,1,'2026-04-01'),
        ('cat-empty','a','Utsolgt','online',0,1,'2026-05-01'),
        ('cat-kasse','a','Bare kasse','kiosk',5,1,'2026-06-01')");
    $insert=$setup->prepare('INSERT INTO output_products(id,company_id,product_id,product_type,name,is_visible,is_public,created_at) VALUES(?,?,?,?,?,0,0,?)');
    foreach ([
        ['cat-future','a','cat-future','events','Kommende','2026-01-01'],
        ['cat-past','a','cat-past','events','Utløpt','2026-02-01'],
        ['cat-foreign','b','cat-foreign','events','Annen bedrift','2026-03-01'],
        ['cat-stock','a','cat-stock','product','På lager','2026-04-01'],
        ['cat-empty','a','cat-empty','product','Utsolgt','2026-05-01'],
        ['cat-kasse','a','cat-kasse','product','Bare kasse','2026-06-01'],
        ['cat-orphan','a','missing-source','events','Mangler kilde','2026-06-01'],
        ['cat-cross','a','cat-foreign','events','Feil kildefirma','2026-06-01'],
        ['cat-unknown','a','cat-stock','unknown','Ukjent type','2026-06-01'],
    ] as $row) $insert->execute($row);
    $source=file_get_contents($root.'/api/portal_service_catalogue.php');
    $source=str_replace("'Tjenestelisten kunne ikke lastes eller lagres.'",'$e->getMessage()',$source);
    $source=str_replace('session_start();','session_start();$_SESSION["company_id"]="a";$_SESSION["tenant_admin_id"]="catalog-admin";',$source);
    $source=preg_replace("~require_once __DIR__\\s*\\.\\s*'/(?:\\.\\./)+config/database.php';~",$bootstrap,$source);
    $source=preg_replace_callback("~__DIR__\\s*\\.\\s*'/(?:\\.\\./)+includes/([^']+)'~",static fn($m)=>var_export($root.'/includes/'.$m[1],true),$source);
    file_put_contents($serverDir.'/portal_service_catalogue.php',$source);
    $get=static fn()=>formsHttp('portal_service_catalogue.php');
    $result=$get();
    formsAssert(!empty($result['success']),'Catalogue GET succeeds: '.json_encode($result));
    $items=array_column($result['items'],null,'id');
    formsAssert(isset($items['cat-stock'],$items['cat-future']),'Valid hidden services remain available');
    formsAssert(!isset($items['cat-past'],$items['cat-empty']),'Expired events and sold-out products excluded before response');
    formsAssert(!isset($items['cat-foreign'],$items['cat-kasse']),'Foreign and cash-only products excluded');
    formsAssert(!isset($items['cat-orphan'],$items['cat-cross'],$items['cat-unknown']),'Orphaned, cross-company and unknown catalogue links excluded');
    formsAssert($items['cat-stock']['can_show'] && !$items['cat-stock']['visible'],'Stocked hidden product can be shown');
    $dates=array_column($result['items'],'created_at');$sorted=$dates;rsort($sorted,SORT_STRING);
    formsAssert($dates===$sorted,'Catalogue newest first');
    $csrf=$result['csrf_token'];
    $post=static fn($id,$visible,$version,$token=null)=>formsHttp('portal_service_catalogue.php',
        ['id'=>$id,'visible'=>$visible,'version'=>$version,'csrf_token'=>$token??$csrf]);
    formsAssert(!$post('cat-past',true,'stale-version')['success'],'Expired event cannot be shown');
    formsAssert(!$post('cat-empty',true,'stale-version')['success'],'Empty stock cannot be shown');
    formsAssert(!$post('cat-stock',true,$items['cat-stock']['version'],'forged')['success'],'CSRF required');
    formsAssert(!$post('cat-foreign',true,'anything')['success'],'Foreign mutation blocked');
    $shown=$post('cat-stock',true,$items['cat-stock']['version']);
    formsAssert(!empty($shown['success']) && $shown['changed'],'Show stocked product succeeds');
    $newItems=array_column($shown['items'],null,'id');
    formsAssert($newItems['cat-stock']['visible'],'Shown product reflected in response');
    formsAssert(!$post('cat-stock',false,$items['cat-stock']['version'])['success'],'Stale state rejected');
    // Stock changes after the list loads also invalidate/reject enabling.
    $setup->exec("UPDATE sales_products SET stock_quantity=0 WHERE id='cat-stock'");
    formsAssert(!$post('cat-stock',true,$newItems['cat-stock']['version'])['success'],'Concurrent stock loss cannot be bypassed');
    $result=$get();$current=array_column($result['items'],null,'id');
    formsAssert(!isset($current['cat-stock']),'Stock loss removes the product entirely on next load');
    $setup->exec("UPDATE sales_products SET stock_quantity=3 WHERE id='cat-stock'");
    $result=$get();$current=array_column($result['items'],null,'id');
    formsAssert($post('cat-stock',false,$current['cat-stock']['version'])['success'],'Restocked valid item can be hidden');
    // Use current version after revoking just the Sales module.
    $setup->exec("DELETE FROM tenant_admin_modules WHERE tenant_admin_id='catalog-admin' AND module_id='cat-sales'");
    $result=$get();$current=array_column($result['items'],null,'id');
    formsAssert(!isset($current['cat-stock']),'Fresh module revocation removes items');
    formsAssert(!$post('cat-stock',false,$newItems['cat-stock']['version'])['success'],'Revoked module cannot mutate item');
    require_once $root.'/includes/service_visibility_rules.php';
    $now=new DateTimeImmutable('2030-01-01 18:00:00',new DateTimeZone('Europe/Oslo'));
    formsAssert(serviceVisibilityBlockReason('events',['end_date'=>'2030-01-01','end_time'=>'17:00'],$now)!==null,'Ended earlier today blocked');
    formsAssert(serviceVisibilityBlockReason('events',['end_date'=>'2030-01-01','end_time'=>'19:00'],$now)===null,'Event ending later today allowed');
    formsAssert(serviceVisibilityBlockReason('events',['start_date'=>'2030-01-01'],$now)===null,'Missing end time uses full day');
    // Generic legacy catalogue path enforces the same rules.
    require_once $root.'/includes/ProductCatalogService.php';
    $service=new ProductCatalogService($setup);
    foreach (['cat-past','cat-empty'] as $id) {
        $blocked=false;try{$service->updateProductVisibility($id,['is_visible'=>true]);}catch(DomainException $e){$blocked=true;}
        formsAssert($blocked && !$setup->inTransaction(),'Legacy visibility path enforces guards and rolls back');
    }
    echo "Portal service catalogue: listing, sorting, tenant/module access, CSRF, visibility, expiry and stock passed\n";
}
