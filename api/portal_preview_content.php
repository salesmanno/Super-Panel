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
    $fields = 'about_us,address_street,address_zip,address_city,address_country';
    $changed = false;
    if ($method === 'POST') {
        $values = previewContentValues($input);
        $db->beginTransaction();
        $query = $db->prepare("SELECT $fields FROM tenant_companies WHERE id = ? FOR UPDATE");
        $query->execute([$company]);
        $before = $query->fetch(PDO::FETCH_ASSOC);
        if (!$before) throw new DomainException('Bedriften finnes ikke.');
        foreach ($values as $key=>$value) if ((string)($before[$key] ?? '') !== $value) $changed = true;
        if ($changed) {
            $assign = implode(', ',array_map(static fn($field)=>"$field = ?",array_keys($values)));
            $query = $db->prepare("UPDATE tenant_companies SET $assign, updated_at = NOW() WHERE id = ?");
            $query->execute([...array_values($values),$company]);
            if (method_exists($db,'markWebsitePreviewChanged')) $db->markWebsitePreviewChanged();
        }
        $db->commit();
        if ($changed) header('X-Portal-Changed: 1');
    }
    $query = $db->prepare("SELECT $fields FROM tenant_companies WHERE id = ? LIMIT 1");
    $query->execute([$company]);
    $row = $query->fetch(PDO::FETCH_ASSOC);
    if (!$row) throw new DomainException('Bedriften finnes ikke.');
    echo json_encode(['success'=>true,'changed'=>$changed,'values'=>$row],JSON_THROW_ON_ERROR);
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
