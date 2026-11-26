// Isolated login animation/renderer lifecycle; no authentication or live data.
const http = require('node:http');
const fs = require('node:fs');
const browser = require('./chromium_fixture');
const controller = fs.readFileSync('assets/expwebpreview-transition.js','utf8');
const server = http.createServer((req,res) => {
    res.setHeader('Content-Type','text/html; charset=utf-8');
    if (req.url === '/pages/company_dashboard.php') {
        res.end(`<html lang="no"><title>Bedriftsportal</title><body>Ferdig rendret kundeside<script>
            window.renderIdentity=Math.random();
            window.signal=state=>parent.postMessage({scope:'salesman-login-render',version:1,state},location.origin);
        </script></body></html>`);
    } else {
        res.end(`<html lang="no"><body style="background:#2d5598;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0">
            <div id="company-loading-animation">Bedriftsdata
                <div class="progress-bar-fill"></div>
                <p id="company-render-status">Laster …</p>
                <a hidden id="company-render-fallback" href="/pages/company_dashboard.php?portal_view=legacy" target="_top">Åpne i legacy</a>
            </div>
            <script>window.portalPreloadFinished=false;
            const originalTimeout=window.setTimeout;
            window.setTimeout=(fn,ms,...args)=>{if(ms===35000)window.triggerLoadTimeout=fn;return originalTimeout(fn,ms,...args)};
            ${controller}</script>
        </body></html>`);
    }
});
(async () => {
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+server.address().port;
    const checks=`(async()=>{
        const check=(ok,msg)=>{if(!ok)throw Error(msg)};
        const frame=document.getElementById('company-render-frame');
        const withMotion=location.search.includes('motion');
        const animation=document.getElementById('company-loading-animation');
        for(let n=0;n<100&&!frame.contentWindow.signal;n++)await new Promise(r=>setTimeout(r,20));
        check(!!frame.contentWindow.signal,'render starts underneath animation before data completes');
        check(!animation.hidden&&frame.inert,'portal is not interactive while loading');
        if(location.search.includes('timeout')){
            triggerLoadTimeout();
            check(!document.getElementById('company-render-fallback').hidden,'timeout offers legacy without automatic navigation');
            check(!animation.hidden,'timeout retains loading/error surface until user chooses');
            return{passed:true,width:innerWidth,checks:'load timeout offers explicit legacy fallback'};
        }
        const identity=frame.contentWindow.renderIdentity;
        window.dispatchEvent(new MessageEvent('message',{origin:location.origin,source:window,data:{scope:'salesman-login-render',version:1,state:'ready'}}));
        check(!animation.hidden,'untrusted source cannot dismiss animation');
        frame.contentWindow.signal(location.search.includes('error')?'error':'ready');
        await new Promise(r=>setTimeout(r,80));
        const fallback=document.getElementById('company-render-fallback');
        check(fallback.hidden!==location.search.includes('error'),'legacy option appears on renderer failure only');
        check(new URL(fallback.href).searchParams.get('portal_view')==='legacy'&&fallback.target==='_top','fallback exits wrapper into legacy');
        check(!animation.hidden,'renderer readiness does not skip company data');
        const beforeY=animation.getBoundingClientRect().top;
        window.portalPreloadFinished=true;window.dispatchEvent(new Event('portal:preload-finished'));
        if(withMotion){
            check(!animation.hidden&&frame.inert,'crossfade keeps the branded animation until the transition completes');
            check(Math.abs(animation.getBoundingClientRect().top-beforeY)<15,'logo must not jump when crossfade starts');
            await new Promise(r=>setTimeout(r,650));
        }
        check(animation.hidden&&!frame.inert,'finished data and renderer reveal the same portal');
        check(frame.contentWindow.renderIdentity===identity,'no second navigation or render');
        check(location.pathname==='/pages/company_dashboard.php','address points to portal after reveal');
        check(frame.style.opacity==='1'&&frame.style.pointerEvents==='auto','render is visible and interactive');
        return{passed:true,width:innerWidth,checks:'parallel rendering, loading gate, source validation, same DOM, error surface'};
    })()`;
    await browser(origin,checks,[1280,390]);
    await browser(origin+'/?error=1',checks,[390]);
    await browser(origin+'/?timeout=1',checks,[390]);
    await browser(origin+'/?motion=1',checks,[390],{reducedMotion:false});
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
