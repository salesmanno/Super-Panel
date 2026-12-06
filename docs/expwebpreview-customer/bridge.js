/* Load in <head>, before customer scripts. No analytics or business writes. */
(() => {
    'use strict';
    const node = document.getElementById('exp-customer-context');
    if (!node || window.parent === window) return;
    const config = JSON.parse(node.textContent);
    let admin = true, canEdit = false, ready = false, wheel = 0, touch = null, lastWheel = 0;
    let readingObject = null, canManageStaff = false, staffToolsInParent = false;
    let newsStats = null;
    function syncNewsStats() {
        document.querySelectorAll('[data-exp-news-clicks]').forEach(label => {
            if (!admin || !newsStats || label.parentElement?.dataset.expNewsTitle !== newsStats.id) label.remove();
        });
        if (!admin || !newsStats) return;
        // Mark the actual reader title, not the news card or a guessed heading.
        document.querySelectorAll('[data-exp-news-title]').forEach(title => {
            if (title.dataset.expNewsTitle !== newsStats.id) return;
            let label = title.querySelector('[data-exp-news-clicks]');
            const text = ` (clicks: ${newsStats.clicks})`;
            if (!label) {
                label = document.createElement('small');
                label.dataset.expNewsClicks = '';
                title.appendChild(label);
            }
            if (label.textContent !== text) label.textContent = text;
        });
    }
    // Native readers may render asynchronously after their click handler returns.
    const newsObserver = new MutationObserver(syncNewsStats);
    document.addEventListener('DOMContentLoaded', () => {
        newsObserver.observe(document.body, {childList:true,subtree:true});
        syncNewsStats();
    });
    let noticeServices=[];
    function syncNotices(){
        const keys=new Set(noticeServices.map(s=>(s.module==='reservation'?'reservations':s.module)+':'+s.id));
        document.querySelectorAll('[data-exp-type][data-exp-id]').forEach(card=>{
            const type=card.dataset.expType==='reservation'?'reservations':card.dataset.expType;
            const active=admin&&keys.has(type+':'+card.dataset.expId);
            if(active){
                card.setAttribute('data-exp-new-registrations','');
            }else{
                card.removeAttribute('data-exp-new-registrations');
            }
        });
    }
    const noticeStyle=document.createElement('style');
    noticeStyle.textContent='[data-exp-new-registrations]{box-shadow:inset 0 0 0 9999px rgba(45,130,80,.09);outline:2px solid rgba(45,130,80,.24);outline-offset:2px}';
    document.head.append(noticeStyle);
    const nativeFetch = window.fetch.bind(window);
    const path = () => location.pathname + location.search + location.hash;
    const page = () => document.documentElement.dataset.expPage || document.body?.dataset.expPage || 'home';
    const post = (type, extra = {}) => parent.postMessage({scope:'salesman-exp-preview',version:1,
        channel:config.channel,type,path:path(),page:page(),...extra},config.portalOrigin);
    const editor = window.ExpPreviewInlineEditor?.(post);
    const header = () => document.querySelector('[data-exp-header],#site-header,header.site-header,body > header') || document.querySelector('header');
    const headerHeight = () => header()?.getBoundingClientRect().height || 0;
    function headerLayout() {
        const node = header();
        if (!node) return {headerHeight:0};
        const style = getComputedStyle(node);
        let background = style.backgroundColor, parent = node.parentElement;
        while (background === 'rgba(0, 0, 0, 0)' && parent) {
            background = getComputedStyle(parent).backgroundColor;
            parent = parent.parentElement;
        }
        const nav = node.querySelector('nav a,nav button,a,button');
        const text = nav ? getComputedStyle(nav) : style;
        return {headerHeight:headerHeight(),headerStyle:{
            background:background === 'rgba(0, 0, 0, 0)' ? '#ffffff' : background,
            color:text.color,fontFamily:text.fontFamily,borderRadius:style.borderBottomLeftRadius
        }};
    }
    const fieldButtons = new Map();
    function syncFields(){
        for(const card of document.querySelectorAll('[data-exp-type="staff"][data-exp-id]')){
            let gear=card.querySelector('[data-exp-staff-gear]');
            if(!gear){
                gear=document.createElement('button');gear.type='button';
                gear.dataset.expStaffGear='';
                gear.setAttribute('aria-label','Administrer ansatt');
                gear.innerHTML='&#9881;';
                Object.assign(gear.style,{position:'absolute',right:'8px',top:'8px',width:'32px',height:'32px',
                    border:'1px solid #bacddd',borderRadius:'50%',background:'#f7fafb',color:'#244d7a',cursor:'pointer',zIndex:'4'});
                if(getComputedStyle(card).position==='static')card.style.position='relative';
                card.append(gear);
            }
            gear.hidden=!(admin&&canManageStaff)||staffToolsInParent;
        }
        for(const node of document.querySelectorAll('[data-exp-edit="address"]')){
            let button=fieldButtons.get(node);
            if(!button){
                button=document.createElement('button');button.type='button';button.setAttribute('aria-label','Endre adresse på kartet');
                Object.assign(button.style,{position:'absolute',inset:'0',width:'100%',height:'100%',background:'transparent',border:'0',cursor:'pointer',zIndex:'3'});
                const label=document.createElement('span');label.textContent='Endre adresse';
                Object.assign(label.style,{position:'absolute',bottom:'10px',right:'10px',padding:'8px 12px',borderRadius:'6px',background:'#fff',color:'#18374c',boxShadow:'0 2px 12px #17365425'});
                button.appendChild(label);
                if(getComputedStyle(node).position==='static')node.style.position='relative';
                node.appendChild(button);fieldButtons.set(node,button);
            }
            button.hidden=!(admin&&canEdit&&editor);
        }
    }
    let layoutQueued=false;
    function reportStaffLayout() {
        if(layoutQueued)return;
        layoutQueued=true;
        requestAnimationFrame(()=>{
            layoutQueued=false;
            const anchors=[];
            if(admin&&canManageStaff) {
                for(const card of document.querySelectorAll('[data-exp-type="staff"][data-exp-id]')) {
                    const rect=card.getBoundingClientRect();
                    if(rect.width>0&&rect.height>0&&rect.bottom>0&&rect.top<innerHeight)
                        anchors.push({id:card.dataset.expId,x:rect.right-40,y:Math.max(rect.top+8,0)});
                }
                const section=document.querySelector('[data-exp-staff-section]');
                if(section) {
                    const rect=section.getBoundingClientRect();
                    if(rect.width&&rect.bottom>0&&rect.top<innerHeight)
                        anchors.push({id:'__new__',x:rect.right-40,y:Math.max(rect.top+8,0)});
                }
            }
            post('staff-layout',{anchors:anchors.slice(0,100)});
        });
    }
    addEventListener('scroll',reportStaffLayout,{passive:true,capture:true});
    addEventListener('resize',reportStaffLayout);
    window.displayAdminHeader=()=>{if(admin)post('displayAdminHeader');};
    document.addEventListener('keydown',event=>{
        if(admin&&['Enter',' '].includes(event.key)&&event.target instanceof Element
            &&event.target.matches('[data-exp-admin-header],[data-exp-logo]')){
            event.preventDefault();post('displayAdminHeader');
        }
    },true);
    const storageKey = 'exp-preview-scroll:'+config.channel;
    const createdKey = 'exp-preview-created:'+config.channel;
    function focusCreatedObject(id) {
        const card=[...document.querySelectorAll('[data-exp-type][data-exp-id]')]
            .find(node=>node.dataset.expId===id);
        if (!card) return false;
        card.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
        card.animate?.([{outline:'2px solid transparent'},{outline:'2px solid #477ca1'},{outline:'2px solid transparent'}],{duration:1800});
        return true;
    }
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
        if(editor?.owns(event.target))return;
        const logo=event.target.closest('[data-exp-admin-header],[data-exp-logo],header .company-logo,header a img');
        if(admin&&logo){event.preventDefault();event.stopImmediatePropagation();post('displayAdminHeader');return;}
        const servicesNav=event.target.closest('a[data-exp-service-catalogue],button[data-exp-service-catalogue],a[href],button');
        if(admin && page()==='services' && servicesNav
            && (servicesNav.matches('a[data-exp-service-catalogue],button[data-exp-service-catalogue],a[data-exp-page="services"],button[data-exp-page="services"]')
                || ((servicesNav.closest('header,nav,[data-exp-header]')) && servicesNav.textContent.trim().toLocaleLowerCase('nb-NO')==='tjenester'))) {
            if(editor&&!editor.canLeave()){event.preventDefault();event.stopImmediatePropagation();return;}
            event.preventDefault();event.stopImmediatePropagation();post('service-catalogue');return;
        }
        const gear=event.target.closest('[data-exp-staff-gear]');
        if(admin&&canManageStaff&&gear) {
            const person=gear.closest('[data-exp-type="staff"][data-exp-id]');
            if(person){event.preventDefault();event.stopImmediatePropagation();post('select',{objectType:'staff',id:person.dataset.expId});return;}
        }
        if(admin&&canEdit&&event.target.closest('[data-exp-company-settings]')) {
            event.preventDefault();event.stopImmediatePropagation();post('company-settings');return;
        }
        const promotion=event.target.closest('[data-exp-promotional-service]');
        if(admin&&promotion&&!readingObject){
            if(editor&&!editor.canLeave()){event.preventDefault();event.stopImmediatePropagation();return;}
            event.preventDefault();event.stopImmediatePropagation();
            post('select',{objectType:'promotional_service',id:'services-top'});return;
        }
        const field=event.target.closest('[data-exp-edit]');
        if(admin&&canEdit&&field&&editor){
            event.preventDefault();event.stopImmediatePropagation();editor.select(field);return;
        }
        const card = event.target.closest('[data-exp-type][data-exp-id]');
        if(admin&&card&&['staff','about','company_address'].includes(card.dataset.expType)&&!canEdit)return;
        const replaying = readingObject && card
            && card.dataset.expType === readingObject.dataset.expType
            && card.dataset.expId === readingObject.dataset.expId;
        if (admin && card && !replaying) {
            if(editor&&!editor.canLeave()){event.preventDefault();event.stopImmediatePropagation();return;}
            event.preventDefault(); event.stopImmediatePropagation();
            post('select',{objectType:card.dataset.expType,id:card.dataset.expId});
            return;
        }
        const anchor = event.target.closest('a[href]');
        if (!anchor) return;
        if(editor&&!editor.canLeave()){event.preventDefault();event.stopImmediatePropagation();return;}
        const url = link(anchor.href);
        if (!url || anchor.hasAttribute('download')) {
            event.preventDefault(); event.stopImmediatePropagation(); post('blocked'); return;
        }
        anchor.href = url.href;
        anchor.removeAttribute('target');
        anchor.removeAttribute('ping');
    },true);
    document.addEventListener('keydown',event=>{
        if(admin&&['Enter',' '].includes(event.key)&&event.target instanceof Element
            &&event.target.matches('[data-exp-promotional-service]')){
            event.preventDefault();post('select',{objectType:'promotional_service',id:'services-top'});
        }
    },true);
    document.addEventListener('auxclick', event => {
        event.preventDefault(); event.stopImmediatePropagation();
    },true);
    document.addEventListener('submit', event => {
        event.preventDefault(); event.stopImmediatePropagation(); post('blocked');
    },true);
    window.addEventListener('message', async event => {
        const m = event.data;
        if (event.source !== parent || event.origin !== config.portalOrigin || !m
            || m.scope !== 'salesman-exp-preview' || m.version !== 1 || m.channel !== config.channel) return;
        if (m.type === 'admin') {
            admin = m.enabled === true;canEdit=m.canEdit===true;
            canManageStaff=m.canManageStaff===true;
            staffToolsInParent=m.staffToolsInParent===true;
            if(!admin||!canEdit)editor?.cancel();
            syncFields();
            syncNotices();
            syncNewsStats();
            reportStaffLayout();
        }
        if(m.type==='notices'&&Array.isArray(m.services)){
            noticeServices=m.services.filter(s=>s&&typeof s.id==='string'&&s.id.length<=100
                &&['events','rental','membership','sales','reservation','reservations'].includes(s.module)).slice(0,5000);
            syncNotices();
        }
        if (m.type === 'read' && admin && ['news','events','rental','membership','sales','reservations'].includes(m.objectType)
            && typeof m.id === 'string' && m.id.length <= 100
            && (m.requestId===undefined || (typeof m.requestId==='string' && m.requestId.length<=100))) {
            newsStats = m.objectType === 'news' && Number.isSafeInteger(m.clicks) && m.clicks >= 0
                ? {id:m.id,clicks:m.clicks} : null;
            syncNewsStats();
            const card = Array.from(document.querySelectorAll('[data-exp-type][data-exp-id]'))
                .find(node => node.dataset.expType === m.objectType && node.dataset.expId === m.id);
            let success=false;
            try {
                if (card && (!editor || editor.canLeave())) {
                    if (m.objectType!=='news' && typeof window.ExpPreviewReadObject==='function') {
                        // The customer app owns the complete modal/route and
                        // confirms it opened; no parallel portal-rendered copy.
                        success = await window.ExpPreviewReadObject({type:m.objectType,id:m.id,card}) === true;
                    } else {
                        // Explicit read action avoids accidentally replaying a
                        // Buy/Book button. News retains its existing contract.
                        const action = m.objectType==='news' ? (card.querySelector('[data-exp-read]') || card.querySelector('a[href],button') || card)
                            : card.matches('[data-exp-read]') ? card : card.querySelector('[data-exp-read]');
                        if (action) {
                            readingObject=card;
                            try { action.click(); success=true; }
                            finally { readingObject=null; }
                        }
                    }
                }
            } catch { success=false; }
            if(m.requestId)post('read-result',{requestId:m.requestId,objectType:m.objectType,id:m.id,success});
        }
        if (typeof m.type==='string'&&m.type.startsWith('edit-')) editor?.receive(m);
        if (m.type === 'reload' && ready) {
            if(editor&&!editor.reload()){post('reload-deferred');return;}
            remember(); location.reload();
        }
        if (m.type === 'navigate' && ['home','services','about'].includes(m.page)) {
            if(editor&&!editor.canLeave()){post('blocked');return;}
            const objectId=typeof m.objectId==='string'&&m.objectId.length<=128?m.objectId:null;
            if(objectId && page()===m.page && focusCreatedObject(objectId)) return;
            const anchor = document.querySelector(`a[data-exp-nav="${m.page}"]`);
            const destination = anchor && link(anchor.href);
            if (destination) {
                if(objectId)try{sessionStorage.setItem(createdKey,JSON.stringify({id:objectId,page:m.page,expires:Date.now()+30000}));}catch{}
                location.assign(destination.href);
            }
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
        if(performance.now()-lastWheel>500)wheel=0;
        lastWheel=performance.now();
        const unit=event.deltaMode===1?16:event.deltaMode===2?innerHeight:1;
        wheel += Math.min(100,-event.deltaY*unit);
        if (wheel >= 28) { post('pull-top'); wheel=0; }
    },{passive:true});
    window.addEventListener('touchstart',event=>{
        touch = admin && scrollY <= 1 && event.touches.length === 1 ? event.touches[0].clientY : null;
    },{passive:true});
    window.addEventListener('touchmove',event=>{
        if (touch !== null && scrollY <= 1 && event.touches[0]?.clientY-touch>36) { post('pull-top'); touch=null; }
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
        syncFields();
        try {
            const created=JSON.parse(sessionStorage.getItem(createdKey)||'null');
            if(created?.page===page() && created.expires>Date.now()) {
                sessionStorage.removeItem(createdKey);
                requestAnimationFrame(()=>requestAnimationFrame(()=>focusCreatedObject(created.id)));
            }
        } catch {}
        if(document.body&&typeof MutationObserver!=='undefined'){
            let queued=false;
            new MutationObserver(()=>{
                if(queued)return;
                queued=true;
                requestAnimationFrame(()=>{queued=false;syncFields();syncNotices();reportStaffLayout();});
            }).observe(document.body,{childList:true,subtree:true});
        }
        if(header()&&typeof ResizeObserver!=='undefined')new ResizeObserver(()=>post('layout',headerLayout())).observe(header());
        post('ready',{trackingSuppressed:config.trackingSuppressed,writesBlocked:config.writesBlocked,objectRead:true,newsReadResult:true,...headerLayout()});
    },{once:true});
    setTimeout(()=>{ post('error',{message:'Preview-tillatelsen er utløpt. Koble til på nytt fra portalen.'}); },Math.max(0,config.expiresAt*1000-Date.now()));
})();
