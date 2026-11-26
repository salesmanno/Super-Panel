<?php
$controlName = trim((string)($adminName ?? 'Bruker')) ?: 'Bruker';
?>
<section id="pwp-control-room" class="pwp-control-room" aria-label="Administrasjonsheader" aria-hidden="true" inert>
    <div class="pwp-control-inner">
        <div class="pwp-control-eyebrow"><span aria-hidden="true"></span> KONTROLLROM <span>·</span> <span id="pwp-control-company"><?= htmlspecialchars((string)($previewData['company']['name'] ?? ''), ENT_QUOTES, 'UTF-8') ?></span>
            <button type="button" data-pwp-admin-close aria-label="Lukk administrasjonsheader">×</button>
        </div>
        <nav id="pwp-admin-links" aria-label="Administrasjonsområder">
            <button type="button" data-pwp-page="about">Bedrift og innstillinger</button>
            <button type="button" data-pwp-page="home">Nyheter</button>
            <button type="button" data-pwp-page="services">Tjenester</button>
            <a href="/auth/logout.php" target="_top">Logg ut</a>
        </nav>
    </div>
</section>
