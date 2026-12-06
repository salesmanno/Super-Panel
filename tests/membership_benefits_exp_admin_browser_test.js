// Real benefits markup and script; isolated fixture server, never live customer APIs.
const browser=require('./chromium_fixture');
const {createFixtureServer}=require('./membership_benefits_fixture_server');
const fs=require('node:fs'),assert=require('node:assert/strict');
// The isolated fixture supplies the component directly. Also guard the production
// module include: hiding the header subtab must not remove the island's editor.
const membershipTemplate=fs.readFileSync('modules/membership_content.php','utf8');
assert.match(membershipTemplate, /^include_once __DIR__ \. '\/membership_benefits\.php';$/m,
 'Membership must load the benefits editor in expwebpreview as well as legacy');
const checks=`(async()=>{
 const check=(v,m)=>{if(!v)throw Error(m)};
 const wait=async(fn)=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error('Timed out');};
 let failSave=false;
 const originalFetch=window.fetch;
 window.fetch=async(url,options)=>{
   if(failSave&&String(url).includes('save_membership'))
     return new Response(JSON.stringify({success:false,message:'Testfeil'}),{status:503,headers:{'Content-Type':'application/json'}});
   return originalFetch(url,options);
 };
 await wait(()=>document.querySelector('[data-mb-admin-item="rental-1"]'));
 const overview=document.getElementById('mb-admin-overview');
 check(!overview.hidden&&!overview.querySelector('details'),'Direct admin list, not another collapsible preview');
 check(!document.querySelector('.mb-site-top,.mb-site-nav,.mb-feature,.mb-card'),'No second customer-site rendering');
 check(document.getElementById('mb-catalog').hidden,'Old simulator is hidden');
 for(const selector of ['.mb-viewport','#mb-plan-select','.mb-preview-note'])
   check(getComputedStyle(document.querySelector(selector)).display==='none','Irrelevant simulator control visible: '+selector);
 check(!document.querySelector('[data-mb-admin-item="expired-event"],[data-mb-admin-item="no-signup"],[data-mb-admin-item="membership-1"]'),'Only eligible services');
 check(!document.querySelector('[data-mb-admin-item="hidden-1"]'),'Hidden offers filtered by default');
 document.getElementById('mb-show-hidden').click();
 check(document.querySelector('[data-mb-admin-item="hidden-1"]'),'Hidden offers remain editable');
 check(overview.textContent.includes('15 %')&&overview.textContent.includes('Familiemedlem'),'Saved rules and plans remain visible');
 document.querySelector('[data-mb-admin-item="rental-1"]').click();
 check(!document.getElementById('mb-dialog').hidden,'Real benefit editor opens');
 const exclusive=document.getElementById('mb-member-exclusive');
 failSave=true;exclusive.click();
 await wait(()=>!exclusive.disabled);
 check(exclusive.checked&&document.getElementById('mb-exclusive-status').dataset.state==='error','Failed save restores value and reports error');
 failSave=false;exclusive.click();await wait(()=>!exclusive.disabled);
 check(!exclusive.checked,'Existing editor still saves access changes');
 document.querySelector('[data-plan-row="11"] [data-plan-id]').click();
 const value=document.getElementById('mb-value');value.value='20';value.dispatchEvent(new Event('input',{bubbles:true}));
 document.getElementById('mb-apply').click();
 await wait(()=>!document.getElementById('mb-save-feedback').hidden&&overview.textContent.includes('20 %'));
 check(overview.textContent.includes('20 %'),'Saved benefit updates administrative list');
 document.querySelector('#mb-dialog [data-mb-close]').click();
 document.getElementById('membership-benefits').style.display='none';
 await window.MembershipBenefits.openProduct('event-1');
 check(!document.getElementById('mb-dialog').hidden,'Island can open benefits while the membership section stays hidden');
 check(document.getElementById('membership-benefits').style.display==='none','Opening benefits does not expose a header subtab or simulator');
 check(document.getElementById('mb-editor-title').textContent.length>0,'Selected product editor is populated');
 document.querySelector('#mb-dialog [data-mb-close]').click();
 document.getElementById('membership-benefits').style.display='';
 check(document.documentElement.scrollWidth<=innerWidth+1,'No horizontal page overflow');
 for(const button of overview.querySelectorAll('[data-mb-admin-item]')){
   const b=button.getBoundingClientRect();
   check(b.width>0&&b.left>=0&&b.right<=innerWidth+1&&b.height>=44,'Visible list controls fit viewport and touch targets');
 }
 return {passed:true,width:innerWidth};
})()`;
const failureChecks=`(async()=>{
 for(let i=0;i<100&&!document.querySelector('[data-mb-retry]');i++)await new Promise(r=>setTimeout(r,20));
 if(!document.querySelector('[data-mb-retry]')||document.querySelector('[data-mb-demo]')||!document.getElementById('mb-admin-overview').hidden)
   throw Error('Load failure must offer retry, not a demo or stale list');
 document.cookie='membership_fixture_fail=; Max-Age=0; Path=/';
 document.querySelector('[data-mb-retry]').click();
 for(let i=0;i<100&&document.getElementById('mb-admin-overview').hidden;i++)await new Promise(r=>setTimeout(r,20));
 if(document.getElementById('mb-admin-overview').hidden)throw Error('Retry did not restore admin list');
 return {passed:true,width:innerWidth,failureRecovery:true};
})()`;
(async()=>{
 for(const width of [320,390,1280]){
   const server=createFixtureServer();
   await new Promise(r=>server.listen(0,'127.0.0.1',r));
   try{await browser('http://127.0.0.1:'+server.address().port+'/?view=exp#membership-benefits',checks,[width],{height:560});}
   finally{await new Promise(r=>server.close(r));}
 }
 const server=createFixtureServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{await browser('http://127.0.0.1:'+server.address().port+'/?view=exp&fail=1#membership-benefits',failureChecks,[390],{height:560});}
 finally{await new Promise(r=>server.close(r));}
})().catch(error=>{console.error(error);process.exitCode=1});
