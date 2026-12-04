// Production editor and real PortalWorkspace mount, with isolated responses only.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const browser=require('./chromium_fixture');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sales-product-gallery-'));
const markup=execFileSync('php',['-r','include "modules/sales_content.php";'],{encoding:'utf8'})
 .replace(/<script\b[^>]*src=[^>]*><\/script>/g,'').replace(/<link\b[^>]*>/g,'');
const styles=['sales-admin','image-upload','portal-website-preview'].map(name=>fs.readFileSync('assets/'+name+'.css','utf8')).join('\n');
const scripts=['portal-preview-workspace','image-upload','sales-admin'].map(name=>fs.readFileSync('assets/'+name+'.js','utf8')).join('\n');
const stubs=`
window.failSave=false;window.saves=[];window.errors=[];
window.addEventListener('error',e=>{if(e.message)errors.push(e.message)});
window.confirm=()=>false;
window.product={id:'gallery-product',name:'Produkt med bilder',selling_price:'125.00',cost_price:'0.00',stock_quantity:5,is_active:1,visibility:'online',revision:'r1',img_product:'/legacy.webp',
 images:Array.from({length:12},(_,i)=>({id:'image-'+i,image_url:i===0?'/legacy.webp':'https://example.test/photo-'+i+'.webp',alt_text:'Visning '+(i+1),sort_order:i,is_primary:i===0?1:0}))};
window.fetch=async(url,options={})=>{
 const action=new URL(url,'https://fixture.test').searchParams.get('action');
 const ok=data=>({ok:true,status:200,json:async()=>({success:true,...data})});
 if(action==='bootstrap')return ok({products:[product],methods:[],tax_registered:0,csrf_token:'fixture',cart:{items:[],total_minor:0}});
 if(action==='orders')return ok({orders:[]});
 if(action==='register_state')return ok({register_state:{registers:[],cashier_name:'Test'}});
 if(action==='product_save'){
  const data=JSON.parse(options.body);saves.push(data);
  if(failSave)return {ok:false,status:400,json:async()=>({success:false,message:'Testfeil. Prøv igjen.'})};
  product={...product,...data,revision:'r'+(saves.length+1)};
  return ok({product});
 }
 throw Error('Unexpected fixture request '+url);
};`;
const checks=`(async()=>{
 const assert=(v,m)=>{if(!v)throw Error(m)},wait=()=>new Promise(r=>setTimeout(r,90));
 document.dispatchEvent(new CustomEvent('sales:online-load'));await wait();
 assert(window.SalesOnline,'Editor initialization failed: '+errors.join(';'));
 SalesOnline.edit('gallery-product');await wait();
 const form=document.querySelector('#sales-product-form');
 assert(form,'Missing product editor');
 assert(!form.querySelector('#sales-open-fields,#sales-fields-host')&&!form.innerText.includes('Tilpasningsfelt'),'Product editor must not duplicate the separate Skjemafelt editor');
 const embedded=document.body.classList.contains('portal-wpreview');
 if(embedded)assert(document.querySelector('#pwp-dialog').open,'Real PortalWorkspace not opened');
 form.querySelector('details').open=true;await wait();
 assert(form.querySelectorAll('[data-gallery-url]').length===12,'Gallery did not reload all images');
 assert(form.querySelector('[data-gallery-url]').value==='/legacy.webp','Legacy image lost');
 assert(form.querySelectorAll('option').length===3 && !/kiosk/i.test(form.innerText),'Channel labels still reference kiosk');
 const visibleSave=()=>{
   const b=document.querySelector('#sales-save-product'),r=b.getBoundingClientRect();
   assert(r.top>=0&&r.bottom<=innerHeight,'Save button outside viewport: '+JSON.stringify({top:r.top,bottom:r.bottom,height:innerHeight,embedded}));
   assert(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest('#sales-save-product'),'Save button obscured or clipped');
 };
 visibleSave();
 const oldFoot=document.querySelector('#sales-dialog-foot').getBoundingClientRect().top;
 const scroller=document.querySelector('#sales-dialog-body');
 assert(scroller.scrollHeight>scroller.clientHeight,'Long product form has no bounded scroll area');
 scroller.scrollTop=scroller.scrollHeight;await wait();visibleSave();
 assert(scroller.scrollTop>0,'Cannot scroll down to remaining product fields');
 assert(Math.abs(document.querySelector('#sales-dialog-foot').getBoundingClientRect().top-oldFoot)<3,'Save footer moves with long form');
 form.elements.visibility.value='both';
 const second=form.querySelector('[data-gallery-primary="1"]');second.click();
 const alt=form.querySelector('[data-gallery-alt="1"]');alt.value='Bakside oppdatert';alt.dispatchEvent(new Event('input',{bubbles:true}));
 failSave=true;document.querySelector('#sales-save-product').click();await wait();
 assert(saves.length===1 && !document.querySelector('#sales-dialog').hidden,'Save was blocked or discarded editor: '+JSON.stringify({saves:saves.length,error:document.querySelector('#sales-product-error').textContent,invalid:[...form.querySelectorAll(':invalid')].map(n=>n.outerHTML),errors}));
 assert(saves[0].visibility==='both' && saves[0].images.length===12,'Combined channel or gallery missing from payload');
 assert(saves[0].images[1].is_primary===1 && saves[0].img_product===saves[0].images[1].image_url,'Chosen primary not mirrored');
 assert(form.querySelector('[data-gallery-alt="1"]').value==='Bakside oppdatert','Failed save discarded gallery draft');
 visibleSave();
 failSave=false;document.querySelector('#sales-save-product').click();await wait();
 assert(saves.length===2 && document.querySelector('#sales-dialog').hidden,'Could not retry product save');
 SalesOnline.edit('gallery-product');await wait();
 assert(document.querySelector('[data-gallery-primary="1"]').checked,'Saved primary not restored');
 const form2=document.querySelector('#sales-product-form');form2.querySelector('details').open=true;
 form2.querySelector('[data-gallery-down="0"]').click();await wait();
 assert(form2.querySelector('[data-gallery-url="0"]').value===product.images[1].image_url,'Reordering failed');
 form2.querySelector('[data-gallery-remove="11"]').click();await wait();
 assert(form2.querySelectorAll('[data-gallery-url]').length===11,'Removing gallery image failed');
 assert(document.documentElement.scrollWidth<=innerWidth+1,'Horizontal overflow');
 assert(errors.length===0,'Browser errors: '+errors.join(';'));
 visibleSave();return {passed:true,width:innerWidth,embedded,images:12,footerReachable:true,retryPreservesDraft:true};
})()`;
(async()=>{
 const http=require('node:http');
 const server=http.createServer((req,res)=>{
  const name=new URL(req.url,'http://fixture.test').pathname.slice(1);
  if(!['embedded.html','standalone.html'].includes(name)){res.writeHead(404);res.end();return;}
  res.setHeader('Content-Type','text/html;charset=utf-8');res.end(fs.readFileSync(path.join(dir,name)));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try {
 for(const embedded of [false,true]){
  const fixture=path.join(dir,embedded?'embedded.html':'standalone.html');
  fs.writeFileSync(fixture,`<!doctype html><meta name="viewport" content="width=device-width"><style>
  *{box-sizing:border-box}body{margin:0;font:16px system-ui}[hidden]{display:none!important}${styles}</style>
  <body class="${embedded?'portal-wpreview portal-expwebpreview':''}"><div id="portal-legacy">${markup}</div>
  <dialog id="pwp-dialog"><div class="pwp-dialog-shell"><header class="pwp-dialog-head"><h2 id="pwp-dialog-title"></h2><button id="pwp-dialog-close">Lukk</button></header><div id="pwp-dialog-body"></div></div></dialog>
  <script>${stubs}</script><script>${scripts}</script></body>`);
  await browser('http://127.0.0.1:'+server.address().port+'/'+path.basename(fixture),checks,[1280,390,320],{outputDir:path.join(dir,embedded?'embedded':'standalone')});
 }
 } finally {await new Promise(resolve=>server.close(resolve));}
 console.log('Gallery editor fixtures:',dir);
})().catch(e=>{console.error(e);process.exitCode=1});
