const browser = require('./chromium_fixture');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const fields = {
    first_name: 'Ingrid', last_name: 'Haugen', email: 'ingrid@example.no', phone: '+47 900 11 222',
    date_of_birth: '1987-04-12', company_name: '', address_street: 'Bryggeveien 8',
    address_city: 'Bergen', address_zip: '5003', address_country: 'Norge',
    customer_type: 'person', status: 'active', notes: 'Avtalt kontakt på dagtid.'
};

const checks = `(async()=>{
 const check=(value,message)=>{if(!value)throw Error(message)};
 const wait=async(fn,message)=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error(message)};
  let confirms=false, confirmCalls=0, requestCount=0, postCount=0, lastBody=null,reloads=0;
 window.loadMembers=async()=>{reloads++};
 window.confirm=()=>{confirmCalls++;return confirms};
 let workspaceSurface=null;
  const previewMode=window.fixtureMode!=='legacy';
  let previewDialog=null,previewBody=null,membershipSurface=null;
  if(previewMode){
    document.body.classList.add('portal-wpreview');
    if(window.fixtureMode==='expwebpreview')document.body.classList.add('portal-expwebpreview');
    previewDialog=document.createElement('dialog');previewDialog.id='pwp-dialog';previewDialog.open=true;
    const previewTitle=document.createElement('h2');previewTitle.id='pwp-dialog-title';previewTitle.textContent='Medlemmer Fjordvik';
    previewBody=document.createElement('div');previewBody.id='pwp-dialog-body';previewBody.style.cssText='max-height:70vh;overflow-y:auto';
    membershipSurface=document.createElement('div');membershipSurface.id='membership-members';
    const planScope=document.createElement('select');planScope.id='member-plan-filter';planScope.disabled=true;
    planScope.add(new Option('Valgt plan','plan-9',true,true));membershipSurface.append(planScope);
    previewBody.append(membershipSurface);previewDialog.append(previewTitle,previewBody);document.body.append(previewDialog);
    workspaceSurface={element:membershipSurface,title:'Medlemmer Fjordvik',options:{}};
    window.PortalWorkspace={
      showTemporary(element,title,options){if(workspaceSurface?.element===membershipSurface)document.body.append(membershipSurface);else workspaceSurface?.element?.remove();previewBody.replaceChildren(element);previewDialog.open=true;workspaceSurface={element,title,options};return true},
      show(element,title){previewBody.replaceChildren(element);previewDialog.open=true;workspaceSurface={element,title,options:{}};return true},
      close(force){if(!workspaceSurface)return true;if(!force&&!workspaceSurface.options.beforeClose?.())return false;const old=workspaceSurface;old.element.remove();workspaceSurface=null;previewDialog.open=false;old.options.onClose?.();return true}
    };
  }
 const originalFetch=window.fetch;
 window.fetch=async(url,options={})=>{
   if(String(url).startsWith('/api/member_customer_profile.php')){
     if(options.method==='POST'){
       postCount++;lastBody=JSON.parse(options.body);
      } else requestCount++;
   }
    return originalFetch(url,options);
 };
 try{
   await window.MemberCustomerProfile.open(27);
   await wait(()=>document.querySelector('#mcp-first_name')?.value==='Ingrid','profile GET');
   check(requestCount===1,'Fresh profile fetched on open');
   check(document.querySelector('[data-system-field="customer_code"] dd').textContent==='K-0042','system code read-only metadata');
   check(document.querySelector('#mcp-first_name').maxLength===255&&document.querySelector('#mcp-notes').maxLength===5000,'field limits applied');
    const today=new Date();
    const todayKey=[today.getFullYear(),String(today.getMonth()+1).padStart(2,'0'),String(today.getDate()).padStart(2,'0')].join('-');
    check(document.querySelector('#mcp-date_of_birth').max===todayKey,'birth date cannot be later than today');
    const longEditor=document.querySelector('.mcp-editor');
    longEditor.style.minHeight='1250px';
    const scrollSurface=previewMode?previewBody:document.querySelector('.mcp-modal .modal-body');
    const saveRect=()=>document.querySelector('[data-profile-save]').getBoundingClientRect();
    scrollSurface.scrollTop=0;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    check(saveRect().bottom>0&&saveRect().top<innerHeight,'save button visible at top of long editor');
    scrollSurface.scrollTop=scrollSurface.scrollHeight;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    check(saveRect().bottom>0&&saveRect().top<innerHeight,'save button visible at end of long editor');
    scrollSurface.scrollTop=0;
   const name=document.querySelector('#mcp-first_name');
   name.value='Ingrid Marie';name.dispatchEvent(new Event('input',{bubbles:true}));
   const notes=document.querySelector('#mcp-notes');notes.value='Oppdatert tekst';notes.dispatchEvent(new Event('input',{bubbles:true}));
    if(previewMode) check(!window.PortalWorkspace.close(),'dirty outer preview close is guarded');
    else document.querySelector('.mcp-modal-header .btn-close').click();
   check(name.value==='Ingrid Marie'&&notes.value==='Oppdatert tekst','cancelled close retains draft');
   check(confirmCalls===1,'dirty close confirmation invoked');
   document.querySelector('[data-profile-save]').click();
    await wait(()=>postCount===1&&document.querySelector('.mcp-message').textContent.includes('Midlertidig lagringsfeil'),'save error displayed');
    check(name.value==='Ingrid Marie'&&notes.value==='Oppdatert tekst','save error keeps all user input');
   check(lastBody.version==='v1'&&lastBody.csrf_token==='token-1','version and csrf submitted');
   check(lastBody.fields.first_name==='Ingrid Marie'&&lastBody.fields.notes==='Oppdatert tekst','complete field batch submitted');
    await wait(()=>!document.querySelector('[data-profile-save]').disabled,'save controls re-enabled after API error');
    document.querySelector('[data-profile-save]').click();
    await wait(()=>postCount===2&&document.querySelector('.mcp-message').textContent.includes('endret siden'),'stale version error displayed');
    check(name.value==='Ingrid Marie'&&notes.value==='Oppdatert tekst','409 keeps all user input');
    await wait(()=>!document.querySelector('[data-profile-save]').disabled,'save controls re-enabled after stale version');
    confirms=true;
    if(previewMode) check(window.PortalWorkspace.close(),'confirmed dirty preview close');
    else document.querySelector('.mcp-modal-header .btn-close').click();
    await wait(()=>!document.querySelector('.mcp-editor'),'confirmed close removes editor');
    if(previewMode) {
      check(previewDialog.open&&previewBody.contains(membershipSurface),'profile close returns to the scoped membership list');
      check(document.getElementById('member-plan-filter').value==='plan-9'&&document.getElementById('member-plan-filter').disabled,'selected plan scope is retained');
    }
    await window.MemberCustomerProfile.open(27);
    await wait(()=>requestCount===2&&document.querySelector('#mcp-first_name')?.value==='Ingrid','fresh read after conflict');
    document.querySelector('#mcp-first_name').value='Ingrid Marie';
    document.querySelector('#mcp-date_of_birth').value='1988-02-29';
    document.querySelector('#mcp-address_zip').value='0123';
    const submit=document.querySelector('[data-profile-save]');submit.click();submit.click();
    await wait(()=>postCount===3&&reloads===1&&!document.querySelector('.mcp-editor'),'successful save closes editor and refreshes member list');
    check(lastBody.fields.date_of_birth==='1988-02-29'&&lastBody.fields.address_zip==='0123','birth date/postcode payload');
    if(previewMode)check(previewDialog.open&&previewBody.contains(membershipSurface),'successful save returns to membership list');
    await window.MemberCustomerProfile.open(27);
    await wait(()=>requestCount===3&&document.querySelector('#mcp-first_name')?.value==='Ingrid Marie','saved profile reread');
    check(document.querySelector('#mcp-date_of_birth').value==='1988-02-29'&&document.querySelector('#mcp-address_zip').value==='0123','saved date/postcode restored');
   check(document.documentElement.scrollWidth<=innerWidth+1,'no horizontal page overflow');
     return {passed:true,width:innerWidth,requestCount,postCount,reloads,previewMode};
 }catch(error){return {passed:false,error:error.stack}}
})()`;

function fixtureServer() {
    const postCounts=new Map();
    const stored=new Map();
    let activeMemberId='27';
    const profile=(memberId,extra)=>({...fields,...stored.get(String(memberId)),...extra,customer_id:91,member_id:memberId,customer_code:'K-0042',source:'membership',
        customer_age:39,payment_status:'paid',created_at:'2021-03-05 12:00:00',updated_at:'2026-02-04 10:20:00'});
    return http.createServer((req, res) => {
        if (req.url.startsWith('/api/member_customer_profile.php')) {
            const send=(status,body)=>res.writeHead(status,{'Content-Type':'application/json','X-Profile-Member':activeMemberId}).end(JSON.stringify(body));
            if(req.method==='GET') {
                activeMemberId=new URL(req.url,'http://127.0.0.1').searchParams.get('member_id')||'27';
                return send(200,{success:true,profile:profile(activeMemberId,{}),version:'v1',csrf_token:'token-1'});
            }
            let body='';
            req.on('data',chunk=>{body+=chunk});
            req.on('end',()=>{
                const input=JSON.parse(body);
                const memberId=String(input.member_id);
                const postCount=(postCounts.get(memberId)||0)+1;
                postCounts.set(memberId,postCount);
                if(memberId==='27'&&postCount===1) return send(500,{success:false,message:'Midlertidig lagringsfeil. Prøv igjen.'});
                if(memberId==='27'&&postCount===2) return send(409,{success:false,message:'Profilen er endret siden den ble åpnet.'});
                stored.set(memberId,input.fields);
                return send(200,{success:true,changed:true,version:'v2',csrf_token:'token-2',profile:profile(memberId,input.fields)});
            });
            return;
        }
        if (req.url === '/assets/member-customer-profile.js') {
            res.writeHead(200, {'Content-Type':'text/javascript'}).end(fs.readFileSync(path.join(process.cwd(),'assets/member-customer-profile.js')));
            return;
        }
        if (req.url === '/assets/member-customer-profile.css') {
            res.writeHead(200, {'Content-Type':'text/css'}).end(fs.readFileSync(path.join(process.cwd(),'assets/member-customer-profile.css')));
            return;
        }
        const mode=new URL(req.url,'http://127.0.0.1').searchParams.get('mode')||'legacy';
        res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'}).end(`<!doctype html><html lang="no"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/assets/member-customer-profile.css"><style>.mcp-modal{position:fixed;inset:0;overflow:auto}.mcp-modal .modal-dialog{margin:0 auto;max-height:100vh}.mcp-modal .modal-content{display:flex;flex-direction:column;max-height:100vh}.mcp-modal .modal-body{overflow-y:auto;min-height:0}</style></head><body><main style="width:min(100%,900px);margin:auto"><button id="open" type="button" onclick="MemberCustomerProfile.open(27,this)">Rediger profil</button></main><script>window.fixtureMode=${JSON.stringify(mode)}</script><script src="/assets/member-customer-profile.js"></script></body></html>`);
    });
}

(async()=>{
    for (const mode of ['legacy','wpreview','expwebpreview']) for (const width of [390,1280]) {
        const server=fixtureServer();
        await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
        try { console.log('Customer profile mode:',mode);await browser(`http://127.0.0.1:${server.address().port}/?mode=${mode}`,checks,[width]); }
        finally { await new Promise(resolve=>server.close(resolve)); }
    }
})().catch(error=>{console.error(error);process.exitCode=1});
