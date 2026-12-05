<?php
declare(strict_types=1);
// Render trusted local PHP fragments with synthetic context; no database/auth.
$dashboard = file_get_contents(__DIR__.'/../pages/company_dashboard.php');
$start = strpos($dashboard, '<!-- Membership subtabs -->');
$end = strpos($dashboard, '</ul>', $start);
if ($start === false || $end === false) throw new RuntimeException('Membership navigation missing');
$navigation = substr($dashboard, $start, $end + 5 - $start);
foreach (['expwebpreview', 'legacy', 'wpreview'] as $portalMode) {
    ob_start();
    eval('?>'.$navigation);
    $rendered = ob_get_clean();
    $hasBenefits = str_contains($rendered, 'href="#membership-benefits"');
    if ($hasBenefits !== ($portalMode !== 'expwebpreview')) {
        throw new RuntimeException('Incorrect benefits navigation for '.$portalMode);
    }
    foreach (['membership-plans','membership-members'] as $target) {
        if (!str_contains($rendered, 'href="#'.$target.'"')) throw new RuntimeException('Lost '.$target);
    }
}
$_SESSION = ['company_id'=>'fixture'];
foreach (['expwebpreview','legacy'] as $portalMode) {
    ob_start();
    include __DIR__.'/../modules/membership_content.php';
    $rendered = ob_get_clean();
    if (str_contains($rendered, 'id="membership-benefits"') !== ($portalMode === 'legacy')) {
        throw new RuntimeException('Incorrect benefits panel for '.$portalMode);
    }
}
$preview = file_get_contents(__DIR__.'/../includes/portal_website_preview.php');
if (!preg_match('~<\?php if \(empty\(\$previewData\[\'experimental\'\]\).*?<\?php endif; \?>~s', $preview, $island)) {
    throw new RuntimeException('Mode-scoped island control missing');
}
$previewKeys = ['membership'];
foreach ([true,false] as $experimental) {
    $previewData = ['experimental'=>$experimental];
    ob_start();eval('?>'.$island[0]);$rendered=ob_get_clean();
    if (str_contains($rendered,'data-pwp-mode="benefits"') === $experimental) {
        throw new RuntimeException('Incorrect benefits island control');
    }
}
echo "Membership benefits excluded from expwebpreview only; legacy/wpreview navigation retained.\n";
