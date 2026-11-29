(function () {
  'use strict';
  const root = document.getElementById('sales-admin');
  if (!root) return;
  // PortalWorkspace reparents this existing dialog outside #sales-admin.
  // Keep addressing the same controls after the move, not an empty former host.
  const salesDialog = document.getElementById('sales-dialog');
  const $ = (selector, scope = root) => scope.querySelector(selector) ||
    (scope === root && salesDialog
      ? (salesDialog.matches(selector) ? salesDialog : salesDialog.querySelector(selector))
      : null);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const safeUrl = value => {
    if (typeof value !== 'string' || !value.trim()) return '';
    try { const url = new URL(String(value || ''), location.origin); return ['http:', 'https:'].includes(url.protocol) ? url.href : ''; } catch (_) { return ''; }
  };
  const money = minor => new Intl.NumberFormat('nb-NO', {style:'currency',currency:'NOK'}).format((Number(minor) || 0) / 100);
  const date = value => value ? new Intl.DateTimeFormat('nb-NO',{dateStyle:'medium',timeStyle:'short'}).format(new Date(value)) : '–';
  const state = {csrf:'',taxRegistered:0,cashierName:'',products:[],methods:[],methodError:'',cart:null,pending:null,selectedMethod:'cash',selectedGatewayId:null,mutationQueue:Promise.resolve(),busy:false,orders:[],pollTimer:0,pollAbort:null,statusRequest:false,cancelSubmitting:false,checkoutSubmitting:false,pollBackoff:6000,dialog:null,lastFocus:null,productController:null,checkoutUncertain:false,cartRecovery:null,cartRecoveryBusy:false,paymentNotice:'',deadlineTimer:0,serverOffset:0,fullscreenPlaceholder:null,fullscreenFallback:false,registerState:null,registerError:'',registerNotice:'',registerBusy:false,registerPrintedDocuments:new Set(),registerMutationKeys:new Map(),registerPrintBusy:false,registerPrintNotices:{},registerDocuments:[],registerDocumentsLoading:false,registerDocumentsRequest:0,registerDocumentsRegisterId:null,registerDocumentsNext:null,productNotice:''};
  const paymentLocked = () => !!(state.pending || state.cartRecovery || state.checkoutUncertain || state.checkoutSubmitting || state.cancelSubmitting);
  const cartLocked = () => paymentLocked() || state.busy;
  function taxRegisterReady() {
    if(Number(state.taxRegistered)!==1)return true;
    if(state.registerError)return false;
    if(!state.registerState)return false;
    const snapshot=state.registerState;
    const selected=snapshot.registers?.find(r=>String(r.id)===String(snapshot.selected_register_id));
    return !snapshot.readiness_error && !!snapshot.period &&
      String(snapshot.period.status||'open').toLowerCase()==='open' &&
      String(selected?.status||'').toLowerCase()==='active';
  }
  function taxRegisterReason() {
    const snapshot=state.registerState;
    if(state.registerError)return state.registerError;
    if(!snapshot)return 'Kassepunktstatus er ikke tilgjengelig. Åpne Kassepunkt og kontroller oppsettet før varesalg.';
    if(snapshot?.readiness_error)return snapshot.readiness_error;
    if(!snapshot?.registers?.length)return 'Opprett et kassepunkt før du registrerer varesalg.';
    const selected=snapshot.registers.find(r=>String(r.id)===String(snapshot.selected_register_id));
    if(!selected)return 'Velg et kassapunkt før du registrerer varesalg.';
    if(String(selected.status||'').toLowerCase()==='draft')return 'Kassapunktet er et utkast. Aktiver det i Kassepunkt før du starter salget.';
    if(String(selected.status||'').toLowerCase()!=='active')return 'Valgt kassapunkt er ikke aktivt. Velg et aktivt kassapunkt.';
    if(!snapshot.period)return 'Åpne en kassaperiode før du legger varer i handlekurven.';
    if(String(snapshot.period.status||'open').toLowerCase()!=='open')return 'Kassaperioden er ikke åpen. Avklar perioden i Kassepunkt før du fortsetter.';
    return 'Kasseoppsettet er ikke klart. Kontroller Kassepunkt.';
  }
  function renderRegisterGate() {
    const box=$('#sales-register-gate');
    if(!box)return;
    const gated=Number(state.taxRegistered)===1 && !taxRegisterReady() && !state.pending && !state.cartRecovery;
    box.hidden=!gated;
    if(gated)box.innerHTML=`<strong>Kasse ikke klar</strong><span>${esc(taxRegisterReason())}</span><button class="btn btn-sm btn-outline-primary" type="button" id="sales-gate-register">Åpne Kassepunkt</button>`;
  }
  const methodName = m => m?.method_type === 'cash' ? 'Kontant' : (m?.method_name || 'Betaling');
  root.addEventListener('error',event=>{
    const image=event.target;
    if(image?.tagName!=='IMG' || !image.closest('.sales-product-image'))return;
    image.parentElement.innerHTML='<span class="sales-product-placeholder" aria-hidden="true"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4M12 11v10"/></svg></span>';
  },true);
  const usableMethods = () => (state.methods || []).filter(m => m.available && (m.is_active===undefined || Number(m.is_active)===1) && (m.method_type==='cash' || (m.method_type==='vipps' && !state.methodError)));
  const paymentKey = m => m.method_type==='cash'?'cash':m.id;
  const selectedPayment = () => usableMethods().find(m=>m.method_type===state.selectedMethod && (m.method_type==='cash' || m.id===state.selectedGatewayId));
  let previewDialogClosing = false;
  salesDialog?.addEventListener('click',event=>{
    if(!root.contains(salesDialog) && event.target.closest('[data-close-dialog]'))closeDialog();
  });
  function modal(title, content, opts = {}) {
    if (state.dialog?.kind === 'fields' && !closeFields()) return false;
    const dialog = $('#sales-dialog'); if(dialog.hidden)state.lastFocus = document.activeElement;
    dialog.classList.toggle('sales-product-dialog',opts.kind==='product');
    dialog.classList.toggle('sales-online-order-dialog',opts.kind==='online-order');
    $('#sales-dialog-title').textContent = title; $('#sales-dialog-kicker').textContent = opts.kicker || 'Salgsrom';
    $('#sales-dialog-body').innerHTML = content; $('#sales-dialog-foot').innerHTML = opts.footer || '';
    dialog.hidden = false; document.body.classList.add('sales-dialog-open'); state.dialog = opts;
    if (['product','online-order'].includes(opts.kind) && document.body.classList.contains('portal-wpreview') && window.PortalWorkspace) {
      document.body.classList.remove('sales-dialog-open');
      const previewHost=document.getElementById('pwp-dialog');
      const previewClass=opts.kind==='product'?'pwp-sales-product-open':'pwp-sales-order-open';
      const reuseSurface=previewHost?.open && previewHost.contains(dialog);
      if(reuseSurface) {
        const heading=document.getElementById('pwp-dialog-title');
        if(heading)heading.textContent=title;
      }
      if (!reuseSurface && !window.PortalWorkspace.show(dialog,title,{
        className:'sales-admin pwp-sales-surface',
        beforeClose:()=>!window.SalesOnlineOrders?.isBusy?.() && !$('#sales-save-product')?.disabled && !state.checkoutSubmitting && !state.cancelSubmitting && (state.dialog?.kind!=='fields' || closeFields()),
        onClose:()=>{previewDialogClosing=true;try{closeDialog(true);}finally{previewDialogClosing=false;previewHost?.classList.remove('pwp-sales-product-open','pwp-sales-order-open');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');}}
      })) { dialog.hidden=true;dialog.classList.remove('sales-product-dialog','sales-online-order-dialog');previewHost?.classList.remove('pwp-sales-product-open','pwp-sales-order-open');return false; }
      previewHost?.classList.remove('pwp-sales-product-open','pwp-sales-order-open');
      previewHost?.classList.add(previewClass);
      // The workspace's generic mount uses block; these surfaces need a bounded flex chain.
      dialog.style.display='flex';
      dialog.setAttribute('role','group');dialog.removeAttribute('aria-modal');
    }
    const initial = dialog.querySelector('[data-initial-focus]') || dialog.querySelector('.sales-dialog-close') || dialog.querySelector('.sales-dialog-card');
    initial?.focus(); return true;
  }
  function closeDialog(force = false) {
    if(window.SalesOnlineOrders?.isBusy?.())return false;
    if (!previewDialogClosing && $('#sales-dialog').closest('#pwp-dialog')) return window.PortalWorkspace.close(force);
    if(state.checkoutSubmitting || state.cancelSubmitting)return false;
    if (!force && state.dialog?.kind === 'fields' && !closeFields()) return;
    const dialog = $('#sales-dialog'); dialog.hidden = true; document.body.classList.remove('sales-dialog-open'); state.dialog = null;
    dialog.classList.remove('sales-product-dialog','sales-online-order-dialog');
    state.productController?.abort(); state.productController = null;
    state.lastFocus?.focus?.();
  }
  function focusableDialogItems() {
    return [...$('#sales-dialog').querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')]
      .filter(el=>!el.hidden && el.getClientRects().length);
  }
  async function api(action, {method='GET',data,signal,query={}} = {}) {
    const params = new URLSearchParams({action,...query});
    const response = await fetch(`/api/sales.php?${params}`, {
      method,credentials:'same-origin',signal,
      headers: method === 'POST' ? {'Content-Type':'application/json'} : undefined,
      body: method === 'POST' ? JSON.stringify({...data,csrf_token:state.csrf}) : undefined
    });
    let result;
    try { result = await response.json(); } catch (_) { throw new Error('Serveren svarte med et ugyldig svar. Utkastet er beholdt.'); }
    if (!response.ok || !result.success) {
      const error = new Error(result.message || 'Handlingen kunne ikke fullføres. Utkastet er beholdt.');
      error.status = response.status; error.result = result; throw error;
    }
    return result;
  }
  window.SalesOnlineOrdersApi = api;
  function setError(message) { const box = $('#sales-cart-error'); box.hidden = !message; box.textContent = message || ''; }
  function emptyCart() { return {id:null,revision:'',items:[],total_minor:0,subtotal_minor:0,tax_minor:0}; }
  function updateCart(cart) {
    if (!cart) return;
    state.cart = cart;
    renderCart();
  }
  function cartCount() { return (state.cart?.items || []).reduce((sum,item) => sum + Number(item.quantity || 0),0); }
  function renderMethods() {
    const methods = usableMethods();
    if (!selectedPayment()) {state.selectedMethod='cash';state.selectedGatewayId=null;}
    $('#sales-method-buttons').innerHTML = methods.map(m => {
      const active=m.method_type===state.selectedMethod && (m.method_type==='cash'||String(m.id)===String(state.selectedGatewayId));
      const displayName=methodName(m);
      const isVipps=m.method_type!=='cash' && displayName.trim().toLowerCase()==='vipps';
      const symbol=m.method_type==='cash'?'<i class="bi bi-cash-coin" aria-hidden="true"></i>':isVipps?'<img class="sales-vipps-logo" src="/assets/vipps-payment-logo.webp" alt="" aria-hidden="true">':'<i class="bi bi-credit-card" aria-hidden="true"></i>';
      return `<button type="button" class="sales-method-button${active?' is-selected':''}" data-method-key="${esc(paymentKey(m))}" aria-pressed="${active}" ${cartLocked()?'disabled':''}>${symbol}<span>${esc(displayName)}${m.is_demo?' · test':''}</span></button>`;
    }).join('');
    const unavailable=(state.methods||[]).filter(m=>!methods.some(u=>paymentKey(u)===paymentKey(m)));
    $('#sales-method-note').innerHTML = [state.methodError,...unavailable.map(m=>`${methodName(m)}: ${m.reason || 'Betalingsmåten er ikke tilgjengelig.'}`)].filter(Boolean).map(esc).join('<br>');
    if (!methods.length) $('#sales-method-note').textContent='Ingen aktiv betalingsmåte er konfigurert.';
  }
  function renderProducts() {
    renderRegisterGate();
    const term = ($('#sales-search').value || '').trim().toLocaleLowerCase('nb');
    const products = state.products.filter(p => Number(p.is_active) === 1 && ['kiosk','both'].includes(p.visibility || 'kiosk') &&
      (!term || `${p.name} ${p.sku || ''} ${p.barcode || ''}`.toLocaleLowerCase('nb').includes(term)));
    const host = $('#sales-products');
    if (!products.length) {
      host.innerHTML = `<div class="sales-empty sales-grid-empty"><strong>${state.products.length ? 'Ingen treff' : 'Ingen produkter ennå'}</strong><span>${state.products.length ? 'Prøv et annet søkeord.' : 'Legg til varer i Produkter og lager for å starte salget.'}</span></div>`;
      return;
    }
    host.innerHTML = products.map(p => {
      const img = safeUrl(p.img_product); const qty = Number(p.stock_quantity);
      const unavailable = Number(p.is_active) !== 1 || qty <= 0;
      const stock = !Number.isFinite(qty) ? '' : qty <= 0 ? 'Utsolgt' : qty <= Number(p.reorder_level || p.low_stock_threeshold || 0) ? `Lav beholdning · ${qty}` : `${qty} på lager`;
      return `<button type="button" class="sales-product-tile${unavailable?' is-unavailable':''}" data-product="${esc(p.id)}" ${unavailable||paymentLocked()||!taxRegisterReady()?'disabled':''} aria-label="${esc(p.name)}, ${esc(money(p.price_minor))}${stock?', '+esc(stock):''}">
        <span class="sales-product-image">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : '<span class="sales-product-placeholder" aria-hidden="true"><i class="bi bi-box-seam"></i></span>'}${unavailable?'<span class="sales-stock-overlay">Utsolgt</span>':''}</span>
        <span class="sales-product-meta"><strong>${esc(p.name)}</strong><span class="sales-product-price">${esc(money(p.price_minor))}</span>${stock ? `<small class="${qty <= 0?'stock-out':qty <= Number(p.reorder_level || p.low_stock_threeshold || 0)?'stock-low':''}">${esc(stock)}</small>` : ''}</span>
      </button>`;
    }).join('');
    renderRegisterGate();
  }
  function answerSummary(item) {
    const answers=Array.isArray(item.form_answers)?item.form_answers:
      Object.entries(item.form_data||{}).map(([label,value])=>({label,value}));
    return answers.map(answer=>`${esc(answer.label)}: ${esc(answer.display_value??answer.value)}`).join(' · ');
  }
  function renderCart() {
    const cart = state.cart || emptyCart(), items = cart.items || [];
    $('#sales-cart-count').textContent = cartCount();
    $('#sales-cart-lines').innerHTML = items.length ? items.map(item => `<article class="sales-cart-line">
      <div class="sales-line-main"><strong>${esc(item.name)}</strong><span>${esc(money(item.unit_price_minor))} / stk.</span>${item.notes ? `<small>${esc(item.notes)}</small>` : ''}${answerSummary(item)?`<small>${answerSummary(item)}</small>`:''}</div>
      <div class="sales-line-actions"><div class="sales-quantity" aria-label="Antall ${esc(item.name)}"><button type="button" data-line-qty="${esc(item.id)}" data-delta="-1" aria-label="Reduser antall">−</button><span>${esc(item.quantity)}</span><button type="button" data-line-qty="${esc(item.id)}" data-delta="1" aria-label="Øk antall">+</button></div><strong>${esc(money(item.total_minor))}</strong><button class="sales-remove" type="button" data-remove-line="${esc(item.id)}" aria-label="Fjern ${esc(item.name)} fra handlekurven"><i class="bi bi-trash3" aria-hidden="true"></i></button></div>
    </article>`).join('') : '<div class="sales-empty"><strong>Ingen varer ennå</strong><span>Velg et produkt for å starte salget.</span></div>';
    $('#sales-subtotal').textContent = money(cart.subtotal_minor); $('#sales-tax').textContent = money(cart.tax_minor); $('#sales-total').textContent = money(cart.total_minor);
    $('#sales-tax-row').hidden = !state.taxRegistered;
    const tender = Math.round((Number($('#sales-tendered').value) || 0) * 100);
    const change = Math.max(0,tender - Number(cart.total_minor || 0));
    $('#sales-change').textContent = money(change);
    const pending = !!state.pending;
    $('#sales-open-recovered-receipt').hidden = !state.completedOrder;
    $('#sales-checkout').disabled = !items.length || cartLocked() || !selectedPayment() ||
      (Number(state.taxRegistered)===1 && !taxRegisterReady() && !state.pending && !state.cartRecovery) ||
      (state.selectedMethod === 'cash' && (tender < Number(cart.total_minor || 0) || !$('#sales-tendered').value));
    $('#sales-checkout').textContent = state.checkoutUncertain ? 'Avventer betalingsstatus' : (state.selectedMethod === 'vipps' ? 'Fortsett med Vipps' : 'Bekreft kontantsalg');
    $('#sales-cash-panel').hidden = state.selectedMethod !== 'cash';
    $('#sales-next-customer').hidden = !state.completedOrder;
    $('#sales-open-payment').hidden = !pending;
    $('#sales-open-payment').textContent = state.dialog?.kind === 'vipps-pending' ? 'Betaling pågår' : 'Åpne betalingsvindu';
    // All controls must follow the same lock, including while the restored
    // cart is being fetched. A terminal provider reply alone is not a cart.
    root.querySelectorAll('[data-method-key],[data-line-qty],[data-remove-line],[data-product]').forEach(button=>{
      const fiscalGate=Number(state.taxRegistered)===1 && !taxRegisterReady() && !state.pending && !state.cartRecovery;
      button.disabled=(button.hasAttribute('data-product')?(paymentLocked()||fiscalGate):cartLocked()||fiscalGate) || button.classList.contains('is-unavailable');
    });
    $('#sales-scanner').disabled=Number(state.taxRegistered)===1 && !taxRegisterReady() && !state.pending && !state.cartRecovery;
    $('#sales-next-customer').disabled=cartLocked();
    updatePaymentStatus();
    renderRegisterGate();
  }
  function updatePaymentStatus() {
    const box = $('#sales-payment-status'), order = state.pending || (state.completedOrder?.payment_method === 'vipps' ? state.completedOrder : null);
    $('#sales-cancel-payment').hidden=!state.pending;
    if (!order) {
      if(state.paymentNotice){
        box.hidden=false;box.className='sales-payment-status';box.textContent=state.paymentNotice;
        if(state.cartRecovery){
          const retry=document.createElement('button');retry.type='button';retry.id='sales-recover-cart';
          retry.disabled=state.cartRecoveryBusy;retry.textContent=state.cartRecoveryBusy?'Henter handlekurven…':'Hent handlekurven igjen';
          box.append(retry);
        }
      }
      else box.hidden = true;
      return;
    }
    const status = order.payment_status || order.status || 'unknown';
    box.hidden = false; box.className = `sales-payment-status status-${esc(status)}`;
     const provider=order.provider_state?`<span>${esc(`Vipps: ${order.provider_state}`)}</span>`:'';
     const error=order.payment_error?`<span class="sales-payment-error">${esc(order.payment_error)}</span>`:'';
      const timer=state.pending?'<span id="sales-cart-pending-countdown" class="sales-countdown"></span>':'';
     const remaining=state.pending?remainingSeconds(order):null;
     box.innerHTML = `<strong>${esc(statusLabel(status))}</strong><span>${esc(order.order_number ? `Ordre ${order.order_number}` : 'Betalingsstatus synkroniseres')}</span>${provider}${error}${timer}${state.pending?`<button type="button" id="sales-check-status" ${remaining!==null&&remaining>0?'hidden':''}>Sjekk status</button>`:''}`;
      $('#sales-cancel-payment').hidden = !state.pending || ['paid','captured'].includes(status);
      $('#sales-cancel-payment').disabled = state.cancelSubmitting || state.statusRequest;
      const checkButton=$('#sales-check-status');if(checkButton)checkButton.disabled=state.statusRequest||state.cancelSubmitting;
     if(state.pending) updateCountdown();
  }
  function statusLabel(status) {
    return ({pending:'Venter på betaling',unknown:'Ukjent status – sjekk igjen',awaiting:'Venter på Vipps',authorized:'Betaling godkjent – sluttfører',captured:'Betalt',paid:'Betalt',aborted:'Avbrutt',cancelled:'Avbrutt',expired:'Utløpt',declined:'Avvist',rejected:'Avvist'})[status] || `Status: ${status}`;
  }
  async function refreshCart() {
    const r = await api('cart');
    state.cart=r.cart||emptyCart();
    if(r.pending_order&&isPaidPayment(r.pending_order)) {
      state.pending=null;state.completedOrder=r.pending_order;state.paymentNotice='';clearInterval(state.deadlineTimer);
    } else {
      state.completedOrder=null;
      state.pending = r.pending_order && !isTerminalPayment(r.pending_order) ? r.pending_order : null;
      if(state.pending)syncServerClock(state.pending);else clearInterval(state.deadlineTimer);
    }
    if (state.pending || !(r.cart?.items || []).length) state.checkoutUncertain = false;
    if (state.pending) startPolling(); else stopPolling();
    renderMethods();renderCart();
    return r;
  }
  async function recoverCancelledPayment(order) {
    if(state.cartRecoveryBusy)return;
    state.cartRecovery=order;state.cartRecoveryBusy=true;state.checkoutUncertain=true;
    state.pending=null;state.completedOrder=null;
    stopPolling();clearInterval(state.deadlineTimer);
    if(['vipps-pending','confirm-vipps'].includes(state.dialog?.kind))closeDialog(true);
    const status=String(order.payment_status||order.status).toLowerCase();
    const outcome=['declined','rejected'].includes(status)?'avvist':status==='expired'?'utløpt':'avbrutt';
    const notice=`Vipps-betalingsforsøket er ${outcome}. Varene er beholdt.`;
    const detail=order.payment_error?` ${order.payment_error}`:'';
    state.paymentNotice=`${notice} Henter handlekurven…${detail}`;
    setError('');renderMethods();renderCart();
    try {
      const result=await refreshCart();
      if(!state.pending&&!state.completedOrder&&!(result.cart?.id&&result.cart.items?.length))
        throw new Error('Serveren har ikke bekreftet den gjenåpnede handlekurven. Ingen ny betaling er sendt.');
      state.cartRecovery=null;state.checkoutUncertain=false;
      state.paymentNotice=state.pending||state.completedOrder?'':`${notice} Velg kontant eller prøv Vipps igjen.${detail}`;
    } catch(error) {
      // Preserve the known terminal attempt so a failed cart read can be
      // retried without sending a new payment or losing the original lines.
      state.checkoutUncertain=true;
      state.paymentNotice=`${notice} ${error.message}${detail}`;
    } finally {
      state.cartRecoveryBusy=false;renderMethods();renderCart();
    }
  }
  function isTerminalPayment(order) {
    const status=String(order?.payment_status||'').toLowerCase(), orderStatus=String(order?.status||'').toLowerCase();
    return ['cancelled','aborted','declined','expired','rejected'].includes(status) ||
      ['cancelled','declined','expired','aborted','rejected'].includes(orderStatus);
  }
  function queueMutation(action, data) {
    if(paymentLocked() || (Number(state.taxRegistered)===1 && !taxRegisterReady()))return Promise.resolve(false);
    const mutationId = crypto.randomUUID();
    state.mutationQueue = state.mutationQueue.then(async () => {
      const payload = {...data,revision:state.cart?.revision || '',mutation_id:mutationId};
      state.busy = true; renderCart(); setError('');
      let succeeded = false;
      try {
        const result = await api(action,{method:'POST',data:payload});
        updateCart(result.cart); succeeded = true; setError('');
      } catch (error) {
        setError(error.message);
        try { await refreshCart(); } catch (_) {}
        if (error.status !== 409) {
          // Preserve the exact mutation id/payload for an explicit safe retry.
          $('#sales-cart-error').dataset.retryAction = action;
          $('#sales-cart-error').dataset.retryPayload = JSON.stringify(payload);
          $('#sales-cart-error').innerHTML = `${esc(error.message)} <button type="button" id="sales-retry-mutation">Prøv samme handling igjen</button>`;
        }
      } finally { state.busy = false; renderCart(); }
      return succeeded;
    });
    return state.mutationQueue;
  }
  async function addProduct(product) {
    if(paymentLocked() || (Number(state.taxRegistered)===1 && !taxRegisterReady()))return;
    const controller = new AbortController(); state.productController?.abort(); state.productController = controller;
    let fields = [];
    try { if (product.has_fields) fields = (await api('fields',{query:{product_id:product.id},signal:controller.signal})).fields || []; }
    catch (e) { if (e.name !== 'AbortError') setError(e.message); return; }
    if (state.productController !== controller) return;
    if (!fields.length) { queueMutation('add',{product_id:product.id,quantity:1,notes:'',form_data:{}}); return; }
    const control = field => {
      const name = esc(field.field_name), label = esc(field.field_label || field.field_name), required = Number(field.is_required) ? 'required' : '';
      const opts = Array.isArray(field.options) ? field.options : (typeof field.options === 'string' ? (()=>{try{return JSON.parse(field.options)}catch(_){return []}})() : []);
      if (field.field_type === 'select') return `<label>${label}${required?'<em>Påkrevd</em>':''}<select class="form-select" name="${name}" ${required}><option value="">Velg</option>${opts.map(o=>`<option value="${esc(typeof o==='object'?o.value:o)}">${esc(typeof o==='object'?(o.label||o.value):o)}</option>`).join('')}</select></label>`;
      if (field.field_type === 'textarea') return `<label>${label}<textarea name="${name}" class="form-control" ${required}>${esc(field.default_value)}</textarea></label>`;
      const type = ['email','tel','number','date'].includes(field.field_type) ? field.field_type : 'text';
      return `<label>${label}${required?'<em>Påkrevd</em>':''}<input class="form-control" type="${type}" name="${name}" value="${esc(field.default_value)}" ${required} ${type==='number'?'step="any"':''}></label>`;
    };
    modal(product.name,`<p class="sales-muted">Tilpass varen før den legges i handlekurven.</p><form id="sales-customize" class="sales-form-grid">${fields.map(control).join('')}<label class="sales-span">Merknad <textarea name="notes" class="form-control" rows="2" maxlength="500"></textarea></label><label>Antall <input class="form-control" name="quantity" type="number" min="1" step="1" value="1" required></label></form>`,{kind:'customize',footer:'<button type="button" class="btn btn-outline-secondary" data-close-dialog>Tilbake</button><button type="button" id="sales-customize-add" class="btn btn-primary">Legg i handlekurv</button>'});
    $('#sales-customize-add').addEventListener('click',async event => {
      const form = $('#sales-customize'); if (!form.reportValidity()) return;
      const values = Object.fromEntries(new FormData(form).entries()), quantity = Math.max(1,Math.floor(Number(values.quantity) || 1)); delete values.quantity;
      const notes = values.notes || ''; delete values.notes;
      event.currentTarget.disabled=true;
      const ok=await queueMutation('add',{product_id:product.id,quantity,notes,form_data:values});
      if(ok)closeDialog(true);else if(event.currentTarget.isConnected)event.currentTarget.disabled=false;
    });
  }
  function productForm(product = null) {
    const p = product || {};
    const visibility = ['kiosk','online','both'].includes(p.visibility) ? p.visibility : 'kiosk';
    const sourceImages = Array.isArray(p.images) && p.images.length
      ? p.images
      : (p.img_product ? [{image_url:p.img_product,alt_text:'',is_primary:1,sort_order:0}] : []);
    let galleryImages = sourceImages.slice(0,12).map((image,index)=>({
      image_url:String(image?.image_url || ''), alt_text:String(image?.alt_text || ''),
      is_primary:Number(image?.is_primary)===1 || image?.is_primary===true,
      sort_order:Number.isFinite(Number(image?.sort_order))?Number(image.sort_order):index
    }));
    if(galleryImages.length && !galleryImages.some(image=>image.is_primary))galleryImages[0].is_primary=true;
    const localDateTime = value => {
      if(!value)return '';
      const d=new Date(String(value).replace(' ','T'));
      if(Number.isNaN(d.getTime()))return '';
      return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}T${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
    };
    const tax = state.taxRegistered ? `<details class="sales-form-details"><summary>Mva og avgift</summary><div class="sales-form-grid"><label>Mva-klasse<select class="form-select" name="tax_class"><option value="standard">Standard</option><option value="food">Næringsmidler</option><option value="transport">Transport</option><option value="exempt">Unntatt</option><option value="custom">Egen sats / nullsats</option></select></label><label>Mva-sats (%)<input class="form-control" name="tax_rate" type="number" min="0" max="100" step=".01" required value="${esc(p.tax_rate ?? (product?0:25))}"></label><label class="sales-check"><input type="checkbox" name="item_taxable" ${Number(p.item_taxable ?? (product?0:1)) ? 'checked' : ''}> Mva-pliktig</label></div></details>` : '';
    const body = `<form id="sales-product-form" class="sales-product-form">
      <label class="sales-span">Produktnavn <input class="form-control" name="name" required maxlength="180" value="${esc(p.name)}" autocomplete="off"></label>
      <div class="sales-form-grid"><label>${state.taxRegistered?'Salgspris inkl. MVA':'Salgspris'} <div class="input-group"><input class="form-control" name="selling_price" type="number" min="0" step=".01" required value="${esc(p.selling_price ?? (Number(p.price_minor||0)/100||''))}"><span class="input-group-text">kr</span></div></label><label>Kostpris <div class="input-group"><input class="form-control" name="cost_price" type="number" min="0" step=".01" value="${esc(p.cost_price ?? '')}"><span class="input-group-text">kr</span></div></label>${product ? '' : '<label>Startbeholdning<input class="form-control" name="stock_quantity" type="number" min="0" step="1" value="0"></label>'}</div>
      <details class="sales-form-details"><summary>Flere produktoplysninger</summary><div class="sales-form-grid"><label class="sales-span">Beskrivelse<textarea class="form-control" name="description" rows="2">${esc(p.description)}</textarea></label><section class="sales-gallery sales-span" aria-labelledby="sales-gallery-heading"><div class="sales-gallery-head"><div><strong id="sales-gallery-heading">Produktbilder</strong><small>Velg hovedbilde, sorter bildene og legg til alternativ tekst. Maks 12 bilder.</small></div><button type="button" class="btn btn-sm btn-outline-primary" id="sales-gallery-add" ${galleryImages.length>=12?'disabled':''}>Legg til bilde</button></div><div id="sales-gallery-list"></div></section><input type="hidden" data-sales-legacy-image-mirror value="${esc(p.img_product || '')}"><label>Enhet<input class="form-control" name="unit" value="${esc(p.unit || 'stk.')}"></label><label>Varsel ved lav beholdning<input class="form-control" name="reorder_level" type="number" min="0" step="1" value="${esc(p.reorder_level ?? '')}"></label><label>Lavlagergrense<input class="form-control" name="low_stock_threeshold" type="number" min="0" step="1" value="${esc(p.low_stock_threeshold ?? '')}"></label><label>Rabatt (%)<input class="form-control" name="discount_percent" type="number" min="0" max="100" step=".01" value="${esc(p.discount_percent ?? '')}"></label><label>Rabatt starter<input class="form-control" name="discount_starts_at" type="datetime-local" value="${esc(localDateTime(p.discount_starts_at))}"></label><label>Rabatt slutter<input class="form-control" name="discount_ends_at" type="datetime-local" value="${esc(localDateTime(p.discount_ends_at))}"></label></div></details>
      <label>Synlighet<select class="form-select" name="visibility"><option value="kiosk" ${visibility==='kiosk'?'selected':''}>Kasse</option><option value="online" ${visibility==='online'?'selected':''}>Nett</option><option value="both" ${visibility==='both'?'selected':''}>Kasse og nett</option></select></label>
      <div class="sales-form-grid"><label class="sales-check"><input type="checkbox" name="is_active" ${p.id ? Number(p.is_active)?'checked':'' : 'checked'}> Aktiv</label></div>
      ${tax}
      ${product ? `<section class="sales-code-panel"><div><span class="sales-kicker">Systemgenerert · skrivebeskyttet</span><div class="sales-code-row"><span>SKU</span><code>${esc(p.sku || 'Opprettes ved lagring')}</code><button type="button" class="btn btn-sm btn-outline-secondary" data-copy="${esc(p.sku || '')}" ${p.sku?'':'disabled'}>Kopier</button></div><div class="sales-code-row"><span>Strekkode</span><code>${esc(p.barcode || 'Opprettes ved lagring')}</code><button type="button" class="btn btn-sm btn-outline-secondary" data-copy="${esc(p.barcode || '')}" ${p.barcode?'':'disabled'}>Kopier</button></div></div>${p.id?`<img class="sales-barcode" src="/api/sales_barcode.php?product_id=${encodeURIComponent(p.id)}" alt="Code 128 strekkode for ${esc(p.name)}" loading="lazy">`:''}<button type="button" class="btn btn-sm btn-outline-primary" data-print-barcode="${esc(p.id || '')}" ${p.id?'':'disabled'}>Skriv ut etikett</button></section>
        <div class="sales-field-tools"><div><strong>Tilpasningsfelt</strong><small>Kundespørsmål før varen legges i kassen.</small></div><button type="button" class="btn btn-sm btn-outline-primary" id="sales-open-fields" ${p.id?'':'disabled'}>Rediger felt</button></div><div id="sales-fields-host" hidden></div>` : '<p class="sales-muted small mb-0">SKU og strekkode opprettes automatisk når produktet lagres.</p>'}
      <div class="sales-error" id="sales-product-error" role="alert" hidden></div>
    </form>`;
    modal(product ? 'Rediger produkt' : 'Nytt produkt',body,{kind:'product',footer:`${product?'<button type="button" class="btn btn-outline-danger me-auto" id="sales-remove-product">Fjern produkt</button>':''}<button type="button" class="btn btn-outline-secondary" data-close-dialog>Avbryt</button><button type="button" class="btn btn-primary" id="sales-save-product">${product?'Lagre endringer':'Opprett produkt'}</button>`});
    const form = $('#sales-product-form');
    const renderGallery = () => {
      const host=$('#sales-gallery-list');
      if(!host)return;
      host.innerHTML=galleryImages.length?galleryImages.map((image,index)=>`<article class="sales-gallery-item" data-gallery-index="${index}">
        <div class="sales-gallery-item-top"><span class="sales-gallery-number">Bilde ${index+1}${image.is_primary?' · Hovedbilde':''}</span><div class="sales-gallery-actions">
          <button type="button" class="btn btn-sm btn-outline-secondary" data-gallery-up="${index}" aria-label="Flytt bilde ${index+1} opp" ${index===0?'disabled':''}>Opp</button>
          <button type="button" class="btn btn-sm btn-outline-secondary" data-gallery-down="${index}" aria-label="Flytt bilde ${index+1} ned" ${index===galleryImages.length-1?'disabled':''}>Ned</button>
          <button type="button" class="btn btn-sm btn-outline-danger" data-gallery-remove="${index}" aria-label="Fjern bilde ${index+1}">Fjern</button></div></div>
        <label class="sales-gallery-url">Bildeadresse<input class="form-control" type="text" inputmode="url" data-portal-image-module="sales" data-gallery-url="${index}" placeholder="https://… eller /bilder/produkt.jpg" value="${esc(image.image_url)}" autocomplete="url" aria-label="Bildeadresse ${index+1}"></label>
        <label class="sales-gallery-alt">Alternativ tekst <span class="sales-muted">(valgfritt)</span><input class="form-control" type="text" maxlength="255" data-gallery-alt="${index}" value="${esc(image.alt_text)}" aria-label="Alternativ tekst for bilde ${index+1}"></label>
        <label class="sales-gallery-primary"><input type="radio" name="sales-gallery-primary" data-gallery-primary="${index}" ${image.is_primary?'checked':''} aria-label="Bruk bilde ${index+1} som hovedbilde"> Hovedbilde</label>
      </article>`).join(''):'<div class="sales-gallery-empty">Ingen produktbilder ennå. Legg til et bilde eller skriv inn en bildeadresse.</div>';
      $('#sales-gallery-add').disabled=galleryImages.length>=12;
      window.SharedImageUpload?.scan(host);
    };
    renderGallery();
    const syncGallery = () => {
      form.querySelectorAll('[data-gallery-url]').forEach(input=>{const image=galleryImages[Number(input.dataset.galleryUrl)];if(image)image.image_url=input.value.trim();});
      form.querySelectorAll('[data-gallery-alt]').forEach(input=>{const image=galleryImages[Number(input.dataset.galleryAlt)];if(image)image.alt_text=input.value;});
      const primary=form.querySelector('[data-gallery-primary]:checked');
      if(primary)galleryImages.forEach((image,index)=>image.is_primary=index===Number(primary.dataset.galleryPrimary));
    };
    $('#sales-gallery-add').addEventListener('click',()=>{
      if(galleryImages.length>=12)return;
      if((window.SharedImageUpload?.getPendingControls(form)||[]).length){errorBox.hidden=false;errorBox.textContent='Fullfør eller løs bildeopplastingen før du endrer bilderekkefølgen. Utkastet er beholdt.';return;}
      syncGallery();
      galleryImages.push({image_url:'',alt_text:'',is_primary:galleryImages.length===0,sort_order:galleryImages.length});
      renderGallery();
      const input=form.querySelector(`[data-gallery-url="${galleryImages.length-1}"]`);input?.focus();
    });
    $('#sales-gallery-list').addEventListener('input',syncGallery);
    $('#sales-gallery-list').addEventListener('change',syncGallery);
    $('#sales-gallery-list').addEventListener('click',event=>{
      const remove=event.target.closest('[data-gallery-remove]'),up=event.target.closest('[data-gallery-up]'),down=event.target.closest('[data-gallery-down]');
      if(remove||up||down){
        if((window.SharedImageUpload?.getPendingControls(form)||[]).length){errorBox.hidden=false;errorBox.textContent='Fullfør eller løs bildeopplastingen før du endrer bilderekkefølgen. Utkastet er beholdt.';return;}
      }
      if(remove){syncGallery();const index=Number(remove.dataset.galleryRemove);galleryImages.splice(index,1);if(galleryImages.length&&!galleryImages.some(image=>image.is_primary))galleryImages[0].is_primary=true;renderGallery();}
      if(up||down){syncGallery();const index=Number((up||down).dataset[up?'galleryUp':'galleryDown']),next=index+(up?-1:1);if(next<0||next>=galleryImages.length)return;[galleryImages[index],galleryImages[next]]=[galleryImages[next],galleryImages[index]];renderGallery();form.querySelector(`[data-gallery-url="${next}"]`)?.focus();}
    });
    form.addEventListener('invalid',event=>{
      const details=event.target.closest('details');
      if(details){details.open=true;const errorBox=$('#sales-product-error');errorBox.hidden=false;errorBox.textContent='Et felt lenger ned i produktopplysningene må rettes. Seksjonen er åpnet, og utkastet er beholdt.';window.setTimeout(()=>event.target.focus(),0);}
    },true);
    if (state.taxRegistered) {
      const taxClass=form.elements.tax_class,rate=form.elements.tax_rate,taxable=form.elements.item_taxable;
      taxClass.value=product?.tax_class || 'standard';
      const syncTax=()=>{rate.disabled=taxClass.value==='exempt' || !taxable.checked;rate.required=!rate.disabled;};
      syncTax();
      taxClass.addEventListener('change',()=>{
        taxable.checked=taxClass.value!=='exempt';
        rate.value=({standard:25,food:15,transport:12,exempt:0,custom:0})[taxClass.value];
        syncTax();
      });
      taxable.addEventListener('change',()=>{
        if(!taxable.checked){taxClass.value='exempt';rate.value='0';}
        else if(taxClass.value==='exempt'){taxClass.value='standard';rate.value='25';}
        syncTax();
      });
    }
    $('#sales-save-product').addEventListener('click', async () => {
      const button = $('#sales-save-product'), errorBox = $('#sales-product-error');
      const uploader=window.SharedImageUpload;
      const blocked=uploader?.getPendingControls(form) || [];
      if(blocked.length){
        errorBox.hidden=false;errorBox.textContent=blocked.some(record=>record.state==='pending')?'Vent til bildeopplastingen er ferdig før du lagrer. Utkastet er beholdt.':'En bildeopplasting feilet. Prøv på nytt, fjern feilen eller skriv inn en bildeadresse manuelt før du lagrer.';
        blocked[0].container.scrollIntoView({behavior:'smooth',block:'center'});blocked[0].pickButton.focus({preventScroll:true});return;
      }
      syncGallery();
      const images=galleryImages.map((image,index)=>({...image,sort_order:index})).filter(image=>image.image_url);
      if(images.length>12){errorBox.hidden=false;errorBox.textContent='Et produkt kan ha maksimalt 12 bilder.';return;}
      if(images.some(image=>!safeUrl(image.image_url))){errorBox.hidden=false;errorBox.textContent='Kontroller bildeadressene. Bruk en gyldig HTTP- eller HTTPS-adresse.';form.querySelector('[data-gallery-url]')?.focus();return;}
      if(images.length&&!images.some(image=>image.is_primary))images[0].is_primary=true;
      if (!form.reportValidity()) return;
      if (state.dialog?.kind === 'fields' && (state.dialog.instance?.isBusy?.() || state.dialog.instance?.isDirty?.())) {
        errorBox.hidden=false;
        errorBox.textContent='Lagre eller lukk skjemafeltredigeringen før du lagrer produktet. Utkastene er beholdt.';
        return;
      }
      const fd = new FormData(form), payload = Object.fromEntries(fd.entries());
      delete payload['sales-gallery-primary'];
      payload.images=images.map((image,index)=>({image_url:image.image_url,alt_text:image.alt_text,is_primary:image.is_primary?1:0,sort_order:index}));
      payload.img_product=images.find(image=>image.is_primary)?.image_url || '';
      ['is_active','item_taxable'].forEach(key => payload[key] = fd.has(key) ? 1 : 0);
      ['selling_price','cost_price','stock_quantity','tax_rate','reorder_level','low_stock_threeshold','discount_percent'].forEach(key => {
        if(payload[key]===undefined)return;
        payload[key]=String(payload[key]).trim();
        if(payload[key]==='' && ['cost_price','reorder_level','low_stock_threeshold','discount_percent'].includes(key))payload[key]='0';
      });
      ['discount_starts_at','discount_ends_at'].forEach(key=>{if(payload[key])payload[key]=payload[key].replace('T',' ')+':00';});
      if (!state.taxRegistered) ['tax_class','tax_rate','item_taxable'].forEach(k=>delete payload[k]);
      if (product) {
        if(!product.revision){errorBox.hidden=false;errorBox.textContent='Produktrevisjon mangler. Last inn produktet på nytt før du lagrer.';return;}
        payload.id = product.id; payload.expected_revision = String(product.revision);
      }
      button.disabled = true; button.textContent = 'Lagrer…'; errorBox.hidden = true;
      try {
        const result = await api('product_save',{method:'POST',data:payload});
        const index = state.products.findIndex(row=>row.id===result.product.id);
        if(index>=0) state.products[index]=result.product; else state.products.unshift(result.product);
        closeDialog(true); renderProducts(); renderAdminProducts();
      } catch (e) {
        errorBox.hidden=false;
        errorBox.textContent = e.status===409
          ? `Produktet er endret et annet sted. Utkastet er vist i skjemaet og beholdt. Last inn siden på nytt før du prøver igjen. ${e.message}`
          : `${e.message} Utkastet er beholdt.`;
        if(e.status===409) form.querySelector('[name="name"]')?.focus();
      }
      finally { if(button.isConnected){button.disabled=false;button.textContent=product?'Lagre endringer':'Opprett produkt';} }
    });
    if (product) {
      $('#sales-remove-product').addEventListener('click',async()=>{
        if(!window.confirm(`Fjerne «${product.name}»? Fysisk sletting krever både 0 på lager og ingen salgshistorikk. Hvis ett av vilkårene ikke er oppfylt, deaktiveres varen for å bevare historikken.`))return;
        const button=$('#sales-remove-product'),errorBox=$('#sales-product-error');
        button.disabled=true;errorBox.hidden=true;
        try {
          const removed=await api('product_remove',{method:'POST',data:{id:product.id,expected_revision:String(product.revision||'')}});
          const result=await api('products');
          state.products=result.products||[];state.productNotice=removed.message||'Produktet ble fjernet eller deaktivert.';closeDialog(true);renderProducts();renderAdminProducts();
        } catch(error) {
          errorBox.hidden=false;errorBox.textContent=error.message;
          button.disabled=false;
          try {const result=await api('products');state.products=result.products||[];renderProducts();renderAdminProducts();} catch(_){}
        }
      });
      $('#sales-open-fields').addEventListener('click',()=>{
        if(state.dialog?.kind==='fields') {
          if(closeFields()){$('#sales-fields-host').hidden=true;$('#sales-open-fields').textContent='Rediger felt';}
          return;
        }
        openFields(product);
      });
      form.querySelectorAll('[data-copy]').forEach(btn=>btn.addEventListener('click',async()=>{
        try {await navigator.clipboard.writeText(btn.dataset.copy); btn.textContent='Kopiert'; setTimeout(()=>{if(btn.isConnected)btn.textContent='Kopier'},1200);}
        catch(_){btn.textContent='Kopiering utilgjengelig';}
      }));
      form.querySelector('[data-print-barcode]')?.addEventListener('click',()=>printBarcode(product));
    }
  }
  function printBarcode(product) {
    const url = `/api/sales_barcode.php?product_id=${encodeURIComponent(product.id)}`;
    const win = window.open('', '_blank', 'width=440,height=320');
    if (!win) { $('#sales-product-error').hidden=false; $('#sales-product-error').textContent='Etikettvisning ble blokkert av nettleseren. Tillat utskrift for denne siden.'; return; }
    win.opener = null;
    const image = document.createElement('img'); image.src = url; image.alt = `Code 128 ${product.name}`;
    image.style.cssText='display:block;max-width:100%;height:100px;margin:30px auto 12px';
    const title = win.document.createElement('h1'); title.textContent = product.name; title.style.cssText='text-align:center;font:16px sans-serif';
    const code = win.document.createElement('p'); code.textContent = product.barcode || ''; code.style.cssText='text-align:center;font:13px monospace';
    win.document.body.append(title,image,code);
    image.onload = () => {win.focus();win.print();};
  }
  function renderAdminProducts() {
    document.dispatchEvent(new CustomEvent('sales:products-updated'));
    const term = ($('#sales-admin-search').value||'').trim().toLocaleLowerCase('nb');
    const products = state.products.filter(p=>!term || `${p.name} ${p.sku||''} ${p.barcode||''}`.toLocaleLowerCase('nb').includes(term));
    $('#sales-product-total').textContent = `${products.length} produkt${products.length===1?'':'er'}`;
    const host = $('#sales-admin-list');
    const notice=state.productNotice?`<div class="sales-register-notice" role="status">${esc(state.productNotice)}</div>`:'';
    if (!products.length) {host.innerHTML=`${notice}<div class="sales-empty"><strong>Ingen produkter funnet</strong><span>Opprett et produkt, eller prøv et annet søk.</span></div>`;return;}
    host.innerHTML=notice+products.map(p=>`<article class="sales-admin-row"><div class="sales-admin-photo">${safeUrl(p.img_product)?`<img src="${esc(safeUrl(p.img_product))}" alt="" loading="lazy">`:'<i class="bi bi-box-seam" aria-hidden="true"></i>'}</div><div class="sales-admin-name"><strong>${esc(p.name)}</strong><small>${esc(p.sku||'SKU opprettes ved lagring')} ${p.barcode?`· ${esc(p.barcode)}`:''}</small></div><div class="sales-admin-price"><strong>${esc(money(p.price_minor))}</strong><small>Kost ${esc(money(Math.round(Number(p.cost_price||0)*100)))}</small></div><div class="sales-stock-cell"><strong>${esc(p.stock_quantity ?? '—')}</strong><small>på lager</small></div><span class="sales-status-pill ${Number(p.is_active)?'is-active':'is-inactive'}">${Number(p.is_active)?'Aktiv':'Pauset'}</span><div class="sales-admin-actions"><button class="btn btn-sm btn-outline-primary" type="button" data-edit-product="${esc(p.id)}">Rediger</button><button class="btn btn-sm btn-outline-secondary" type="button" data-stock-product="${esc(p.id)}">Juster lager</button></div></article>`).join('');
  }
  function stockDialog(product) {
    modal('Juster lager',`<p class="sales-muted">${esc(product.name)} · nå ${esc(product.stock_quantity)} på lager.</p><form id="sales-stock-form" class="sales-form-grid"><label>Nytt lagerantall<input class="form-control" name="quantity" type="number" min="0" step="1" required value="${esc(product.stock_quantity)}"></label><label class="sales-span">Årsak til justering<textarea class="form-control" name="reason" rows="3" required maxlength="500" placeholder="For eksempel: varetelling 14. juni"></textarea></label><div id="sales-stock-error" class="sales-error sales-span" role="alert" hidden></div></form>`,{kind:'stock',footer:'<button class="btn btn-outline-secondary" type="button" data-close-dialog>Avbryt</button><button class="btn btn-primary" type="button" id="sales-save-stock">Lagre lagerantall</button>'});
    $('#sales-save-stock').addEventListener('click',async()=>{
      const form=$('#sales-stock-form'); if(!form.reportValidity())return;
      const button=$('#sales-save-stock'), error=$('#sales-stock-error');button.disabled=true;
      try {const r=await api('stock',{method:'POST',data:{product_id:product.id,quantity:Number(form.elements.quantity.value),reason:form.elements.reason.value.trim(),expected_quantity:Number(product.stock_quantity)}});const i=state.products.findIndex(p=>p.id===product.id);if(i>=0)state.products[i]=r.product;closeDialog(true);renderProducts();renderAdminProducts();}
      catch(e){error.hidden=false;error.textContent=`${e.message} Utkastet er beholdt.`;}finally{if(button.isConnected)button.disabled=false;}
    });
  }
  async function openFields(product) {
    if (!window.EntityFormFields?.mount) {$('#sales-product-error').hidden=false;$('#sales-product-error').textContent='Skjemafeltredigering er ikke tilgjengelig på denne siden.';return;}
    const host=$('#sales-fields-host'); host.hidden=false;host.innerHTML='';
    const instance=window.EntityFormFields.mount(host,{entityType:'sales_product',entityId:product.id,eventLayout:true,onSaved:()=>{
      host.hidden=true;state.dialog={kind:'product'};$('#sales-open-fields').textContent='Rediger felt';
      const status=document.createElement('p');status.className='sales-muted small mt-2';status.setAttribute('role','status');status.textContent='Skjemafeltene er lagret.';host.parentElement.insertBefore(status,host);
    }});
    $('#sales-open-fields').textContent='Lukk feltredigering';
    state.dialog={kind:'fields',instance};
    try {await instance.refresh();} catch (_) {}
  }
  function closeFields() {
    if(state.dialog?.kind!=='fields') return true;
    const instance=state.dialog.instance;
    if(instance?.isBusy?.())return false;
    if(instance?.isDirty?.() && !window.confirm('Du har ulagrede feltendringer. Forkaste dem og lukke?'))return false;
    state.dialog={kind:'product'};
    // Editor intentionally remains open until its save callback or explicit product dialog close.
    return true;
  }
  const salesIdempotency = () => crypto.randomUUID();
  function registerIntentSignature(payload) {
    const intent={...(payload||{})};
    delete intent.idempotency_key;
    return JSON.stringify(intent);
  }
  function registerIdempotency(scope, payload) {
    const signature=registerIntentSignature(payload), previous=state.registerMutationKeys.get(scope);
    if(!previous || previous.signature!==signature) state.registerMutationKeys.set(scope,{signature,key:salesIdempotency()});
    return state.registerMutationKeys.get(scope).key;
  }
  function clearRegisterIdempotency(scope, payload) {
    const previous=state.registerMutationKeys.get(scope);
    if(previous && previous.signature===registerIntentSignature(payload)) state.registerMutationKeys.delete(scope);
  }
  function registerPeriodLabel(period) {
    if (!period) return 'Ingen åpen kassaperiode';
    return `Periode ${period.period_number || period.id} · ${period.business_date || ''}`;
  }
  function updateRegisterSummary() {
    const snapshot = state.registerState, selected = snapshot?.registers?.find(r => String(r.id) === String(snapshot.selected_register_id));
    const status = $('#sales-register-status'), caption = $('#sales-period-caption');
    if (status) status.textContent = selected ? selected.name : 'Ikke valgt';
    if (caption) caption.textContent = snapshot?.period ? registerPeriodLabel(snapshot.period) : '';
    const cashier=$('#sales-cashier-caption');
    if(cashier)cashier.textContent=snapshot?.cashier_name ? `Kassemedarbeider · ${snapshot.cashier_name}` : '';
    renderRegisterGate();
    renderProducts();
    renderCart();
  }
  async function openRegisterDialog() {
    modal('Kassepunkt','<div class="sales-skeleton"></div>',{kind:'register'});
    try { await loadRegisterState(); } catch (_) {}
  }
  async function loadRegisterState() {
    try {
      const result = await api('register_state');
      state.registerState = result; state.registerError = result.readiness_error || '';
      updateRegisterSummary();
      if (state.dialog?.kind === 'register') renderRegisterDialog();
      return result;
    } catch (error) {
      state.registerError = error.message; updateRegisterSummary();
      if (state.dialog?.kind === 'register') renderRegisterDialog();
      throw error;
    }
  }
  function renderRegisterDialog() {
    const snapshot = state.registerState, host = $('#sales-dialog-body');
    if (!host || state.dialog?.kind !== 'register') return;
    if (!snapshot) {
      host.innerHTML = `<div class="sales-skeleton"></div>${state.registerError ? `<div class="sales-error" role="alert">${esc(state.registerError)}</div>` : ''}`;
      $('#sales-dialog-foot').innerHTML = '<button type="button" class="btn btn-outline-secondary" data-close-dialog>Lukk</button><button type="button" class="btn btn-primary" id="sales-register-retry">Prøv igjen</button>';
      $('#sales-register-retry')?.addEventListener('click', async () => { try { await loadRegisterState(); } catch (_) {} });
      return;
    }
    const regs = snapshot.registers || [], selected = regs.find(r => String(r.id) === String(snapshot.selected_register_id));
    const period = snapshot.period;
    const statusName = value => ({draft:'Utkast',active:'Aktiv',inactive:'Deaktivert',closed:'Lukket'})[String(value || '').toLowerCase()] || String(value || 'Ukjent');
    host.innerHTML = `
      <div class="sales-register-overview">
        <div><span class="sales-kicker">Valgt kassepunkt</span><strong>${esc(selected?.name || 'Ingen valgt')}</strong><small>${selected ? `${esc(statusName(selected.status))}${selected.register_code ? ` · ${esc(selected.register_code)}` : ''}` : 'Velg eller opprett et kassepunkt for å fortsette.'}</small></div>
        <div class="sales-register-period"><span class="sales-kicker">Kassaperiode</span><strong>${esc(period ? registerPeriodLabel(period) : 'Ikke åpnet')}</strong>${period ? `<small>Åpningsbeløp ${esc(money(period.opening_float_minor))}</small>` : '<small>Åpne en periode før kontantsalg.</small>'}</div>
      </div>
      ${snapshot.readiness_error ? `<div class="sales-error" role="alert">${esc(snapshot.readiness_error)}</div>` : ''}
      ${state.registerError ? `<div class="sales-error" role="alert">${esc(state.registerError)}</div>` : ''}
      ${state.registerNotice ? `<div class="sales-register-notice" role="status">${esc(state.registerNotice)}</div>` : ''}
      <div class="sales-register-list">${regs.length ? regs.map(reg => `<article class="sales-register-row"><div><strong>${esc(reg.name)}</strong><small>${esc(statusName(reg.status))}${reg.register_code ? ` · ${esc(reg.register_code)}` : ''}</small></div><div class="sales-register-row-actions">${String(reg.id) === String(snapshot.selected_register_id) ? '<span class="sales-register-current">Valgt</span>' : `<button class="btn btn-sm btn-outline-primary" type="button" data-register-select="${esc(reg.id)}">Velg</button>`}${String(reg.status).toLowerCase() === 'draft' ? `<button class="btn btn-sm btn-outline-secondary" type="button" data-register-activate="${esc(reg.id)}">Aktiver</button>` : ''}</div></article>`).join('') : '<div class="sales-empty"><strong>Ingen kassepunkt</strong><span>Opprett første kassepunkt for dette salgsstedet.</span></div>'}</div>
      <div class="sales-register-create"><div><strong>Nytt kassepunkt</strong><small>Kassepunktet får automatisk neste kassekode og knyttes til innlogget kassemedarbeider.</small></div><button class="btn btn-primary" type="button" id="sales-register-create">Opprett kassepunkt</button></div>
      ${selected && !period && String(selected.status).toLowerCase() === 'active' ? `<form id="sales-register-open-form" class="sales-register-open"><label>Åpningsbeløp<input class="form-control" name="opening_float" type="number" min="0" step=".01" inputmode="decimal" value="0.00" required></label><button class="btn btn-primary" type="submit">Åpne kassaperiode</button></form>` : ''}
      <div class="sales-register-actions"><button type="button" class="btn btn-outline-primary" data-register-action="cash" ${period?'':'disabled'}>Registrer kontant inn / ut</button><button type="button" class="btn btn-outline-primary" data-register-action="reports">Rapporter</button><button type="button" class="btn btn-outline-secondary" data-register-action="settlement" ${period?'':'disabled'}>Oppgjør</button></div>
      ${!period?`<p class="sales-muted">Rapporter kan åpnes for historiske perioder. Ny X-rapport og Z-oppgjør krever en aktiv, åpen periode.</p>`:''}
      <div class="sales-error" id="sales-register-inline-error" role="alert" hidden></div>`;
    $('#sales-dialog-foot').innerHTML = '<button type="button" class="btn btn-outline-secondary" data-close-dialog>Lukk</button><button type="button" class="btn btn-outline-secondary" id="sales-register-refresh">Oppdater</button>';
    $('#sales-register-refresh')?.addEventListener('click', async () => { try { await loadRegisterState(); } catch (_) {} });
    $('#sales-register-create')?.addEventListener('click', async event => {
      const button=event.currentTarget;
      if(state.registerBusy)return;
      button.disabled=true; clearRegisterError();
      const data={};
      data.idempotency_key=registerIdempotency('register_create',data);
      try { await registerPost('register_create',data); clearRegisterIdempotency('register_create',data); }
      catch (error) { showRegisterError(error.message); }
      finally { if(button.isConnected) button.disabled=false; }
    });
    $('#sales-register-open-form')?.addEventListener('submit', async event => {
      event.preventDefault(); const form=event.currentTarget, button=form.querySelector('button[type="submit"]');
      if (!form.reportValidity() || state.registerBusy) return;
      button.disabled=true; clearRegisterError();
      const data={register_id:String(snapshot.selected_register_id),opening_float_minor:Math.round(Number(form.elements.opening_float.value)*100)};
      data.idempotency_key=registerIdempotency('register_open',data);
      try { await registerPost('register_open',data); clearRegisterIdempotency('register_open',data); }
      catch(error) { showRegisterError(error.message); }
      finally { if(button.isConnected)button.disabled=false; }
    });
    host.querySelectorAll('[data-register-select]').forEach(button=>button.addEventListener('click',async()=>{
      button.disabled=true;clearRegisterError();
      try { await registerPost('register_select',{register_id:button.dataset.registerSelect}); }
      catch(error){showRegisterError(error.message);button.disabled=false;}
    }));
    host.querySelectorAll('[data-register-activate]').forEach(button=>button.addEventListener('click',async()=>{
      button.disabled=true;clearRegisterError();
      const data={register_id:button.dataset.registerActivate};
      data.idempotency_key=registerIdempotency(`register_activate:${data.register_id}`,data);
      try { await registerPost('register_activate',data); clearRegisterIdempotency(`register_activate:${data.register_id}`,data); }
      catch(error){showRegisterError(error.message);button.disabled=false;}
    }));
    host.querySelectorAll('[data-register-action]').forEach(button=>button.addEventListener('click',()=>{
      if(button.dataset.registerAction==='cash') registerCashDialog();
      else if(button.dataset.registerAction==='reports') registerReportsDialog('x_report');
      else if(button.dataset.registerAction==='settlement') registerReportDialog('z_report');
    }));
    if(state.registerBusy)host.querySelectorAll('button,input,select,textarea').forEach(control=>{control.disabled=true;});
  }
  function clearRegisterError() { const box=$('#sales-register-inline-error'); if(box){box.hidden=true;box.textContent='';} }
  function showRegisterError(message) { const box=$('#sales-register-inline-error');if(box){box.hidden=false;box.textContent=message;} }
  async function registerPost(action, data) {
    state.registerBusy=true;
    try {
      const result=await api(action,{method:'POST',data});
      if(result.registers) { state.registerState=result;state.registerError=result.readiness_error||'';updateRegisterSummary();renderRegisterDialog(); }
      else if(result.document) showRegisterDocument(result.document);
      await refreshCart();
      if(['register_cash','register_report','register_return'].includes(action)) {
        try { await loadRegisterState(); } catch (_) {}
      }
      return result;
    } catch(error) {
      // A rejected report/cash action is not a failed readiness lookup.
      // In particular an unfinished-cart Z rejection must leave that cart editable.
      if(state.dialog?.kind==='register') renderRegisterDialog();
      throw error;
    } finally {
      state.registerBusy=false;
      if(state.dialog?.kind==='register')renderRegisterDialog();
    }
  }
  function registerCashDialog() {
    const reg=state.registerState?.selected_register_id;
    modal('Kontantbevegelse',`<p class="sales-muted">Registrer kontanter som går inn i eller ut av kassen. Beløpet føres på valgt åpen periode.</p><form id="sales-register-cash-form" class="sales-form-grid"><label>Retning<select class="form-select" name="direction"><option value="in">Kontant inn</option><option value="out">Kontant ut</option></select></label><label>Beløp<input class="form-control" name="amount" type="number" min=".01" step=".01" inputmode="decimal" required></label><label class="sales-span">Årsak<textarea class="form-control" name="reason" rows="3" maxlength="500" required></textarea></label><div id="sales-register-action-error" class="sales-error sales-span" role="alert" hidden></div></form>`,{kind:'register-cash',footer:'<button type="button" class="btn btn-outline-secondary" data-close-dialog>Avbryt</button><button type="button" class="btn btn-primary" id="sales-register-cash-submit">Registrer kontantbevegelse</button>'});
    $('#sales-register-cash-submit').addEventListener('click',async()=>{
      const form=$('#sales-register-cash-form');if(!form.reportValidity()||state.registerBusy)return;
      const button=$('#sales-register-cash-submit'),error=$('#sales-register-action-error');button.disabled=true;error.hidden=true;
      const data={register_id:String(reg),direction:form.elements.direction.value,amount_minor:Math.round(Number(form.elements.amount.value)*100),reason:form.elements.reason.value.trim()};
      data.idempotency_key=registerIdempotency('register_cash',data);
      try {
        await registerPost('register_cash',data);clearRegisterIdempotency('register_cash',data);
        state.registerNotice='Kontantbevegelsen er registrert.';
        closeDialog(true);await openRegisterDialog();
      }
      catch(e){error.hidden=false;error.textContent=e.message;button.disabled=false;}
    });
  }
  async function loadRegisterDocuments(registerId, requestToken, beforeSequence=null, append=false) {
    state.registerDocumentsLoading=true;
    if(!append){state.registerDocuments=[];state.registerDocumentsNext=null;}
    const query={register_id:String(registerId)};
    if(beforeSequence!==null&&beforeSequence!=='')query.before_sequence=String(beforeSequence);
    try {
      const result=await api('register_reports',{query});
      const current=requestToken===state.registerDocumentsRequest &&
        state.dialog?.kind==='register-reports' &&
        String(state.registerDocumentsRegisterId)===String(registerId);
      if(current) {
        const incoming=result.documents||[];
        const merged=append?[...state.registerDocuments,...incoming]:incoming;
        const unique=new Map(merged.map(document=>[String(document.id),document]));
        state.registerDocuments=[...unique.values()].sort((a,b)=>Number(b.sequence_number||0)-Number(a.sequence_number||0));
        state.registerDocumentsNext=result.next_before_sequence??null;
      }
      return state.registerDocuments;
    } catch(error) {
      if(requestToken===state.registerDocumentsRequest && String(state.registerDocumentsRegisterId)===String(registerId) && !append)state.registerDocuments=[];
      throw error;
    } finally {
      if(requestToken===state.registerDocumentsRequest)state.registerDocumentsLoading=false;
    }
  }
  function registerReportRows(docs) {
    return docs.length?docs.map(doc=>`<article class="sales-register-row"><div><strong>${doc.document_type==='x_report'?'X-rapport':'Z-rapport'} · nr. ${esc(doc.sequence_number)}</strong><small>${esc(date(doc.created_at))}${doc.z_number?` · Z ${esc(doc.z_number)}`:''} · Periode ${esc(doc.period_id||'')}</small></div><button class="btn btn-sm btn-outline-primary" type="button" data-open-register-document="${esc(doc.id)}">Vis rapport</button></article>`).join(''):'<div class="sales-empty"><strong>Ingen rapporter ennå</strong><span>Historiske rapporter vises her, også fra avsluttede perioder.</span></div>';
  }
  function bindOlderRegisterReports(registerId,kind,requestToken) {
    const button=$('#sales-register-older');if(!button)return;
    button.addEventListener('click',async()=>{
      if(state.registerDocumentsLoading||requestToken!==state.registerDocumentsRequest)return;
      const history=$('.sales-report-history'),cursor=state.registerDocumentsNext;
      if(cursor===null||cursor==='')return;
      button.disabled=true;button.textContent='Henter eldre rapporter…';
      try {
        await loadRegisterDocuments(registerId,requestToken,cursor,true);
        if(requestToken!==state.registerDocumentsRequest||state.dialog?.kind!=='register-reports'||String(state.registerDocumentsRegisterId)!==String(registerId))return;
        history.innerHTML=`<h3>Rapporthistorikk</h3>${registerReportRows(state.registerDocuments)}${state.registerDocumentsNext!==null&&state.registerDocumentsNext!==''?'<button type="button" class="btn btn-sm btn-outline-primary mt-2" id="sales-register-older">Vis eldre rapporter</button>':''}`;
        bindOlderRegisterReports(registerId,kind,requestToken);
        $('#sales-dialog-body').querySelectorAll('[data-open-register-document]').forEach(item=>item.addEventListener('click',()=>showRegisterDocumentById(item.dataset.openRegisterDocument)));
      } catch(error) {
        const box=document.createElement('div');box.className='sales-error mt-2';box.setAttribute('role','alert');box.textContent=error.message;
        history.append(box);button.disabled=false;button.textContent='Prøv eldre rapporter igjen';
      }
    });
  }
  async function registerReportsDialog(kind='x_report', registerId=null) {
    const snapshot=state.registerState;
    const selected=snapshot?.registers?.find(r=>String(r.id)===String(registerId||snapshot.selected_register_id)) ||
      snapshot?.registers?.[0] || null;
    const requestToken=++state.registerDocumentsRequest;
    state.registerDocuments=[];
    state.registerDocumentsNext=null;
    state.registerDocumentsRegisterId=selected?.id??null;
    if(!selected) {
      modal('Rapporter',`<div class="sales-error" role="status">${esc(state.registerError||snapshot?.readiness_error||'Ingen kassapunkt er tilgjengelig for rapporthistorikk.')}</div><p class="sales-muted">Opprett eller kontroller kassapunktet før historikk kan vises.</p>`,{kind:'register-reports-empty',footer:'<button type="button" class="btn btn-outline-secondary" data-close-dialog>Lukk</button><button type="button" class="btn btn-primary" id="sales-open-register-setup">Åpne Kassepunkt</button>'});
      $('#sales-open-register-setup').addEventListener('click',()=>openRegisterDialog());
      return;
    }
    modal('Rapporter','<div class="sales-skeleton"></div>',{kind:'register-reports'});
    let loadError='';
    try {await loadRegisterDocuments(selected.id,requestToken);} catch(error){loadError=error.message;}
    if(requestToken!==state.registerDocumentsRequest || state.dialog?.kind!=='register-reports')return;
    const docs=state.registerDocuments.filter(doc=>['x_report','z_report'].includes(doc.document_type));
    const activeSelection=snapshot.registers?.find(r=>String(r.id)===String(snapshot.selected_register_id));
    const period=(String(activeSelection?.id)===String(selected.id))?snapshot.period:null;
    const isX=kind==='x_report', canCreate=String(activeSelection?.id)===String(selected.id)&&String(selected.status).toLowerCase()==='active'&&!!period&&!snapshot.readiness_error&&!state.registerError;
    const selectedCurrent=activeSelection&&String(activeSelection.id)===String(selected.id);
    const readinessReason=snapshot.readiness_error || state.registerError ||
      (!activeSelection?'Velg et aktivt kassapunkt i Kassepunkt før du oppretter en rapport.':
      String(activeSelection.status).toLowerCase()==='draft'?'Kassapunktet er et utkast. Aktiver det i Kassepunkt før rapportering.':
      String(activeSelection.status).toLowerCase()!=='active'?'Valgt kassapunkt er avsluttet eller deaktivert. Velg et aktivt kassapunkt i Kassepunkt.':
      !snapshot.period?'Ingen åpen kassaperiode. Åpne en periode i Kassepunkt før du oppretter X-rapport eller Z-oppgjør.':
      !selectedCurrent?'Historikk vises uten å endre valgt kassapunkt. Velg det aktive kassapunktet i Kassepunkt for å opprette en ny rapport.':'');
    $('#sales-dialog-body').innerHTML=`<p class="sales-muted">Historiske X- og Z-rapporter kan åpnes også fra avsluttede perioder og pensjonerte kassapunkt. Historikkvalget endrer ikke valgt kassapunkt.</p><label class="sales-span">Kassapunkt for historikk<select class="form-select" id="sales-report-register">${(snapshot.registers||[]).map(reg=>`<option value="${esc(reg.id)}" ${String(reg.id)===String(selected.id)?'selected':''}>${esc(reg.name)} · ${esc(reg.register_code||reg.status||'')}</option>`).join('')}</select></label>${loadError?`<div class="sales-error" role="alert">${esc(loadError)}<button type="button" class="btn btn-sm btn-outline-primary ms-2" id="sales-retry-register-docs">Prøv igjen</button></div>`:''}<div class="sales-form-grid"><label class="sales-span">Ny rapport<select class="form-select" id="sales-report-kind"><option value="x_report" ${isX?'selected':''}>X-rapport · viser status, holder perioden åpen</option><option value="z_report" ${!isX?'selected':''}>Z-rapport · avslutter oppgjøret</option></select></label></div>${!canCreate?`<div class="sales-register-blocker" role="status"><span>${esc(readinessReason||'Rapportering krever et aktivt kassapunkt og åpen periode.')}</span><button type="button" class="btn btn-sm btn-outline-primary" id="sales-open-register-setup">Kassepunkt</button></div>`:''}<section class="sales-report-history"><h3>Rapporthistorikk</h3>${registerReportRows(docs)}${state.registerDocumentsNext!==null&&state.registerDocumentsNext!==''?'<button type="button" class="btn btn-sm btn-outline-primary mt-2" id="sales-register-older">Vis eldre rapporter</button>':''}</section><div class="sales-error" id="sales-register-report-error" role="alert" hidden></div>`;
    $('#sales-dialog-foot').innerHTML=`<button type="button" class="btn btn-outline-secondary" data-close-dialog>Lukk</button><button type="button" class="btn btn-primary" id="sales-create-report" ${canCreate?'':'disabled'}>Opprett X-rapport</button>`;
    $('#sales-report-register')?.addEventListener('change',event=>registerReportsDialog(kind,event.currentTarget.value));
    $('#sales-report-kind')?.addEventListener('change',event=>{
      const selectedKind=event.currentTarget.value, button=$('#sales-create-report');
      button.textContent=selectedKind==='x_report'?'Opprett X-rapport':'Opprett Z-rapport';
      button.className=`btn ${selectedKind==='x_report'?'btn-primary':'btn-outline-danger'}`;
      button.disabled=!canCreate;
    });
    $('#sales-retry-register-docs')?.addEventListener('click',()=>registerReportsDialog(kind,selected.id));
    $('#sales-open-register-setup')?.addEventListener('click',()=>openRegisterDialog());
    $('#sales-dialog-body').querySelectorAll('[data-open-register-document]').forEach(button=>button.addEventListener('click',()=>showRegisterDocumentById(button.dataset.openRegisterDocument)));
    bindOlderRegisterReports(selected.id,kind,requestToken);
    $('#sales-create-report')?.addEventListener('click',()=>{
      const selectedKind=$('#sales-report-kind').value;
      if(!canCreate){const box=$('#sales-register-report-error');box.hidden=false;box.textContent=snapshot.readiness_error||'Velg et aktivt kassepunkt og åpne periode for å opprette rapport.';return;}
      registerReportDialog(selectedKind);
    });
  }
  function registerReportDialog(kind) {
    const isX=kind==='x_report';
    const selectedRegister=state.registerState?.registers?.find(r=>String(r.id)===String(state.registerState?.selected_register_id));
    if(!isX && (!state.registerState?.period || state.registerState.readiness_error || String(selectedRegister?.status||'').toLowerCase()!=='active')) {
      const reason=state.registerState?.readiness_error||'Oppgjør krever et aktivt kassapunkt med åpen periode.';
      modal('Oppgjør',`<div class="sales-error" role="status">${esc(reason)}</div><p class="sales-muted">Åpne eller velg kassaperiode i Kassepunkt. Et oppgjør kan ikke startes før kassen er klar.</p>`,{kind:'register-setup-needed',footer:'<button type="button" class="btn btn-outline-secondary" data-close-dialog>Lukk</button><button type="button" class="btn btn-primary" id="sales-open-register-setup">Åpne Kassepunkt</button>'});
      $('#sales-open-register-setup').addEventListener('click',()=>{state.registerNotice='';openRegisterDialog();});
      return;
    }
    modal(isX?'X-rapport':'Z-rapport',`<p class="sales-muted">${isX?'Vis opptelling for åpen periode uten å avslutte den.':'Z-rapporten avslutter oppgjøret for perioden. Kontroller opptellingen før du fortsetter.'}</p><form id="sales-register-report-form" class="sales-form-grid"><label class="sales-span"${isX?' hidden':''}>Opptalt kontantbeløp<input class="form-control" name="counted_cash" type="number" min="0" step=".01" inputmode="decimal" ${isX?'value="0" disabled':'required'}></label><label class="sales-span">Kommentar <span class="sales-muted">valgfritt</span><textarea class="form-control" name="reason" rows="2" maxlength="500"></textarea></label><div id="sales-register-action-error" class="sales-error sales-span" role="alert" hidden></div></form>`,{kind:'register-report',footer:`<button type="button" class="btn btn-outline-secondary" data-close-dialog>Tilbake</button><button type="button" class="btn ${isX?'btn-primary':'btn-outline-danger'}" id="sales-register-report-submit">${isX?'Opprett X-rapport':'Opprett Z-rapport'}</button>`});
    $('#sales-register-report-submit').addEventListener('click',async()=>{
      const form=$('#sales-register-report-form');if(!form.reportValidity()||state.registerBusy)return;
      const button=$('#sales-register-report-submit'),error=$('#sales-register-action-error');button.disabled=true;error.hidden=true;
      const data={register_id:String(state.registerState?.selected_register_id),kind};
      if(!isX){data.counted_cash_minor=Math.round(Number(form.elements.counted_cash.value)*100);data.reason=form.elements.reason.value.trim();}
      data.idempotency_key=registerIdempotency('register_report',data);
      try {await registerPost('register_report',data);clearRegisterIdempotency('register_report',data);}
      catch(e){error.hidden=false;error.textContent=e.message;button.disabled=false;}
    });
  }
  function registerValue(source, keys) {
    for(const key of keys) if(source?.[key]!==undefined && source[key]!==null && source[key]!=='') return source[key];
    return null;
  }
  function reportLabel(key) {
    const labels={gross_total:'Bruttosalg',net_total:'Netto salg',subtotal:'Delsum',subtotal_minor:'Delsum',tax:'Mva',tax_minor:'Mva',total:'Sum',total_minor:'Sum',sales_count:'Antall salg',order_count:'Antall ordre',event_count:'Antall hendelser',refund_count:'Antall returer',returns_count:'Antall returer',cash:'Kontant',vipps:'Vipps',card:'Kort',other:'Annet',opening_float:'Åpningsbeløp',opening_float_minor:'Åpningsbeløp',counted_cash:'Opptalt kontant',counted_cash_minor:'Opptalt kontant',expected_cash:'Forventet kontant',expected_cash_minor:'Forventet kontant',cash_difference:'Avvik kontant',cash_difference_minor:'Avvik kontant',cash_in_minor:'Kontanter inn',cash_out_minor:'Kontanter ut',discount_minor:'Rabatt'};
    const events={ 'period.opened':'Åpnet periode','order.prepared':'Klargjorte salg','cash.in':'Kontanter inn','cash.out':'Kontanter ut','document.sale':'Salgsdokumenter','document.return':'Returdokumenter','document.x_report':'X-rapporter','document.z_report':'Z-rapporter','document.print_requested':'Utskriftsforsøk' };
    if(events[key])return events[key];
    const normalized=String(key).replace(/_minor$/,'').replace(/[_-]+/g,' ').trim();
    if(labels[key]||labels[String(key).replace(/_minor$/,'')])return labels[key]||labels[String(key).replace(/_minor$/,'')];
    return normalized ? normalized.charAt(0).toLocaleUpperCase('nb')+normalized.slice(1) : 'Beløp';
  }
  function reportCountLike(key) { return /(?:^|_)(?:count|quantity|qty|events|orders|sales)(?:$|_)/i.test(String(key)) || /_count$/i.test(String(key)); }
  function reportAmount(value, key, defaultMoney=false) {
    if(value && typeof value==='object') {
      const subRows=Object.entries(value).map(([subKey,subValue])=>reportAmount(subValue,subKey,/payment/i.test(key)));
      return subRows.filter(Boolean).join('');
    }
    if(typeof value!=='number' && !/^-?\d+(?:\.\d+)?$/.test(String(value??'')))return '';
    const number=Number(value);
    const formatted=reportCountLike(key) ? new Intl.NumberFormat('nb-NO',{maximumFractionDigits:0}).format(number) : String(key).endsWith('_minor') || defaultMoney ? money(number) : new Intl.NumberFormat('nb-NO',{maximumFractionDigits:2}).format(number);
    return `<div class="sales-doc-row"><span>${esc(reportLabel(key))}</span><strong>${esc(formatted)}</strong></div>`;
  }
  function reportSection(title, rows) {
    if(!rows)return '';
    return `<section class="sales-report-section"><h3>${esc(title)}</h3>${rows}</section>`;
  }
  function showRegisterDocument(documentData) {
    const rawPayload=documentData.payload||{};
    const sourceDocument=rawPayload.original && typeof rawPayload.original==='object' ? rawPayload.original : null;
    const payload=sourceDocument?.payload || rawPayload;
    const documentType=String(sourceDocument?.document_type||documentData.document_type||'');
    const isReport=/report/i.test(documentType);
    const isCopy=!!sourceDocument || String(rawPayload.label||'').toLocaleUpperCase('nb')==='KOPI';
    const canCreateCopy=!isCopy && ['sale','return','delivery'].includes(String(documentData.document_type||''));
    const isReturn=!!registerValue(payload,['refund_minor','return_minor']) || /return|refund/i.test(documentType);
    const title=isReport?`${String(documentType||'Rapport').replace(/_/g,' ')} · ${documentData.sequence_number||''}`:`${isCopy?'Kopi · ':isReturn?'Retur · ':''}Kvittering ${documentData.receipt_number||documentData.sequence_number||''}`;
    let content='';
    if(isReport) {
      const totals=payload.totals||Object.fromEntries(Object.entries(payload).filter(([key,value])=>
        typeof value==='number' && !['sequence_number','document_count'].includes(key) ||
        typeof value==='string' && /^-?\d+(?:\.\d+)?$/.test(value) && !['sequence_number','document_count'].includes(key)
      ));
      const paymentData=payload.payments||payload.payment_totals||payload.payment_distribution||{}, taxMap=payload.tax||payload.taxes||payload.tax_totals||{};
      const totalRows=Object.entries(totals).map(([key,value])=>reportAmount(value,key)).join('');
      const paymentRow=(entry,key)=>{
        const label=reportLabel(entry?.method||entry?.payment_method||entry?.name||key);
        if(entry&&typeof entry==='object') {
          const amount=registerValue(entry,['amount_minor','total_minor','paid_minor','gross_minor']);
          const count=registerValue(entry,['count','payment_count','transaction_count']);
          const sub=[amount!==null?`<strong>${esc(money(amount))}</strong>`:'',count!==null?`<small>${esc(new Intl.NumberFormat('nb-NO',{maximumFractionDigits:0}).format(Number(count)))} betalinger</small>`:''].filter(Boolean).join(' ');
          return `<div class="sales-doc-row"><span>${esc(label)}</span><span class="sales-report-value">${sub||esc('—')}</span></div>`;
        }
        return `<div class="sales-doc-row"><span>${esc(label)}</span><strong>${esc(money(Number(entry)||0))}</strong></div>`;
      };
      const paymentRows=Array.isArray(paymentData)
        ? paymentData.map((entry,index)=>paymentRow(entry,`payment_${index}`)).join('')
        : Object.entries(paymentData).map(([key,value])=>paymentRow(value,key)).join('');
      const taxRows=Object.entries(taxMap).map(([rate,entry])=>{
        if(!entry || typeof entry!=='object')return reportAmount(entry,`tax_${rate}_minor`);
        return `<div class="sales-tax-rate"><strong>${esc(`MVA ${String(rate).replace(/%$/,'')} %`)}</strong>${reportAmount(entry.subtotal_minor,'subtotal_minor')}${reportAmount(entry.tax_minor,'tax_minor')}${reportAmount(entry.total_minor,'total_minor')}</div>`;
      }).join('');
      const grandRows=Array.isArray(payload.grand_totals) ? payload.grand_totals.map((entry,index)=>{
        if(entry && typeof entry==='object') {
          const documentType=entry.document_type==='sale'?'Salg':entry.document_type==='return'?'Retur':null;
          const label=entry.label||entry.name||entry.key||documentType||`Sum ${index+1}`;
          const amount=registerValue(entry,['amount_minor','total_minor','value_minor','value']);
          const count=registerValue(entry,['document_count','count','sales_count']);
          const formattedAmount=amount===null?'':String(['amount_minor','total_minor','value_minor'].some(key=>key in entry)?money(amount):new Intl.NumberFormat('nb-NO',{maximumFractionDigits:2}).format(Number(amount)));
          const countText=count===null?'':` · ${new Intl.NumberFormat('nb-NO',{maximumFractionDigits:0}).format(Number(count))} dokumenter`;
          return amount===null&&count===null?'':`<div class="sales-doc-row"><span>${esc(label)}</span><strong>${esc(`${formattedAmount}${countText}`.trim())}</strong></div>`;
        }
        return reportAmount(entry,`grand_total_${index}`,true);
      }).join(''):'';
      const events=payload.event_counts||payload.events||{};
      const eventRows=typeof events==='number'?reportAmount(events,'event_count'):Array.isArray(events)?events.map((entry,index)=>reportAmount(entry.count??entry.value??0,entry.label||entry.name||`event_count_${index}`)).join(''):Object.entries(events).map(([key,value])=>reportAmount(value,key)).join('');
      const rows=[reportSection('Sammendrag',totalRows),reportSection('Betalingsfordeling',paymentRows),reportSection('Mva per sats',taxRows),reportSection('Totalsummer',grandRows),reportSection('Hendelser',eventRows)].join('');
      const reportRegister=payload.register||{},reportPeriod=payload.period||{};
      content=`<div class="sales-receipt"><div class="sales-receipt-top"><strong>${esc(title)}</strong><span>${esc(date(documentData.issued_at_utc))}</span></div><div class="sales-doc-meta"><span>${esc(reportRegister.name||'')}</span><span>${esc(reportPeriod.business_date||'')}</span></div>${rows||'<p class="sales-muted">Rapporten inneholder ingen summerte felt som kan vises.</p>'}<p class="sales-receipt-foot">Dokument ${esc(documentData.id)}</p></div>`;
    } else {
      const order=payload.order||{}, seller=payload.seller||{}, register=payload.register||{}, period=payload.period||{}, items=payload.items||order.items||[];
      const amount=order.total_minor??payload.total_minor??0;
      let refund=registerValue(payload,['refund_minor','return_minor']);
      const sellerAddress=registerValue(seller,['address','business_address','postal_address','street_address']);
      const addressText=typeof sellerAddress==='object'&&sellerAddress ? [sellerAddress.address_line1||sellerAddress.street||sellerAddress.street_address,sellerAddress.postal_code,sellerAddress.city].filter(Boolean).join(', ') : [sellerAddress,seller.postal_code,seller.city].filter(Boolean).join(', ');
      const orgNumber=registerValue(seller,['org_number','organization_number','organisation_number','orgnr','org_nr']);
      const taxMarker=registerValue(seller,['tax_marker','tax_registered','vat_registered']) ?? registerValue(payload,['tax_marker','tax_registered']);
      const taxMarkerText=taxMarker===null?null:(['1','true','yes','registered'].includes(String(taxMarker).toLowerCase())?'Registrert i Merverdiavgiftsregisteret':'Ikke registrert i Merverdiavgiftsregisteret');
      const payment=payload.payment||{};
      const cashierRaw=registerValue(payload,['cashier','cashier_name','operator']) ?? registerValue(order,['cashier','cashier_name','operator_name','tenant_admin_name']);
      const cashier=typeof cashierRaw==='object'&&cashierRaw ? (cashierRaw.name||cashierRaw.display_name||cashierRaw.full_name||'') : cashierRaw;
      const paymentMethod=String(payload.payment_method||payment.method||order.payment_method||'');
      const tendered=registerValue(order,['received_minor','cash_received_minor','tendered_minor']) ?? registerValue(payment,['received_minor','cash_received_minor','tendered_minor']) ?? registerValue(payload,['received_minor','cash_received_minor','tendered_minor']);
      const change=registerValue(order,['change_minor','cash_change_minor']) ?? registerValue(payment,['change_minor','cash_change_minor']) ?? registerValue(payload,['change_minor','cash_change_minor']);
      const vippsReference=registerValue(order,['vipps_reference','payment_reference','provider_reference','transaction_reference']) ?? registerValue(payment,['reference','vipps_reference','payment_reference','provider_reference','transaction_reference']) ?? registerValue(payload,['vipps_reference','payment_reference','provider_reference','transaction_reference']);
      refund ??= registerValue(payment,['refund_minor','return_minor']);
      const sellerLines=[orgNumber?`Org.nr. ${orgNumber}`:null,addressText,taxMarkerText].filter(Boolean).map(line=>`<small>${esc(line)}</small>`).join('');
      const saleSums=isReturn
        ? `<div class="total"><span>Tilbakebetalt kontant</span><strong>${esc(money(refund??Math.abs(Number(amount))))}</strong></div>`
        : `<div><span>Delsum</span><strong>${esc(money(order.subtotal_minor??payload.subtotal_minor??0))}</strong></div>${order.tax_minor!==undefined||payload.tax_minor!==undefined?`<div><span>Mva</span><strong>${esc(money(order.tax_minor??payload.tax_minor))}</strong></div>`:''}<div class="total"><span>Sum</span><strong>${esc(money(amount))}</strong></div>${paymentMethod==='cash'&&tendered!==null?`<div><span>Mottatt kontant</span><strong>${esc(money(tendered))}</strong></div>`:''}${paymentMethod==='cash'&&change!==null?`<div><span>Vekslepenger</span><strong>${esc(money(change))}</strong></div>`:''}`;
      content=`<div class="sales-receipt sales-fiscal-document${isReturn?' is-return':''}"><div class="sales-receipt-top"><span><strong>${esc(seller.name||seller.company_name||'Salgssted')}</strong>${sellerLines}<small>${esc(register.name||'')}</small></span><span>${esc(date(documentData.issued_at_utc))}</span></div><div class="sales-doc-meta"><span>${esc(title)}</span><span>${esc(period.business_date||'')}</span></div>${isCopy?'<div class="sales-copy-mark">KOPI</div>':''}<div class="sales-receipt-lines">${items.map(item=>`<div><span>${esc(item.description||item.name||'Vare')} <small>× ${esc(isReturn?Math.abs(Number(item.quantity)||0):(item.quantity??1))}</small></span><strong>${esc(money(item.total_minor??item.line_total_minor??0))}</strong></div>`).join('')}</div><div class="sales-receipt-sums">${saleSums}</div>${isReturn&&payload.reason?`<p class="sales-receipt-foot">Returårsak: ${esc(payload.reason)}</p>`:''}<p class="sales-receipt-foot">${esc(isReturn?'Retur · kontant':(paymentMethod==='cash'?'Kontant':paymentMethod==='vipps'?'Vipps':paymentMethod||'Betaling'))}${vippsReference&&paymentMethod==='vipps'?` · Vipps-ref. ${esc(vippsReference)}`:''}${cashier?` · Kassemedarbeider: ${esc(cashier)}`:order.tenant_admin_id?` · Kassemedarbeider: ${esc(order.tenant_admin_id)}`:''}</p><p class="sales-receipt-foot">Dokument ${esc(documentData.id)}</p></div>`;
    }
    modal(title,content,{kind:'register-document',footer:`<button type="button" class="btn btn-outline-secondary" data-close-dialog>Lukk</button>${canCreateCopy?'<button type="button" class="btn btn-outline-primary" id="sales-register-copy">Opprett utskriftskopi</button>':''}<button type="button" class="btn btn-primary" id="sales-register-print">${isReport?'Skriv ut rapport':isCopy?'Skriv ut kopi':'Skriv ut original'}</button>`});
    $('#sales-register-copy')?.addEventListener('click',async event=>{
      const button=event.currentTarget;button.disabled=true;
      const data={document_id:String(documentData.id)}, keyScope=`register_copy:${documentData.id}`;
      data.idempotency_key=registerIdempotency(keyScope,data);
      try {const response=await api('register_copy',{method:'POST',data});if(!response.document)throw new Error('Serveren returnerte ikke kopidokumentet. Opprett ikke en ny kopi før statusen er kontrollert.');clearRegisterIdempotency(keyScope,data);showRegisterDocument(response.document);}
      catch(error){button.disabled=false;const box=document.createElement('div');box.className='sales-error';box.setAttribute('role','alert');box.textContent=error.message;$('#sales-dialog-body').append(box);}
    });
    const printButton=$('#sales-register-print'), documentId=String(documentData.id);
    const originalAlreadyAttempted=!isReport&&state.registerPrintedDocuments.has(documentId);
    if(originalAlreadyAttempted){printButton.disabled=true;printButton.textContent='Opprett kopi for ny utskrift';}
    printButton?.addEventListener('click',async()=>{
      if(state.registerPrintBusy||originalAlreadyAttempted||(!isReport&&state.registerPrintedDocuments.has(documentId)))return;
      state.registerPrintBusy=true;printButton.disabled=true;
      const printData={document_id:documentId}, keyScope=`register_print:${documentId}`;
      printData.idempotency_key=registerIdempotency(keyScope,printData);
      let response;
      try {
        response=await api('register_print',{method:'POST',data:printData});
        if(response.print_attempt_recorded!==true)throw new Error('Utskriftsforsøket ble ikke bekreftet av serveren. Dokumentet er ikke sendt til utskrift.');
      } catch(error) {
        printButton.disabled=false;
        const box=document.createElement('div');box.className='sales-error';box.setAttribute('role','alert');box.textContent=`${error.message} Originalutskriften kan ikke gjentas uten bekreftelse. Opprett én utskriftskopi hvis utskriftsdialogen ble avbrutt.`;$('#sales-dialog-body').prepend(box);
        state.registerPrintBusy=false;
        return;
      }
      clearRegisterIdempotency(keyScope,printData);
      if(!isReport)state.registerPrintedDocuments.add(documentId);
      if(!isReport)printButton.textContent='Utskriftsforsøk journalført';
      try {
        window.print();
      } catch(error) {
        // The print intent is already recorded; another original request is unsafe.
      } finally {
        const box=document.createElement('div');box.className='sales-print-notice';box.setAttribute('role','status');
        box.textContent=isReport?'Utskriftsdialogen ble åpnet. Systemet kan ikke bekrefte om rapporten faktisk ble skrevet ut.':'Utskriftsforsøket er journalført. Systemet kan ikke bekrefte fysisk utskrift. Hvis dialogen ble avbrutt, opprett en utskriftskopi.';
        $('#sales-dialog-body').prepend(box);
        if(isReport)printButton.disabled=false;
        else printButton.disabled=true;
        state.registerPrintBusy=false;
      }
    });
  }
  async function showRegisterDocumentById(id) {
    modal('Laster dokument…','<div class="sales-skeleton"></div>',{kind:'loading'});
    try {const result=await api('register_document',{query:{document_id:String(id)}});if(result.document){showRegisterDocument(result.document);return true;}throw new Error('Serveren returnerte ikke kassedokumentet.');}
    catch(error){$('#sales-dialog-title').textContent='Dokumentet kunne ikke lastes';$('#sales-dialog-body').innerHTML=`<div class="sales-error" role="alert">${esc(error.message)}</div>`;$('#sales-dialog-foot').innerHTML='<button type="button" class="btn btn-outline-secondary" data-close-dialog>Lukk</button>';return false;}
  }
  function receipt(order) {
    // Keep the historical receipt renderer's name/value contract, with readable labels.
    order={...order,items:(order.items||[]).map(item=>({...item,form_data:Array.isArray(item.form_answers)?
      Object.fromEntries(item.form_answers.map(answer=>[answer.label,answer.display_value??answer.value])):item.form_data}))};
    if(order.register_document) {
      const addActions=()=>{
        if(order.payment_status==='paid') addReceiptEmailAction(order);
        if(order.payment_method==='cash' && order.payment_status==='paid') addCashReturnAction(order);
      };
      if(typeof order.register_document==='object') { showRegisterDocument(order.register_document); addActions(); }
      else showRegisterDocumentById(order.register_document).then(loaded=>{if(loaded)addActions();});
      return;
    }
    const items=order.items||[];
    modal(`Historisk kvittering ${order.order_number||''}`,`<div class="sales-receipt"><div class="sales-legacy-notice"><strong>Historisk salg</strong><span>Dette salget har ikke et registrert kassedokument. Visningen er historisk og kan ikke brukes som original kassakvittering.</span></div><div class="sales-receipt-top"><strong>${esc(order.order_number||'Salg')}</strong><span>${esc(date(order.created_at))}</span></div><div class="sales-receipt-lines">${items.map(item=>`<div><span>${esc(item.description)} <small>× ${esc(item.quantity)}</small>${item.sku?`<small class="d-block">${esc(item.sku)}</small>`:''}${item.notes?`<small class="d-block">${esc(item.notes)}</small>`:''}${item.form_data?`<small class="d-block">${Object.entries(item.form_data).map(([k,v])=>`${esc(k)}: ${esc(v)}`).join(' · ')}</small>`:''}</span><strong>${esc(money(item.total_minor))}</strong></div>`).join('')}</div><div class="sales-receipt-sums"><div><span>Delsum</span><strong>${esc(money(order.subtotal_minor))}</strong></div>${state.taxRegistered?`<div><span>Mva</span><strong>${esc(money(order.tax_minor))}</strong></div>`:''}<div class="total"><span>Sum</span><strong>${esc(money(order.total_minor))}</strong></div>${order.received_minor!=null?`<div><span>Mottatt</span><strong>${esc(money(order.received_minor))}</strong></div><div><span>Vekslepenger</span><strong>${esc(money(order.change_minor))}</strong></div>`:''}</div><p class="sales-receipt-foot">${esc(methodName({method_type:order.payment_method,method_name:order.payment_method}))} · ${esc(statusLabel(order.payment_status))}</p></div>`,{kind:'receipt',footer:'<button class="btn btn-outline-secondary" type="button" data-close-dialog>Lukk</button><button class="btn btn-outline-secondary" type="button" disabled title="Historisk salg har ikke originalt kassadokument">Ingen originalkvittering</button>'});
    if(order.tenant_admin_id) {
      const actor=document.createElement('p');actor.className='sales-receipt-foot';
      actor.style.overflowWrap='anywhere';
      actor.textContent=`Registrert av: ${order.tenant_admin_name || order.tenant_admin_id}`;
      $('.sales-receipt').append(actor);
    }
    if(order.payment_status==='paid')addReceiptEmailAction(order);
  }
  function addReceiptEmailAction(order) {
    const send=document.createElement('button');send.type='button';send.className='btn btn-outline-primary';send.id='sales-email-receipt';send.textContent=order.receipt_email_enabled?'E-postkvittering':'E-post ikke tilgjengelig';send.disabled=!order.receipt_email_enabled;send.title=order.receipt_email_reason||'Send kvittering ved behov';
    $('#sales-dialog-foot').append(send);
    const form=document.createElement('form');form.id='sales-receipt-email-form';form.className='sales-form-grid sales-receipt-email-form';
    form.innerHTML=`<label class="sales-span">E-postkvittering · valgfritt<input class="form-control" type="email" name="sales_receipt_recipient" autocomplete="off" maxlength="254" placeholder="kunde@eksempel.no" required ${order.receipt_email_enabled?'':'disabled'}></label>${!order.receipt_email_enabled&&order.receipt_email_reason?`<p class="sales-span sales-muted" role="status">${esc(order.receipt_email_reason)}</p>`:''}<button class="btn btn-primary" type="submit" ${order.receipt_email_enabled?'':'disabled'}>Send kvittering</button><p class="sales-span sales-muted" role="status" aria-live="polite"></p>`;
    $('#sales-dialog-body').append(form);
    send.addEventListener('click',()=>form.elements.sales_receipt_recipient.focus());
    let mutation='',mutationEmail='';
    const submit=form.querySelector('button'),input=form.elements.sales_receipt_recipient,notice=form.querySelector('[aria-live]');
    form.addEventListener('submit',async event=>{
      event.preventDefault();if(!form.reportValidity()||submit.disabled||!order.receipt_email_enabled)return;
      const email=input.value.trim();
      if(email!==mutationEmail){mutationEmail=email;mutation=salesIdempotency();}
      submit.disabled=true;input.disabled=true;notice.textContent='Legger kvitteringen i e-postkøen …';
      try {
        const result=await api('receipt_email',{method:'POST',data:{order_id:order.id,email,mutation_id:mutation}});
        notice.textContent=result.message||'Kvitteringen er lagt i e-postkøen';submit.textContent='Lagt i kø';
      } catch(error) {
        notice.textContent=error.message;submit.disabled=false;input.disabled=false;
      }
    });
  }
  function addCashReturnAction(order) {
    const button=document.createElement('button');button.type='button';button.className='btn btn-outline-danger';button.textContent='Returner kontantsalg';
    $('#sales-dialog-foot').append(button);
    button.addEventListener('click',()=>{
      modal('Returner kontantsalg',`<p class="sales-muted">Dette registrerer full kontantretur av ordre ${esc(order.order_number||'')}. Delvis retur støttes ikke her. Vipps-refusjon er ikke tilgjengelig.</p><form id="sales-register-return-form"><label class="sales-span">Årsak<textarea class="form-control" name="reason" rows="3" maxlength="500" required></textarea></label><div id="sales-register-action-error" class="sales-error" role="alert" hidden></div></form>`,{kind:'register-return',footer:'<button type="button" class="btn btn-outline-secondary" data-close-dialog>Avbryt</button><button type="button" class="btn btn-outline-danger" id="sales-register-return-submit">Registrer full retur</button>'});
      $('#sales-register-return-submit').addEventListener('click',async()=>{
        const form=$('#sales-register-return-form');if(!form.reportValidity()||state.registerBusy)return;
        const submit=$('#sales-register-return-submit'),error=$('#sales-register-action-error');submit.disabled=true;error.hidden=true;state.registerBusy=true;
        const data={order_id:String(order.id),reason:form.elements.reason.value.trim()},keyScope=`register_return:${order.id}`;
        data.idempotency_key=registerIdempotency(keyScope,data);
        try {const result=await api('register_return',{method:'POST',data});if(!result.document)throw new Error('Serveren returnerte ikke returdokumentet. Kontroller salget før du prøver igjen.');clearRegisterIdempotency(keyScope,data);showRegisterDocument(result.document);await refreshOrders();try{await loadRegisterState();}catch(_){}}
        catch(e){error.hidden=false;error.textContent=e.message;submit.disabled=false;}
        finally{state.registerBusy=false;}
      });
    });
  }
  async function checkout() {
    if(cartLocked()||!state.cart?.items?.length)return;
    const cart=state.cart||emptyCart(), method=state.selectedMethod, total=Number(cart.total_minor||0);
    if(Number(state.taxRegistered)===1 && !taxRegisterReady() && !state.pending && !state.cartRecovery) {
      setError(taxRegisterReason());
      $('#sales-register-open').focus();
      return;
    }
    if(state.registerState && (!state.registerState.selected_register_id || !state.registerState.period || state.registerState.readiness_error)) {
      setError(state.registerState.readiness_error || 'Velg et aktivt kassepunkt og åpne kassaperiode før betaling.');
      $('#sales-register-open').focus();
      return;
    }
    if(method==='cash'){
      const received=Math.round((Number($('#sales-tendered').value)||0)*100);
      if(received<total || !$('#sales-tendered').value)return;
      const change=received-total;
      modal('Bekreft kontantsalg',`<div class="sales-confirm-total"><span>Å betale</span><strong>${esc(money(total))}</strong></div><div class="sales-confirm-row"><span>Mottatt</span><strong>${esc(money(received))}</strong></div><div class="sales-confirm-row"><span>Vekslepenger</span><strong>${esc(money(change))}</strong></div><p class="sales-muted mt-3">Kontroller beløpene før salget registreres.</p>`,{kind:'confirm-cash',footer:'<button type="button" class="btn btn-outline-secondary" data-close-dialog>Tilbake</button><button type="button" class="btn btn-success" id="sales-confirm-cash">Registrer kontantsalg</button>'});
      $('#sales-confirm-cash').addEventListener('click',()=>sendCheckout({revision:cart.revision,payment_method:'cash',received_minor:received,expected_total_minor:total}));
    } else {
      const methodConfig=selectedPayment();
      if(!methodConfig)return;
        const body=`<p class="sales-muted">Betalingsforespørsel til kundens Vipps-nummer. Kontroller nummeret før du sender.</p><div id="sales-vipps-form" class="sales-vipps-entry" role="group" aria-label="Vipps-telefonnummer"><label class="sales-form-label" for="sales-vipps-phone">Kundens mobilnummer</label><input id="sales-vipps-phone" class="sales-phone-display" type="text" inputmode="none" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="10" placeholder="8 sifre eller 47 + 8" aria-label="Kundens mobilnummer, bruk tastaturet på skjermen" aria-describedby="sales-vipps-total sales-vipps-error"><div id="sales-vipps-keypad" class="sales-vipps-keypad" role="group" aria-label="Tallfelt"><button type="button" data-vipps-digit="1" aria-label="1">1</button><button type="button" data-vipps-digit="2" aria-label="2">2</button><button type="button" data-vipps-digit="3" aria-label="3">3</button><button type="button" data-vipps-digit="4" aria-label="4">4</button><button type="button" data-vipps-digit="5" aria-label="5">5</button><button type="button" data-vipps-digit="6" aria-label="6">6</button><button type="button" data-vipps-digit="7" aria-label="7">7</button><button type="button" data-vipps-digit="8" aria-label="8">8</button><button type="button" data-vipps-digit="9" aria-label="9">9</button><button type="button" data-vipps-clear aria-label="Tøm nummeret">Tøm</button><button type="button" data-vipps-digit="0" aria-label="0">0</button><button type="button" data-vipps-backspace aria-label="Slett siste siffer"><span class="sales-backspace-glyph" aria-hidden="true">⌫</span><span>Slett</span></button></div><div class="sales-vipps-total" id="sales-vipps-total"><span>Å betale</span><strong>${esc(money(total))}</strong></div><div id="sales-vipps-error" class="sales-error" role="alert" hidden></div></div>`;
        modal('Vipps-betaling',body,{kind:'confirm-vipps',footer:'<button type="button" class="btn btn-outline-secondary" data-close-dialog>Tilbake</button><button type="button" class="btn btn-primary" id="sales-confirm-vipps" data-initial-focus>Send '+esc(methodConfig.gateway_name||methodName(methodConfig))+'!</button>'});
         const phoneInput=$('#sales-vipps-phone'), phoneError=$('#sales-vipps-error');
         const setPhone=value=>{
           phoneInput.value=String(value||'').replace(/\D/g,'').slice(0,10);
           phoneError.hidden=true;phoneError.textContent='';
         };
         const appendDigit=digit=>setPhone(phoneInput.value+digit);
         $('#sales-vipps-keypad').addEventListener('click',event=>{
           const button=event.target.closest('button');if(!button)return;
           if(button.hasAttribute('data-vipps-digit'))appendDigit(button.dataset.vippsDigit);
           else if(button.hasAttribute('data-vipps-backspace'))setPhone(phoneInput.value.slice(0,-1));
           else if(button.hasAttribute('data-vipps-clear'))setPhone('');
         });
         phoneInput.addEventListener('keydown',event=>{
           if(/^\d$/.test(event.key)){event.preventDefault();appendDigit(event.key);}
           else if(event.key==='Backspace'){event.preventDefault();setPhone(phoneInput.value.slice(0,-1));}
           else if(event.key==='Delete'){event.preventDefault();setPhone('');}
           else if(event.key==='Enter'){event.preventDefault();}
           else if(event.key.length===1&&!event.ctrlKey&&!event.metaKey&&!event.altKey)event.preventDefault();
         });
         phoneInput.addEventListener('input',()=>setPhone(phoneInput.value));
        const submitVipps=event=>{
          event?.preventDefault();
           if(state.checkoutSubmitting||state.cancelSubmitting||state.pending)return;
          const phone=phoneInput.value.trim();
           if(!phone){phoneInput.focus();phoneError.hidden=false;phoneError.textContent='Skriv inn kundens mobilnummer.';return;}
          const digits=phone.replace(/\D/g,'');
           if(![8,10].includes(digits.length)||(digits.length===10&&!digits.startsWith('47'))){phoneInput.focus();phoneError.hidden=false;phoneError.textContent='Skriv inn et gyldig norsk mobilnummer.';return;}
          const currentCart=state.cart||emptyCart(),currentMethod=selectedPayment();
           if(!currentMethod||!(currentCart.items||[]).length){phoneError.hidden=false;phoneError.textContent='Handlekurven eller Vipps-oppsettet er endret. Lukk og kontroller betalingen på nytt.';return;}
          $('#sales-vipps-total strong').textContent=money(currentCart.total_minor);
          sendCheckout({revision:currentCart.revision,payment_method:'vipps',gateway_id:currentMethod.id,phone,expected_total_minor:Number(currentCart.total_minor||0)});
        };
        $('#sales-confirm-vipps').addEventListener('click',submitVipps);
    }
  }
  async function sendCheckout(payload) {
    if(cartLocked())return;
    state.checkoutSubmitting=true;
    renderMethods();renderCart();
    const button=$('#sales-confirm-cash')||$('#sales-confirm-vipps');
    const buttonLabel=button?.textContent;
    const dialogKind=state.dialog?.kind;
    if(button){button.disabled=true;button.textContent='Behandler…';}
    try {
      const r=await api('checkout',{method:'POST',data:payload});
      state.checkoutSubmitting=false;
      if(state.dialog?.kind!==dialogKind)return;
      const order=r.order||{};
      if(!order.id)throw new Error('Serveren bekreftet ikke ordrestatus. Handlekurv og ordre kontrolleres før et nytt forsøk.');
      if(isPaidPayment(order)) {
        state.pending=null;clearInterval(state.deadlineTimer);state.paymentNotice='';state.completedOrder=order;
        closeDialog(true);
        if(payload.payment_method==='cash')$('#sales-tendered').value='';
        setError('');await refreshCart();await refreshOrders();await showOrder(order.id);
      } else if(isTerminalPayment(order)) {
        closeDialog(true);
        await recoverCancelledPayment(order);await refreshOrders();
      } else {
        state.pending=order;state.completedOrder=null;state.paymentNotice='';state.pollBackoff=6000;setError('');syncServerClock(order);
        renderMethods();renderCart();showPendingPayment();startPolling();
      }
    } catch(e) {
      state.checkoutSubmitting=false;
      if(state.dialog?.kind!==dialogKind)return;
      const knownRejected=[400,403,409,422].includes(Number(e.status));
      try {await refreshCart();} catch(_) {}
      if(state.pending) {
        closeDialog(true);showPendingPayment();return;
      }
      const body=$('#sales-dialog-body');
      if(knownRejected) {
        state.checkoutUncertain=false;
        const errorBox=payload.payment_method==='vipps'?$('#sales-vipps-error'):null;
        if(errorBox){errorBox.hidden=false;errorBox.textContent=e.message;const total=$('#sales-vipps-total strong');if(total)total.textContent=money(state.cart?.total_minor||0);}
        else body.insertAdjacentHTML('beforeend',`<div class="sales-error" role="alert">${esc(e.message)}</div>`);
        if(button?.isConnected){button.disabled=false;button.textContent=buttonLabel;}
        renderCart();
        return;
      }
      state.checkoutUncertain=true;
      renderCart();
      const errorNode=document.createElement('div');errorNode.className='sales-error';errorNode.setAttribute('role','alert');
      errorNode.textContent=`${e.message} Vi undersøker ordre og handlekurv før et nytt forsøk. Ikke send betalingen på nytt.`;
      body.append(errorNode);
      const refreshButton=document.createElement('button');refreshButton.type='button';refreshButton.className='btn btn-outline-primary mt-2';refreshButton.id='sales-refresh-after-checkout';refreshButton.textContent='Kontroller ordre og handlekurv';
      body.append(refreshButton);
      if(button?.isConnected){button.disabled=true;button.textContent='Venter på avklaring';}
      try {await refreshOrders();} catch(_) {}
      refreshButton.addEventListener('click',async()=>{
        refreshButton.disabled=true;
        try {
          await refreshCart();await refreshOrders();
          if(state.pending){state.checkoutUncertain=false;closeDialog(true);showPendingPayment();renderCart();}
          else if(!(state.cart?.items||[]).length){state.checkoutUncertain=false;closeDialog(true);renderCart();}
          else {const note=document.createElement('p');note.className='sales-muted mt-2';note.textContent='Ordrestatus er oppdatert. Handlekurven beholdes, men et nytt Vipps-forsøk er låst til statusen er avklart.';body.append(note);}
        } catch(err) {setError(err.message);refreshButton.disabled=false;}
      });
    } finally {
      state.checkoutSubmitting=false;
      renderMethods();renderCart();
    }
  }
  function isPaidPayment(order) {
    const status=String(order?.payment_status||order?.status||'').toLowerCase();
    return ['paid','captured'].includes(status);
  }
  function syncServerClock(order) {
    const server=Date.parse(order?.server_time||'');
    state.serverOffset=Number.isFinite(server)?server-Date.now():0;
    clearInterval(state.deadlineTimer);
    if(state.pending)state.deadlineTimer=setInterval(updateCountdown,1000);
  }
  function remainingSeconds(order=state.pending) {
    const deadline=Date.parse(order?.expires_at||'');
    if(!Number.isFinite(deadline))return null;
    return Math.max(0,Math.ceil((deadline-(Date.now()+state.serverOffset))/1000));
  }
  function updateCountdown() {
    if(!state.pending)return;
    const remaining=remainingSeconds(), text=remaining===null?'Utløpstidspunkt ukjent – status må bekreftes':remaining>0?`Forespørselen utløper om ${Math.floor(remaining/60)}:${String(remaining%60).padStart(2,'0')}`:'Fristen er passert – kontrollerer status';
    ['#sales-cart-pending-countdown','#sales-dialog-pending-countdown'].forEach(selector=>{const target=$(selector);if(target)target.textContent=text;});
    const check=$('#sales-check-status'),dialogCheck=$('#sales-pending-check');
    if(check)check.hidden=remaining!==null&&remaining>0;
    if(dialogCheck)dialogCheck.hidden=remaining!==null&&remaining>0;
  }
  function showPendingPayment(trigger=null) {
    if(!state.pending)return;
    if(state.dialog?.kind==='vipps-pending'){if(trigger)state.lastFocus=trigger;updatePendingDialog();return;}
    const order=state.pending, status=order.payment_status||order.status||'unknown';
    const total=order.total_minor??state.cart?.total_minor??0;
    const remaining=remainingSeconds(order);
    const countdown=remaining===null?'Utløpstidspunkt ukjent':remaining>0?`Forespørselen utløper om ${Math.floor(remaining/60)}:${String(remaining%60).padStart(2,'0')}`:'Fristen er passert – status kontrolleres med Vipps';
    modal('Betaling avventer',`<div class="sales-pending-summary"><span class="sales-vipps-mark" aria-hidden="true"><b>Vipps</b></span><div><strong id="sales-pending-status">${esc(statusLabel(status))}</strong><span id="sales-pending-order">${esc(order.order_number?`Ordre ${order.order_number}`:'Betalingen behandles')}</span></div></div><div class="sales-vipps-total"><span>Ordresum</span><strong id="sales-pending-total">${esc(money(total))}</strong></div><p class="sales-countdown" id="sales-dialog-pending-countdown" role="timer" aria-live="off">${esc(countdown)}</p><p id="sales-pending-payment-error" class="sales-error" role="status" ${order.payment_error?'':'hidden'}>${esc(order.payment_error||'')}</p><p class="sales-muted">Hold kassen åpen mens Vipps bekrefter betalingen. Du kan lukke dette vinduet; statusen og handlekurven beholdes.</p><div id="sales-pending-error" role="alert" class="sales-error" hidden></div>`,{kind:'vipps-pending',footer:`<button type="button" class="btn btn-outline-secondary" data-close-dialog>Lukk vindu</button><button type="button" class="btn btn-outline-primary" id="sales-pending-check" ${remaining!==null&&remaining>0?'hidden':''}>Sjekk status</button><button type="button" class="btn btn-outline-danger" id="sales-pending-cancel" ${state.statusRequest||state.cancelSubmitting?'disabled':''}>Avbryt betaling</button>`});
    if(trigger)state.lastFocus=trigger;
    $('#sales-pending-check')?.addEventListener('click',()=>checkPayment().catch(e=>{const box=$('#sales-pending-error');if(box){box.hidden=false;box.textContent=e.message;}}));
    $('#sales-pending-cancel')?.addEventListener('click',cancelPayment);
    updatePendingDialog();
  }
  function updatePendingDialog() {
    if(!state.pending)return;
    const order=state.pending,status=order.payment_status||order.status||'unknown';
    const statusEl=$('#sales-pending-status'),orderEl=$('#sales-pending-order'),totalEl=$('#sales-pending-total');
    if(statusEl)statusEl.textContent=statusLabel(status);
    if(orderEl)orderEl.textContent=order.order_number?`Ordre ${order.order_number}`:'Betalingen behandles';
    if(totalEl)totalEl.textContent=money(order.total_minor??state.cart?.total_minor??0);
    const errorEl=$('#sales-pending-payment-error');
    if(errorEl){errorEl.hidden=!order.payment_error;errorEl.textContent=order.payment_error||'';}
    const cancel=$('#sales-pending-cancel');
    if(cancel)cancel.disabled=state.cancelSubmitting||state.statusRequest;
    const check=$('#sales-pending-check');if(check)check.disabled=state.statusRequest||state.cancelSubmitting;
    updateCountdown();
  }
  function stopPolling() {clearTimeout(state.pollTimer);state.pollTimer=0;state.pollAbort?.abort();state.pollAbort=null;}
  function paymentPanelShown() {
    const view=$('#sales-varesalg');
    return !document.hidden && root.getClientRects().length>0 && !!view && !view.hidden && getComputedStyle(view).display!=='none';
  }
  function startPolling(immediate=false) {
    clearTimeout(state.pollTimer);state.pollTimer=0;
    if(!state.pending || !paymentPanelShown() || state.pollAbort || state.statusRequest)return;
    const remaining=remainingSeconds();
    state.pollTimer=setTimeout(pollPayment,immediate?0:(remaining!==null&&remaining>0?3000:0));
  }
  async function pollPayment() {
    if(!state.pending || !paymentPanelShown() || state.pollAbort || state.statusRequest)return;
    clearTimeout(state.pollTimer);state.pollTimer=0;
    const controller=new AbortController();state.pollAbort=controller;
    try {await checkPayment(controller.signal);} catch(e){if(e.name!=='AbortError')$('#sales-payment-status').dataset.pollError='1';}
    finally {
      if(state.pollAbort===controller)state.pollAbort=null;
      scheduleNextPoll();
    }
  }
  function scheduleNextPoll() {
    if(!state.pending||!paymentPanelShown()||state.pollAbort||state.statusRequest)return;
    clearTimeout(state.pollTimer);
    const remaining=remainingSeconds(),beforeDeadline=remaining!==null&&remaining>0;
    state.pollTimer=setTimeout(pollPayment,beforeDeadline?3000:state.pollBackoff);
    state.pollBackoff=beforeDeadline?6000:Math.min(30000,state.pollBackoff*2);
  }
  async function checkPayment(signal) {
    if(!state.pending?.id||state.statusRequest)return;
    if(state.pollAbort && signal !== state.pollAbort.signal)return;
    state.statusRequest=true;
    const orderId=state.pending.id;
    renderCart();
    if(state.dialog?.kind==='vipps-pending')updatePendingDialog();
    try {
      const r=await api('payment_status',{method:'POST',data:{order_id:orderId},signal});
      const order=r.order;
      if(isPaidPayment(order)) {
        state.pending=null;clearInterval(state.deadlineTimer);state.paymentNotice='';state.completedOrder=order;
        if(state.dialog?.kind==='vipps-pending')closeDialog(true);
         await refreshCart();await refreshOrders();await showOrder(order.id);
      } else if(isTerminalPayment(order)) {
        await recoverCancelledPayment(order);
      } else {
        state.pending=order;syncServerClock(order);renderMethods();renderCart();
        if(state.dialog?.kind==='vipps-pending')updatePendingDialog();
      }
    } finally {
      state.statusRequest=false;
      if(state.pending){renderCart();if(state.dialog?.kind==='vipps-pending')updatePendingDialog();}
      if(state.pending&&!signal)scheduleNextPoll();
    }
  }
  async function cancelPayment() {
    if(!state.pending||state.cancelSubmitting||state.statusRequest)return;
    state.cancelSubmitting=true;
    stopPolling();
    const orderId=state.pending.id;
    const button=$('#sales-cancel-payment');button.disabled=true;
    const dialogButton=$('#sales-pending-cancel');if(dialogButton)dialogButton.disabled=true;
    try {
      const r=await api('cancel_payment',{method:'POST',data:{order_id:orderId}});
      if(isPaidPayment(r.order)) {
        state.cancelSubmitting=false;state.pending=null;clearInterval(state.deadlineTimer);
        state.completedOrder=r.order;state.paymentNotice='';
        if(state.dialog?.kind==='vipps-pending')closeDialog(true);
         await refreshCart();await refreshOrders();await showOrder(r.order.id);
      } else if(isTerminalPayment(r.order)) {
        // The backend has definitively cancelled the provider payment and reopened
        // the original lines. Refresh before enabling checkout again.
        state.cancelSubmitting=false;
        await recoverCancelledPayment(r.order);
      } else {
        state.pending=r.order;syncServerClock(r.order);renderMethods();renderCart();updatePendingDialog();startPolling();
      }
    }
    catch(e){
      const alert=$('#sales-pending-error');
      if(alert){alert.hidden=false;alert.textContent=e.message;}
      else $('#sales-payment-status').insertAdjacentHTML('beforeend',`<span role="alert">${esc(e.message)}</span>`);
    }
    finally{
      state.cancelSubmitting=false;
      if(state.pending){renderCart();updatePendingDialog();startPolling();}
      if(button)button.disabled=!state.pending||state.statusRequest;
    }
  }
  async function refreshOrders() {
    const host=$('#sales-orders');host.innerHTML='<tr><td colspan="6"><div class="sales-skeleton"></div></td></tr>';
    try {
      const r=await api('orders');state.orders=r.orders||[];
      if(window.SalesOnlineOrders?.render)window.SalesOnlineOrders.render(state.orders);
      else host.innerHTML=state.orders.length?state.orders.map(o=>`<tr><td><strong>${esc(o.order_number||'Salg')}</strong></td><td>${esc(date(o.created_at))}</td><td>${esc(methodName({method_type:o.payment_method,method_name:o.payment_method}))}</td><td><span class="sales-ledger-status">${esc(statusLabel(o.payment_status||o.status))}</span></td><td class="text-end"><strong>${esc(money(o.total_minor))}</strong></td><td class="text-end"><button class="btn btn-sm btn-outline-primary" type="button" data-order="${esc(o.id)}">Detaljer</button></td></tr>`).join(''):'<tr><td colspan="6"><div class="sales-empty"><strong>Ingen salg ennå</strong><span>Fullfør et salg for å se oppgjøret her.</span></div></td></tr>';
    } catch(e) {host.innerHTML=`<tr><td colspan="6"><div class="sales-error" role="alert">${esc(e.message)} <button type="button" id="sales-retry-orders">Prøv igjen</button></div></td></tr>`;$('#sales-retry-orders')?.addEventListener('click',refreshOrders);}
  }
  async function showOrder(id) {
    modal('Laster kvittering…','<div class="sales-skeleton"></div>',{kind:'loading'});
    const controller=new AbortController();state.productController=controller;
    try {const r=await api('order',{query:{order_id:id},signal:controller.signal});if(state.productController!==controller)return;if(r.order?.channel==='online'&&window.SalesOnlineOrders?.showDetail)window.SalesOnlineOrders.showDetail(r.order);else receipt(r.order);}
    catch(e){if(e.name!=='AbortError'){$('#sales-dialog-title').textContent='Kvittering kunne ikke lastes';$('#sales-dialog-body').innerHTML=`<div class="sales-error" role="alert">${esc(e.message)}</div><button id="sales-retry-order" class="btn btn-outline-primary" type="button">Prøv igjen</button>`;$('#sales-retry-order').addEventListener('click',()=>showOrder(id));}}
  }
  window.SalesAdminOpenDialog = modal;
  window.SalesAdminShowOrder = showOrder;
  window.SalesOnlineOrdersRefresh = refreshOrders;
  async function bootstrap() {
    onlineState.loading=true;
    onlineState.error='';
    try {
      const r=await api('bootstrap');state.csrf=r.csrf_token||'';state.taxRegistered=Number(r.tax_registered)===1?1:0;state.methodError=r.method_error||'';state.cashierName=r.register_state?.cashier_name||'';
      $('#sales-new-product').disabled=false;
      state.products=r.products||[];state.methods=r.methods||[];state.cart=r.cart||emptyCart();
      onlineState.ready=true;
      onlineState.loading=false;
      if(r.pending_order&&isPaidPayment(r.pending_order)){state.pending=null;state.completedOrder=r.pending_order;state.paymentNotice='';}
      else {state.pending=r.pending_order&&!isTerminalPayment(r.pending_order)?r.pending_order:null;if(!state.pending)state.completedOrder=null;}
      if(state.pending)syncServerClock(state.pending);
      renderMethods();renderProducts();renderAdminProducts();renderCart();
      if(state.pending)startPolling();
      refreshOrders();
      if(r.register_state){state.registerState=r.register_state;state.registerError=r.register_state.readiness_error||'';updateRegisterSummary();}
      loadRegisterState().catch(()=>{});
    } catch(e) {
      onlineState.loading=false;
      onlineState.error=e.message;
      document.dispatchEvent(new CustomEvent('sales:products-updated'));
      $('#sales-products').innerHTML=`<div class="sales-error sales-grid-empty" role="alert">${esc(e.message)} <button type="button" id="sales-bootstrap-retry">Prøv igjen</button></div>`;
      $('#sales-bootstrap-retry').addEventListener('click',bootstrap);
    }
  }
  root.addEventListener('click',event=>{
    if(event.target.closest('#sales-gate-register')){openRegisterDialog();return;}
    if(event.target.closest('#sales-quick-reports')){registerReportsDialog('x_report');return;}
    if(event.target.closest('#sales-quick-settlement')){registerReportDialog('z_report');return;}
    const productTile=event.target.closest('[data-product]');
    if(productTile){const product=state.products.find(p=>p.id===productTile.dataset.product);if(product)addProduct(product);return;}
    const qty=event.target.closest('[data-line-qty]');
    if(qty){const item=state.cart?.items.find(i=>i.id===qty.dataset.lineQty);if(item)queueMutation('quantity',{line_id:item.id,quantity:Math.max(1,Number(item.quantity)+Number(qty.dataset.delta))});return;}
    const remove=event.target.closest('[data-remove-line]');
    if(remove){queueMutation('remove',{line_id:remove.dataset.removeLine});return;}
    const edit=event.target.closest('[data-edit-product]');
    if(edit){const product=state.products.find(p=>p.id===edit.dataset.editProduct);if(product)productForm(product);return;}
    const stock=event.target.closest('[data-stock-product]');
    if(stock){const product=state.products.find(p=>p.id===stock.dataset.stockProduct);if(product)stockDialog(product);return;}
    const order=event.target.closest('[data-order]');
    if(order)showOrder(order.dataset.order);
    if(event.target.closest('[data-close-dialog]'))closeDialog();
  });
  $('#sales-register-open').addEventListener('click',async()=>{
    state.registerNotice='';
    await openRegisterDialog();
  });
  $('#sales-search').addEventListener('input',renderProducts);
  $('#sales-admin-search').addEventListener('input',renderAdminProducts);
  $('#sales-method-buttons').addEventListener('click',e=>{
    const button=e.target.closest('[data-method-key]');if(!button||cartLocked())return;
    const method=usableMethods().find(m=>String(paymentKey(m))===String(button.dataset.methodKey));
    if(!method)return;
    state.selectedMethod=method.method_type;state.selectedGatewayId=method.method_type==='cash'?null:method.id;
    renderMethods();renderCart();
    if(method.method_type==='vipps')checkout();
  });
  $('#sales-tendered').addEventListener('input',renderCart);
  $('#sales-checkout').addEventListener('click',checkout);
  $('#sales-open-payment').addEventListener('click',event=>{if(state.pending)showPendingPayment(event.currentTarget);});
  $('#sales-cancel-payment').addEventListener('click',cancelPayment);
  $('#sales-next-customer').addEventListener('click',async()=>{
    if(state.pending || (state.cart?.items||[]).length)return;
    const button=$('#sales-next-customer');button.disabled=true;
    try {const r=await api('next_customer',{method:'POST',data:{}});updateCart(r.cart);state.pending=null;state.completedOrder=null;state.paymentNotice='';state.selectedMethod='cash';$('#sales-tendered').value='';renderMethods();renderCart();setError('');}
    catch(e){setError(e.message);try{await refreshCart();}catch(_){}}
    finally{button.disabled=false;}
  });
  $('#sales-open-recovered-receipt').addEventListener('click',()=>{if(state.completedOrder?.id)showOrder(state.completedOrder.id);});
  root.addEventListener('click',event=>{
    const quick=event.target.closest('[data-cash]');
    if(quick){$('#sales-tendered').value=(Number(quick.dataset.cash)/100).toFixed(2);renderCart();}
    if(event.target.closest('#sales-check-status'))checkPayment().catch(e=>setError(e.message));
    if(event.target.closest('#sales-recover-cart')&&state.cartRecovery)recoverCancelledPayment(state.cartRecovery);
    if(event.target.closest('#sales-retry-mutation')){
      const box=$('#sales-cart-error');let payload;try{payload=JSON.parse(box.dataset.retryPayload||'{}')}catch(_){return}
      const action=box.dataset.retryAction;if(action){state.mutationQueue=state.mutationQueue.then(async()=>{state.busy=true;renderCart();let succeeded=false;try{const r=await api(action,{method:'POST',data:payload});updateCart(r.cart);setError('');succeeded=true;}catch(e){setError(e.message)}finally{state.busy=false;renderCart()}if(succeeded&&action==='add'&&state.dialog?.kind==='customize')closeDialog(true);});}
    }
  });
  $('#sales-new-product').addEventListener('click',()=>productForm());
  $('#sales-refresh-products').addEventListener('click',async()=>{try{const r=await api('products');state.products=r.products||[];state.methods=r.methods||state.methods;state.methodError=r.method_error||'';state.taxRegistered=Number(r.tax_registered)===1?1:0;renderMethods();renderProducts();renderAdminProducts();}catch(e){setError(e.message)}});
  $('#sales-refresh-orders').addEventListener('click',refreshOrders);
  document.addEventListener('shown.bs.tab',event=>{const target=event.target?.getAttribute('href')||event.target?.dataset?.bsTarget;if(target==='#sales-transactions')refreshOrders();if(target==='#sales-varesalg'&&state.pending)startPolling(true);if(target!=='#sales-varesalg'&&state.pending)stopPolling();});
  document.addEventListener('shown.bs.tab',()=>setTimeout(()=>{if(!state.pending)return;if(paymentPanelShown())startPolling(true);else stopPolling();},0));
  document.addEventListener('click',event=>{const tab=event.target.closest('a[href="#sales-transactions"],[data-bs-target="#sales-transactions"],a[href="#sales-varesalg"],[data-bs-target="#sales-varesalg"]');if(tab)setTimeout(()=>{const target=tab.getAttribute('href')||tab.dataset.bsTarget;if(target==='#sales-transactions')refreshOrders();if(target==='#sales-varesalg'&&state.pending)startPolling(true);if(target!=='#sales-varesalg'&&state.pending)stopPolling();},0);});
  document.querySelectorAll('.sales-admin [data-cash]').forEach(()=>{});
  root.addEventListener('click',event=>{if(event.target.closest('#sales-fullscreen'))toggleFullscreen(true);if(event.target.closest('#sales-fullscreen-exit'))toggleFullscreen(false);});
  async function toggleFullscreen(open) {
    if(open) {
      if(document.fullscreenElement===root||state.fullscreenFallback){syncFullscreen();return;}
      if(typeof root.requestFullscreen==='function') {
        try {await root.requestFullscreen();state.fullscreenFallback=false;syncFullscreen();return;} catch(_){}
      }
      enterFullscreenFallback();
    } else {
      if(document.fullscreenElement===root) {
        try {await document.exitFullscreen();} catch(_) {}
      } else if(state.fullscreenFallback) exitFullscreenFallback();
    }
    syncFullscreen();
  }
  function enterFullscreenFallback() {
    if(state.fullscreenFallback)return;
    const placeholder=document.createComment('sales fullscreen position');
    root.parentNode?.insertBefore(placeholder,root);
    state.fullscreenPlaceholder=placeholder;
    document.body.appendChild(root);
    state.fullscreenFallback=true;
    root.classList.add('sales-fullscreen');
    syncFullscreen();
    $('#sales-fullscreen-exit').focus();
  }
  function exitFullscreenFallback() {
    if(!state.fullscreenFallback)return;
    const placeholder=state.fullscreenPlaceholder;
    if(placeholder?.parentNode)placeholder.parentNode.insertBefore(root,placeholder);
    placeholder?.remove();
    state.fullscreenPlaceholder=null;state.fullscreenFallback=false;
    root.classList.remove('sales-fullscreen');
    $('#sales-fullscreen').focus();
  }
  function syncFullscreen() {
    const on=document.fullscreenElement===root||state.fullscreenFallback;
    document.body.classList.toggle('sales-fullscreen-open',on);
    root.classList.toggle('sales-fullscreen',on);$('#sales-fullscreen').setAttribute('aria-pressed',String(on));$('#sales-fullscreen-exit').classList.toggle('d-none',!on);
  }
  document.addEventListener('fullscreenchange',()=>{
    if(state.fullscreenFallback&&document.fullscreenElement!==root)exitFullscreenFallback();
    syncFullscreen();
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden||!paymentPanelShown()){stopPolling();}else if(state.pending)startPolling(true);});
  window.addEventListener('beforeunload',event=>{if(state.pending){event.preventDefault();event.returnValue='';}});
  document.addEventListener('keydown',event=>{
    const dialog=$('#sales-dialog');
    if(event.key==='Escape'&&!dialog.hidden) {
      event.preventDefault();event.stopPropagation();
      closeDialog();
      return;
    }
    if(event.key==='Escape'&&dialog.hidden&&state.fullscreenFallback) {
      event.preventDefault();exitFullscreenFallback();syncFullscreen();return;
    }
    if(event.key==='Tab'&&!dialog.hidden) {
      const items=focusableDialogItems(),first=items[0],last=items[items.length-1];
      if(!items.length){event.preventDefault();$('.sales-dialog-card').focus();}
      else if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
    }
  },true);
  root.querySelectorAll('[data-cash]').forEach(button=>button.addEventListener('click',()=>{$('#sales-tendered').value=(Number(button.dataset.cash)/100).toFixed(2);renderCart();}));
  $('#sales-scanner').addEventListener('keydown',event=>{
    if(event.key!=='Enter')return;event.preventDefault();
    if(Number(state.taxRegistered)===1 && !taxRegisterReady()){const msg=$('#sales-scan-message');msg.textContent=taxRegisterReason();msg.className='sales-inline-message is-error';return;}
    const code=event.currentTarget.value.trim();event.currentTarget.value='';
    const product=state.products.find(p=>Number(p.is_active)===1 && (String(p.barcode||'')===code || String(p.sku||'')===code));
    const msg=$('#sales-scan-message');
    if(!product){msg.textContent='Fant ikke en aktiv vare med denne koden.';msg.className='sales-inline-message is-error';return;}
    if(!['kiosk','both'].includes(product.visibility||'kiosk')){msg.textContent='Denne varen er ikke tilgjengelig i kassen.';msg.className='sales-inline-message is-error';return;}
    msg.textContent=`${product.name} valgt`;msg.className='sales-inline-message is-success';addProduct(product);
  });
  $('#sales-scanner').addEventListener('input',()=>{$('#sales-scan-message').textContent='';});
  // Share the existing revision-protected editor, never a second product-saving path.
  const onlineState={ready:false,loading:false,error:''};
  window.SalesOnline={
    close:()=>{const closed=closeDialog();return closed!==false && $('#sales-dialog').hidden;},
    snapshot:()=>({products:state.products.map(product=>({...product})),ready:onlineState.ready,error:onlineState.error,loading:onlineState.loading}),
    edit:id=>{
      if(!onlineState.ready)return;
      const product=state.products.find(row=>String(row.id)===String(id));
      if(product)productForm(product);
    },
    create:()=>{if(onlineState.ready)productForm();},
  };
  document.addEventListener('sales:online-load',()=>{
    if(!onlineState.loading && !onlineState.ready)bootstrap();
    else document.dispatchEvent(new CustomEvent('sales:products-updated'));
  });
  // Explicitly protect against browser back/navigation while an unresolved provider payment exists.
  $('#sales-new-product').disabled=true;
  bootstrap();
})();
