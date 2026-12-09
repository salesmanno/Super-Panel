<?php
declare(strict_types=1);
require_once __DIR__.'/tenant_supervisor.php';

function portalStaffColumns(PDO $db): array {
    $meta=$db->query('SELECT * FROM tenant_staff WHERE 1=0');
    $columns=[];
    for($i=0;$i<$meta->columnCount();$i++) $columns[]=$meta->getColumnMeta($i)['name'];
    return $columns;
}

function portalStaffViewer(PDO $db,string $company,bool $lock=false): array {
    if ($company==='' || $company!==(string)($_SESSION['company_id']??'') || empty($_SESSION['tenant_admin_id'])) {
        throw new DomainException('Logg inn på nytt.');
    }
    $q=$db->prepare('SELECT ta.*
        FROM tenant_admins ta
        JOIN tenant_companies c ON c.id=ta.company_id AND c.is_active=1
        WHERE ta.id=? AND ta.company_id=? AND ta.is_active=1'.($lock?' FOR UPDATE':''));
    $q->execute([(string)$_SESSION['tenant_admin_id'],$company]);
    $viewer=$q->fetch(PDO::FETCH_ASSOC);
    if (!$viewer) throw new DomainException('Logg inn på nytt.');
    return $viewer;
}

function portalStaffFieldLimits(): array {
    return [
        'first_name'=>255,
        'last_name'=>255,
        'email'=>255,
        'phone'=>50,
        'job_title'=>100,
        'department'=>100,
        'address_street'=>255,
        'address_zip'=>50,
        'address_city'=>100,
        'address_state'=>100,
        'address_country'=>100,
        'emergency_contact_name'=>255,
        'emergency_contact_phone'=>50,
    ];
}

function portalStaffFields(array $input,?array $columns=null): array {
    $values = [];
    $limits = portalStaffFieldLimits();
    foreach ($limits as $key=>$max) {
        if ($columns !== null && !in_array($key,$columns,true)) continue;
        $value = $input[$key] ?? '';
        if ($value === null) $value = '';
        if (!is_string($value) || mb_strlen($value) > $max) throw new InvalidArgumentException('Kontroller feltet '.$key.'.');
        $values[$key] = trim($value);
    }
    if (($values['first_name']??'')==='' || ($values['last_name']??'')==='' || !filter_var($values['email']??'',FILTER_VALIDATE_EMAIL)) {
        throw new InvalidArgumentException('Fyll inn fornavn, etternavn og gyldig e-postadresse.');
    }
    return $values;
}

function portalStaffSelectList(PDO $db): string {
    $wanted=['id','first_name','last_name','email','phone','job_title','department',
        'address_street','address_zip','address_city','address_state','address_country',
        'emergency_contact_name','emergency_contact_phone','is_active'];
    $available=portalStaffColumns($db);
    return implode(',',array_values(array_intersect($wanted,$available)));
}

function portalStaffRowVersion(PDO $db,string $company,string $staffId): string {
    $q=$db->prepare('SELECT * FROM tenant_staff WHERE id=? AND company_id=?');
    $q->execute([$staffId,$company]);
    $row=$q->fetch(PDO::FETCH_ASSOC);
    if (!$row) throw new DomainException('Den ansatte finnes ikke i denne bedriften.');
    return hash('sha256',json_encode($row,JSON_THROW_ON_ERROR));
}

function portalStaffList(PDO $db,string $company): array {
    $viewer=portalStaffViewer($db,$company);
    if ((int)$viewer['tenant_supervisor']!==1 && !tenantCompanyManagerAllowed($db,$company)) {
        throw new DomainException('Du har ikke tilgang til ansattlisten.');
    }
    $select=portalStaffSelectList($db);
    $q=$db->prepare("SELECT {$select} FROM tenant_staff WHERE company_id=? ORDER BY is_active DESC,last_name,first_name,id");
    $q->execute([$company]);
    return $q->fetchAll(PDO::FETCH_ASSOC);
}

function portalStaffProfile(PDO $db,string $company,string $staffId): array {
    if ($staffId==='' || strlen($staffId)>36) throw new InvalidArgumentException('Velg en gyldig ansatt.');
    $viewer=portalStaffViewer($db,$company);
    $viewerIsSupervisor=(int)$viewer['tenant_supervisor']===1;
    $selfStaffId=(string)($viewer['tenant_staff_id']??'');
    $isSelf=$selfStaffId!=='' && hash_equals($selfStaffId,$staffId);
    if (!$viewerIsSupervisor && !$isSelf) {
        throw new DomainException('Du kan bare åpne din egen ansattprofil, med mindre du er firmaveileder.');
    }
    $select=portalStaffSelectList($db);
    $q=$db->prepare("SELECT {$select} FROM tenant_staff WHERE id=? AND company_id=? LIMIT 1");
    $q->execute([$staffId,$company]);
    $staff=$q->fetch(PDO::FETCH_ASSOC);
    if (!$staff) throw new DomainException('Den ansatte finnes ikke i denne bedriften.');
    $staff['version']=portalStaffRowVersion($db,$company,$staffId);

    $q=$db->prepare('SELECT * FROM tenant_admins
        WHERE tenant_staff_id=? AND company_id=? ORDER BY is_active DESC, id LIMIT 1');
    $q->execute([$staffId,$company]);
    $accountRow=$q->fetch(PDO::FETCH_ASSOC) ?: null;

    $account=null;
    if ($accountRow) {
        $grants=$db->prepare('SELECT module_id FROM tenant_admin_modules WHERE tenant_admin_id=?');
        $grants->execute([$accountRow['id']]);
        $account=[
            'id'=>(string)$accountRow['id'],
            'username'=>(string)($accountRow['username']??''),
            'email'=>(string)($accountRow['email']??''),
            'is_active'=>(int)($accountRow['is_active']??0)===1,
            'tenant_supervisor'=>(int)($accountRow['tenant_supervisor']??0)===1 ? 1 : 0,
            'modules'=>array_map('strval',$grants->fetchAll(PDO::FETCH_COLUMN)),
        ];
    }

    $q=$db->prepare('SELECT DISTINCT sm.id,sm.name,sm.module_key FROM system_modules sm
        JOIN tenant_company_modules cm ON cm.module_id=sm.id
        WHERE cm.company_id=? AND cm.is_active=1 AND sm.is_active=1
        ORDER BY sm.name');
    $q->execute([$company]);
    $companyModules=$q->fetchAll(PDO::FETCH_ASSOC);
    $viewerEffective=array_map('strval',array_column(tenantEffectiveModules($db,(string)$viewer['id']),'id'));
    $modules=[];
    foreach ($companyModules as $mod) {
        $modId=(string)$mod['id'];
        $key=(string)$mod['module_key'];
        $delegatable=!in_array($key,['website','ditt_nettsted'],true) && in_array($modId,$viewerEffective,true);
        $modules[]=[
            'id'=>$modId,
            'name'=>(string)$mod['name'],
            'module_key'=>$key,
            'delegatable'=>$delegatable,
        ];
    }

    return [
        'staff'=>$staff,
        'account'=>$account,
        'modules'=>$modules,
        'is_self'=>$isSelf,
        'viewer_is_supervisor'=>$viewerIsSupervisor,
        'can_edit'=>true,
        'can_manage_modules'=>$viewerIsSupervisor && $account!==null && $account['tenant_supervisor']===0,
        'can_transfer_supervisor'=>$viewerIsSupervisor && !$isSelf && $account!==null && $account['is_active'] && $account['tenant_supervisor']===0,
        'can_change_own_password'=>$isSelf && $account!==null && $account['is_active'],
        'can_manage_password'=>$viewerIsSupervisor && !$isSelf && $account!==null && $account['is_active'],
        'can_deactivate'=>$viewerIsSupervisor && !$isSelf && (int)($staff['is_active']??0)===1 && ($account===null || $account['tenant_supervisor']===0),
    ];
}

function portalStaffUuid(): string {
    $hex=bin2hex(random_bytes(16));
    return substr($hex,0,8).'-'.substr($hex,8,4).'-4'.substr($hex,13,3).'-a'.substr($hex,17,3).'-'.substr($hex,20);
}

/** Caller owns transaction; all identifiers are server-owned constants. */
function portalStaffChange(PDO $db,string $company,array $input): array {
    if (!$db->inTransaction()) throw new LogicException('Ansattendring krever transaksjon.');
    $viewer=portalStaffViewer($db,$company,true);
    $viewerIsSupervisor=(int)$viewer['tenant_supervisor']===1;
    $isManager=$viewerIsSupervisor || tenantCompanyManagerAllowed($db,$company);
    $selfStaffId=(string)($viewer['tenant_staff_id']??'');
    $q=$db->prepare('SELECT id FROM tenant_companies WHERE id=? FOR UPDATE');
    $q->execute([$company]);

    $action=(string)($input['action'] ?? '');
    $allowedActions=['create','update','deactivate','change_password','set_password','request_password_reset','module_grant','module_revoke','transfer_supervisor'];
    if (!in_array($action,$allowedActions,true)) throw new InvalidArgumentException('Ugyldig ansatthandling.');

    $id=(string)($input['id'] ?? '');
    if ($action!=='create' && ($id==='' || strlen($id)>36)) throw new InvalidArgumentException('Velg en gyldig ansatt.');
    $isSelf=$id!=='' && $selfStaffId!=='' && hash_equals($selfStaffId,$id);

    if (in_array($action,['create','deactivate','set_password','request_password_reset','module_grant','module_revoke','transfer_supervisor'],true) && !$isManager) {
        throw new DomainException('Kun firmaveileder kan utføre denne handlingen.');
    }
    if ($action==='update' && !$isManager && !$isSelf) {
        throw new DomainException('Du kan bare redigere din egen ansattprofil.');
    }
    if ($action==='change_password' && !$isSelf) {
        throw new DomainException('Du kan bare bytte ditt eget passord her.');
    }
    if (in_array($action,['transfer_supervisor','set_password','request_password_reset','module_grant','module_revoke'],true) && !$viewerIsSupervisor) {
        throw new DomainException('Kun firmaveileder kan utføre denne handlingen.');
    }

    if (in_array($action,['change_password','set_password','request_password_reset','module_grant','module_revoke','transfer_supervisor'],true)) {
        $q=$db->prepare('SELECT * FROM tenant_staff WHERE id=? AND company_id=? FOR UPDATE');
        $q->execute([$id,$company]);
        $staff=$q->fetch(PDO::FETCH_ASSOC);
        if (!$staff) throw new DomainException('Den ansatte finnes ikke i denne bedriften.');

        $q=$db->prepare('SELECT * FROM tenant_admins
            WHERE tenant_staff_id=? AND company_id=? ORDER BY is_active DESC, id LIMIT 1 FOR UPDATE');
        $q->execute([$id,$company]);
        $target=$q->fetch(PDO::FETCH_ASSOC);
        if (!$target) throw new DomainException('Den ansatte har ingen tilknyttet Super-bruker.');

        require_once __DIR__.'/tenant_audit.php';
        $targetId=(string)$target['id'];

        if ($action==='change_password') {
            $current=(string)($input['current_password']??'');
            $next=(string)($input['new_password']??'');
            $confirm=(string)($input['confirm_password']??'');
            if ($current==='' || !password_verify($current,(string)($target['password_hash']??''))) {
                throw new InvalidArgumentException('Nåværende passord er feil.');
            }
            if (mb_strlen($next)<12 || strlen($next)>72) {
                throw new InvalidArgumentException('Nytt passord må ha minst 12 tegn og maksimalt 72 byte.');
            }
            if ($confirm!=='' && !hash_equals($next,$confirm)) {
                throw new InvalidArgumentException('Passordene stemmer ikke overens.');
            }
            $hash=password_hash($next,PASSWORD_DEFAULT);
            $db->prepare('UPDATE tenant_admins SET password_hash=? WHERE id=? AND company_id=?')
                ->execute([$hash,$targetId,$company]);
            $db->prepare('UPDATE tenant_admin_sessions SET is_active=0,logout_at=CURRENT_TIMESTAMP
                WHERE tenant_admin_id=? AND is_active=1 AND session_id<>?')
                ->execute([$targetId,session_id()]);
            tenantAuditRecord($db,$company,'company','update','tenant_admins',$targetId,
                (string)$target['username'],[],['operation'=>'self_password_change'],'success',[],tenantAuditActor($db,$company),['password_hash']);
            return ['id'=>$id,'changed'=>true,'message'=>'Passordet ditt er oppdatert.'];
        }

        if ($action==='set_password') {
            $next=(string)($input['new_password']??'');
            if (mb_strlen($next)<12 || strlen($next)>72) {
                throw new InvalidArgumentException('Passordet må ha minst 12 tegn og maksimalt 72 byte.');
            }
            $hash=password_hash($next,PASSWORD_DEFAULT);
            $db->prepare('UPDATE tenant_admins SET password_hash=? WHERE id=? AND company_id=?')
                ->execute([$hash,$targetId,$company]);
            $db->prepare('UPDATE tenant_admin_sessions SET is_active=0,logout_at=CURRENT_TIMESTAMP
                WHERE tenant_admin_id=? AND is_active=1 AND session_id<>?')
                ->execute([$targetId,$targetId===(string)$viewer['id']?session_id():'']);
            tenantAuditRecord($db,$company,'company','update','tenant_admins',$targetId,
                (string)$target['username'],[],['operation'=>'supervisor_password_set'],'success',[],tenantAuditActor($db,$company),['password_hash']);
            return ['id'=>$id,'changed'=>true,'message'=>'Nytt passord er satt for brukeren.'];
        }

        if ($action==='request_password_reset') {
            if ((int)$target['is_active']!==1) throw new DomainException('Brukeren er inaktiv.');
            $recipient=trim((string)($staff['email']?:($target['email']??'')));
            if (!filter_var($recipient,FILTER_VALIDATE_EMAIL)) {
                throw new InvalidArgumentException('Den ansatte mangler en gyldig e-postadresse.');
            }
            $cq=$db->prepare('SELECT name FROM tenant_companies WHERE id=?');
            $cq->execute([$company]);
            $companyName=(string)($cq->fetchColumn() ?: 'din bedrift');
            $staffName=trim((string)($staff['first_name']??'').' '.(string)($staff['last_name']??'')) ?: (string)$target['username'];
            $subject='Forespørsel om passordskifte – '.$companyName;
            $body='<p>Hei '.htmlspecialchars($staffName,ENT_QUOTES,'UTF-8').',</p>'
                .'<p>Firmaveileder i '.htmlspecialchars($companyName,ENT_QUOTES,'UTF-8').' har bedt om at du oppdaterer passordet for Super-kontoen din ('.htmlspecialchars((string)$target['username'],ENT_QUOTES,'UTF-8').').</p>'
                .'<p>Logg inn i portalen og åpne din egen ansattprofil i Om oss for å sette et nytt passord.</p>';
            $queueId=portalStaffUuid();
            $db->prepare('INSERT INTO email_queue (id,company_id,recipient_email,subject,body,module_source,source_id,status,priority)
                VALUES (?,?,?,?,?,?,?,?,?)')
                ->execute([$queueId,$company,$recipient,$subject,$body,'staff_password_reset',$targetId,'queued',2]);
            tenantAuditRecord($db,$company,'company','update','tenant_admins',$targetId,
                (string)$target['username'],[],['operation'=>'request_password_reset','recipient'=>$recipient],'success',[],tenantAuditActor($db,$company));
            return ['id'=>$id,'changed'=>true,'message'=>'Forespørsel om passordskifte er lagt i e-postkøen til '.$recipient.'.'];
        }

        if ($action==='module_grant' || $action==='module_revoke') {
            if ((int)$target['tenant_supervisor']===1) {
                throw new DomainException('Firmaveiledere har automatisk alle bedriftens aktive moduler.');
            }
            $module=(string)($input['module_id']??'');
            if ($module==='' || strlen($module)>36) throw new InvalidArgumentException('Ugyldig modul.');
            $mq=$db->prepare('SELECT sm.id,sm.module_key FROM system_modules sm JOIN tenant_company_modules cm
                ON cm.module_id=sm.id WHERE cm.company_id=? AND sm.id=? AND sm.is_active=1 AND cm.is_active=1');
            $mq->execute([$company,$module]);
            $available=$mq->fetch(PDO::FETCH_ASSOC);
            if (!$available) throw new DomainException('Modulen er ikke aktivert for bedriften.');
            $own=array_map('strval',array_column(tenantEffectiveModules($db,(string)$viewer['id']),'id'));
            if (!in_array($module,$own,true)) throw new DomainException('Du kan ikke tildele tilganger du ikke selv har.');
            if ($action==='module_grant' && in_array($available['module_key'],['website','ditt_nettsted'],true)) {
                throw new DomainException('Firma- og nettstedsadministrasjon kan ikke delegeres.');
            }
            $changed=false;
            if ($action==='module_revoke') {
                $del=$db->prepare('DELETE FROM tenant_admin_modules WHERE tenant_admin_id=? AND module_id=?');
                $del->execute([$targetId,$module]);
                $changed=$del->rowCount()>0;
            } else {
                $chk=$db->prepare('SELECT module_id FROM tenant_admin_modules WHERE tenant_admin_id=? AND module_id=? FOR UPDATE');
                $chk->execute([$targetId,$module]);
                if (!$chk->fetchColumn()) {
                    $db->prepare('INSERT INTO tenant_admin_modules (tenant_admin_id,module_id,granted_by,granted_at) VALUES (?,?,?,CURRENT_TIMESTAMP)')
                        ->execute([$targetId,$module,(string)$viewer['id']]);
                    $changed=true;
                }
            }
            $verify=$db->prepare('SELECT module_id FROM tenant_admin_modules WHERE tenant_admin_id=? AND module_id=?');
            $verify->execute([$targetId,$module]);
            if ((bool)$verify->fetchColumn() !== ($action==='module_grant')) {
                throw new RuntimeException('Modultilgangen kunne ikke bekreftes.');
            }
            if ($changed) {
                tenantAuditRecord($db,$company,'company','update','tenant_admins',$targetId,
                    (string)$target['username'],[],['operation'=>$action,'module_id'=>$module],'success',[],tenantAuditActor($db,$company));
            }
            return ['id'=>$id,'changed'=>$changed];
        }

        if ($action==='transfer_supervisor') {
            if ($isSelf || $targetId===(string)$viewer['id']) {
                throw new DomainException('Du kan ikke overføre firmaveiledertilgang til deg selv.');
            }
            if ((int)$target['is_active']!==1) {
                throw new DomainException('Mottakeren må ha en aktiv Super-bruker.');
            }
            if ((int)$target['tenant_supervisor']===1) {
                throw new DomainException('Brukeren er allerede firmaveileder.');
            }
            $db->prepare('UPDATE tenant_admins SET tenant_supervisor=0 WHERE id=? AND company_id=?')
                ->execute([(string)$viewer['id'],$company]);
            $db->prepare('UPDATE tenant_admins SET tenant_supervisor=1 WHERE id=? AND company_id=?')
                ->execute([$targetId,$company]);

            $vSelf=$db->prepare('SELECT tenant_supervisor FROM tenant_admins WHERE id=? AND company_id=?');
            $vSelf->execute([(string)$viewer['id'],$company]);
            $vTarget=$db->prepare('SELECT tenant_supervisor FROM tenant_admins WHERE id=? AND company_id=?');
            $vTarget->execute([$targetId,$company]);
            if ((int)$vSelf->fetchColumn()!==0 || (int)$vTarget->fetchColumn()!==1) {
                throw new RuntimeException('Overføringen av firmaveiledertilgang kunne ikke bekreftes.');
            }
            tenantAuditRecord($db,$company,'company','update','tenant_admins',$targetId,
                (string)$target['username'],
                ['from_admin_id'=>(string)$viewer['id'],'from_supervisor'=>1,'to_supervisor'=>0],
                ['from_admin_id'=>(string)$viewer['id'],'from_supervisor'=>0,'to_supervisor'=>1],
                'success',[],tenantAuditActor($db,$company));
            return ['id'=>$id,'changed'=>true,'transferred_supervisor'=>true,'message'=>'Firmaveiledertilgangen er overført. Din konto er nå satt til Nei (0) og valgt ansatt er satt til Ja (1).'];
        }
    }

    $old=[];
    if ($action!=='create') {
        $q=$db->prepare('SELECT * FROM tenant_staff WHERE id=? AND company_id=? FOR UPDATE');
        $q->execute([$id,$company]);
        $old=$q->fetch(PDO::FETCH_ASSOC);
        if (!$old) throw new DomainException('Den ansatte finnes ikke i denne bedriften.');
        $version=hash('sha256',json_encode($old,JSON_THROW_ON_ERROR));
        if (!is_string($input['version']??null) || !hash_equals($version,$input['version'])) {
            throw new DomainException('Den ansatte er endret av en annen. Åpne på nytt før lagring.');
        }
    }
    $columns=portalStaffColumns($db);
    if ($action==='deactivate') {
        $q=$db->prepare('SELECT id,tenant_supervisor,is_active FROM tenant_admins WHERE tenant_staff_id=? AND company_id=? FOR UPDATE');
        $q->execute([$id,$company]);
        $accounts=$q->fetchAll(PDO::FETCH_ASSOC);
        foreach ($accounts as $account) {
            if ((int)$account['is_active']===1 && ((int)$account['tenant_supervisor']===1
                || (string)$account['id']===(string)$_SESSION['tenant_admin_id'])) {
                throw new DomainException('En aktiv firmaveileder eller din egen bruker kan ikke fjernes her.');
            }
        }
        $values=['is_active'=>0];
    } else {
        $values=portalStaffFields($input['values']??[],$columns);
        // A deployed optional legacy name must not override the edited names.
        if (in_array('name',$columns,true)) $values['name']=$values['first_name'].' '.$values['last_name'];
    }
    if ($action==='create') {
        $id=portalStaffUuid();
        $values=['id'=>$id,'company_id'=>$company]+$values+['is_active'=>1];
        $insertColumns=array_keys($values);
        $db->prepare('INSERT INTO tenant_staff ('.implode(',',$insertColumns).') VALUES ('.implode(',',array_fill(0,count($insertColumns),'?')).')')
            ->execute(array_values($values));
        $changed=true;
    } else {
        $changed=false;
        foreach($values as $key=>$value) if ((string)($old[$key]??'')!==(string)$value) $changed=true;
        if ($changed) {
            $db->prepare('UPDATE tenant_staff SET '.implode(',',array_map(fn($key)=>$key.'=?',array_keys($values))).' WHERE id=? AND company_id=?')
                ->execute([...array_values($values),$id,$company]);
        }
        if ($action==='deactivate') {
            $q=$db->prepare('UPDATE tenant_admins SET is_active=0 WHERE tenant_staff_id=? AND company_id=? AND is_active=1');
            $q->execute([$id,$company]);
            $changed=$changed || $q->rowCount()>0;
            foreach ($accounts as $account) {
                $db->prepare('UPDATE tenant_admin_sessions SET is_active=0,logout_at=CURRENT_TIMESTAMP WHERE tenant_admin_id=? AND is_active=1')
                    ->execute([$account['id']]);
            }
        }
    }
    if ($changed) {
        require_once __DIR__.'/tenant_audit.php';
        tenantAuditRecord($db,$company,'company',$action==='create'?'create':'update','tenant_staff',$id,
            trim(($values['first_name']??$old['first_name']??'').' '.($values['last_name']??$old['last_name']??'')),
            $old,$values,'success',[],tenantAuditActor($db,$company));
    }
    return ['id'=>$id,'changed'=>$changed];
}
