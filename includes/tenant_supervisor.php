<?php
declare(strict_types=1);
require_once __DIR__.'/effective_modules.php';

/** Read the current flag, never trust an old session role or a posted company ID. */
function tenantIsSupervisor(PDO $db, string $company, bool $lock = false): bool {
    if ($company === '' || $company !== (string) ($_SESSION['company_id'] ?? '')
        || empty($_SESSION['tenant_admin_id'])) return false;
    $q = $db->prepare('SELECT ta.tenant_supervisor FROM tenant_admins ta
        JOIN tenant_companies c ON c.id = ta.company_id AND c.is_active = 1
        WHERE ta.id = ? AND ta.company_id = ? AND ta.is_active = 1' . ($lock ? ' FOR UPDATE' : ''));
    $q->execute([(string) $_SESSION['tenant_admin_id'], $company]);
    return (int) $q->fetchColumn() === 1;
}

function tenantRequireSupervisor(PDO $db, string $company, bool $lock = false): void {
    if (!tenantIsSupervisor($db, $company, $lock)) {
        throw new DomainException('Kun firmaveileder kan administrere firmabrukere.');
    }
}

function tenantStaffDisplayName(array $staff): string {
    return trim((string) ($staff['name'] ?? ''))
        ?: trim(($staff['first_name'] ?? '') . ' ' . ($staff['last_name'] ?? ''));
}

function tenantManagedUsers(PDO $db, string $company): array {
    tenantRequireCompanyManager($db, $company);
    // SELECT staff.* supports both deployed staff-name variants; return only the allowlist below.
    $q = $db->prepare('SELECT ts.*, ta.id AS admin_id, ta.username, ta.is_active AS account_active,ta.tenant_supervisor AS account_supervisor
        FROM tenant_admins ta JOIN tenant_staff ts
        ON ts.id = ta.tenant_staff_id AND ts.company_id = ta.company_id
        WHERE ta.company_id = ? ORDER BY ta.username');
    $q->execute([$company]);
    $users = [];
    $grants = $db->prepare('SELECT module_id FROM tenant_admin_modules WHERE tenant_admin_id = ?');
    foreach ($q->fetchAll(PDO::FETCH_ASSOC) as $row) {
        $grants->execute([$row['admin_id']]);
        $users[] = [
            'id' => (string) $row['admin_id'], 'staff_id' => (string)$row['id'],
            'name' => tenantStaffDisplayName($row) ?: $row['username'],
            'username' => $row['username'], 'is_active' => (bool) $row['account_active'],
            'is_supervisor' => (int)$row['account_supervisor']===1,
            'modules' => array_map('strval', $grants->fetchAll(PDO::FETCH_COLUMN)),
        ];
    }
    $q = $db->prepare("SELECT DISTINCT sm.id, sm.name,sm.module_key FROM system_modules sm
        JOIN tenant_company_modules cm ON cm.module_id = sm.id
        WHERE cm.company_id = ? AND cm.is_active = 1 AND sm.is_active = 1
        AND sm.module_key NOT IN ('website','ditt_nettsted') ORDER BY sm.name");
    $q->execute([$company]);
    $own=array_column(tenantEffectiveModules($db,(string)$_SESSION['tenant_admin_id']),'id');
    $modules=array_values(array_filter($q->fetchAll(PDO::FETCH_ASSOC),fn($module)=>in_array($module['id'],$own,true)));
    return ['users' => $users, 'modules' => $modules];
}

function tenantChangeManagedUser(PDO $db, string $company, array $data): void {
    $id = $data['user_id'] ?? '';
    $action = $data['action'] ?? '';
    if (!is_string($id) || $id === '' || strlen($id) > 36
        || !in_array($action, ['grant', 'revoke', 'password'], true)) {
        throw new InvalidArgumentException('Ugyldig bruker eller handling.');
    }
    if ($action === 'password') {
        $password = $data['password'] ?? null;
        if (!is_string($password) || mb_strlen($password) < 12 || strlen($password) > 72) {
            throw new InvalidArgumentException('Passordet må ha minst 12 tegn og maksimalt 72 byte.');
        }
        $hash = password_hash($password, PASSWORD_DEFAULT);
    } else {
        $module = $data['module_id'] ?? '';
        if (!is_string($module) || $module === '' || strlen($module) > 36) {
            throw new InvalidArgumentException('Ugyldig modul.');
        }
    }
    $db->beginTransaction();
    try {
        $db->prepare('SELECT id FROM tenant_admins WHERE id=? AND company_id=? FOR UPDATE')
            ->execute([(string)$_SESSION['tenant_admin_id'],$company]);
        tenantRequireCompanyManager($db,$company);
        // Serialize all delegate changes for this company, including changes for different users.
        $db->prepare('SELECT id FROM tenant_companies WHERE id = ? FOR UPDATE')->execute([$company]);
        $q = $db->prepare('SELECT ta.id, ta.username,ta.tenant_supervisor FROM tenant_admins ta JOIN tenant_staff ts
            ON ts.id = ta.tenant_staff_id AND ts.company_id = ta.company_id
            WHERE ta.id = ? AND ta.company_id = ? FOR UPDATE');
        $q->execute([$id, $company]);
        $target = $q->fetch(PDO::FETCH_ASSOC);
        if (!$target) throw new DomainException('Brukeren må være knyttet til en ansatt i denne bedriften.');
        $changed = false;
        if ($action === 'password') {
            $db->prepare('UPDATE tenant_admins SET password_hash = ? WHERE id = ? AND company_id = ?')
                ->execute([$hash, $id, $company]);
            $changed = true;
            // Revoke old sessions, but retain this verified supervisor's current session when resetting self.
            $db->prepare('UPDATE tenant_admin_sessions SET is_active = 0, logout_at = NOW()
                WHERE tenant_admin_id = ? AND is_active = 1 AND session_id <> ?')
                ->execute([$id, $id === (string) $_SESSION['tenant_admin_id'] ? session_id() : '']);
        } else {
            if ((int)$target['tenant_supervisor']===1) throw new DomainException('Firmaveiledere har automatisk alle bedriftens aktive moduler.');
            $q = $db->prepare('SELECT sm.id,sm.module_key FROM system_modules sm JOIN tenant_company_modules cm
                ON cm.module_id = sm.id WHERE cm.company_id = ? AND sm.id = ?
                AND sm.is_active = 1 AND cm.is_active = 1 LOCK IN SHARE MODE');
            $q->execute([$company, $module]);
            $available=$q->fetch(PDO::FETCH_ASSOC);
            if (!$available) throw new DomainException('Modulen er ikke aktivert for bedriften.');
            $own=array_map('strval',array_column(tenantEffectiveModules($db,(string)$_SESSION['tenant_admin_id']),'id'));
            if (!in_array($module,$own,true)) throw new DomainException('Du kan ikke tildele tilganger du ikke selv har.');
            if ($action==='grant' && in_array($available['module_key'],['website','ditt_nettsted'],true)) {
                throw new DomainException('Firma- og nettstedsadministrasjon kan ikke delegeres.');
            }
            if ($action === 'revoke') {
                $delete = $db->prepare('DELETE FROM tenant_admin_modules WHERE tenant_admin_id = ? AND module_id = ?');
                $delete->execute([$id, $module]);
                $changed = $delete->rowCount() > 0;
            } else {
                $q = $db->prepare('SELECT module_id FROM tenant_admin_modules
                    WHERE tenant_admin_id = ? AND module_id = ? FOR UPDATE');
                $q->execute([$id, $module]);
                if (!$q->fetchColumn()) {
                    // Existing schema uses UUID defaults and presence-based per-user grants.
                    $db->prepare('INSERT INTO tenant_admin_modules
                        (tenant_admin_id, module_id, granted_by, granted_at) VALUES (?, ?, ?, NOW())')
                        ->execute([$id, $module, (string) $_SESSION['tenant_admin_id']]);
                    $changed = true;
                }
            }
            // Verify the stored state instead of reporting success on an unconfirmed write.
            $q=$db->prepare('SELECT module_id FROM tenant_admin_modules WHERE tenant_admin_id=? AND module_id=?');
            $q->execute([$id,$module]);
            if ((bool)$q->fetchColumn() !== ($action==='grant')) throw new RuntimeException('Modultilgangen kunne ikke bekreftes.');
        }
        if ($changed) {
            require_once __DIR__ . '/tenant_audit.php';
            tenantAuditRecord($db, $company, 'company', 'update', 'tenant_admins', $id,
                (string) $target['username'], [], ['operation' => $action, 'module_id' => $module ?? null],
                'success', [], tenantAuditActor($db, $company),
                $action === 'password' ? ['password_hash'] : []);
        }
        $db->commit();
    } catch (Throwable $e) {
        if ($db->inTransaction()) $db->rollBack();
        throw $e;
    }
}
