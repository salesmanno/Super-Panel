<?php
declare(strict_types=1);
// Server-to-server only. A preview grant confers NO administration/write access.
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('Referrer-Policy: no-referrer');
require_once __DIR__ . '/../includes/expwebpreview.php';
try {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') { http_response_code(405); throw new RuntimeException(); }
    $body = json_decode(file_get_contents('php://input'), true) ?: [];
    $token = (string)($body['token'] ?? '');
    $grant = expPreviewRead($token);
    if (!hash_equals($grant['origin'], (string)($body['origin'] ?? ''))) throw new RuntimeException();
    session_id($grant['session_id']);
    session_start(['use_cookies'=>false, 'use_only_cookies'=>false, 'read_and_close'=>true, 'cache_limiter'=>'']);
    if (($_SESSION['tenant_admin_id'] ?? null) !== $grant['admin_id']
        || ($_SESSION['company_id'] ?? null) !== $grant['company_id']
        || !hash_equals((string)($_SESSION['exp_preview_token'] ?? ''), $token)) throw new RuntimeException();
    // Recheck the real session/account guards too (idle expiry, replacement login,
    // disabled account and changed company), without extending last_activity.
    $_SERVER['HTTP_X_COMPANY_CONTEXT'] = (string)($_SESSION['company_context'] ?? '');
    require_once __DIR__ . '/../config/database.php';
    $db = getDBConnection();
    $q = $db->prepare('SELECT id FROM tenant_admins WHERE id=? AND company_id=? AND is_active=1 AND view_mode=?');
    $q->execute([$grant['admin_id'], $grant['company_id'], 'expwebpreview']);
    if ($q->fetchColumn() === false) throw new RuntimeException();
    unset($grant['session_id'], $grant['admin_id']);
    echo json_encode(['success'=>true,'preview'=>$grant]);
} catch (Throwable $e) {
    if (http_response_code() < 400) http_response_code(403);
    echo json_encode(['success'=>false,'message'=>'Forhåndsvisningstillatelsen er ugyldig eller utløpt.']);
}
