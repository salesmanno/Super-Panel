/* Keep the already-rendered portal alive beneath the branded login animation. */
(() => {
    'use strict';
    // A later company switch must replace the wrapper, not create nested portals.
    if (window.parent !== window) {
        try {
            if (window.parent.location.origin === location.origin) window.parent.location.replace(location.href);
        } catch { /* Do not navigate an unrelated embedding origin. */ }
        return;
    }
    const animation = document.getElementById('company-loading-animation');
    if (!animation) return;
    const status = document.getElementById('company-render-status');
    const fallback = document.getElementById('company-render-fallback');
    const frame = document.createElement('iframe');
    frame.id = 'company-render-frame';
    frame.title = 'Bedriftsportal';
    frame.inert = true;
    frame.setAttribute('aria-hidden', 'true');
    Object.assign(frame.style, {
        position:'fixed', inset:'0', width:'100%', height:'100%', border:'0',
        opacity:'0', pointerEvents:'none', background:'transparent'
    });
    let settled = false, shown = false, failed = false;
    const timeout = setTimeout(() => {
        if (shown) return;
        status.textContent = 'Innlastingen tar lengre tid enn forventet. Du kan åpne i legacy.';
        fallback.hidden = false;
    }, 35000);
    function reveal() {
        if (shown || !settled || !window.portalPreloadFinished) return;
        shown = true;
        clearTimeout(timeout);
        const progress = document.querySelector('.progress-bar-fill');
        if (progress) progress.style.width = '100%';
        animation.hidden = true;
        frame.inert = false;
        frame.removeAttribute('aria-hidden');
        frame.style.opacity = '1';
        frame.style.pointerEvents = 'auto';
        document.body.style.display = 'block';
        document.title = frame.contentDocument?.title || 'Bedriftsportal';
        // No navigation: the same dashboard and customer DOM remain alive.
        history.replaceState(null, '', '/pages/company_dashboard.php');
    }
    window.addEventListener('portal:preload-finished', reveal);
    window.addEventListener('message', event => {
        if (event.origin !== location.origin || event.source !== frame.contentWindow
            || event.data?.scope !== 'salesman-login-render' || event.data.version !== 1
            || !['ready','error'].includes(event.data.state)) return;
        settled = true;
        failed = event.data.state === 'error';
        if (failed) fallback.hidden = false;
        status.textContent = failed ? 'Viser tilkoblingsstatus …' : 'Nettsiden er klar …';
        reveal();
    });
    frame.addEventListener('load', () => {
        try {
            // Logout, expired sessions and company changes leave this wrapper.
            const url = new URL(frame.contentWindow.location.href);
            if (url.origin === location.origin && url.pathname !== '/pages/company_dashboard.php') {
                location.replace(url.href);
            }
        } catch { /* Never follow an unknown cross-origin destination. */ }
    });
    frame.src = '/pages/company_dashboard.php';
    document.body.appendChild(frame);
})();
