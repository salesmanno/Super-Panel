// Actual production JS/CSS with disposable API responses, no authentication bypass.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const run=require('./chromium_fixture');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'events-checkin-ui-'));
const logo='data:image/webp;base64,'+fs.readFileSync(path.join(__dirname,'../assets/vipps-payment-logo.webp')).toString('base64');
const source=fs.readFileSync(path.join(__dirname,'../assets/events-checkin.js'),'utf8')
    .replace('/assets/vipps-payment-logo.webp',logo);
const css=fs.readFileSync(path.join(__dirname,'../assets/events-checkin.css'),'utf8');
const people=Array.from({length:9},(_,index)=>({
    id:'p'+index,customer_name:'Deltaker '+index+(index===0?' LangtEtternavn'.repeat(8):''),first_name:'Deltaker',last_name:String(index),
    customer_phone:index===0?'99999999':'',customer_email:'test@example.invalid',
    ticket_price:index===7?0:100,payment_status:[6,8].includes(index)?'paid':'pending',payment_method:[6,8].includes(index)?'cash':null,
    has_valid_ledger:index===6,checked_in:0,barcode:'BAR'+index
}));
fs.writeFileSync(path.join(dir,'index.html'),`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>
body{margin:0}.modal{display:none;position:fixed;inset:0;z-index:1050;overflow:auto}.modal.show{display:block}
.modal-dialog{margin:1.75rem auto;position:relative}.modal-content{position:relative;height:100%;overflow:auto}button,input{box-sizing:border-box}
${css}</style><body class="${process.env.LEGACY_CHECKIN_TEST?'':'portal-expwebpreview'}"><button id="open-event">Åpne</button><script>
const testPeople=${JSON.stringify(people)}; let pending=null, rejected=false, calls=[],exports=[];
window.fixtureExports=exports;
URL.createObjectURL=blob=>{window.fixtureDownloadBlob=blob;return 'blob:fixture'};
URL.revokeObjectURL=()=>{};
window.addEventListener('unhandledrejection',event=>{window.fixtureError=String(event.reason?.stack||event.reason)});
window.bootstrap={Modal:{getOrCreateInstance:root=>({
 show:()=>root.classList.add('show'),
 hide:()=>{root.classList.remove('show');root.dispatchEvent(new Event('hidden.bs.modal'))}
})}};
window.fetch=async(url,options={})=>{
 if(url.includes('get_entity_form_fields'))return{ok:true,json:async()=>({success:true,csrf_token:'fixture-token'})};
 if(url.includes('export_event_participants.php')){exports.push(JSON.parse(options.body));return{ok:true,blob:async()=>new Blob(['fixture']),headers:{get:()=> 'attachment; filename="deltakere.xlsx"'}}}
 const input=JSON.parse(options.body); calls.push(input);
 let result={success:true};
 if(input.action==='load')result={...result,event:{id:'event',title:'Julebord med et langt arrangementsnavn',venue_name:'LokaleMedEtLangtSammenhengendeNavn'.repeat(3),start_date:'2020-12-06',start_time:'18:00:00',end_time:'23:00:00',ticket_price:100,editable:true},people:structuredClone(testPeople),methods:{cash:true,vipps:true}};
 if(input.action==='cancel_participant'){const idx=testPeople.findIndex(p=>p.id===input.participant_id);if(idx!==-1)testPeople.splice(idx,1);result.cancelled_id=input.participant_id;}
 if(input.action==='commit')input.participant_ids.forEach(id=>{const p=testPeople.find(p=>p.id===id);p.checked_in=1;p.has_valid_ledger=true});
 if(input.action==='start_vipps'){pending=input;result={...result,reference:'fixture-reference',state:'CREATED',expires_at:Date.now()/1000+80}};
 if(input.action==='cancel_vipps'){pending=null;result.state='ABORTED'}
 if(input.action==='status_vipps'){result.state=rejected?'ABORTED':'COMPLETED';if(!rejected)pending.participant_ids.forEach(id=>{testPeople.find(p=>p.id===id).checked_in=1})}
 return{ok:true,json:async()=>result};
};
${source}
document.getElementById('open-event').onclick=()=>EventCheckinDashboard.open('event');
</script>`);
const checks=`(async()=>{
 const wait=()=>new Promise(r=>setTimeout(r,80)),assert=(ok,msg)=>{if(!ok)throw Error(msg)};
 const click=selector=>{const el=document.querySelector(selector);assert(el,'Missing '+selector);el.click()};
 click('#open-event');for(let i=0;i<100&&!document.querySelector('[data-ec-search]');i++)await wait();
 assert(document.querySelectorAll('.uc-attendee').length===9,'Waiting roster loads actual component: rows='+document.querySelectorAll('.uc-attendee').length+'; '+document.querySelector('[data-ec-message]')?.textContent+'; '+window.fixtureError);
 const recordedPaidRow=document.querySelector('[data-ec-checkin="p8"]').closest('.uc-attendee');
 assert(recordedPaidRow.querySelector('.uc-payment-status').textContent.trim()==='Betalt','Stored paid is not displayed as unpaid when ledger link is missing');
 assert(recordedPaidRow.querySelector('.uc-payment-status').classList.contains('is-paid'),'Recorded payment has paid styling');
 assert(document.querySelector('[data-ec-checkin="p0"]').closest('.uc-attendee').querySelector('.uc-payment-status').textContent.trim()==='Ubetalt','Actual pending payment remains unpaid');
 const beforePaidClick=calls.length;
 click('[data-ec-checkin="p8"]');await wait();
 assert(document.querySelector('#ec-checkout-title').textContent==='Bekreft tidligere betaling','Missing ledger retains existing previous-payment confirmation');
 assert(!document.querySelector('[data-ec-vipps]')&&!document.querySelector('[data-ec-cash]'),'Recorded-paid attendee is not offered a new payment');
 assert(!calls.slice(beforePaidClick).some(c=>c.action==='commit'||c.action==='start_vipps'),'Displaying paid does not bypass ledger verification or charge again');
 click('[data-ec-checkout-close]');await wait();
 const search=document.querySelector('[data-ec-search]');
 assert(!search.hasAttribute('name')&&!search.id&&search.autocomplete==='off','Search avoids autofill identifiers');
 assert(document.querySelector('[data-ec-export="csv"]')&&document.querySelector('[data-ec-export="xlsx"]'),'CSV and XLSX export actions are visible');
 search.value='Deltaker 1';search.dispatchEvent(new Event('input',{bubbles:true}));await wait();
 click('[data-ec-export="csv"]');await wait();
 assert(exports[0]?.format==='csv'&&exports[0]?.participant_ids.length===1&&exports[0].participant_ids[0]==='p1'
   &&exports[0].checked_in===false,'CSV exports only the visible matching roster and status');
 click('[data-ec-export="xlsx"]');await wait();
 assert(exports[1]?.format==='xlsx'&&exports[1]?.participant_ids[0]==='p1','XLSX uses the same visible participant selection');
 search.value='';search.dispatchEvent(new Event('input',{bubbles:true}));await wait();
 click('[data-ec-checkin="p1"]');await wait();
 assert(document.querySelector('[data-ec-vipps]').disabled,'Missing phone disables Vipps');
 click('[data-ec-checkout-close]');click('[data-ec-checkin="p0"]');await wait();
 assert(!document.querySelector('input[type=radio]')&&document.querySelector('[data-ec-cash]'),'Separate payment actions');
 click('[data-ec-more]');await wait();
 for(let n=1;n<=4;n++){click('[data-ec-extra="p'+n+'"]');await wait()}
 assert(document.querySelector('[data-ec-extra="p5"]').disabled,'Five total limit');
 assert(document.querySelector('.uc-payment-amount').textContent.includes('500'),'Combined amount');
 assert(document.querySelectorAll('[data-ec-group-search]')[0].getAttribute('name')===null,'Group search avoids autofill identifiers');
 click('[data-ec-vipps]');await wait();
 assert(testPeople.every(p=>!p.checked_in),'Sending does not check in');
 assert(calls.at(-1).payer_id==='p0'&&calls.at(-1).participant_ids.length===5,'Original payer submitted');
 click('[data-ec-payment-status]');await wait();await wait();
 assert(document.querySelectorAll('.uc-attendee').length===5&&document.querySelector('[data-ec-tab="checked"]').getAttribute('aria-selected')==='true','Confirmed group moves to checked list');
 click('[data-ec-tab="waiting"]');click('[data-ec-checkin="p6"]');await wait();await wait();
 assert(!document.querySelector('#ec-checkout'),'Prepaid checks in directly');
 click('[data-ec-tab="waiting"]');click('[data-ec-checkin="p7"]');await wait();await wait();
 assert(!document.querySelector('#ec-checkout'),'Free checks in directly');
 click('[data-ec-tab="waiting"]');click('[data-ec-checkin="p5"]');await wait();
 assert(document.querySelector('.uc-payment-amount').textContent.includes('100'),'Payment amount visible');
 assert(document.documentElement.scrollWidth<=innerWidth+1,'No horizontal overflow');
 const dialog=document.querySelector('.uc-dialog').getBoundingClientRect();
 assert(dialog.left>=0&&dialog.right<=innerWidth+1,'Payment dialog fits viewport');
 if(document.body.classList.contains('portal-expwebpreview')){
  assert(dialog.top>=0&&dialog.bottom<=innerHeight+1,'Payment dialog clipped on short screen');
  const content=document.querySelector('.uc-dialog-content');
  assert(content.scrollWidth<=document.querySelector('.uc-dialog').clientWidth+1,'Payment content overflows narrow screen');
 }
 click('[data-ec-checkout-close]');await wait();
 const cancelLink=document.querySelector('[data-ec-cancel="p8"]');
 assert(cancelLink&&cancelLink.textContent.trim()==='Avbestill','Cancel text link is rendered for waiting attendee');
 assert(cancelLink.closest('.uc-person'),'Cancel text link sits inside person block under name');
 const cs=getComputedStyle(cancelLink);
 assert(cs.backgroundColor==='rgba(0, 0, 0, 0)'&&cs.borderTopWidth==='0px'&&cs.textDecorationLine.includes('underline'),'Cancel control is a pure text link');
 let confirmPrompt='';
 window.confirm=msg=>{confirmPrompt=msg;return true;};
 cancelLink.click();await wait();await wait();
 assert(confirmPrompt.includes('Avbestille')&&confirmPrompt.includes('refusjon'),'Paid cancel confirmation mentions refund handling');
 assert(!document.querySelector('[data-ec-cancel="p8"]'),'Cancelled attendee is removed from waiting roster');
 assert(calls.some(c=>c.action==='cancel_participant'&&c.participant_id==='p8'),'cancel_participant API action was sent');
 click('[data-ec-tab="checked"]');await wait();
 assert(!document.querySelector('[data-ec-cancel]'),'Checked-in attendees do not show cancel link');
 return{passed:true,width:innerWidth,groupSize:5};
})()`;
run(path.join(dir,'index.html'),checks,process.env.LEGACY_CHECKIN_TEST?[390,1280]:[320,390,1280],{height:560,outputDir:dir})
    .catch(error=>{console.error(error);process.exitCode=1});
