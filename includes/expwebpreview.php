<?php
declare(strict_types=1);

/** Short-lived opaque grants; no shared secret or admin cookie crosses origins. */
function expPreviewOrigin(string $host): string {
    $host = strtolower($host);
    if (!preg_match('/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/D', $host)) {
        throw new InvalidArgumentException('Bedriften mangler et gyldig subdomene.');
    }
    if (in_array($host, ['www','super','api'], true)) throw new InvalidArgumentException('Dette subdomenet kan ikke brukes som kundeside.');
    return 'https://' . $host . '.salesman.no';
}

function expPreviewStore(): string {
    $path = sys_get_temp_dir() . '/salesman-exp-preview-' . substr(hash('sha256', __DIR__), 0, 16);
    if (!is_dir($path) && !mkdir($path, 0700, true) && !is_dir($path)) throw new RuntimeException('Forhåndsvisningens tillatelse kunne ikke lagres.');
    if (is_link($path) || (fileperms($path) & 0077) !== 0) throw new RuntimeException('Utrygg lagringsmappe for forhåndsvisning.');
    return $path;
}

function expPreviewGrantPath(string $token): string {
    if (!preg_match('/^[a-f0-9]{64}$/D', $token)) throw new InvalidArgumentException('Ugyldig forhåndsvisningstillatelse.');
    return expPreviewStore() . '/' . hash('sha256', $token) . '.json';
}

function expPreviewIssue(array $grant): string {
    $token = bin2hex(random_bytes(32));
    $path = expPreviewGrantPath($token);
    $oldMask = umask(0077);
    try {
        if (file_put_contents($path, json_encode($grant, JSON_THROW_ON_ERROR), LOCK_EX) === false) {
            throw new RuntimeException('Tillatelsen kunne ikke lagres.');
        }
    } finally { umask($oldMask); }
    // Remove only our expired grants; never traverse arbitrary files.
    foreach (glob(expPreviewStore() . '/*.json') ?: [] as $file) {
        if (filemtime($file) < time() - 1800) @unlink($file);
    }
    return $token;
}

function expPreviewRead(string $token): array {
    $path = expPreviewGrantPath($token);
    $raw = is_file($path) && !is_link($path) ? file_get_contents($path) : false;
    $grant = $raw === false ? null : json_decode($raw, true);
    if (!is_array($grant) || ($grant['expires_at'] ?? 0) <= time()) {
        if (is_file($path)) @unlink($path);
        throw new InvalidArgumentException('Forhåndsvisningstillatelsen er utløpt. Koble til på nytt.');
    }
    return $grant;
}
