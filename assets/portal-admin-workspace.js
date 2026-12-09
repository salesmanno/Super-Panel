/* One persistent module workspace over the real, unchanged customer frame. */
(() => {
    'use strict';
    if (!document.body.classList.contains('portal-expwebpreview')) return;
    const root = document.getElementById('portal-website-preview');
    const panel = document.getElementById('pwp-admin-workspace');
    const panes = document.getElementById('paw-panes');
    if (!root || !panel || !panes) return;
    const data = JSON.parse(document.getElementById('pwp-data').textContent);
    const modules = new Set(data.modules.map(module => module.module_key));
    if (modules.has('reservation')) modules.add('reservations');
    const titles = {membership:'Memberships',events:'Events',rental:'Rental',email:'E-post',economy:'Økonomi',
        company:'Bedrift og innstillinger',website:'Webside',sales:'Sales',reservations:'Services',staff:'Ansatte'};
    const cached = new Map();
    const scrollPositions = new Map();
    const creationSelectors = {
        membership:'[data-bs-target="#createPlanModal"]',
        events:'[data-event-create],a[href="#events-create"]',
        rental:'[onclick*="openRentalCreate"],[data-rental-create],a[href="#rental-create"]',
        sales:'#sales-new-product',
        reservations:'[data-bs-target="#createServiceModal"],[onclick*="openCreateServiceModal"]'
    };
    let active = null, sequence = 0, accessError = '';
    const allowed = key => ['company','staff','website'].includes(key) ? data.can_manage_company === true
        : key === 'email' ? modules.has('email') || modules.has('webmail') : modules.has(key);
    if (!allowed('company')) root.querySelector('#pwp-admin-links [data-pwp-open-setting="company"]')?.remove();
    function setIslandFaded(faded) {
        const island = root.querySelector('.pwp-island');
        if (island) {
            island.classList.toggle('is-faded', faded);
            island.inert = faded;
        }
        if (faded) {
            const menu = document.getElementById('pwp-create-menu');
            if (menu) menu.hidden = true;
            document.getElementById('pwp-new')?.setAttribute('aria-expanded', 'false');
        }
    }

    async function open(key, options = {}) {
        if (key === 'services') key = 'reservations';
        if (!Object.hasOwn(titles,key) || !allowed(key)) return false;
        if (window.PortalCreationWizard?.canLeave() === false) return false;
        const current = ++sequence;
        try {
            const response=await fetch('/api/portal_admin_access.php?module='+encodeURIComponent(key),
                {credentials:'same-origin',cache:'no-store'});
            const result=await response.json();
            if (!response.ok || !result.success) throw Error(result.message||'Du har ikke tilgang til denne modulen.');
        } catch(error) {
            if (current===sequence) {
                accessError = error.message;
                document.getElementById('pwp-errors').textContent=accessError;
            }
            return false;
        }
        if (current!==sequence) return false;
        const errors = document.getElementById('pwp-errors');
        if (accessError && errors.textContent === accessError) errors.textContent = '';
        accessError = '';
        if (!window.PortalWorkspace.canLeaveSettings() || !window.PortalWorkspace.close()) return false;
        if (active && cached.has(active) && !panel.hidden) {
            scrollPositions.set(active,cached.get(active).scrollTop);
        }
        window.PortalAdminHeader?.open();
        panel.hidden = false;
        setIslandFaded(true);
        panel.dataset.module = key;
        active = key;
        document.getElementById('paw-title').textContent = titles[key];
        root.querySelectorAll('[data-pwp-open-setting]').forEach(button =>
            button.setAttribute('aria-pressed',String(button.dataset.pwpOpenSetting === key)));
        let pane = cached.get(key);
        if (!pane) {
            pane = document.createElement('section');
            pane.className = 'paw-pane'; pane.dataset.module = key;
            pane.setAttribute('aria-label', titles[key]);
            panes.append(pane); cached.set(key,pane);
            if (key === 'staff') {
                pane.dataset.portalStaffHost='';
                await window.PortalStaff?.mount(pane);
            } else if (['company','website'].includes(key)) {
                // Settings retain their existing authorization, save handlers
                // and dirty checks. Other cached module panes stay mounted.
                await window.PortalWorkspace.settings(key,pane,{persistent:true});
                if (key === 'company' && data.can_manage_company && window.PortalStaff) {
                    const staff=document.createElement('section');
                    staff.dataset.portalStaffHost='';
                    staff.style.marginTop='28px';
                    pane.append(staff);
                    window.PortalStaff.mount(staff);
                }
            } else if (!window.PortalWorkspace.mountAdminModule(key,titles[key],pane)) {
                pane.textContent = 'Modulen er ikke tilgjengelig. Last siden på nytt eller kontroller modultilgangen.';
            }
            if (['membership','events','rental','sales','reservations'].includes(key)) {
                const toolbar=document.createElement('div');
                toolbar.className='paw-create-toolbar';
                const button=document.createElement('button');
                button.type='button'; button.className='btn btn-primary';
                button.textContent={membership:'Nytt medlemskap',events:'Nytt arrangement',rental:'Nytt utleieobjekt',sales:'Ny salgsvare',reservations:'Ny tjeneste'}[key];
                const host=document.createElement('div');
                host.className='paw-wizard-host'; host.hidden=true;
                button.addEventListener('click',()=>window.PortalCreationWizard?.open(key,host));
                toolbar.append(button);
                pane.prepend(toolbar,host);
            }
        }
        if (current !== sequence) return false;
        for (const [name,node] of cached) {
            node.hidden = name !== key;
            const surface = node.querySelector(':scope > .pwp-mounted-surface');
            surface?.classList.toggle('active', name === key);
            surface?.classList.toggle('show', name === key);
        }
        pane.scrollTop = scrollPositions.get(key) || 0;
        if (options.create) window.PortalCreationWizard?.open(key,pane.querySelector('.paw-wizard-host'));
        document.dispatchEvent(new CustomEvent('portal:admin-module',{detail:{module:key}}));
        if (window.matchMedia('(max-width: 700px)').matches) {
            const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
            requestAnimationFrame(() => {
                if (!panel.hidden) panel.scrollIntoView({block:'start',behavior});
            });
        }
        return true;
    }
    function collapse() {
        if (window.PortalCreationWizard?.canLeave() === false) return false;
        if (!window.PortalWorkspace.close()) return false;
        // Hiding is not discarding: module inputs, filters and list position stay.
        sequence++;
        if (active && cached.has(active) && !panel.hidden) scrollPositions.set(active,cached.get(active).scrollTop);
        panel.hidden = true;
        setIslandFaded(false);
        document.dispatchEvent(new CustomEvent('portal:admin-module-closed'));
        root.querySelectorAll('[data-pwp-open-setting]').forEach(button => button.setAttribute('aria-pressed','false'));
        root.querySelector('[data-pwp-open-setting="'+active+'"]')?.focus({preventScroll:true});
        window.PortalAdminHeader?.close();
        return true;
    }
    panel.querySelector('[data-paw-collapse]')?.addEventListener('click', collapse);
    panel.querySelector('[data-paw-preview]').addEventListener('click', () => {
        if (collapse()) window.PortalAdminHeader?.close();
    });
    window.PortalAdminWorkspace = {open,collapse,active:()=>active};
    // Generated module navigation may click its original hidden link. Intercept
    // at document capture so those links cannot reopen legacy creation forms.
    document.addEventListener('click',event=>{
        if (!(event.target instanceof Element)) return;
        for (const [key,selector] of Object.entries(creationSelectors)) {
            if (!event.target.closest(selector)) continue;
            event.preventDefault();event.stopImmediatePropagation();
            if (allowed(key)) open(key,{create:true});
            return;
        }
    },true);
    document.addEventListener('portal:wizard-created',event=>{
        window.PortalCreationWizard?.reset();
        if (!collapse()) return;
        document.dispatchEvent(new CustomEvent('portal:content-committed'));
        if (!event.detail.kiosk) {
            document.dispatchEvent(new CustomEvent('exp-preview:page',{detail:{page:'services',objectId:event.detail.id}}));
        }
    });
})();
