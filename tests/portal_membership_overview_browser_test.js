const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const browser=require('./chromium_fixture');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'portal-member-overview-'));
const fixture=path.join(dir,'index.html');
fs.writeFileSync(fixture,`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<style>body{font:14px system-ui;margin:15px;color:#203b55}button,input,select{font:inherit}.pmv-row{box-sizing:border-box}#detail{margin-top:30px}
${fs.readFileSync('assets/portal-admin-workspace.css','utf8')}</style>
<section id="members"></section><section id="detail"></section>
<script>window.errors=[];onerror=m=>errors.push(m);window.PortalWorkspace={showTemporary(node,title){document.getElementById('detail').replaceChildren(node);window.personTitle=title}};
window.fetch=async()=>({ok:true,json:async()=>({success:true,members:[
{member_id:'m1',member_code:'MBR-A',customer_id:'customer1',first_name:'Test',last_name:'Medlem',email:'test@example.test',phone:'12345678',plan_name:'Plan A',status:'active',payment_status:'paid',join_date:'2026-01-01',expiration_date:'2027-01-01',address_street:'Testveien 1',address_zip:'1234',address_city:'Teststed',date_of_birth:'1990-01-01',notes:'<img src=x onerror=alert(1)>',total_paid:500,payments:[{item_name:'Plan A',selling_price:500,payment_method:'vipps',payment_status:'completed',transaction_date:'2026-01-01'}]},
{member_id:'m2',member_code:'MBR-B',customer_id:'customer1',first_name:'Test',last_name:'Medlem',email:'test@example.test',phone:'12345678',plan_name:'Plan B',status:'pending',payment_status:'unpaid',total_paid:0,payments:[]}
]})});</script><script>${fs.readFileSync('assets/portal-membership-overview.js','utf8')}</script>`);
browser(fixture,`(async()=>{
 const assert=(v,m)=>{if(!v)throw Error(m)};
 await PortalMembershipOverview.mount(document.getElementById('members'));
 assert(document.querySelectorAll('.pmv-row').length===2,'Missing memberships for same customer');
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
 const filter=document.querySelector('[data-pmv-status]');filter.value='pending';filter.dispatchEvent(new Event('change'));
 assert(document.querySelectorAll('.pmv-row').length===1,'Status filter failed');
 const search=document.querySelector('[data-pmv-search]');search.value='Ingen';search.dispatchEvent(new Event('input'));
 assert(document.querySelectorAll('.pmv-row').length===0,'Search failed');
 assert(document.documentElement.scrollWidth<=innerWidth+1,'Horizontal overflow');
 assert(!errors.length,errors.join(','));
 return{passed:true,width:innerWidth,people:true,perMembershipPayments:true,filters:true,escapedNotes:true};
})()`,[1280,390]).catch(error=>{console.error(error);process.exitCode=1;});
