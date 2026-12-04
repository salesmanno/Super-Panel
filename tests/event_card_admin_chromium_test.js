const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const chromiumFixture=require('./chromium_fixture');

const outputDir=fs.mkdtempSync(path.join(os.tmpdir(),'event-card-admin-'));
const dashboard=fs.readFileSync(path.join(__dirname,'../assets/events-dashboard.js'),'utf8');
const admin=fs.readFileSync(path.join(__dirname,'../assets/event-card-admin.js'),'utf8');
const workspace=fs.readFileSync(path.join(__dirname,'../assets/portal-preview-workspace.js'),'utf8');
const css=fs.readFileSync(path.join(__dirname,'../assets/portal-website-preview.css'),'utf8')
    +fs.readFileSync(path.join(__dirname,'../assets/events-dashboard.css'),'utf8')
    +fs.readFileSync(path.join(__dirname,'../assets/event-card-admin.css'),'utf8')
    +fs.readFileSync(path.join(__dirname,'../assets/dashboard-module-theme.css'),'utf8');
const initialTransactions=Array.from({length:22},(_,index)=>({
    id:`private-id-${index}`,entry_type:index%2?'expense':'income',item_name:`Historisk post ${index}`,
    amount:index+12.25,date:'2026-05-18',notes:'',ledger_status:'private-ledger-status'
}));
const fixture=path.join(outputDir,'index.html');
fs.writeFileSync(fixture,`<!doctype html><html lang="nb"><meta charset="utf-8"><body class="portal-wpreview portal-expwebpreview dashboard-module-theme"><style>
*{box-sizing:border-box}body{margin:0;padding:12px;background:#f5f7f3;font:16px system-ui,sans-serif}
.modal{display:none;position:fixed;inset:0;z-index:1050;overflow:auto;padding:3vh 12px;background:rgba(20,35,29,.4)}
.modal.show{display:block}.modal-dialog{margin:0 auto;max-width:860px}.modal-content{background:transparent}
.dropdown-menu{display:block}.btn{cursor:pointer}
${css}</style>
<div id="portal-legacy"></div>
<dialog id="pwp-dialog"><div class="pwp-dialog-shell"><header class="pwp-dialog-head"><h2 id="pwp-dialog-title"></h2><button id="pwp-dialog-close" type="button" aria-label="Lukk">×</button></header><div id="pwp-dialog-body"></div></div></dialog>
<div id="events-module" data-membership-access="0">
  <div id="eventsDashboardSummary"></div><input id="eventsDashboardSearch">
  <select id="eventsDashboardStatus"><option value="active">Synlige</option></select>
  <p id="eventsDashboardNotice"></p><div id="eventsDashboardList"></div>
</div>
<script>
let fixtureNotes='${'n'.repeat(5204)}', notesSupported=true, entries=${JSON.stringify(initialTransactions)}, failNextEntry=false, holdNextGet=false, releaseHeldGet=null;
const fixtureCalls={get:0,notes:[],entries:[]};window.fixtureCalls=fixtureCalls;
window.confirm=()=>true;
window.addEventListener('unhandledrejection',event=>{window.fixtureUnhandled=String(event.reason?.stack||event.reason)});
window.bootstrap={Modal:{
 getOrCreateInstance(root){return{show(){root.classList.add('show')},hide(){const event=new Event('hide.bs.modal',{bubbles:true,cancelable:true});root.dispatchEvent(event);if(event.defaultPrevented)return;root.classList.remove('show');root.dispatchEvent(new Event('hidden.bs.modal',{bubbles:true}))}}},
 getInstance(){return null}
}};
window.fetch=async(url,options={})=>{
 if(options.method==='POST'){
  const body=JSON.parse(options.body);
  if(body.action==='notes'){fixtureCalls.notes.push(body);fixtureNotes=body.notes;return{ok:true,json:async()=>({success:true,message:'saved'})}}
  fixtureCalls.entries.push(body);
  if(failNextEntry){failNextEntry=false;throw new Error('ambiguous connection reset')}
  entries.push({entry_type:body.entry_type,item_name:body.entry_type==='income'?'Manuell inntekt':'Manuell utgift',amount:body.amount,date:'2026-05-18',notes:body.notes});
  return{ok:true,json:async()=>({success:true,message:'saved'})}
 }
 fixtureCalls.get++;
 if(holdNextGet){holdNextGet=false;await new Promise(resolve=>{releaseHeldGet=resolve})}
 return{ok:true,json:async()=>({success:true,event:{id:'event-265',title:'Fjordlys fagdag',notes:fixtureNotes},
  notes_supported:notesSupported,csrf_token:'fixture-csrf',transactions:structuredClone(entries),
  summary:{total_income:entries.filter(x=>x.entry_type==='income').reduce((a,x)=>a+Number(x.amount),0),
   total_expense:entries.filter(x=>x.entry_type==='expense').reduce((a,x)=>a+Number(x.amount),0),
   net_result:entries.reduce((a,x)=>a+(x.entry_type==='income'?1:-1)*Number(x.amount),0)}})}
};
</script><script>${dashboard}</script>
<script>${workspace}</script>
<script>${admin}</script>
<script>
document.addEventListener('DOMContentLoaded',()=>{
 window.EventsDashboard.setSource(true,[{id:265,title:'Fjordlys fagdag',description:'',start_date:'2026-07-18',start_time:'12:00',is_active:1,is_past:0,registration_type:'signup',venue_name:'Bodø'}]);
});
</script></html>`);

const checks=`(async()=>{
 const wait=(ms=40)=>new Promise(resolve=>setTimeout(resolve,ms));
 const until=async(fn,label)=>{for(let i=0;i<150;i++){if(fn())return;await wait()}throw Error('Timed out: '+label)};
 const assert=(ok,message)=>{if(!ok)throw Error(message)};
 const openAction=async kind=>{
  const button=document.querySelector('.events-event-menu-button');assert(button,'Rendered event menu');
  button.click();
  const action=document.querySelector('[data-event-admin="'+kind+'"]');assert(action,'Wired '+kind+' menu action');
  action.click();
  await until(()=>document.querySelector('.eca-panel'),'Admin surface opens from actual dashboard menu');
  await until(()=>!document.querySelector('.eca-loading'),'Admin surface data loaded');
  assert(document.querySelector('#pwp-dialog')?.open,'Admin content mounts in actual preview dialog');
  assert(!document.querySelector('.eca-panel').hasAttribute('role')&&!document.querySelector('.eca-panel').hasAttribute('aria-modal'),'Preview surface does not nest dialog semantics');
  assert(!document.querySelector('.eca-panel h2')&&!document.querySelector('.eca-panel [data-eca-close]'),'Preview uses the outer title and close control only');
 };
 const closePanel=()=>{const button=document.querySelector('#pwp-dialog-close');assert(button,'Outer preview close control');button.click()};
 await until(()=>document.querySelector('.events-event-card'),'Dashboard source rendered actual event card');
 assert(document.querySelector('[data-event-admin="finance"]')&&document.querySelector('[data-event-admin="notes"]'),'Both real event-menu actions are present');

 await openAction('notes');
 const note=document.querySelector('#eca-notes');
 assert(note.maxLength===5000,'Notes editor enforces the 5,000 character limit');
 assert(note.value.length===5204&&document.querySelector('#eca-note-count').textContent==='5204 tegn','Long server note is preserved and accurately counted');
 note.value='x'.repeat(5000);note.dispatchEvent(new Event('input',{bubbles:true}));
 assert(!document.querySelector('[data-eca-save]').disabled,'Notes save becomes available for a changed supported note');
 document.querySelector('[data-eca-notes-form]').requestSubmit();
 await until(()=>fixtureCalls.notes.length===1&&fixtureNotes.length===5000,'Notes save and server reread');
 await until(()=>document.querySelector('#eca-notes')?.value.length===5000,'Saved note reread updates UI');
 closePanel();await wait();
 await openAction('notes');
 assert(document.querySelector('#eca-notes').value==='x'.repeat(5000),'Reopen displays saved notes from GET');
 notesSupported=false;closePanel();await wait();await openAction('notes');
 assert(document.querySelector('.eca-notes-unavailable')?.textContent.includes('ikke er tilgjengelig'),'Missing note column warning is explicit');
 const disabledNotes=document.querySelector('#eca-notes');disabledNotes.value='Draft';disabledNotes.dispatchEvent(new Event('input',{bubbles:true}));
 assert(document.querySelector('[data-eca-save]').disabled,'Notes save stays disabled when notes_supported is false');
 const notePostsBefore=fixtureCalls.notes.length;
 document.querySelector('[data-eca-notes-form]').requestSubmit();await wait();
 assert(fixtureCalls.notes.length===notePostsBefore,'Unsupported notes never submit');
 window.confirm=()=>false;
 document.querySelector('#eca-notes').value='Unsaved draft';document.querySelector('#eca-notes').dispatchEvent(new Event('input',{bubbles:true}));
 document.querySelector('.events-event-menu-button').click();
 document.querySelector('[data-event-admin="finance"]').click();await wait();
 assert(document.querySelector('#eca-notes')?.value==='Unsaved draft','Refused close keeps old dialog and draft intact during attempted switch');
 assert(document.querySelectorAll('.eca-panel').length===1,'Refused switch does not replace the active dialog');
 window.confirm=()=>true;notesSupported=true;
 document.querySelector('.events-event-menu-button').click();
 document.querySelector('[data-event-admin="finance"]').click();
 await until(()=>document.querySelector('.eca-entry-form'),'Finance menu switches to admin dialog');
 await until(()=>!document.querySelector('.eca-loading'),'Finance GET resolved');
 assert(document.querySelectorAll('.eca-transaction').length===22,'Existing transactions render without exposing identifiers/status');
 assert(!document.querySelector('.eca-body').textContent.includes('private-id-')&&!document.querySelector('.eca-body').textContent.includes('private-ledger-status'),'Transaction IDs and ledger status stay hidden');
 const body=document.querySelector('.eca-body'), scrollOwner=document.querySelector('#pwp-dialog-body');
 assert(scrollOwner.scrollHeight>scrollOwner.clientHeight,'Long history scrolls in the actual preview body');
 assert(getComputedStyle(body).overflowY==='visible','Preview surface avoids a nested scroll container');
 scrollOwner.scrollTop=scrollOwner.scrollHeight;
 await wait();
 const saveButton=document.querySelector('[data-eca-entry-form] [data-eca-save]');
 assert(saveButton.getBoundingClientRect().bottom<=scrollOwner.getBoundingClientRect().bottom+1,'Finance save control is reachable at the bottom of the only scroll owner');
 assert(getComputedStyle(saveButton).color==='rgb(255, 255, 255)'&&getComputedStyle(saveButton).backgroundColor==='rgb(53, 107, 89)','Save button keeps explicit readable contrast against dashboard theme');
 const submitEntry=async(type,amount,notes)=>{
  const form=document.querySelector('[data-eca-entry-form]');
  form.elements.entry_type.value=type;form.elements.amount.value=String(amount);form.elements.notes.value=notes;
  form.elements.notes.dispatchEvent(new Event('input',{bubbles:true}));
  form.requestSubmit();
 };
 let beforeGet=fixtureCalls.get;
 await submitEntry('income',243.75,'Deltakeravgift <test>');
 await until(()=>entries.some(x=>x.notes==='Deltakeravgift <test>')&&fixtureCalls.get>beforeGet&&[...document.querySelectorAll('.eca-transaction-note')].some(node=>node.textContent==='Deltakeravgift <test>'),'Income entry and reread');
 assert(document.querySelector('.eca-transaction-list').textContent.includes('Deltakeravgift <test>'),'Saved entry note appears below its generic item title');
 const savedNote=document.querySelector('.eca-transaction-note');
 assert(savedNote?.textContent==='Deltakeravgift <test>'&&!savedNote.querySelector('test'),'Saved note is rendered as escaped text');
 beforeGet=fixtureCalls.get;
 await submitEntry('expense',81.40,'Lokalleie');
 await until(()=>entries.some(x=>x.notes==='Lokalleie')&&fixtureCalls.get>beforeGet&&[...document.querySelectorAll('.eca-transaction-note')].some(node=>node.textContent==='Lokalleie'),'Expense entry and reread');
 assert(document.querySelector('.eca-transaction-list').textContent.includes('Manuell utgift')&&[...document.querySelectorAll('.eca-transaction-note')].some(node=>node.textContent==='Lokalleie'),'Expense title and saved note appear separately after reread');

 failNextEntry=true;
 await submitEntry('expense',16.25,'Ambiguous retry fixture');
 await until(()=>document.querySelector('[data-eca-message]')?.textContent.includes('duplikatpost'),'Ambiguous entry error is shown');
 const callsBeforeRetry=fixtureCalls.entries.length;
 const requestId=fixtureCalls.entries.at(-1).request_id;
 assert(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId),'Entry sends a crypto UUID request id');
 const form=document.querySelector('[data-eca-entry-form]');
 form.requestSubmit();form.requestSubmit();
 await until(()=>entries.some(x=>x.notes==='Ambiguous retry fixture'&&fixtureCalls.get>beforeGet&&[...document.querySelectorAll('.eca-transaction-note')].some(node=>node.textContent==='Ambiguous retry fixture')),'Retry success and reread');
 assert(fixtureCalls.entries.length===callsBeforeRetry+1,'Duplicate programmatic submit is ignored while request is pending');
 assert(fixtureCalls.entries.at(-1).request_id===requestId,'Ambiguous retry reuses the original idempotency request id');
 assert(entries.filter(x=>x.notes==='Ambiguous retry fixture').length===1,'Retry creates one transaction');
 closePanel();await wait();
 holdNextGet=true;
 document.querySelector('.events-event-menu-button').click();
 document.querySelector('[data-event-admin="finance"]').click();
 await until(()=>typeof releaseHeldGet==='function','Deferred finance read is pending');
 closePanel();await wait();
 await openAction('notes');
 releaseHeldGet();await wait(100);
 assert(document.querySelector('#pwp-dialog-title').textContent==='Arrangementsnotater'&&!document.querySelector('[data-eca-entry-form]'),'Late response from a closed finance dialog cannot overwrite the newer notes dialog');
 assert(innerWidth<=400?document.documentElement.scrollWidth<=innerWidth+1:true,'Mobile layout has no horizontal overflow');
 assert(!window.fixtureUnhandled,'No unhandled browser promise errors');
 return{passed:true,width:innerWidth,noteLength:5000,history:document.querySelectorAll('.eca-transaction').length,entryRequests:fixtureCalls.entries.length};
})()`;

chromiumFixture(fixture,checks,[320,390,1280],{height:560,outputDir})
 .catch(error=>{console.error(error);process.exitCode=1});
