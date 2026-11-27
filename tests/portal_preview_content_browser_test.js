// Real portal content client in an isolated fixture. No live accounts or data.
const http=require('node:http'),fs=require('node:fs');
const browser=require('./chromium_fixture');
const client=fs.readFileSync('assets/portal-preview-content.js','utf8');
let saved=[],values;
const reset=()=>{
    saved=[];
    values={about_us:'Nettsidens tekst',contact_address:'Besøksgate 9',address_street:'Firmagate 1',
        address_zip:'0001',address_city:'By',address_state:'Vestland',address_country:'Norge'};
};
reset();
const server=http.createServer((req,res)=>{
    const url=new URL(req.url,'http://fixture');
    if(url.pathname==='/reset'){reset();res.end('ok');return;}
    if(url.pathname==='/saved'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(saved));return;}
    if(url.pathname==='/api/portal_preview_content.php'){
        res.setHeader('Content-Type','application/json');
        if(url.searchParams.get('id')==='foreign'){
            res.statusCode=403;res.end(JSON.stringify({success:false,message:'Valget tilhører ikke aktiv bedrift.'}));return;
        }
        if(url.searchParams.get('kind')==='staff'){
            res.end(JSON.stringify({success:true,values:{id:'staff-1',first_name:'Test <img src=x>',last_name:'Ansatt',
                job_title:'Leder',email:'test@example.test',phone:'00000000',department:'Kontor',is_active:1}}));return;
        }
        const result=()=>JSON.stringify({success:true,values,sources:{about:'website',address:'website',has_website_general:true}});
        if(req.method==='POST'){
            let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>{
                const input=JSON.parse(body);saved.push(input);
                if(input.id!=='company'||input.csrf!=='fixture'){res.statusCode=403;res.end(JSON.stringify({success:false}));return;}
                values={...values,...input.values};res.setHeader('X-Portal-Changed','1');res.end(result());
            });
        }else res.end(result());
        return;
    }
    res.setHeader('Content-Type','text/html');
    res.end(`<!doctype html><meta name="viewport" content="width=device-width">
    <style>body{font:16px system-ui;padding:16px}dialog{width:min(90vw,750px);box-sizing:border-box}label{display:block;margin:12px 0}input,textarea{display:block;width:100%;box-sizing:border-box}dd{overflow-wrap:anywhere}</style>
    <script id="pwp-data" type="application/json">{"payment_csrf":"fixture"}</script>
    <dialog id="dialog"><h1></h1><div id="host"></div></dialog>
    <script>
    window.closeOptions=null;
    window.PortalWorkspace={showTemporary(host,title,options){
        if(dialog.open&&!closeOptions.beforeClose())return false;
        if(dialog.open){dialog.close();closeOptions.onClose();}
        closeOptions=options;document.querySelector('h1').textContent=title;
        document.getElementById('host').replaceChildren(host);dialog.show();return true;
    }};
    window.closePreview=()=>{if(!closeOptions.beforeClose())return false;dialog.close();closeOptions.onClose();return true};
    ${client}</script>`);
});
(async()=>{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    await browser('http://127.0.0.1:'+server.address().port,`(async()=>{
        const check=(ok,message)=>{if(!ok)throw Error(message)};
        const wait=async fn=>{for(let i=0;i<80;i++){if(fn())return;await new Promise(r=>setTimeout(r,25))}throw Error('UI timed out')};
        await fetch('/reset');
        await PortalPreviewContent.open('about','company');
        await wait(()=>document.querySelector('textarea'));
        check(dialog.open&&document.querySelector('textarea').value==='Nettsidens tekst','selected about opens fresh effective text in the shared modal');
        check(document.getElementById('host').textContent.includes('egen Om oss-tekst'),'effective about override is explained');
        document.querySelector('textarea').value='Ny tekst';
        window.confirm=()=>false;
        check(closePreview()===false&&dialog.open,'dirty modal cannot be silently closed');
        document.querySelector('form').requestSubmit();
        await wait(()=>document.querySelector('button[type=submit]').disabled===false);
        const aboutSave=(await fetch('/saved').then(r=>r.json()))[0];
        check(aboutSave.kind==='about'&&aboutSave.id==='company'&&aboutSave.expected_source==='website','save retains validated selection and known source');
        check(aboutSave.values.about_us==='Ny tekst','submitted text is saved');
        check(closePreview()===true,'saved modal closes without dirty warning');
        await PortalPreviewContent.open('company_address','company');
        await wait(()=>document.querySelector('[name=contact_address]'));
        check(document.querySelector('[name=contact_address]').value==='Besøksgate 9','existing map override is visible');
        check(document.querySelector('[name=address_state]').value==='Vestland','state field is included');
        check(document.getElementById('host').textContent.includes('fjerner ikke denne overstyringen'),'address priority is explained');
        document.querySelector('[name=address_street]').value='Ny firmagate';
        document.querySelector('form').requestSubmit();
        await wait(()=>!document.querySelector('button[type=submit]').disabled);
        const addressSave=(await fetch('/saved').then(r=>r.json()))[1];
        check(addressSave.values.contact_address==='Besøksgate 9','editing company address does not silently erase visiting address');
        check(closePreview(),'saved address closes');
        await PortalPreviewContent.open('staff','staff-1');
        await wait(()=>document.querySelector('dl'));
        check(document.querySelector('dl').textContent.includes('test@example.test'),'selected staff details are visible');
        check(!document.querySelector('img')&&!document.querySelector('input')&&!document.querySelector('form'),'staff text is escaped and no unsupported write form is invented');
        check(closePreview(),'staff details close');
        let refused=false;
        try{await PortalPreviewContent.open('about','foreign')}catch(error){refused=true}
        check(refused&&!dialog.open,'foreign selection is rejected before opening a modal');
        check(document.documentElement.scrollWidth<=innerWidth,'content fits viewport');
        return {passed:true,width:innerWidth,checks:'effective sources, selected company, shared modal, unsaved guard, visiting address preservation, safe staff display, rejected foreign selection'};
    })()`,[1280,390]);
})().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>server.close());
