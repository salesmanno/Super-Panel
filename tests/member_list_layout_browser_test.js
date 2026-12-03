const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const browser=require('./chromium_fixture');
const source=fs.readFileSync('modules/membership_content.php','utf8');
const extract=name=>source.match(new RegExp('(?:async )?function '+name+'\\([^]*?\\n\\}'))[0];
const start=source.indexOf('    <div id="membership-members"');
const end=source.indexOf('    <div id="membership-cancelled"',start);
const markup=source.slice(start,end).replace('style="display: none;"','style="display: block;"');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'member-list-layout-'));
const fixture=path.join(dir,'index.html');
fs.writeFileSync(fixture,`<!doctype html><html lang="no"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/css/bootstrap.min.css" rel="stylesheet">
<link href="https://cdn.jsdelivr.net/npm/bootstrap-icons@1.10.0/font/bootstrap-icons.css" rel="stylesheet">
<style>body{padding:12px;background:#f5f7f5}${fs.readFileSync('assets/member-customer-profile.css','utf8')}</style>
${markup}<script>
window.errors=[];onerror=m=>errors.push(m);
window.escapeH=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
window.customerContactAttribute=escapeH;window.fmtDate=value=>value;
window.allMembers=[
 {member_id:'one',customer_id:'c1',first_name:'Anna',last_name:'Test',member_code:'MEM-001',membership_type:'Årsmedlem',membership_plan_id:'p1',phone:'12345678',email:'anna@example.test',expiry_date:'2099-12-01',join_date:'2026-01-01',status:'active',payment_status:'paid',address:'Testveien 1',poststed:'Oslo',address_zip:'0123',dateofbirth:'1990-01-01',share_code:'testplan',my_membership_page_active:1},
 {member_id:'two',customer_id:'c2',first_name:'Per',last_name:'Eksempel',member_code:'MEM-002',membership_type:'Årsmedlem',membership_plan_id:'p1',phone:'87654321',email:'per@example.test',expiry_date:'2000-01-01',join_date:'1999-01-01',status:'active',payment_status:'paid'}
];
window.MemberCustomerProfile={open:id=>window.profileOpened=id};
window.fetch=async()=>({json:async()=>({success:true,transactions:[
 {transaction_date:'2026-03-02',item_name:'Årsmedlem – fornyelse',selling_price:250,payment_method:'vipps',payment_status:'completed',ledger_status:'active'},
 {transaction_date:'2026-03-01',item_name:'Annullert betaling',selling_price:250,payment_method:'vipps',payment_status:'completed',ledger_status:'void'}
]})});
${extract('memberLocalDateKey')}${extract('memberIsExpiredByDate')}${extract('renderMembersTable')}${extract('applyMemberFilters')}${extract('toggleMemberTransactions')}${extract('toggleMemberAddress')}${extract('toggleExcelExportPanel')}
</script></html>`);
browser(fixture,`(async()=>{
 const assert=(value,msg)=>{if(!value)throw Error(msg)};
 applyMemberFilters();
 const rows=document.getElementById('members-table-body');
 assert(rows.querySelectorAll(':scope>tr').length===2,'Legacy member rows missing');
 assert(document.querySelector('[onclick*="copyMemberLink"]')&&document.querySelector('[data-open-customer-contacts]'),'Membership link or secondary contacts lost');
 document.getElementById('excel-export-toggle').click();
 assert(document.getElementById('excel-export-panel').style.display!=='none'&&document.querySelectorAll('.excel-field-check').length>=10,'Excel export fields lost');
 document.getElementById('excel-export-toggle').click();
 document.querySelector('.member-profile-open').click();assert(profileOpened==='two'||profileOpened==='one','Shared profile editor not reachable');
 const search=document.getElementById('member-search-input');search.value='Anna Test';applyMemberFilters();
 assert(document.getElementById('members-list-count').textContent==='Viser 1 av 2 medlemmer','Full-name filter failed');
 const row=rows.querySelector('tr'),button=row.querySelector('[onclick*="toggleMemberTransactions"]');
 await toggleMemberTransactions('one',button);
 assert(document.querySelector('.member-tx-row').textContent.includes('250'),'Payment history lost');
 const summary=document.querySelector('.member-tx-row strong').textContent;
 assert(summary.includes('250')&&!summary.includes('500'),'Annulled payment counted in total');
 assert(document.querySelector('.tx-table').textContent.includes('Annullert'),'Annulled history disappeared');
 const txHead=document.querySelector('.tx-table thead');
 assert(getComputedStyle(txHead).display!=='none','Mobile payment history has no column labels');
 assert(document.documentElement.scrollWidth<=innerWidth+1,'Member list overflows horizontally');
 assert(!errors.length,errors.join('; '));
 // Leave the compact two-member list visible in screenshots.
 search.value='';applyMemberFilters();
 return {passed:true,width:innerWidth,legacyList:true,export:true,link:true,contacts:true,profile:true,filter:true,payments:true};
})()`,[1280,390,320]).catch(error=>{console.error(error);process.exitCode=1;});
