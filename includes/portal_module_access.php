<?php
declare(strict_types=1);

/** Fresh database permissions, never client-supplied modules or tenant ids. */
function portalModuleKeys(PDO $db, string $company): array {
    $admin = (string)($_SESSION['tenant_admin_id'] ?? '');
    if ($admin === '' || $company === '' || $company !== (string)($_SESSION['company_id'] ?? '')) {
        throw new DomainException('Logg inn i riktig bedrift.');
    }
    require_once __DIR__.'/effective_modules.php';
    $q=$db->prepare('SELECT id FROM tenant_admins WHERE id=? AND company_id=? AND is_active=1');
    $q->execute([$admin,$company]);
    if (!$q->fetchColumn()) throw new DomainException('Logg inn i riktig bedrift.');
    return array_column(tenantEffectiveModules($db,$admin),'module_key');
}

function portalRequireEmailAccess(array $keys, bool $events = false): void {
    if (!array_intersect(['email','webmail'], $keys) || ($events && !in_array('events', $keys, true))) {
        throw new DomainException($events ? 'Du trenger tilgang til både E-post og Arrangementer.' : 'Du har ikke tilgang til E-post.');
    }
}
