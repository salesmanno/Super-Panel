const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const browser=require('./chromium_fixture');
const source=fs.readFileSync('modules/webmail_content.php','utf8');
const picker=source.slice(source.indexOf('let wmAllRecipients = []'),source.indexOf('/* ===== MAIL-KØ ===== */'));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'promotion-recipients-'));
const css=fs.readFileSync('assets/portal-website-preview.css','utf8')+fs.readFileSync('assets/portal-promotion.css','utf8');
const workspace=fs.readFileSync('assets/portal-preview-workspace.js','utf8');
const controller=fs.readFileSync('assets/portal-promotion.js','utf8');
const fixture=dir+'/index.html';
fs.writeFileSync(fixture,`<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${css}body{margin:0;background:#e0f0fc;font-family:system-ui}#mail-fixture{padding:24px}select{max-width:100%}</style>
<body class="portal-wpreview"><div id="portal-legacy"></div>
<section id="portal-website-preview" style="--pwp-header:#294f87"><h1>Testbedrift · Tjenester</h1><button data-pwp-promotion>Topptjeneste</button><script id="pwp-data" type="application/json">{"payment_csrf":"fixture"}</script></section>
<dialog id="pwp-dialog" aria-labelledby="pwp-dialog-title"><div class="pwp-dialog-shell"><header class="pwp-dialog-head"><h2 id="pwp-dialog-title"></h2><button id="pwp-dialog-close">×</button></header><div id="pwp-dialog-body" class="pwp-dialog-body"></div></div></dialog>
<div id="mail-fixture"><div id="wmRecipientTabs"><a class="nav-link active" onclick="wmLoadRecipients('customers',this)">Kunder</a><a class="nav-link" onclick="wmLoadRecipients('members',this)">Aktive medlemmer</a></div><select id="wm-recipient-event"></select><p id="wm-recipient-status" role="status"></p><input id="wm-recipient-search" value=""><label for="wm-select-all">Velg alle kunder</label><input id="wm-select-all" type="checkbox"><div id="wm-recipient-list"></div><span id="wm-selected-count"></span></div>
<script>
window.confirm=()=>true;
window.saved=[],window.reloads=0,window.state={selected:'p1',version:'v1'};
window.products=[
 {id:'p1',name:'Sommerdans',module:'events',image_url:'',promotion_phrase:'Vårt siste arrangement'},
 {id:'p2',name:'Julekonsert',module:'events',image_url:'',promotion_phrase:'Vårt neste arrangement'},
 {id:'p3',name:'Selskapslokale',module:'rental',image_url:'',promotion_phrase:'Testbedrift tilbyr'}
];
let delayed=null;
window.fetch=async(url,options={})=>{
 if(url==='/api/portal_promotion.php'){
   if(options.method==='POST'){
     const input=JSON.parse(options.body);saved.push(input);
     if(input.csrf_token!=='fixture')throw Error('No CSRF');
     if(window.rejectSave)return {ok:false,json:async()=>({success:false,message:'Avvist lagring'})};
     state={selected:input.id,version:'v'+(saved.length+1)};
     return {ok:true,json:async()=>({success:true,...state,products,changed:true})};
   }
   return {ok:true,json:async()=>({success:true,...state,products,changed:false})};
 }
 const query=new URL(url,'https://fixture.invalid').searchParams;
 let result;
 if(query.get('source')==='events'&&!query.has('event_id'))result={success:true,events:[{id:'e1',title:'Julekonsert',start_date:'2026-12-20'},{id:'e2',title:'Sommerdans',start_date:'2026-07-01'}]};
 else if(query.has('event_id')){
   const id=query.get('event_id');
   result={success:true,event:{id,title:id==='e1'?'Julekonsert':'Sommerdans'},omitted:1,recipients:[{id:'c1',first_name:id,last_name:'Deltaker',email:id+'@example.invalid'}]};
   if(window.delayEvent===id)return await new Promise(resolve=>{window.releaseEvent=()=>resolve({ok:true,text:async()=>JSON.stringify(result)});});
 }else result={success:true,recipients:[]};
 return {ok:true,text:async()=>JSON.stringify(result),json:async()=>result};
};
document.addEventListener('portal:promotion-changed',()=>reloads++);
let wmCurrentRecipientSource='customers',wmToList=['E1@example.invalid'],wmMemberRecipients=new Set();
const escapeH=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function wmAddTag(email){if(!wmToList.some(e=>e.toLowerCase()===email.toLowerCase()))wmToList.push(email);}
window.bootstrap={Modal:{getInstance:()=>({hide(){}})}};
${workspace}
${controller}
${picker}
</script></body></html>`);
const checks=`(async()=>{
const wait=async fn=>{for(let n=0;n<100;n++){if(fn())return;await new Promise(r=>setTimeout(r,25));}throw Error('Timed out');};
const check=(value,message)=>{if(!value)throw Error(message);};
await PortalPromotion.open();
check(document.getElementById('pwp-dialog').open,'uses shared workspace dialog');
check(document.querySelectorAll('dialog').length===1,'no nested dialogs');
check(document.querySelectorAll('.pwp-promotion-option').length===3,'renders services');
check(document.querySelector('[data-promotion-save]').disabled,'no-op save disabled');
document.querySelector('input[value=p2]').click();
check(document.querySelector('input[value=p2]').closest('label').classList.contains('is-selected'),'visible selection');
document.querySelector('[data-promotion-save]').click();
await wait(()=>saved.length===1&&!document.querySelector('[data-promotion-auto]').disabled);
check(state.selected==='p2'&&reloads===1,'save commits once and signals refresh');
check(document.querySelector('.pwp-promotion-current').closest('label').querySelector('input').value==='p2','current marker follows saved choice');
check(document.querySelector('[data-promotion-save]').disabled,'saved state becomes baseline');
PortalWorkspace.close();
await PortalPromotion.open();
document.querySelector('input[value=p1]').click();
window.rejectSave=true;document.querySelector('[data-promotion-save]').click();
await wait(()=>document.querySelector('[role=alert]').textContent.includes('Avvist'));
check(!document.querySelector('[data-promotion-save]').disabled&&reloads===1,'failed save keeps selection retryable without refresh');
window.rejectSave=false;PortalWorkspace.close();
await PortalPromotion.open();
document.querySelector('[data-promotion-auto]').click();document.querySelector('[data-promotion-save]').click();
await wait(()=>state.selected===''&&reloads===2);
check(reloads===2,'automatic selection persisted');
PortalWorkspace.close();
await wmLoadRecipientEvents();
check(document.querySelector('#wm-recipient-event option[value=e1]').textContent.includes('Påmeldte for Julekonsert'),'event preset');
await wmLoadRecipients('events',null,'e1');
check(document.getElementById('wm-recipient-status').textContent.includes('1 unike mottakere'),'shows unique count');
check(document.getElementById('wm-recipient-status').textContent.includes('1 deltakere mangler'),'shows omitted');
check(document.querySelector('.wm-rec-chk').checked,'all event recipients selected initially');
wmAddSelectedRecipients();check(wmToList.length===1&&wmMemberRecipients.size===0,'deduplicates and never marks as membership email');
window.delayEvent='e1';
const old=wmLoadRecipients('events',null,'e1');
await wait(()=>window.releaseEvent);
await wmLoadRecipients('events',null,'e2');
releaseEvent();await old;
check(document.getElementById('wm-recipient-status').textContent.includes('Sommerdans'),'old event response cannot overwrite current');
await wmLoadRecipients('customers',null);
check(!document.querySelector('.wm-rec-chk'),'switching source clears stale rows');
await PortalPromotion.open();
check(document.documentElement.scrollWidth<=innerWidth+2,'no horizontal overflow');
return {passed:true,width:innerWidth,promotionSaveAndError:true,recipientPresetAndRaces:true};
})()`;
browser(fixture,checks,[1280,390]).catch(e=>{console.error(e);process.exitCode=1;});
