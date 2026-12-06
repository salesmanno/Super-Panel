<?php
declare(strict_types=1);

/**
 * Retain sessions with recent activity even if the original login is older.
 * No session identifiers or customer details are written to the output.
 */
function cleanupOldCompanySessions(PDO $db, bool $dryRun = false): int {
    $where = 'COALESCE(last_activity,login_at) < DATE_SUB(NOW(),INTERVAL 14 DAY)';
    if ($dryRun) {
        return (int)$db->query("SELECT COUNT(*) FROM tenant_admin_sessions WHERE $where")->fetchColumn();
    }
    $operation = static fn(): int => (int)$db->exec("DELETE FROM tenant_admin_sessions WHERE $where");
    // These housekeeping rows contain session identifiers, not business audit entries.
    return $db instanceof AuditedPDO ? $db->withExplicitAudit($operation) : $operation();
}

/**
 * Shared by the daily entrypoint and the existing, frequent email cron.
 * The file lock prevents concurrent runs; only successful runs mark the day.
 * It contains a date only, never session data.
 */
function runDailyCompanySessionCleanup(PDO $db, ?string $stateFile = null): ?int {
    $stateFile ??= __DIR__.'/../.local/state/company-session-cleanup.day';
    $directory = dirname($stateFile);
    if (!is_dir($directory) && !mkdir($directory, 0700, true) && !is_dir($directory)) {
        throw new RuntimeException('Kan ikke opprette tilstand for sesjonsopprydding.');
    }
    $file = fopen($stateFile, 'c+');
    if ($file === false) throw new RuntimeException('Kan ikke åpne tilstand for sesjonsopprydding.');
    try {
        if (!flock($file, LOCK_EX | LOCK_NB)) return null;
        $today = (string)$db->query('SELECT CURRENT_DATE()')->fetchColumn();
        if (trim((string)stream_get_contents($file)) === $today) return null;
        $count = cleanupOldCompanySessions($db);
        if (!ftruncate($file, 0) || !rewind($file) || fwrite($file, $today."\n") !== strlen($today)+1 || !fflush($file)) {
            throw new RuntimeException('Kan ikke lagre kjøredato for sesjonsopprydding.');
        }
        return $count;
    } finally {
        fclose($file);
    }
}
