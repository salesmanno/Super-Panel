<?php
declare(strict_types=1);

/** Pure display rules. Pass the complete eligible, public catalogue for one company. */
function portalPromotionPhrase(array $item, array $products, ?string $today = null, string $companyName = ''): string {
    $today ??= date('Y-m-d');
    if (($item['module'] ?? '') !== 'events') {
        $companyName = trim($companyName);
        if ($companyName === '') throw new InvalidArgumentException('Bedriftsnavn mangler for toppvisningen.');
        return $companyName.' tilbyr';
    }
    $start = substr((string)($item['start_date'] ?? ''),0,10);
    $end = substr((string)(($item['end_date'] ?? '') ?: $start),0,10);
    if (!$start) return 'Utvalgt arrangement';
    $events = array_values(array_filter($products,static fn($p) => ($p['module'] ?? '') === 'events' && !empty($p['start_date'])));
    usort($events,static fn($a,$b) => [$a['start_date'],$a['start_time'] ?? '',$a['id']] <=> [$b['start_date'],$b['start_time'] ?? '',$b['id']]);
    $year = substr($today,0,4);
    $inYear = array_values(array_filter($events,static fn($p) => substr($p['start_date'],0,4) === $year));
    $lastOfYear = $inYear ? $inYear[count($inYear)-1] : null;
    // The boundary concerns the event's start date, not today's date.
    // December alone is insufficient when a later published event exists.
    if (substr($start,0,7) === $year.'-12' && ($lastOfYear['id'] ?? '') === $item['id']) {
        return 'Årets siste arrangement';
    }
    if ($end < $today) {
        $past = array_values(array_filter($events,static fn($p) => substr((string)(($p['end_date'] ?? '') ?: $p['start_date']),0,10) < $today));
        usort($past,static fn($a,$b) => [(($b['end_date'] ?? '') ?: $b['start_date']),$b['id']] <=> [(($a['end_date'] ?? '') ?: $a['start_date']),$a['id']]);
        return ($past[0]['id'] ?? '') === $item['id'] ? 'Vårt siste arrangement' : 'Tidligere arrangement';
    }
    if ($start <= $today) return 'Arrangement nå';
    if (substr($start,0,4) === $year && ($inYear[0]['id'] ?? '') === $item['id']) return 'Årets første arrangement';
    $next = array_values(array_filter($events,static fn($p) => substr($p['start_date'],0,10) > $today));
    return ($next[0]['id'] ?? '') === $item['id'] ? 'Vårt neste arrangement' : 'Kommende arrangement';
}

/** Only rendering: never repair flags or mutate sources while serving a page. */
function portalPromotionDisplay(array $products, ?string $today = null, string $companyName = ''): ?array {
    $today ??= date('Y-m-d');
    if (!$products) return null;
    usort($products,static fn($a,$b) => strcmp($a['id'],$b['id']));
    $marked = array_values(array_filter($products,static fn($p) => !empty($p['promotional_service'])));
    $selected = $marked[0] ?? null;
    if (!$selected) {
        $events = array_values(array_filter($products,static fn($p) => ($p['module'] ?? '') === 'events' && !empty($p['start_date'])));
        $upcoming = array_values(array_filter($events,static fn($p) => substr((string)(($p['end_date'] ?? '') ?: $p['start_date']),0,10) >= $today));
        usort($upcoming,static fn($a,$b) => [$a['start_date'],$a['id']] <=> [$b['start_date'],$b['id']]);
        usort($events,static fn($a,$b) => [(($b['end_date'] ?? '') ?: $b['start_date']),$b['id']] <=> [(($a['end_date'] ?? '') ?: $a['start_date']),$a['id']]);
        $selected = $upcoming[0] ?? $events[0] ?? $products[0];
    }
    return array_replace($selected, ['promotion_phrase'=>portalPromotionPhrase($selected,$products,$today,$companyName)]);
}
