<?php
declare(strict_types=1);
require_once __DIR__.'/portal_module_access.php';
require_once __DIR__.'/portal_website_preview_data.php';
require_once __DIR__.'/entity_form_fields.php';

function portalPromotionVersion(array $ids): string {
    sort($ids, SORT_STRING);
    return hash('sha256', json_encode(array_values($ids), JSON_THROW_ON_ERROR));
}

/** Visible, active sources only; past events are allowed for an intentional retrospective. */
function portalPromotionCandidates(PDO $db, string $company, array $keys): array {
    $modules = array_map(static fn($key) => ['module_key'=>$key], $keys);
    $data = portalWebsitePreviewData($db, $company, $modules, $modules, true);
    if ($data['errors']) throw new RuntimeException('Tjenestekatalogen kunne ikke lastes fullstendig.');
    $products = $data['products'];
    foreach ($products as &$item) $item['promotion_phrase'] = portalPromotionPhrase($item,$products,null,(string)$data['company']['name']);
    unset($item);
    return $products;
}

/** Caller owns transaction. A stable tenant row serializes all promotion switches. */
function portalPromotion(PDO $db, string $company, ?array $input = null): array {
    $keys = portalModuleKeys($db,$company);
    if (!array_intersect(['events','rental','membership','sales','reservation','reservations'], $keys)) {
        throw new DomainException('Du har ikke tilgang til tjenester.');
    }
    if ($input !== null) {
        if (!$db->inTransaction()) throw new LogicException('Lagring krever transaksjon.');
        $q = $db->prepare('SELECT id FROM tenant_companies WHERE id=? AND is_active=1 FOR UPDATE');
        $q->execute([$company]);
        if (!$q->fetchColumn()) throw new DomainException('Bedriften er ikke aktiv.');
    }
    $q = $db->prepare('SELECT id FROM output_products WHERE company_id=? AND promotional_service=1 ORDER BY id'
        . ($input !== null ? ' FOR UPDATE' : ''));
    $q->execute([$company]);
    $selected = array_column($q->fetchAll(PDO::FETCH_ASSOC),'id');
    $version = portalPromotionVersion($selected);
    $products = portalPromotionCandidates($db,$company,$keys);
    $changed = false;
    if ($input !== null) {
        if (!is_string($input['version'] ?? null) || !hash_equals($version,$input['version'])) {
            throw new DomainException('Toppvisningen ble endret av noen andre. Åpne valget på nytt.');
        }
        $id = $input['id'] ?? null;
        if (!is_string($id) || strlen($id)>100) throw new InvalidArgumentException('Velg en gyldig tjeneste.');
        $byId = array_column($products,null,'id');
        if ($id !== '' && !isset($byId[$id])) throw new OutOfBoundsException('Tjenesten er ikke offentlig tilgjengelig i denne bedriften eller modulen.');
        if ($id !== '') {
            // Current locked reads also catch concurrent hiding/deactivation after the list was loaded.
            $target = $db->prepare('SELECT * FROM output_products WHERE id=? AND company_id=? FOR UPDATE');
            $target->execute([$id,$company]);
            $catalog = $target->fetch(PDO::FETCH_ASSOC);
            $module = $catalog ? portalPreviewModuleForType((string)$catalog['product_type']) : null;
            $table = ['events'=>'events_eventdata','rental'=>'rental_objects','membership'=>'membership_plans',
                'sales'=>'sales_products','reservations'=>'reservation_services'][$module ?? ''] ?? null;
            if (!$table) throw new OutOfBoundsException('Tjenesten er ikke tilgjengelig.');
            $target = $db->prepare("SELECT * FROM {$table} WHERE id=? AND company_id=? FOR UPDATE");
            $target->execute([$catalog['product_id'],$company]);
            $source = $target->fetch(PDO::FETCH_ASSOC);
            $public = $source ? membershipBenefitsPreviewProduct($catalog,$source) : [];
            if (empty($public['is_visible']) || empty($public['is_public'])
                || ($module === 'sales' && !in_array($source['visibility'] ?? '',['online','both'],true))) {
                throw new DomainException('Tjenesten er endret og er ikke lenger offentlig tilgjengelig. Åpne valget på nytt.');
            }
        }
        $next = $id === '' ? [] : [$id];
        $changed = portalPromotionVersion($next) !== $version;
        if ($changed) {
            $actor = tenantAuditActor($db,$company);
            $write = function() use ($db,$company,$id,$next,$selected,$actor,$byId): void {
                $db->prepare('UPDATE output_products SET promotional_service=CASE WHEN id=? THEN 1 ELSE 0 END WHERE company_id=?')
                    ->execute([$id,$company]);
                tenantAuditRecord($db,$company,'settings','website.promotion_updated','output_products',$id ?: $company,
                    $byId[$id]['name'] ?? 'Automatisk toppvisning',
                    ['promotional_service'=>implode(',',$selected),'promoted_service_name'=>implode(', ',array_map(
                        static fn($old) => $byId[$old]['name'] ?? 'Tidligere valgt tjeneste',$selected)) ?: 'Automatisk'],
                    ['promotional_service'=>$id,'promoted_service_name'=>$byId[$id]['name'] ?? 'Automatisk'], 'success', [], $actor);
            };
            if ($db instanceof AuditedPDO) $db->withExplicitAudit($write); else $write();
            $selected = $next;
            $version = portalPromotionVersion($selected);
        }
    }
    return ['products'=>$products,'selected'=>$selected[0] ?? '', 'version'=>$version,'changed'=>$changed];
}
