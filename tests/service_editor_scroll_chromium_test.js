const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const browser=require('./chromium_fixture');
const bootstrapCss=fs.readFileSync(process.env.BOOTSTRAP_TEST_CSS,'utf8');
const bootstrapJs=fs.readFileSync(process.env.BOOTSTRAP_TEST_BUNDLE,'utf8');
const source=fs.readFileSync('modules/reservations_content.php','utf8');
const modal=source.slice(source.indexOf('<div class="modal fade" id="createServiceModal"'),source.indexOf('<div class="modal fade" id="addStaffModal"'));
const functions=source.slice(source.indexOf('async function editService('),source.indexOf('async function goToServiceShareLink('));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'services-editor-scroll-'));
const fixture=path.join(dir,'index.html');
fs.writeFileSync(fixture,`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<style>${bootstrapCss}${source.match(/<style>([\s\S]*?)<\/style>/)[1]}
${fs.readFileSync('assets/portal-website-preview.css','utf8')}
${fs.readFileSync('assets/dashboard-module-theme.css','utf8')}
#portal-legacy{display:none}body{margin:0}</style>
<body class="portal-wpreview portal-expwebpreview dashboard-module-theme"><div id="portal-legacy">${modal}</div>
<dialog id="pwp-dialog"><div class="pwp-dialog-shell"><header class="pwp-dialog-head"><h2 id="pwp-dialog-title"></h2><button id="pwp-dialog-close">Lukk</button></header><div id="pwp-dialog-body"></div></div></dialog>
<script>${bootstrapJs}</script><script>
let allServices=[{id:'service',name:'Renhold',requires_address:false,is_active:1}],allPaymentMethods=['cash'],allStaff=[{}],saved=[];
function renderPaymentMethodsCheckboxes(){}
function renderStaffCheckboxes(){document.getElementById('service-staff-checkboxes').innerHTML=Array.from({length:20},(_,i)=>'<p>Ansatt '+(i+1)+'</p>').join('')}
function loadServices(){}function alert(message){throw Error(message)}
fetch=async(url,options)=>({ok:true,json:async()=>url.includes('get_entity_form_fields')?{success:true,csrf_token:'token'}:(saved.push(JSON.parse(options.body)),{success:true})});
${functions}
</script><script>${fs.readFileSync('assets/portal-preview-workspace.js','utf8')}</script>`);
browser(fixture,`(async()=>{
 const wait=()=>new Promise(r=>setTimeout(r,120));
 const check=(ok,message)=>{if(!ok)throw Error(message)};
 const button=()=>document.querySelector('#createServiceModal [onclick="saveService()"]');
 const visible=(el)=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight};
 await editService('service');await wait();
 const dialog=document.getElementById('pwp-dialog'),scroller=document.getElementById('pwp-dialog-body');
 check(dialog.open,'Real Bootstrap show embedded in preview');
 check(scroller.scrollHeight>scroller.clientHeight,'Long service form scrolls');
 scroller.scrollTop=scroller.scrollHeight;await wait();
 check(visible(button()),'Preview save reachable at bottom');
 scroller.dispatchEvent(new Event('touchmove',{bubbles:true}));
 scroller.dispatchEvent(new Event('pointerup',{bubbles:true}));
 check(dialog.open,'Scrolling and releasing does not close');
 document.querySelector('#service-required-address').value='1';button().click();await wait();
 check(saved.at(-1).requires_address===true&&!dialog.open,'Save persists company mode and closes');
 document.body.classList.remove('portal-wpreview');
 document.getElementById('createServiceModal').classList.remove('pwp-module-modal');
 await editService('service');await wait();
 const direct=document.getElementById('createServiceModal');
 check(direct.classList.contains('show'),'Direct Bootstrap modal visible');
 direct.scrollTop=direct.scrollHeight;await wait();
 check(visible(button()),'Direct save reachable at bottom');
 direct.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));
 direct.dispatchEvent(new MouseEvent('click',{bubbles:true}));
 await wait();
 check(direct.classList.contains('show'),'Backdrop click cannot dismiss editor');
 document.querySelector('#service-required-address').value='0';button().click();await wait();
 check(saved.at(-1).requires_address===false,'Direct save persists customer mode');
 check(document.documentElement.scrollWidth<=innerWidth,'No horizontal overflow');
 return {passed:true,width:innerWidth,height:innerHeight,embeddedScroll:true,directScroll:true,save:true};
})()`,[1280,390,320],{height:560}).catch(error=>{console.error(error);process.exitCode=1});
