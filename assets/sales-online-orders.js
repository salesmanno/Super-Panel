(() => {
  'use strict';
  const host = document.getElementById('sales-orders');
  if (!host) return;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = minor => new Intl.NumberFormat('nb-NO', {style:'currency', currency:'NOK'}).format((Number(minor) || 0) / 100);
  const formatWeight = grams => {
    const n = Math.round(Number(grams) || 0);
    if (n <= 0) return '';
    if (n < 1000) return `${n} g`;
    if (n % 1000 === 0) return `${n / 1000} kg`;
    return `${new Intl.NumberFormat('nb-NO', {maximumFractionDigits: 2}).format(n / 1000)} kg`;
  };
  const itemUnitWeightG = item => {
    const n = Math.round(Number(item?.weight_g) || 0);
    return n > 0 ? n : 0;
  };
  const itemLineWeightG = item => {
    const direct = Math.round(Number(item?.line_weight_g) || 0);
    if (direct > 0) return direct;
    const unit = itemUnitWeightG(item);
    const qty = Math.max(1, Math.round(Number(item?.quantity) || 1));
    return unit > 0 ? unit * qty : 0;
  };
  const orderTotalWeightG = order => {
    const direct = Math.round(Number(order?.total_weight_g) || 0);
    if (direct > 0) return direct;
    return (order?.items || []).reduce((sum, item) => sum + itemLineWeightG(item), 0);
  };
  const shortOrderNo = value => {
    const raw = String(value ?? '').trim();
    if (!raw) return '';
    let token = '';
    let match = raw.match(/^SVC[_-]SALES-([A-Za-z0-9]{5,})$/i);
    if (match) token = match[1].slice(0, 5).toUpperCase();
    else if ((match = raw.match(/^(?:N|S)-\d{8}-([a-f0-9]{32})$/i))) token = match[1].slice(0, 5).toUpperCase();
    else token = raw.replace(/[^a-z0-9]/gi, '').slice(-5).toUpperCase().padStart(5, '0');
    return `SVC_SALES-${token}`;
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
    trackingOrderId:null, trackingDraft:'', freighterDraft:'', revisionStale:false,
    editingDetails:false, savingDetails:false, detailsError:'',
    editingPayment:false, savingPayment:false, paymentError:'', paymentDraftStatus:'paid', paymentDraftMethod:'cash',
    editingShippingReceipt:false, sendingShippingReceipt:false, shippingReceiptError:'', shippingReceiptSuccess:'',
    shippingReceiptEmail:'', shippingReceiptNote:''
  };
  const statusText = order => statuses[String(order.payment_status || order.status || 'unknown').toLowerCase()] || `Status: ${order.payment_status || order.status || 'ukjent'}`;
  const paid = order => String(order?.payment_status || '').toLowerCase() === 'paid';
  const isPendingPayment = order => String(order?.payment_status || '').toLowerCase() === 'pending' && String(order?.status || 'pending').toLowerCase() === 'pending';
  const formatMethod = method => ({
    vipps:'Vipps',
    cash:'Kontant',
    card:'Kort',
    klarna:'Klarna',
    invoice:'Faktura',
    faktura:'Faktura',
    bank_transfer:'Bankoverføring',
    stripe:'Kort (Stripe)',
    paypal:'PayPal'
  }[String(method||'').toLowerCase()] || (method ? String(method) : 'Ikke oppgitt'));
  function shippingSummary(order) {
    const type = String(order.fulfillment_type || 'ship').toLowerCase();
    const label = fulfillmentLabel(type);
    const carrier = String(order.freighter || order.shipping_carrier || '').trim();
    const minor = order.shipping_minor === null || order.shipping_minor === undefined ? null : Number(order.shipping_minor);
    if (type === 'in_store' || type === 'pickup') {
      return {label, carrierText: 'Hentes i butikk / hos bedriften', priceText: '0,00 kr'};
    }
    if (type === 'digital') {
      return {label, carrierText: 'Digital levering', priceText: '0,00 kr'};
    }
    const carrierText = carrier || 'Fraktør ikke valgt (egen utsending)';
    const priceText = minor !== null && Number.isFinite(minor) && minor > 0
      ? money(minor)
      : '0,00 kr (inkludert i ordresum)';
    return {label, carrierText, priceText};
  }
  function vatSummary(order) {
    const totalMinor = Number(order.total_minor) || 0;
    const taxMinor = Number(order.tax_minor) || 0;
    const subtotalMinor = order.subtotal_minor !== undefined && order.subtotal_minor !== null
      ? Number(order.subtotal_minor)
      : Math.max(0, totalMinor - taxMinor);
    const rates = [...new Set((order.items || []).map(i => Number(i.tax_rate)).filter(r => Number.isFinite(r) && r > 0))];
    const rateLabel = rates.length === 1 ? `${rates[0]} %` : '';
    if (taxMinor > 0) {
      return {
        hasVat: true,
        showVatRow: true,
        exemptNote: '',
        subtotalMinor,
        taxMinor,
        vatLineLabel: rateLabel ? `Herav MVA (${rateLabel})` : 'Herav MVA',
        vatLineValue: money(taxMinor),
        totalLabel: 'Ordresum (inkl. MVA)'
      };
    }
    if (order.tax_registered === false) {
      return {
        hasVat: false,
        showVatRow: false,
        exemptNote: 'MVA-fritatt',
        subtotalMinor,
        taxMinor: 0,
        vatLineLabel: '',
        vatLineValue: '',
        totalLabel: 'Ordresum'
      };
    }
    return {
      hasVat: false,
      showVatRow: true,
      exemptNote: '',
      subtotalMinor,
      taxMinor: 0,
      vatLineLabel: 'MVA',
      vatLineValue: '0,00 kr (0 %)',
      totalLabel: 'Ordresum'
    };
  }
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
      const source = online ? 'Nett' : 'Kasse';
      const orderNo = shortOrderNo(order.order_number || '') || 'Salg';
      const customerName = String(order.customer_name || '').trim();
      const shipped = order.fulfillment_status === 'shipped';
      const fulfillment = online ? (shipped ? 'Sendt' : 'Ikke sendt') : '';
      const methodLabel = formatMethod(order.payment_method);
      return `<tr class="sales-order-row${online?' is-online':''}${isUnpaid?' is-unpaid':''}" data-order="${esc(order.id)}" tabindex="0" role="button" aria-label="${esc(`${online?'Nettbestilling':'Kassesalg'}, ordre ${orderNo}, ${status}, ${methodLabel}, ${money(order.total_minor)}. Åpne detaljer`)}">
        <td data-label="Ordre"><div class="sales-order-primary"><strong>${esc(orderNo)}</strong><span class="sales-order-channel${online?' is-online':''}">${source}</span></div>${customerName?`<small class="sales-order-customer-name">${esc(customerName)}</small>`:''}</td>
        <td data-label="Tidspunkt"><span class="sales-order-date">${esc(date(order.created_at))}</span></td>
        <td data-label="Betaling"><span class="sales-order-method">${esc(methodLabel)}</span></td>
        <td data-label="Status"><div class="sales-order-status-cell"><span class="sales-ledger-status">${esc(status)}</span>${online?`<span class="sales-order-fulfillment-dot${shipped?' is-shipped':''}">${esc(fulfillment)}${order.tracking_number?` · ${esc(order.tracking_number)}`:''}</span>`:''}</div></td>
        <td class="text-end" data-label="Sum"><strong class="sales-order-sum">${esc(money(order.total_minor))}</strong></td>
        <td class="text-end" data-label="Handling"><span class="sales-order-open-label" aria-hidden="true">›</span></td>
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
    const history = order.customer_history || null;
    const isExisting = Boolean(history?.is_existing);
    const prevOrders = Number(history?.previous_orders) || 0;
    const ltvMinor = Number(history?.ltv_minor) || 0;
    const crmBanner = `<div class="sales-online-crm-strip ${isExisting?'is-existing':'is-new'}">
      <span class="sales-online-crm-pill">${isExisting?'Eksisterende kunde':'Ny kunde'}</span>
      <span class="sales-online-crm-meta">${isExisting
        ? `${prevOrders} tidligere ${prevOrders===1?'ordre':'ordrer'} · Livstidsverdi ${esc(money(ltvMinor))}`
        : `Første ordre${ltvMinor>0?` · Livstidsverdi ${esc(money(ltvMinor))}`:''}`}</span>
    </div>`;
    const nameHtml = `<button type="button" class="sales-online-customer-link" data-online-open-customer title="Åpne kundeprofil og ordrehistorikk">${esc(name)} <i class="bi bi-arrow-up-right" aria-hidden="true"></i></button>`;
    const facts = [
      ['Navn', nameHtml, true],
      ['E-post', customer.email, false],
      ['Telefon', customer.phone, false],
      ['Adresse', address.join(', '), false],
      ['Leveringsmåte', fulfillmentLabel(fulfillment), false]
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
          <label class="is-wide">Fraktør
            <input class="form-control form-control-sm" name="freighter" maxlength="250" list="sales-online-freighter-list" placeholder="F.eks. Posten / Bring, PostNord, Helthjem" value="${esc(order.freighter||order.shipping_carrier||'')}" ${state.savingDetails?'disabled':''}>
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
      ${crmBanner}
      ${state.editingDetails ? editForm : `<dl class="sales-online-facts">${facts.map(([label,value,isHtml])=>`<div><dt>${esc(label)}</dt><dd>${isHtml?value:esc(value)}</dd></div>`).join('')||'<div><dt>Kontaktinfo</dt><dd>Ikke tilgjengelig</dd></div>'}</dl><small class="sales-online-source">${source==='snapshot'?'Opplysninger lagret ved bestilling':source==='profile'?'Kundeprofil':'Gjesteordre'}</small>`}
      <div class="sales-online-customer-actions">
        <button type="button" class="btn btn-sm btn-outline-secondary" data-online-print-label><i class="bi bi-printer" aria-hidden="true"></i> Skriv ut fraktlapp</button>
        <button type="button" class="btn btn-sm btn-outline-secondary" data-online-print-packing-slip><i class="bi bi-card-checklist" aria-hidden="true"></i> Skriv ut innholdsskriv</button>
        ${!state.editingDetails ? `<button type="button" class="btn btn-sm btn-outline-primary" data-online-edit-toggle ${state.shipping||state.savingPayment?'disabled':''}><i class="bi bi-pencil" aria-hidden="true"></i> Endre ordredetaljer</button>` : ''}
      </div>
    </section>`;
  }
  const duplicateCheckoutFields = new Set([
    'first_name','last_name','full_name','name','email','phone','company_name',
    'address_street','address_zip','address_city','address_country',
    'fulfillment_type','shipping_method','delivery_method',
    'fornavn','etternavn','navn','e-post','epost','telefon','bedriftsnavn',
    'gateadresse','adresse','postnummer','poststed','land','leveringsmåte'
  ]);
  function productAnswers(item) {
    const raw = Array.isArray(item.form_answers) ? item.form_answers : Object.entries(item.form_data || {}).map(([label,value])=>({label,value}));
    return raw.filter(answer => {
      const key = String(answer.field_name || '').trim().toLowerCase();
      const label = String(answer.label || '').trim().toLowerCase();
      if (duplicateCheckoutFields.has(key) || duplicateCheckoutFields.has(label)) return false;
      const val = answer.display_value ?? answer.value ?? '';
      return String(val).trim() !== '';
    });
  }
  function itemAnswers(item) {
    const answers = productAnswers(item);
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
  function shippingReceiptBlock(order) {
    if (order.fulfillment_status !== 'shipped') return '';
    const receipts = Array.isArray(order.shipping_receipts) ? order.shipping_receipts : [];
    const latest = receipts[0] || null;
    const customerEmail = String(order.customer?.email || '').trim();
    const emailValue = state.shippingReceiptEmail || customerEmail;
    const receiptStatusLabel = s => ({sent:'Sendt', queued:'I kø', processing:'Sender', failed:'Feilet'}[String(s||'').toLowerCase()] || s || 'Sendt');
    const latestLine = latest
      ? `<p class="sales-online-muted sales-online-receipt-meta">Siste kvittering: <strong>${esc(receiptStatusLabel(latest.status))}</strong> til ${esc(latest.recipient_email)} · ${esc(date(latest.created_at))}</p>`
      : '';
    const successLine = state.shippingReceiptSuccess
      ? `<p class="sales-online-form-message" role="status">${esc(state.shippingReceiptSuccess)}</p>`
      : '';
    const formMarkup = state.editingShippingReceipt ? `
      <form id="sales-online-shipping-receipt-form" class="sales-online-receipt-form">
        <div class="sales-online-edit-grid">
          <label class="is-wide">Mottakerens e-post
            <input class="form-control form-control-sm" type="email" name="email" maxlength="254" required value="${esc(emailValue)}" placeholder="kunde@eksempel.no" ${state.sendingShippingReceipt?'disabled':''}>
          </label>
          <label class="is-wide">Valgfri melding til kunden
            <textarea class="form-control form-control-sm" name="message" rows="2" maxlength="500" placeholder="F.eks. Pakken er levert inn hos Posten i dag." ${state.sendingShippingReceipt?'disabled':''}>${esc(state.shippingReceiptNote||'')}</textarea>
          </label>
        </div>
        ${state.shippingReceiptError?`<p class="sales-online-form-message is-error" role="alert">${esc(state.shippingReceiptError)}</p>`:''}
        <div class="sales-online-edit-actions">
          <button type="submit" class="btn btn-sm btn-primary" ${state.sendingShippingReceipt?'disabled':''}>${state.sendingShippingReceipt?'Sender…':'Send utsendingskvittering'}</button>
          <button type="button" class="btn btn-sm btn-outline-secondary" data-online-shipping-receipt-cancel ${state.sendingShippingReceipt?'disabled':''}>Avbryt</button>
        </div>
      </form>` : '';
    return `<div class="sales-online-receipt-box">
      <div class="sales-online-receipt-head">
        <div>
          <strong>Kvittere for utsending</strong>
          <p class="sales-online-muted">Send bekreftelse med fraktør${order.tracking_number?' og sporingsnummer':''} til kunden, eller skriv ut kvittering.</p>
        </div>
      </div>
      ${latestLine}
      ${successLine}
      ${!state.editingShippingReceipt && state.shippingReceiptError?`<p class="sales-online-form-message is-error" role="alert">${esc(state.shippingReceiptError)}</p>`:''}
      ${!state.editingShippingReceipt ? `<div class="sales-online-edit-actions">
        <button type="button" class="btn btn-sm btn-outline-primary" data-online-shipping-receipt-toggle ${state.shipping||state.savingDetails||state.savingPayment?'disabled':''}><i class="bi bi-envelope-check" aria-hidden="true"></i> ${latest?'Send utsendingskvittering på nytt':'Kvitter for utsending (e-post)'}</button>
        <button type="button" class="btn btn-sm btn-outline-secondary" data-online-print-shipping-receipt><i class="bi bi-receipt" aria-hidden="true"></i> Skriv ut utsendingskvittering</button>
      </div>` : formMarkup}
    </div>`;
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
    const freighterDraft = state.trackingOrderId === order.id ? state.freighterDraft : String(order.freighter||order.shipping_carrier||'');
    if (state.trackingOrderId !== order.id) {
      state.trackingOrderId = order.id;
      state.trackingDraft = draft;
      state.freighterDraft = freighterDraft;
      state.revisionStale = false;
    }
    const shipInfo = shippingSummary(order);
    const vat = vatSummary(order);
    const methodLabel = formatMethod(order.payment_method);
    const customerDisplayName = customer.name || [customer.first_name,customer.last_name].filter(Boolean).join(' ') || 'Kundeordre';
    const warning = order.warning ? `<p class="sales-online-warning" role="status">${esc(order.warning)}</p>` : '';
    const freighterDatalist = `<datalist id="sales-online-freighter-list"><option value="Posten / Bring"><option value="PostNord"><option value="Helthjem"><option value="Porterbuddy"><option value="DHL"><option value="UPS"><option value="Egen utsending"></datalist>`;
    const shipping = !shippingReady
      ? `<section class="sales-online-shipping"><div class="sales-online-section-heading"><span>03</span><h3>Utsending</h3></div><p class="sales-online-warning">Utsending er ikke tilgjengelig fordi nødvendige databasefelter ikke er installert. Be administrator fullføre databaseoppsettet før ordre kan merkes som sendt.</p></section>`
      : `<section class="sales-online-shipping"><div class="sales-online-section-heading"><span>03</span><h3>Utsending</h3></div>
        <p class="sales-online-shipping-state ${shipped?'is-shipped':''}">${shipped?'Ordren er merket sendt':'Ordren er ikke sendt'} · ${esc(shipInfo.label)}</p>
        <p class="sales-online-muted"><strong>Fraktør:</strong> ${esc(shipInfo.carrierText)} · <strong>Fraktpris:</strong> ${esc(shipInfo.priceText)} · <strong>Betaling:</strong> ${esc(methodLabel)}</p>
        ${order.shipped_at?`<p class="sales-online-muted">Sendt ${esc(date(order.shipped_at))}${order.shipped_by?` · ${esc(order.shipped_by)}`:''}</p>`:''}
        ${canEditShipping&&!paid(order)?`<p class="sales-online-warning">Betalingen er ikke bekreftet (valgt betalingsmetode: <strong>${esc(methodLabel)}</strong>). «Merk som sendt» registrerer bare forsendelsen og endrer ikke betalingsstatus.</p>`:''}
        ${manualPaymentBlock(order)}
        ${canEditShipping?`<form id="sales-online-ship-form" class="sales-online-ship-form">
          <div class="sales-online-ship-fields">
            <label for="sales-online-freighter">Fraktør <span>valgfritt</span>
              <input id="sales-online-freighter" name="freighter" class="form-control" maxlength="250" autocomplete="off" list="sales-online-freighter-list" value="${esc(freighterDraft)}" placeholder="F.eks. Posten / Bring, PostNord" ${state.shipping?'disabled':''}>
            </label>
            <label for="sales-online-tracking">Sporingsnummer <span>valgfritt</span>
              <input id="sales-online-tracking" name="tracking_number" class="form-control" maxlength="100" autocomplete="off" value="${esc(draft)}" placeholder="Valgfritt sporingsnummer" ${state.shipping?'disabled':''}>
            </label>
          </div>
          <p class="sales-online-form-message ${state.revisionStale?'is-error':''}" role="status" aria-live="polite">${state.revisionStale?'Ordren er endret siden den ble åpnet. Last inn siste versjon før du prøver igjen.':''}</p>
          ${state.revisionStale?'<button type="button" class="btn btn-sm btn-outline-primary sales-online-reload" data-online-reload>Last inn ordre på nytt</button>':''}
        </form>`:
        `<p class="sales-online-muted">Denne ordren kan ikke sendes nå.</p>`}
        ${shippingReceiptBlock(order)}
      </section>`;
    return `<div class="sales-online-detail" data-online-detail>${freighterDatalist}
      <header class="sales-online-order-head"><div><span class="sales-online-eyebrow">Nettbestilling · ${esc(orderNo)}</span><h3><button type="button" class="sales-online-customer-link is-heading" data-online-open-customer title="Åpne kundeprofil og historikk">${esc(customerDisplayName)} <i class="bi bi-arrow-up-right" aria-hidden="true"></i></button></h3><p>${esc(date(order.created_at))}</p></div><div class="sales-online-statuses"><span class="sales-online-payment status-${esc(payment)}">${esc(statusText(order))} · ${esc(methodLabel)}</span><span class="sales-online-fulfillment${shipped?' is-shipped':''}">${shipped?'Sendt':'Ikke sendt'}</span></div></header>
      ${warning}
      ${notesText?`<section class="sales-online-order-notes"><strong>Ordrenotat</strong><p>${esc(notesText)}</p></section>`:''}
      <div class="sales-online-detail-grid">${customerBlock(order)}<section class="sales-online-section sales-online-items"><div class="sales-online-section-heading"><span>02</span><h3>Bestilte varer</h3></div>
        ${(order.items||[]).map(item=>{
          const lineW = itemLineWeightG(item);
          const unitW = itemUnitWeightG(item);
          const qty = Math.max(1, Math.round(Number(item.quantity) || 1));
          const weightInfo = lineW > 0 ? ` · Vekt: ${qty > 1 && unitW > 0 ? `${formatWeight(lineW)} (${formatWeight(unitW)}/stk.)` : formatWeight(lineW)}` : '';
          const skuText = String(item.sku || '').trim();
          const hasStock = item.stock_quantity !== null && item.stock_quantity !== undefined && item.stock_quantity !== '';
          const stockNum = hasStock ? Number(item.stock_quantity) : null;
          const stockBadge = hasStock
            ? `<span class="sales-online-stock-pill${stockNum<=0?' is-out':''}">${stockNum>0?`${stockNum} på lager`:'Tomt på lager'}</span>`
            : '';
          const titleHtml = item.product_id
            ? `<button type="button" class="sales-online-product-link" data-online-open-product="${esc(item.product_id)}" title="Åpne produkt og lagerstatus">${esc(item.description||'Vare')} <i class="bi bi-box-arrow-up-right" aria-hidden="true"></i></button>`
            : `<strong>${esc(item.description||'Vare')}</strong>`;
          return `<article class="sales-online-item"><div class="sales-online-item-top"><div>${titleHtml}<div class="sales-online-item-meta">${skuText?`<span class="sales-online-sku">SKU: ${esc(skuText)}</span>`:'<span class="sales-online-sku is-missing">SKU: Ikke oppgitt</span>'}${stockBadge}</div><small>${esc(item.quantity)} ${esc(item.unit||'stk.')} · ${esc(money(item.unit_price_minor))} per enhet${esc(weightInfo)}</small>${item.notes?`<small class="sales-online-item-note">Notat: ${esc(item.notes)}</small>`:''}</div><strong>${esc(money(item.total_minor))}</strong></div>${itemAnswers(item)}</article>`;
        }).join('')||'<p class="sales-online-muted">Ingen varelinjer registrert.</p>'}
        <div class="sales-online-summary-box">
          ${vat.hasVat?`<div class="sales-online-summary-row"><span>Delsum eks. MVA</span><span>${esc(money(vat.subtotalMinor))}</span></div>`:''}
          ${vat.showVatRow?`<div class="sales-online-summary-row"><span>${esc(vat.vatLineLabel)}</span><span>${esc(vat.vatLineValue)}</span></div>`:''}
          <div class="sales-online-summary-row"><span>Frakt (${esc(shipInfo.carrierText)})</span><span>${esc(shipInfo.priceText)}</span></div>
          <div class="sales-online-summary-row"><span>Betalingsmetode</span><span>${esc(methodLabel)}</span></div>
          ${orderTotalWeightG(order) > 0 ? `<div class="sales-online-summary-row"><span>Total kollivekt</span><span>${esc(formatWeight(orderTotalWeightG(order)))}</span></div>` : ''}
          <div class="sales-online-total"><span>${esc(vat.totalLabel)}</span><strong>${esc(money(order.total_minor))}</strong></div>
          ${vat.exemptNote?`<small class="sales-online-vat-exempt-note">${esc(vat.exemptNote)}</small>`:''}
        </div></section>${shipping}</div>
    </div>`;
  }
  function showDetail(order) {
    const isSameOrder = state.detail && state.detail.id === order.id;
    state.detail = order;
    if (!isSameOrder) {
      state.trackingOrderId = order.id;
      state.trackingDraft = String(order.tracking_number||'');
      state.freighterDraft = String(order.freighter||order.shipping_carrier||'');
      state.revisionStale = false;
      state.editingDetails = false;
      state.detailsError = '';
      state.editingPayment = false;
      state.paymentError = '';
      state.paymentDraftStatus = 'paid';
      state.paymentDraftMethod = String(order.payment_method || 'cash').toLowerCase() || 'cash';
      state.editingShippingReceipt = false;
      state.sendingShippingReceipt = false;
      state.shippingReceiptError = '';
      state.shippingReceiptSuccess = '';
      state.shippingReceiptEmail = String(order.customer?.email || '');
      state.shippingReceiptNote = '';
    }
    const open = window.SalesAdminOpenDialog;
    if (!open) return;
    const orderNo = shortOrderNo(order.order_number || '');
    const canEditShipping = order.shipping_available !== false && order.can_ship === true;
    const busy = state.shipping || state.savingDetails || state.savingPayment || state.sendingShippingReceipt;
    open(`Nettordre ${orderNo}`,detailMarkup(order),{kind:'online-order',kicker:'Salgsordre',footer:`<button type="button" class="btn btn-outline-secondary" data-close-dialog ${busy?'disabled':''}>Lukk</button>${canEditShipping?`<button id="sales-online-ship-submit" type="submit" form="sales-online-ship-form" class="btn btn-primary" ${busy||state.revisionStale?'disabled':''}>${state.shipping?'Lagrer…':order.fulfillment_status==='shipped'?'Oppdater sending':'Merk som sendt'}</button>`:''}`});
  }
  function buildShippingLabelHtml(order, initialFormat = 'a4') {
    const company = order.company || {};
    const customer = order.customer || {};
    const orderNo = shortOrderNo(order.order_number || '') || 'ORDRE';
    const recipientName = customer.name || [customer.first_name, customer.last_name].filter(Boolean).join(' ') || 'Mottaker';
    const recipientZipCity = [customer.address_zip, customer.address_city].filter(Boolean).join(' ');
    const senderName = company.name || company.legal_name || 'Avsender';
    const senderZipCity = [company.address_zip, company.address_city].filter(Boolean).join(' ');
    const totalQty = (order.items || []).reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
    const totalWeightText = formatWeight(orderTotalWeightG(order));
    const freighterText = String(order.freighter || order.shipping_carrier || '').trim();
    const itemsSummary = (order.items || []).map(item => `${item.quantity} × ${item.description}`).join(', ');
    const logo = company.logo_url ? `<img src="${esc(company.logo_url)}" alt="${esc(senderName)}" class="label-logo">` : '';
    const format = initialFormat === 'label' ? 'label' : 'a4';
    return `<!doctype html><html lang="nb"><head><meta charset="utf-8"><title>Fraktlapp ${esc(orderNo)}</title>
    <style id="page-size-style">${format==='a4'?'@page{size:A4 portrait;margin:12mm}':'@page{size:A5 portrait;margin:10mm}'}</style>
    <style>
      *{box-sizing:border-box}
      body{margin:0;padding:18px;font-family:"DM Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#111827;background:#f3f4f6}
      .toolbar{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;max-width:720px;margin:0 auto 14px}
      .toolbar-group{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
      .toolbar button{padding:8px 13px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;color:#0f172a;font:600 13px/1 inherit;cursor:pointer}
      .toolbar button.is-active{background:#0f172a;border-color:#0f172a;color:#fff}
      .toolbar button.primary{background:#176c69;border-color:#176c69;color:#fff}
      .sheet{max-width:720px;margin:0 auto;background:#fff;padding:18px;border-radius:10px;box-shadow:0 4px 18px rgba(15,23,42,.08)}
      body.format-label .sheet{max-width:560px;padding:0;background:transparent;box-shadow:none}
      .cut-guide{border:1.5px dashed #94a3b8;padding:12px;border-radius:8px}
      body.format-label .cut-guide{border:0;padding:0}
      .cut-hint{font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:#64748b;text-align:center;margin:0 0 8px}
      body.format-label .cut-hint{display:none}
      .label{width:100%;background:#fff;border:2px solid #111827;border-radius:8px;overflow:hidden}
      .head{display:flex;justify-content:space-between;align-items:center;gap:14px;padding:16px 18px;border-bottom:2px solid #111827;background:#f8fafc}
      .brand{display:flex;align-items:center;gap:12px;min-width:0}
      .label-logo{max-height:44px;max-width:120px;object-fit:contain}
      .sender-title{font-size:15px;font-weight:800;line-height:1.2}
      .sender-sub{font-size:11px;color:#475569;margin-top:2px}
      .order-box{text-align:right;flex:none}
      .order-box small{display:block;font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:#64748b;font-weight:700}
      .order-box strong{display:block;font-size:16px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.03em;margin-top:2px}
      .badge{display:inline-block;margin-top:5px;padding:3px 8px;border:1px solid #111827;border-radius:4px;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.05em}
      .recipient{padding:24px 18px;border-bottom:1.5px dashed #94a3b8}
      .kicker{font-size:10px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#475569;margin-bottom:6px}
      .recipient-name{font-size:23px;font-weight:800;line-height:1.2;margin:0 0 6px}
      .recipient-line{font-size:16px;line-height:1.45;margin:0}
      .recipient-contact{margin-top:10px;font-size:12px;color:#334155;display:flex;flex-wrap:wrap;gap:6px 16px}
      .grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;padding:14px 18px;border-bottom:1px solid #cbd5e1;font-size:12px}
      .grid p{margin:2px 0;line-height:1.4}
      .foot{padding:12px 18px;background:#f8fafc;font-size:11px;color:#334155;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}
      .foot strong{color:#0f172a}
      @media print{
        body{padding:0;background:#fff}
        .toolbar{display:none}
        .sheet{max-width:none;padding:0;box-shadow:none;border-radius:0}
        body.format-a4 .cut-guide{max-width:176mm;margin:0 auto;padding:8mm;border:1px dashed #94a3b8;border-radius:0}
        body.format-label .label{border-radius:0}
      }
    </style></head><body class="format-${format}">
      <div class="toolbar">
        <div class="toolbar-group" role="group" aria-label="Utskriftsformat">
          <button type="button" data-fmt="a4" class="${format==='a4'?'is-active':''}" onclick="setFormat('a4')">A4-ark</button>
          <button type="button" data-fmt="label" class="${format==='label'?'is-active':''}" onclick="setFormat('label')">Etikett (A5)</button>
        </div>
        <div class="toolbar-group">
          <button type="button" onclick="window.close()">Lukk</button>
          <button type="button" class="primary" onclick="window.print()">Skriv ut</button>
        </div>
      </div>
      <div class="sheet">
        <div class="cut-guide">
          <p class="cut-hint">A4-utskrift · Klipp eller brett langs den stiplede linjen</p>
          <article class="label">
            <header class="head">
              <div class="brand">${logo}<div><div class="sender-title">${esc(senderName)}</div>${company.org_number?`<div class="sender-sub">Org.nr. ${esc(company.org_number)}</div>`:''}</div></div>
              <div class="order-box"><small>Ordrenummer</small><strong>${esc(orderNo)}</strong><span class="badge">${esc(freighterText || fulfillmentLabel(order.fulfillment_type))}</span></div>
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
                ${freighterText?`<p><strong>Fraktør:</strong> ${esc(freighterText)}</p>`:''}
                <p><strong>Antall varer:</strong> ${esc(totalQty || (order.items||[]).length)}</p>
                ${totalWeightText?`<p><strong>Total kollivekt:</strong> ${esc(totalWeightText)}</p>`:''}
                ${order.tracking_number?`<p><strong>Sporing:</strong> ${esc(order.tracking_number)}</p>`:''}
              </div>
            </section>
            <footer class="foot">
              <span><strong>Innhold:</strong> ${esc(itemsSummary || 'Nettordre')}</span>
              <span>${totalWeightText?`<strong>Vekt:</strong> ${esc(totalWeightText)} · `:''}<strong>Ref:</strong> ${esc(orderNo)}</span>
            </footer>
          </article>
        </div>
      </div>
      <script>
        function setFormat(fmt) {
          var isA4 = fmt !== 'label';
          document.body.className = isA4 ? 'format-a4' : 'format-label';
          document.getElementById('page-size-style').textContent = isA4 ? '@page{size:A4 portrait;margin:12mm}' : '@page{size:A5 portrait;margin:10mm}';
          document.querySelectorAll('[data-fmt]').forEach(function(btn){ btn.classList.toggle('is-active', btn.dataset.fmt === (isA4 ? 'a4' : 'label')); });
        }
      <\/script>
    </body></html>`;
  }
  function buildPackingSlipHtml(order) {
    const company = order.company || {};
    const customer = order.customer || {};
    const orderNo = shortOrderNo(order.order_number || '') || 'ORDRE';
    const recipientName = customer.name || [customer.first_name, customer.last_name].filter(Boolean).join(' ') || 'Mottaker';
    const recipientZipCity = [customer.address_zip, customer.address_city].filter(Boolean).join(' ');
    const senderName = company.name || company.legal_name || 'Avsender';
    const senderZipCity = [company.address_zip, company.address_city].filter(Boolean).join(' ');
    const items = Array.isArray(order.items) ? order.items : [];
    const totalQty = items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
    const totalWeightText = formatWeight(orderTotalWeightG(order));
    const notesText = cleanNotes(order.notes);
    const logo = company.logo_url ? `<img src="${esc(company.logo_url)}" alt="${esc(senderName)}" class="slip-logo">` : '';
    const rows = items.map((item, idx) => {
      const extras = productAnswers(item);
      const extraMarkup = extras.length
        ? `<div class="item-meta">${extras.map(a => `<span><strong>${esc(a.label||a.field_name||'Detalj')}:</strong> ${esc(a.display_value??a.value??'')}</span>`).join('')}</div>`
        : '';
      const qty = Math.max(1, Math.round(Number(item.quantity) || 1));
      const unitW = itemUnitWeightG(item);
      const lineW = itemLineWeightG(item);
      const weightCell = lineW > 0
        ? `<strong>${esc(formatWeight(lineW))}</strong>${qty > 1 && unitW > 0 ? `<div class="item-weight-sub">${esc(formatWeight(unitW))}/stk.</div>` : ''}`
        : '–';
      return `<tr>
        <td class="col-check"><span class="box" aria-hidden="true"></span></td>
        <td class="col-pos">${idx + 1}</td>
        <td class="col-item">
          <div class="item-title">${esc(item.description || 'Vare')}</div>
          ${item.sku ? `<div class="item-sku">Varenummer: ${esc(item.sku)}</div>` : ''}
          ${item.notes ? `<div class="item-note">Notat: ${esc(item.notes)}</div>` : ''}
          ${extraMarkup}
        </td>
        <td class="col-qty"><strong>${esc(item.quantity ?? 1)}</strong></td>
        <td class="col-unit">${esc(item.unit || 'stk.')}</td>
        <td class="col-weight">${weightCell}</td>
      </tr>`;
    }).join('');
    return `<!doctype html><html lang="nb"><head><meta charset="utf-8"><title>Innholdsskriv ${esc(orderNo)}</title><style>
      @page{size:A4 portrait;margin:14mm}
      *{box-sizing:border-box}
      body{margin:0;padding:20px;font-family:"DM Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#111827;background:#f3f4f6}
      .toolbar{display:flex;justify-content:flex-end;gap:8px;max-width:794px;margin:0 auto 14px}
      .toolbar button{padding:8px 14px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;color:#0f172a;font:600 13px/1 inherit;cursor:pointer}
      .toolbar button.primary{background:#176c69;border-color:#176c69;color:#fff}
      .page{max-width:794px;margin:0 auto;background:#fff;padding:28px 32px;border-radius:10px;box-shadow:0 4px 18px rgba(15,23,42,.08)}
      .head{display:flex;justify-content:space-between;align-items:flex-start;gap:20px;padding-bottom:18px;border-bottom:2px solid #0f172a}
      .brand{display:flex;align-items:flex-start;gap:14px}
      .slip-logo{max-height:52px;max-width:140px;object-fit:contain}
      .brand h1{margin:0;font-size:18px;font-weight:800;line-height:1.2}
      .brand p{margin:3px 0 0;font-size:12px;color:#475569;line-height:1.45}
      .doc-meta{text-align:right;flex:none}
      .doc-title{font-size:20px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#0f172a;margin:0}
      .doc-sub{font-size:11px;color:#64748b;margin:2px 0 8px}
      .doc-order{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:15px;font-weight:700;padding:4px 10px;border:1.5px solid #0f172a;border-radius:6px;display:inline-block}
      .info-grid{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin:20px 0;padding:14px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:13px}
      .kicker{font-size:10px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#64748b;margin:0 0 6px}
      .info-grid p{margin:2px 0;line-height:1.45}
      .section-title{font-size:14px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;margin:20px 0 10px;color:#0f172a}
      table{width:100%;border-collapse:collapse;font-size:13px}
      thead th{text-align:left;padding:9px 10px;background:#0f172a;color:#fff;font-size:11px;letter-spacing:.06em;text-transform:uppercase}
      tbody td{padding:11px 10px;border-bottom:1px solid #e2e8f0;vertical-align:top}
      .col-check{width:46px;text-align:center}
      .col-pos{width:36px;color:#64748b}
      .col-qty{width:70px;text-align:right;font-size:14px}
      .col-unit{width:68px;color:#475569}
      .col-weight{width:104px;text-align:right;white-space:nowrap}
      thead th.col-qty,thead th.col-weight{text-align:right}
      .item-weight-sub{font-size:11px;color:#64748b;margin-top:2px}
      .box{display:inline-block;width:16px;height:16px;border:1.5px solid #334155;border-radius:3px;vertical-align:middle}
      .item-title{font-weight:700;font-size:14px;color:#0f172a}
      .item-sku,.item-note{font-size:12px;color:#475569;margin-top:3px}
      .item-meta{display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:5px;font-size:12px;color:#334155}
      .summary{display:flex;justify-content:space-between;align-items:center;padding:12px 14px;background:#f8fafc;border:1px solid #cbd5e1;border-top:0;font-size:13px}
      .order-note{margin-top:16px;padding:12px 14px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px}
      .order-note strong{display:block;font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#475569;margin-bottom:4px}
      .signoff{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:28px;padding-top:16px;border-top:1px dashed #94a3b8;font-size:12px;color:#475569}
      .signoff-line{margin-top:22px;border-bottom:1px solid #64748b}
      .foot{margin-top:22px;padding-top:12px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
      @media print{
        body{padding:0;background:#fff}
        .toolbar{display:none}
        .page{max-width:none;padding:0;box-shadow:none;border-radius:0}
      }
    </style></head><body>
      <div class="toolbar">
        <button type="button" onclick="window.close()">Lukk</button>
        <button type="button" class="primary" onclick="window.print()">Skriv ut (A4)</button>
      </div>
      <main class="page">
        <header class="head">
          <div class="brand">
            ${logo}
            <div>
              <h1>${esc(senderName)}</h1>
              <p>
                ${company.address_street?`${esc(company.address_street)}<br>`:''}
                ${senderZipCity?`${esc(senderZipCity)}<br>`:''}
                ${company.org_number?`Org.nr. ${esc(company.org_number)}`:''}
                ${company.contact_phone?` · Tlf: ${esc(company.contact_phone)}`:''}
                ${company.contact_email?` · ${esc(company.contact_email)}`:''}
              </p>
            </div>
          </div>
          <div class="doc-meta">
            <p class="doc-title">Innholdsskriv</p>
            <p class="doc-sub">Pakkseddel / vedlegg i kolli</p>
            <div class="doc-order">${esc(orderNo)}</div>
          </div>
        </header>
        <section class="info-grid">
          <div>
            <p class="kicker">Mottaker</p>
            <p><strong>${esc(recipientName)}</strong></p>
            ${customer.address_street?`<p>${esc(customer.address_street)}</p>`:''}
            ${recipientZipCity?`<p>${esc(recipientZipCity)}</p>`:''}
            ${customer.address_country?`<p>${esc(customer.address_country)}</p>`:''}
            ${customer.phone?`<p>Tlf: ${esc(customer.phone)}</p>`:''}
            ${customer.email?`<p>E-post: ${esc(customer.email)}</p>`:''}
          </div>
          <div>
            <p class="kicker">Ordre og kolli</p>
            <p><strong>Ordrenummer:</strong> ${esc(orderNo)}</p>
            <p><strong>Bestillingsdato:</strong> ${esc(date(order.created_at))}</p>
            <p><strong>Leveringsmåte:</strong> ${esc(fulfillmentLabel(order.fulfillment_type))}</p>
            ${(order.freighter||order.shipping_carrier)?`<p><strong>Fraktør:</strong> ${esc(order.freighter||order.shipping_carrier)}</p>`:''}
            ${order.tracking_number?`<p><strong>Sporingsnummer:</strong> ${esc(order.tracking_number)}</p>`:''}
            <p><strong>Totalt antall varer:</strong> ${esc(totalQty || items.length)}</p>
            ${totalWeightText?`<p><strong>Total kollivekt:</strong> ${esc(totalWeightText)}</p>`:''}
          </div>
        </section>
        <h2 class="section-title">Innhold i kolliet</h2>
        <table>
          <thead><tr><th class="col-check">Pakket</th><th class="col-pos">#</th><th>Vare</th><th class="col-qty">Antall</th><th class="col-unit">Enhet</th><th class="col-weight">Vekt</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="6">Ingen varelinjer registrert.</td></tr>'}</tbody>
        </table>
        <div class="summary">
          <span><strong>Antall varelinjer:</strong> ${esc(items.length)}</span>
          <span><strong>Totalt antall i kolliet:</strong> ${esc(totalQty || items.length)}</span>
          ${totalWeightText?`<span><strong>Total kollivekt:</strong> ${esc(totalWeightText)}</span>`:''}
        </div>
        ${notesText?`<section class="order-note"><strong>Ordrenotat</strong>${esc(notesText)}</section>`:''}
        <section class="signoff">
          <div>Pakket og kontrollert av<div class="signoff-line"></div></div>
          <div>Dato / kolli nr.<div class="signoff-line"></div></div>
        </section>
        <footer class="foot">
          <span>Takk for bestillingen! Kontroller innholdet mot listen over ved mottak.</span>
          <span>${esc(senderName)}${company.contact_email?` · ${esc(company.contact_email)}`:''}</span>
        </footer>
      </main>
    </body></html>`;
  }
  function openPrintableDocument(html, features = 'width=860,height=900') {
    const popup = window.open('', '_blank', features);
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
  function showCustomerProfile(order) {
    const open = window.SalesAdminOpenDialog;
    if (!open || !order) return;
    const customer = order.customer || {};
    const history = order.customer_history || {is_existing:false, previous_orders:0, total_orders:1, ltv_minor:0, recent_orders:[]};
    const name = customer.name || [customer.first_name, customer.last_name].filter(Boolean).join(' ') || 'Kunde';
    const address = [customer.address_street, [customer.address_zip, customer.address_city].filter(Boolean).join(' '), customer.address_country].filter(Boolean).join(', ');
    const recent = Array.isArray(history.recent_orders) ? history.recent_orders : [];
    const body = `<div class="sales-online-detail sales-customer-profile">
      <div class="sales-customer-profile-top">
        <button type="button" class="btn btn-sm btn-outline-secondary" data-online-back-to-order><i class="bi bi-arrow-left" aria-hidden="true"></i> Tilbake til ordre ${esc(shortOrderNo(order.order_number||''))}</button>
        <span class="sales-online-crm-pill ${history.is_existing?'is-existing':'is-new'}">${history.is_existing?'Eksisterende kunde':'Ny kunde'}</span>
      </div>
      <div class="sales-customer-kpis">
        <div><span>Totalt antall ordrer</span><strong>${esc(history.total_orders || recent.length || 1)}</strong></div>
        <div><span>Tidligere ordrer</span><strong>${esc(history.previous_orders || 0)}</strong></div>
        <div><span>Livstidsverdi (LTV)</span><strong>${esc(money(history.ltv_minor || 0))}</strong></div>
      </div>
      <dl class="sales-online-facts">
        <div><dt>Navn</dt><dd>${esc(name)}</dd></div>
        ${customer.id?`<div><dt>Kunde-ID</dt><dd>${esc(customer.id)}</dd></div>`:''}
        ${customer.email?`<div><dt>E-post</dt><dd>${esc(customer.email)}</dd></div>`:''}
        ${customer.phone?`<div><dt>Telefon</dt><dd>${esc(customer.phone)}</dd></div>`:''}
        ${address?`<div><dt>Adresse</dt><dd>${esc(address)}</dd></div>`:''}
      </dl>
      <section class="sales-customer-orders">
        <div class="sales-online-section-heading"><span>CRM</span><h3>Ordrehistorikk</h3></div>
        ${recent.length ? `<div class="sales-customer-order-list">${recent.map(entry => `
          <button type="button" class="sales-customer-order-item${entry.is_current?' is-current':''}" data-online-open-history-order="${esc(entry.id)}">
            <div><strong>${esc(shortOrderNo(entry.order_number||''))}</strong><small>${esc(date(entry.created_at))} · ${entry.channel==='online'?'Nett':'Kasse'}${entry.is_current?' · Gjeldende ordre':''}</small></div>
            <div class="sales-customer-order-right"><span class="sales-ledger-status">${esc(statuses[String(entry.status||'').toLowerCase()] || entry.status || '–')}</span><strong>${esc(money(entry.total_minor))}</strong></div>
          </button>`).join('')}</div>` : '<p class="sales-online-muted">Ingen tidligere ordrer registrert.</p>'}
      </section>
    </div>`;
    open(`Kundeprofil · ${name}`, body, {
      kind:'online-order',
      kicker:'Kundeprofil',
      footer:`<button type="button" class="btn btn-outline-secondary" data-online-back-to-order>Tilbake til ordre</button><button type="button" class="btn btn-primary" data-close-dialog>Lukk</button>`
    });
  }
  function buildShippingReceiptHtml(order) {
    const company = order.company || {};
    const customer = order.customer || {};
    const orderNo = shortOrderNo(order.order_number || '') || 'ORDRE';
    const recipientName = customer.name || [customer.first_name, customer.last_name].filter(Boolean).join(' ') || 'Mottaker';
    const recipientZipCity = [customer.address_zip, customer.address_city].filter(Boolean).join(' ');
    const senderName = company.name || company.legal_name || 'Avsender';
    const senderZipCity = [company.address_zip, company.address_city].filter(Boolean).join(' ');
    const items = Array.isArray(order.items) ? order.items : [];
    const totalWeightText = formatWeight(orderTotalWeightG(order));
    const freighterText = String(order.freighter || order.shipping_carrier || '').trim() || 'Egen utsending';
    const vat = vatSummary(order);
    const logo = company.logo_url ? `<img src="${esc(company.logo_url)}" alt="${esc(senderName)}" class="slip-logo">` : '';
    const rows = items.map(item => {
      const lineW = itemLineWeightG(item);
      return `<tr>
        <td><strong>${esc(item.description || 'Vare')}</strong>${item.sku?`<div class="sub">SKU: ${esc(item.sku)}</div>`:''}</td>
        <td class="num">${esc(item.quantity ?? 1)} ${esc(item.unit || 'stk.')}</td>
        <td class="num">${lineW>0?esc(formatWeight(lineW)):'–'}</td>
        <td class="num"><strong>${esc(money(item.total_minor))}</strong></td>
      </tr>`;
    }).join('');
    return `<!doctype html><html lang="nb"><head><meta charset="utf-8"><title>Utsendingskvittering ${esc(orderNo)}</title><style>
      @page{size:A4 portrait;margin:14mm}
      *{box-sizing:border-box}
      body{margin:0;padding:20px;font-family:"DM Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#111827;background:#f3f4f6}
      .toolbar{display:flex;justify-content:flex-end;gap:8px;max-width:780px;margin:0 auto 14px}
      .toolbar button{padding:8px 14px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;color:#0f172a;font:600 13px/1 inherit;cursor:pointer}
      .toolbar button.primary{background:#176c69;border-color:#176c69;color:#fff}
      .page{max-width:780px;margin:0 auto;background:#fff;padding:28px 32px;border-radius:10px;box-shadow:0 4px 18px rgba(15,23,42,.08)}
      .head{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;padding-bottom:16px;border-bottom:2px solid #176c69}
      .brand{display:flex;align-items:flex-start;gap:12px}
      .slip-logo{max-height:48px;max-width:130px;object-fit:contain}
      .brand h1{margin:0;font-size:18px;font-weight:800}
      .brand p{margin:3px 0 0;font-size:12px;color:#475569;line-height:1.45}
      .meta{text-align:right;flex:none}
      .meta h2{margin:0;font-size:18px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;color:#176c69}
      .meta p{margin:3px 0 0;font-size:12px;color:#475569}
      .badge{display:inline-block;margin-top:6px;padding:3px 9px;border-radius:99px;background:#dff0e7;color:#1c5d3f;font-size:11px;font-weight:700}
      .grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:18px 0;padding:14px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:13px}
      .grid p{margin:2px 0;line-height:1.45}
      .kicker{font-size:10px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:#64748b;margin:0 0 6px}
      table{width:100%;border-collapse:collapse;font-size:13px;margin-top:12px}
      thead th{text-align:left;padding:9px 10px;background:#0f172a;color:#fff;font-size:11px;text-transform:uppercase;letter-spacing:.05em}
      thead th.num,tbody td.num{text-align:right;white-space:nowrap}
      tbody td{padding:10px;border-bottom:1px solid #e2e8f0;vertical-align:top}
      .sub{font-size:11px;color:#64748b;margin-top:2px}
      .totals{margin-top:14px;margin-left:auto;max-width:320px;font-size:13px}
      .totals div{display:flex;justify-content:space-between;padding:4px 0;color:#475569}
      .totals .grand{margin-top:6px;padding-top:8px;border-top:1.5px solid #0f172a;color:#0f172a;font-size:15px;font-weight:800}
      .foot{margin-top:24px;padding-top:12px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px}
      @media print{body{padding:0;background:#fff}.toolbar{display:none}.page{max-width:none;padding:0;box-shadow:none;border-radius:0}}
    </style></head><body>
      <div class="toolbar">
        <button type="button" onclick="window.close()">Lukk</button>
        <button type="button" class="primary" onclick="window.print()">Skriv ut (A4)</button>
      </div>
      <main class="page">
        <header class="head">
          <div class="brand">${logo}<div><h1>${esc(senderName)}</h1><p>${company.address_street?`${esc(company.address_street)}<br>`:''}${senderZipCity?`${esc(senderZipCity)}<br>`:''}${company.org_number?`Org.nr. ${esc(company.org_number)}`:''}${company.contact_email?` · ${esc(company.contact_email)}`:''}</p></div></div>
          <div class="meta"><h2>Utsendingskvittering</h2><p>Ordre ${esc(orderNo)}</p><span class="badge">Vare sendt</span></div>
        </header>
        <section class="grid">
          <div>
            <p class="kicker">Mottaker</p>
            <p><strong>${esc(recipientName)}</strong></p>
            ${customer.address_street?`<p>${esc(customer.address_street)}</p>`:''}
            ${recipientZipCity?`<p>${esc(recipientZipCity)}</p>`:''}
            ${customer.address_country?`<p>${esc(customer.address_country)}</p>`:''}
            ${customer.email?`<p>E-post: ${esc(customer.email)}</p>`:''}
            ${customer.phone?`<p>Tlf: ${esc(customer.phone)}</p>`:''}
          </div>
          <div>
            <p class="kicker">Utsendingsdetaljer</p>
            <p><strong>Sendt dato:</strong> ${esc(date(order.shipped_at || order.created_at))}</p>
            ${order.shipped_by?`<p><strong>Kvittert av:</strong> ${esc(order.shipped_by)}</p>`:''}
            <p><strong>Fraktør:</strong> ${esc(freighterText)}</p>
            ${order.tracking_number?`<p><strong>Sporingsnummer:</strong> ${esc(order.tracking_number)}</p>`:''}
            ${totalWeightText?`<p><strong>Total kollivekt:</strong> ${esc(totalWeightText)}</p>`:''}
            <p><strong>Betaling:</strong> ${esc(statusText(order))} (${esc(formatMethod(order.payment_method))})</p>
          </div>
        </section>
        <table>
          <thead><tr><th>Vare</th><th class="num">Antall</th><th class="num">Vekt</th><th class="num">Sum</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="4">Ingen varelinjer registrert.</td></tr>'}</tbody>
        </table>
        <div class="totals">
          ${vat.hasVat?`<div><span>Delsum eks. MVA</span><span>${esc(money(vat.subtotalMinor))}</span></div>`:''}
          ${vat.showVatRow?`<div><span>${esc(vat.vatLineLabel)}</span><span>${esc(vat.vatLineValue)}</span></div>`:''}
          <div class="grand"><span>${esc(vat.totalLabel)}</span><span>${esc(money(order.total_minor))}</span></div>
          ${vat.exemptNote?`<div style="justify-content:flex-end;font-size:11px;color:#64748b">${esc(vat.exemptNote)}</div>`:''}
        </div>
        <footer class="foot">
          <span>Bekreftelse på at varene i ordre ${esc(orderNo)} er sendt.</span>
          <span>${esc(senderName)}${company.contact_phone?` · Tlf: ${esc(company.contact_phone)}`:''}</span>
        </footer>
      </main>
    </body></html>`;
  }
  function printShippingLabel() {
    if (!state.detail) return;
    openPrintableDocument(buildShippingLabelHtml(state.detail, 'a4'), 'width=820,height=860');
  }
  function printPackingSlip() {
    if (!state.detail) return;
    openPrintableDocument(buildPackingSlipHtml(state.detail), 'width=880,height=920');
  }
  function printShippingReceipt() {
    if (!state.detail) return;
    openPrintableDocument(buildShippingReceiptHtml(state.detail), 'width=860,height=920');
  }
  async function sendShippingReceipt(form) {
    const order = state.detail;
    if (!order || state.sendingShippingReceipt || order.fulfillment_status !== 'shipped') return;
    const fd = new FormData(form);
    const email = String(fd.get('email') || '').trim();
    const note = String(fd.get('message') || '').trim();
    state.shippingReceiptEmail = email;
    state.shippingReceiptNote = note;
    state.sendingShippingReceipt = true;
    state.shippingReceiptError = '';
    state.shippingReceiptSuccess = '';
    showDetail(order);
    try {
      const result = await window.SalesOnlineOrdersApi('online_order_shipping_receipt', {
        method:'POST',
        data:{order_id: order.id, email, message: note}
      });
      state.sendingShippingReceipt = false;
      state.editingShippingReceipt = false;
      state.shippingReceiptError = '';
      state.shippingReceiptNote = '';
      state.shippingReceiptSuccess = result.message || `Utsendingskvittering lagt i e-postkøen til ${email}`;
      state.detail = result.order || order;
      showDetail(state.detail);
      if (window.SalesOnlineOrdersRefresh) await window.SalesOnlineOrdersRefresh();
    } catch (error) {
      state.sendingShippingReceipt = false;
      state.shippingReceiptError = error.message || 'Kunne ikke sende utsendingskvittering.';
      showDetail(order);
    }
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
      fulfillment_type: String(fd.get('fulfillment_type') || 'ship').trim(),
      freighter: String(fd.get('freighter') || '').trim()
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
    const freighterInput = form.elements.freighter;
    const message = form.querySelector('.sales-online-form-message');
    const button = document.getElementById('sales-online-ship-submit');
    const draft = input.value.trim();
    const freighterDraft = freighterInput ? freighterInput.value.trim() : '';
    state.trackingDraft = draft;
    state.freighterDraft = freighterDraft;
    state.shipping = true;
    if (button) button.disabled = true;
    input.disabled = true;
    if (freighterInput) freighterInput.disabled = true;
    message.className = 'sales-online-form-message'; message.textContent = 'Oppdaterer ordre…';
    try {
      const result = await window.SalesOnlineOrdersApi('online_order_ship',{method:'POST',data:{order_id:order.id,expected_revision:order.shipping_revision,tracking_number:draft,freighter:freighterDraft}});
      state.detail = result.order || order;
      state.trackingDraft = String(state.detail.tracking_number||'');
      state.freighterDraft = String(state.detail.freighter||state.detail.shipping_carrier||'');
      state.revisionStale = false;
      state.shipping = false;
      if (result.parcel_sent_email_message) {
        state.shippingReceiptSuccess = result.parcel_sent_email_message;
        state.shippingReceiptError = '';
      } else if (result.parcel_sent_email_warning) {
        state.shippingReceiptSuccess = '';
        state.shippingReceiptError = result.parcel_sent_email_warning;
      }
      showDetail(state.detail);
      if (window.SalesOnlineOrdersRefresh) await window.SalesOnlineOrdersRefresh();
    } catch (error) {
      state.shipping = false;
      input.disabled = false;
      input.value = draft;
      if (freighterInput) { freighterInput.disabled = false; freighterInput.value = freighterDraft; }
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
    const freighterInput = document.getElementById('sales-online-freighter');
    if (freighterInput) state.freighterDraft = freighterInput.value;
    const draft = state.trackingDraft;
    const freighterDraft = state.freighterDraft;
    button.disabled = true; button.textContent = 'Laster ordre…';
    try {
      const result = await window.SalesOnlineOrdersApi('order',{query:{order_id:state.detail.id}});
      state.detail = result.order || state.detail;
      state.trackingOrderId = state.detail.id;
      state.trackingDraft = draft;
      state.freighterDraft = freighterDraft;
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
    if (event.target.closest('[data-online-print-packing-slip]')) {printPackingSlip();return;}
    if (event.target.closest('[data-online-print-shipping-receipt]')) {printShippingReceipt();return;}
    if (event.target.closest('[data-online-shipping-receipt-toggle]') && state.detail) {
      state.editingShippingReceipt = true; state.shippingReceiptError = ''; state.shippingReceiptSuccess = ''; showDetail(state.detail); return;
    }
    if (event.target.closest('[data-online-shipping-receipt-cancel]') && state.detail) {
      state.editingShippingReceipt = false; state.shippingReceiptError = ''; showDetail(state.detail); return;
    }
    if (event.target.closest('[data-online-open-customer]') && state.detail) {showCustomerProfile(state.detail);return;}
    if (event.target.closest('[data-online-back-to-order]') && state.detail) {showDetail(state.detail);return;}
    const histOrder = event.target.closest('[data-online-open-history-order]');
    if (histOrder && window.SalesAdminShowOrder) {window.SalesAdminShowOrder(histOrder.dataset.onlineOpenHistoryOrder);return;}
    const prodLink = event.target.closest('[data-online-open-product]');
    if (prodLink && window.SalesAdminOpenProduct) {window.SalesAdminOpenProduct(prodLink.dataset.onlineOpenProduct);return;}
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
    if(event.target?.id==='sales-online-shipping-receipt-form'){event.preventDefault();sendShippingReceipt(event.target);}
  });
  document.addEventListener('change',event=>{
    if(event.target?.matches('[data-online-payment-status]') && state.detail){
      state.paymentDraftStatus = event.target.value;
      showDetail(state.detail);
    }
  });
  document.addEventListener('input',event=>{
    if(event.target?.id==='sales-online-tracking')state.trackingDraft=event.target.value;
    if(event.target?.id==='sales-online-freighter')state.freighterDraft=event.target.value;
  });
  window.SalesOnlineOrders = {render,showDetail,isBusy:()=>state.shipping||state.savingDetails||state.savingPayment||state.sendingShippingReceipt,shortOrderNo,fulfillmentLabel,formatWeight,buildShippingLabelHtml,buildPackingSlipHtml,buildShippingReceiptHtml};
})();
