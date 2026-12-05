// Real login preload and transition scripts, with delayed loopback APIs only.
const fs = require('node:fs');
const http = require('node:http');
const browser = require('./chromium_fixture');
const current = fs.readFileSync('pages/login_transition.php','utf8');
const baseline = process.env.PREVIEW_BASELINE_LOGIN_SOURCE
    ? fs.readFileSync(process.env.PREVIEW_BASELINE_LOGIN_SOURCE,'utf8') : null;
const transition = fs.readFileSync('assets/expwebpreview-transition.js','utf8');
function preload(source, experimental) {
    const start = source.indexOf('        const apiEndpoints = ');
    const end = source.indexOf('</script>',start);
    if (start < 0 || end < start) throw Error('Actual preload script not found');
    return source.slice(start,end)
        .replace(/const apiEndpoints = [^\n]+;/,'const apiEndpoints = ["/api/slow.php"];')
        .replace(/const preloadContext = [^\n]+;/,'const preloadContext = "isolated-company";')
        .replace(/const renderDuringTransition = [^\n]+;/,'const renderDuringTransition = '+experimental+';')
        .replace("window.location.href = '/pages/company_dashboard.php';",'window.fixtureRedirected=true;');
}
const server = http.createServer((req,res) => {
    res.setHeader('Content-Type','text/html; charset=utf-8');
    if (req.url==='/api/slow.php') {
        setTimeout(()=>{res.setHeader('Content-Type','application/json');res.end('{"success":true,"value":"fixture"}');},450);
        return;
    }
    if (req.url==='/pages/company_dashboard.php') {
        res.end('<script>setTimeout(()=>parent.postMessage({scope:"salesman-login-render",version:1,state:"ready"},location.origin),25);</script>');
        return;
    }
    const mode=new URL(req.url,'http://fixture.test').searchParams.get('mode');
    const source=mode==='baseline'?baseline:current;
    res.end(`<!doctype html><html lang="nb"><body>
        <div id="company-loading-animation"><div class="progress-bar-fill"></div>
            <p id="company-render-status">Åpner nettsiden …</p><a id="company-render-fallback" hidden>Åpne i legacy</a></div>
        <script>
        window.fixtureStarted=performance.now();window.fixtureFetches=0;window.fixtureMode=${JSON.stringify(mode)};
        const fixtureFetch=window.fetch.bind(window);
        window.fetch=(...args)=>{fixtureFetches++;return fixtureFetch(...args)};
        ${preload(source,mode!=='legacy')}
        ${mode!=='legacy'?transition:''}
        </script></body></html>`);
});
const checks=`(async()=>{
    const mode=window.fixtureMode;
    const check=(ok,msg)=>{if(!ok)throw Error(msg)};
    for(let i=0;i<100;i++){
        if(mode==='legacy'?window.fixtureRedirected:document.getElementById('company-loading-animation').hidden)break;
        await new Promise(r=>setTimeout(r,20));
    }
    const elapsedMs=Math.round(performance.getEntriesByName('exp-preview:login-ready')[0]?.duration
        ?? performance.now()-fixtureStarted);
    if(mode==='legacy'){
        check(fixtureRedirected&&fixtureFetches===1,'Legacy still fetches and caches its data before navigation');
        check(JSON.parse(sessionStorage.getItem('dashboardPreload')).slow.value==='fixture','Legacy preload data retained');
    }else{
        check(document.getElementById('company-loading-animation').hidden,'Confirmed renderer is revealed');
        check(fixtureFetches===(mode==='baseline'?1:0),'Live render must not duplicate module requests in parent');
        check(!document.getElementById('company-render-frame').inert,'Same rendered portal becomes interactive');
    }
    return {passed:true,width:innerWidth,mode,parentModuleRequests:fixtureFetches,elapsedMs};
})()`;
(async()=>{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+server.address().port;
    if(baseline)await browser(origin+'/?mode=baseline',checks,[390]);
    await browser(origin+'/?mode=exp',checks,[390,1280]);
    await browser(origin+'/?mode=legacy',checks,[390]);
})().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>server.close());
