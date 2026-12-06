#!/usr/bin/env php
<?php
/**
 * Email Queue Cron Job
 * 
 * Runs email queue processor every minute
 * Usage: Add to crontab or run via workflow
 */

// Include without auto-running; this script invokes the processor once below.
define('EMAIL_QUEUE_PROCESSOR_NO_AUTO_RUN', true);
require_once __DIR__ . '/api/process_email_queue.php';
require_once __DIR__ . '/includes/rental_checkin_email.php';

echo "[" . date('Y-m-d H:i:s') . "] Email queue processor started\n";
$checkinDb = getDBConnection();
// Reuse the scheduled email runner. Cleanup runs at most once per database day,
// independently of email delivery and without a second always-running worker.
if (PHP_SAPI === 'cli') {
    require_once __DIR__.'/includes/company_session_cleanup.php';
    try {
        $removed = runDailyCompanySessionCleanup($checkinDb);
        if ($removed !== null) echo "Sesjonsopprydding: $removed gamle innlogginger slettet.\n";
    } catch (Throwable $error) {
        error_log('Daglig sesjonsopprydding feilet; forsøkes igjen ved neste cron-kjøring.');
    }
}
echo "[" . date('Y-m-d H:i:s') . "] Rental innsjekk lagt i kø: "
    . queueRentalCheckinEmails($checkinDb) . "\n";
processQueue();
echo "[" . date('Y-m-d H:i:s') . "] Email queue processor finished\n";
