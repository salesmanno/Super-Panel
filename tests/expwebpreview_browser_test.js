const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),https=require('node:https');
const {execFileSync}=require('node:child_process');
const browser=require('./chromium_fixture');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'exp-preview-browser-'));
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',dir+'/key.pem','-out',dir+'/cert.pem',
    '-days','1','-subj','/CN=127.0.0.1'],{stdio:'ignore'});
const tls={key:fs.readFileSync(dir+'/key.pem'),cert:fs.readFileSync(dir+'/cert.pem')};
const channel='a'.repeat(48), token='b'.repeat(64);
let portalOrigin,customerOrigin,loads=0,tracked=0;
const css=fs.readFileSync('assets/portal-website-preview.css','utf8')+fs.readFileSync('assets/expwebpreview.css','utf8');
const controller=fs.readFileSync('assets/expwebpreview.js','utf8');
const bridge=fs.readFileSync('docs/expwebpreview-customer/bridge.js','utf8');
const portal=https.createServer(tls,(req,res)=>{
    if(req.url==='/api/expwebpreview_start.php'){
        res.setHeader('Content-Type','application/json');
        res.end(JSON.stringify({success:true,entry:customerOrigin+'/__expwebpreview/entry.php',
            origin:customerOrigin,channel,token,expires_at:Math.floor(Date.now()/1000)+1200}));return;
    }
    if(req.url.startsWith('/api/change')){
        res.setHeader('Content-Type','application/json');
        if(req.url==='/api/change')res.setHeader('X-Portal-Changed','1');
        res.end(JSON.stringify({success:req.url!=='/api/change-failed'}));return;
    }
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.end(`<!doctype html><meta name="viewport" content="width=device-width"><style>body{margin:0}${css}</style>
    <body class="portal-wpreview portal-expwebpreview"><section id="portal-website-preview">
    <div id="exp-preview-stage"><iframe id="exp-preview-frame" name="exp-preview-frame" title="Preview" sandbox="allow-scripts allow-same-origin allow-forms allow-modals" hidden></iframe>
    <section id="exp-preview-loading" role="status"><div class="exp-loader-mark"><span></span><span></span><span></span></div>
    <p class="exp-eyebrow">EKTE KUNDESIDE · FORHÅNDSVISNING</p><h1 id="exp-preview-heading"></h1><p id="exp-preview-status"></p><button id="exp-preview-retry" hidden>Prøv igjen</button><a id="exp-preview-legacy" href="/pages/company_dashboard.php?portal_view=legacy" target="_top" hidden>Åpne i legacy</a></section></div>
    <div class="pwp-island"><button data-pwp-mode="read">Se på</button><button data-pwp-mode="edit">Rediger</button><button id="pwp-new">＋ Ny</button><button id="exp-preview-disable">Disable</button></div>
    <button id="exp-preview-enable">Enable ↗</button><div id="exp-preview-badge"><span></span><span id="exp-preview-state"></span></div>
    <div id="pwp-create-menu" hidden></div><button data-pwp-admin-open hidden>Admin</button>
    <script id="pwp-data" type="application/json">${JSON.stringify({payment_csrf:'fixture',company:{header_bg_color:'#294f87'}})}</script>
    </section><script>
    window.selections=[];window.PortalWorkspace={canLeaveSettings:()=>true,close:()=>true};
    window.currentPage='home';window.PortalLivePreview={open:(type,id)=>selections.push({type,id}),setPage:page=>{currentPage=page},leaveSettings:page=>{currentPage=page}};
    window.addEventListener('message',event=>{if(event.origin==='${customerOrigin}'&&event.data.testState)window.testState=event.data.testState;});
    ${controller}
    </script>`);
});
const customer=https.createServer(tls,(req,res)=>{
    if(req.url==='/__expwebpreview/entry.php'){
        req.resume();req.on('end',()=>{res.writeHead(303,{Location:'/story?sort=new&_exp_preview='+channel+'#anchor'});res.end();});return;
    }
    if(req.url==='/__expwebpreview/bridge.js'){res.setHeader('Content-Type','application/javascript');res.end(bridge);return;}
    if(req.url.startsWith('/api/count')){
        if(req.headers['x-exp-preview-context']!==channel)tracked++;
        res.setHeader('Content-Type','application/json');res.end(JSON.stringify({success:true}));return;
    }
    if(req.url==='/metrics'){res.setHeader('Access-Control-Allow-Origin',portalOrigin);res.setHeader('Content-Type','application/json');res.end(JSON.stringify({loads,tracked}));return;}
    loads++;
    const config={channel,portalOrigin,expiresAt:Math.floor(Date.now()/1000)+1200,trackingSuppressed:true,writesBlocked:true};
    res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Cache-Control','no-store');
    res.end(`<!doctype html><html data-exp-page="services"><meta name="viewport" content="width=device-width">
    <script id="exp-customer-context" type="application/json">${JSON.stringify(config)}</script><script>${bridge}</script>
    <style>body{margin:0;background:#dfedf9;color:#16364d;font-family:system-ui}header{background:#294f87;color:white;padding:45px 30px}nav{padding:20px;background:white}
    main{padding:35px;max-width:1000px;margin:auto}article{display:flex;gap:22px;padding:25px;border:1px solid #b4c8db;background:#ffffff6b;border-radius:12px;margin-bottom:18px}h1{font-size:30px}article strong{font-size:22px}article .image{width:100px;height:100px;background:#294f8720;border-radius:8px}button{border:0;padding:12px 18px;background:#294f87;color:white;border-radius:6px}a{color:#294f87}</style>
    <header><h2>Testbedrift · ekte kundeside</h2></header><nav><a data-exp-nav="home" href="/">Hjem</a> · <a data-exp-nav="services" href="/services">Tjenester</a></nav>
    <main><h1>Tjenester</h1><p>Original visning i en egen origin. Ingen rekonstruerte kundekort.</p>
    <article data-exp-type="events" data-exp-id="event-1" tabindex="0"><div class="image"></div><div><strong>Et arrangement</strong><p>Fredag 27. november · 19:00</p><button id="ordinary">Se arrangement</button></div></article>
    <article><div class="image"></div><div><strong>Utleie</strong><p>Lokaler og tjenester fra bedriften.</p></div></article>
    <div style="height:1300px"></div><p id="anchor">Mer innhold</p></main>
    <script>
    document.getElementById('ordinary').onclick=()=>{fetch('/api/count')};
    window.addEventListener('message',event=>{
      if(event.origin!=='${portalOrigin}'||event.source!==parent)return;
      if(event.data.testCommand==='select')document.getElementById('ordinary').click();
      if(event.data.testCommand==='scroll')scrollTo(0,420);
      if(event.data.testCommand==='report')parent.postMessage({testState:{path:location.pathname+location.search+location.hash,scroll:scrollY}},'${portalOrigin}');
    });
    </script>`);
});
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve('https://127.0.0.1:'+server.address().port)));
(async()=>{
    portalOrigin=await listen(portal);customerOrigin=await listen(customer);
    const checks=`(async()=>{
        const wait=async fn=>{for(let n=0;n<120;n++){if(await fn())return;await new Promise(r=>setTimeout(r,50));}throw Error('Timed out');};
        const check=(ok,message)=>{if(!ok)throw Error(message);};
        const frame=document.getElementById('exp-preview-frame');
        await wait(()=>document.body.classList.contains('exp-is-ready'));
        check(getComputedStyle(document.getElementById('exp-preview-enable')).display==='none','Enable is hidden while island is active');
        check(document.getElementById('exp-preview-legacy').hidden,'legacy option is hidden on successful connection');
        const metrics=()=>fetch('${customerOrigin}/metrics').then(r=>r.json());
        // Customer fixture exposes read-only, loopback test metrics through CORS below.
        const initial=await metrics();
        frame.contentWindow.postMessage({scope:'salesman-exp-preview',version:1,channel:'${channel}',type:'admin',enabled:true},'${customerOrigin}');
        // Drive the real bridge via a fixture-only command listener, not DOM access across origins.
        const command=type=>frame.contentWindow.postMessage({testCommand:type},'${customerOrigin}');
        command('select');
        await wait(()=>selections.length===1);
        check(selections[0].id==='event-1','correct source object selected');
        document.getElementById('exp-preview-disable').click();
        check(document.body.classList.contains('exp-is-disabled'),'Disable toggles mode');
        check(getComputedStyle(document.querySelector('.pwp-island')).display==='none','island hidden');
        const enable=document.getElementById('exp-preview-enable').getBoundingClientRect();
        check(enable.right<=innerWidth && enable.left>=0 && enable.top>=0,'Enable always visible');
        command('select');
        await new Promise(r=>setTimeout(r,150));
        check(selections.length===1,'disabled selection goes to customer handler');
        document.getElementById('exp-preview-enable').click();
        check(currentPage==='services','Enable preserves current service page and New-menu context');
        check(getComputedStyle(document.getElementById('exp-preview-enable')).display==='none','Enable hides again after activation');
        command('scroll');
        await new Promise(r=>setTimeout(r,100));
        await fetch('/api/change-noop',{method:'POST'});
        await new Promise(r=>setTimeout(r,600));
        check((await metrics()).loads===initial.loads,'unchanged save does not reload');
        await fetch('/api/change-failed',{method:'POST'});
        await new Promise(r=>setTimeout(r,600));
        check((await metrics()).loads===initial.loads,'failed save does not reload');
        await Promise.all([fetch('/api/change',{method:'POST'}),fetch('/api/change',{method:'POST'})]);
        await wait(async()=> (await metrics()).loads===initial.loads+1);
        await wait(()=>document.body.classList.contains('exp-is-ready') && document.getElementById('exp-preview-loading').hidden);
        check((await metrics()).tracked===0,'customer interaction and reload do not count');
        command('report');
        await wait(()=>window.testState);
        check(testState.path.includes('/story?sort=new')&&testState.path.endsWith('#anchor'),'same path query hash');
        check(Math.abs(testState.scroll-420)<20,'scroll restored');
        const selectionCount=selections.length;
        window.dispatchEvent(new MessageEvent('message',{origin:'https://evil.test',source:frame.contentWindow,data:{scope:'salesman-exp-preview',version:1,channel:'${channel}',type:'select',objectType:'events',id:'event-evil'}}));
        await new Promise(r=>setTimeout(r,100));
        check(selections.length===selectionCount,'wrong origin ignored');
        document.getElementById('exp-preview-disable').click();
        await new Promise((resolve,reject)=>{
            const request=new XMLHttpRequest();
            request.open('POST','/api/change');request.onload=resolve;request.onerror=reject;request.send();
        });
        await wait(async()=> (await metrics()).loads===initial.loads+2);
        await wait(()=>document.getElementById('exp-preview-loading').hidden);
        check(document.body.classList.contains('exp-is-disabled'),'disabled state survives XHR-triggered reload');
        check(getComputedStyle(document.querySelector('.pwp-island')).display==='none','island stays hidden after reload');
        document.getElementById('exp-preview-enable').click();
        window.dispatchEvent(new MessageEvent('message',{origin:'${customerOrigin}',source:frame.contentWindow,data:{scope:'salesman-exp-preview',version:1,channel:'${channel}',type:'error',message:'Fixture connection failed'}}));
        check(!document.getElementById('exp-preview-legacy').hidden,'connection failure offers legacy');
        check(document.getElementById('exp-preview-legacy').target==='_top','legacy opens outside loading wrapper');
        return {passed:true,width:innerWidth,checks:'real cross-origin iframe, bridge, Disable/Enable, committed/noop/failed save, reload coalescing, same URL, scroll, no counting, forged origin'};
    })()`;
    await browser(portalOrigin,checks,[1280,390],{outputDir:dir,ignoreCertificateErrors:true});
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{portal.close();customer.close();});
