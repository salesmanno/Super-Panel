<?php
declare(strict_types=1);
require_once __DIR__.'/../includes/company_settings_access.php';
require __DIR__.'/effective_modules_test.php';
$_SESSION=['tenant_admin_id'=>'independent','company_id'=>'a'];
companySettingsRequireAccess($db,'a');
$_SESSION=['tenant_admin_id'=>'person','company_id'=>'a'];
try {
    companySettingsRequireAccess($db,'a');
    throw new RuntimeException('Ordinary employee allowed company settings');
} catch (DomainException $expected) {}
echo "Company settings uses effective supervisor and independent-account policy.\n";
