<?php
function salesProductImageCases(SalesService $sales,PDO $db,array $base): void {
    $p=$sales->saveProduct(array_replace($base,['name'=>'Bildeprodukt','visibility'=>'both','stock_quantity'=>0,
        'images'=>[
            ['image_url'=>'https://example.test/front.webp','alt_text'=>'Foran','is_primary'=>1],
            ['image_url'=>'https://example.test/back.webp','alt_text'=>'Bak','is_primary'=>0]
        ]]))['product'];
    salesAssert(count($p['images'])===2 && $p['img_product']==='https://example.test/front.webp','Gallery and primary saved without payment setup');
    $listed=array_values(array_filter($sales->productList()['products'],static fn($row)=>$row['id']===$p['id']))[0];
    salesAssert($listed['revision']===$p['revision'] && $listed['images'][1]['alt_text']==='Bak','Listed product revision matches editor revision and gallery reloads');
    foreach(['kiosk','online','both'] as $channel) {
        $p=$sales->saveProduct(['id'=>$p['id'],'expected_revision'=>$p['revision'],'visibility'=>$channel])['product'];
        salesAssert($p['visibility']===$channel && count($p['images'])===2,'Changing sales channel preserves all images: '.$channel);
    }
    $before=$p['revision'];
    $p=$sales->saveProduct(['id'=>$p['id'],'expected_revision'=>$p['revision']])['product'];
    salesAssert($p['revision']===$before,'Unchanged product save preserves revision');
    $oldRevision=$p['revision'];$oldImages=$p['images'];
    $images=array_reverse($p['images']);$images[0]['is_primary']=1;$images[1]['is_primary']=0;
    $p=$sales->saveProduct(['id'=>$p['id'],'expected_revision'=>$p['revision'],'images'=>$images])['product'];
    salesAssert($p['img_product']==='https://example.test/back.webp' && $p['images'][0]['sort_order']==0,'Reordered primary image mirrors legacy img_product');
    salesAssert($p['images'][0]['id']===$oldImages[1]['id'],'Reordering preserves image identity');
    salesReject(fn()=>$sales->saveProduct(['id'=>$p['id'],'expected_revision'=>$oldRevision,'images'=>[]]),'Stale image edits rejected');
    $before=$p['revision'];
    $p=$sales->saveProduct(['id'=>$p['id'],'expected_revision'=>$p['revision'],'images'=>$p['images']])['product'];
    salesAssert($p['revision']===$before,'Saving unchanged gallery is a no-op');
    foreach([
        [['image_url'=>'javascript:alert(1)']],
        [['image_url'=>'https://example.test/a'],['image_url'=>'https://example.test/a']],
        [['image_url'=>'https://example.test/a','alt_text'=>str_repeat('a',256)]],
        [['image_url'=>'https://example.test/a','is_primary'=>1],['image_url'=>'https://example.test/b','is_primary'=>1]],
        array_map(static fn($n)=>['image_url'=>'https://example.test/'.$n],range(1,13))
    ] as $invalid) {
        salesReject(fn()=>$sales->saveProduct(['id'=>$p['id'],'expected_revision'=>$p['revision'],'name'=>'Må ikke lagres','images'=>$invalid]),'Invalid images rejected atomically');
    }
    $current=array_values(array_filter($sales->productList()['products'],static fn($row)=>$row['id']===$p['id']))[0];
    salesAssert($current['name']==='Bildeprodukt' && $current['revision']===$p['revision'],'Failed gallery saves leave product and images unchanged');
    $db->prepare("INSERT INTO sales_product_images VALUES('foreign-image',?,'b','https://example.test/foreign','Fremmed',0,1,NOW())")->execute([$p['id']]);
    $current=array_values(array_filter($sales->productList()['products'],static fn($row)=>$row['id']===$p['id']))[0];
    salesAssert(count($current['images'])===2,'Gallery reads isolate company data');
    $p=$sales->saveProduct(['id'=>$p['id'],'expected_revision'=>$p['revision'],'images'=>[$p['images'][1]]])['product'];
    salesAssert(count($p['images'])===1 && (int)$db->query("SELECT COUNT(*) FROM sales_product_images WHERE id='foreign-image'")->fetchColumn()===1,'Removing a picture cannot delete foreign company rows');
    $p=$sales->saveProduct(['id'=>$p['id'],'expected_revision'=>$p['revision'],'img_product'=>'/assets/legacy.webp'])['product'];
    salesAssert($p['img_product']==='/assets/legacy.webp','Older single image editor remains compatible');
    $p=$sales->saveProduct(['id'=>$p['id'],'expected_revision'=>$p['revision'],'images'=>[]])['product'];
    salesAssert($p['images']===[] && $p['img_product']===null,'Explicitly clearing gallery also clears legacy image');
    $db->exec("DELETE FROM sales_product_images WHERE id='foreign-image'");
    echo "Product galleries: channels, primary, ordering, removal, revisions, rollback and tenant isolation passed\n";
}
