const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

if (typeof WebSocket === 'undefined') {
    const child = spawnSync(process.execPath,['--experimental-websocket',__filename],{stdio:'inherit'});
    process.exit(child.status ?? 1);
}

const root = path.join(__dirname,'..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'events-pending-mobile-'));
function download(url) {
    const result = spawnSync('curl',['--fail','--silent','--show-error','--max-time','30',url],{encoding:'utf8',maxBuffer:2*1024*1024});
    assert.equal(result.status,0,result.stderr);
    return result.stdout;
}

const rendered = spawnSync('php',['-r','$_SESSION=["company_id"=>"fixture"]; $hasMembershipAccess=true; include $argv[1];',
    path.join(root,'modules/events_content.php')],{encoding:'utf8',maxBuffer:3*1024*1024});
assert.equal(rendered.status,0,rendered.stderr);
const registrationStart = rendered.stdout.indexOf('<!-- Event Registrations Approval Tab -->');
const registrationEnd = rendered.stdout.indexOf('<!-- Alle påmeldinger per arrangement -->',registrationStart);
assert.ok(registrationStart >= 0 && registrationEnd > registrationStart,'Real PHP pending-registration markup found');
const markup = rendered.stdout.slice(registrationStart,registrationEnd);
const functionStart = rendered.stdout.indexOf('async function loadPendingRegistrations()');
const functionEnd = rendered.stdout.indexOf('// Legacy functions for backward compatibility',functionStart);
assert.ok(functionStart >= 0 && functionEnd > functionStart,'Real PHP registration decision functions found');
const functions = rendered.stdout.slice(functionStart,functionEnd);
const escapeStart = rendered.stdout.indexOf('function eventImageAttribute(value)');
const escapeEnd = rendered.stdout.indexOf('async function loadEvents()',escapeStart);
assert.ok(escapeStart >= 0 && escapeEnd > escapeStart,'Real PHP escaping helper found');
const escapeHelper = rendered.stdout.slice(escapeStart,escapeEnd);

const bootstrapCss = process.env.BOOTSTRAP_TEST_CSS ? fs.readFileSync(process.env.BOOTSTRAP_TEST_CSS,'utf8') : download('https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css');
const themeCss = fs.readFileSync(path.join(root,'assets/dashboard-module-theme.css'),'utf8');
const eventsCss = fs.readFileSync(path.join(root,'assets/events-dashboard.css'),'utf8');
const previewCss = fs.readFileSync(path.join(root,'assets/portal-website-preview.css'),'utf8');
const workspaceJs = fs.readFileSync(path.join(root,'assets/portal-preview-workspace.js'),'utf8');
const bootstrapJs = process.env.BOOTSTRAP_TEST_BUNDLE ? fs.readFileSync(process.env.BOOTSTRAP_TEST_BUNDLE,'utf8') : download('https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js');
const fixtureScript = `
window.fixtureCalls=[];window.fixtureWrites=[];window.failNextDecision=false;window.testErrors=[];
window.addEventListener('error',event=>testErrors.push(event.message));
window.addEventListener('unhandledrejection',event=>testErrors.push(String(event.reason)));
window.toast={quickSuccess(){},quickError(){}};
window.formatNorskDato=()=>'21.06.2035 18:30';
window.loadAllRegistrations=()=>{};
window.fixtureRegistration={id:'reg-<safe>',event_id:'event-7',event_title:'Sommer & <Fest>',start_date:'2035-06-21',
 start_time:'18:30',first_name:'Fallback',entry_data:{first_name:'Ada <img src=x onerror=alert(1)>',last_name:'Nord',
 email:'ada@example.test',phone:'+47 900 11 222',address:'Bryggegata 8',city:'Bergen',
 dietary_note:'Vegetarisk; ingen nøtter',extra_object:{choice:'A&B'}},
 price_info:{display_price:'347,50',is_member:true,member_plan:'Årsmedlem'}};
window.fetch=async (url,options={})=>{
 fixtureCalls.push(String(url));
 if(String(url).includes('get_pending_registrations.php'))return {ok:true,json:async()=>({success:true,registrations:[fixtureRegistration]})};
 const payload=JSON.parse(options.body);fixtureWrites.push({url:String(url),payload});
 if(failNextDecision){failNextDecision=false;return {ok:true,json:async()=>({success:false,message:'Midlertidig feil'})};}
 return {ok:true,json:async()=>({success:true,ticket_price:347.5})};
};
${functions}
${escapeHelper}
window.loadPendingRegistrations=loadPendingRegistrations;
`;
const checks = `(async()=>{
 const check=(v,m)=>{if(!v)throw new Error(m)};
 const wait=()=>new Promise(resolve=>setTimeout(resolve,35));
 await loadPendingRegistrations();await wait();
 const row=document.querySelector('#pending-registrations-list tr[data-registration-id]');
 check(row,'Pending row rendered from synthetic API response');
 check(row.textContent.includes('Ada <img src=x onerror=alert(1)>')&&row.textContent.includes('Sommer & <Fest>')
  &&row.textContent.includes('347,50')&&row.textContent.includes('Bergen'),'Customer, event and quoted price remain visible and intact');
 check(!row.querySelector('img'),'Untrusted registration content is text, never executable markup');
 check(row.querySelector('[data-registration-action="approve"]')&&row.querySelector('[data-registration-action="reject"]'),
  'Both decisions are immediately available');
 const more=row.querySelector('details');check(more&&more.textContent.includes('Vegetarisk; ingen nøtter')
  &&more.textContent.includes('extra object'),'All custom registration values remain available in optional details');
 check(document.documentElement.scrollWidth<=innerWidth+1,'No horizontal page overflow at '+innerWidth);
 const bounds=row.getBoundingClientRect();
 check(bounds.width>200&&bounds.height>80&&document.getElementById('pwp-dialog').contains(row),'Registration card must be visibly mounted in shared preview window');
 check(bounds.left>=0&&bounds.right<=innerWidth+1,'Registration card fits viewport at '+innerWidth);
 check(row.scrollWidth<=row.clientWidth+1,'Registration content has no internal horizontal scrolling at '+innerWidth);
 for(const selector of ['[data-label="Kunde"]','[data-label="Arrangement"]','[data-label="Pris"]',
  '[data-registration-action="approve"]','[data-registration-action="reject"]']){
  const rect=row.querySelector(selector).getBoundingClientRect();
  check(rect.left>=bounds.left-1&&rect.right<=bounds.right+1,'Visible decision data fits card: '+selector);
 }
 const approve=row.querySelector('[data-registration-action="approve"]');
 check(getComputedStyle(row.querySelector('.events-registration-actions')).display==='grid'&&approve.getBoundingClientRect().height>=44,'Decision controls retain usable grid layout and touch height');
 approve.click();
 check(!row.querySelector('.events-registration-decision').hidden,'Approval asks inline before submitting');
 const reason=row.querySelector('[data-approval-reason]');reason.value='Kapasitet bekreftet';
 const scroller=document.getElementById('pwp-dialog-body');scroller.scrollTop=scroller.scrollHeight;await wait();
 const confirmBounds=row.querySelector('[data-registration-action="confirm"]').getBoundingClientRect();
 check(confirmBounds.height>=44&&confirmBounds.top>=0&&confirmBounds.bottom<=innerHeight+1,'Inline confirmation must be reachable inside short shared modal');
 failNextDecision=true;row.querySelector('[data-registration-action="confirm"]').click();await wait();
 check(reason.value==='Kapasitet bekreftet'&&row.querySelector('.events-registration-error').textContent.includes('Midlertidig feil'),
  'Failed approval keeps optional reason and recoverable inline error');
 row.querySelector('[data-registration-action="confirm"]').click();await wait();
 const approval=fixtureWrites.at(-1);
 check(approval.url.endsWith('/api/approve_registration.php')&&approval.payload.registration_id==='reg-<safe>'
  &&approval.payload.approval_reason==='Kapasitet bekreftet','Approval preserves exact endpoint and payload contract');
 await loadPendingRegistrations();await wait();
 const freshRow=document.querySelector('#pending-registrations-list tr[data-registration-id]');
 freshRow.querySelector('[data-registration-action="reject"]').click();
 freshRow.querySelector('.events-registration-decision-fields input[type="checkbox"]').click();
 failNextDecision=true;freshRow.querySelector('[data-registration-action="confirm"]').click();await wait();
 check(freshRow.querySelector('.events-registration-decision-fields input:checked')
  &&freshRow.querySelector('.events-registration-error').textContent.includes('Midlertidig feil'),
  'Failed rejection retains selected existing reason and inline error');
 freshRow.querySelector('[data-registration-action="confirm"]').click();await wait();
 const rejection=fixtureWrites.at(-1);
 check(rejection.url.endsWith('/api/reject_registration.php')
  &&rejection.payload.registration_id==='reg-<safe>'
  &&rejection.payload.rejection_reason==='Påmeldingen inneholder mangler',
  'Rejection preserves exact endpoint and reason payload contract');
 check(fixtureCalls.every(url=>url.startsWith('/api/get_pending_registrations.php')
  ||url.startsWith('/api/approve_registration.php')||url.startsWith('/api/reject_registration.php')),
  'Fixture makes only synthetic registration API calls');
 check(!testErrors.length,'No browser errors: '+testErrors.join('; '));
 await loadPendingRegistrations();await wait();
 document.getElementById('pwp-dialog-body').scrollTop=0;
 return {passed:true,width:innerWidth};
})()`;
const html = '<!doctype html><html lang="nb"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<style>'+bootstrapCss+'\n'+themeCss+'\n'+eventsCss+'\n'+previewCss+'</style><script>'+bootstrapJs+
    '</script><script>'+fixtureScript+'</script><body class="portal-wpreview portal-expwebpreview dashboard-module-theme">'+
    '<dialog id="pwp-dialog"><div class="pwp-dialog-shell"><header class="pwp-dialog-head"><h2 id="pwp-dialog-title"></h2><button id="pwp-dialog-close">×</button></header><div id="pwp-dialog-body"></div></div></dialog>'+
    '<div id="portal-legacy"><div id="events-module"><input type="hidden" id="rejection-registration-id">'+markup+'</div></div></div><script>'+workspaceJs+
    ';PortalWorkspace.show(document.getElementById("events-registrations"),"Ventende påmeldinger");</script></body></html>';
const fixture = path.join(dir,'pending.html');
fs.writeFileSync(fixture,html);
require('./chromium_fixture')(fixture,checks,[320,390,1280],{height:460})
    .catch(error=>{console.error(error);process.exitCode=1;});
