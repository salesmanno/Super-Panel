<?php
declare(strict_types=1);
session_start();
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: private, no-store');
require_once __DIR__.'/../includes/preview_content.php';
try {
    if (empty($_SESSION['tenant_admin_id']) || empty($_SESSION['company_id'])) {
        http_response_code(401); throw new DomainException('Logg inn på nytt.');
    }
    $method = $_SERVER['REQUEST_METHOD'];
    if (!in_array($method,['GET','POST'],true)) { http_response_code(405); throw new InvalidArgumentException('Bruk GET eller POST.'); }
    $input = [];
    if ($method === 'POST') {
        $input = json_decode(file_get_contents('php://input'),true);
        if (!is_array($input) || !is_string($input['csrf'] ?? null) || empty($_SESSION['entity_form_csrf'])
            || !hash_equals($_SESSION['entity_form_csrf'],$input['csrf'])) {
            http_response_code(403); throw new DomainException('Sikkerhetskontrollen feilet. Last portalen på nytt.');
        }
    }
    require_once __DIR__.'/../config/database.php';
    require_once __DIR__.'/../includes/company_settings_access.php';
    $db = getDBConnection();
    $company = (string) $_SESSION['company_id'];
    companySettingsRequireAccess($db,$company);
    // Client-supplied ids select an object; the authenticated session owns scope.
    $selectedId = $method === 'GET' ? ($_GET['id'] ?? null) : ($input['id'] ?? null);
    $kind = $method === 'GET' ? ($_GET['kind'] ?? '') : ($input['kind'] ?? '');
    if ($kind === 'staff') {
        if ($method !== 'GET') { http_response_code(405); throw new InvalidArgumentException('Ansattvisningen er skrivebeskyttet.'); }
        if (!is_string($selectedId) || $selectedId === '' || strlen($selectedId) > 100) {
            throw new InvalidArgumentException('Velg en gyldig ansatt.');
        }
        $query = $db->prepare('SELECT id FROM tenant_admins WHERE id = ? AND company_id = ? AND is_active = 1 AND tenant_supervisor = 1');
        $query->execute([$_SESSION['tenant_admin_id'],$company]);
        if (!$query->fetchColumn()) throw new DomainException('Du har ikke tilgang til ansattopplysningene.');
        $query = $db->prepare('SELECT id,first_name,last_name,job_title,email,phone,department,is_active FROM tenant_staff WHERE id = ? AND company_id = ? LIMIT 1');
        $query->execute([$selectedId,$company]);
        $staff = $query->fetch(PDO::FETCH_ASSOC);
        if (!$staff) { http_response_code(404); throw new DomainException('Den ansatte finnes ikke i denne bedriften.'); }
        echo json_encode(['success'=>true,'values'=>$staff],JSON_THROW_ON_ERROR);
        exit;
    }
    if ($selectedId !== null && (!is_string($selectedId) || !hash_equals($company,$selectedId))) {
        throw new DomainException('Valget tilhører ikke aktiv bedrift.');
    }
    $fields = 'about_us,contact_email,contact_phone,website,address_street,address_zip,address_city,address_state,address_country';
    $changed = false;
    $values = $method === 'POST' ? previewContentValues($input) : [];
    if ($method === 'POST') $db->beginTransaction();
    $lock = $method === 'POST' ? ' FOR UPDATE' : '';
    $query = $db->prepare("SELECT $fields FROM tenant_companies WHERE id = ?".$lock);
    $query->execute([$company]);
    $row = $query->fetch(PDO::FETCH_ASSOC);
    if (!$row) throw new DomainException('Bedriften finnes ikke.');
    $query = $db->prepare('SELECT about_us_content FROM tenant_website_config WHERE company_id = ?'.$lock);
    $query->execute([$company]);
    $config = $query->fetch(PDO::FETCH_ASSOC) ?: null;
    $query = $db->prepare('SELECT contact_address,seo_title,seo_description,site_title,site_description,seo_keywords,canonical_url FROM tenant_website_general WHERE company_id = ?'.$lock);
    $query->execute([$company]);
    $general = $query->fetch(PDO::FETCH_ASSOC) ?: null;
    $projection = previewContentProjection($row,$config,$general);
    if ($method === 'POST') {
        if (isset($input['expected_source']) && isset($projection['sources'][$kind]) && $input['expected_source'] !== $projection['sources'][$kind]) {
            http_response_code(409); throw new DomainException('Nettsidens datakilde er endret. Lukk og åpne redigeringen på nytt.');
        }
        // SQL identifiers are exclusively server-owned constants.
        $updates = [];
        if ($kind === 'about') {
            $table = $projection['sources']['about'] === 'website' ? 'tenant_website_config' : 'tenant_companies';
            $column = $table === 'tenant_website_config' ? 'about_us_content' : 'about_us';
            $before = $table === 'tenant_website_config' ? $config[$column] : $row[$column];
            if ((string)$before !== $values['about_us']) $updates[$table][$column] = $values['about_us'];
        } elseif ($kind === 'company_seo') {
            if ($general === null) {
                throw new InvalidArgumentException('Opprett websideinnstillinger før du oppdaterer SEO-feltene.');
            }
            foreach ($values as $field=>$value) {
                if ((string)($general[$field] ?? '') !== $value) {
                    $updates['tenant_website_general'][$field] = $value;
                }
            }
        } else {
            foreach ($values as $field=>$value) {
                if ($field === 'contact_address') {
                    if ($general === null && $value !== '') {
                        throw new InvalidArgumentException('Opprett websideinnstillinger før du setter en egen besøksadresse.');
                    }
                    if ($general !== null && (string)($general[$field] ?? '') !== $value) $updates['tenant_website_general'][$field] = $value;
                } elseif ((string)($row[$field] ?? '') !== $value) {
                    $updates['tenant_companies'][$field] = $value;
                }
            }
        }
        foreach ($updates as $table=>$changes) {
            $assign = implode(', ',array_map(static fn($field)=>"$field = ?",array_keys($changes)));
            $where = $table === 'tenant_companies' ? 'id' : 'company_id';
            $db->prepare("UPDATE $table SET $assign, updated_at = NOW() WHERE $where = ?")
                ->execute([...array_values($changes),$company]);
            if ($table === 'tenant_companies') $row = array_replace($row,$changes);
            elseif ($table === 'tenant_website_config') $config = array_replace($config ?? [],$changes);
            else $general = array_replace($general ?? [],$changes);
        }
        $changed = count($updates) > 0;
        if ($changed && method_exists($db,'markWebsitePreviewChanged')) $db->markWebsitePreviewChanged();
        $db->commit();
        if ($changed) header('X-Portal-Changed: 1');
        $projection = previewContentProjection($row,$config,$general);
    }
    echo json_encode(['success'=>true,'changed'=>$changed,...$projection],JSON_THROW_ON_ERROR);
} catch (DomainException $error) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    if (http_response_code() < 400) http_response_code(403);
    echo json_encode(['success'=>false,'message'=>$error->getMessage()]);
} catch (InvalidArgumentException $error) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    if (http_response_code() < 400) http_response_code(422);
    echo json_encode(['success'=>false,'message'=>$error->getMessage()]);
} catch (Throwable $error) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    http_response_code(500);
    error_log('Preview content: '.$error->getMessage());
    echo json_encode(['success'=>false,'message'=>'Kunne ikke behandle endringen. Prøv igjen.']);
}
