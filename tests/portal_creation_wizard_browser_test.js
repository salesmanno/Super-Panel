// Synthetic browser fixtures only: no app database, authentication or provider requests.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const contactDefaults=JSON.parse(execFileSync('php',['-r',`require 'includes/entity_form_fields.php';$out=[];foreach(['events'=>'event','membership'=>'membership_plan','rental'=>'rental_object','sales'=>'sales_product','services'=>'reservation_service'] as $module=>$type)$out[$module]=entityFormCreationDefaults($type);echo json_encode($out);`],{encoding:'utf8'}));
const browser=require('./chromium_fixture');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'portal-creation-wizard-'));
const fixture=path.join(dir,'index.html');
fs.writeFileSync(fixture,`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<style>body{margin:0;font-family:system-ui;background:#eef3f7}.pane{height:90dvh;padding:12px;box-sizing:border-box}.old{height:400px}.pane>[hidden]{display:none!important}
${fs.readFileSync('assets/portal-creation-wizard.css','utf8')}</style>
<div class="pane"><div class="old">Original oversikt skal ikke forskyves</div><div id="host" class="paw-wizard-host" hidden></div></div>
<script>window.errors=[];onerror=(m)=>errors.push(m);window.writes=[];window.created=[];window.rejectSave=false;window.allowDiscard=true;
window.contactDefaults=${JSON.stringify(contactDefaults)};
window.confirm=()=>allowDiscard;
document.addEventListener('portal:wizard-created',e=>created.push(e.detail));
window.fetch=async(url,init={})=>{
 if(init.method==='POST'){const body=JSON.parse(init.body);writes.push(body);return{ok:!rejectSave,json:async()=>({success:!rejectSave,id:'new-'+body.module,message:rejectSave?'Testfeil':''})};}
 return{ok:true,json:async()=>({success:true,csrf_token:'fixture-token',options:{
 payment_methods:[{method_type:'vipps',method_name:'Vipps',is_configured:true,is_demo:true}],
 staff:[{id:'staff1',first_name:'Test',last_name:'Ansatt'}],
 rental_schemas:{venue:{label:'Lokale',fields:{capacity:{type:'number',label:'Kapasitet',required:false}}}},
 form_fields:contactDefaults[new URL(url,'http://fixture.local').searchParams.get('module')],
  sales:{tax_registered:false,online_product_payment_available:false}
 }})};
};</script><script>${fs.readFileSync('assets/portal-creation-wizard.js','utf8')}</script>`);
const checks=`(async()=>{
 const assert=(v,m)=>{if(!v)throw Error(m)},tick=()=>new Promise(r=>setTimeout(r,40));
 const q=s=>document.querySelector('.pcw-root '+s);
 const set=(name,value)=>{const node=q('[name="'+name+'"]');assert(node,'Missing '+name);node.value=value;node.dispatchEvent(new Event('input',{bubbles:true}));};
 const click=s=>{assert(q(s),'Missing '+s);q(s).click();};
 const next=async()=>{click('[data-next]');await tick();};
 const open=async key=>{assert(await PortalCreationWizard.open(key,document.getElementById('host')),'Open '+key);assert(document.querySelector('.old').hidden,'Old content not hidden');assert(!document.querySelector('dialog'),'Nested dialog');};
 const complete=async key=>{assert(q('.pcw-review'),'Missing final review '+key);await next();assert(created.at(-1).module===key,'Wrong success event '+key);assert(!document.querySelector('.pcw-root'),'Success did not clear');assert(!document.querySelector('.old').hidden,'Original list not restored');const fields=writes.at(-1).values.form_fields;assert(Array.isArray(fields)&&fields.length===8,'Missing eight contact defaults for '+key);assert(fields.every(f=>Number(f.is_visible)===1),'Hidden default contacts for '+key);assert(JSON.stringify(fields.map(f=>f.field_name))===JSON.stringify(contactDefaults[key].map(f=>f.field_name)),'Wrong contact field names/order for '+key);};
 await open('membership');set('name','Plan A');set('price','500');await next();
 assert(!q('.pcw-review').textContent.includes('Billing_cycle'),'Database fields shown in review');
 window.rejectSave=true;await next();assert(q('.pcw-notice').textContent==='Testfeil','Failed save hidden');
 click('[data-back]');assert(q('[name=name]').value==='Plan A','Failed save lost input');window.rejectSave=false;await next();await complete('membership');
 assert(!('membership_pricing' in writes.at(-1).values),'Membership created event benefit');
 await open('events');set('ticket_price','100');await next();set('title','Testarrangement');set('start_date','01.12.2030');set('start_time','18:00');await next();
 click('[name=allowed_payment_methods][value=vipps]');await next();await complete('events');
 assert(writes.at(-1).values.membership_pricing.length===0,'Legacy membership prices sent');
 await open('rental');set('object_name','Testlokale');set('category','venue');q('[name=category]').dispatchEvent(new Event('change',{bubbles:true}));await next();
 for(const day of ['monday','tuesday','wednesday','thursday','friday'])set('daily_prices.'+day,'1000');
 click('[data-pick-day="6"]');click('[data-pick-day="7"]');
 const price=q('[data-group-price]');assert(price,'No coupled price request');price.value='3000';price.dispatchEvent(new Event('input',{bubbles:true}));click('[data-confirm-group]');
 assert(q('[name="daily_prices.saturday"]').disabled,'Grouped Saturday still editable');
 assert(q('[data-pick-day="6"]').getAttribute('aria-pressed')==='true','Grouping invisible');
 await next();await next();await complete('rental');
 const rental=writes.at(-1).values;
 assert(rental.daily_prices.saturday===null&&rental.daily_prices.sunday===null&&rental.price_groups[0].price==='3000.00','Grouped rental payload wrong');
 for(const visibility of ['kiosk','online','both']) {
   await open('sales');set('name','Testvare');await next();set('selling_price','50');set('visibility',visibility);
   assert(!q('[name=visibility] option[value="'+visibility+'"]').disabled,'Payment setup blocked catalog preparation');
   await next();await next();
   assert(!q('[data-entity-field]')&&!q('[data-add-custom-field]'),'Sales creation still edits form fields');
   await complete('sales');
  assert(created.at(-1).kiosk===(visibility==='kiosk'),'Wrong kiosk redirect '+visibility);
   assert(writes.at(-1).values.form_fields.length===8,'Sales creation omitted default contacts');
 }
  await open('reservations');set('service_name','Testtjeneste');await next();set('requires_address','0');
  set('buffer_before_minutes','10');set('buffer_after_minutes','5');set('max_daily_bookings','4');await next();click('[name=assigned_staff]');await next();
  assert(!q('[data-entity-field]')&&!q('[data-add-custom-field]'),'Service creation still edits form fields');
  await complete('services');
 assert(writes.at(-1).values.assigned_staff[0]==='staff1','Staff missing');
 assert(String(writes.at(-1).values.requires_address)==='0','Customer workplace selection missing from service wizard');
  assert(writes.at(-1).values.form_fields.length===8 && writes.at(-1).values.buffer_before_minutes===10 && writes.at(-1).values.max_daily_bookings===4,'Service settings/default contacts missing');
 await open('membership');set('name','Ikke lagret');allowDiscard=false;click('.pcw-close');assert(q('[name=name]'),'Close discarded unsaved values');
 assert(!PortalCreationWizard.canLeave(),'Navigation bypassed unsaved guard');allowDiscard=true;assert(PortalCreationWizard.canLeave(),'Cannot discard');
 await open('membership');assert(q('[name=name]').value==='','New wizard retained old values');PortalCreationWizard.reset();
 assert(!errors.length,'Browser errors: '+errors.join(','));
 await open('rental');set('object_name','Mobiltest');set('category','venue');q('[name=category]').dispatchEvent(new Event('change',{bubbles:true}));await next();
 assert(document.documentElement.scrollWidth<=innerWidth+1,'Horizontal overflow');
 return{passed:true,width:innerWidth,wizards:5,salesModes:3,errorRetention:true,dirtyGuard:true,groupedWeekend:true};
})()`;
browser(fixture,checks,[1280,390,320]).catch(error=>{console.error(error);process.exitCode=1;});
