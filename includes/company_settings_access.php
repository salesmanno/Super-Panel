<?php
declare(strict_types=1);

require_once __DIR__.'/effective_modules.php';
/** Company and website administration cannot be delegated to ordinary employees. */
function companySettingsRequireAccess(PDO $db, string $company): void
{
    tenantRequireCompanyManager($db,$company);
}
