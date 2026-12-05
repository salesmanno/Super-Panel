/* The preview owns the presentation. Original forms retain their handlers and APIs. */
(() => {
    'use strict';
    if (!document.body.classList.contains('portal-wpreview')) return;
    const dialog = document.getElementById('pwp-dialog');
    if (!dialog) return;
    // iOS changes the visual viewport when its keyboard opens; 100vh alone
    // leaves the lower part of a fixed editor behind the keyboard.
    if (document.body.classList.contains('portal-expwebpreview') && window.visualViewport) {
        let viewportFrame = 0;
        const syncViewport = () => {
            cancelAnimationFrame(viewportFrame);
            viewportFrame = requestAnimationFrame(() => {
                document.documentElement.style.setProperty('--pwp-visible-height', `${window.visualViewport.height}px`);
                document.documentElement.style.setProperty('--pwp-visible-top', `${window.visualViewport.offsetTop}px`);
            });
        };
        window.visualViewport.addEventListener('resize', syncViewport, {passive:true});
        window.visualViewport.addEventListener('scroll', syncViewport, {passive:true});
        syncViewport();
    }
    const body = document.getElementById('pwp-dialog-body');
    let mounted = null, aboutMounted = null, aboutEditor = null, opener = null, beforeClose = null, afterClose = null;
    let transient = false;
    let settingRevision = 0;
    const restore = record => {
        if (!record) return;
        record.element.className = record.className;
        record.element.style.cssText = record.style;
        record.element.hidden = record.hidden;
        record.marker.replaceWith(record.element);
    };
    function mount(element, host) {
        const marker = document.createComment('preview surface home');
        const record = {element, marker, className:element.className, style:element.style.cssText, hidden:element.hidden};
        element.before(marker);
        host.appendChild(element);
        element.hidden = false;
        element.style.display = 'block';
        element.classList.add('pwp-mounted-surface', 'show', 'active');
        return record;
    }
    function close(force = false) {
        if (!dialog.open && !mounted) return true;
        if (!force && beforeClose && !beforeClose()) return false;
        beforeClose = null;
        const wasTransient = transient;
        transient = false;
        restore(mounted); mounted = null;
        const cleanup = afterClose; afterClose = null;
        dialog.close();
        body.replaceChildren();
        document.body.classList.remove('pwp-dialog-open');
        opener?.focus({preventScroll:true});
        cleanup?.();
        if (!wasTransient) document.dispatchEvent(new CustomEvent('portal:surface-closed'));
        return true;
    }
    function show(element, title, options = {}) {
        const previousTransient = transient;
        if (options.preserveContext === true) transient = true;
        if (!element || !close()) {
            if (options.preserveContext === true) transient = previousTransient;
            return false;
        }
        opener = document.activeElement;
        beforeClose = options.beforeClose || null;
        afterClose = options.onClose || null;
        transient = options.transient === true;
        document.getElementById('pwp-dialog-title').textContent = title;
        if (options.className === 'news-control-room') {
            mounted = mount(element, body);
            element.classList.add('news-control-room');
        } else {
            const wrapper = document.createElement('div');
            wrapper.className = options.className || '';
            body.appendChild(wrapper);
            mounted = mount(element, wrapper);
        }
        dialog.show(); // Non-blocking: the customer-side body remains usable.
        body.scrollTop = 0;
        document.body.classList.add('pwp-dialog-open');
        document.getElementById('pwp-dialog-close').focus({preventScroll:true});
        window.dispatchEvent(new Event('resize'));
        return true;
    }
    function showTemporary(element, title, options = {}) {
        const home = document.createElement('div');
        home.hidden = true; document.body.appendChild(home); home.appendChild(element);
        const opened = show(element, title, {...options,onClose:()=>{options.onClose?.();home.remove();}});
        if (!opened) home.remove();
        return opened;
    }
    function clearAbout() {
        aboutEditor?.destroy(); aboutEditor = null;
        settingRevision++;
        restore(aboutMounted); aboutMounted = null;
    }
    function adoptModals() {
        // Bootstrap portals must not be hidden by the legacy root or a mounted tab.
        document.querySelectorAll('#portal-legacy .modal').forEach(modal => {
            modal.classList.add('pwp-module-modal');
            document.body.appendChild(modal);
        });
    }
    function embedModal(modal) {
        const instance = window.bootstrap?.Modal?.getInstance(modal);
        if (!instance) return false;
        const originalHide = instance.hide;
        const originalRole = modal.getAttribute('role');
        const originalModal = modal.getAttribute('aria-modal');
        const originalHidden = modal.getAttribute('aria-hidden');
        const title = modal.querySelector('.modal-title,h2,h3,h4,h5')?.textContent.trim() || 'Tjeneste';
        let embedded = false;
        const opened = show(modal,title,{
            beforeClose:()=>{
                const event = new Event('hide.bs.modal',{bubbles:true,cancelable:true});
                modal.dispatchEvent(event);
                return !event.defaultPrevented;
            },
            onClose:()=>{
                embedded = false;
                instance.hide = originalHide;
                modal.classList.remove('pwp-embedded-modal');
                if (originalRole === null) modal.removeAttribute('role'); else modal.setAttribute('role',originalRole);
                if (originalModal === null) modal.removeAttribute('aria-modal'); else modal.setAttribute('aria-modal',originalModal);
                if (originalHidden === null) modal.removeAttribute('aria-hidden'); else modal.setAttribute('aria-hidden',originalHidden);
                delete dialog.dataset.pwpSourceModal;
                modal.dispatchEvent(new Event('hidden.bs.modal',{bubbles:true}));
            }
        });
        if (!opened) return false;
        embedded = true;
        modal.classList.add('pwp-embedded-modal');
        modal.setAttribute('role','group'); modal.removeAttribute('aria-modal'); modal.removeAttribute('aria-hidden');
        dialog.dataset.pwpSourceModal = modal.id;
        instance.hide = function () { return embedded ? close() : originalHide.call(this); };
        modal.dispatchEvent(new Event('shown.bs.modal',{bubbles:true}));
        return true;
    }
    // Reuse the real forms and modal events, but render one window with no Bootstrap backdrop.
    document.addEventListener('show.bs.modal',event=>{
        const modal=event.target;
        if (!(modal instanceof HTMLElement) || !modal.classList.contains('pwp-module-modal') || event.defaultPrevented) return;
        event.preventDefault();
        embedModal(modal);
    });
    function moduleButton(key) {
        const aliases = {reservations:'reservation', email:document.querySelector('[data-bs-target="#content-email"]')?'email':'webmail'};
        return document.querySelector(`[data-bs-target="#content-${key}"]`)
            || document.querySelector(`[data-bs-target="#content-${aliases[key] || key}"]`);
    }
    function activate(key) {
        const button = moduleButton(key);
        if (!button) return null;
        bootstrap.Tab.getOrCreateInstance(button).show();
        adoptModals();
        return document.querySelector(button.dataset.bsTarget);
    }
    function tabsFor(key) {
        const slug = key === 'reservations' ? 'reservation' : key === 'webmail' ? 'email' : key;
        return [...document.querySelectorAll(`#subtabs-${slug} .nav-link`)]
            .filter(link => !link.closest('[hidden]') && getComputedStyle(link).display !== 'none');
    }
    function moduleSurface(key, title, host) {
        const element = activate(key);
        if (!element) return false;
        if (host) {
            restore(aboutMounted);
            aboutMounted = mount(element, host);
        } else if (!show(element, title)) return false;
        const links = tabsFor(key);
        if (links.length) {
            const nav = document.createElement('nav');
            nav.className = 'pwp-surface-tabs';
            nav.setAttribute('aria-label', title);
            links.forEach(link => {
                const button = document.createElement('button');
                button.type = 'button';
                button.textContent = link.textContent.trim();
                button.addEventListener('click', () => {
                    link.click();
                    nav.querySelectorAll('button').forEach(other => other.setAttribute('aria-pressed', String(other === button)));
                });
                nav.appendChild(button);
            });
            (host || body).prepend(nav);
            nav.querySelector('button')?.click();
        }
        return true;
    }
    // Persistent header panes own their mounts; switching modules must not
    // restore the previous pane to the hidden legacy tree or reset its filters.
    function mountAdminModule(key, title, host) {
        const element = activate(key);
        if (!element) return false;
        const links = tabsFor(key).filter(link => key !== 'membership'
            || link.getAttribute('href') !== '#membership-benefits');
        mount(element, host);
        const nav = document.createElement('nav');
        nav.className = 'pwp-surface-tabs';
        nav.setAttribute('aria-label', title);
        let selected = null;
        const select = button => {
            if (!button) return;
            if (selected !== button) host.scrollTop = 0;
            selected = button;
            nav.querySelectorAll('button').forEach(other =>
                other.setAttribute('aria-pressed', String(other === button)));
            // Reveal the selected view inside its own navigation strip only;
            // scrollIntoView would also move the workspace or customer page.
            if (nav.clientWidth) {
                const target = button.getBoundingClientRect(), bounds = nav.getBoundingClientRect();
                if (target.left < bounds.left) nav.scrollLeft += target.left - bounds.left;
                else if (target.right > bounds.right) nav.scrollLeft += target.right - bounds.right;
            }
        };
        for (const link of links) {
            const button = document.createElement('button');
            button.type = 'button'; button.textContent = link.textContent.trim();
            button.setAttribute('aria-pressed','false');
            button.dataset.pwpSubtab = (link.getAttribute('href') || '').replace(/^#/,'');
            if (button.dataset.pwpSubtab) button.setAttribute('aria-controls',button.dataset.pwpSubtab);
            button.addEventListener('click', () => {
                link.click();
                select(button);
            });
            link.addEventListener('click', () => select(button));
            nav.append(button);
        }
        document.addEventListener('subtab-changed', event => {
            const detail = event.detail || {};
            const aliases = {reservation:'reservations',webmail:'email'};
            if ((aliases[detail.module] || detail.module) !== key) return;
            select([...nav.querySelectorAll('button')].find(button => button.dataset.pwpSubtab === detail.subtab));
        });
        if (links.length) {
            host.prepend(nav);
            const index = key === 'membership'
                ? Math.max(0, links.findIndex(link => link.getAttribute('href') === '#membership-members')) : 0;
            nav.children[index]?.click();
        }
        return true;
    }
    async function settings(key, host, options = {}) {
        const persistent = options.persistent === true;
        if (!persistent) clearAbout();
        const revision = settingRevision;
        host.replaceChildren();
        if (key === 'about' && window.PortalPreviewContent) {
            aboutEditor = window.PortalPreviewContent.mount(host);
            return;
        }
        if (key === 'access') {
            const description = document.createElement('p');
            description.textContent = 'Administrer bedriftens ansattknyttede brukere og delegerte modultilganger.';
            const button = document.createElement('button');
            button.type = 'button'; button.className = 'btn btn-primary';
            button.textContent = 'Administrer firmabrukere';
            button.addEventListener('click', () => {
                const modal = document.getElementById('company-users-modal');
                if (modal) bootstrap.Modal.getOrCreateInstance(modal).show();
            });
            host.append(description, button);
            return;
        }
        if (key === 'email' || key === 'economy') {
            if (!moduleSurface(key, key === 'email' ? 'E-post' : 'Økonomi', host)) host.textContent = 'Modulen er ikke tilgjengelig.';
            return;
        }
        const loading = document.createElement('p');
        loading.textContent = 'Henter bedriftsinnstillinger …';
        host.appendChild(loading);
        try {
            const response = await fetch('/api/load_ditt_nettsted_content.php', {credentials:'same-origin',cache:'no-store'});
            if (!persistent && revision !== settingRevision) return;
            if (response.status === 403) {
                loading.textContent = 'Du har ikke tilgang til disse bedriftsinnstillingene.';
                return;
            }
            if (!response.ok) throw new Error('Kunne ikke hente bedriftsinnstillinger. Prøv igjen.');
            const html = await response.text();
            if (!persistent && revision !== settingRevision) return;
            const originalHost = document.getElementById('firmaModalTabContent');
            originalHost.innerHTML = html;
            const target = {company:'firma-firmadata', staff:'firma-staff', website:'firma-webside', access:'firma-modules', about:'firma-about'}[key];
            const pane = originalHost.querySelector('#' + target);
            if (!pane) throw new Error('Denne innstillingen er ikke tilgjengelig.');
            host.replaceChildren();
            const record = mount(pane, host);
            if (!persistent) aboutMounted = record;
            if (key === 'website') {
                const editor = window.PortalWebsiteSettings?.mount(pane) || null;
                if (persistent) host.portalEditor = editor;
                else aboutEditor = editor;
            }
            // Do not retain a second set of forms/IDs from the settings response.
            if (persistent) originalHost.replaceChildren();
            document.dispatchEvent(new CustomEvent('portal:settings-mounted', {detail:{key}}));
        } catch (error) {
            if (!persistent && revision !== settingRevision) return;
            host.textContent = error.message;
            const retry = document.createElement('button');
            retry.type = 'button'; retry.textContent = 'Prøv igjen';
            retry.addEventListener('click', () => settings(key, host, options));
            host.appendChild(retry);
        }
    }
    document.getElementById('pwp-dialog-close').addEventListener('click', () => close());
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && dialog.open && !document.querySelector('.modal.show, .pwp-account[open]')) {
            event.preventDefault(); close();
        }
    });
    adoptModals();
    // Modules can load modals lazily. Keep them outside hidden navigation.
    new MutationObserver(adoptModals).observe(document.getElementById('portal-legacy'), {childList:true,subtree:true});
    window.PortalWorkspace = {show, showTemporary, close, activate, moduleSurface, mountAdminModule, settings, clearAbout, adoptModals,
        canLeaveSettings: () => !aboutEditor || aboutEditor.canClose()};
})();
