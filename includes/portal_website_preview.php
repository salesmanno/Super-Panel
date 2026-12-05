<?php
// Included only from the authenticated dashboard, after delegated modules load.
require_once __DIR__ . '/portal_website_preview_data.php';
require_once __DIR__ . '/entity_form_fields.php';
$previewData = portalWebsitePreviewData($db, (string)$_SESSION['company_id'], $allUserModules, $allModules);
$previewData['payment_csrf'] = entityFormCsrfToken();
$previewKeys = array_column($previewData['modules'], 'module_key');
$previewData['is_supervisor'] = $isSupervisor;
$previewData['can_manage_company'] = tenantCompanyManagerAllowed($db,(string)$_SESSION['company_id']);
$previewData['experimental'] = ($portalMode ?? '') === 'expwebpreview';
?>
<link rel="stylesheet" href="/assets/portal-website-preview.css?v=<?= filemtime(__DIR__.'/../assets/portal-website-preview.css') ?>">
<link rel="stylesheet" href="/assets/entity-form-fields.css?v=<?= filemtime(__DIR__.'/../assets/entity-form-fields.css') ?>">
<link rel="stylesheet" href="/assets/portal-preview-settings.css?v=<?= filemtime(__DIR__.'/../assets/portal-preview-settings.css') ?>">
<link rel="stylesheet" href="/assets/portal-admin-header.css?v=<?= filemtime(__DIR__.'/../assets/portal-admin-header.css') ?>">
<link rel="stylesheet" href="/assets/portal-admin-workspace.css?v=<?= filemtime(__DIR__.'/../assets/portal-admin-workspace.css') ?>">
<link rel="stylesheet" href="/assets/portal-creation-wizard.css?v=<?= filemtime(__DIR__.'/../assets/portal-creation-wizard.css') ?>">
<link rel="stylesheet" href="/assets/portal-news-editor.css?v=<?= filemtime(__DIR__.'/../assets/portal-news-editor.css') ?>">
<link rel="stylesheet" href="/assets/portal-promotion.css?v=<?= filemtime(__DIR__.'/../assets/portal-promotion.css') ?>">
<link rel="stylesheet" href="/assets/portal-service-catalogue.css?v=<?= filemtime(__DIR__.'/../assets/portal-service-catalogue.css') ?>">
<section id="portal-website-preview" aria-label="Kundesidelignende administrasjon">
    <?php if ($previewData['experimental']): ?>
    <link rel="stylesheet" href="/assets/expwebpreview.css?v=<?= filemtime(__DIR__.'/../assets/expwebpreview.css') ?>">
    <div id="exp-preview-stage">
        <iframe id="exp-preview-frame" name="exp-preview-frame" title="Bedriftens faktiske kundeside – tellingsfri forhåndsvisning"
            referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-forms allow-modals" hidden></iframe>
        <section id="exp-preview-loading" role="status" aria-live="polite">
            <div class="exp-loader-mark" aria-hidden="true"><span></span><span></span><span></span></div>
            <p class="exp-eyebrow">EKTE KUNDESIDE · FORHÅNDSVISNING</p>
            <h1 id="exp-preview-heading">Kobler til nettsiden</h1>
            <p id="exp-preview-status">Oppretter en sikker, tellingsfri visning.</p>
            <button type="button" id="exp-preview-retry" hidden>Prøv igjen</button>
            <a id="exp-preview-legacy" href="/pages/company_dashboard.php?portal_view=legacy" target="_top" hidden>Åpne i legacy</a>
        </section>
    </div>
    <button type="button" id="exp-preview-enable" aria-label="Enable – vis kontrolløya og aktiver admin">Enable <span aria-hidden="true">↗</span></button>
    <button type="button" id="exp-preview-badge" data-pwp-admin-open aria-controls="pwp-control-room" aria-expanded="false"><span aria-hidden="true"></span><span id="exp-preview-state">Admin</span></button>
    <?php if (!empty($previewData['can_manage_company'])): ?>
    <button type="button" id="exp-preview-website-settings" aria-label="Nettstedsinnstillinger" title="Nettstedsinnstillinger" hidden><i class="bi bi-gear" aria-hidden="true"></i></button>
    <div id="exp-preview-staff-tools" aria-label="Administrer ansatte"></div>
    <?php endif; ?>
    <?php endif; ?>
    <?php include __DIR__.'/portal_preview_control_room.php'; ?>
    <header class="pwp-brand">
        <div class="pwp-brand-identity"><img id="pwp-logo" alt="Åpne administrasjon" data-pwp-admin-open role="button" tabindex="0" hidden><strong id="pwp-company-name"></strong></div>
    </header>
    <nav class="pwp-site-nav" aria-label="Sidenavigasjon">
        <button type="button" data-pwp-page="about">Om oss</button>
        <button type="button" data-pwp-page="home" aria-current="page">Hjem</button>
        <button type="button" data-pwp-page="services">Tjenester</button>
    </nav>
    <div id="pwp-errors" role="status"></div>
    <div id="pwp-content" class="pwp-content"></div>
    <footer class="pwp-footer"><strong id="pwp-footer-company"></strong><span id="pwp-contact"></span></footer>
    <div class="pwp-island" role="group" aria-label="Handling ved trykk på innhold">
        <button type="button" data-pwp-island-step="-1" aria-label="Forrige handlinger">‹</button>
        <button type="button" data-pwp-mode="read" aria-pressed="true">Se på</button>
        <button type="button" data-pwp-mode="edit" aria-pressed="false">Rediger</button>
        <?php if ($previewData['experimental']): ?>
        <button type="button" data-pwp-mode="notices" aria-pressed="false" hidden>Se mer</button>
        <?php endif; ?>
        <?php if (empty($previewData['experimental']) && in_array('membership', $previewKeys, true)): ?>
        <button type="button" data-pwp-mode="benefits" aria-pressed="false" hidden>Fordeler</button>
        <?php endif; ?>
        <button type="button" data-pwp-mode="fields" aria-pressed="false" hidden>Skjemafelt</button>
        <button type="button" data-pwp-mode="payments" aria-pressed="false" hidden>Betalingsmetoder</button>
        <button type="button" id="pwp-new" aria-expanded="false" aria-controls="pwp-create-menu">＋ Ny</button>
        <button type="button" data-pwp-island-step="1" aria-label="Neste handlinger">›</button>
        <?php if ($previewData['experimental']): ?>
        <button type="button" id="exp-preview-disable" aria-label="Disable – skjul kontrolløya og bruk kundesiden">Disable</button>
        <?php endif; ?>
    </div>
    <div id="pwp-create-menu" class="pwp-create-menu" aria-label="Opprett tjeneste" hidden></div>
    <script type="application/json" id="pwp-data"><?= json_encode($previewData, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_INVALID_UTF8_SUBSTITUTE) ?></script>
</section>
<dialog id="pwp-dialog" aria-labelledby="pwp-dialog-title">
    <div class="pwp-dialog-shell dashboard-module-theme">
        <header class="pwp-dialog-head">
            <h2 id="pwp-dialog-title"></h2>
            <button type="button" id="pwp-dialog-close" aria-label="Lukk vinduet">×</button>
        </header>
        <div class="pwp-dialog-body" id="pwp-dialog-body"></div>
    </div>
</dialog>
