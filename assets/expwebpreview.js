/* The real customer DOM stays on its own origin. Only typed messages cross. */
(() => {
    'use strict';
    const frame = document.getElementById('exp-preview-frame');
    if (!frame) return;
    const root = document.getElementById('portal-website-preview');
    const data = JSON.parse(document.getElementById('pwp-data').textContent);
    const loading = document.getElementById('exp-preview-loading');
    const status = document.getElementById('exp-preview-status');
    const heading = document.getElementById('exp-preview-heading');
    const retry = document.getElementById('exp-preview-retry');
    const legacy = document.getElementById('exp-preview-legacy');
    const badge = document.getElementById('exp-preview-state');
    let connection = null, ready = false, disabled = false, starting = false;
    let objectReadSupported = false, newsReadResultSupported = false, customerTopSupported = false;
    let topCustomersSerial = 0, topCustomersFilter = null, topCustomersAvailableMethods = [];
    const readRequests = new Map();
    function clearReadRequests() {
        for (const request of readRequests.values()) {
            clearTimeout(request.timeout);
            request.reject(new Error('Forhåndsvisningen ble lastet på nytt. Prøv å åpne tjenesten igjen.'));
        }
        readRequests.clear();
    }
    window.PortalCustomerRead = {
        open(objectType,id) {
            if (!ready || disabled) return Promise.reject(new Error('Aktiver og vent på forhåndsvisningen først.'));
            if (objectType !== 'news' && !objectReadSupported) return Promise.reject(new Error('Kundesidekoblingen må oppdateres for å vise tjenester og produkter med «Se på».'));
            if (!['news','events','rental','membership','sales','reservations'].includes(objectType)
                || typeof id!=='string' || !id || id.length>100) return Promise.reject(new Error('Ugyldig tjeneste.'));
            const news = objectType === 'news' ? data.news?.find(item => String(item.id) === id) : null;
            const newsDetails = news && Number.isSafeInteger(Number(news.clicks)) && Number(news.clicks) >= 0
                ? {clicks:Number(news.clicks)} : {};
            // Existing customer bridges read news without acknowledgements.
            // Preserve that contract until the bridge advertises read results.
            if (objectType === 'news' && !newsReadResultSupported) {
                tell('read',{objectType,id,...newsDetails});
                return Promise.resolve();
            }
            const requestId=crypto.randomUUID();
            return new Promise((resolve,reject)=>{
                const timeout=setTimeout(()=>{
                    readRequests.delete(requestId);
                    reject(new Error('Kundesiden bekreftet ikke åpning. Kontroller «Se på»-koblingen på kundesiden.'));
                },8000);
                readRequests.set(requestId,{resolve,reject,timeout,objectType,id});
                tell('read',{objectType,id,requestId,...newsDetails});
            });
        }
    };
    let noticeServices=[];
    document.addEventListener('portal:notices',event=>{
        noticeServices=Array.isArray(event.detail?.services)?event.detail.services:[];
        if(ready)tell('notices',{services:noticeServices});
    });
    let timeout, expiryTimer, reloadTimer, lastLocation = '/', lastPage = 'home', pendingRefresh = false;
    let refreshing = false, everReady = false;
    let createdDestination = null;
    const timings = [], startedAt = performance.now();
    let stageStartedAt = startedAt, stageName = 'connection';
    let reloads = 0;
    function finishStage(outcome) {
        if (!stageName) return;
        const now = performance.now();
        const entry = {stage:stageName, outcome, durationMs:Math.round(now-stageStartedAt)};
        timings.push(entry);
        if (timings.length > 20) timings.shift();
        performance.measure?.(`exp-preview:${stageName}`, {start:stageStartedAt, end:now});
        performance.clearMeasures?.(`exp-preview:${stageName}`);
        stageStartedAt = now;
        stageName = null;
    }
    // Local duration/count diagnostics only: no tokens, URLs or customer data.
    window.PortalPreviewDiagnostics = {snapshot:() => ({
        elapsedMs:Math.round(performance.now()-startedAt), ready, refreshing, reloads,
        stages:timings.map(entry=>({...entry}))
    })};
    function applyHeaderTheme(theme = {}) {
        const safeColor = value => typeof value === 'string' && value.length <= 80
            && !/[;{}]|url|var\(|expression/i.test(value) && CSS.supports('color', value);
        for (const [key, variable] of Object.entries({
            background:'--exp-header-bg',color:'--exp-header-text',accent:'--exp-accent'
        })) {
            if (safeColor(theme[key])) root.style.setProperty(variable, theme[key]);
        }
        if (typeof theme.fontFamily === 'string' && /^[a-zA-Z0-9 ,'"_-]{1,150}$/.test(theme.fontFamily)) {
            root.style.setProperty('--exp-header-font', theme.fontFamily);
        }
        if (typeof theme.borderRadius === 'string' && /^\d{1,2}(?:\.\d{1,2})?px$/.test(theme.borderRadius)) {
            root.style.setProperty('--exp-header-radius', theme.borderRadius);
        }
    }
    const company = data.company || {};
    applyHeaderTheme({background:company.header_bg_color, color:company.header_text_color,
        fontFamily:company.font_family, accent:company.primary_color, borderRadius:company.border_radius});
    if (/^\d{2,3}(?:px)?$/.test(String(company.header_height || ''))) {
        const height = parseFloat(company.header_height);
        if (height >= 24 && height <= 480) root.style.setProperty('--pwp-preview-header-height', `${height}px`);
    }
    function busy(value) {
        document.getElementById('exp-preview-stage')?.setAttribute('aria-busy', String(value));
    }
    const nativeFetch = window.fetch.bind(window);
    root.querySelector('.pwp-account')?.remove();
    const brand = data.company?.header_bg_color;
    const contentEditingAllowed = data.can_manage_company === true;
    const staffAccessState = () => {
        const fresh = (() => { try { return JSON.parse(document.getElementById('pwp-data')?.textContent || '{}'); } catch { return data; } })();
        return {
            isSupervisor: fresh.is_supervisor === true,
            selfStaffId: typeof fresh.self_staff_id === 'string' && fresh.self_staff_id ? fresh.self_staff_id : null,
            canManageCompany: fresh.can_manage_company === true
        };
    };
    async function openCompanySettings(key) {
        if(!staffAccessState().canManageCompany)throw new Error('Du trenger firmaveiledertilgang og modulene Website og Ditt Nettsted for å endre designet.');
        if(disabled)throw new Error('Trykk Enable for å aktivere administrasjon før du endrer innstillingene.');
        if(!window.PortalWorkspace?.showTemporary || !window.PortalWorkspace?.settings) {
            throw new Error('Innstillingsvinduet er ikke klart. Last administrasjonen på nytt.');
        }
        const host=document.createElement('section');
        if(!window.PortalWorkspace.showTemporary(host,key==='website'?'Nettstedsinnstillinger':'Bedriften',{
            beforeClose:()=>!host.portalEditor||host.portalEditor.canClose(),
            onClose:()=>host.portalEditor?.destroy()
        }))return;
        await window.PortalWorkspace.settings(key,host,{persistent:true});
    }
    const showSettings = key => openCompanySettings(key).catch(error=>
        notify(error.message || 'Kunne ikke åpne innstillingene. Prøv igjen.'));
    root.querySelector('[data-pwp-design-settings]')?.addEventListener('click',()=>showSettings('website'));
    document.addEventListener('portal:company-settings',()=>showSettings('company'));
    if (brand && CSS.supports('color', brand)) document.documentElement.style.setProperty('--exp-brand', brand);
    function notifyLoginRender(state) {
        if (window.parent !== window) window.parent.postMessage({
            scope:'salesman-login-render', version:1, state
        }, location.origin);
    }
    function notify(message) {
        let node=document.getElementById('exp-preview-notice');
        if(!node){node=document.createElement('p');node.id='exp-preview-notice';node.setAttribute('role','alert');root.appendChild(node);}
        node.textContent=message;
        node.hidden=false;
        clearTimeout(notify.timeout);
        notify.timeout=setTimeout(()=>{node.hidden=true;},6500);
    }
    function tell(type, detail = {}) {
        if (!connection) return;
        frame.contentWindow.postMessage({scope:'salesman-exp-preview', version:1, channel:connection.channel, type, ...detail}, connection.origin);
    }
    function formatTopCustomersFilterLabel(filter) {
        if (!filter || typeof filter !== 'object') return '';
        if (typeof filter.label === 'string' && filter.label.trim()) return filter.label.trim();
        const parts = [];
        const fmtNoDate = iso => {
            const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
            return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
        };
        if (filter.preset === '30d') parts.push('Siste 30 dager');
        else if (filter.preset === '90d') parts.push('Siste 90 dager');
        else if (filter.preset === 'ytd') parts.push('I år');
        else if (filter.date_from && filter.date_to) parts.push(`${fmtNoDate(filter.date_from)}–${fmtNoDate(filter.date_to)}`);
        else if (filter.date_from) parts.push(`Fra ${fmtNoDate(filter.date_from)}`);
        else if (filter.date_to) parts.push(`Til ${fmtNoDate(filter.date_to)}`);
        const methodLabels = {vipps:'Vipps',stripe:'Kort',cash:'Kontant',paypal:'PayPal',klarna:'Klarna',bank:'Bank',faktura:'Faktura'};
        const methods = Array.isArray(filter.payment_methods) ? filter.payment_methods : [];
        if (methods.length === 1 || methods.length === 2) {
            parts.push(methods.map(m => methodLabels[m] || m.charAt(0).toUpperCase() + m.slice(1)).join(', '));
        } else if (methods.length > 2) {
            parts.push(`${methods.length} metoder`);
        }
        return parts.join(' · ');
    }
    window.PortalTopCustomersFilter = {
        getState() {
            return {
                filter: topCustomersFilter ? {
                    date_from: topCustomersFilter.date_from || '',
                    date_to: topCustomersFilter.date_to || '',
                    preset: topCustomersFilter.preset || '',
                    payment_methods: Array.isArray(topCustomersFilter.payment_methods) ? [...topCustomersFilter.payment_methods] : [],
                    label: formatTopCustomersFilterLabel(topCustomersFilter)
                } : null,
                availableMethods: [...topCustomersAvailableMethods]
            };
        },
        apply(nextFilter) {
            if (!nextFilter || typeof nextFilter !== 'object') {
                topCustomersFilter = null;
            } else {
                const cleanDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim()) ? value.trim() : '';
                const cleanMethods = Array.isArray(nextFilter.payment_methods)
                    ? [...new Set(nextFilter.payment_methods.filter(v => typeof v === 'string' && v.trim() !== '' && v.trim().length <= 40).map(v => v.trim().toLowerCase()))]
                    : [];
                const dateFrom = cleanDate(nextFilter.date_from || '');
                const dateTo = cleanDate(nextFilter.date_to || '');
                const preset = ['30d','90d','ytd'].includes(nextFilter.preset) ? nextFilter.preset : '';
                if (!dateFrom && !dateTo && !cleanMethods.length) {
                    topCustomersFilter = null;
                } else {
                    topCustomersFilter = {
                        date_from: dateFrom,
                        date_to: dateTo,
                        preset,
                        payment_methods: cleanMethods,
                        label: typeof nextFilter.label === 'string' ? nextFilter.label.trim().slice(0, 80) : ''
                    };
                }
            }
            return pushTopCustomers();
        },
        refresh() {
            return pushTopCustomers();
        }
    };
    async function pushTopCustomers() {
        if (!ready || disabled || !customerTopSupported || !connection) return;
        const serial = ++topCustomersSerial;
        const activeChannel = connection.channel;
        try {
            const params = new URLSearchParams({action:'top'});
            if (topCustomersFilter?.date_from) params.set('date_from', topCustomersFilter.date_from);
            if (topCustomersFilter?.date_to) params.set('date_to', topCustomersFilter.date_to);
            if (Array.isArray(topCustomersFilter?.payment_methods) && topCustomersFilter.payment_methods.length) {
                params.set('payment_methods', topCustomersFilter.payment_methods.join(','));
            }
            const response = await nativeFetch('/api/portal_customers_ltv.php?' + params.toString(), {
                credentials:'same-origin', cache:'no-store', headers:{Accept:'application/json'}
            });
            const result = await response.json();
            if (!response.ok || !result.success) return;
            if (serial !== topCustomersSerial || !ready || disabled || !customerTopSupported || !connection || connection.channel !== activeChannel) return;
            if (Array.isArray(result.payment_methods)) {
                topCustomersAvailableMethods = [...result.payment_methods];
            }
            const payload = {
                customers: Array.isArray(result.customers) ? result.customers : [],
                filter_label: formatTopCustomersFilterLabel(topCustomersFilter)
            };
            if (result.summary && typeof result.summary === 'object') payload.summary = result.summary;
            if (Array.isArray(result.payment_methods)) payload.payment_methods = result.payment_methods;
            tell('top-customers', payload);
        } catch {
            // Keep preview responsive if top-customers request fails transiently.
        }
    }
    function fail(message) {
        clearReadRequests();
        objectReadSupported = false;
        newsReadResultSupported = false;
        customerTopSupported = false;
        clearTimeout(timeout); clearTimeout(reloadTimer);
        finishStage('error');
        ready = false; refreshing = false; pendingRefresh = false;
        busy(false);
        document.body.classList.remove('exp-is-ready');
        frame.hidden = true;
        loading.hidden = false;
        loading.classList.remove('is-refreshing');
        loading.classList.add('is-error');
        loading.dataset.expLoadStage = 'error';
        heading.textContent = 'Nettsiden er ikke klar for preview';
        status.textContent = message;
        retry.hidden = false;
        if (legacy) legacy.hidden = false;
        badge.textContent = disabled ? 'Kundevisning' : 'Admin';
        notifyLoginRender('error');
    }
    function wait(message, background = false) {
        clearTimeout(timeout);
        // Keep layout/animation frames running while the opaque loader covers
        // the customer page. display:none deadlocks bridges awaiting layout.
        frame.hidden = false;
        frame.inert = true;
        frame.setAttribute('aria-hidden', 'true');
        loading.hidden = false; loading.classList.remove('is-error');
        loading.classList.toggle('is-refreshing', background);
        loading.dataset.expLoadStage = background ? 'refreshing' : connection ? 'loading' : 'connecting';
        heading.textContent = background ? 'Oppdaterer nettsiden' : 'Åpner nettsiden';
        status.textContent = message;
        busy(true);
        retry.hidden = true;
        if (legacy) legacy.hidden = true;
        // The customer's content gate may wait 50s, in addition to verification
        // and page requests. Do not time out before that gate can respond.
        timeout = setTimeout(() => fail('Kundesiden bekreftet ikke ferdig, tellingsfri preview innen 75 sekunder. Prøv igjen, eller åpne i legacy. Hvis feilen fortsetter, må kundesidens preview-kobling kontrolleres.'), 75000);
    }
    async function start() {
        clearReadRequests();
        objectReadSupported = false;
        newsReadResultSupported = false;
        customerTopSupported = false;
        topCustomersFilter = null;
        if (starting) return;
        starting = true; ready = false;
        refreshing = false; everReady = false;
        clearTimeout(reloadTimer);
        connection = null;
        clearTimeout(expiryTimer);
        stageName = 'connection'; stageStartedAt = performance.now();
        wait('Bekrefter bedrift og oppretter en sikker forbindelse.');
        try {
            const response = await nativeFetch('/api/expwebpreview_start.php', {
                method:'POST', credentials:'same-origin', cache:'no-store',
                headers:{'Content-Type':'application/json'},
                body:JSON.stringify({csrf:data.payment_csrf})
            });
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.message || 'Kunne ikke opprette forhåndsvisningen.');
            const target = new URL(result.entry);
            if (target.origin !== result.origin || target.protocol !== 'https:' || target.pathname !== '/__expwebpreview/entry.php') {
                throw new Error('Ugyldig kundesideadresse.');
            }
            connection = result;
            finishStage('ready');
            stageName = 'customer';
            clearTimeout(expiryTimer);
            expiryTimer = setTimeout(() => fail('Forhåndsvisningstillatelsen har utløpt. Trykk Prøv igjen for å fornye den.'), Math.max(0, result.expires_at * 1000 - Date.now()));
            const form = document.createElement('form');
            form.method = 'POST'; form.action = result.entry; form.target = frame.name; form.hidden = true;
            for (const [name, value] of Object.entries({token:result.token, return_path:lastLocation})) {
                const input = document.createElement('input');
                input.type = 'hidden'; input.name = name; input.value = value; form.appendChild(input);
            }
            document.body.appendChild(form);
            form.submit(); form.remove();
            // Never navigate to the ordinary home page as a fallback.
            wait('Laster innhold og bekrefter trygg forhåndsvisning.');
        } catch (error) { fail(error.message); }
        finally { starting = false; }
    }
    function enable(value) {
        disabled = !value;
        document.body.classList.toggle('exp-is-disabled', disabled);
        document.getElementById('pwp-create-menu').hidden = true;
        document.getElementById('pwp-new').setAttribute('aria-expanded','false');
        if (ready) {
            const access = staffAccessState();
            tell('admin', {enabled:!disabled,canManageStaff:false,staffToolsInParent:false,
                isSupervisor:access.isSupervisor,selfStaffId:access.selfStaffId,
                canEdit:access.isSupervisor || Boolean(access.selfStaffId)});
            badge.textContent = disabled ? 'Kundevisning' : 'Admin';
            const trigger = document.getElementById('exp-preview-badge');
            if (trigger instanceof HTMLButtonElement) trigger.disabled = disabled;
            if (!disabled && customerTopSupported) pushTopCustomers();
        }
    }
    function refresh() {
        pendingRefresh = true;
        clearTimeout(reloadTimer);
        reloadTimer = setTimeout(() => {
            if (!ready || refreshing || !pendingRefresh) return;
            pendingRefresh = false;
            refreshing = true;
            reloads++;
            stageName = 'refresh'; stageStartedAt = performance.now();
            wait('Lagret · oppdaterer nettsiden …', everReady);
            tell('reload');
        }, 450);
    }
    window.addEventListener('message', async event => {
        const m = event.data;
        if (!connection || event.source !== frame.contentWindow || event.origin !== connection.origin
            || !m || m.scope !== 'salesman-exp-preview' || m.version !== 1 || m.channel !== connection.channel) return;
        if (m.type === 'ready') {
            if (m.trackingSuppressed !== true || m.writesBlocked !== true) { fail('Kundesiden bekreftet ikke nødvendige preview-sperrer.'); return; }
            finishStage('ready');
            refreshing = false; everReady = true;
            clearTimeout(timeout); ready = true;
            objectReadSupported = m.objectRead === true;
            newsReadResultSupported = m.newsReadResult === true;
            customerTopSupported = m.customerTop === true;
            loading.hidden = true; frame.hidden = false;
            loading.classList.remove('is-refreshing');
            busy(false);
            frame.inert = false;
            frame.removeAttribute('aria-hidden');
            document.body.classList.add('exp-is-ready');
            enable(!disabled);
            tell('notices',{services:noticeServices});
            document.dispatchEvent(new CustomEvent('exp-preview:ready'));
            notifyLoginRender('ready');
            if (pendingRefresh) refresh();
            else if (createdDestination) {
                const destination=createdDestination;
                createdDestination=null;
                tell('navigate',destination);
            }
        }
        if (m.type === 'read-result' && typeof m.requestId==='string') {
            const request=readRequests.get(m.requestId);
            if (request && request.objectType===m.objectType && request.id===m.id) {
                clearTimeout(request.timeout);readRequests.delete(m.requestId);
                if (m.success===true) request.resolve();
                else request.reject(new Error(request.objectType === 'news'
                    ? 'Kundesiden kunne ikke åpne nyhetssaken. Den eksisterende leseknappen på kundesiden må svare på preview-klikket.'
                    : 'Kundesiden kunne ikke åpne denne visningen. Koble tjenestens eksisterende detaljvisning til ExpPreviewReadObject eller data-exp-read.'));
            }
        }
        if (['location','ready','select'].includes(m.type) && typeof m.path === 'string' && m.path.length <= 8192) {
            try {
                const url = new URL(m.path, connection.origin);
                if (url.origin === connection.origin) {
                    lastLocation = url.pathname + url.search + url.hash;
                    lastPage = ['home','services','about'].includes(m.page) ? m.page : 'home';
                    window.PortalLivePreview?.setPage(lastPage);
                }
            } catch { /* Ignore malformed navigation, never use it as a destination. */ }
        }
        if (m.type === 'error') fail(typeof m.message === 'string' ? m.message.slice(0,300) : 'Kundesiden kunne ikke lastes.');
        if(m.type==='reload-deferred'&&ready){
            clearTimeout(timeout);
            loading.hidden=true;
            refreshing=false;
            frame.inert=false;
            frame.removeAttribute('aria-hidden');
            busy(false);
            finishStage('deferred');
            // The bridge requests a refresh again when its inline editor closes.
            pendingRefresh=false;
        }
        if (['pull-top','displayAdminHeader'].includes(m.type) && !disabled) {
            if (window.PortalAdminHeader) window.PortalAdminHeader.open();
            else root.querySelector('[data-pwp-admin-open]')?.click();
        }
        if (['ready','layout'].includes(m.type) && Number.isFinite(m.headerHeight) && m.headerHeight >= 24 && m.headerHeight <= 480) {
            root.style.setProperty('--pwp-preview-header-height', `${m.headerHeight}px`);
        }
        if (['ready','layout'].includes(m.type) && m.headerStyle && typeof m.headerStyle === 'object') {
            applyHeaderTheme(m.headerStyle);
        }
        if (m.type === 'blocked') {
            notify('Innsending er sperret i forhåndsvisningen.');
        }
        if (m.type === 'service-catalogue' && ready && !disabled) {
            await window.PortalServiceCatalogue?.open();
        }
        if(m.type==='reload-request'&&ready)refresh();
        if (m.type === 'top-customers-filter' && ready && !disabled) {
            const rawFrom = typeof m.date_from === 'string' ? m.date_from : (typeof m.dateFrom === 'string' ? m.dateFrom : '');
            const rawTo = typeof m.date_to === 'string' ? m.date_to : (typeof m.dateTo === 'string' ? m.dateTo : '');
            const rawMethods = Array.isArray(m.payment_methods) ? m.payment_methods : (Array.isArray(m.paymentMethods) ? m.paymentMethods : []);
            const cleanDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value.trim()) ? value.trim() : '';
            const cleanMethods = rawMethods
                .filter(v => typeof v === 'string' && v.trim() !== '' && v.trim().length <= 40)
                .map(v => v.trim().toLowerCase());
            topCustomersFilter = {
                date_from: cleanDate(rawFrom),
                date_to: cleanDate(rawTo),
                payment_methods: cleanMethods
            };
            pushTopCustomers();
        }
        if (m.type === 'select' && ready && !disabled && typeof m.id === 'string' && m.id.length <= 100
            && ['news','events','rental','membership','sales','reservations','staff','staff_create','promotional_service','customers_ltv','customers_ltv_filter','customer','customer_pending_payment','about','company_contact','company_seo'].includes(m.objectType)) {
            if (m.objectType === 'promotional_service') {
                await window.PortalPromotion?.open();
                return;
            }
            // Reading belongs to the actual customer renderer, never a portal copy.
            if (m.objectType === 'news' && window.PortalLivePreview?.editingMode?.() === 'read') {
                try { await window.PortalCustomerRead.open('news',m.id); }
                catch(error) { notify(error.message || 'Nyhetssaken kunne ikke åpnes.'); }
                return;
            }
            try {
                await window.PortalLivePreview.open(m.objectType, m.id);
            } catch (error) {
                notify(error.message || 'Objektet kunne ikke åpnes.');
            }
        }
    });
    // Covers fetch-based forms throughout legacy modules without editing each one.
    // Only the server's committed real-change signal can trigger a reload.
    window.fetch = async (...args) => {
        const response = await nativeFetch(...args);
        if (response.ok && response.headers.get('X-Portal-Changed') === '1') {
            let sameOrigin = false;
            try { sameOrigin = new URL(args[0] instanceof Request ? args[0].url : String(args[0]), location.href).origin === location.origin; } catch {}
            if (sameOrigin) response.clone().json().then(result => {
                if (result.success === true || result.status === 'success') {
                    document.dispatchEvent(new CustomEvent('portal:content-committed'));
                }
            }).catch(() => {});
        }
        return response;
    };
    // jQuery/XHR forms use the same committed-change contract.
    const xhrSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function(...args) {
        this.addEventListener('load', () => {
            if (this.status < 200 || this.status >= 300 || this.getResponseHeader('X-Portal-Changed') !== '1') return;
            try {
                if (new URL(this.responseURL).origin !== location.origin) return;
                const result = this.responseType === 'json' ? this.response : JSON.parse(this.responseText);
                if (result?.success === true || result?.status === 'success') document.dispatchEvent(new CustomEvent('portal:content-committed'));
            } catch {}
        }, {once:true});
        return xhrSend.apply(this,args);
    };
    document.addEventListener('portal:content-committed', () => {
        refresh();
        // Update server-scoped object catalogue too (new objects become clickable).
        document.dispatchEvent(new CustomEvent('exp-preview:catalogue-refresh'));
        pushTopCustomers();
    });
    document.addEventListener('portal:surface-closed', () => {
        pushTopCustomers();
    });
    document.addEventListener('exp-preview:page', event => {
        if (['home','services','about'].includes(event.detail.page)) {
            root.dataset.page = event.detail.page;
            const destination={page:event.detail.page};
            if (event.detail.objectId) destination.objectId=String(event.detail.objectId);
            if (pendingRefresh || refreshing || !ready) createdDestination=destination;
            else if (ready) tell('navigate',destination);
        }
    });
    document.addEventListener('exp-preview:mode',event=>{
        if (ready) {
            const access = staffAccessState();
            tell('admin',{enabled:!disabled,canManageStaff:false,staffToolsInParent:false,
                isSupervisor:access.isSupervisor,selfStaffId:access.selfStaffId,
                canEdit:access.isSupervisor || Boolean(access.selfStaffId)});
        }
    });
    document.getElementById('exp-preview-disable').addEventListener('click', () => {
        if (document.getElementById('pwp-dialog')?.open) return;
        if (!window.PortalWorkspace?.canLeaveSettings()) return;
        window.PortalLivePreview?.leaveSettings(lastPage);
        root.querySelector('[data-pwp-admin-close]')?.click();
        enable(false);
    });
    document.getElementById('exp-preview-enable').addEventListener('click', () => {
        if (!window.PortalWorkspace?.canLeaveSettings()) return;
        if (!window.PortalWorkspace?.close()) return;
        root.dataset.page = lastPage;
        enable(true);
        window.PortalLivePreview?.leaveSettings(lastPage);
    });
    retry.addEventListener('click', start);
    start();
})();
