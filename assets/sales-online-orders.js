(() => {
  'use strict';
  const host = document.getElementById('sales-orders');
  if (!host) return;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = minor => new Intl.NumberFormat('nb-NO', {style:'currency', currency:'NOK'}).format((Number(minor) || 0) / 100);
  const date = value => {
    if(!value)return '–';
    const parsed=new Date(typeof value==='string'?value.replace(' ','T'):value);
    return Number.isNaN(parsed.getTime())?'Ukjent tidspunkt':new Intl.DateTimeFormat('nb-NO', {dateStyle:'medium',timeStyle:'short'}).format(parsed);
  };
  const statuses = {paid:'Betalt', pending:'Venter på betaling', authorized:'Reservert, ikke betalt', failed:'Betaling feilet', unknown:'Ukjent betaling', cancelled:'Avbrutt', refunded:'Refundert', shipped:'Sendt'};
  const state = {orders:[], filter:'all', detail:null, shipping:false, trackingOrderId:null, trackingDraft:'', revisionStale:false};
  const statusText = order => statuses[String(order.payment_status || order.status || 'unknown').toLowerCase()] || `Status: ${order.payment_status || order.status || 'ukjent'}`;
  const paid = order => String(order?.payment_status || '').toLowerCase() === 'paid';
  const formatMethod = method => ({vipps:'Vipps',cash:'Kontant',card:'Kort'}[String(method||'').toLowerCase()] || method || '–');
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
      const fulfillment = online ? (order.fulfillment_status === 'shipped' ? 'Sendt' : 'Ikke sendt') : '';
      return `<tr class="sales-order-row${online?' is-online':''}${isUnpaid?' is-unpaid':''}" data-order="${esc(order.id)}" tabindex="0" role="button" aria-label="${esc(`${source}, ordre ${order.order_number||''}, ${status}, ${money(order.total_minor)}. Åpne detaljer`)}">
        <td data-label="Ordre"><strong>${esc(order.order_number||'Salg')}</strong><small class="sales-order-type">${source}</small></td>
        <td data-label="Tidspunkt">${esc(date(order.created_at))}</td>
        <td data-label="Betaling">${esc(formatMethod(order.payment_method))}</td>
        <td data-label="Status"><span class="sales-ledger-status">${esc(status)}</span>${online?`<small class="sales-order-fulfillment">${esc(fulfillment)}${order.tracking_number?` · ${esc(order.tracking_number)}`:''}</small>`:''}</td>
        <td class="text-end" data-label="Sum"><strong>${esc(money(order.total_minor))}</strong></td><td class="text-end" data-label="Handling"><span class="sales-order-open-label">Åpne</span></td>
      </tr>`;
    }).join('');
  }
  function customerBlock(customer = {}, source = '') {
    const name = customer.name || [customer.first_name,customer.last_name].filter(Boolean).join(' ') || 'Ikke oppgitt';
    const address = [customer.address_street, [customer.address_zip,customer.address_city].filter(Boolean).join(' ')].filter(Boolean);
    if (customer.address_country) address.push(customer.address_country);
    const facts = [['Kunde-ID',customer.id],['Navn',name],['E-post',customer.email],['Telefon',customer.phone],['Bedrift',customer.company_name],['Adresse',address.join(', ')]]
      .filter(([,value]) => value !== undefined && value !== null && value !== '');
    return `<section class="sales-online-section"><div class="sales-online-section-heading"><span>01</span><h3>Kunde</h3></div><dl class="sales-online-facts">${facts.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')||'<div><dt>Kontaktinfo</dt><dd>Ikke tilgjengelig</dd></div>'}</dl><small class="sales-online-source">${source==='snapshot'?'Opplysninger lagret ved bestilling':source==='profile'?'Kundeprofil':'Gjesteordre'}</small></section>`;
  }
  function itemAnswers(item) {
    const answers = Array.isArray(item.form_answers) ? item.form_answers : Object.entries(item.form_data || {}).map(([label,value])=>({label,value}));
    if (!answers.length) return '';
    return `<dl class="sales-online-answers">${answers.map(answer=>`<div><dt>${esc(answer.label||answer.field_name||'Svar')}</dt><dd>${esc(answer.display_value??answer.value??'–')}</dd></div>`).join('')}</dl>`;
  }
  function detailMarkup(order) {
    const customer = order.customer || {};
    const payment = String(order.payment_status||'unknown').toLowerCase();
    const shippingReady = order.shipping_available !== false;
    const shipped = order.fulfillment_status === 'shipped';
    const canEditShipping = shippingReady && order.can_ship === true;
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
        <p class="sales-online-shipping-state ${shipped?'is-shipped':''}">${shipped?'Ordren er merket sendt':'Ordren er ikke sendt'}</p>
        ${order.shipped_at?`<p class="sales-online-muted">Sendt ${esc(date(order.shipped_at))}${order.shipped_by?` · ${esc(order.shipped_by)}`:''}</p>`:''}
        ${canEditShipping&&!paid(order)?'<p class="sales-online-warning">Betalingen er ikke bekreftet. «Merk som sendt» registrerer bare forsendelsen og endrer ikke betalingsstatus.</p>':''}
        ${canEditShipping?`<form id="sales-online-ship-form" class="sales-online-ship-form"><label for="sales-online-tracking">Sporingsnummer <span>valgfritt</span></label><div class="sales-online-ship-controls"><input id="sales-online-tracking" name="tracking_number" class="form-control" maxlength="100" autocomplete="off" value="${esc(draft)}" placeholder="Legg til sporingsnummer" ${state.shipping?'disabled':''}></div><p class="sales-online-form-message ${state.revisionStale?'is-error':''}" role="status" aria-live="polite">${state.revisionStale?'Ordren er endret siden den ble åpnet. Last inn siste versjon før du prøver igjen.':''}</p>${state.revisionStale?'<button type="button" class="btn btn-sm btn-outline-primary sales-online-reload" data-online-reload>Last inn ordre på nytt</button>':''}</form>`:
        `<p class="sales-online-muted">Denne ordren kan ikke sendes nå.</p>`}
      </section>`;
    return `<div class="sales-online-detail" data-online-detail>
      <header class="sales-online-order-head"><div><span class="sales-online-eyebrow">Nettbestilling · ${esc(order.order_number||'Ordre')}</span><h3>${esc(customer.name||[customer.first_name,customer.last_name].filter(Boolean).join(' ')||'Kundeordre')}</h3><p>${esc(date(order.created_at))}</p></div><div class="sales-online-statuses"><span class="sales-online-payment status-${esc(payment)}">${esc(statusText(order))}</span><span class="sales-online-fulfillment">${shipped?'Sendt':'Ikke sendt'}</span></div></header>
      ${warning}
      ${order.notes?`<section class="sales-online-order-notes"><strong>Ordrenotat</strong><p>${esc(order.notes)}</p></section>`:''}
      <div class="sales-online-detail-grid">${customerBlock(customer,order.customer_source)}<section class="sales-online-section sales-online-items"><div class="sales-online-section-heading"><span>02</span><h3>Bestilte varer</h3></div>
        ${(order.items||[]).map(item=>`<article class="sales-online-item"><div class="sales-online-item-top"><div><strong>${esc(item.description||'Vare')}</strong><small>${esc(item.quantity)} ${esc(item.unit||'stk.')} · ${esc(money(item.unit_price_minor))} per enhet</small>${item.notes?`<small class="sales-online-item-note">Notat: ${esc(item.notes)}</small>`:''}</div><strong>${esc(money(item.total_minor))}</strong></div>${itemAnswers(item)}</article>`).join('')||'<p class="sales-online-muted">Ingen varelinjer registrert.</p>'}
        <div class="sales-online-total"><span>Ordresum</span><strong>${esc(money(order.total_minor))}</strong></div></section>${shipping}</div>
    </div>`;
  }
  function showDetail(order) {
    state.detail = order;
    if (state.trackingOrderId !== order.id) {
      state.trackingOrderId = order.id;
      state.trackingDraft = String(order.tracking_number||'');
      state.revisionStale = false;
    }
    const open = window.SalesAdminOpenDialog;
    if (!open) return;
    const canEditShipping = order.shipping_available !== false && order.can_ship === true;
    open(`Nettordre ${order.order_number||''}`,detailMarkup(order),{kind:'online-order',kicker:'Salgsordre',footer:`<button type="button" class="btn btn-outline-secondary" data-close-dialog ${state.shipping?'disabled':''}>Lukk</button>${canEditShipping?`<button id="sales-online-ship-submit" type="submit" form="sales-online-ship-form" class="btn btn-primary" ${state.shipping||state.revisionStale?'disabled':''}>${state.shipping?'Lagrer…':order.fulfillment_status==='shipped'?'Oppdater sending':'Merk som sendt'}</button>`:''}`});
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
      state.trackingDraft = String(state.detail.tracking_number||draft);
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
    if (reload) reloadOrder(reload);
  });
  host.addEventListener('keydown',event=>{
    const row = event.target.closest('[data-order]');
    if (row && (event.key==='Enter'||event.key===' ')) {event.preventDefault();row.click();}
  });
  document.addEventListener('submit',event=>{
    if(event.target?.id==='sales-online-ship-form'){event.preventDefault();ship(event.target);}
  });
  document.addEventListener('input',event=>{
    if(event.target?.id==='sales-online-tracking')state.trackingDraft=event.target.value;
  });
  window.SalesOnlineOrders = {render,showDetail,isBusy:()=>state.shipping};
})();
