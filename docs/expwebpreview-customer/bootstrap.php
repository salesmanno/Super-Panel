<?php
declare(strict_types=1);

/**
 * CUSTOMER PROJECT INTEGRATION. Include before tracking/side effects/output
 * on EVERY public page and API, and render client() before site scripts.
 * This file grants no write privileges and must not be installed as portal auth.
 */
function expCustomerConfig(): array {
    static $config;
    if ($config === null) {
        if (!is_file(__DIR__.'/config.php')) throw new RuntimeException('Kundesidens preview-kobling er ikke konfigurert.');
        $config = require __DIR__.'/config.php';
        $origin = $config['portal_origin'] ?? '';
        if (!is_string($origin) || !preg_match('~^https://[a-z0-9.-]+$~D', $origin)
            || empty($config['integration_ready'])) {
            throw new RuntimeException('Kundesidens tellingsfritak og innsendingssperrer er ikke bekreftet installert.');
        }
    }
    return $config;
}
function expCustomerSession(): void {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    $config = expCustomerConfig();
    if (!empty($config['session_bootstrap'])) require_once $config['session_bootstrap'];
    if (session_status() !== PHP_SESSION_ACTIVE) session_start();
}
function expCustomerOrigin(): string {
    $host = strtolower((string)($_SERVER['HTTP_HOST'] ?? ''));
    if (!preg_match('/^[a-z0-9-]+\\.salesman\\.no$/D', $host)) throw new RuntimeException('Ugyldig kundesideadresse.');
    return 'https://'.$host;
}
function expCustomerVerify(string $token): array {
    if (!preg_match('/^[a-f0-9]{64}$/D', $token)) throw new RuntimeException('Ugyldig preview-tillatelse.');
    $config = expCustomerConfig();
    $curl = curl_init($config['portal_origin'].'/api/expwebpreview_verify.php');
    curl_setopt_array($curl, [
        CURLOPT_POST=>true, CURLOPT_POSTFIELDS=>json_encode(['token'=>$token,'origin'=>expCustomerOrigin()],JSON_THROW_ON_ERROR),
        CURLOPT_HTTPHEADER=>['Content-Type: application/json'], CURLOPT_RETURNTRANSFER=>true,
        CURLOPT_CONNECTTIMEOUT=>4, CURLOPT_TIMEOUT=>8, CURLOPT_FOLLOWLOCATION=>false,
        CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS,
    ]);
    $raw = curl_exec($curl);
    $status = curl_getinfo($curl,CURLINFO_HTTP_CODE);
    curl_close($curl);
    $result = is_string($raw) ? json_decode($raw,true) : null;
    if ($status !== 200 || empty($result['success']) || empty($result['preview'])) throw new RuntimeException('Preview-tillatelsen kunne ikke bekreftes. Åpne forhåndsvisningen på nytt fra portalen.');
    $preview = $result['preview'];
    if (($preview['origin'] ?? '') !== expCustomerOrigin()
        || ($preview['portal_origin'] ?? '') !== $config['portal_origin']
        || ($preview['expires_at'] ?? 0) <= time()) throw new RuntimeException('Preview tilhører ikke denne nettsiden.');
    return $preview;
}
function expCustomerHeaders(string $portal): void {
    header('Cache-Control: private, no-store, max-age=0');
    header('Referrer-Policy: no-referrer');
    // Adjust server-level SAMEORIGIN/X-Frame-Options too, ONLY for valid preview.
    header_remove('X-Frame-Options');
    header("Content-Security-Policy: frame-ancestors ".$portal);
    header('X-Robots-Tag: noindex, nofollow, noarchive');
}
function expCustomerRequested(): bool {
    return isset($_GET['_exp_preview']) || isset($_SERVER['HTTP_X_EXP_PREVIEW_CONTEXT']);
}
function expCustomerContext(): ?array {
    static $resolved = false, $context = null;
    if ($resolved) return $context;
    if (!expCustomerRequested()) { $resolved = true; return null; }
    try {
        expCustomerSession();
        $channel = (string)($_GET['_exp_preview'] ?? $_SERVER['HTTP_X_EXP_PREVIEW_CONTEXT'] ?? '');
        if (!preg_match('/^[a-f0-9]{48}$/D',$channel)) throw new RuntimeException('Ugyldig preview-kontekst.');
        $stored = $_SESSION['exp_previews'][$channel] ?? null;
        if (!is_array($stored) || empty($stored['token'])) throw new RuntimeException('Preview-økten finnes ikke. Koble til på nytt fra portalen.');
        // Verify on each server request: logout, company change and revocation
        // take effect before any rendering, counting or side effects.
        $context = expCustomerVerify($stored['token']);
        if (($context['channel'] ?? '') !== $channel) throw new RuntimeException('Feil preview-kontekst.');
        expCustomerHeaders($context['portal_origin']);
        $resolved = true;
        return $context;
    } catch (Throwable $error) {
        http_response_code(403);
        header('Cache-Control: no-store');
        header('Content-Type: text/plain; charset=utf-8');
        exit('Forhåndsvisningen kunne ikke bekreftes. Koble til på nytt fra portalen.');
    }
}
function expCustomerIsPreview(): bool { return expCustomerContext() !== null; }

/** Call after resolving the tenant, BEFORE its data is read/rendered. */
function expCustomerGuard(string $companyId): void {
    $context = expCustomerContext();
    if (!$context) return;
    if (!hash_equals((string)$context['company_id'], $companyId)) {
        http_response_code(403); exit('Forhåndsvisningen tilhører en annen bedrift.');
    }
}
/** Must guard all business mutation endpoints, including mutating GET routes. */
function expCustomerBlockWrites(): void {
    if (expCustomerIsPreview()) {
        http_response_code(409);
        header('Content-Type: application/json; charset=utf-8');
        exit(json_encode(['success'=>false,'message'=>'Innsending er sperret i forhåndsvisningen.']));
    }
}
function expCustomerClient(): void {
    $context = expCustomerContext();
    if (!$context) return;
    $client = ['channel'=>$context['channel'],'portalOrigin'=>$context['portal_origin'],
        'expiresAt'=>$context['expires_at'],'trackingSuppressed'=>true,'writesBlocked'=>true];
    echo '<script id="exp-customer-context" type="application/json">',
        json_encode($client,JSON_HEX_TAG|JSON_HEX_AMP|JSON_HEX_APOS|JSON_HEX_QUOT),'</script>',
        '<script src="/__expwebpreview/inline-editor.js"></script>',
        '<script src="/__expwebpreview/bridge.js"></script>';
}
