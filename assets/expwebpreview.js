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
    let timeout, expiryTimer, reloadTimer, lastLocation = '/', lastPage = 'home', pendingRefresh = false;
    const nativeFetch = window.fetch.bind(window);
    const account = root.querySelector('.pwp-account');
    if (account) root.appendChild(account);
    const brand = data.company?.header_bg_color;
    if (brand && CSS.supports('color', brand)) document.documentElement.style.setProperty('--exp-brand', brand);
    function notifyLoginRender(state) {
        if (window.parent !== window) window.parent.postMessage({
            scope:'salesman-login-render', version:1, state
        }, location.origin);
    }
    function tell(type, detail = {}) {
        if (!connection) return;
        frame.contentWindow.postMessage({scope:'salesman-exp-preview', version:1, channel:connection.channel, type, ...detail}, connection.origin);
    }
    function fail(message) {
        clearTimeout(timeout); ready = false;
        document.body.classList.remove('exp-is-ready');
        frame.hidden = true;
        loading.hidden = false;
        loading.classList.add('is-error');
        heading.textContent = 'Nettsiden er ikke klar for preview';
        status.textContent = message;
        retry.hidden = false;
        if (legacy) legacy.hidden = false;
        badge.textContent = 'Tilkobling ikke bekreftet';
        notifyLoginRender('error');
    }
    function wait(message) {
        clearTimeout(timeout);
        loading.hidden = false; loading.classList.remove('is-error');
        heading.textContent = 'Henter den faktiske nettsiden';
        status.textContent = message;
        retry.hidden = true;
        if (legacy) legacy.hidden = true;
        timeout = setTimeout(() => fail('Kundesiden svarte ikke med bekreftet, tellingsfri preview. Installer kundesidekoblingen før denne visningen brukes.'), 20000);
    }
    async function start() {
        if (starting) return;
        starting = true; ready = false;
        frame.hidden = true;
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
            wait('Venter på kundesidens bekreftelse. Ingen vanlig, tellende visning åpnes som reserve.');
        } catch (error) { fail(error.message); }
        finally { starting = false; }
    }
    function enable(value) {
        disabled = !value;
        document.body.classList.toggle('exp-is-disabled', disabled);
        document.getElementById('pwp-create-menu').hidden = true;
        document.getElementById('pwp-new').setAttribute('aria-expanded','false');
        if (ready) {
            tell('admin', {enabled:!disabled});
            badge.textContent = disabled ? 'Kundemodus · uten telling' : 'Admin · uten telling';
        }
    }
    function refresh() {
        pendingRefresh = true;
        clearTimeout(reloadTimer);
        reloadTimer = setTimeout(() => {
            if (!ready || !pendingRefresh) return;
            pendingRefresh = false;
            wait('Endringene er lagret. Oppdaterer samme side og beholder posisjonen din.');
            tell('reload');
        }, 450);
    }
    window.addEventListener('message', async event => {
        const m = event.data;
        if (!connection || event.source !== frame.contentWindow || event.origin !== connection.origin
            || !m || m.scope !== 'salesman-exp-preview' || m.version !== 1 || m.channel !== connection.channel) return;
        if (m.type === 'ready') {
            if (m.trackingSuppressed !== true || m.writesBlocked !== true) { fail('Kundesiden bekreftet ikke nødvendige preview-sperrer.'); return; }
            clearTimeout(timeout); ready = true;
            loading.hidden = true; frame.hidden = false;
            document.body.classList.add('exp-is-ready');
            enable(!disabled);
            notifyLoginRender('ready');
            if (pendingRefresh) refresh();
        }
        if (m.type === 'location' || m.type === 'ready') {
            try {
                const url = new URL(m.path, connection.origin);
                if (url.origin === connection.origin) {
                    lastLocation = url.pathname + url.search + url.hash;
                    lastPage = m.page === 'services' ? 'services' : 'home';
                    window.PortalLivePreview?.setPage(lastPage);
                }
            } catch { /* Ignore malformed navigation, never use it as a destination. */ }
        }
        if (m.type === 'error') fail(typeof m.message === 'string' ? m.message.slice(0,300) : 'Kundesiden kunne ikke lastes.');
        if (m.type === 'pull-top' && !disabled) root.querySelector('[data-pwp-admin-open]')?.click();
        if (m.type === 'blocked') {
            badge.textContent = 'Forhåndsvisning · innsending er sperret';
        }
        if (m.type === 'select' && ready && !disabled && typeof m.id === 'string' && m.id.length <= 100
            && ['news','events','rental','membership','sales','reservations'].includes(m.objectType)) {
            try {
                await window.PortalLivePreview.open(m.objectType, m.id);
            } catch (error) {
                badge.textContent = error.message || 'Objektet kunne ikke åpnes.';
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
    });
    document.addEventListener('exp-preview:page', event => {
        if (event.detail.page !== 'about') {
            root.dataset.page = event.detail.page;
            if (ready) tell('navigate',{page:event.detail.page});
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
