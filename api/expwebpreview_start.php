<?php
declare(strict_types=1);
session_start();
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('Referrer-Policy: no-referrer');
require_once __DIR__ . '/../includes/expwebpreview.php';
try {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') { http_response_code(405); throw new InvalidArgumentException('Bruk POST.'); }
    if (empty($_SESSION['tenant_admin_id']) || empty($_SESSION['company_id'])) { http_response_code(401); throw new InvalidArgumentException('Logg inn på nytt.'); }
    $body = json_decode(file_get_contents('php://input'), true) ?: [];
    if (empty($_SESSION['entity_form_csrf']) || !is_string($body['csrf'] ?? null)
        || !hash_equals($_SESSION['entity_form_csrf'], $body['csrf'])) {
        http_response_code(403); throw new InvalidArgumentException('Sikkerhetskontrollen feilet. Last portalen på nytt.');
    }
    require_once __DIR__ . '/../config/database.php';
    $db = getDBConnection();
    $q = $db->prepare('SELECT c.subdomain FROM tenant_companies c JOIN tenant_admins a ON a.company_id=c.id
        WHERE a.id=? AND c.id=? AND a.is_active=1 AND c.is_active=1 AND a.view_mode=?');
    $q->execute([$_SESSION['tenant_admin_id'], $_SESSION['company_id'], 'expwebpreview']);
    $subdomain = $q->fetchColumn();
    if ($subdomain === false) { http_response_code(403); throw new InvalidArgumentException('Forhåndsvisningen er ikke aktivert for denne brukeren og bedriften.'); }
    $target = expPreviewOrigin((string)$subdomain);
    // Origin is supplied by the browser and must equal this same-origin request.
    $origin = (string)($_SERVER['HTTP_ORIGIN'] ?? '');
    $parsed = parse_url($origin);
    if (!$parsed || !in_array($parsed['scheme'] ?? '', ['https','http'], true)
        || ($parsed['host'] . (isset($parsed['port']) ? ':' . $parsed['port'] : '')) !== ($_SERVER['HTTP_HOST'] ?? '')
        || isset($parsed['user']) || isset($parsed['path']) || isset($parsed['query']) || isset($parsed['fragment'])) {
        http_response_code(403); throw new InvalidArgumentException('Ugyldig portaladresse.');
    }
    if (!empty($_SESSION['exp_preview_token'])) @unlink(expPreviewGrantPath($_SESSION['exp_preview_token']));
    $channel = bin2hex(random_bytes(24));
    $expires = time() + 1200;
    $token = expPreviewIssue([
        'session_id'=>session_id(), 'admin_id'=>$_SESSION['tenant_admin_id'],
        'company_id'=>$_SESSION['company_id'], 'origin'=>$target, 'portal_origin'=>$origin,
        'channel'=>$channel, 'expires_at'=>$expires, 'issued_at'=>time(),
    ]);
    $_SESSION['exp_preview_token'] = $token;
    echo json_encode(['success'=>true, 'entry'=>$target.'/__expwebpreview/entry.php',
        'origin'=>$target, 'token'=>$token, 'channel'=>$channel, 'expires_at'=>$expires]);
} catch (Throwable $e) {
    if (http_response_code() < 400) http_response_code($e instanceof InvalidArgumentException ? 400 : 500);
    if (!($e instanceof InvalidArgumentException)) error_log('Expwebpreview start failed: '.$e->getMessage());
    echo json_encode(['success'=>false,'message'=>$e instanceof InvalidArgumentException ? $e->getMessage() : 'Forhåndsvisningen kunne ikke startes. Prøv igjen.']);
}
