/* Promotion uses the existing workspace and authenticated portal, never customer writes. */
(() => {
    'use strict';
    const root = document.getElementById('portal-website-preview');
    if (!root) return;
    const data = JSON.parse(document.getElementById('pwp-data').textContent);
    const labels = {events:'Arrangement',rental:'Utleie',membership:'Medlemskap',sales:'Salgsvarer',reservations:'Timebestilling'};
    const safeImage = value => {
        try { const url = new URL(value,location.origin); return ['https:','http:'].includes(url.protocol) && value ? url.href : ''; }
        catch { return ''; }
    };
    async function open() {
        const host = document.createElement('section');
        host.className = 'pwp-promotion is-loading';
        host.innerHTML = '<p class="pwp-promotion-intro">Velg tjenesten som skal vises øverst på Tjenester. Uten manuelt valg vises én tilfeldig tilgjengelig tjeneste. Resten av tjenestene vises som før.</p><div class="pwp-promotion-list" role="radiogroup" aria-label="Promotert tjeneste"></div><p class="pwp-promotion-error" role="alert"></p><p class="pwp-promotion-status" role="status" aria-live="polite"></p><footer class="pwp-promotion-actions"><button type="button" data-promotion-auto disabled>Velg automatisk</button><button type="button" data-promotion-save disabled>Lagre toppvisning</button></footer>';
        const list = host.querySelector('.pwp-promotion-list');
        const error = host.querySelector('[role=alert]');
        const status = host.querySelector('[role=status]');
        const save = host.querySelector('[data-promotion-save]');
        const auto = host.querySelector('[data-promotion-auto]');
        let state = null, selected = '', busy = false, alive = true;
        const changed = () => state && selected !== state.selected;
        if (!window.PortalWorkspace?.showTemporary(host,'Toppvisning på Tjenester',{
            beforeClose:()=>!busy && (!changed() || window.confirm('Forkaste endringen av toppvisning?')),
            onClose:()=>{alive=false;}
        })) return;
        const update = () => {
            host.querySelectorAll('input[name=promoted_service]').forEach(radio => {
                radio.checked = radio.value === selected;
                const label = radio.closest('label');
                label.classList.toggle('is-selected',radio.checked);
                label.querySelector('.pwp-promotion-current')?.remove();
                if (radio.value === state?.selected) {
                    const current = document.createElement('span');
                    current.className='pwp-promotion-current';current.textContent='Vises øverst';
                    label.lastElementChild.appendChild(current);
                }
                radio.disabled = busy;
            });
            save.disabled = busy || !changed();
            auto.disabled = busy || !state || selected === '';
        };
        try {
            const response = await fetch('/api/portal_promotion.php',{credentials:'same-origin',cache:'no-store'});
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.message || 'Tjenestene kunne ikke lastes.');
            if (!alive) return;
            state = result; selected = result.selected;
            if (!result.products.length) {
                list.innerHTML = '<p class="pwp-promotion-empty">Ingen offentlige tjenester er tilgjengelige. Opprett eller publiser en tjeneste først.</p>';
            }
            for (const product of result.products) {
                const label = document.createElement('label');
                label.className = 'pwp-promotion-option';
                const radio = document.createElement('input');
                radio.type = 'radio'; radio.name = 'promoted_service'; radio.value = product.id;
                radio.addEventListener('change',()=>{selected=product.id;status.textContent=product.promotion_phrase;update();});
                const src = safeImage(product.image_url);
                const picture = document.createElement(src ? 'img' : 'span');
                if (src) {picture.src=src;picture.alt='';picture.loading='lazy';}
                else {picture.className='pwp-promotion-placeholder';picture.textContent=labels[product.module] || 'Tjeneste';}
                const text = document.createElement('span');
                const title = document.createElement('strong'); title.textContent=product.name;
                const detail = document.createElement('small');
                detail.textContent=[labels[product.module],product.promotion_phrase].filter(Boolean).join(' · ');
                text.append(title,detail);
                label.append(radio,picture,text);list.append(label);
            }
            status.textContent = selected ? 'Én valgt tjeneste vises øverst. Velg automatisk for å fjerne det manuelle valget.' : 'Én tilfeldig tilgjengelig tjeneste vises ved hver innlasting.';
            update();
        } catch (e) {if(alive)error.textContent=e.message;}
        finally {if(alive)host.classList.remove('is-loading');}
        auto.addEventListener('click',()=>{selected='';status.textContent='Tilfeldig toppvisning aktiveres når du lagrer.';update();});
        save.addEventListener('click',async()=>{
            if (busy || !changed()) return;
            busy=true;error.textContent='';status.textContent='Lagrer toppvisningen …';update();
            try {
                const response = await fetch('/api/portal_promotion.php',{
                    method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
                    body:JSON.stringify({id:selected,version:state.version,csrf_token:data.payment_csrf})
                });
                const result = await response.json();
                if (!response.ok || !result.success) throw new Error(result.message || 'Toppvisningen kunne ikke lagres.');
                state=result;selected=result.selected;
                status.textContent=result.changed ? 'Toppvisningen er lagret.' : 'Ingen endringer.';
                // The preview controller reloads on X-Portal-Changed after commit.
                if (result.changed) document.dispatchEvent(new CustomEvent('portal:promotion-changed'));
            } catch(e) {error.textContent=e.message;status.textContent='Endringen er ikke bekreftet lagret.';}
            finally {busy=false;update();}
        });
    }
    document.addEventListener('click',event=>{
        if(event.target instanceof Element && event.target.closest('[data-pwp-promotion]')) {
            event.preventDefault();open();
        }
    });
    window.PortalPromotion = {open};
})();
