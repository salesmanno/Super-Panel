<?php
declare(strict_types=1);
require_once __DIR__.'/tenant_notifications.php';

/** Read source records, not lossy/reused polling flags. Identifiers below are constants. */
function tenantNoticeSources(): array {
    return [
        'event_registration'=>['events','event_registrations r JOIN events_eventdata s ON s.id=r.event_id AND s.company_id=r.company_id',
            'r.event_id','s.title','r.approval_status',
            "COALESCE((SELECT CASE WHEN SUM(ec.payment_status IN ('paid','completed','betalt'))>0 THEN 'paid' ELSE MAX(ec.payment_status) END FROM events_checkin ec WHERE ec.registration_id=r.id AND ec.event_id=r.event_id),'unpaid')",
            'r.customer_id',"''",'s.ticket_price','COALESCE(r.number_of_attendees,1)',
            'NOT EXISTS (SELECT 1 FROM events_checkin ec WHERE ec.registration_id=r.id AND ec.event_id=r.event_id)'],
        // Each issued ticket is a separate notice, even when payment/registration is shared.
        'event_ticket'=>['events','events_checkin r JOIN events_eventdata s ON s.id=r.event_id LEFT JOIN event_registrations er ON er.id=r.registration_id AND er.event_id=r.event_id AND er.company_id=s.company_id',
            'r.event_id','s.title',"COALESCE(er.approval_status,'approved')",'r.payment_status','COALESCE(r.customer_id,er.customer_id)',"''",'r.ticket_price','1',"''"],
        'rental_request'=>['rental','rental_schedule r JOIN rental_objects s ON s.id=r.rental_object_id AND s.company_id=r.company_id',
            'r.rental_object_id','s.object_name','r.status','r.payment_status','r.customer_id','r.customer_name','r.rental_fee','1',"r.status <> 'unavailable'"],
        'rental_contract'=>['rental','rental_contracts r JOIN rental_objects s ON s.id=r.rental_object_id AND s.company_id=r.company_id',
            'r.rental_object_id','s.object_name','r.status','r.payment_status','r.customer_id','r.customer_name','r.total_amount','1',"''"],
        'membership'=>['membership','membership_members r JOIN membership_plans s ON s.id=r.membership_plan_id AND s.company_id=r.company_id',
            'r.membership_plan_id','s.name','r.status','r.payment_status','r.customer_id',"''",'s.price','1',"''"],
        'membership_renewal'=>['membership','membership_members_renew r JOIN membership_members mm ON mm.id=r.membership_member_id AND mm.company_id=r.company_id JOIN membership_plans s ON s.id=r.membership_plan_id AND s.company_id=r.company_id',
            'r.membership_plan_id','s.name','r.status',"CASE WHEN r.status='completed' THEN 'paid' ELSE 'unpaid' END",'mm.customer_id',"''",'r.amount','1',"''"],
        'service_booking'=>['reservation','service_bookings r JOIN reservation_services s ON s.id=r.service_id AND s.company_id=r.company_id',
            'r.service_id','s.service_name','r.status','r.payment_status','r.customer_id',"''",'s.price','1',"''"],
        'sales_order'=>['sales','sales_orders_items r JOIN sales_orders o ON o.id=r.order_id JOIN sales_products s ON s.id=r.product_id AND s.company_id=o.company_id',
            'r.product_id','s.name','o.status',"CASE WHEN o.status IN ('paid','completed') THEN 'paid' ELSE 'unpaid' END",'o.customer_id','o.guest_name','r.line_total','r.quantity',"''"],
    ];
}

/** Private state lives in the existing transport, never as a pending company-wide alert. */
function tenantNoticeBaseline(PDO $db, string $company, string $module): string {
    $admin=(string)$_SESSION['tenant_admin_id'];
    $source='notice-base:'.$admin;
    $q=$db->prepare('SELECT metadata FROM tenant_polling_tracker WHERE company_id=? AND module_source=? AND polling_source=?');
    $q->execute([$company,$module,$source]);
    if ($stored=$q->fetchColumn()) return json_decode($stored,true,32,JSON_THROW_ON_ERROR)['baseline_at'];
    // Captured before password login updates last_login; kept through company selection.
    $baseline=$_SESSION['notice_previous_login']??null;
    if (!array_key_exists('notice_previous_login',$_SESSION)) {
        // Also support sessions that were already signed in when this feature was installed.
        $q=$db->prepare('SELECT login_at FROM tenant_admin_sessions WHERE tenant_admin_id=? AND session_id<>?
            ORDER BY login_at DESC,id DESC LIMIT 1');
        $q->execute([$admin,(string)($_SESSION['session_id']??session_id())]);
        $baseline=$q->fetchColumn();
    }
    if (!$baseline) {
        $q=$db->prepare('SELECT last_login FROM tenant_admins WHERE id=?');
        $q->execute([$admin]);$baseline=$q->fetchColumn();
    }
    $q=$db->query('SELECT NOW()');$now=(string)$q->fetchColumn();
    if (!is_string($baseline) || !preg_match('/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d{1,6})?$/D',$baseline) || $baseline>$now) $baseline=$now;
    $db->prepare("INSERT INTO tenant_polling_tracker(id,company_id,module_source,action_type,polling_source,polling_type,polling_status,metadata)
        VALUES(?,?,?,'notice_read_state',?,'internal','complete',?) ON DUPLICATE KEY UPDATE id=id")
        ->execute([tenantAuditId(),$company,$module,$source,json_encode(['version'=>1,'baseline_at'=>$baseline],JSON_THROW_ON_ERROR)]);
    $q=$db->prepare('SELECT metadata FROM tenant_polling_tracker WHERE company_id=? AND module_source=? AND polling_source=?');
    $q->execute([$company,$module,$source]);
    return json_decode($q->fetchColumn(),true,32,JSON_THROW_ON_ERROR)['baseline_at'];
}

/** Builds a tenant/user/module-scoped UNION; no customer PII is needed for the overview. */
function tenantNoticeQuery(PDO $db, string $company, ?array $service=null, ?string $before=null): array {
    $modules=tenantNotificationModules($db,$company);
    $parts=[];$params=[];$baselines=[];
    foreach (tenantNoticeSources() as $kind=>$spec) {
        [$module,$from,$serviceId,$title,$status,$payment,$customer,$guest,$amount,$quantity,$extra]=$spec;
        if (!in_array($module,$modules,true) || ($service && $service['module']!==$module)) continue;
        $baseline=$baselines[$module]??=tenantNoticeBaseline($db,$company,$module);
        $companyExpr=$kind==='sales_order'?'o.company_id':($kind==='event_ticket'?'s.company_id':'r.company_id');
        $parts[]="SELECT '$module' AS module_key, '$kind' AS source_type, r.id AS resource_id,
            $serviceId AS service_id, $title AS title, $status AS status, $payment AS payment_status,
            $customer AS customer_id, $guest AS guest_name, $amount AS amount, $quantity AS quantity,
            r.created_at AS created_at, $companyExpr AS company_id
            FROM $from LEFT JOIN tenant_polling_tracker ns
                ON ns.company_id=$companyExpr AND ns.module_source='$module'
                AND ns.polling_source=CONCAT(?,$serviceId)
            WHERE $companyExpr=? AND r.created_at>=COALESCE(JSON_UNQUOTE(JSON_EXTRACT(ns.metadata,'$.baseline_at')),?)
                AND r.created_at<COALESCE(?,NOW())"
            .($extra!=="''"?" AND ($extra)":'')
            .($service?" AND $serviceId=?":'')
            ." AND JSON_CONTAINS_PATH(COALESCE(ns.metadata,'{}'),'one',CONCAT('$.seen.\"$kind:',r.id,'\"'))=0
                AND (COALESCE(JSON_EXTRACT(ns.metadata,'$.chunks'),0)=0 OR NOT EXISTS(
                    SELECT 1 FROM tenant_polling_tracker nc WHERE nc.company_id=$companyExpr AND nc.module_source='$module'
                    AND nc.polling_source LIKE CONCAT(ns.polling_source,':%')
                    AND JSON_CONTAINS_PATH(nc.metadata,'one',CONCAT('$.seen.\"$kind:',r.id,'\"'))=1))";
        array_push($params,'notice-read:'.(string)$_SESSION['tenant_admin_id'].':',$company,$baseline,$before);
        if ($service) $params[]=$service['id'];
    }
    return [$parts?implode(' UNION ALL ',$parts):null,$params];
}

function tenantNoticeSummary(PDO $db, string $company): array {
    $before=(string)$db->query('SELECT NOW()')->fetchColumn();
    [$sql,$params]=tenantNoticeQuery($db,$company,null,$before);
    if (!$sql) return [];
    $q=$db->prepare("SELECT module_key,service_id,MAX(title) AS title,COUNT(*) AS count,MAX(created_at) AS newest
        FROM ($sql) notices GROUP BY module_key,service_id ORDER BY newest DESC,module_key,service_id");
    $q->execute($params);
    return array_map(static function($r) use($company,$before){
        $r['count']=(int)$r['count'];
        $r['snapshot']=tenantNoticeSign(['admin'=>(string)$_SESSION['tenant_admin_id'],'company'=>$company,
            'module'=>$r['module_key'],'service'=>$r['service_id'],'expires'=>time()+3600,'rows'=>[],'before'=>$before]);
        return $r;
    },$q->fetchAll(PDO::FETCH_ASSOC));
}

function tenantNoticeSign(array $payload): string {
    if (empty($_SESSION['notice_signing_key'])) throw new LogicException('Mangler intern kvitteringsnøkkel');
    $json=json_encode($payload,JSON_THROW_ON_ERROR);
    $body=rtrim(strtr(base64_encode($json),'+/','-_'),'=');
    return $body.'.'.hash_hmac('sha256',$body,(string)$_SESSION['notice_signing_key']);
}

function tenantNoticeVerify(string $token, string $company): array {
    $parts=explode('.',$token);
    if (empty($_SESSION['notice_signing_key']) || count($parts)!==2 || !hash_equals(hash_hmac('sha256',$parts[0],(string)$_SESSION['notice_signing_key']),$parts[1])) throw new TenantAuditException('Listen er utløpt. Åpne den på nytt.');
    $p=json_decode((string)base64_decode(strtr($parts[0],'-_','+/'),true),true);
    if (!is_array($p) || ($p['admin']??'')!==(string)$_SESSION['tenant_admin_id'] || ($p['company']??'')!==$company
        || ($p['expires']??0)<time() || !is_array($p['rows']??null)) throw new TenantAuditException('Listen er utløpt. Åpne den på nytt.');
    return $p;
}

/** Fetch actionable pending mottak items for one service, even if already acknowledged earlier. */
function tenantNoticePendingRows(PDO $db, string $company, array $service, array $seenKeys): array {
    $modules = tenantNotificationModules($db, $company);
    $mod = $service['module'] === 'reservations' ? 'reservation' : $service['module'];
    if (!in_array($mod, $modules, true)) return [];

    $parts = [];
    $params = [];
    foreach (tenantNoticeSources() as $kind => $spec) {
        if (!in_array($kind, ['rental_request', 'event_registration', 'service_booking', 'membership', 'membership_renewal'], true)) continue;
        [$module, $from, $serviceId, $title, $status, $payment, $customer, $guest, $amount, $quantity, $extra] = $spec;
        if ($module !== $mod) continue;
        $companyExpr = 'r.company_id';
        $pendingCond = match ($kind) {
            'rental_request' => "r.status = 'pending' AND (r.approved = 0 OR r.approved IS NULL)",
            'event_registration' => "r.approval_status = 'pending'",
            'service_booking' => "r.status IN ('pending','waiting') AND COALESCE(s.price, 0) <= 0",
            'membership' => "r.status = 'pending' AND (r.cancellation_active IS NULL OR r.cancellation_active = 0)",
            'membership_renewal' => "r.status IN ('pending', 'payment_pending') AND (r.expires_at IS NULL OR r.expires_at >= NOW()) AND (mm.cancellation_active IS NULL OR mm.cancellation_active = 0) AND LOWER(COALESCE(mm.status, '')) <> 'cancelled' AND NOT EXISTS (SELECT 1 FROM membership_members_renew r2 WHERE r2.company_id = r.company_id AND r2.membership_member_id = r.membership_member_id AND r2.membership_plan_id = r.membership_plan_id AND r2.status = 'completed')",
            default => '0=1',
        };
        $parts[] = "SELECT '$module' AS module_key, '$kind' AS source_type, r.id AS resource_id,
            $serviceId AS service_id, $title AS title, $status AS status, $payment AS payment_status,
            $customer AS customer_id, $guest AS guest_name, $amount AS amount, $quantity AS quantity,
            r.created_at AS created_at, $companyExpr AS company_id
            FROM $from
            WHERE $companyExpr = ? AND $serviceId = ? AND ($pendingCond)"
            . ($extra !== "''" ? " AND ($extra)" : '');
        $params[] = $company;
        $params[] = $service['id'];
    }
    if (!$parts) return [];

    require_once __DIR__ . '/tenant_customer_contacts.php';
    $email = tenantCustomerContactSql('c', 'email');
    $phone = tenantCustomerContactSql('c', 'phone');
    $sql = implode(' UNION ALL ', $parts);
    $q = $db->prepare("SELECT n.*, c.first_name, c.last_name, $email AS email, $phone AS phone
        FROM ($sql) n LEFT JOIN tenant_customers c ON c.id = n.customer_id AND c.company_id = n.company_id
        ORDER BY n.created_at DESC, n.source_type, n.resource_id LIMIT 100");
    $q->execute($params);
    $raw = $q->fetchAll(PDO::FETCH_ASSOC);
    if (!$raw) return [];

    $filtered = [];
    foreach ($raw as $r) {
        $k = $r['source_type'] . ':' . $r['resource_id'];
        if (isset($seenKeys[$k])) continue;
        $filtered[] = $r;
    }
    if (!$filtered) return [];

    require_once __DIR__ . '/registration_notice_details.php';
    $rows = tenantNoticeEnrichDetails($db, $company, $filtered);
    foreach ($rows as &$r) {
        $paid = in_array(strtolower((string)$r['payment_status']), ['paid', 'completed', 'betalt'], true);
        $pending = in_array($r['status'], ['pending', 'waiting'], true);
        $r['can_decide'] = !$paid && $pending && (in_array($r['source_type'], ['event_registration', 'rental_request'], true)
            || ($r['source_type'] === 'service_booking' && (float)$r['amount'] <= 0));
        $r['customer_name'] = $r['customer_name'] ?? (trim(($r['first_name'] ?? '') . ' ' . ($r['last_name'] ?? '')) ?: ($r['guest_name'] ?: 'Kunde'));
        $r['is_unread'] = false;
        $r['is_pending'] = true;
        $r['receipt'] = tenantNoticeSign(['admin' => (string)$_SESSION['tenant_admin_id'], 'company' => $company,
            'module' => $mod, 'service' => $service['id'], 'expires' => time() + 3600,
            'rows' => [[$r['source_type'], $r['resource_id'], $r['_notice_created_at']]]]);
        unset($r['company_id'], $r['customer_id'], $r['guest_name'], $r['first_name'], $r['last_name'], $r['_notice_created_at']);
    }
    unset($r);
    return $rows;
}

function tenantNoticeDetails(PDO $db, string $company, array $service, int $offset=0, ?string $snapshot=null, bool $includePending=false): array {
    require_once __DIR__.'/tenant_customer_contacts.php';
    if ($snapshot) {
        $p=tenantNoticeVerify($snapshot,$company);
        if (($p['service']??'')!==$service['id'] || ($p['module']??'')!==$service['module'] || empty($p['before'])) throw new TenantAuditException('Ugyldig liste. Åpne den på nytt.');
        $before=$p['before'];
    } else $before=(string)$db->query('SELECT NOW()')->fetchColumn();
    [$sql,$params]=tenantNoticeQuery($db,$company,$service,$before);
    if (!$sql) throw new TenantAuditException('Du har ikke tilgang til tjenesten.');
    $email=tenantCustomerContactSql('c','email');$phone=tenantCustomerContactSql('c','phone');
    $q=$db->prepare("SELECT n.*,c.first_name,c.last_name,$email AS email,$phone AS phone
        FROM ($sql) n LEFT JOIN tenant_customers c ON c.id=n.customer_id AND c.company_id=n.company_id
        ORDER BY n.created_at DESC,n.source_type,n.resource_id LIMIT 101 OFFSET ".max(0,$offset));
    $q->execute($params);$rows=$q->fetchAll(PDO::FETCH_ASSOC);$more=count($rows)>100;
    $rows=array_slice($rows,0,100);
    require_once __DIR__.'/registration_notice_details.php';
    $rows=tenantNoticeEnrichDetails($db,$company,$rows);
    foreach ($rows as &$r) {
        $paid=in_array(strtolower((string)$r['payment_status']),['paid','completed','betalt'],true);
        $pending=in_array($r['status'],['pending','waiting'],true);
        $r['can_decide']=!$paid && $pending && (in_array($r['source_type'],['event_registration','rental_request'],true)
            || ($r['source_type']==='event_ticket' && !empty($r['registration_id']))
            || ($r['source_type']==='service_booking' && (float)$r['amount']<=0));
        $r['customer_name']=$r['customer_name']??(trim(($r['first_name']??'').' '.($r['last_name']??'')) ?: ($r['guest_name']?:'Kunde'));
        $r['receipt']=tenantNoticeSign(['admin'=>(string)$_SESSION['tenant_admin_id'],'company'=>$company,
            'module'=>$service['module'],'service'=>$service['id'],'expires'=>time()+3600,
            'rows'=>[[$r['source_type'],$r['resource_id'],$r['_notice_created_at']]]]);
        unset($r['company_id'],$r['customer_id'],$r['guest_name'],$r['first_name'],$r['last_name']);
    }unset($r);
    $token=tenantNoticeSign(['admin'=>(string)$_SESSION['tenant_admin_id'],'company'=>$company,
        'module'=>$service['module'],'service'=>$service['id'],'expires'=>time()+3600,
        'rows'=>array_map(static fn($r)=>[$r['source_type'],$r['resource_id'],$r['_notice_created_at']],$rows)]);
    foreach ($rows as &$row) {
        $row['is_unread'] = true;
        $row['is_pending'] = in_array($row['status'], ['pending', 'waiting'], true);
        unset($row['_notice_created_at']);
    }
    unset($row);
    $unreadCount = count($rows);
    if ($includePending && $offset === 0) {
        $seenKeys = [];
        foreach ($rows as $row) {
            $seenKeys[$row['source_type'] . ':' . $row['resource_id']] = true;
        }
        $extraPending = tenantNoticePendingRows($db, $company, $service, $seenKeys);
        if ($extraPending) {
            $rows = array_merge($rows, $extraPending);
        }
    }
    $snapshot??=tenantNoticeSign(['admin'=>(string)$_SESSION['tenant_admin_id'],'company'=>$company,
        'module'=>$service['module'],'service'=>$service['id'],'expires'=>time()+3600,'rows'=>[],'before'=>$before]);
    return ['rows'=>$rows,'unread_count'=>$unreadCount,'receipt'=>$token,'snapshot'=>$snapshot,'more'=>$more,'next_offset'=>$offset+$unreadCount];
}

function tenantNoticeAcknowledge(PDO $db,string $company,array $tokens): void {
    if (!$tokens || count($tokens)>100) throw new InvalidArgumentException('Åpne listen før du kvitterer.');
    $modules=tenantNotificationModules($db,$company);
    $payloads=array_map(static fn($t)=>tenantNoticeVerify((string)$t,$company),$tokens);
    $service=$payloads[0]['service'];$module=$payloads[0]['module'];
    if (!in_array($module,$modules,true)) throw new TenantAuditException('Du har ikke tilgang til tjenesten.');
    foreach ($payloads as $p) if ($p['service']!==$service || $p['module']!==$module) throw new InvalidArgumentException('Kvitter én tjeneste om gangen.');
    $baseline=tenantNoticeBaseline($db,$company,$module);
    $db->beginTransaction();
    try {
        // Lock the user's module state, not another user's alerts.
        $db->prepare('SELECT id FROM tenant_polling_tracker WHERE company_id=? AND module_source=? AND polling_source=? FOR UPDATE')
            ->execute([$company,$module,'notice-base:'.$_SESSION['tenant_admin_id']]);
        $source='notice-read:'.$_SESSION['tenant_admin_id'].':'.$service;
        $q=$db->prepare('SELECT metadata FROM tenant_polling_tracker WHERE company_id=? AND module_source=? AND polling_source=? FOR UPDATE');
        $q->execute([$company,$module,$source]);$stored=$q->fetchColumn();
        $state=$stored?json_decode($stored,true,32,JSON_THROW_ON_ERROR):['version'=>1,'baseline_at'=>$baseline,'seen'=>[]];
        if (!empty($state['chunks'])) {
            $q=$db->prepare('SELECT metadata FROM tenant_polling_tracker WHERE company_id=? AND module_source=? AND polling_source LIKE ? FOR UPDATE');
            $q->execute([$company,$module,$source.':%']);
            foreach ($q->fetchAll(PDO::FETCH_COLUMN) as $chunk) $state['seen']=array_merge($state['seen'],json_decode($chunk,true,32,JSON_THROW_ON_ERROR)['seen']);
        }
        unset($state['chunks']);
        foreach ($payloads as $p) foreach ($p['rows'] as [$kind,$id,$created]) $state['seen'][$kind.':'.$id]=$created;
        // Compact only before the oldest unread row. Keep this second inclusive:
        // sources store whole-second timestamps, so a concurrent new row must survive.
        [$sql,$params]=tenantNoticeQuery($db,$company,['module'=>$module,'id'=>$service]);
        // Check the prospective state in the query, before writing it into a TEXT column.
        $q=$db->prepare("SELECT MIN(created_at) FROM ($sql) unread_notices
            WHERE JSON_CONTAINS_PATH(?,'one',CONCAT('$.seen.\"',source_type,':',resource_id,'\"'))=0");
        $q->execute(array_merge($params,[json_encode($state,JSON_THROW_ON_ERROR)]));
        $oldest=$q->fetchColumn();$floor=(string)$db->query('SELECT NOW()')->fetchColumn();
        $state['baseline_at']=$oldest && $oldest<$floor?$oldest:$floor;
        $state['seen']=array_filter($state['seen'],static fn($time)=>$time>=$state['baseline_at']);
        // A large partially reviewed backlog must not overflow existing TEXT metadata.
        // Keep bounded chunks in the same existing table, with the same private scope.
        $chunks=array_chunk($state['seen'],200,true) ?: [[]];
        $state['seen']=$chunks[0] ?: (object)[];
        $state['chunks']=count($chunks)-1;
        $db->prepare('DELETE FROM tenant_polling_tracker WHERE company_id=? AND module_source=? AND polling_source LIKE ?')
            ->execute([$company,$module,$source.':%']);
        $save=$db->prepare("INSERT INTO tenant_polling_tracker(id,company_id,module_source,action_type,polling_source,polling_type,polling_status,metadata,last_successful_poll)
            VALUES(?,?,?,'notice_read_state',?,'internal','complete',?,NOW())
            ON DUPLICATE KEY UPDATE metadata=VALUES(metadata),last_successful_poll=NOW()");
        $save->execute([tenantAuditId(),$company,$module,$source,json_encode($state,JSON_THROW_ON_ERROR)]);
        foreach ($chunks as $index=>$seen) if ($index>0) $save->execute([tenantAuditId(),$company,$module,$source.':'.$index,json_encode(['seen'=>$seen],JSON_THROW_ON_ERROR)]);
        $db->prepare('UPDATE tenant_admins SET last_login=GREATEST(COALESCE(last_login,NOW()),NOW()) WHERE id=?')->execute([$_SESSION['tenant_admin_id']]);
        $db->commit();
    } catch(Throwable $e) {if($db->inTransaction())$db->rollBack();throw $e;}
}
