// Disposable DOM/API fixtures only; never authenticates or changes live data.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const browser=require('./chromium_fixture');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'portal-admin-workspace-'));
const header=execFileSync('php',['-r','$previewData=["experimental"=>true,"company"=>["name"=>"Testbedrift"]];$previewKeys=["membership","events","rental","email","economy","sales","reservations"];include "includes/portal_preview_control_room.php";'],{encoding:'utf8'});
const scripts=['portal-preview-control-room','portal-preview-workspace','portal-creation-wizard','portal-admin-workspace','portal-staff','portal-website-preview'];
const css=['portal-website-preview','portal-preview-settings','portal-admin-header','portal-admin-workspace','portal-creation-wizard'];
const keys=['membership','events','rental','email','economy','sales','reservations'];
const data={experimental:true,is_supervisor:true,can_manage_company:true,payment_csrf:'fixture',company:{name:'Testbedrift'},
    modules:keys.map(module_key=>({module_key})),news:[],products:[],errors:[]};
const bootstrapCss=process.env.BOOTSTRAP_TEST_CSS
    ? fs.readFileSync(process.env.BOOTSTRAP_TEST_CSS,'utf8')
    : execFileSync('curl',['--fail','--silent','--show-error','--max-time','30','https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css'],{encoding:'utf8'});
const actualSubtab=fs.readFileSync('pages/company_dashboard.php','utf8').match(/function showSubTabContent\(moduleSlug, targetId\) \{[\s\S]*?\n        \}/)?.[0];
if(!actualSubtab)throw Error('Actual subtab controller not found');
const html=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<style>body{margin:0}.tab-pane:not(.active){display:none}.fade:not(.show){opacity:0}
${bootstrapCss}
${fs.readFileSync('assets/dashboard-module-theme.css','utf8')}
${css.map(key=>fs.readFileSync('assets/'+key+'.css','utf8')).join('\n')}</style>
<body class="portal-wpreview portal-expwebpreview">
<section id="portal-website-preview">${header}
<iframe id="exp-preview-frame" srcdoc="<h1>Den faktiske kundesiden</h1><div style='height:2500px'></div>" style="position:fixed;inset:0;width:100%;height:100%;border:0"></iframe>
<header class="pwp-brand"><img id="pwp-logo" data-pwp-admin-open hidden><strong id="pwp-company-name"></strong></header>
<nav class="pwp-site-nav"><button data-pwp-page="home">Hjem</button><button data-pwp-page="services">Tjenester</button><button data-pwp-page="about">Om oss</button></nav>
<div id="pwp-content"></div><p id="pwp-errors"></p><footer class="pwp-footer"><span id="pwp-footer-company"></span><span id="pwp-contact"></span></footer>
<div class="pwp-island"><button data-pwp-mode="read">Se på</button><button data-pwp-mode="edit">Rediger</button><button id="pwp-new">Ny</button></div><div id="pwp-create-menu" hidden></div></section>
<dialog id="pwp-dialog"><div class="pwp-dialog-shell"><header class="pwp-dialog-head"><h2 id="pwp-dialog-title"></h2><button id="pwp-dialog-close">Lukk</button></header><div id="pwp-dialog-body"></div></div></dialog>
<div id="portal-legacy"><div id="toastContainer"></div>
${keys.map(key=>`<button data-bs-target="#content-${key}">${key}</button>
<section id="content-${key}" class="tab-pane fade"><input id="input-${key}" value="Original">${key==='membership'?['overview','members','benefits','renewals','cancelled'].map(view=>`<section id="membership-${view}" class="subtab-content" style="display:none"><div style="height:800px">${view}</div></section>`).join(''):`<div style="height:800px">${key} skjema</div>`}</section>
<nav id="subtabs-${key==='reservations'?'reservation':key}"><a class="nav-link" href="#${key}-overview">Oversikt</a><a class="nav-link" href="#${key==='membership'?'membership-members':key+'-details'}">Detaljer</a>${key==='membership'?'<a class="nav-link" href="#membership-benefits">Fordeler</a><a class="nav-link" href="#membership-renewals">Fornyelser</a><a class="nav-link" href="#membership-cancelled">Avsluttede medlemskap</a>':''}</nav>`).join('')}
</div><div id="firmaModalTabContent"></div>
<script id="pwp-data" type="application/json">${JSON.stringify(data)}</script>
<script>
window.errors=[];addEventListener('error',e=>errors.push(e.message));
window.bootstrap={Tab:{getOrCreateInstance(button){return {show(){
 document.querySelectorAll('#portal-legacy>.tab-pane,#paw-panes .tab-pane').forEach(node=>node.classList.remove('active','show'));
 const target=document.querySelector(button.dataset.bsTarget);target.classList.add('active','show');
}}}}};
window.staffRows=[{id:'s1',first_name:'Ada',last_name:'Eksempel',email:'ada@example.test',phone:'12345678',job_title:'Leder',department:'Drift',is_active:1,version:'version'}];
window.staffWrites=[];window.moduleWrites=[];window.denyAccess=false;
window.fetch=async(url,options={})=>{
 if(String(url).includes('portal_creation'))return{ok:true,json:async()=>({success:true,csrf_token:'fixture',options:{payment_methods:[],staff:[],rental_schemas:{},form_fields:[],sales:{tax_registered:false}}})};
 if(String(url).includes('portal_admin_access'))return{ok:!denyAccess,json:async()=>({success:!denyAccess,message:'Tilgang avslått'})};
 if(String(url).includes('portal_staff')){
  if(options.method==='POST'){
   const body=JSON.parse(options.body);staffWrites.push(body);
   if(body.action==='create')staffRows.push({...body.values,id:'new',is_active:1,version:'new-version'});
   else Object.assign(staffRows.find(row=>row.id===body.id),body.action==='deactivate'?{is_active:0}:body.values,{version:'updated'});
   return {ok:true,json:async()=>({success:true,changed:true,id:body.id||'new',staff:staffRows})};
  }
  return {ok:true,json:async()=>({success:true,staff:staffRows})};
 }
 if(String(url).includes('company_users')){
  if(options.method==='POST'){moduleWrites.push(JSON.parse(options.body));return{ok:true,json:async()=>({success:true})};}
  return{ok:true,json:async()=>({success:true,csrf_token:'modules-token',users:[{id:'u1',staff_id:'s1',username:'ada',is_active:true,modules:moduleWrites.length?['m1','m2']:['m1']}],modules:[{id:'m1',name:'Events'},{id:'m2',name:'Rental'}]})};
 }
 if(String(url).includes('load_ditt_nettsted_content'))return{ok:true,status:200,text:async()=>'<section id="firma-firmadata"><input id="company-input" value="Bedriften"></section><section id="firma-webside">Webside</section>'};
 return{ok:true,json:async()=>({success:true,...JSON.parse(document.getElementById('pwp-data').textContent)})};
};
window.confirm=()=>true;
${actualSubtab}
document.querySelectorAll('#portal-legacy .nav-link').forEach(link=>link.onclick=e=>{
 e.preventDefault();window.lastSubtab=link.getAttribute('href');
 if(link.closest('#subtabs-membership'))showSubTabContent('membership',link.hash.slice(1));
});
</script>${scripts.map(key=>'<script>'+fs.readFileSync('assets/'+key+'.js','utf8')+'</script>').join('')}`;
const fixture=path.join(dir,'index.html');fs.writeFileSync(fixture,html);
const checks=`(async()=>{
 const assert=(v,m)=>{if(!v)throw Error(m)},tick=()=>new Promise(r=>setTimeout(r,65));
 const click=s=>{const el=document.querySelector(s);assert(el,'Missing '+s);el.click();};
 const frame=document.getElementById('exp-preview-frame'),src=frame.srcdoc;
 frame.contentWindow.scrollTo(0,300);await tick();const scroll=frame.contentWindow.scrollY;
 assert(!document.querySelector('#pwp-admin-links [data-pwp-page]'),'Old content tabs remain in header');
 const keys=['membership','events','rental','email','economy','sales','reservations'];
 for(const key of keys)assert(document.querySelector('#pwp-admin-links [data-pwp-open-setting="'+key+'"]'),'Missing header '+key);
 assert(document.querySelector('[data-pwp-open-setting="sales"]').textContent==='Sales','Sales header label');
 assert(document.querySelector('[data-pwp-open-setting="reservations"]').textContent==='Services','Services header label');
 window.denyAccess=true;click('[data-pwp-open-setting="events"]');await tick();
 assert(document.getElementById('pwp-admin-workspace').hidden,'Server denial still opened workspace');
 window.denyAccess=false;
 click('[data-pwp-open-setting="membership"]');await tick();
 assert(document.getElementById('pwp-errors').textContent==='','Old access error remains after successful navigation');
 assert(lastSubtab==='#membership-members','Memberships should open member overview first');
 document.getElementById('input-membership').value='Unsubmitted member filter';
 const membership=document.querySelector('.paw-pane[data-module="membership"]');membership.scrollTop=120;
 for(const key of ['events','rental','email','economy','sales','reservations']){
  click('[data-pwp-open-setting="'+key+'"]');await tick();
  assert(document.querySelector('#pwp-control-room').classList.contains('is-open'),'Header closed at '+key);
  const pane=document.querySelector('.paw-pane[data-module="'+key+'"]');
  assert(!pane.hidden&&pane.querySelector('#content-'+key),'Wrong module content '+key);
  assert(getComputedStyle(pane.querySelector('#content-'+key)).opacity!=='0','Invisible cached module');
  assert(!document.querySelector('#pwp-dialog').open,'Module opened separate dialog');
  if(key==='reservations'||key==='email'){
   document.dispatchEvent(new CustomEvent('subtab-changed',{detail:{module:key==='reservations'?'reservation':'webmail',subtab:key+'-details'}}));
   assert(pane.querySelector('.pwp-surface-tabs [aria-pressed="true"]').dataset.pwpSubtab===key+'-details','Legacy module alias did not synchronize navigation');
  }
 }
 click('[data-pwp-open-setting="membership"]');await tick();
 assert(document.getElementById('input-membership').value==='Unsubmitted member filter','Membership input reset');
 assert(membership.scrollTop===120,'Membership scroll lost');
 assert(lastSubtab==='#reservations-overview','Reopening module reset its selected subtab');
 const memberNav=membership.querySelector('.pwp-surface-tabs');
 assert(!memberNav.querySelector('[data-pwp-subtab="membership-benefits"]'),
   'Membership benefits must not appear in expwebpreview navigation');
 showSubTabContent('membership','membership-benefits');
 assert(getComputedStyle(document.getElementById('membership-members')).display!=='none'
   &&getComputedStyle(document.getElementById('membership-benefits')).display==='none'
   &&localStorage.getItem('salesman_active_subtab_membership')==='membership-members',
   'Old programmatic benefits navigation must return to members, not a missing or hidden view');
 assert(getComputedStyle(memberNav).flexWrap==='nowrap','Subnavigation wraps into several rows above the content');
 if(innerWidth<=390)assert(memberNav.scrollWidth>memberNav.clientWidth,'Mobile overflow fixture does not exercise scrolling navigation');
 memberNav.querySelector('[data-pwp-subtab="membership-overview"]').click();await tick();
 assert(membership.scrollTop===0,'New subview starts at previous deep scroll position');
 assert(memberNav.querySelector('[aria-pressed="true"]').dataset.pwpSubtab==='membership-overview','Click did not select current subview');
 membership.scrollTop=150;
 showSubTabContent('membership','membership-cancelled');await tick();
 const selectedMemberView=memberNav.querySelector('[aria-pressed="true"]');
 assert(selectedMemberView.dataset.pwpSubtab==='membership-cancelled'&&membership.scrollTop===0,'Programmatic navigation does not synchronize view and scroll');
 assert(getComputedStyle(document.getElementById('membership-cancelled')).display!=='none'&&getComputedStyle(document.getElementById('membership-overview')).display==='none','Marked subview does not match actual visible content');
 const selectedBounds=selectedMemberView.getBoundingClientRect(),navBounds=memberNav.getBoundingClientRect();
 assert(selectedBounds.left>=navBounds.left-1&&selectedBounds.right<=navBounds.right+1,'Selected subview remains offscreen in horizontal navigation');
 membership.scrollTop=95;
 showSubTabContent('membership','membership-cancelled');
 assert(membership.scrollTop===95,'Refreshing same subview jumps to top');
 assert(memberNav.querySelectorAll('[aria-pressed="true"]').length===1,'Multiple active subviews');
 assert(selectedMemberView.getAttribute('aria-controls')==='membership-cancelled','Subview lacks matching control target');
 assert(selectedBounds.height>=44,'Subview controls are too small to tap');
 const workspaceActions=document.querySelectorAll('.paw-actions button');
 assert(workspaceActions.length===1&&workspaceActions[0].getBoundingClientRect().height>=44,'Duplicate or undersized workspace close actions');
 if(innerWidth<=380)assert(document.querySelector('.paw-heading').getBoundingClientRect().height<=70,'Single close action still forces an unnecessary second header row');
 click('[data-paw-preview]');assert(document.getElementById('pwp-admin-workspace').hidden,'Collapse failed');
 assert(!document.getElementById('pwp-control-room').classList.contains('is-open'),'Closing tab left header open');
 click('[data-pwp-open-setting="membership"]');await tick();
 assert(document.getElementById('input-membership').value==='Unsubmitted member filter','Collapse discarded input');
 const rect=document.querySelector('#pwp-admin-workspace').getBoundingClientRect();
 assert(rect.bottom<=innerHeight-8,'No preview remains available');
 assert(!document.querySelector('#pwp-admin-links [data-pwp-open-setting="company"]'),'Company settings still in admin header');
 assert(!document.querySelector('#pwp-admin-links [data-pwp-open-setting="website"]'),'Website still in admin header');
 await PortalAdminWorkspace.open('company');await tick();await tick();
 assert(document.querySelector('#portal-staff-list .portal-staff-gear'),'Missing staff gear');
 click('.portal-staff-gear');await tick();
 assert(document.querySelector('#pwp-dialog').open,'Staff editor did not open');
 assert(document.querySelector('#pwp-dialog input[name=first_name]').value==='Ada','Wrong staff selected');
 assert(document.querySelectorAll('.portal-staff-modules input').length===2,'Missing module controls');
 if(innerWidth<=600){
  for(const label of document.querySelectorAll('.portal-staff-modules label')){
   assert(label.getBoundingClientRect().height>=44,'Module row too small to tap');
   assert(label.scrollWidth<=label.clientWidth+1,'Module label overflows');
  }
 }
 document.querySelector('#pwp-dialog input[name=first_name]').value='Endret';
 document.querySelector('.portal-staff-form').requestSubmit();await tick();
 assert(staffWrites[0].id==='s1'&&staffWrites[0].values.first_name==='Endret','Wrong staff saved');
 const grant=document.querySelectorAll('.portal-staff-modules input')[1];grant.click();await tick();
 assert(grant.checked&&document.querySelector('.portal-staff-modules').nextElementSibling.textContent.includes('aktivert'),'Saved grant not verified and reflected in UI');
 assert(moduleWrites[0].user_id==='u1'&&moduleWrites[0].module_id==='m2','Wrong user/module grant');
 click('#pwp-dialog-close');await tick();
 click('[data-paw-preview]');
 assert(!document.querySelector('#pwp-control-room').classList.contains('is-open'),'Return failed');
 assert(frame===document.getElementById('exp-preview-frame')&&frame.srcdoc===src,'Customer frame replaced');
 assert(frame.contentWindow.scrollY===scroll,'Customer scroll changed');
 assert(getComputedStyle(document.querySelector('#portal-legacy')).display==='none','Exposed legacy');
 assert(document.documentElement.scrollWidth<=innerWidth+1,'Horizontal viewport overflow');
 assert(errors.length===0,errors.join(';'));
 // Real wizard + real unfolded workspace: a standalone wizard cannot reveal
 // stacked headers or collapsed flex heights in its actual mobile parent.
 for(const key of ['sales','reservations','events','membership','rental']){
  await PortalAdminWorkspace.open(key,{create:true});await tick();await tick();
  const wizard=document.querySelector('.pcw-root'),content=wizard?.querySelector('.pcw-content');
  assert(wizard&&content,'Real wizard missing: '+key);
  const foot=wizard.querySelector('.pcw-foot'),head=wizard.querySelector('.pcw-head');
  const box=content.getBoundingClientRect(),footBox=foot.getBoundingClientRect();
  assert(box.height>=64,'Wizard content collapsed: '+key+' '+box.height);
  assert(footBox.top>=0&&footBox.bottom<=innerHeight+1,'Wizard actions outside viewport: '+key+' '+footBox.bottom+'/'+innerHeight);
  assert(box.width<=innerWidth&&content.scrollWidth<=content.clientWidth+2,'Wizard horizontal overflow: '+key);
  if(innerWidth<=600)assert(head.getBoundingClientRect().height<120,'Wizard header crowds out form: '+key);
  if(innerWidth<=600){
   assert(getComputedStyle(document.querySelector('.paw-heading')).display==='none','Duplicate workspace heading remains above wizard');
   assert(box.top<200,'Too much chrome before first wizard field: '+box.top);
  }
  content.scrollTop=content.scrollHeight;
  assert(foot.getBoundingClientRect().bottom<=innerHeight+1,'Bottom scrolling loses actions: '+key);
  assert(PortalCreationWizard.reset()!==false,'Wizard reset failed');
 }
 const realWizard=window.PortalCreationWizard;
 let wizardKey=null,destination=null;
 window.PortalCreationWizard={open(key,host){assert(host.classList.contains('paw-wizard-host'),'Wizard host missing');wizardKey=key;},canLeave:()=>true,reset(){}};
 await PortalAdminWorkspace.open('sales',{create:true});
 assert(wizardKey==='sales','Sales creation did not use new wizard');
 document.addEventListener('exp-preview:page',event=>destination=event.detail);
 document.dispatchEvent(new CustomEvent('portal:wizard-created',{detail:{module:'sales',id:'new-online',kiosk:false}}));await tick();
 assert(document.getElementById('pwp-admin-workspace').hidden&&!document.getElementById('pwp-control-room').classList.contains('is-open'),'Success did not close tab/header');
 assert(destination.page==='services'&&destination.objectId==='new-online','Success did not route new object to Services');
 destination=null;await PortalAdminWorkspace.open('sales',{create:true});
 document.dispatchEvent(new CustomEvent('portal:wizard-created',{detail:{module:'sales',id:'new-kiosk',kiosk:true}}));await tick();
 assert(destination===null,'Kiosk creation navigated away');
  // Recheck the real wizard after the mocked completion path.
 window.PortalCreationWizard=realWizard;
 await PortalAdminWorkspace.open('sales',{create:true});await tick();await tick();
  assert(PortalCreationWizard.reset()!==false,'Final wizard reset failed');
  await PortalAdminWorkspace.open('membership');await tick();
 return {passed:true,width:innerWidth,modules:keys,staffWrites:staffWrites.length};
})()`;
(async()=>{
 await browser(fixture,checks,[1280,390,320],{height:Number(process.env.MOBILE_TEST_HEIGHT)||900});
 const restricted=path.join(dir,'restricted.html');
 fs.writeFileSync(restricted,html.replace(JSON.stringify(data),JSON.stringify({...data,is_supervisor:false,can_manage_company:false,modules:[{module_key:'events'}]})));
 await browser(restricted,`(async()=>{
  const assert=(v,m)=>{if(!v)throw Error(m)};
  assert(document.querySelector('[data-pwp-open-setting="events"]'),'Allowed module missing');
  for(const key of ['membership','email','rental','economy','company'])assert(!document.querySelector('#pwp-admin-links [data-pwp-open-setting="'+key+'"]'),'Unauthorized header '+key);
  assert(await PortalAdminWorkspace.open('membership')===false,'Unauthorized module opened directly');
  return{passed:true,width:innerWidth,restrictedAccess:true};
 })()`,[390],{outputDir:path.join(dir,'restricted')});
})().catch(error=>{console.error(error);process.exitCode=1;});
