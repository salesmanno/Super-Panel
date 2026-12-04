// Actual membership markup/functions and shared preview window; no customer DB.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const browser=require('./chromium_fixture');
const source=fs.readFileSync('modules/membership_content.php','utf8');
const extract=name=>{
 const match=source.match(new RegExp('(?:async )?function '+name+'\\([^]*?\\n\\}'));
 if(!match)throw Error('Missing membership function '+name);return match[0];
};
const hook=source.match(/document\.addEventListener\('subtab-changed', event => \{[\s\S]*?\n\}\);/)[0];
const lookupKey=source.match(/document\.getElementById\('mb-lookup-input'\)\?\.addEventListener\('keydown', e => \{[\s\S]*?\n\}\);/)[0];
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'membership-admin-flows-')),fixture=path.join(dir,'index.html');
const markup=source.replace(/<\?php[\s\S]*?\?>/g,'');
const inlineStyles=[...source.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m=>m[1]).join('\n');
fs.writeFileSync(fixture,`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<style>${fs.readFileSync(process.env.BOOTSTRAP_TEST_CSS,'utf8')}${inlineStyles}
${['dashboard-module-theme','portal-website-preview'].map(n=>fs.readFileSync('assets/'+n+'.css','utf8')).join('\n')}
body{margin:0;padding:10px}#portal-legacy{display:none}</style>
<body class="portal-wpreview portal-expwebpreview dashboard-module-theme">
<main id="membership-test"></main><div id="portal-legacy"></div>
<dialog id="pwp-dialog"><div class="pwp-dialog-shell"><header class="pwp-dialog-head"><h2 id="pwp-dialog-title"></h2><button id="pwp-dialog-close">×</button></header><div id="pwp-dialog-body"></div></div></dialog>
<script>
const parsed=new DOMParser().parseFromString(${JSON.stringify(markup).replace(/</g,'\\u003c')},'text/html');
for(const id of ['membership-renewals','membership-cancelled','createMemberModal']){
 const node=parsed.getElementById(id);node.querySelectorAll('script').forEach(s=>s.remove());
 document.getElementById(id==='createMemberModal'?'portal-legacy':'membership-test').appendChild(node);
}
window.errors=[];addEventListener('error',e=>errors.push(e.message));
window.alerts=[];window.alert=m=>alerts.push(m);
window.toasts=[];window.toast={quickWarning:(...a)=>toasts.push(a),loading:()=>1,success:(...a)=>toasts.push(a),error:(...a)=>toasts.push(a)};
window.membershipPlans=[{id:'plan-1',price:100}];window.memberLoads=0;async function loadMembers(){memberLoads++}
function mbLoadRenewalStats(){}
function escapeH(value){const el=document.createElement('div');el.textContent=String(value??'');return el.innerHTML}
window.mbRenewalPage=1;window.mbRenewalTotalPages=1;
const mbRenewalStatusColors={completed:'#d4edda',pending:'#fff3cd'};
window.renewalChanges=[];function mbSaveField(...values){renewalChanges.push(values)}
function mbUpdateRenewalStatus(){}function mbToggleKontrollert(){}
window.lookupCalls=0;function mbLookupRenewal(){lookupCalls++}
window.createCalls=[];window.reactivateCalls=[];window.failCreate=true;window.failReactivate=true;window.failList=false;
window.cancelled=[{member_id:'member-1',first_name:'<img src=x onerror=window.injected=1>',last_name:'Test',
 email:'lang.kundeadresse@example.test',membership_type:'Årsmedlemskap',cancellation_reasoning:'<script>window.injected=1<\\/script>'}];
window.fetch=async(url,options={})=>{
 if(url.includes('get_membership_renewals.php'))return{ok:true,json:async()=>({success:true,total:21,per_page:10,rows:[
  {id:'renewal-1',membership_member_id:'member-1',member_name:'Test Medlem',plan_name:'Årsmedlemskap',
   amount:250,renewal_status:'completed',payment_status:'paid',expiration_date:'2027-03-01',kontrollert:1,order_id:'ORDER-1',created_at:'2026-03-01'}
 ]})};
 if(url.includes('create_member.php')){
  createCalls.push(JSON.parse(options.body));await new Promise(r=>window.releaseCreate=r);
  return{ok:!failCreate,json:async()=>({success:!failCreate,already_member:!failCreate,message:failCreate?'Prøv igjen':'Eksisterende kunde ble brukt'})};
 }
 if(url.includes('cancel_member.php')){
  reactivateCalls.push(JSON.parse(options.body));await new Promise(r=>window.releaseReactivate=r);
  if(!failReactivate)cancelled=[];
  return{ok:!failReactivate,json:async()=>({success:!failReactivate,message:'Kunne ikke lagre gjenaktivering'})};
 }
 if(url.includes('get_members.php'))return{ok:!failList,json:async()=>({success:!failList,members:cancelled,message:'Listen kunne ikke lastes'})};
 throw Error('Unexpected fixture request '+url);
};
${['submitMember','loadCancelledMembers','reactivateMember','mbLoadRenewalList'].map(extract).join('\n')}${hook}${lookupKey}
</script><script>${fs.readFileSync(process.env.BOOTSTRAP_TEST_BUNDLE,'utf8')}</script>
<script>${fs.readFileSync('assets/portal-preview-workspace.js','utf8')}</script>`);
const checks=`(async()=>{
 const assert=(v,m)=>{if(!v)throw Error(m)},wait=()=>new Promise(r=>setTimeout(r,70));
 const renewals=document.getElementById('membership-renewals');renewals.style.display='block';
 await mbLoadRenewalList(1);
 assert(document.getElementById('mb-renewal-list-body').textContent.includes('250,00')&&document.getElementById('mb-renewal-list-body').textContent.includes('01.03.2026'),'Renewal amount/date not formatted in Norwegian');
 assert(document.querySelector('#mb-renewal-list-body select').selectedOptions[0].textContent==='Gjennomført','Renewal status still exposes internal value');
 await wait();
 const enter=new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});
 document.getElementById('mb-lookup-input').dispatchEvent(enter);
 assert(lookupCalls===1&&enter.defaultPrevented,'Enter triggered duplicate membership lookups');
 assert(document.documentElement.scrollWidth<=innerWidth+1,'Renewal summary overflows mobile');
 if(innerWidth<=760){
  assert(getComputedStyle(document.querySelector('.membership-renewal-stats')).display==='grid','Statistics still use a fixed side column');
  assert(document.getElementById('mb-lookup-input').clientWidth>innerWidth/2,'Renewal lookup squeezed by statistics');
  const row=document.querySelector('#mb-renewal-list-body tr');
  assert(row.clientWidth>200&&row.querySelectorAll('[data-label]').length===8,'Renewal data/controls missing from visible mobile row');
  assert(renewals.scrollWidth<=renewals.clientWidth+1,'Renewal table still requires page-wide scrolling');
  for(const control of row.querySelectorAll('select,input'))assert(control.getBoundingClientRect().width<=row.clientWidth,'Renewal control is wider than its card');
 }
 const expiry=document.querySelector('#mb-renewal-list-body input[type=date]');
 expiry.value='2028-03-01';expiry.dispatchEvent(new Event('change',{bubbles:true}));
 assert(renewalChanges[0][0]==='member-1'&&renewalChanges[0][1]==='paid'&&renewalChanges[0][2]==='2028-03-01','Expiry edit lost selected member/payment binding');
 assert(!document.getElementById('mb-renewal-next').disabled,'Renewal pagination lost next page');
 renewals.style.display='none';document.getElementById('membership-cancelled').style.display='block';
 document.dispatchEvent(new CustomEvent('subtab-changed',{detail:{module:'membership',subtab:'membership-cancelled'}}));await wait();
 const tbody=document.getElementById('cancelled-members-tbody');
 assert(tbody.textContent.includes('Årsmedlemskap'),'Shared navigation did not load cancelled members');
 assert(!tbody.querySelector('img,script')&&!window.injected,'Cancelled customer data rendered as code');
 const reactivate=tbody.querySelector('button');
 if(innerWidth<=760)assert(reactivate.getBoundingClientRect().height>=44,'Reactivation target too small');
 reactivate.click();reactivate.click();await wait();
 assert(reactivateCalls.length===1&&reactivate.disabled,'Reactivation submitted twice');
 releaseReactivate();await wait();
 assert(!reactivate.disabled&&reactivate.textContent==='Reaktiver'&&alerts.at(-1).includes('Kunne ikke lagre'),'Failed reactivation cannot be retried');
 failReactivate=false;reactivate.click();await wait();releaseReactivate();await wait();
 assert(reactivateCalls[1].member_id==='member-1'&&reactivateCalls[1].reactivate===true,'Wrong reactivation target');
 assert(!tbody.querySelector('button')&&memberLoads===1,'Successful reactivation did not refresh both lists');
 failList=true;await loadCancelledMembers();
 assert(tbody.querySelector('[role="alert"]').textContent.includes('Listen kunne ikke lastes'),'Load failure silently shown as empty list');
 document.getElementById('membership-cancelled').style.display='none';
 const modal=document.getElementById('createMemberModal');bootstrap.Modal.getOrCreateInstance(modal).show();await wait();
 assert(document.getElementById('pwp-dialog').contains(modal),'Manual enrollment not tested in shared preview window');
 const form=document.getElementById('create-member-form'),button=document.getElementById('submit-member-btn');
 const dialogBody=document.getElementById('pwp-dialog-body');
 dialogBody.scrollTop=dialogBody.scrollHeight;await wait();
 const action=button.getBoundingClientRect();
 assert(action.top>=0&&action.bottom<=innerHeight+1,'Manual enrollment save action is unreachable');
 assert(form.querySelector('textarea[name=notes]').getBoundingClientRect().bottom<=modal.querySelector('.modal-footer').getBoundingClientRect().top+2,'Enrollment notes hidden behind actions');
 form.elements.first_name.value='Test';form.elements.last_name.value='Medlem';
 document.getElementById('selected-plan-id').value='plan-1';
 const method=document.getElementById('member-payment-method');method.innerHTML='<option value="cash">Kontant</option>';method.dataset.paymentState='ready';
 form.elements.email.value='ugyldig';
 await submitMember();assert(createCalls.length===0,'Invalid email bypassed native form validation');
 form.elements.email.value='test@example.test';
 const first=submitMember();const duplicate=submitMember();await wait();
 assert(createCalls.length===1&&button.disabled,'Manual enrollment submitted twice');
 releaseCreate();await Promise.all([first,duplicate]);
 assert(!button.disabled&&form.elements.first_name.value==='Test','Failed enrollment lost draft or disabled retry');
 failCreate=false;const second=submitMember();await wait();releaseCreate();await second;await wait();
 assert(createCalls[1].membership_plan_id==='plan-1'&&createCalls[1].paymentMethod==='cash','Enrollment plan/payment changed');
 assert(!document.getElementById('pwp-dialog').open&&!form.elements.first_name.value,'Successful enrollment did not close/reset');
 assert(toasts.some(parts=>parts.includes('Medlemskapet finnes allerede')),'Existing membership reuse not reported');
 assert(!errors.length,errors.join(';'));
 renewals.style.display='block';
 return{passed:true,width:innerWidth,renewalLayout:true,cancelledNavigation:true,safeCustomerData:true,reactivationRetry:true,enrollmentRetry:true,duplicateGuard:true};
})()`;
browser(fixture,checks,[1280,390,320],{height:560}).catch(e=>{console.error(e);process.exitCode=1});
