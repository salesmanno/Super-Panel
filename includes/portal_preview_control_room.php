<?php
$controlName = trim((string)($adminName ?? 'Bruker')) ?: 'Bruker';
?>
<section id="pwp-control-room" class="pwp-control-room" aria-label="Administrasjonsheader" aria-hidden="true" inert>
    <div class="pwp-control-inner">
        <div class="pwp-control-eyebrow"><span aria-hidden="true"></span> KONTROLLROM <span>·</span> <span id="pwp-control-company"><?= htmlspecialchars((string)($previewData['company']['name'] ?? ''), ENT_QUOTES, 'UTF-8') ?></span>
            <button type="button" data-pwp-admin-close aria-label="Lukk administrasjonsheader">×</button>
        </div>
        <nav id="pwp-admin-links" aria-label="Administrasjonsområder">
            <?php if (empty($previewData['experimental'])): ?>
            <button type="button" data-pwp-page="about">Bedrift og innstillinger</button>
            <button type="button" data-pwp-page="home">Nyheter</button>
            <button type="button" data-pwp-page="services">Tjenester</button>
            <?php endif; ?>
            <?php if (!empty($previewData['experimental']) && array_intersect(['events','rental','membership','sales','reservations','reservation'],$previewKeys)): ?>
            <button type="button" data-pwp-service-catalogue>Tjenester</button>
            <?php endif; ?>
            <a href="/auth/logout.php" target="_top">Logg ut</a>
        </nav>
    </div>
    <section id="pwp-admin-workspace" hidden aria-label="Arbeidsområde">
        <header class="paw-heading">
            <div><small>ADMINISTRASJON</small><h2 id="paw-title"></h2></div>
            <div class="paw-actions">
                <button type="button" data-paw-collapse>Fold sammen</button>
                <button type="button" data-paw-preview>Tilbake til nettsiden</button>
            </div>
        </header>
        <div id="paw-panes" class="dashboard-module-theme"></div>
    </section>
</section>
