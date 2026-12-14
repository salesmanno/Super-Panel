<?php
declare(strict_types=1);

/**
 * Guard against duplicate completed membership renewals for the same member & plan
 * within the same billing window (default 180 days or same calendar year).
 */
function membershipFindRecentCompletedRenewal(
    PDO $db,
    string $companyId,
    string $memberId,
    string $planId,
    ?string $excludeRenewId = null,
    int $windowDays = 180
): ?array {
    if ($companyId === '' || $memberId === '' || $planId === '') {
        return null;
    }

    $today = new DateTimeImmutable('now', new DateTimeZone('Europe/Oslo'));
    $cutoffDate = $today->modify("-{$windowDays} days")->format('Y-m-d 00:00:00');
    $yearStart = $today->format('Y') . '-01-01 00:00:00';
    $effectiveCutoff = $cutoffDate < $yearStart ? $cutoffDate : $yearStart;

    $sql = "SELECT id, order_id, payment_method, amount, completed_at, created_at
            FROM membership_members_renew
            WHERE company_id = ?
              AND membership_member_id = ?
              AND membership_plan_id = ?
              AND status = 'completed'
              AND COALESCE(completed_at, created_at) >= ?";
    $params = [$companyId, $memberId, $planId, $effectiveCutoff];

    if ($excludeRenewId !== null && $excludeRenewId !== '') {
        $sql .= " AND id != ?";
        $params[] = $excludeRenewId;
    }

    $sql .= " ORDER BY COALESCE(completed_at, created_at) ASC LIMIT 1";

    $stmt = $db->prepare($sql);
    $stmt->execute($params);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    return $row ?: null;
}
