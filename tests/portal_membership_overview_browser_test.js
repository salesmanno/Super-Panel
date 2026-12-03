const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const browser=require('./chromium_fixture');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'portal-member-overview-'));
const fixture=path.join(dir,'index.html');
fs.writeFileSync(fixture,`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<style>body{font:14px system-ui;margin:15px;color:#203b55}button,input,select{font:inherit}.pmv-row{box-sizing:border-box}#detail{margin-top:30px}
${fs.readFileSync('assets/portal-admin-workspace.css','utf8')}</style>
<section id="members"></section><section id="detail"></section>
<script>window.errors=[];onerror=m=>errors.push(m);window.PortalWorkspace={showTemporary(node,title,options={}){if(window.closeGuard&&!window.closeGuard())return false;document.getElementById('detail').replaceChildren(node);window.personTitle=title;window.closeGuard=options.beforeClose;return true}};
window.fetchCalls=0;window.fetch=async()=>{fetchCalls++;return {ok:true,json:async()=>({success:true,members:[
 {member_id:'m1',member_code:'MBR-A',customer_id:'customer1',first_name:'Test',last_name:'Medlem',email:'test@example.test',phone:'12345678',plan_name:'Plan A',status:'active',payment_status:'paid',join_date:'2026-01-01',expiration_date:'2027-01-01',address_street:'Testveien 1',address_zip:'1234',address_city:'Teststed',date_of_birth:'1990-01-01',notes:'<img src=x onerror=alert(1)>',total_paid:500,payments:[{item_name:'Plan A',selling_price:500,payment_method:'vipps',payment_status:'completed',transaction_date:'2026-01-01'}]},
 {member_id:'m2',member_code:'MBR-B',customer_id:'customer1',first_name:'Test',last_name:'Medlem',email:'test@example.test',phone:'12345678',plan_name:'Plan B',status:'pending',payment_status:'unpaid',expiration_date:'2028-01-01',total_paid:0,payments:[]},
 {member_id:'m3',member_code:'MBR-C',first_name:'Kari',last_name:'Åsen',email:'kari@example.test',phone:'87654321',plan_name:'Plan C',status:'cancelled',total_paid:0,payments:[]},
 {member_id:'m4',member_code:'MBR-D',first_name:'Anna',last_name:'Berg',email:'anna@example.test',phone:'98765432',plan_name:'Plan D',status:'active',cancellation_active:1,expiration_date:'2026-06-01',address_street:'Berggata 8',address_zip:'0456',address_city:'Oslo',total_paid:0,payments:[]},
 {member_id:'m5',member_code:'MBR-E',first_name:'Ola',last_name:'Berg',plan_name:'Plan E',status:'terminated',total_paid:0,payments:[]},
 {member_id:'m6',member_code:'MBR-F',first_name:'Åse',last_name:'Aas',email:'ase@example.test',phone:'11112222',plan_name:'Plan F',status:'active',expiration_date:'2029-01-01',total_paid:0,payments:[]}
]})};};</script><script>${fs.readFileSync('assets/portal-membership-overview.js','utf8')}</script>`);
browser(fixture,`(async()=>{
 const assert=(v,m)=>{if(!v)throw Error(m)};
 await PortalMembershipOverview.mount(document.getElementById('members'));
  assert(document.querySelectorAll('.pmv-row').length===4,'Ended memberships were not excluded or active memberships missing');
  assert(!document.querySelector('[data-member=m3]')&&!document.querySelector('[data-member=m5]'),'Cancelled/terminated membership visible by default');
  assert(!!document.querySelector('[data-member=m4]'),'Active membership with pending cancellation was excluded');
  const filter=document.querySelector('[data-pmv-status]');filter.value='ended';filter.dispatchEvent(new Event('change'));
  assert(document.querySelectorAll('.pmv-row').length===2,'Explicit ended-membership filter failed');
  filter.value='';filter.dispatchEvent(new Event('change'));
  assert(document.querySelector('[data-pmv-search]').getAttribute('autocomplete')==='off','Search autofill was not suppressed');
  assert(document.querySelector('[data-member=m1]').textContent.includes('Testveien 1')&&document.querySelector('[data-member=m1]').textContent.includes('test@example.test')&&document.querySelector('[data-member=m1]').textContent.includes('12345678'),'Contact details not readily visible');
  assert([...document.querySelectorAll('.pmv-row')].map(x=>x.dataset.member).join(',')==='m4,m1,m2,m6','Default next-expiry sort failed');
 document.querySelector('[data-member=m1]').click();
 const detail=document.getElementById('detail');
 assert(personTitle==='Test Medlem','Wrong person');
 for(const value of ['customer1','12345678','Testveien 1','1234','test@example.test','Gjennomført','Vipps'])
  assert(detail.textContent.includes(value),'Missing personal/payment data '+value);
 assert(detail.querySelectorAll('.pmv-payment').length===1,'Wrong plan payments');
 assert(!detail.querySelector('img'),'Notes executed markup');
 assert(!detail.textContent.includes('Ledger-status')&&!detail.textContent.includes('Transaksjons-ID'),'Internal fields exposed');
 document.querySelector('[data-member=m2]').click();
 assert(detail.querySelectorAll('.pmv-payment').length===0,'Another plan payments leaked');
 assert(detail.textContent.includes('Ingen betalinger'),'Empty payment explanation missing');
  filter.value='pending';filter.dispatchEvent(new Event('change'));
 assert(document.querySelectorAll('.pmv-row').length===1,'Status filter failed');
  const search=document.querySelector('[data-pmv-search]');filter.value='';filter.dispatchEvent(new Event('change'));search.value='Teststed';search.dispatchEvent(new Event('input'));
  assert(document.querySelectorAll('.pmv-row').length===1&&document.querySelector('[data-member=m1]'),'Address search failed');
  assert(fetchCalls===1,'Search made a network request');
  search.value='';search.dispatchEvent(new Event('input'));filter.value='';filter.dispatchEvent(new Event('change'));
  const sort=document.querySelector('[data-pmv-sort]');sort.value='last_expiry';sort.dispatchEvent(new Event('change'));
  assert([...document.querySelectorAll('.pmv-row')].map(x=>x.dataset.member).join(',')==='m6,m2,m1,m4','Last-expiry sort failed');
  sort.value='surname';sort.dispatchEvent(new Event('change'));
  assert([...document.querySelectorAll('.pmv-row')].map(x=>x.dataset.member).join(',')==='m4,m1,m2,m6','Surname alphabetical sort failed (Norwegian Aa sorts as Å)');
  sort.value='first_name';sort.dispatchEvent(new Event('change'));
  assert([...document.querySelectorAll('.pmv-row')].map(x=>x.dataset.member).join(',')==='m4,m1,m2,m6','First-name alphabetical sort failed');
  document.querySelector('[data-pmv-sort-toggle]').click();
  assert(document.querySelector('[data-pmv-sort-toggle]').getAttribute('aria-expanded')==='true','Sort menu toggle did not open');
  search.value='Ingen';search.dispatchEvent(new Event('input'));
 assert(document.querySelectorAll('.pmv-row').length===0,'Search failed');
 assert(document.documentElement.scrollWidth<=innerWidth+1,'Horizontal overflow');
 assert(!errors.length,errors.join(','));
 search.value='';search.dispatchEvent(new Event('input'));
 sort.value='next_expiry';sort.dispatchEvent(new Event('change'));
 document.querySelector('[data-pmv-sort-toggle]').click();
 const originalFetch=window.fetch;
 let failSave=true,savedData=null,posts=0;
 window.fetch=async(url,options)=>{
   if(url==='/api/update_member.php') {
     posts++;savedData=JSON.parse(options.body);
     return {ok:!failSave,json:async()=>({success:!failSave,message:'Testfeil ved lagring'})};
   }
   return originalFetch(url,options);
 };
 document.querySelector('[data-member=m1]').click();
 detail.querySelector('[data-pmv-edit]').click();
 let form=detail.querySelector('form');
 assert(form.elements.dateofbirth.value==='1990-01-01','Birth date not initialized');
 form.elements.dateofbirth.value='1992-02-29';form.elements.address_zip.value='0123';
 form.requestSubmit();
 await new Promise(resolve=>setTimeout(resolve,30));
 assert(detail.querySelector('form')===form && form.elements.dateofbirth.value==='1992-02-29','Failed save lost data');
 assert(detail.textContent.includes('Testfeil ved lagring'),'Save error not displayed');
 failSave=false;form.requestSubmit();
 await new Promise(resolve=>setTimeout(resolve,30));
 assert(posts===2 && savedData.member_id==='m1' && savedData.dateofbirth==='1992-02-29' && savedData.address_zip==='0123','Wrong update payload');
 assert(!detail.querySelector('form') && detail.textContent.includes('29.02.1992'),'Successful save not reflected or close blocked');
 assert(!window.closeGuard,'Dirty guard not cleared after successful save');
 document.querySelector('[data-member=m1]').click();
 detail.querySelector('[data-pmv-edit]').click();
 form=detail.querySelector('form');
 form.querySelector('[data-pmv-cancel]').click();
 assert(!detail.querySelector('form'),'Unchanged edit cannot be closed');
  return{passed:true,width:innerWidth,people:true,perMembershipPayments:true,filters:true,sorting:true,localSearch:true,contactVisible:true,endedExcluded:true,escapedNotes:true};
})()`,[1280,390]).catch(error=>{console.error(error);process.exitCode=1;});
