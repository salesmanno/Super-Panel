<?php
declare(strict_types=1);
require_once __DIR__.'/../includes/preview_content.php';
function contentExpect(bool $condition,string $message):void {if(!$condition)throw new RuntimeException($message);}
$text="sudo rm -rf /; '); DROP TABLE example; --\nDette er bare tekst.";
contentExpect(previewContentValues(['kind'=>'about','values'=>['about_us'=>$text,'company_id'=>'other']])===['about_us'=>$text],'Field text must remain data and unknown keys must be excluded');
contentExpect(previewContentValues(['kind'=>'about','values'=>['about_us'=>'']])===['about_us'=>''],'Clearing text must work');
$address=['address_street'=>'  Gate 1  ','address_zip'=>' 0123 ','address_city'=>' Oslo ','address_country'=>' Norge '];
contentExpect(previewContentValues(['kind'=>'address','values'=>$address])===array_map('trim',$address),'Address normalization failed');
contentExpect(previewContentValues(['kind'=>'address','values'=>[...$address,'address_state'=>' Vestland ','contact_address'=>' Egen gate ']])===array_map('trim',[...$address,'address_state'=>' Vestland ','contact_address'=>' Egen gate ']),'Explicit address override validation failed');
$effective=previewContentProjection(['about_us'=>'Firma'],['about_us_content'=>'Nettside'],['contact_address'=>'Kartadresse']);
contentExpect($effective['values']['about_us']==='Nettside'&&$effective['sources']['about']==='website'&&$effective['sources']['address']==='website','Public source priority failed');
$fallback=previewContentProjection(['about_us'=>'Firma'],['about_us_content'=>'  '],null);
contentExpect($fallback['values']['about_us']==='Firma'&&$fallback['sources']['about']==='company'&&!$fallback['sources']['has_website_general'],'Empty source must fall back');
foreach([
    [],
    ['kind'=>'company','values'=>[]],
    ['kind'=>['about'],'values'=>[]],
    ['kind'=>'about','values'=>['about_us'=>[]]],
    ['kind'=>'about','values'=>['about_us'=>str_repeat('ø',60001)]],
    ['kind'=>'address','values'=>['address_street'=>'Only one field']],
    ['kind'=>'address','values'=>array_replace($address,['address_zip'=>str_repeat('1',21)])],
] as $input){
    try{previewContentValues($input);throw new RuntimeException('Invalid content accepted');}
    catch(InvalidArgumentException $expected){}
}
echo "Preview content validation passed.\n";
