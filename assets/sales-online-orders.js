(() => {
  'use strict';
  const host = document.getElementById('sales-orders');
  if (!host) return;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = minor => new Intl.NumberFormat('nb-NO', {style:'currency', currency:'NOK'}).format((Number(minor) || 0) / 100);
  const shortOrderNo = value => {
    const raw = String(value ?? '').trim();
    const match = raw.match(/^([A-Z0-9]+-[A-Z0-9]+-)([A-Za-z0-9]{6,})$/);
    return match ? `${match[1]}${match[2].slice(0, 5)}` : raw;
  };
  const date = value => {
    if(!value)return '–';
    const parsed=new Date(typeof value==='string'?value.replace(' ','T'):value);
    return Number.isNaN(parsed.getTime())?'Ukjent tidspunkt':new Intl.DateTimeFormat('nb-NO', {dateStyle:'medium',timeStyle:'short'}).format(parsed);
  };
  const statuses = {paid:'Betalt', pending:'Venter på betaling', authorized:'Reservert, ikke betalt', failed:'Betaling feilet', unknown:'Ukjent betaling', cancelled:'Avbrutt', refunded:'Refundert', shipped:'Sendt'};
  const fulfillmentLabels = {ship:'Vare sendes til kunde', in_store:'Hentes hos bedriften', pickup:'Hentes hos bedriften', digital:'Digital levering'};
  const fulfillmentLabel = type => fulfillmentLabels[String(type || 'ship').toLowerCase()] || 'Vare sendes til kunde';
  const state = {
    orders:[], filter:'all', detail:null, shipping:false,
    trackingOrderId:null, trackingDraft:'', revisionStale:false,
    editingDetails:false, savingDetails:false, detailsError:'',
    editingPayment:false, savingPayment:false, paymentError:'', paymentDraftStatus:'paid', paymentDraftMethod:'cash'
  };
  const statusText = order => statuses[String(order.payment_status || order.status || 'unknown').toLowerCase()] || `Status: ${order.payment_status || order.status || 'ukjent'}`;
  const paid = order => String(order?.payment_status || '').toLowerCase() === 'paid';
  const isPendingPayment = order => String(order?.payment_status || '').toLowerCase() === 'pending' && String(order?.status || 'pending').toLowerCase() === 'pending';
  const formatMethod = method => ({vipps:'Vipps',cash:'Kontant',card:'Kort',bank_transfer:'Bankoverføring'}[String(method||'').toLowerCase()] || method || '–');
  function cleanNotes(notes) {
    const raw = String(notes ?? '').trim();
    if (!raw) return '';
    if (raw.startsWith('{')) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.source === 'public_sales') return '';
      } catch {}
    }
    return raw;
  }
  function render(orders = state.orders) {
    state.orders = Array.isArray(orders) ? orders : [];
    const filtered = state.orders.filter(order => state.filter === 'all' || (state.filter === 'online' ? order.channel === 'online' : order.channel !== 'online'));
    document.querySelectorAll('[data-sales-order-filter]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.salesOrderFilter === state.filter)));
    if (!filtered.length) {
      const hasOrders = state.orders.length > 0;
      host.innerHTML = `<tr><td colspan="6"><div class="sales-empty"><strong>${hasOrders?'Ingen ordre i dette utvalget':'Ingen ordre ennå'}</strong><span>${hasOrders?'Bytt filter for å se de andre salgene.':'Nye nettbestillinger og kassasalg vises her.'}</span></div></td></tr>`;
      return;
    }
    host.innerHTML = filtered.map(order => {
      const online = order.channel === 'online';
      const status = statusText(order);
      const isUnpaid = online && !paid(order);
      const source = online ? 'Nettbestilling' : 'Kassesalg';
      const orderNo = shortOrderNo(order.order_number || '') || 'Salg';
      const fulfillment = online ? (order.fulfillment_status === 'shipped' ? 'Sendt' : 'Ikke sendt') : '';
      return `<tr class="sales-order-row${online?' is-online':''}${isUnpaid?' is-unpaid':''}" data-order="${esc(order.id)}" tabindex="0" role="button" aria-label="${esc(`${source}, ordre ${orderNo}, ${status}, ${money(order.total_minor)}. Åpne detaljer`)}">
        <td data-label="Ordre"><strong>${esc(orderNo)}</strong><small class="sales-order-type">${source}</small></td>
        <td data-label="Tidspunkt">${esc(date(order.created_at))}</td>
        <td data-label="Betaling">${esc(formatMethod(order.payment_method))}</td>
        <td data-label="Status"><span class="sales-ledger-status">${esc(status)}</span>${online?`<small class="sales-order-fulfillment">${esc(fulfillment)}${order.tracking_number?` · ${esc(order.tracking_number)}`:''}</small>`:''}</td>
        <td class="text-end" data-label="Sum"><strong>${esc(money(order.total_minor))}</strong></td><td class="text-end" data-label="Handling"><span class="sales-order-open-label">Åpne</span></td>
      </tr>`;
    }).join('');
  }
  function splitName(customer = {}) {
    if (customer.first_name || customer.last_name) {
      return {first_name:String(customer.first_name||''), last_name:String(customer.last_name||'')};
    }
    const parts = String(customer.name || '').trim().split(/\s+/).filter(Boolean);
    return {first_name:parts.shift()||'', last_name:parts.join(' ')};
  }
  function customerBlock(order) {
    const customer = order.customer || {};
    const source = order.customer_source || '';
    const name = customer.name || [customer.first_name,customer.last_name].filter(Boolean).join(' ') || 'Ikke oppgitt';
    const address = [customer.address_street, [customer.address_zip,customer.address_city].filter(Boolean).join(' ')].filter(Boolean);
    if (customer.address_country) address.push(customer.address_country);
    const fulfillment = String(order.fulfillment_type || 'ship').toLowerCase();
    const facts = [
      ['Kunde-ID', customer.id],
      ['Navn', name],
      ['E-post', customer.email],
      ['Telefon', customer.phone],
      ['Adresse', address.join(', ')],
      ['Leveringsmåte', fulfillmentLabel(fulfillment)]
    ].filter(([,value]) => value !== undefined && value !== null && value !== '');
    const names = splitName(customer);
    const editForm = state.editingDetails ? `
      <form id="sales-online-details-form" class="sales-online-edit-form">
        <div class="sales-online-edit-grid">
          <label>Fornavn<input class="form-control form-control-sm" name="first_name" maxlength="120" required value="${esc(names.first_name)}" ${state.savingDetails?'disabled':''}></label>
          <label>Etternavn<input class="form-control form-control-sm" name="last_name" maxlength="120" value="${esc(names.last_name)}" ${state.savingDetails?'disabled':''}></label>
          <label>E-post<input class="form-control form-control-sm" name="email" type="email" maxlength="255" value="${esc(customer.email||'')}" ${state.savingDetails?'disabled':''}></label>
          <label>Telefon<input class="form-control form-control-sm" name="phone" maxlength="50" value="${esc(customer.phone||'')}" ${state.savingDetails?'disabled':''}></label>
          <label class="is-wide">Gateadresse<input class="form-control form-control-sm" name="address_street" maxlength="255" value="${esc(customer.address_street||'')}" ${state.savingDetails?'disabled':''}></label>
          <label>Postnummer<input class="form-control form-control-sm" name="address_zip" maxlength="32" value="${esc(customer.address_zip||'')}" ${state.savingDetails?'disabled':''}></label>
          <label>Poststed<input class="form-control form-control-sm" name="address_city" maxlength="120" value="${esc(customer.address_city||'')}" ${state.savingDetails?'disabled':''}></label>
          <label class="is-wide">Land<input class="form-control form-control-sm" name="address_country" maxlength="100" value="${esc(customer.address_country||'Norge')}" ${state.savingDetails?'disabled':''}></label>
          <label class="is-wide">Leveringsmåte
            <select class="form-select form-select-sm" name="fulfillment_type" ${state.savingDetails?'disabled':''}>
              <option value="ship" ${fulfillment==='ship'?'selected':''}>Vare sendes til kunde</option>
              <option value="in_store" ${fulfillment==='in_store'||fulfillment==='pickup'?'selected':''}>Hentes hos bedriften</option>
              <option value="digital" ${fulfillment==='digital'?'selected':''}>Digital levering</option>
            </select>
          </label>
        </div>
        ${state.detailsError?`<p class="sales-online-form-message is-error" role="alert">${esc(state.detailsError)}</p>`:''}
        <div class="sales-online-edit-actions">
          <button type="submit" class="btn btn-sm btn-primary" ${state.savingDetails?'disabled':''}>${state.savingDetails?'Lagrer…':'Lagre detaljer'}</button>
          <button type="button" class="btn btn-sm btn-outline-secondary" data-online-edit-cancel ${state.savingDetails?'disabled':''}>Avbryt</button>
        </div>
      </form>` : '';
    return `<section class="sales-online-section sales-online-customer">
      <div class="sales-online-section-heading"><span>01</span><h3>Kunde</h3></div>
      ${state.editingDetails ? editForm : `<dl class="sales-online-facts">${facts.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')||'<div><dt>Kontaktinfo</dt><dd>Ikke tilgjengelig</dd></div>'}</dl><small class="sales-online-source">${source==='snapshot'?'Opplysninger lagret ved bestilling':source==='profile'?'Kundeprofil':'Gjesteordre'}</small>`}
      <div class="sales-online-customer-actions">
        <button type="button" class="btn btn-sm btn-outline-secondary" data-online-print-label><i class="bi bi-printer" aria-hidden="true"></i> Skriv ut fraktlapp</button>
        ${!state.editingDetails ? `<button type="button" class="btn btn-sm btn-outline-primary" data-online-edit-toggle ${state.shipping||state.savingPayment?'disabled':''}><i class="bi bi-pencil" aria-hidden="true"></i> Endre ordredetaljer</button>` : ''}
      </div>
    </section>`;
  }
  function itemAnswers(item) {
    const answers = Array.isArray(item.form_answers) ? item.form_answers : Object.entries(item.form_data || {}).map(([label,value])=>({label,value}));
    if (!answers.length) return '';
    return `<dl class="sales-online-answers">${answers.map(answer=>`<div><dt>${esc(answer.label||answer.field_name||'Svar')}</dt><dd>${esc(answer.display_value??answer.value??'–')}</dd></div>`).join('')}</dl>`;
  }
  function manualPaymentBlock(order) {
    if (!isPendingPayment(order)) return '';
    const method = state.paymentDraftMethod || String(order.payment_method || 'cash').toLowerCase() || 'cash';
    if (!state.editingPayment) {
      return `<div class="sales-online-payment-manual"><button type="button" class="btn btn-sm btn-outline-secondary" data-online-payment-toggle ${state.shipping||state.savingDetails?'disabled':''}>Manuelt endre betalingsstatus for ordre</button></div>`;
    }
    return `<form id="sales-online-payment-form" class="sales-online-payment-manual is-open">
      <strong>Manuelt endre betalingsstatus for ordre</strong>
      <div class="sales-online-payment-grid">
        <label>Ny status
          <select class="form-select form-select-sm" name="payment_status" data-online-payment-status ${state.savingPayment?'disabled':''}>
            <option value="paid" ${state.paymentDraftStatus==='paid'?'selected':''}>Betalt</option>
            <option value="cancelled" ${state.paymentDraftStatus==='cancelled'?'selected':''}>Avbrutt</option>
          </select>
        </label>
        <label ${state.paymentDraftStatus==='cancelled'?'hidden':''}>Betalingsmåte
          <select class="form-select form-select-sm" name="payment_method" ${state.savingPayment?'disabled':''}>
            <option value="cash" ${method==='cash'?'selected':''}>Kontant</option>
            <option value="vipps" ${method==='vipps'?'selected':''}>Vipps</option>
            <option value="card" ${method==='card'?'selected':''}>Kort</option>
            <option value="bank_transfer" ${method==='bank_transfer'?'selected':''}>Bankoverføring</option>
          </select>
        </label>
      </div>
      ${state.paymentError?`<p class="sales-online-form-message is-error" role="alert">${esc(state.paymentError)}</p>`:''}
      <div class="sales-online-edit-actions">
        <button type="submit" class="btn btn-sm btn-primary" ${state.savingPayment?'disabled':''}>${state.savingPayment?'Lagrer…':'Lagre betalingsstatus'}</button>
        <button type="button" class="btn btn-sm btn-outline-secondary" data-online-payment-cancel ${state.savingPayment?'disabled':''}>Avbryt</button>
      </div>
    </form>`;
  }
  function detailMarkup(order) {
    const customer = order.customer || {};
    const orderNo = shortOrderNo(order.order_number || '') || 'Ordre';
    const payment = String(order.payment_status||'unknown').toLowerCase();
    const shippingReady = order.shipping_available !== false;
    const shipped = order.fulfillment_status === 'shipped';
    const canEditShipping = shippingReady && order.can_ship === true;
    const notesText = cleanNotes(order.notes);
    const draft = state.trackingOrderId === order.id ? state.trackingDraft : String(order.tracking_number||'');
    if (state.trackingOrderId !== order.id) {
      state.trackingOrderId = order.id;
      state.trackingDraft = draft;
      state.revisionStale = false;
    }
    const warning = order.warning ? `<p class="sales-online-warning" role="status">${esc(order.warning)}</p>` : '';
    const shipping = !shippingReady
      ? `<section class="sales-online-shipping"><div class="sales-online-section-heading"><span>03</span><h3>Utsending</h3></div><p class="sales-online-warning">Utsending er ikke tilgjengelig fordi nødvendige databasefelter ikke er installert. Be administrator fullføre databaseoppsettet før ordre kan merkes som sendt.</p></section>`
      : `<section class="sales-online-shipping"><div class="sales-online-section-heading"><span>03</span><h3>Utsending</h3></div>
        <p class="sales-online-shipping-state ${shipped?'is-shipped':''}">${shipped?'Ordren er merket sendt':'Ordren er ikke sendt'} · ${esc(fulfillmentLabel(order.fulfillment_type))}</p>
        ${order.shipped_at?`<p class="sales-online-muted">Sendt ${esc(date(order.shipped_at))}${order.shipped_by?` · ${esc(order.shipped_by)}`:''}</p>`:''}
        ${canEditShipping&&!paid(order)?'<p class="sales-online-warning">Betalingen er ikke bekreftet. «Merk som sendt» registrerer bare forsendelsen og endrer ikke betalingsstatus.</p>':''}
        ${manualPaymentBlock(order)}
        ${canEditShipping?`<form id="sales-online-ship-form" class="sales-online-ship-form"><label for="sales-online-tracking">Sporingsnummer <span>valgfritt</span></label><div class="sales-online-ship-controls"><input id="sales-online-tracking" name="tracking_number" class="form-control" maxlength="100" autocomplete="off" value="${esc(draft)}" placeholder="Valgfritt sporingsnummer" ${state.shipping?'disabled':''}></div><p class="sales-online-form-message ${state.revisionStale?'is-error':''}" role="status" aria-live="polite">${state.revisionStale?'Ordren er endret siden den ble åpnet. Last inn siste versjon før du prøver igjen.':''}</p>${state.revisionStale?'<button type="button" class="btn btn-sm btn-outline-primary sales-online-reload" data-online-reload>Last inn ordre på nytt</button>':''}</form>`:
        `<p class="sales-online-muted">Denne ordren kan ikke sendes nå.</p>`}
      </section>`;
    return `<div class="sales-online-detail" data-online-detail>
      <header class="sales-online-order-head"><div><span class="sales-online-eyebrow">Nettbestilling · ${esc(orderNo)}</span><h3>${esc(customer.name||[customer.first_name,customer.last_name].filter(Boolean).join(' ')||'Kundeordre')}</h3><p>${esc(date(order.created_at))}</p></div><div class="sales-online-statuses"><span class="sales-online-payment status-${esc(payment)}">${esc(statusText(order))}</span><span class="sales-online-fulfillment${shipped?' is-shipped':''}">${shipped?'Sendt':'Ikke sendt'}</span></div></header>
      ${warning}
      ${notesText?`<section class="sales-online-order-notes"><strong>Ordrenotat</strong><p>${esc(notesText)}</p></section>`:''}
      <div class="sales-online-detail-grid">${customerBlock(order)}<section class="sales-online-section sales-online-items"><div class="sales-online-section-heading"><span>02</span><h3>Bestilte varer</h3></div>
        ${(order.items||[]).map(item=>`<article class="sales-online-item"><div class="sales-online-item-top"><div><strong>${esc(item.description||'Vare')}</strong><small>${esc(item.quantity)} ${esc(item.unit||'stk.')} · ${esc(money(item.unit_price_minor))} per enhet</small>${item.notes?`<small class="sales-online-item-note">Notat: ${esc(item.notes)}</small>`:''}</div><strong>${esc(money(item.total_minor))}</strong></div>${itemAnswers(item)}</article>`).join('')||'<p class="sales-online-muted">Ingen varelinjer registrert.</p>'}
        <div class="sales-online-total"><span>Ordresum</span><strong>${esc(money(order.total_minor))}</strong></div></section>${shipping}</div>
    </div>`;
  }
  function showDetail(order) {
    const isSameOrder = state.detail && state.detail.id === order.id;
    state.detail = order;
    if (!isSameOrder) {
      state.trackingOrderId = order.id;
      state.trackingDraft = String(order.tracking_number||'');
      state.revisionStale = false;
      state.editingDetails = false;
      state.detailsError = '';
      state.editingPayment = false;
      state.paymentError = '';
      state.paymentDraftStatus = 'paid';
      state.paymentDraftMethod = String(order.payment_method || 'cash').toLowerCase() || 'cash';
    }
    const open = window.SalesAdminOpenDialog;
    if (!open) return;
    const orderNo = shortOrderNo(order.order_number || '');
    const canEditShipping = order.shipping_available !== false && order.can_ship === true;
    const busy = state.shipping || state.savingDetails || state.savingPayment;
    open(`Nettordre ${orderNo}`,detailMarkup(order),{kind:'online-order',kicker:'Salgsordre',footer:`<button type="button" class="btn btn-outline-secondary" data-close-dialog ${busy?'disabled':''}>Lukk</button>${canEditShipping?`<button id="sales-online-ship-submit" type="submit" form="sales-online-ship-form" class="btn btn-primary" ${busy||state.revisionStale?'disabled':''}>${state.shipping?'Lagrer…':order.fulfillment_status==='shipped'?'Oppdater sending':'Merk som sendt'}</button>`:''}`});
  }
  function buildShippingLabelHtml(order) {
    const company = order.company || {};
    const customer = order.customer || {};
    const orderNo = shortOrderNo(order.order_number || '') || 'ORDRE';
    const recipientName = customer.name || [customer.first_name, customer.last_name].filter(Boolean).join(' ') || 'Mottaker';
    const recipientZipCity = [customer.address_zip, customer.address_city].filter(Boolean).join(' ');
    const senderName = company.name || company.legal_name || 'Avsender';
    const senderZipCity = [company.address_zip, company.address_city].filter(Boolean).join(' ');
    const totalQty = (order.items || []).reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
    const itemsSummary = (order.items || []).map(item => `${item.quantity} × ${item.description}`).join(', ');
    const logo = company.logo_url ? `<img src="${esc(company.logo_url)}" alt="${esc(senderName)}" class="label-logo">` : '';
    return `<!doctype html><html lang="nb"><head><meta charset="utf-8"><title>Fraktlapp ${esc(orderNo)}</title><style>
      @page{size:A5 portrait;margin:10mm}
      *{box-sizing:border-box}
      body{margin:0;padding:18px;font-family:"DM Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#111827;background:#f3f4f6}
      .toolbar{display:flex;justify-content:flex-end;gap:8px;max-width:540px;margin:0 auto 12px}
      .toolbar button{padding:8px 14px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;color:#0f172a;font:600 13px/1 inherit;cursor:pointer}
      .toolbar button.primary{background:#176c69;border-color:#176c69;color:#fff}
      .label{max-width:540px;margin:0 auto;background:#fff;border:2px solid #111827;border-radius:8px;overflow:hidden}
      .head{display:flex;justify-content:space-between;align-items:center;gap:14px;padding:16px 18px;border-bottom:2px solid #111827;background:#f8fafc}
      .brand{display:flex;align-items:center;gap:12px;min-width:0}
      .label-logo{max-height:44px;max-width:120px;object-fit:contain}
      .sender-title{font-size:15px;font-weight:800;line-height:1.2}
      .sender-sub{font-size:11px;color:#475569;margin-top:2px}
      .order-box{text-align:right;flex:none}
      .order-box small{display:block;font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:#64748b;font-weight:700}
      .order-box strong{display:block;font-size:16px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.03em;margin-top:2px}
      .badge{display:inline-block;margin-top:5px;padding:3px 8px;border:1px solid #111827;border-radius:4px;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.05em}
      .recipient{padding:22px 18px;border-bottom:1.5px dashed #94a3b8}
      .kicker{font-size:10px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#475569;margin-bottom:6px}
      .recipient-name{font-size:22px;font-weight:800;line-height:1.2;margin:0 0 6px}
      .recipient-line{font-size:16px;line-height:1.45;margin:0}
      .recipient-contact{margin-top:10px;font-size:12px;color:#334155;display:flex;flex-wrap:wrap;gap:6px 16px}
      .grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;padding:14px 18px;border-bottom:1px solid #cbd5e1;font-size:12px}
      .grid p{margin:2px 0;line-height:1.4}
      .foot{padding:12px 18px;background:#f8fafc;font-size:11px;color:#334155;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}
      .foot strong{color:#0f172a}
      @media print{body{padding:0;background:#fff}.toolbar{display:none}.label{max-width:none;border-radius:0}}
    </style></head><body>
      <div class="toolbar"><button type="button" onclick="window.close()">Lukk</button><button type="button" class="primary" onclick="window.print()">Skriv ut</button></div>
      <article class="label">
        <header class="head">
          <div class="brand">${logo}<div><div class="sender-title">${esc(senderName)}</div>${company.org_number?`<div class="sender-sub">Org.nr. ${esc(company.org_number)}</div>`:''}</div></div>
          <div class="order-box"><small>Ordrenummer</small><strong>${esc(orderNo)}</strong><span class="badge">${esc(fulfillmentLabel(order.fulfillment_type))}</span></div>
        </header>
        <section class="recipient">
          <div class="kicker">Mottaker</div>
          <p class="recipient-name">${esc(recipientName)}</p>
          ${customer.address_street?`<p class="recipient-line">${esc(customer.address_street)}</p>`:''}
          ${recipientZipCity?`<p class="recipient-line"><strong>${esc(recipientZipCity)}</strong></p>`:''}
          ${customer.address_country?`<p class="recipient-line">${esc(customer.address_country)}</p>`:''}
          <div class="recipient-contact">
            ${customer.phone?`<span>Tlf: ${esc(customer.phone)}</span>`:''}
            ${customer.email?`<span>E-post: ${esc(customer.email)}</span>`:''}
          </div>
        </section>
        <section class="grid">
          <div>
            <div class="kicker">Avsender</div>
            <p><strong>${esc(senderName)}</strong></p>
            ${company.address_street?`<p>${esc(company.address_street)}</p>`:''}
            ${senderZipCity?`<p>${esc(senderZipCity)}</p>`:''}
            ${company.contact_phone?`<p>Tlf: ${esc(company.contact_phone)}</p>`:''}
            ${company.contact_email?`<p>${esc(company.contact_email)}</p>`:''}
          </div>
          <div>
            <div class="kicker">Forsendelse</div>
            <p><strong>Dato:</strong> ${esc(date(order.created_at))}</p>
            <p><strong>Antall varer:</strong> ${esc(totalQty || (order.items||[]).length)}</p>
            ${order.tracking_number?`<p><strong>Sporing:</strong> ${esc(order.tracking_number)}</p>`:''}
          </div>
        </section>
        <footer class="foot">
          <span><strong>Innhold:</strong> ${esc(itemsSummary || 'Nettordre')}</span>
          <span><strong>Ref:</strong> ${esc(orderNo)}</span>
        </footer>
      </article>
      <script>window.addEventListener('load',()=>{setTimeout(()=>window.print(),150);});<\/script>
    </body></html>`;
  }
  function printShippingLabel() {
    const order = state.detail;
    if (!order) return;
    const html = buildShippingLabelHtml(order);
    const popup = window.open('', '_blank', 'width=680,height=780');
    if (popup) {
      popup.document.open();
      popup.document.write(html);
      popup.document.close();
      return;
    }
    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(iframe);
    iframe.contentDocument.open();
    iframe.contentDocument.write(html);
    iframe.contentDocument.close();
    setTimeout(() => {
      try { iframe.contentWindow.focus(); iframe.contentWindow.print(); } catch {}
      setTimeout(() => iframe.remove(), 1500);
    }, 200);
  }
  async function saveDetails(form) {
    const order = state.detail;
    if (!order || state.savingDetails || state.shipping) return;
    const fd = new FormData(form);
    const payload = {
      order_id: order.id,
      expected_revision: order.shipping_revision,
      first_name: String(fd.get('first_name') || '').trim(),
      last_name: String(fd.get('last_name') || '').trim(),
      email: String(fd.get('email') || '').trim(),
      phone: String(fd.get('phone') || '').trim(),
      address_street: String(fd.get('address_street') || '').trim(),
      address_zip: String(fd.get('address_zip') || '').trim(),
      address_city: String(fd.get('address_city') || '').trim(),
      address_country: String(fd.get('address_country') || '').trim(),
      fulfillment_type: String(fd.get('fulfillment_type') || 'ship').trim()
    };
    state.savingDetails = true;
    state.detailsError = '';
    showDetail(order);
    try {
      const result = await window.SalesOnlineOrdersApi('online_order_update_details', {method:'POST', data:payload});
      state.savingDetails = false;
      state.editingDetails = false;
      state.detailsError = '';
      state.detail = result.order || order;
      showDetail(state.detail);
      if (window.SalesOnlineOrdersRefresh) await window.SalesOnlineOrdersRefresh();
    } catch (error) {
      state.savingDetails = false;
      state.detailsError = error.message || 'Kunne ikke lagre ordredetaljene.';
      showDetail(order);
    }
  }
  async function savePaymentStatus(form) {
    const order = state.detail;
    if (!order || state.savingPayment || !isPendingPayment(order)) return;
    const fd = new FormData(form);
    const targetStatus = String(fd.get('payment_status') || 'paid');
    const method = String(fd.get('payment_method') || 'cash');
    state.paymentDraftStatus = targetStatus;
    state.paymentDraftMethod = method;
    state.savingPayment = true;
    state.paymentError = '';
    showDetail(order);
    try {
      const result = await window.SalesOnlineOrdersApi('online_order_payment_status', {
        method:'POST',
        data:{
          order_id: order.id,
          expected_revision: order.shipping_revision,
          payment_status: targetStatus,
          payment_method: method
        }
      });
      state.savingPayment = false;
      state.editingPayment = false;
      state.paymentError = '';
      state.detail = result.order || order;
      showDetail(state.detail);
      if (window.SalesOnlineOrdersRefresh) await window.SalesOnlineOrdersRefresh();
    } catch (error) {
      state.savingPayment = false;
      state.paymentError = error.message || 'Kunne ikke oppdatere betalingsstatus.';
      showDetail(order);
    }
  }
  async function ship(form) {
    const order = state.detail;
    if (!order || state.shipping || order.can_ship !== true || order.shipping_available === false) return;
    const input = form.elements.tracking_number;
    const message = form.querySelector('.sales-online-form-message');
    const button = document.getElementById('sales-online-ship-submit');
    const draft = input.value.trim();
    state.trackingDraft = draft;
    state.shipping = true;
    if (button) button.disabled = true;
    input.disabled = true;
    message.className = 'sales-online-form-message'; message.textContent = 'Oppdaterer ordre…';
    try {
      const result = await window.SalesOnlineOrdersApi('online_order_ship',{method:'POST',data:{order_id:order.id,expected_revision:order.shipping_revision,tracking_number:draft}});
      state.detail = result.order || order;
      state.trackingDraft = String(state.detail.tracking_number||'');
      state.revisionStale = false;
      state.shipping = false;
      showDetail(state.detail);
      if (window.SalesOnlineOrdersRefresh) await window.SalesOnlineOrdersRefresh();
    } catch (error) {
      state.shipping = false;
      input.disabled = false;
      input.value = draft;
      message.className = 'sales-online-form-message is-error';
      if (error.status === 409) {
        state.revisionStale = true;
        const submit = document.getElementById('sales-online-ship-submit');
        if (submit) submit.disabled = true;
        message.textContent = 'Ordren er endret siden den ble åpnet. Last inn siste versjon før du prøver igjen.';
        if (!form.querySelector('[data-online-reload]')) {
          const reload = document.createElement('button');
          reload.type = 'button'; reload.className = 'btn btn-sm btn-outline-primary sales-online-reload';
          reload.dataset.onlineReload = ''; reload.textContent = 'Last inn ordre på nytt';
          form.appendChild(reload);
        }
      } else {
        const submit = document.getElementById('sales-online-ship-submit');
        if (submit) submit.disabled = false;
        message.textContent = error.message || 'Kunne ikke oppdatere utsendingen. Prøv igjen.';
      }
      input.focus();
    }
  }
  async function reloadOrder(button) {
    if (!state.detail || state.shipping) return;
    const draftInput = document.getElementById('sales-online-tracking');
    if (draftInput) state.trackingDraft = draftInput.value;
    const draft = state.trackingDraft;
    button.disabled = true; button.textContent = 'Laster ordre…';
    try {
      const result = await window.SalesOnlineOrdersApi('order',{query:{order_id:state.detail.id}});
      state.detail = result.order || state.detail;
      state.trackingOrderId = state.detail.id;
      state.trackingDraft = draft;
      state.revisionStale = false;
      showDetail(state.detail);
    } catch (error) {
      button.disabled = false; button.textContent = 'Prøv å laste inn igjen';
      const message = document.querySelector('.sales-online-form-message');
      if (message) {message.className='sales-online-form-message is-error';message.textContent=error.message||'Ordren kunne ikke lastes inn.';}
    }
  }
  document.addEventListener('click',event=>{
    const filter = event.target.closest('[data-sales-order-filter]');
    if (filter) {state.filter=filter.dataset.salesOrderFilter;render();return;}
    const reload = event.target.closest('[data-online-reload]');
    if (reload) {reloadOrder(reload);return;}
    if (event.target.closest('[data-online-print-label]')) {printShippingLabel();return;}
    if (event.target.closest('[data-online-edit-toggle]') && state.detail) {
      state.editingDetails = true; state.detailsError = ''; showDetail(state.detail); return;
    }
    if (event.target.closest('[data-online-edit-cancel]') && state.detail) {
      state.editingDetails = false; state.detailsError = ''; showDetail(state.detail); return;
    }
    if (event.target.closest('[data-online-payment-toggle]') && state.detail) {
      state.editingPayment = true; state.paymentError = ''; showDetail(state.detail); return;
    }
    if (event.target.closest('[data-online-payment-cancel]') && state.detail) {
      state.editingPayment = false; state.paymentError = ''; showDetail(state.detail); return;
    }
  });
  host.addEventListener('keydown',event=>{
    const row = event.target.closest('[data-order]');
    if (row && (event.key==='Enter'||event.key===' ')) {event.preventDefault();row.click();}
  });
  document.addEventListener('submit',event=>{
    if(event.target?.id==='sales-online-ship-form'){event.preventDefault();ship(event.target);}
    if(event.target?.id==='sales-online-details-form'){event.preventDefault();saveDetails(event.target);}
    if(event.target?.id==='sales-online-payment-form'){event.preventDefault();savePaymentStatus(event.target);}
  });
  document.addEventListener('change',event=>{
    if(event.target?.matches('[data-online-payment-status]') && state.detail){
      state.paymentDraftStatus = event.target.value;
      showDetail(state.detail);
    }
  });
  document.addEventListener('input',event=>{
    if(event.target?.id==='sales-online-tracking')state.trackingDraft=event.target.value;
  });
  window.SalesOnlineOrders = {render,showDetail,isBusy:()=>state.shipping||state.savingDetails||state.savingPayment,shortOrderNo,fulfillmentLabel,buildShippingLabelHtml};
})();
