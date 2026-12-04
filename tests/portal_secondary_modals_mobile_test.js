// Real PHP modal markup and Bootstrap, with no production sessions or writes.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const browser=require('./chromium_fixture');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'portal-secondary-modals-'));
const modules=Object.fromEntries(['events','rental','economy'].map(key=>[key,fs.readFileSync('modules/'+key+'_content.php','utf8').replace(/<\?php[\s\S]*?\?>/g,'')]));
const styles=Object.values(modules).map(source=>[...source.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m=>m[1]).join('\n')).join('\n');
const ids={editEventModal:'events',rejectionReasonModal:'events',rentalModal:'rental',rentalOverviewModal:'rental',addTransactionModal:'economy',economyTransactionModal:'economy'};
const fixture=path.join(dir,'index.html');
fs.writeFileSync(fixture,`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<style>${fs.readFileSync(process.env.BOOTSTRAP_TEST_CSS,'utf8')}${styles}
${['dashboard-module-theme','rental-dashboard','events-dashboard','economy-finance','portal-website-preview'].map(name=>fs.readFileSync('assets/'+name+'.css','utf8')).join('\n')}
#portal-legacy{display:none}body{margin:0}</style>
<body class="portal-wpreview portal-expwebpreview dashboard-module-theme"><div id="portal-legacy"></div>
<dialog id="pwp-dialog"><div class="pwp-dialog-shell"><header class="pwp-dialog-head"><h2 id="pwp-dialog-title"></h2><button id="pwp-dialog-close" aria-label="Lukk">×</button></header><div id="pwp-dialog-body"></div></div></dialog>
<script>
window.fixtureErrors=[];addEventListener('error',e=>fixtureErrors.push(e.message));
const sources=${JSON.stringify(modules).replace(/</g,'\\u003c')},ids=${JSON.stringify(ids)};
for(const [id,key] of Object.entries(ids)){
 const parsed=new DOMParser().parseFromString(sources[key],'text/html'),modal=parsed.getElementById(id);
 if(!modal)throw Error('Missing real modal '+id);
 modal.querySelectorAll('script').forEach(node=>node.remove());
 document.getElementById('portal-legacy').appendChild(modal);
}
const fields=document.getElementById('formFieldsContainer');
fields.innerHTML=Array.from({length:15},(_,i)=>'<label class="form-label d-block">Objektopplysning '+i+'<input class="form-control" value="Utleieinformasjon"></label>').join('');
document.getElementById('rentalOverviewModalBody').innerHTML='<h3>Ventende forespørsel</h3><p>Kunde og leieperiode</p>'+Array.from({length:18},()=>'<p>Oppgitt informasjon fra kundens forespørsel</p>').join('');
document.getElementById('economyTransactionDetails').innerHTML='<h3>Betaling</h3><dl>'+Array.from({length:16},(_,i)=>'<dt>Opplysning '+i+'</dt><dd>lang.kundeadresse.med.mange.tegn@example.test</dd>').join('')+'</dl>';
</script><script>${fs.readFileSync(process.env.BOOTSTRAP_TEST_BUNDLE,'utf8')}</script>
<script>${fs.readFileSync('assets/portal-preview-workspace.js','utf8')}</script>`);
const checks=`(async()=>{
 const assert=(ok,message)=>{if(!ok)throw Error(message)},wait=()=>new Promise(r=>setTimeout(r,70));
 const shared=document.getElementById('pwp-dialog'),body=document.getElementById('pwp-dialog-body');
 for(const id of Object.keys(ids)){
  const modal=document.getElementById(id);bootstrap.Modal.getOrCreateInstance(modal).show();await wait();
  assert(shared.open&&shared.contains(modal),'Not in shared window: '+id);
  assert(body.clientHeight>=80,'Content collapsed: '+id);
  assert(body.scrollWidth<=body.clientWidth+2,'Content wider than window: '+id+' '+body.scrollWidth+'/'+body.clientWidth);
  assert(document.documentElement.scrollWidth<=innerWidth+1,'Horizontal page overflow: '+id);
  const footer=modal.querySelector('.modal-footer');
  if(footer){
   body.scrollTop=body.scrollHeight;await wait();
   for(const button of footer.querySelectorAll('button')){
    const box=button.getBoundingClientRect();if(!box.height||getComputedStyle(button).display==='none')continue;
    assert(box.top>=0&&box.bottom<=innerHeight+1,'Footer action unreachable: '+id+' '+button.textContent.trim()+' '+JSON.stringify({top:box.top,bottom:box.bottom,scrollTop:body.scrollTop,scrollHeight:body.scrollHeight,clientHeight:body.clientHeight,modalHeight:modal.getBoundingClientRect().height,dialogHeight:modal.querySelector('.modal-dialog').getBoundingClientRect().height}));
   }
  }
  if(id==='economyTransactionModal'&&innerWidth<=600){
   assert(document.getElementById('economyTransactionDetails').clientWidth>=innerWidth-60,'Transaction details squeezed by navigation arrows');
  }
  document.getElementById('pwp-dialog-close').click();await wait();
  assert(!shared.open,'Close failed: '+id);
 }
 assert(fixtureErrors.length===0,fixtureErrors.join(';'));
 bootstrap.Modal.getOrCreateInstance(document.getElementById('rentalModal')).show();await wait();
 body.scrollTop=body.scrollHeight;await wait();
 const lastField=document.querySelector('#formFieldsContainer label:last-child').getBoundingClientRect();
 const rentalFooter=document.querySelector('#rentalModal .modal-footer').getBoundingClientRect();
 assert(lastField.bottom<=rentalFooter.top+2,'Last rental field hidden behind save actions');
 return{passed:true,width:innerWidth,height:innerHeight,actualModals:Object.keys(ids).length};
})()`;
browser(fixture,checks,[1280,390,320],{height:560}).catch(e=>{console.error(e);process.exitCode=1;});
