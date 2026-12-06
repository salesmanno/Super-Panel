<?php
declare(strict_types=1);
require_once __DIR__.'/portal_module_access.php';
require_once __DIR__.'/entity_form_fields.php';
require_once __DIR__.'/portal_view_mode.php';
require_once __DIR__.'/service_visibility_rules.php';

function portalCatalogueTargets(): array {
    return [
        'events'=>['events_eventdata','event','title'],
        'rental'=>['rental_objects','rental_object','object_name'],
        'membership'=>['membership_plans','membership_plan','name'],
        'sales'=>['sales_products','sales_product','name'],
        'reservations'=>['reservation_services','reservation_service','service_name'],
    ];
}

function portalCatalogueVersion(array $catalog, array $source): string {
    $sourceKeys = ['is_active','is_available','for_sale','visibility','stock_quantity','start_date','end_date','end_time'];
    return hash('sha256', json_encode([
        $catalog['id'], $catalog['product_id'], $catalog['product_type'],
        (int)$catalog['is_visible'], (int)$catalog['is_public'],
        array_intersect_key($source, array_flip($sourceKeys))
    ], JSON_THROW_ON_ERROR));
}

function portalCatalogueItem(array $catalog, array $source, string $module): array {
    $nameColumn = portalCatalogueTargets()[$module][2];
    $blocked = serviceVisibilityBlockReason($module, $source);
    $active = (int)($source['is_active'] ?? 1) === 1;
    if ($module === 'membership') $active = $active && (int)($source['for_sale'] ?? 0) === 1;
    $visible = $active && (int)$catalog['is_visible'] === 1 && (int)$catalog['is_public'] === 1 && $blocked === null;
    return [
        'id'=>(string)$catalog['id'], 'source_id'=>(string)$catalog['product_id'],
        'module'=>$module, 'name'=>(string)($source[$nameColumn] ?? $catalog['name'] ?? ''),
        'visible'=>$visible, 'status'=>$visible ? 'Synlig' : ($blocked !== null ? 'Kan ikke vises' : 'Skjult'),
        'can_show'=>$blocked === null, 'blocked_reason'=>$blocked,
        'created_at'=>(string)(($source['created_at'] ?? '') ?: ($catalog['created_at'] ?? '')),
        'version'=>portalCatalogueVersion($catalog,$source),
    ];
}

/** Every read is projected, tenant scoped and limited to fresh effective module access. */
function portalServiceCatalogue(PDO $db, string $company): array {
    $keys = portalModuleKeys($db,$company);
    if (in_array('reservation',$keys,true)) $keys[] = 'reservations';
    $items = []; $hasAccess = false;
    $now = (new DateTimeImmutable('now',new DateTimeZone('Europe/Oslo')))->format('Y-m-d H:i:s');
    foreach (portalCatalogueTargets() as $module=>[$table]) {
        if (!in_array($module,$keys,true)) continue;
        $hasAccess = true;
        $types = array_keys(array_filter([
            'events'=>'events','rental'=>'rental','membership'=>'membership',
            'product'=>'sales','sales_item'=>'sales','service'=>'reservations',
        ],static fn($mapped)=>$mapped===$module));
        $marks = implode(',',array_fill(0,count($types),'?'));
        // Filter before fetching: no orphaned, cross-company, expired, sold-out
        // or unavailable objects enter PHP or the response. Hidden is not invalid.
        $valid = match ($module) {
            'events'=>"AND COALESCE(s.end_date,s.start_date) IS NOT NULL
                AND TIMESTAMP(COALESCE(s.end_date,s.start_date),COALESCE(s.end_time,'23:59:59')) >= ?",
            'sales'=>"AND s.visibility IN ('online','both') AND s.stock_quantity > 0",
            'rental'=>"AND COALESCE(s.is_available,1)=1",
            default=>'',
        };
        $q = $db->prepare("SELECT s.*,op.id AS catalogue_id,op.product_type AS catalogue_type,
            op.name AS catalogue_name,op.is_visible AS catalogue_visible,op.is_public AS catalogue_public,
            op.created_at AS catalogue_created_at
            FROM output_products op
            JOIN {$table} s ON s.id=op.product_id AND s.company_id=op.company_id
            WHERE op.company_id=? AND op.product_type IN ($marks) $valid");
        $params = array_merge([$company],$types);
        if ($module==='events') $params[]=$now;
        $q->execute($params);
        foreach ($q->fetchAll(PDO::FETCH_ASSOC) as $source) {
            $catalog = [
                'id'=>$source['catalogue_id'],'product_id'=>$source['id'],
                'product_type'=>$source['catalogue_type'],'name'=>$source['catalogue_name'],
                'is_visible'=>$source['catalogue_visible'],'is_public'=>$source['catalogue_public'],
                'created_at'=>$source['catalogue_created_at'],
            ];
            $items[] = portalCatalogueItem($catalog,$source,$module);
        }
    }
    if (!$hasAccess) throw new DomainException('Du har ikke tilgang til tjenester.');
    usort($items, static fn($a,$b)=>strcmp($b['created_at'],$a['created_at']) ?: strcmp($b['id'],$a['id']));
    return $items;
}

/** Caller owns transaction. Check authoritative source after acquiring its row lock. */
function portalServiceCatalogueWrite(PDO $db, string $company, array $input): bool {
    if (!$db->inTransaction()) throw new LogicException('Lagring krever transaksjon.');
    if (!is_string($input['id'] ?? null) || strlen($input['id']) > 100
        || !is_bool($input['visible'] ?? null) || !is_string($input['version'] ?? null)) {
        throw new InvalidArgumentException('Ugyldig synlighetsvalg.');
    }
    // Match source-first lock order used by source editors.
    $q = $db->prepare('SELECT * FROM output_products WHERE id=? AND company_id=?');
    $q->execute([$input['id'],$company]);
    $catalog = $q->fetch(PDO::FETCH_ASSOC);
    if (!$catalog) throw new OutOfBoundsException('Tjenesten finnes ikke i denne bedriften.');
    $module = portalPreviewModuleForType((string)$catalog['product_type']);
    $target = portalCatalogueTargets()[$module ?? ''] ?? null;
    if (!$target) throw new DomainException('Denne tjenestetypen kan ikke endres her.');
    [$table,$entityType] = $target;
    entityFormRequireModuleAccess($db,$company,$entityType);
    $q = $db->prepare("SELECT * FROM {$table} WHERE id=? AND company_id=? FOR UPDATE");
    $q->execute([$catalog['product_id'],$company]); $source = $q->fetch(PDO::FETCH_ASSOC);
    if (!$source) throw new OutOfBoundsException('Tjenesten finnes ikke i denne bedriften.');
    $q = $db->prepare('SELECT * FROM output_products WHERE id=? AND company_id=? FOR UPDATE');
    $q->execute([$input['id'],$company]); $locked = $q->fetch(PDO::FETCH_ASSOC);
    if (!$locked || $locked['product_id'] !== $catalog['product_id'] || $locked['product_type'] !== $catalog['product_type']) {
        throw new DomainException('Tjenesten ble endret. Åpne listen på nytt.');
    }
    $catalog = $locked;
    if (!hash_equals(portalCatalogueVersion($catalog,$source),$input['version'])) {
        throw new DomainException('Tjenesten ble endret siden listen ble lastet. Åpne listen på nytt.');
    }
    if ($input['visible']) {
        $reason = serviceVisibilityBlockReason($module,$source);
        if ($reason !== null) throw new DomainException($reason);
    }
    $visible = (int)$input['visible'];
    $changed = (int)$catalog['is_visible'] !== $visible || (int)$catalog['is_public'] !== $visible;
    if ($visible && array_key_exists('is_active',$source) && !(bool)$source['is_active']) {
        $db->prepare("UPDATE {$table} SET is_active=1 WHERE id=? AND company_id=?")->execute([$catalog['product_id'],$company]);
        $changed = true;
    }
    if ($visible && $module === 'membership' && !(bool)($source['for_sale'] ?? false)) {
        $db->prepare('UPDATE membership_plans SET for_sale=1 WHERE id=? AND company_id=?')->execute([$catalog['product_id'],$company]);
        $changed = true;
    }
    if ($changed) {
        $db->prepare('UPDATE output_products SET is_visible=?,is_public=?,updated_at=NOW() WHERE id=? AND company_id=?')
            ->execute([$visible,$visible,$input['id'],$company]);
    }
    return $changed;
}
