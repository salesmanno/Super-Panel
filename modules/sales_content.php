<link rel="stylesheet" href="/assets/sales-admin.css?v=<?=substr(hash_file('sha256',__DIR__.'/../assets/sales-admin.css'),0,12)?>">
<link rel="stylesheet" href="/assets/sales-online-orders.css?v=<?=substr(hash_file('sha256',__DIR__.'/../assets/sales-online-orders.css'),0,12)?>">
<div class="module-content sales-admin" id="sales-admin">
  <section id="sales-varesalg" class="subtab-content active" aria-label="Kasse">
    <header class="sales-heading">
      <div><span class="sales-kicker">Salgsrom</span><h2>Kasse</h2><p>Raskt salg. Ryddig oppgjør.</p></div>
      <div class="sales-heading-actions"><button class="btn btn-outline-primary" type="button" id="sales-register-open"><i class="bi bi-shop-window" aria-hidden="true"></i> Kassepunkt <span id="sales-register-status" class="sales-register-status">Laster…</span></button>
      <button class="btn btn-outline-primary" type="button" id="sales-fullscreen" aria-pressed="false"><i class="bi bi-arrows-fullscreen" aria-hidden="true"></i> Fullskjerm</button></div>
    </header>
    <div class="sales-checkout-layout">
      <section class="sales-catalog" aria-label="Produktkatalog">
        <div class="sales-catalog-tools">
          <label class="sales-search"><i class="bi bi-search" aria-hidden="true"></i><span class="visually-hidden">Søk produkter</span><input id="sales-search" type="search" placeholder="Søk produkter" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
          <label class="sales-search sales-scan"><i class="bi bi-upc-scan" aria-hidden="true"></i><span class="visually-hidden">Skann strekkode</span><input id="sales-scanner" type="text" placeholder="Skann strekkode" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
          <button class="btn btn-sm btn-outline-secondary" type="button" id="sales-refresh-products" aria-label="Last produkter på nytt"><i class="bi bi-arrow-clockwise" aria-hidden="true"></i></button>
        </div>
        <div id="sales-scan-message" class="sales-inline-message" role="status" aria-live="polite"></div>
        <div id="sales-register-gate" class="sales-register-gate" role="status" hidden></div>
        <div id="sales-products" class="sales-product-grid" aria-live="polite"><div class="sales-skeleton" aria-label="Laster produkter"></div><div class="sales-skeleton"></div><div class="sales-skeleton"></div><div class="sales-skeleton"></div></div>
      </section>
      <aside class="sales-cart-panel" id="sales-cart-panel" aria-label="Handlekurv">
        <div class="sales-cart-head"><div><span class="sales-kicker">Aktivt salg</span><h3>Handlekurv <span id="sales-cart-count" class="sales-count">0</span></h3><span class="sales-period-caption" id="sales-period-caption"></span><span class="sales-cashier-caption" id="sales-cashier-caption"></span></div><button id="sales-fullscreen-exit" class="btn btn-sm btn-outline-secondary d-none" type="button">Lukk fullskjerm</button></div>
        <div id="sales-cart-lines" class="sales-cart-lines" aria-live="polite"><div class="sales-empty"><strong>Ingen varer ennå</strong><span>Velg et produkt for å starte salget.</span></div></div>
        <div class="sales-totals"><div><span>Delsum</span><strong id="sales-subtotal">0,00 kr</strong></div><div id="sales-tax-row"><span>Mva</span><strong id="sales-tax">0,00 kr</strong></div><div class="sales-grand-total"><span>Å betale</span><strong id="sales-total">0,00 kr</strong></div></div>
        <div class="sales-payment">
          <span class="form-label" id="sales-payment-label">Betalingsmåte</span>
          <div id="sales-method-buttons" class="sales-method-buttons" role="group" aria-labelledby="sales-payment-label"></div>
          <div id="sales-method-note" class="sales-method-note" aria-live="polite"></div>
          <div id="sales-cash-panel">
            <label class="form-label mt-3" for="sales-tendered">Mottatt kontant</label>
            <div class="input-group"><input id="sales-tendered" class="form-control" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0,00" autocomplete="off"><span class="input-group-text">kr</span></div>
            <div class="sales-cash-shortcuts" aria-label="Hurtigbeløp"><button type="button" data-cash="5000">50</button><button type="button" data-cash="10000">100</button><button type="button" data-cash="20000">200</button><button type="button" data-cash="50000">500</button><button type="button" data-cash="100000">1000</button></div>
            <div class="sales-change"><span>Vekslepenger</span><strong id="sales-change">0,00 kr</strong></div>
          </div>
          <div id="sales-payment-status" class="sales-payment-status" role="status" aria-live="polite" hidden></div>
          <button id="sales-open-payment" type="button" class="btn btn-outline-primary w-100 mt-2" hidden>Åpne betalingsvindu</button>
          <button id="sales-checkout" type="button" class="btn btn-success w-100 mt-3" disabled>Bekreft kontantsalg</button>
          <button id="sales-cancel-payment" type="button" class="btn btn-outline-danger w-100 mt-2" hidden>Be om avbryt betaling</button>
          <button id="sales-open-recovered-receipt" type="button" class="btn btn-outline-primary w-100 mt-2" hidden>Vis siste kvittering</button>
          <button id="sales-next-customer" type="button" class="btn btn-outline-secondary w-100 mt-2" hidden>Neste kunde</button>
          <div id="sales-cart-error" class="sales-error" role="alert" hidden></div>
        </div>
      </aside>
    </div>
    <div class="sales-quick-actions" aria-label="Kasseverktøy">
      <span>Kasseverktøy</span>
      <button type="button" class="btn btn-outline-primary" id="sales-quick-reports"><i class="bi bi-journal-text" aria-hidden="true"></i> Rapporter</button>
      <button type="button" class="btn btn-outline-secondary" id="sales-quick-settlement"><i class="bi bi-calculator" aria-hidden="true"></i> Oppgjør</button>
    </div>
  </section>

  <section id="sales-items" class="subtab-content" style="display:none" aria-label="Produkter og lager">
    <header class="sales-heading"><div><span class="sales-kicker">Katalog og beholdning</span><h2>Produkter og lager</h2><p>Hold varedata og tilgjengelighet oppdatert.</p></div><button class="btn btn-primary" id="sales-new-product" type="button"><i class="bi bi-plus-lg" aria-hidden="true"></i> Nytt produkt</button></header>
    <div class="sales-admin-tools"><label class="sales-search"><i class="bi bi-search" aria-hidden="true"></i><span class="visually-hidden">Søk i produkter</span><input id="sales-admin-search" type="search" placeholder="Finn et produkt" autocomplete="off"></label><span id="sales-product-total" class="sales-muted"></span></div>
    <div id="sales-admin-list" class="sales-admin-list"><div class="sales-skeleton"></div><div class="sales-skeleton"></div></div>
  </section>

  <section id="sales-transactions" class="subtab-content" style="display:none" aria-label="Salg">
    <header class="sales-heading"><div><span class="sales-kicker">Ordreoversikt</span><h2>Salgsordre</h2><p>Hold nettbestillinger og kassasalg tydelig adskilt.</p></div><button type="button" class="btn btn-outline-primary" id="sales-refresh-orders"><i class="bi bi-arrow-clockwise" aria-hidden="true"></i> Oppdater</button></header>
    <nav class="sales-order-filters" aria-label="Filtrer salgsordre">
      <button type="button" data-sales-order-filter="all" aria-pressed="true">Alle</button>
      <button type="button" data-sales-order-filter="online" aria-pressed="false">Nett</button>
      <button type="button" data-sales-order-filter="kiosk" aria-pressed="false">Kasse</button>
    </nav>
    <div class="sales-ledger-wrap"><table class="table sales-ledger"><thead><tr><th>Ordre</th><th>Tidspunkt</th><th>Betaling</th><th>Status</th><th class="text-end">Sum</th><th></th></tr></thead><tbody id="sales-orders"><tr><td colspan="6"><div class="sales-skeleton"></div></td></tr></tbody></table></div>
  </section>

  <?php include __DIR__.'/sales_online_offers.php'; ?>
  <div class="sales-dialog" id="sales-dialog" hidden role="presentation">
    <div class="sales-dialog-backdrop"></div>
    <section class="sales-dialog-card" role="dialog" aria-modal="true" aria-labelledby="sales-dialog-title" tabindex="-1">
      <header class="sales-dialog-head"><div><span class="sales-kicker" id="sales-dialog-kicker">Salg</span><h2 id="sales-dialog-title"></h2></div><button type="button" class="sales-dialog-close" data-close-dialog aria-label="Lukk">×</button></header>
      <div id="sales-dialog-body" class="sales-dialog-body"></div>
      <footer id="sales-dialog-foot" class="sales-dialog-foot"></footer>
    </section>
  </div>
</div>
<script src="/assets/entity-form-fields.js?v=<?= filemtime(__DIR__.'/../assets/entity-form-fields.js') ?>"></script>
<script src="/assets/sales-online-orders.js?v=<?=substr(hash_file('sha256',__DIR__.'/../assets/sales-online-orders.js'),0,12)?>" defer></script>
<script src="/assets/sales-admin.js?v=<?=substr(hash_file('sha256',__DIR__.'/../assets/sales-admin.js'),0,12)?>" defer></script>
