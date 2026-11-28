<?php
declare(strict_types=1);

/** One source of truth for linked employees, supervisors and independent accounts. */
function tenantEffectiveModules(PDO $db, string $admin): array {
    $q=$db->prepare("SELECT DISTINCT sm.*
        FROM tenant_admins a
        JOIN tenant_companies c ON c.id=a.company_id AND c.is_active=1
        JOIN system_modules sm ON sm.is_active=1
        LEFT JOIN tenant_company_modules cm ON cm.company_id=a.company_id AND cm.module_id=sm.id
        LEFT JOIN tenant_admin_modules am ON am.tenant_admin_id=a.id AND am.module_id=sm.id
        WHERE a.id=? AND a.is_active=1 AND (
            ((a.tenant_staff_id IS NULL OR a.tenant_staff_id='') AND am.module_id IS NOT NULL)
            OR (a.tenant_staff_id IS NOT NULL AND a.tenant_staff_id<>'' AND cm.is_active=1
                AND (a.tenant_supervisor=1 OR am.module_id IS NOT NULL)))
        ORDER BY sm.name");
    $q->execute([$admin]);
    return $q->fetchAll(PDO::FETCH_ASSOC);
}

function tenantCompanyManagerAllowed(PDO $db,string $company): bool {
    if ($company==='' || $company!==(string)($_SESSION['company_id']??'')) return false;
    $admin=(string)($_SESSION['tenant_admin_id']??'');
    $q=$db->prepare('SELECT tenant_staff_id,tenant_supervisor FROM tenant_admins
        WHERE id=? AND company_id=? AND is_active=1');
    $q->execute([$admin,$company]);
    $account=$q->fetch(PDO::FETCH_ASSOC);
    if (!$account || (!empty($account['tenant_staff_id']) && (int)$account['tenant_supervisor']!==1)) return false;
    $keys=array_column(tenantEffectiveModules($db,$admin),'module_key');
    // The installed module keys are Website (company) and Ditt Nettsted.
    return in_array('website',$keys,true) && in_array('ditt_nettsted',$keys,true);
}

function tenantRequireCompanyManager(PDO $db,string $company): void {
    if (!tenantCompanyManagerAllowed($db,$company)) {
        throw new DomainException('Du trenger firmaveiledertilgang og modulene Website og Ditt Nettsted.');
    }
}
