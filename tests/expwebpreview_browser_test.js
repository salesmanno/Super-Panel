const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),https=require('node:https');
const {execFileSync}=require('node:child_process');
const browser=require('./chromium_fixture');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'exp-preview-browser-'));
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',dir+'/key.pem','-out',dir+'/cert.pem',
    '-days','1','-subj','/CN=127.0.0.1'],{stdio:'ignore'});
const tls={key:fs.readFileSync(dir+'/key.pem'),cert:fs.readFileSync(dir+'/cert.pem')};
const channel='a'.repeat(48), token='b'.repeat(64);
let portalOrigin,customerOrigin,loads=0,tracked=0,slowPages=0;
let profile={about_us:'Om klubben',address_street:'Testveien 1',address_zip:'4000',address_city:'Stavanger',address_country:'Norge'};
const css=['portal-website-preview','portal-preview-settings','portal-admin-header','portal-admin-workspace','expwebpreview']
    .map(name=>fs.readFileSync('assets/'+name+'.css','utf8')).join('\n');
const header=execFileSync('php',['-r','$previewData=["experimental"=>true,"can_manage_company"=>true,"company"=>["name"=>"Testbedrift"]]; include "includes/portal_preview_control_room.php";'],{encoding:'utf8'})
    .replace('<a href="/auth/logout.php"', ['Memberships','Events','Rental','E-post','Økonomi','Sales','Services']
        .map(name=>'<button type="button">'+name+'</button>').join('')+'<a href="/auth/logout.php"');
const controller=fs.readFileSync('assets/expwebpreview.js','utf8');
const settingsHtml=JSON.parse(execFileSync('php',['tests/fixtures/portal_website_settings.php'],{encoding:'utf8'})).module;
const workspaceClient=fs.readFileSync('assets/portal-preview-workspace.js','utf8');
const headerClient=fs.readFileSync('assets/portal-preview-control-room.js','utf8');
// The deployed customer bridge waits for layout frames before announcing ready.
// A display:none iframe cannot finish that handshake reliably.
const bridge=fs.readFileSync('docs/expwebpreview-customer/bridge.js','utf8')
    .replace('        ready=true;', "        post('layout-waiting');\n        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));\n        ready=true;");
const inlineEditor=fs.readFileSync('docs/expwebpreview-customer/inline-editor.js','utf8');
const contentClient=fs.readFileSync('assets/portal-preview-content.js','utf8');
const portal=https.createServer(tls,(req,res)=>{
    if(req.url==='/api/load_ditt_nettsted_content.php'){
        res.setHeader('Content-Type','text/html; charset=utf-8');res.end(settingsHtml);return;
    }
    if(req.url==='/api/test-slow-refresh'){
        slowPages=2;res.setHeader('Content-Type','application/json');res.end('{"success":true}');return;
    }
    if(req.url==='/api/portal_preview_content.php'){
        res.setHeader('Content-Type','application/json');
        if(req.method==='POST'){
            let raw='';req.on('data',chunk=>raw+=chunk);req.on('end',()=>{
                const input=JSON.parse(raw);
                if(input.values.address_city==='REJECT'){res.statusCode=422;res.end(JSON.stringify({success:false,message:'Kontroller adressen.'}));return;}
                const changed=Object.entries(input.values).some(([key,value])=>profile[key]!==value);
                profile={...profile,...input.values};
                if(changed)res.setHeader('X-Portal-Changed','1');
                res.end(JSON.stringify({success:true,values:profile}));
            });
        }else res.end(JSON.stringify({success:true,values:profile}));
        return;
    }
    if(req.url==='/api/expwebpreview_start.php'){
        res.setHeader('Content-Type','application/json');
        res.end(JSON.stringify({success:true,entry:customerOrigin+'/__expwebpreview/entry.php',
            origin:customerOrigin,channel,token,expires_at:Math.floor(Date.now()/1000)+1200}));return;
    }
    if(req.url.startsWith('/api/portal_customers_ltv.php')){
        res.setHeader('Content-Type','application/json');
        const u=new URL(req.url,portalOrigin);
        const dateFrom=u.searchParams.get('date_from')||'';
        const methods=u.searchParams.get('payment_methods')||'';
        res.end(JSON.stringify({
            success:true,
            payment_methods:['vipps','cash'],
            summary:{total_customers:dateFrom?1:12,total_ltv:dateFrom?500:42000,avg_ltv:dateFrom?500:3500,repeat_rate:50},
            customers:[{id:dateFrom?'cust-2':'cust-1',name:dateFrom?'Ola Hansen':'Kari Nordmann',ltv:dateFrom?500:14850,orders:4,last_active:'14. nov',last_active_iso:dateFrom||'2026-11-14',payment_methods:methods?methods.split(','):['vipps'],badge:'Aktivt medlem'}]
        }));return;
    }
    if(req.url.startsWith('/api/change') || req.url==='/api/portal_promotion.php'){
        res.setHeader('Content-Type','application/json');
        if(req.url==='/api/change' || req.url==='/api/portal_promotion.php')res.setHeader('X-Portal-Changed','1');
        res.end(JSON.stringify({success:req.url!=='/api/change-failed'}));return;
    }
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.end(`<!doctype html><meta name="viewport" content="width=device-width"><style>body{margin:0}${css}</style>
    <body class="portal-wpreview portal-expwebpreview"><section id="portal-website-preview">
    <div id="exp-preview-stage"><iframe id="exp-preview-frame" name="exp-preview-frame" title="Preview" sandbox="allow-scripts allow-same-origin allow-forms allow-modals" hidden></iframe>
    <section id="exp-preview-loading" role="status"><div class="exp-loader-mark"><span></span><span></span><span></span></div>
    <p class="exp-eyebrow">EKTE KUNDESIDE · FORHÅNDSVISNING</p><h1 id="exp-preview-heading"></h1><p id="exp-preview-status"></p><button id="exp-preview-retry" hidden>Prøv igjen</button><a id="exp-preview-legacy" href="/pages/company_dashboard.php?portal_view=legacy" target="_top" hidden>Åpne i legacy</a></section></div>
    ${header}<div class="pwp-island"><button data-pwp-mode="read">Se på</button><button data-pwp-mode="edit">Rediger</button><button id="pwp-new">＋ Ny</button><button id="exp-preview-disable">Disable</button></div>
    <button id="exp-preview-enable">Enable ↗</button><div id="exp-preview-badge"><span></span><span id="exp-preview-state"></span></div>
    <div id="pwp-create-menu" hidden></div><button data-pwp-admin-open hidden>Admin</button>
    <script id="pwp-data" type="application/json">${JSON.stringify({payment_csrf:'fixture',is_supervisor:true,self_staff_id:'staff-1',can_manage_company:true,news:[{id:'news-1',clicks:0}],modules:[],company:{header_bg_color:'#294f87',header_text_color:'#ffffff'}})}</script>
     </section><div id="portal-legacy"><div id="firmaModalTabContent"></div></div>
     <dialog id="pwp-dialog"><div class="pwp-dialog-shell"><header class="pwp-dialog-head"><h2 id="pwp-dialog-title"></h2><button id="pwp-dialog-close">Lukk</button></header><div id="pwp-dialog-body"></div></div></dialog>
     <script>${workspaceClient}
     ${headerClient}
    window.staffOpened=[];window.settingsOpened=[];window.PortalStaff={open:id=>staffOpened.push(id)};
     const realSettings=window.PortalWorkspace.settings;
     window.PortalWorkspace.settings=async(...args)=>{settingsOpened.push(args[0]);return realSettings(...args);};
     window.selections=[];window.promotions=0;window.PortalPromotion={open:()=>{promotions++;}};
    window.currentMode='edit';window.nativeNewsOpened=0;window.nativeServiceOpened=[];
    window.catalogueOpened=0;window.PortalServiceCatalogue={open:()=>catalogueOpened++};
     window.currentPage='home';window.adminOpened=0;
     const realHeaderOpen=window.PortalAdminHeader.open;
     window.PortalAdminHeader.open=()=>{adminOpened++;realHeaderOpen();};
     window.PortalLivePreview={editingMode:()=>currentMode,open:(type,id)=>selections.push({type,id}),setPage:page=>{currentPage=page},leaveSettings:page=>{currentPage=page}};
    window.addEventListener('message',event=>{if(event.origin==='${customerOrigin}'&&event.source===document.getElementById('exp-preview-frame').contentWindow&&event.data.testNativeNews)nativeNewsOpened++;});
    window.addEventListener('message',event=>{if(event.origin==='${customerOrigin}'&&event.source===document.getElementById('exp-preview-frame').contentWindow&&event.data.testNativeService)nativeServiceOpened.push(event.data.testNativeService);});
    window.addEventListener('message',event=>{if(event.origin==='${customerOrigin}'&&event.data.testState)window.testState=event.data.testState;});
    window.addEventListener('message',event=>{
        if(event.origin!=='${customerOrigin}'||event.data.type!=='layout-waiting')return;
        const frame=document.getElementById('exp-preview-frame');
        window.layoutWaitCovered=!frame.hidden&&frame.inert&&frame.getAttribute('aria-hidden')==='true'
            &&!document.getElementById('exp-preview-loading').hidden;
    });
    window.previewTimeouts=[];
    const originalTimeout=window.setTimeout;
    window.setTimeout=(fn,ms,...args)=>{if(ms>=20000&&ms<=90000)previewTimeouts.push(ms);return originalTimeout(fn,ms,...args);};
    ${contentClient}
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
    const responseBody=`<!doctype html><html data-exp-page="${new URL(req.url,customerOrigin).searchParams.get('_exp_page')==='about'?'about':'services'}"><meta name="viewport" content="width=device-width">
    <script id="exp-customer-context" type="application/json">${JSON.stringify(config)}</script><script>${inlineEditor}</script><script>${bridge}</script>
    <style>body{margin:0;background:#dfedf9;color:#16364d;font-family:system-ui}header{background:#294f87;color:white;padding:45px 30px}nav{padding:20px;background:white}
    main{padding:35px;max-width:1000px;margin:auto}article{display:flex;gap:22px;padding:25px;border:1px solid #b4c8db;background:#ffffff6b;border-radius:12px;margin-bottom:18px}h1{font-size:30px}article strong{font-size:22px}article .image{width:100px;height:100px;background:#294f8720;border-radius:8px}button{border:0;padding:12px 18px;background:#294f87;color:white;border-radius:6px}a{color:#294f87}</style>
    <header data-exp-header style="height:96px;box-sizing:border-box;padding:12px"><button data-exp-logo>Testbedrift · logo</button></header><nav><a data-exp-nav="home" href="/">Hjem</a> · <a data-exp-nav="services" href="/services">Tjenester</a> · <a data-exp-nav="about" href="/?_exp_page=about#map">Om oss</a></nav>
    <main><h1>Tjenester</h1><p>Original visning i en egen origin. Ingen rekonstruerte kundekort.</p>
    <article data-exp-type="events" data-exp-id="event-1" tabindex="0"><div class="image"></div><div><strong>Et arrangement</strong><p>Fredag 27. november · 19:00</p><button id="ordinary" data-exp-read>Se arrangement</button></div></article>
    <article data-exp-type="sales" data-exp-id="product-1"><strong>Nettprodukt</strong><button id="native-product" data-exp-read>Se produktet</button></article>
    <article data-exp-type="rental" data-exp-id="unwired-rental"><strong>Uten lesekobling</strong><button>Bestill</button></article>
     <article data-exp-type="news" data-exp-id="news-1"><h2>Original nyhet</h2><div data-exp-type="news" data-exp-id="news-1"><button id="native-news" data-exp-read>Les saken</button></div></article>
    <article><div class="image"></div><div><strong>Utleie</strong><p>Lokaler og tjenester fra bedriften.</p></div></article>
    <p data-exp-edit="about">${profile.about_us}</p><div data-exp-edit="address" style="height:120px;background:#abc">Kart</div>
    <section data-exp-staff-section><article data-exp-type="staff" data-exp-id="staff-1"><strong>Testansatt</strong></article></section>
    <div style="height:1300px"></div><p id="anchor">Mer innhold</p></main>
    <script>
    const nativeDetail=type=>{const dialog=document.createElement('dialog');dialog.textContent='Kundesidens komplette '+type+'visning';document.body.append(dialog);dialog.showModal();parent.postMessage({testNativeService:type},'${portalOrigin}');dialog.close();dialog.remove();};
    document.getElementById('ordinary').onclick=()=>{fetch('/api/count');nativeDetail('events');};
    document.getElementById('native-product').onclick=()=>nativeDetail('sales');
    document.getElementById('native-news').onclick=()=>{document.getElementById('customer-news-reader')?.remove();const article=document.createElement('article');article.id='customer-news-reader';const title=document.createElement('h2');title.dataset.expNewsTitle='news-1';title.textContent='Kundesidens egen nyhetsvisning';article.append(title);document.body.appendChild(article);setTimeout(()=>parent.postMessage({testNativeNews:true,testClicks:title.textContent},'${portalOrigin}'),0);};
    window.addEventListener('message',event=>{
      if(event.origin==='${portalOrigin}'&&event.source===parent&&event.data&&event.data.type==='top-customers'){
        parent.postMessage({testTopCustomers:event.data},'${portalOrigin}');return;
      }
      if(event.origin==='${portalOrigin}'&&event.source===parent&&event.data.testCommand==='news-stats')setTimeout(()=>parent.postMessage({testStats:document.querySelector('[data-exp-news-title]')?.textContent},'${portalOrigin}'),0);
      if(event.origin!=='${portalOrigin}'||event.source!==parent)return;
      if(event.data.testCommand==='select')document.getElementById('ordinary').click();
      if(event.data.testCommand==='service-catalogue'){
        const nav=document.createElement('nav');const link=document.createElement('button');
        link.textContent='Tjenester';link.dataset.expServiceCatalogue='';nav.append(link);document.body.append(nav);
        link.click();nav.remove();
      }
      if(event.data.testCommand==='promotion'){
        const node=document.createElement('button');node.dataset.expPromotionalService='';
        node.textContent='Topptjeneste';document.body.appendChild(node);node.click();node.remove();
      }
      if(event.data.testCommand==='select-news')document.getElementById('native-news').click();
      if(event.data.testCommand==='select-object')parent.postMessage({
        scope:'salesman-exp-preview',version:1,channel:'${channel}',type:'select',
        objectType:event.data.objectType,id:event.data.id,path:location.pathname+location.search+location.hash,page:'about'
      },'${portalOrigin}');
      if(event.data.testCommand==='scroll')scrollTo(0,420);
      if(event.data.testCommand==='staff')document.querySelector('[data-exp-type="staff"]').scrollIntoView({block:'center'});
      if(event.data.testCommand==='logo')document.querySelector('[data-exp-logo]').click();
      if(event.data.testCommand==='wheel'){scrollTo(0,0);dispatchEvent(new WheelEvent('wheel',{deltaY:-30}));}
      if(event.data.testCommand==='resize'){
        const header=document.querySelector('header');
        header.style.height=(event.data.height||128)+'px';
        if(event.data.light){
          header.style.backgroundColor='#f3e5c8';
          header.style.fontFamily='Georgia, serif';
          header.querySelector('button').style.color='#182f2d';
          header.querySelector('button').style.fontFamily='inherit';
        }
      }
      if(event.data.testCommand==='about')document.querySelector('[data-exp-edit="about"]').click();
      if(event.data.testCommand==='type-about'){const node=document.querySelector('[data-exp-edit="about"]');node.textContent=event.data.value;node.dispatchEvent(new Event('input',{bubbles:true}));}
      if(event.data.testCommand==='save-about')document.querySelector('[aria-label="Rediger Om oss"] button').click();
      if(event.data.testCommand==='address')document.querySelector('[aria-label="Endre adresse på kartet"]').click();
      if(event.data.testCommand==='type-address'){for(const input of document.querySelectorAll('[aria-label="Adresse på kartet"] input')){input.value=event.data.values[input.name];input.dispatchEvent(new Event('input',{bubbles:true}));}}
      if(event.data.testCommand==='save-address')document.querySelector('[aria-label="Adresse på kartet"] button').click();
      if(event.data.testCommand==='report')parent.postMessage({testState:{noticeCount:document.querySelectorAll('[data-exp-new-registrations]').length,path:location.pathname+location.search+location.hash,scroll:scrollY,editing:document.querySelector('[data-exp-edit="about"]').hasAttribute('contenteditable'),addressFields:document.querySelectorAll('[aria-label="Adresse på kartet"] input').length,editStatus:document.querySelector('[aria-label="Adresse på kartet"] [role="status"]')?.textContent}},'${portalOrigin}');
    });
    </script>`;
    if(slowPages>0){slowPages--;setTimeout(()=>res.end(responseBody),350);}
    else res.end(responseBody);
});
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve('https://127.0.0.1:'+server.address().port)));
(async()=>{
    portalOrigin=await listen(portal);customerOrigin=await listen(customer);
    const checks=`(async()=>{
        const wait=async fn=>{for(let n=0;n<120;n++){if(await fn())return;await new Promise(r=>setTimeout(r,50));}throw Error('Timed out');};
        const check=(ok,message)=>{if(!ok)throw Error(message);};
        const frame=document.getElementById('exp-preview-frame');
        await wait(()=>document.body.classList.contains('exp-is-ready'));
        const rail=document.querySelector('#pwp-control-room > .pwp-control-inner');
        const railHeight=()=>rail.getBoundingClientRect().height;
        check(Math.abs(railHeight()-96)<1,'Admin rail inherits measured descendant header height, not a body-level fallback');
        check(getComputedStyle(rail).backgroundColor==='rgb(41, 79, 135)','Admin rail uses actual customer background');
        check(!getComputedStyle(rail).backgroundImage.includes('gradient'),'No unrelated blue gradient on themed admin rail');
        const stats=PortalPreviewDiagnostics.snapshot();
        check(stats.stages.some(s=>s.stage==='connection')&&stats.stages.some(s=>s.stage==='customer'),
            'Connection and customer readiness timings are measured separately');
        check(window.layoutWaitCovered,'layout frames run behind the loader while interaction stays blocked');
        check(!frame.inert&&!frame.hasAttribute('aria-hidden'),'confirmed preview becomes accessible');
        check(previewTimeouts.includes(75000)&&!previewTimeouts.includes(20000),'portal allows the customer 50-second content gate to settle');
        check(getComputedStyle(document.getElementById('exp-preview-enable')).display==='none','Enable is hidden while island is active');
        check(document.getElementById('exp-preview-legacy').hidden,'legacy option is hidden on successful connection');
        const metrics=()=>fetch('${customerOrigin}/metrics').then(r=>r.json());
        // Customer fixture exposes read-only, loopback test metrics through CORS below.
        const initial=await metrics();
        frame.contentWindow.postMessage({scope:'salesman-exp-preview',version:1,channel:'${channel}',type:'admin',enabled:true},'${customerOrigin}');
        // Drive the real bridge via a fixture-only command listener, not DOM access across origins.
        const command=(type,extra={})=>frame.contentWindow.postMessage({testCommand:type,...extra},'${customerOrigin}');
        const reportNotices=async()=>{window.testState=null;command('report');await wait(()=>!!window.testState);return window.testState.noticeCount;};
        document.dispatchEvent(new CustomEvent('portal:notices',{detail:{services:[{module:'events',id:'event-1',count:2}]}}));
        await wait(async()=>await reportNotices()===1);
        check(await reportNotices()===1,'Actual customer card gets subtle registration marker through trusted bridge');
        frame.contentWindow.postMessage({scope:'salesman-exp-preview',version:1,channel:'wrong-channel',type:'notices',services:[]},'${customerOrigin}');
        check(await reportNotices()===1,'Wrong channel cannot remove unread highlights');
        frame.contentWindow.postMessage({scope:'salesman-exp-preview',version:1,channel:'${channel}',type:'admin',enabled:false},'${customerOrigin}');
        await wait(async()=>await reportNotices()===0);
        frame.contentWindow.postMessage({scope:'salesman-exp-preview',version:1,channel:'${channel}',type:'admin',enabled:true},'${customerOrigin}');
        await wait(async()=>await reportNotices()===1);
        document.dispatchEvent(new CustomEvent('portal:notices',{detail:{services:[]}}));
        await wait(async()=>await reportNotices()===0);
        command('resize',{height:196,light:true});
        await wait(()=>Math.abs(railHeight()-196)<1);
        const logoutStyle=getComputedStyle(document.querySelector('#pwp-admin-links a'));
        check(['flex','inline-flex'].includes(logoutStyle.display)&&logoutStyle.alignItems==='center'&&logoutStyle.justifyContent==='center','logout content centers horizontally and vertically');
        check(parseFloat(logoutStyle.borderRadius)<=6,'header controls do not inherit oversized rounded customer buttons');
        check(getComputedStyle(rail).backgroundColor==='rgb(243, 229, 200)'
            &&getComputedStyle(rail).color==='rgb(24, 47, 45)'
            &&getComputedStyle(rail).fontFamily.includes('Georgia'),'Live header style follows a light customer theme');
        check(getComputedStyle(rail.querySelector('#pwp-admin-links button')).color==='rgb(24, 47, 45)',
            'Actual admin buttons override older white-on-blue styling on light themes');
        command('resize',{height:36});
        await wait(()=>Math.abs(railHeight()-44)<1);
        check([...rail.querySelectorAll('button,a')].every(node=>node.getBoundingClientRect().height>=44),
            'Small customer header retains safe touch controls: '+JSON.stringify([...rail.querySelectorAll('button,a')]
                .map(node=>({label:node.textContent,height:node.getBoundingClientRect().height,display:getComputedStyle(node).display}))));
        command('resize',{height:96});await wait(()=>Math.abs(railHeight()-96)<1);
        // Re-assert the actual portal permissions after the fixture's generic message above.
        document.dispatchEvent(new CustomEvent('exp-preview:mode',{detail:{mode:'edit'}}));
        check(!document.getElementById('exp-preview-website-settings'),'header website gear is removed');
        realHeaderOpen();
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const beforeLogo=settingsOpened.length;
        const designLogo=document.querySelector('[data-pwp-design-settings]');
        const logoBounds=designLogo.getBoundingClientRect();
        const hit=document.elementFromPoint(logoBounds.x+logoBounds.width/2,logoBounds.y+logoBounds.height/2);
        check(hit===designLogo||designLogo.contains(hit),'Admin logo is reachable by a real pointer, not only programmatic clicks');
        hit.click();
        await wait(()=>settingsOpened.length===beforeLogo+1);
        check(settingsOpened.at(-1)==='website','admin logo opens existing website design editor');
        await wait(()=>document.querySelector('#pwp-dialog[open] #firma-webside'));
        window.PortalWorkspace.close(true);
        const savedSettings=window.PortalWorkspace.settings;
        window.PortalWorkspace.settings=()=>{throw Error('Test: innstillinger kunne ikke lastes');};
        designLogo.click();
        await wait(()=>document.getElementById('exp-preview-notice')?.textContent==='Test: innstillinger kunne ikke lastes');
        check(!document.getElementById('exp-preview-notice').hidden,'Logo failures are visible without a toast library');
        window.PortalWorkspace.settings=savedSettings;
        window.PortalWorkspace.close(true);
        command('staff');
        await new Promise(r=>setTimeout(r,120));
        check(!document.querySelector('.exp-preview-staff-gear'),'old floating staff gear overlay is removed');
        command('promotion');await wait(()=>promotions===1);
        command('service-catalogue');await wait(()=>catalogueOpened===1);
        check(selections.length===0,'top service opens dedicated picker, not entity editor');
        command('select');
        await wait(()=>selections.length===1);
        check(selections[0].id==='event-1','correct source object selected');
        const beforeRead=selections.length;
        window.currentMode='read';
        command('select-news');
        await wait(()=>nativeNewsOpened===1);
        window.statsResult=null;
        window.addEventListener('message',event=>{if(event.origin==='${customerOrigin}'&&event.source===frame.contentWindow&&typeof event.data.testStats==='string')window.statsResult=event.data.testStats;});
        command('news-stats');await wait(()=>window.statsResult!==null);
        check(window.statsResult==='Kundesidens egen nyhetsvisning (clicks: 0)','Actual customer title shows zero clicks without changing the stored title');
        check(selections.length===beforeRead,'Se på uses the actual customer news action, not a portal modal');
        await PortalCustomerRead.open('news','news-1');
        await wait(()=>nativeNewsOpened===2);
        check(selections.length===beforeRead,'Nested news card replays the actual reader without another admin selection');
        let missingNews='';
        try {await PortalCustomerRead.open('news','missing-news');}catch(error){missingNews=error.message;}
        check(missingNews.includes('nyhetssaken'),'Failed news reads return a visible, specific error instead of silently succeeding');
         window.dispatchEvent(new MessageEvent('message',{origin:'${customerOrigin}',source:frame.contentWindow,data:{
             scope:'salesman-exp-preview',version:1,channel:'${channel}',type:'ready',
             trackingSuppressed:true,writesBlocked:true,objectRead:false
         }}));
         await PortalCustomerRead.open('news','news-1');
         await wait(()=>nativeNewsOpened===3);
         check(selections.length===beforeRead,'Existing news-only customer bridges need no product capability or new acknowledgement');
         window.dispatchEvent(new MessageEvent('message',{origin:'${customerOrigin}',source:frame.contentWindow,data:{
             scope:'salesman-exp-preview',version:1,channel:'${channel}',type:'ready',
             trackingSuppressed:true,writesBlocked:true,objectRead:true,newsReadResult:true
         }}));
        await PortalCustomerRead.open('events','event-1');
        await wait(()=>nativeServiceOpened.includes('events'));
        await PortalCustomerRead.open('sales','product-1');
        await wait(()=>nativeServiceOpened.includes('sales'));
        check(selections.length===beforeRead,'Customer replay must not loop back into the admin selection handler');
        let unwiredError='';
        try { await PortalCustomerRead.open('rental','unwired-rental'); } catch(error) {unwiredError=error.message;}
        check(unwiredError.includes('Kundesiden kunne ikke åpne'),'Unwired services fail explicitly, without a partial portal copy or replaying Buy/Book');
        window.currentMode='edit';
        command('select-news');await wait(()=>selections.length===beforeRead+1);
        check(selections.at(-1).type==='news'&&nativeNewsOpened===3,'Rediger still selects the portal editor without opening the reader');
        document.getElementById('exp-preview-disable').click();
        window.statsResult=null;command('news-stats');await wait(()=>window.statsResult!==null);
        check(!window.statsResult.includes('clicks:'),'Customer mode removes private news statistics');
        check(document.body.classList.contains('exp-is-disabled'),'Disable toggles mode');
        check(getComputedStyle(document.querySelector('.pwp-island')).display==='none','island hidden');
        const enable=document.getElementById('exp-preview-enable').getBoundingClientRect();
        check(enable.right<=innerWidth && enable.left>=0 && enable.top>=0,'Enable always visible');
        command('select');
        await new Promise(r=>setTimeout(r,150));
        check(selections.length===beforeRead+1,'disabled selection goes to customer handler');
        command('service-catalogue');
        await new Promise(r=>setTimeout(r,100));
        check(catalogueOpened===1,'disabled customer mode must not open admin service list');
        check(document.getElementById('exp-preview-state').textContent==='Kundevisning','customer mode label is capitalized');
        designLogo.click();
        await wait(()=>document.getElementById('exp-preview-notice')?.textContent.includes('Enable'));
        check(!document.getElementById('pwp-dialog').open,'Customer mode cannot open a design editor');
        check(getComputedStyle(document.getElementById('exp-preview-badge')).borderTopColor==='rgb(182, 77, 80)','customer mode uses a red outline');
        check(enable.height<36,'Enable is compact');
        document.getElementById('exp-preview-enable').click();
        const checkHeaderAndResize=async()=>{
        check(document.getElementById('exp-preview-state').textContent==='Admin','admin mode name is capitalized');
        check(getComputedStyle(document.getElementById('exp-preview-badge')).borderTopColor==='rgb(57, 129, 106)','Admin uses a green outline');
        command('logo');await wait(()=>adminOpened===1);
        command('wheel');await wait(()=>adminOpened===2);
        command('resize');await wait(()=>document.getElementById('portal-website-preview').style.getPropertyValue('--pwp-preview-header-height')==='128px');
        };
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
        await Promise.all([fetch('/api/change',{method:'POST'}),fetch('/api/portal_promotion.php',{method:'POST'})]);
        await wait(async()=> (await metrics()).loads===initial.loads+1);
        await wait(()=>document.body.classList.contains('exp-is-ready') && document.getElementById('exp-preview-loading').hidden);
        check((await metrics()).tracked===0,'customer interaction and reload do not count');
        window.testState=null;command('report');await wait(()=>!!window.testState);
        const reloadedState=window.testState;
        check(reloadedState.path.includes('/story?sort=new')&&reloadedState.path.endsWith('#anchor'),'same path query hash');
        check(Math.abs(reloadedState.scroll-420)<20,'scroll restored');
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
        await checkHeaderAndResize();
        const staffCount=selections.length;
        command('select-object',{objectType:'staff',id:'staff-1'});
        await wait(()=>selections.length===staffCount+1);
        check(selections.at(-1).type==='staff'&&selections.at(-1).id==='staff-1','staff selection is routed through validated channel');
        command('select-object',{objectType:'staff_create',id:'new'});
        await wait(()=>selections.length===staffCount+2);
        check(selections.at(-1).type==='staff_create'&&selections.at(-1).id==='new','staff_create selection is routed through validated channel');
        command('select-object',{objectType:'customers_ltv',id:'overview'});
        await wait(()=>selections.length===staffCount+3);
        check(selections.at(-1).type==='customers_ltv'&&selections.at(-1).id==='overview','customers_ltv selection is routed through validated channel');
        command('select-object',{objectType:'customers_ltv_filter',id:'filter'});
        await wait(()=>selections.length===staffCount+4);
        check(selections.at(-1).type==='customers_ltv_filter'&&selections.at(-1).id==='filter','customers_ltv_filter selection is routed through validated channel');
        command('select-object',{objectType:'customer',id:'cust-1'});
        await wait(()=>selections.length===staffCount+5);
        check(selections.at(-1).type==='customer'&&selections.at(-1).id==='cust-1','customer selection is routed through validated channel');
        command('select-object',{objectType:'customer_pending_payment',id:'cust-1'});
        await wait(()=>selections.length===staffCount+6);
        check(selections.at(-1).type==='customer_pending_payment'&&selections.at(-1).id==='cust-1','customer_pending_payment selection is routed through validated channel');
        command('select-object',{objectType:'about',id:'company'});
        await wait(()=>selections.length===staffCount+7);
        check(selections.at(-1).type==='about'&&selections.at(-1).id==='company','about selection is routed through validated channel');
        command('select-object',{objectType:'company_contact',id:'company'});
        await wait(()=>selections.length===staffCount+8);
        check(selections.at(-1).type==='company_contact'&&selections.at(-1).id==='company','company_contact selection is routed through validated channel');
        command('select-object',{objectType:'company_seo',id:'company'});
        await wait(()=>selections.length===staffCount+9);
        check(selections.at(-1).type==='company_seo'&&selections.at(-1).id==='company','company_seo selection is routed through validated channel');
        const beforeIgnored=selections.length;
        command('select-object',{objectType:'company_address',id:'company'});
        await new Promise(r=>setTimeout(r,120));
        check(selections.length===beforeIgnored,'company_address selection remains ignored');
        window.topCustomersSent=[];
        window.addEventListener('message',event=>{if(event.origin==='${customerOrigin}'&&event.data&&event.data.testTopCustomers)window.topCustomersSent.push(event.data.testTopCustomers);});
        window.dispatchEvent(new MessageEvent('message',{origin:'${customerOrigin}',source:frame.contentWindow,data:{scope:'salesman-exp-preview',version:1,channel:'${channel}',type:'ready',trackingSuppressed:true,writesBlocked:true,customerTop:true,page:'about',path:'/?_exp_page=about'}}));
        await wait(()=>window.topCustomersSent.length>=1);
        check(window.topCustomersSent[0].scope==='salesman-exp-preview'&&window.topCustomersSent[0].version===1&&window.topCustomersSent[0].channel==='${channel}'&&window.topCustomersSent[0].customers[0].id==='cust-1'&&window.topCustomersSent[0].summary.total_customers===12&&Array.isArray(window.topCustomersSent[0].payment_methods)&&window.topCustomersSent[0].filter_label==='','ready with customerTop:true posts top-customers payload with payment_methods and empty filter_label to iframe');
        const beforeModalFilterCount=window.topCustomersSent.length;
        await window.PortalTopCustomersFilter.apply({preset:'30d',date_from:'2026-12-01',date_to:'2026-12-31',payment_methods:['cash']});
        await wait(()=>window.topCustomersSent.length>beforeModalFilterCount);
        check(window.topCustomersSent.at(-1).customers[0].id==='cust-2'&&window.topCustomersSent.at(-1).summary.total_ltv===500&&window.topCustomersSent.at(-1).filter_label==='Siste 30 dager · Kontant','PortalTopCustomersFilter.apply sends filtered top-customers with filter_label');
        const beforeResetFilterCount=window.topCustomersSent.length;
        await window.PortalTopCustomersFilter.apply(null);
        await wait(()=>window.topCustomersSent.length>beforeResetFilterCount);
        check(window.topCustomersSent.at(-1).customers[0].id==='cust-1'&&window.topCustomersSent.at(-1).filter_label==='','PortalTopCustomersFilter.apply(null) resets filter and clears filter_label');
        const beforeFilterCount=window.topCustomersSent.length;
        window.dispatchEvent(new MessageEvent('message',{origin:'${customerOrigin}',source:frame.contentWindow,data:{scope:'salesman-exp-preview',version:1,channel:'${channel}',type:'top-customers-filter',preset:'30d',dateFrom:'2026-12-01',dateTo:'2026-12-31',paymentMethods:['cash']}}));
        await wait(()=>window.topCustomersSent.length>beforeFilterCount);
        check(window.topCustomersSent.at(-1).customers[0].id==='cust-2'&&window.topCustomersSent.at(-1).summary.total_ltv===500,'top-customers-filter re-fetches and posts filtered top-customers payload');
        window.dispatchEvent(new MessageEvent('message',{origin:'${customerOrigin}',source:frame.contentWindow,data:{scope:'salesman-exp-preview',version:1,channel:'${channel}',type:'location',page:'about',path:'/?_exp_preview=${channel}&_exp_page=about#map'}}));
        check(currentPage==='about','customer about page is not mapped to home');
        const beforeForged=selections.length;
        for(const bad of [
            {origin:'https://evil.test',source:frame.contentWindow,channel:'${channel}'},
            {origin:'${customerOrigin}',source:window,channel:'${channel}'},
            {origin:'${customerOrigin}',source:frame.contentWindow,channel:'stale-channel'}
        ])window.dispatchEvent(new MessageEvent('message',{origin:bad.origin,source:bad.source,data:{scope:'salesman-exp-preview',version:1,channel:bad.channel,type:'select',objectType:'staff',id:'staff-1'}}));
        check(selections.length===beforeForged,'new object types retain origin/source/channel checks');
        document.dispatchEvent(new CustomEvent('exp-preview:page',{detail:{page:'about'}}));
        await wait(async()=>{command('report');return window.testState?.path.includes('_exp_page=about')&&window.testState.path.endsWith('#map')});
        check(currentPage==='about','explicit about navigation remains on the real about page');
        const beforeSlow=await metrics();
        await fetch('/api/test-slow-refresh',{method:'POST'});
        await fetch('/api/change',{method:'POST'});
        await wait(()=>PortalPreviewDiagnostics.snapshot().refreshing);
        const loading=document.getElementById('exp-preview-loading');
        check(loading.classList.contains('is-refreshing')&&!frame.hidden&&frame.inert,
            'Reload keeps real rendering visible but blocks stale customer interaction');
        check(loading.getBoundingClientRect().height<100&&getComputedStyle(loading).pointerEvents==='none',
            'Background update uses a compact status, never the full-page first-load cover');
        await Promise.all([fetch('/api/change',{method:'POST'}),fetch('/api/change',{method:'POST'})]);
        await wait(async()=> (await metrics()).loads===beforeSlow.loads+2&&!PortalPreviewDiagnostics.snapshot().refreshing);
        check((await metrics()).loads===beforeSlow.loads+2,'Changes during an in-flight update coalesce into one follow-up reload');
        check(loading.hidden&&document.getElementById('exp-preview-stage').getAttribute('aria-busy')==='false',
            'Busy state clears after confirmed update');
        check(PortalPreviewDiagnostics.snapshot().stages.some(s=>s.stage==='refresh'&&s.durationMs>=300),
            'Measured refresh timings include the controlled slow customer response');
        check((await metrics()).tracked===0,'Slow and queued reloads still suppress counting');
        const previewRoot=document.getElementById('portal-website-preview');
        const oldBackground=previewRoot.style.getPropertyValue('--exp-header-bg');
        window.dispatchEvent(new MessageEvent('message',{origin:'https://evil.test',source:frame.contentWindow,
            data:{scope:'salesman-exp-preview',version:1,channel:'${channel}',type:'layout',headerHeight:299,
                headerStyle:{background:'red',fontFamily:'evil'}}}));
        check(previewRoot.style.getPropertyValue('--exp-header-bg')===oldBackground,
            'An untrusted origin cannot restyle the admin header');
        window.dispatchEvent(new MessageEvent('message',{origin:'${customerOrigin}',source:frame.contentWindow,
            data:{scope:'salesman-exp-preview',version:1,channel:'${channel}',type:'layout',headerHeight:-1,
                headerStyle:{background:'url(https://evil.test/pixel)',fontFamily:'x; color:red'}}}));
        check(previewRoot.style.getPropertyValue('--exp-header-bg')===oldBackground,
            'Even trusted messages cannot inject arbitrary CSS values');
        window.dispatchEvent(new MessageEvent('message',{origin:'${customerOrigin}',source:frame.contentWindow,data:{scope:'salesman-exp-preview',version:1,channel:'${channel}',type:'error',message:'Fixture connection failed'}}));
        check(!document.getElementById('exp-preview-legacy').hidden,'connection failure offers legacy');
        check(document.getElementById('exp-preview-legacy').target==='_top','legacy opens outside loading wrapper');
        check(getComputedStyle(loading).backgroundColor==='rgb(41, 79, 135)'
            &&getComputedStyle(document.getElementById('exp-preview-heading')).color==='rgb(255, 255, 255)',
            'Error surface retains a readable themed background and foreground');
        return {passed:true,width:innerWidth,timings:PortalPreviewDiagnostics.snapshot().stages,checks:'cross-origin renderer, themed measured header, inline editing, coalesced background reload, no counting, forged origin'};
    })()`;
    await browser(portalOrigin,checks,[1280,390,320],{outputDir:dir,ignoreCertificateErrors:true});
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{portal.close();customer.close();});
