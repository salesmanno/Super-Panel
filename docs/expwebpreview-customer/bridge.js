/* Load in <head>, before customer scripts. No analytics or business writes. */
(() => {
    'use strict';
    const node = document.getElementById('exp-customer-context');
    if (!node || window.parent === window) return;
    const config = JSON.parse(node.textContent);
    let admin = true, ready = false, wheel = 0, touch = null;
    const nativeFetch = window.fetch.bind(window);
    const path = () => location.pathname + location.search + location.hash;
    const page = () => document.documentElement.dataset.expPage || document.body?.dataset.expPage || 'home';
    const post = (type, extra = {}) => parent.postMessage({scope:'salesman-exp-preview',version:1,
        channel:config.channel,type,path:path(),page:page(),...extra},config.portalOrigin);
    const storageKey = 'exp-preview-scroll:'+config.channel;
    const link = value => {
        const url = new URL(value,location.href);
        if (url.origin !== location.origin || !['http:','https:'].includes(url.protocol)) return null;
        url.searchParams.set('_exp_preview', config.channel);
        return url;
    };
    // No token is placed in URLs. This context marker needs the customer
    // session as well and cannot grant privileges by itself.
    window.fetch = (input, init = {}) => {
        const url = new URL(input instanceof Request ? input.url : String(input),location.href);
        const method = String(init.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
        if (url.origin !== location.origin || !['GET','HEAD'].includes(method)) {
            post('blocked');
            return Promise.reject(new Error('Innsending og eksterne kall er sperret i forhåndsvisningen.'));
        }
        const request = new Request(input,init);
        const headers = new Headers(request.headers);
        headers.set('X-Exp-Preview-Context',config.channel);
        return nativeFetch(new Request(request,{headers,cache:'no-store'}));
    };
    const xhrOpen = XMLHttpRequest.prototype.open, xhrSend = XMLHttpRequest.prototype.send;
    const xhrState = new WeakMap();
    XMLHttpRequest.prototype.open = function(method,url,...rest) {
        xhrState.set(this,{method:String(method).toUpperCase(),url:new URL(url,location.href)});
        return xhrOpen.call(this,method,url,...rest);
    };
    XMLHttpRequest.prototype.send = function(...args) {
        const state = xhrState.get(this);
        if (!state || state.url.origin !== location.origin || !['GET','HEAD'].includes(state.method)) {
            post('blocked'); throw new Error('Innsending er sperret i forhåndsvisningen.');
        }
        this.setRequestHeader('X-Exp-Preview-Context',config.channel);
        return xhrSend.apply(this,args);
    };
    navigator.sendBeacon = () => { post('blocked'); return false; };
    const remember = () => {
        try { sessionStorage.setItem(storageKey,JSON.stringify({path:path(),x:scrollX,y:scrollY})); } catch {}
    };
    document.addEventListener('click', event => {
        if (!(event.target instanceof Element)) return;
        const card = event.target.closest('[data-exp-type][data-exp-id]');
        if (admin && card) {
            event.preventDefault(); event.stopImmediatePropagation();
            post('select',{objectType:card.dataset.expType,id:card.dataset.expId});
            return;
        }
        const anchor = event.target.closest('a[href]');
        if (!anchor) return;
        const url = link(anchor.href);
        if (!url || anchor.hasAttribute('download')) {
            event.preventDefault(); event.stopImmediatePropagation(); post('blocked'); return;
        }
        anchor.href = url.href;
        anchor.removeAttribute('target');
        anchor.removeAttribute('ping');
    },true);
    document.addEventListener('auxclick', event => {
        event.preventDefault(); event.stopImmediatePropagation();
    },true);
    document.addEventListener('submit', event => {
        event.preventDefault(); event.stopImmediatePropagation(); post('blocked');
    },true);
    window.addEventListener('message', event => {
        const m = event.data;
        if (event.source !== parent || event.origin !== config.portalOrigin || !m
            || m.scope !== 'salesman-exp-preview' || m.version !== 1 || m.channel !== config.channel) return;
        if (m.type === 'admin') admin = m.enabled === true;
        if (m.type === 'reload' && ready) { remember(); location.reload(); }
        if (m.type === 'navigate' && ['home','services'].includes(m.page)) {
            const anchor = document.querySelector(`a[data-exp-nav="${m.page}"]`);
            const destination = anchor && link(anchor.href);
            if (destination) location.assign(destination.href);
            else post('blocked');
        }
    });
    // Keep browser-history navigation inside the non-counting context as well.
    for (const name of ['pushState','replaceState']) {
        const original = history[name].bind(history);
        history[name] = (state,title,url) => {
            const next = url == null ? null : link(url);
            if (url != null && !next) throw new Error('Ugyldig navigasjon i forhåndsvisningen.');
            original(state,title,next?.href);
            post('location');
        };
    }
    window.addEventListener('popstate',()=>post('location'));
    window.addEventListener('hashchange',()=>post('location'));
    window.addEventListener('scroll',()=>{if(ready)remember();},{passive:true});
    window.addEventListener('wheel',event => {
        if (!admin || scrollY > 1 || event.deltaY >= 0) { wheel=0; return; }
        wheel += Math.min(100,-event.deltaY);
        if (wheel > 90) { post('pull-top'); wheel=0; }
    },{passive:true});
    window.addEventListener('touchstart',event=>{
        touch = admin && scrollY <= 1 && event.touches.length === 1 ? event.touches[0].clientY : null;
    },{passive:true});
    window.addEventListener('touchmove',event=>{
        if (touch !== null && scrollY <= 1 && event.touches[0]?.clientY-touch>85) { post('pull-top'); touch=null; }
    },{passive:true});
    window.addEventListener('load',async () => {
        if (document.fonts?.ready) await document.fonts.ready;
        try {
            const saved=JSON.parse(sessionStorage.getItem(storageKey)||'null');
            if (saved?.path===path()) {
                // Wait for browser layout before clamping to the new page height.
                requestAnimationFrame(()=>scrollTo(saved.x,saved.y));
            }
        } catch {}
        ready=true;
        post('ready',{trackingSuppressed:config.trackingSuppressed,writesBlocked:config.writesBlocked});
    },{once:true});
    setTimeout(()=>{ post('error',{message:'Preview-tillatelsen er utløpt. Koble til på nytt fra portalen.'}); },Math.max(0,config.expiresAt*1000-Date.now()));
})();
