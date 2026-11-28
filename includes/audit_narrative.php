<?php
declare(strict_types=1);
require_once __DIR__ . '/audit_presentation.php';

/** Formats recorded snapshots only. Never reconstructs history from today's customer/account. */
function tenantAuditNarrative(array $log): string {
    if (($log['action'] ?? '') === 'website.promotion_updated' && ($log['outcome'] ?? '') === 'success') {
        $who = $log['actor_name'] ?? 'Administrator';
        $service = $log['after']['promoted_service_name'] ?? 'Automatisk';
        return "$who endret toppvisningen på Tjenester til «$service».";
    }
    $before = $log['before'] ?? [];
    $after = $log['after'] ?? [];
    $context = $log['context'] ?? [];
    $action = strtolower((string) ($log['action'] ?? ''));
    $resource = (string) ($log['resource_type'] ?? '');
    $name = (string) ($log['resource_name'] ?? '');
    if ($name === '' || $name === $resource || $name === ($log['resource_id'] ?? null)) {
        $name = (string) ($after['object_name'] ?? $before['object_name'] ?? $after['title'] ?? $before['title']
            ?? $after['name'] ?? $before['name'] ?? $after['member_code'] ?? $before['member_code']
            ?? $after['order_number'] ?? $before['order_number'] ?? '');
        if ($name === '') $name = tenantAuditLabel('resources', $resource) . ' (navn ikke registrert)';
    }
    if (in_array($resource, ['events_checkin','event_registrations','events_registrations'], true)) {
        $recordedNames = array_filter([$context['participant_name'] ?? '', $context['event_name'] ?? '']);
        if ($recordedNames) $name = implode(' · ', $recordedNames);
    } elseif ($resource === 'rental_schedule' && !empty($context['object_name'])) {
        $name = $context['object_name'];
    }
    $role = (string) ($log['actor_role'] ?? '');
    $actor = trim((($log['actor_type'] ?? '') === 'system' || $role === 'Ikke registrert' ? '' : tenantAuditLabel('values', $role) . ' ')
        . (($log['actor_name'] ?? '') ?: 'Ukjent utfører'));
    $money = static fn($value): string => number_format((float) $value, 2, ',', ' ') . ' NOK';
    $value = static function ($v, string $key = ''): string {
        return tenantAuditDisplayValue($key, $v);
    };
    $diffs = [];
    foreach (tenantAuditDisplayChanges($before, $after) as $change) {
        if ($change['technical'] || !array_key_exists($change['key'], $before) || !array_key_exists($change['key'], $after)) continue;
        $isReference = static fn(string $v): bool => (bool)preg_match('/^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/iD', $v);
        $diffs[] = $isReference($change['before']) || $isReference($change['after'])
            ? mb_strtolower($change['label']) . ' ble endret (se referanser i detaljene)'
            : mb_strtolower($change['label']) . ' fra ' . $change['before'] . ' til ' . $change['after'];
    }
    $eventName = $context['event_name'] ?? $name;
    $person = $context['participant_name'] ?? $name;
    $verb = match (true) {
        str_contains($action, 'delete'), str_contains($action, 'remove') => 'slettet',
        str_contains($action, 'reject'), ($after['approval_status'] ?? '') === 'rejected' && ($before['approval_status'] ?? '') !== 'rejected' => 'avslo',
        str_contains($action, 'approv'), ($after['approval_status'] ?? '') === 'approved' && ($before['approval_status'] ?? '') !== 'approved' => 'godkjente',
        str_contains($action, 'deactiv'), str_contains($action, 'disable') => 'deaktiverte',
        str_contains($action, 'activ'), str_contains($action, 'enable') => 'aktiverte',
        str_contains($action, 'hide'), str_contains($action, 'hidden') => 'skjulte',
        str_contains($action, 'publish') => 'publiserte',
        str_contains($action, 'refund') => 'registrerte refusjon for',
        str_contains($action, 'captur') => 'registrerte belastning for',
        str_contains($action, 'cancel') => 'avbrøt',
        str_contains($action, 'renew') => 'fornyet',
        str_contains($action, 'create'), str_contains($action, 'insert') => 'opprettet',
        default => 'endret',
    };
    if (str_starts_with($action, 'email.')) {
        $emailVerbs = ['email.insert'=>'la e-post i kø','email.queued'=>'la e-post i kø',
            'email.processing_started'=>'startet behandling av e-post','email.smtp_accepted'=>'fikk e-post akseptert av SMTP',
            'email.smtp_failed'=>'registrerte et mislykket SMTP-forsøk','email.update'=>'oppdaterte e-postkøen','email.delete'=>'fjernet e-post fra kø'];
        return "$actor " . ($emailVerbs[$action] ?? 'behandlet e-post') . ": $name."
            . (in_array($log['outcome'] ?? '',['failed','denied'],true) ? ' Handlingen ble ikke fullført.' : '');
    }
    if (in_array($log['outcome'] ?? '',['denied','failed','rolled_back'],true)) {
        return "$actor forsøkte å " . match ($verb) {
            'slettet'=>'slette', 'opprettet'=>'opprette', 'godkjente'=>'godkjenne', 'avslo'=>'avslå',
            'aktiverte'=>'aktivere', 'deaktiverte'=>'deaktivere', default=>'endre',
        } . " $name. Handlingen ble ikke fullført.";
    }
    if ($action === 'audit.stock_reversed') return "$actor reverserte lagerjusteringen for $name. " . implode('. ', $diffs) . '.';
    if ($action === 'sales.stock_adjusted') {
        $delta = (int) ($after['stock_quantity'] ?? 0) - (int) ($before['stock_quantity'] ?? 0);
        $cost = isset($context['unit_cost']) ? ' Enhetskostnad ' . $money($context['unit_cost']) . ', samlet ' . $money($delta * (float) $context['unit_cost']) . '.' : '';
        return "$actor " . ($delta > 0 ? 'fylte på' : 'justerte beholdningen av') . " $name ×" . abs($delta) . ".$cost";
    }
    if ($resource === 'sales_orders' && in_array($after['status'] ?? '', ['paid','completed'], true)
        && !in_array($before['status'] ?? '', ['paid','completed'], true)) {
        return "$actor fullførte salg $name" . (!empty($context['items']) ? ': ' . $context['items'] : '')
            . (isset($context['total']) ? ' for ' . $money($context['total']) : '') . '.';
    }
    if ($verb === 'endret' && $resource === 'sales_products' && isset($before['stock_quantity'], $after['stock_quantity'])
        && (float) $after['stock_quantity'] < (float) $before['stock_quantity']) {
        return "$actor trakk " . ((int) $before['stock_quantity'] - (int) $after['stock_quantity']) . " $name fra beholdningen.";
    }
    if ($action === 'event_participant_manual_create') {
        return "$actor registrerte $name manuelt. Billettpris " . $money($after['ticket_price'] ?? 0)
            . ((int) ($after['checked_in'] ?? 0) === 1 ? '. Deltakeren ble sjekket inn.' : ' ved ankomst. Deltakeren er ikke sjekket inn.');
    }
    if ($verb !== 'slettet' && $resource === 'events_checkin' && (int) ($after['checked_in'] ?? 0) === 1 && (int) ($before['checked_in'] ?? 0) !== 1) {
        $payment = !empty($context['payment_name']) ? ' Kunden betalte med ' . $context['payment_name']
            . (!empty($context['paid_on_site']) ? ' på stedet' : '') . '.' : '';
        return "$actor sjekket inn $person" . (isset($context['ticket_price']) ? ' for ' . $money($context['ticket_price']) : '') . ".$payment";
    }
    if ($resource === 'events_eventdata') {
        if ($verb === 'opprettet') return "$actor opprettet arrangementet $name"
            . (isset($after['start_time']) ? ' med start ' . $value($after['start_time'], 'start_time') : '')
            . (isset($after['start_date']) ? ', ' . $value($after['start_date'], 'start_date') : '') . '.';
        return "$actor $verb arrangementet $name." . ($diffs ? ' Oppdatert ' . implode('; ', array_slice($diffs, 0, 3))
            . (count($diffs) > 3 ? '. Flere endringer i detaljene' : '') . '.' : '');
    }
    if (in_array($resource, ['event_registrations','events_registrations'], true) && in_array($verb, ['godkjente','avslo'], true)) {
        return "$actor $verb " . ($context['reservation_count'] ?? 1) . " påmelding(er) for $eventName.";
    }
    if ($resource === 'rental_schedule' && (int) ($after['approved'] ?? 0) === 1 && (int) ($before['approved'] ?? 0) !== 1) {
        return "$actor godkjente utleie av " . ($context['object_name'] ?? $name) . ' i perioden '
            . $value($context['start_date'] ?? $after['start_date'] ?? $before['start_date'] ?? null, 'start_date')
            . ' – ' . $value($context['end_date'] ?? $after['end_date'] ?? $before['end_date'] ?? null, 'end_date') . '.';
    }
    $kind = tenantAuditLabel('resources', $resource);
    $subject = str_starts_with($name, $kind . ' (') ? $name : "$kind «{$name}»";
    // Keep the overview concise; all recorded differences remain available in details.
    $summary = array_slice($diffs, 0, 3);
    return "$actor $verb $subject." . ($summary ? ' Oppdatert ' . implode('; ', $summary)
        . (count($diffs) > 3 ? '. ' . (count($diffs) - 3) . ' flere endringer i detaljene' : '') . '.' : '');
}
