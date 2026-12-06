#!/usr/bin/env php
<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(403); exit; }
if (array_diff(array_slice($argv, 1), ['--dry-run'])) {
    fwrite(STDERR, "Bruk: php cron_session_cleanup.php [--dry-run]\n"); exit(2);
}
require_once __DIR__.'/config/database.php';
require_once __DIR__.'/includes/company_session_cleanup.php';
try {
    $db = getDBConnection();
    if (in_array('--dry-run', $argv, true)) {
        echo 'Sesjonsopprydding: '.cleanupOldCompanySessions($db, true)." eldre rader kan slettes (ingen endringer).\n";
    } else {
        $count = runDailyCompanySessionCleanup($db);
        echo $count === null ? "Sesjonsopprydding: allerede kjørt i dag eller kjører nå.\n"
            : "Sesjonsopprydding: $count rader uten aktivitet på over 14 dager ble slettet.\n";
    }
} catch (Throwable $error) {
    // Do not expose driver messages, database credentials or session IDs.
    fwrite(STDERR, "Sesjonsopprydding feilet. Kontroller databasetilgang og skrivetilgang til .local/state.\n");
    exit(1);
}
