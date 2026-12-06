<?php
declare(strict_types=1);
function companySessionCleanupCases(PDO $db,string $root,string $temp): void {
    require_once $root.'/includes/company_session_cleanup.php';
    $db->exec("INSERT INTO tenant_admin_sessions(tenant_admin_id,session_id,is_active,login_at,last_activity) VALUES
        ('cleanup','old',0,DATE_SUB(NOW(),INTERVAL 20 DAY),DATE_SUB(NOW(),INTERVAL 15 DAY)),
        ('cleanup','stale-active',1,DATE_SUB(NOW(),INTERVAL 20 DAY),DATE_SUB(NOW(),INTERVAL 15 DAY)),
        ('cleanup','recent',0,DATE_SUB(NOW(),INTERVAL 13 DAY),DATE_SUB(NOW(),INTERVAL 13 DAY)),
        ('cleanup','still-used',1,DATE_SUB(NOW(),INTERVAL 30 DAY),NOW()),
        ('cleanup','no-activity',0,DATE_SUB(NOW(),INTERVAL 20 DAY),NULL),
        ('cleanup','unknown-date',0,NULL,NULL)");
    expect(cleanupOldCompanySessions($db,true)===3,'Dry run counts only sessions inactive for over 14 days');
    expect((int)$db->query('SELECT COUNT(*) FROM tenant_admin_sessions')->fetchColumn()===6,'Dry run does not delete');
    $state=$temp.'/cleanup-state/day';
    expect(runDailyCompanySessionCleanup($db,$state)===3,'Daily cleanup deletes old rows, including stale active flags');
    expect($db->query('SELECT session_id FROM tenant_admin_sessions ORDER BY session_id')->fetchAll(PDO::FETCH_COLUMN)
        ===['recent','still-used','unknown-date'],'Cleanup retains recent activity and unknown timestamps');
    expect(runDailyCompanySessionCleanup($db,$state)===null,'Cleanup skips a second run on the same day');
    file_put_contents($state,'2000-01-01');
    $lock=fopen($state,'c+');flock($lock,LOCK_EX);
    expect(runDailyCompanySessionCleanup($db,$state)===null,'Concurrent cleanup cannot enter an acquired lock');
    fclose($lock);
    expect(runDailyCompanySessionCleanup($db,$state)===0,'Next day performs a new pass, including zero-row result');
    $db->exec("DELETE FROM tenant_admin_sessions WHERE tenant_admin_id='cleanup'");
    echo "Session cleanup passed: 14-day retention, active users, dry run, daily schedule and concurrency.\n";
}
