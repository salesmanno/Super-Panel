<?php
$controlName = trim((string)($adminName ?? 'Bruker')) ?: 'Bruker';
?>
<section id="pwp-control-room" class="pwp-control-room" aria-label="Administrasjonsheader" aria-hidden="true" inert>
    <div class="pwp-control-inner">
        <div class="pwp-control-eyebrow"><span aria-hidden="true"></span><?php if (empty($previewData['experimental'])): ?> KONTROLLROM <span>·</span><?php endif; ?>
            <?php $controlLogo = (string)($previewData['company']['img_url'] ?? '');
            if (!empty($previewData['experimental']) && !empty($previewData['can_manage_company'])): ?>
                <button type="button" class="pwp-control-design" data-pwp-design-settings aria-label="Rediger nettsidens design" title="Designinnstillinger">
                    <?php if (preg_match('~^https?://~i', $controlLogo)): ?>
                    <img class="pwp-control-logo" src="<?= htmlspecialchars($controlLogo, ENT_QUOTES, 'UTF-8') ?>" alt="">
                    <?php else: ?>
                    <span><?= htmlspecialchars((string)($previewData['company']['name'] ?? 'Design'), ENT_QUOTES, 'UTF-8') ?></span>
                    <?php endif; ?>
                </button>
            <?php elseif (!empty($previewData['experimental']) && preg_match('~^https?://~i', $controlLogo)): ?>
                <img class="pwp-control-logo" src="<?= htmlspecialchars($controlLogo, ENT_QUOTES, 'UTF-8') ?>" alt="">
            <?php endif; ?>
            <span id="pwp-control-company"><?= htmlspecialchars((string)($previewData['company']['name'] ?? ''), ENT_QUOTES, 'UTF-8') ?></span>
            <button type="button" data-pwp-admin-close aria-label="Lukk administrasjonsheader">×</button>
        </div>
        <nav id="pwp-admin-links" aria-label="Administrasjonsområder">
            <?php if (empty($previewData['experimental'])): ?>
            <button type="button" data-pwp-page="about">Bedrift og innstillinger</button>
            <button type="button" data-pwp-page="home">Nyheter</button>
            <button type="button" data-pwp-page="services">Tjenester</button>
            <?php endif; ?>
            <a href="/auth/logout.php" target="_top">Logg ut</a>
        </nav>
    </div>
    <section id="pwp-admin-workspace" hidden aria-label="Arbeidsområde">
        <header class="paw-heading">
            <h2 id="paw-title"></h2>
            <div class="paw-actions">
                <button type="button" data-paw-preview aria-label="Lukk arbeidsområdet og gå tilbake til nettsiden">Tilbake til nettsiden</button>
            </div>
        </header>
        <div id="paw-panes" class="dashboard-module-theme"></div>
    </section>
</section>
