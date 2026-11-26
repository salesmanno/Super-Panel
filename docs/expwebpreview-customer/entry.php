<?php
declare(strict_types=1);
require_once __DIR__.'/bootstrap.php';
header('Cache-Control: no-store');
header('Referrer-Policy: no-referrer');
header('X-Robots-Tag: noindex, nofollow');
try {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') throw new RuntimeException('Åpne forhåndsvisningen fra bedriftsportalen.');
    $token = (string)($_POST['token'] ?? '');
    $context = expCustomerVerify($token);
    // The browser POST must originate in the authorized portal.
    if (!hash_equals($context['portal_origin'], (string)($_SERVER['HTTP_ORIGIN'] ?? ''))) throw new RuntimeException('Ugyldig avsender.');
    expCustomerSession();
    foreach ($_SESSION['exp_previews'] ?? [] as $key=>$old) {
        if (($old['expires_at'] ?? 0) <= time()) unset($_SESSION['exp_previews'][$key]);
    }
    $_SESSION['exp_previews'][$context['channel']] = ['token'=>$token,'expires_at'=>$context['expires_at']];
    $path = (string)($_POST['return_path'] ?? '/');
    $parts = parse_url($path);
    if (!$parts || isset($parts['host']) || isset($parts['scheme']) || !str_starts_with($path,'/')
        || str_starts_with($path,'//') || preg_match('/[\\x00-\\x20\\\\\\\\]/',$path)
        || str_starts_with($parts['path'] ?? '', '/__expwebpreview/')) $parts = ['path'=>'/'];
    parse_str($parts['query'] ?? '', $query);
    $query['_exp_preview'] = $context['channel'];
    $destination = ($parts['path'] ?? '/').'?'.http_build_query($query)
        .(isset($parts['fragment']) ? '#'.rawurlencode(rawurldecode($parts['fragment'])) : '');
    expCustomerHeaders($context['portal_origin']);
    session_write_close();
    header('Location: '.$destination,true,303);
} catch (Throwable $error) {
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Forhåndsvisning kunne ikke startes. '.$error->getMessage();
}
