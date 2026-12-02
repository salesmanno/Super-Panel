<?php
declare(strict_types=1);

/** Public visibility constraints; shared by all visibility write paths. */
function serviceVisibilityBlockReason(string $module, array $source, ?DateTimeImmutable $now = null): ?string {
    if ($module === 'events') {
        $date = substr((string)(($source['end_date'] ?? '') ?: ($source['start_date'] ?? '')), 0, 10);
        if ($date !== '') {
            $time = ($source['end_time'] ?? '') ?: '23:59:59';
            try {
                $end = new DateTimeImmutable($date.' '.$time, new DateTimeZone('Europe/Oslo'));
                if ($end < ($now ?? new DateTimeImmutable('now', new DateTimeZone('Europe/Oslo')))) {
                    return 'Arrangementet er utløpt og kan ikke gjøres synlig.';
                }
            } catch (Exception $e) {
                return 'Arrangementets sluttdato må rettes før det kan vises.';
            }
        } else {
            return 'Arrangementet mangler dato og kan ikke gjøres synlig.';
        }
    }
    if ($module === 'sales') {
        if (!isset($source['stock_quantity']) || (float)$source['stock_quantity'] <= 0) {
            return 'Varen er utsolgt og kan ikke gjøres synlig.';
        }
        if (!in_array($source['visibility'] ?? 'kiosk', ['online', 'both'], true)) {
            return 'Varen er bare tilgjengelig i kassen.';
        }
    }
    if ($module === 'rental' && isset($source['is_available']) && !(bool)$source['is_available']) {
        return 'Utleieobjektet er ikke tilgjengelig.';
    }
    return null;
}
