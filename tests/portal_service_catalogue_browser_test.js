#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const chromiumFixture = require('./chromium_fixture.js');

const root = path.resolve(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-service-catalogue-'));
const fixture = path.join(temp, 'catalogue.html');
const fileUrl = file => pathToFileURL(path.resolve(root, file)).href;

const items = [
    {id:'event-older-id',source_id:701,module:'events',name:'Fjordkveld',visible:true,status:'Synlig',can_show:true,blocked_reason:'',created_at:'2023-05-01T10:00:00Z',version:1},
    {id:'event-newer-id',source_id:702,module:'events',name:'Vårsamling',visible:true,status:'Synlig',can_show:true,blocked_reason:'',created_at:'2025-04-02T10:00:00Z',version:4},
    {id:'event-expired-id',source_id:703,module:'events',name:'Sommermarked',visible:false,status:'Utløpt',can_show:false,blocked_reason:'',created_at:'2025-09-12T10:00:00Z',version:2},
    {id:'rental-stock-id',source_id:801,module:'rental',name:'Lyslenke',visible:false,status:'Utsolgt',can_show:false,blocked_reason:'',created_at:'2025-06-02T10:00:00Z',version:3},
    {id:'membership-hidden-id',source_id:901,module:'membership',name:'Støttemedlemskap',visible:false,status:'Skjult',can_show:true,blocked_reason:'',created_at:'2025-01-02T10:00:00Z',version:5},
    {id:'sales-live-blocked-id',source_id:1001,module:'sales',name:'Eldre katalogvare',visible:true,status:'Kan ikke vises',can_show:false,blocked_reason:'Katalogoppføring begrenset',created_at:'2024-02-12T10:00:00Z',version:7}
];

const bootstrap = `
(() => {
    const dialog = document.getElementById('pwp-dialog');
    const body = document.getElementById('pwp-dialog-body');
    let beforeClose = null;
    let onClose = null;
    window.PortalWorkspace = {
        showTemporary(element, title, options = {}) {
            if (dialog.open && !this.close()) return false;
            document.getElementById('pwp-dialog-title').textContent = title;
            beforeClose = options.beforeClose || null;
            onClose = options.onClose || null;
            body.replaceChildren(element);
            dialog.showModal();
            return true;
        },
        close(force = false) {
            if (!dialog.open) return true;
            if (!force && beforeClose && !beforeClose()) return false;
            dialog.close();
            body.replaceChildren();
            const cleanup = onClose;
            beforeClose = onClose = null;
            cleanup?.();
            return true;
        }
    };

    const copy = value => JSON.parse(JSON.stringify(value));
    const response = (value, status = 200) => new Response(JSON.stringify(value), {
        status, headers:{'Content-Type':'application/json'}
    });
    window.catalogueFixture = {
        items:copy(${JSON.stringify(items)}),
        calls:[],
        posts:[],
        gets:0,
        changedEvents:0,
        deferredGet:null
    };
    document.addEventListener('exp-preview:catalogue-refresh', () => window.catalogueFixture.changedEvents++);
    window.fetch = (url, options = {}) => {
        const call = {url:String(url), options, body:options.body ? JSON.parse(options.body) : null};
        window.catalogueFixture.calls.push(call);
        if (String(url) !== '/api/portal_service_catalogue.php') return Promise.resolve(response({success:false,message:'Unexpected URL'},404));
        if (!options.method || options.method === 'GET') {
            window.catalogueFixture.gets++;
            if (window.catalogueFixture.gets > 1) {
                return new Promise(resolve => { window.catalogueFixture.deferredGet = () => resolve(response({
                    success:true,items:copy(window.catalogueFixture.items),csrf_token:'csrf-refresh'
                })); });
            }
            return new Promise(resolve => setTimeout(() => resolve(response({
                success:true,items:copy(window.catalogueFixture.items),csrf_token:'csrf-initial'
            })),35));
        }
        return new Promise(resolve => window.catalogueFixture.posts.push({
            call,
            resolveSuccess(nextItems, changed = true) {
                window.catalogueFixture.items = copy(nextItems);
                resolve(response({success:true,items:copy(nextItems),csrf_token:'csrf-next',changed}));
            },
            resolveFailure(message = 'Konflikt ved lagring') {
                resolve(response({success:false,message},409));
            }
        }));
    };
})();
`;

const html = `<!doctype html>
<html lang="nb"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="${fileUrl('assets/portal-website-preview.css')}">
<link rel="stylesheet" href="${fileUrl('assets/portal-service-catalogue.css')}">
<style>body{margin:0} .pwp-dialog-shell{min-height:0}</style></head>
<body class="portal-wpreview">
<dialog id="pwp-dialog"><div class="pwp-dialog-shell">
<header class="pwp-dialog-head"><h1 id="pwp-dialog-title">Preview</h1>
<button id="pwp-dialog-close" type="button" aria-label="Lukk">Lukk</button></header>
<div id="pwp-dialog-body"></div>
</div></dialog>
<script>${bootstrap}</script>
<script src="${fileUrl('assets/portal-service-catalogue.js')}"></script>
</body></html>`;
fs.writeFileSync(fixture, html);

const checks = `(async () => {
    const assert = (condition, message) => { if (!condition) throw new Error(message); };
    const waitFor = async (test, message) => {
        for (let i = 0; i < 100; i++) {
            if (test()) return;
            await new Promise(resolve => setTimeout(resolve, 20));
        }
        throw new Error(message);
    };
    const rowFor = name => [...document.querySelectorAll('.psc-row')]
        .find(row => row.querySelector('h4')?.textContent === name);
    const fixture = window.catalogueFixture;

    assert(typeof window.PortalServiceCatalogue?.open === 'function', 'public open() API missing');
    assert(window.PortalServiceCatalogue.open() === true, 'catalogue did not open in shared workspace');
    await waitFor(() => document.querySelectorAll('.psc-row').length === 6, 'initial GET did not render all rows');
    assert(fixture.calls[0].options.credentials === 'same-origin', 'GET credentials must be same-origin');
    assert(fixture.calls[0].options.cache === 'no-store', 'GET must bypass cache');
    assert(fixture.calls[0].url === '/api/portal_service_catalogue.php', 'wrong catalogue endpoint');
    assert(document.querySelector('#pwp-dialog-title').textContent === 'Tjenester', 'shared dialog title missing');
    assert(!document.querySelector('.psc-heading h2'), 'nested Tjenester heading duplicates shared dialog title');
    assert(document.querySelector('.psc-group h3').textContent === 'Arrangementer', 'module grouping missing');
    const eventNames = [...document.querySelectorAll('.psc-group:first-child .psc-row h4')].map(node => node.textContent);
    assert(eventNames.join('|') === 'Sommermarked|Vårsamling|Fjordkveld', 'events are not newest-first');
    assert(rowFor('Vårsamling').classList.contains('is-visible'), 'visible row highlight missing');
    assert(getComputedStyle(rowFor('Vårsamling')).backgroundColor !== getComputedStyle(rowFor('Fjordkveld').nextElementSibling || rowFor('Sommermarked')).backgroundColor,
        'visible and non-visible rows should have distinct backgrounds');

    const expired = rowFor('Sommermarked');
    const expiredToggle = expired.querySelector('input[type=checkbox]');
    assert(expiredToggle.disabled, 'expired event can be enabled');
    assert(expired.querySelector('.psc-blocked').textContent.includes('utløpt'), 'expired event explanation missing');
    const stock = rowFor('Lyslenke');
    assert(stock.querySelector('input').disabled, 'out-of-stock product can be enabled');
    assert(stock.querySelector('.psc-blocked').textContent.includes('ikke på lager'), 'out-of-stock explanation missing');
    const blockedVisible = rowFor('Eldre katalogvare');
    assert(!blockedVisible.querySelector('input').disabled, 'blocked catalogue item must still be hideable');
    assert(blockedVisible.querySelector('.psc-blocked').textContent.includes('begrenset'), 'backend blocked reason missing');
    assert(!document.body.innerText.includes('sales-live-blocked-id'), 'record identifiers must not be rendered');
    assert(document.documentElement.scrollWidth <= innerWidth + 1, 'desktop page has horizontal overflow');
    assert(document.querySelector('#pwp-dialog-body').scrollWidth <= document.querySelector('#pwp-dialog-body').clientWidth + 1,
        'dialog body has horizontal overflow');
    assert(getComputedStyle(document.querySelector('.psc-catalogue')).overflowY === 'visible',
        'catalogue must not introduce an inner scroll owner');

    let row = blockedVisible;
    let toggle = row.querySelector('input');
    toggle.checked = false;
    toggle.dispatchEvent(new Event('change', {bubbles:true}));
    await waitFor(() => fixture.posts.length === 1, 'POST for visibility change was not sent');
    const firstPost = fixture.posts[0];
    assert(firstPost.call.options.method === 'POST', 'visibility change must POST');
    assert(firstPost.call.options.credentials === 'same-origin', 'POST credentials must be same-origin');
    assert(firstPost.call.options.cache === 'no-store', 'POST must be no-store');
    assert(firstPost.call.options.headers['Content-Type'] === 'application/json', 'POST JSON content type missing');
    assert(firstPost.call.body.id === 'sales-live-blocked-id' && firstPost.call.body.visible === false,
        'POST body must send row identifier and requested boolean');
    assert(firstPost.call.body.version === 7 && firstPost.call.body.csrf_token === 'csrf-initial',
        'POST body must include version and CSRF token');
    assert(window.PortalWorkspace.close() === false, 'workspace close must be guarded while save is pending');
    const concurrentToggle = rowFor('Vårsamling').querySelector('input');
    assert(!concurrentToggle.disabled, 'independent row should remain available while another saves');
    concurrentToggle.checked = false;
    concurrentToggle.dispatchEvent(new Event('change', {bubbles:true}));
    await waitFor(() => fixture.posts.length === 2, 'independent row did not start its own save');
    const secondPost = fixture.posts[1];
    assert(secondPost.call.body.id === 'event-newer-id', 'concurrent save targeted the wrong row');
    const changedItems = fixture.items.map(item => item.id === 'sales-live-blocked-id'
        ? {...item,visible:false,status:'Kan ikke vises',version:8} : item);
    firstPost.resolveSuccess(changedItems);
    await waitFor(() => fixture.changedEvents === 1 && document.querySelector('.psc-message').textContent.includes('oppdatert'),
        'confirmed POST did not refresh preview catalogue');
    assert(!rowFor('Eldre katalogvare').querySelector('input').checked, 'confirmed server state was not applied');
    secondPost.resolveFailure('Lagringen ble avvist');
    await waitFor(() => document.querySelector('.psc-error').textContent.includes('avvist'),
        'failed save error missing');
    assert(rowFor('Vårsamling').querySelector('input').checked, 'failed save must retain last confirmed visible state');
    assert(rowFor('Vårsamling').classList.contains('is-visible'), 'failed save must retain visible highlight');
    assert(fixture.changedEvents === 1, 'failed save must not signal a catalogue refresh');
    assert(document.documentElement.scrollWidth <= innerWidth + 1, 'post-save page has horizontal overflow');

    // Reversed responses must not overwrite another row with an old snapshot.
    const older = rowFor('Fjordkveld').querySelector('input');
    older.checked = false; older.dispatchEvent(new Event('change', {bubbles:true}));
    const member = rowFor('Støttemedlemskap').querySelector('input');
    member.checked = true; member.dispatchEvent(new Event('change', {bubbles:true}));
    await waitFor(() => fixture.posts.length === 4, 'second concurrent save pair missing');
    const base = fixture.items.map(item=>({...item}));
    fixture.posts[3].resolveSuccess(base.map(item=>item.id==='membership-hidden-id'
        ? {...item,visible:true,status:'Synlig'} : item));
    await waitFor(() => rowFor('Støttemedlemskap').querySelector('input').checked, 'member response not applied');
    fixture.posts[2].resolveSuccess(base.map(item=>item.id==='event-older-id'
        ? {...item,visible:false,status:'Skjult'} : item));
    await waitFor(() => !rowFor('Fjordkveld').querySelector('input').checked, 'event response not applied');
    assert(rowFor('Støttemedlemskap').querySelector('input').checked, 'late response overwrote another confirmed row');

    await waitFor(() => !document.querySelector('[data-refresh]').disabled, 'save queue did not settle');
    document.querySelector('[data-refresh]').click();
    await waitFor(() => fixture.gets === 2 && typeof fixture.deferredGet === 'function', 'refresh GET did not start');
    assert(window.PortalWorkspace.close(true), 'fixture force close failed');
    fixture.deferredGet();
    await new Promise(resolve => setTimeout(resolve, 80));
    assert(!document.querySelector('.psc-catalogue'), 'late GET rendered after workspace closed');
    window.PortalServiceCatalogue.open();
    await waitFor(() => fixture.gets === 3, 'reopen GET missing');
    fixture.deferredGet();
    await waitFor(() => document.querySelectorAll('.psc-row').length === 6, 'reopened list missing');
    return {passed:true,width:innerWidth,rows:6,contract:'GET + POST',actions:'success, failure, close guard, stale GET'};
})()`;

chromiumFixture(fixture, checks, [1280, 390], {outputDir:temp, height:900})
    .then(() => {
        console.log('Portal service catalogue Chromium fixture passed at 1280px and 390px.');
    })
    .catch(error => {
        console.error(error);
        console.error('Fixture retained at', temp);
        process.exitCode = 1;
    });
