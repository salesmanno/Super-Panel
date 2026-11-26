<?php
declare(strict_types=1);
require_once __DIR__.'/../includes/expwebpreview.php';
require_once __DIR__.'/../docs/expwebpreview-customer/bootstrap.php';
$checks=0;
function expCheck(bool $ok,string $message): void {
    global $checks;
    if (!$ok) throw new RuntimeException($message);
    $checks++;
}
function expReject(callable $fn,string $message): void {
    try { $fn(); } catch (Throwable $e) { expCheck(true,$message); return; }
    throw new RuntimeException($message);
}
expCheck(expPreviewOrigin('bergsoy')==='https://bergsoy.salesman.no','valid tenant origin');
expCheck(expPreviewOrigin('UPPER')==='https://upper.salesman.no','normalize tenant hostname');
foreach (['','../super','www','super','api','x.salesman.no','user@host','x/evil','a:b'] as $slug) {
    expReject(fn()=>expPreviewOrigin($slug),'reject unsafe origin');
}
expReject(fn()=>expPreviewGrantPath('../../outside'),'reject arbitrary grant path');
$token=expPreviewIssue(['company_id'=>'fixture','expires_at'=>time()+60]);
expCheck(strlen($token)===64,'cryptographic opaque token');
expCheck(expPreviewRead($token)['company_id']==='fixture','grant roundtrip');
expCheck((fileperms(expPreviewGrantPath($token))&0077)===0,'private grant permissions');
expCheck(!str_contains(expPreviewGrantPath($token),$token),'raw token absent from filename');
unlink(expPreviewGrantPath($token));
expReject(fn()=>expPreviewRead($token),'revoked grant rejected');
$expired=expPreviewIssue(['expires_at'=>time()-1]);
expReject(fn()=>expPreviewRead($expired),'expired grant rejected');
expCheck(!is_file(expPreviewGrantPath($expired)),'expired grant removed');
expCheck(expCustomerIsPreview()===false,'ordinary visit needs no preview config or network');
expCheck(expCustomerRequested()===false,'ordinary visit unmarked');
echo "Expwebpreview helpers passed ($checks checks).\n";
