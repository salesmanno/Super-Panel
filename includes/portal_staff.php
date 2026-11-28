<?php
declare(strict_types=1);
require_once __DIR__.'/tenant_supervisor.php';

function portalStaffFields(array $input): array {
    $values = [];
    foreach (['first_name'=>255,'last_name'=>255,'email'=>255,'phone'=>50,'job_title'=>100,'department'=>100] as $key=>$max) {
        $value = $input[$key] ?? '';
        if (!is_string($value) || mb_strlen($value) > $max) throw new InvalidArgumentException('Kontroller feltet '.$key.'.');
        $values[$key] = trim($value);
    }
    if ($values['first_name']==='' || $values['last_name']==='' || !filter_var($values['email'],FILTER_VALIDATE_EMAIL)) {
        throw new InvalidArgumentException('Fyll inn fornavn, etternavn og gyldig e-postadresse.');
    }
    return $values;
}

function portalStaffList(PDO $db,string $company): array {
    tenantRequireCompanyManager($db,$company);
    $q=$db->prepare('SELECT id,first_name,last_name,email,phone,job_title,department,is_active
        FROM tenant_staff WHERE company_id=? ORDER BY is_active DESC,last_name,first_name,id');
    $q->execute([$company]);
    return $q->fetchAll(PDO::FETCH_ASSOC);
}

/** Caller owns transaction; all identifiers are server-owned constants. */
function portalStaffChange(PDO $db,string $company,array $input): array {
    if (!$db->inTransaction()) throw new LogicException('Ansattendring krever transaksjon.');
    $db->prepare('SELECT id FROM tenant_admins WHERE id=? AND company_id=? FOR UPDATE')
        ->execute([(string)$_SESSION['tenant_admin_id'],$company]);
    tenantRequireCompanyManager($db,$company);
    $q=$db->prepare('SELECT id FROM tenant_companies WHERE id=? FOR UPDATE');
    $q->execute([$company]);
    $action=$input['action'] ?? '';
    if (!in_array($action,['create','update','deactivate'],true)) throw new InvalidArgumentException('Ugyldig ansatthandling.');
    $id=$input['id'] ?? '';
    if (!is_string($id) || strlen($id)>36) throw new InvalidArgumentException('Velg en gyldig ansatt.');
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
        $values=portalStaffFields($input['values']??[]);
        // A deployed optional legacy name must not override the edited names.
        $meta=$db->query('SELECT * FROM tenant_staff WHERE 1=0');
        $columns=[];
        for($i=0;$i<$meta->columnCount();$i++) $columns[]=$meta->getColumnMeta($i)['name'];
        if (in_array('name',$columns,true)) $values['name']=$values['first_name'].' '.$values['last_name'];
    }
    if ($action==='create') {
        $hex=bin2hex(random_bytes(16));
        $id=substr($hex,0,8).'-'.substr($hex,8,4).'-4'.substr($hex,13,3).'-a'.substr($hex,17,3).'-'.substr($hex,20);
        $values=['id'=>$id,'company_id'=>$company]+$values+['is_active'=>1];
        $columns=array_keys($values);
        $db->prepare('INSERT INTO tenant_staff ('.implode(',',$columns).') VALUES ('.implode(',',array_fill(0,count($columns),'?')).')')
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
