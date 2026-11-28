<?php
declare(strict_types=1);

/** Fresh database permissions, never client-supplied modules or tenant ids. */
function portalModuleKeys(PDO $db, string $company): array {
    $admin = (string)($_SESSION['tenant_admin_id'] ?? '');
    if ($admin === '' || $company === '' || $company !== (string)($_SESSION['company_id'] ?? '')) {
        throw new DomainException('Logg inn i riktig bedrift.');
    }
    $q = $db->prepare('SELECT DISTINCT sm.module_key FROM system_modules sm
        JOIN tenant_admin_modules am ON am.module_id=sm.id
        JOIN tenant_admins a ON a.id=am.tenant_admin_id
        JOIN tenant_companies c ON c.id=a.company_id AND c.is_active=1
        JOIN tenant_company_modules cm ON cm.module_id=sm.id AND cm.company_id=a.company_id
        WHERE a.id=? AND a.company_id=? AND a.is_active=1 AND sm.is_active=1 AND cm.is_active=1');
    $q->execute([$admin, $company]);
    return array_column($q->fetchAll(PDO::FETCH_ASSOC), 'module_key');
}

function portalRequireEmailAccess(array $keys, bool $events = false): void {
    if (!array_intersect(['email','webmail'], $keys) || ($events && !in_array('events', $keys, true))) {
        throw new DomainException($events ? 'Du trenger tilgang til både E-post og Arrangementer.' : 'Du har ikke tilgang til E-post.');
    }
}
