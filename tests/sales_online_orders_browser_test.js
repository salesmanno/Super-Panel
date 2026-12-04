// Real Sales markup, styles, JavaScript and shared preview modal; synthetic orders only.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const {execFileSync}=require('node:child_process'),browser=require('./chromium_fixture');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sales-online-orders-'));
const markup=execFileSync('php',['-r','include "modules/sales_content.php";'],{encoding:'utf8'})
 .replace(/<script\b[^>]*src=[^>]*><\/script>/g,'').replace(/<link\b[^>]*>/g,'');
const styles=['sales-admin','sales-online-orders','portal-website-preview'].map(x=>fs.readFileSync('assets/'+x+'.css','utf8')).join('\n');
const scripts=['portal-preview-workspace','sales-online-orders','sales-admin'].map(x=>fs.readFileSync('assets/'+x+'.js','utf8')).join('\n');
const stubs=`
window.errors=[];window.apiCalls=[];window.version=1;window.rejectNext=false;window.holdShip=false;
addEventListener('error',e=>errors.push(e.message));window.confirm=()=>false;
const item={id:'item',product_id:'product',description:'Nettvare '+ 'LangtProduktnavn'.repeat(12),quantity:2,unit:'stk',unit_price_minor:12500,total_minor:25000,
 form_data:{area:'120'},form_answers:[{field_name:'area',label:'Kvadratmeter',value:'120',display_value:'120'}],notes:'Varemerknad'};
window.webOrder={id:'web-paid',order_number:'N-42',created_at:'2026-11-29 12:00:00',channel:'online',status:'paid',payment_status:'paid',
 payment_method:'vipps',currency:'NOK',total_minor:25000,subtotal_minor:25000,tax_minor:0,shipping_available:true,can_ship:true,shipping_revision:'v1',
 customer_source:'snapshot',customer:{id:'customer-42',name:'<b>Test Kunde</b>',email:'test@example.test',phone:'40000000',
 address_street:'Testveien 1',address_zip:'0001',address_city:'Oslo',address_country:'NO'},
 items:Array.from({length:18},(_,i)=>({...item,id:'item-'+i})),notes:'Ordremerknad',fulfillment_status:'new',tracking_number:''};
window.pending={...webOrder,id:'web-pending',order_number:'N-43',status:'pending',payment_status:'pending',can_ship:true,tracking_number:'TRACK-'.repeat(16)};
window.cash={...webOrder,id:'cash',order_number:'K-1',channel:'kiosk',payment_method:'cash',items:[item],register_document:null,received_minor:25000,change_minor:0};
window.fetch=async(url,options={})=>{
 const p=new URL(url,location.href).searchParams,action=p.get('action'),payload=options.body?JSON.parse(options.body):null;
 apiCalls.push({action,payload});
 const ok=data=>({ok:true,status:200,json:async()=>({success:true,...data})});
 if(action==='bootstrap')return ok({products:[],methods:[],tax_registered:0,csrf_token:'fixture-token',cart:{items:[],total_minor:0}});
 if(action==='orders')return ok({orders:[pending,webOrder,cash]});
 if(action==='register_state')return ok({register_state:{registers:[],cashier_name:'Test'}});
 if(action==='order')return ok({order:p.get('order_id')==='web-pending'?pending:p.get('order_id')==='cash'?cash:{...webOrder,shipping_revision:'v'+version}});
 if(action==='online_order_ship'){
  if(rejectNext){rejectNext=false;return {ok:false,status:409,json:async()=>({success:false,message:'Ordren er endret. Last inn siste versjon.'})};}
  if(holdShip)await new Promise(resolve=>window.resolveShip=resolve);
  webOrder={...webOrder,fulfillment_status:'shipped',tracking_number:payload.tracking_number,shipped_at:'2026-11-29T13:00:00+01:00',shipping_revision:'v'+(++version)};
  return ok({order:webOrder});
 }
 throw Error('Unexpected action '+action);
};`;
const checks=`(async()=>{
 const assert=(v,m)=>{if(!v)throw Error(m)},wait=()=>new Promise(r=>setTimeout(r,100));
 const visibleFooter=()=>{
  const b=document.getElementById('sales-online-ship-submit'),r=b?.getBoundingClientRect();
  assert(r&&r.height>0&&r.top>=0&&r.bottom<=innerHeight+1,'Shipment footer outside viewport');
  const content=document.getElementById('sales-dialog-body');
  const chain=[];for(let el=content;el&&chain.length<7;el=el.parentElement){const s=getComputedStyle(el);chain.push({id:el.id,cls:el.className,height:el.getBoundingClientRect().height,display:s.display,flex:s.flex,inline:el.style.cssText});}
  assert(content.getBoundingClientRect().height>180,'Order content collapsed: '+JSON.stringify(chain));
 };
 await wait();await wait();
 const rows=()=>[...document.querySelectorAll('#sales-orders [data-order]')];
 assert(rows().length===3,'Missing online/till orders');
 if(document.body.classList.contains('portal-expwebpreview')&&innerWidth<768){
  const row=rows()[0];
  assert(getComputedStyle(row).display==='grid','Mobile order still uses wide desktop columns');
  assert(row.getBoundingClientRect().width>=innerWidth-60&&row.getBoundingClientRect().height>80,'Mobile order test is measuring hidden content');
  assert(row.getBoundingClientRect().width<=innerWidth,'Order row wider than mobile viewport');
  assert(row.querySelectorAll('[data-label]').length===6,'Mobile order lost field labels');
 }
 const unpaid=document.querySelector('[data-order="web-pending"]');
 assert(unpaid.classList.contains('is-unpaid'),'Unpaid online row missing red state');
 const bg=getComputedStyle(unpaid.querySelector('td')).backgroundColor;
 assert(bg!=='rgba(0, 0, 0, 0)'&&bg!=='rgb(255, 255, 255)','Unpaid row has no visible background');
 document.querySelector('[data-sales-order-filter="online"]').click();assert(rows().length===2,'Online filter failed');
 document.querySelector('[data-sales-order-filter="kiosk"]').click();assert(rows().length===1,'Till filter failed');
 document.querySelector('[data-sales-order-filter="all"]').click();
 document.querySelector('[data-order="web-pending"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));await wait();
 assert(document.querySelector('[data-online-detail]'),'Keyboard did not open online order');
 assert(document.getElementById('sales-online-ship-submit')&&document.querySelector('.sales-online-warning').textContent.includes('endrer ikke betalingsstatus'),'Unpaid shipment lacks explicit payment warning');
 document.querySelector('#sales-dialog [data-close-dialog]').click();await wait();
 document.querySelector('[data-order="web-paid"]').click();await wait();
 const dialog=document.getElementById('sales-dialog');
 assert(dialog.textContent.includes('Kvadratmeter')&&dialog.textContent.includes('120'),'Missing custom answers');
 assert(dialog.textContent.includes('customer-42')&&dialog.textContent.includes('test@example.test')&&dialog.textContent.includes('Testveien 1'),'Missing full customer information');
 assert(dialog.textContent.includes('Ordremerknad')&&dialog.textContent.includes('Varemerknad'),'Missing purchase notes');
 assert(!dialog.querySelector('b'),'Customer name rendered as unsafe HTML');
 visibleFooter();
 let input=document.getElementById('sales-online-tracking');assert(input.maxLength===100,'Tracking length inconsistent with API');
 input.value='TRACK-DRAFT';version=2;rejectNext=true;
 document.getElementById('sales-online-ship-form').requestSubmit();await wait();
 assert(document.getElementById('sales-online-tracking').value==='TRACK-DRAFT','Draft lost after conflict');
 assert(document.getElementById('sales-online-ship-submit').disabled,'Stale revision can be submitted again');
 document.querySelector('[data-online-reload]').click();await wait();
 assert(document.getElementById('sales-online-tracking').value==='TRACK-DRAFT','Draft lost on reload');
 visibleFooter();
 holdShip=true;document.getElementById('sales-online-ship-form').requestSubmit();await wait();
 assert(SalesOnlineOrders.isBusy(),'Shipment did not enter busy state');
 document.querySelector('#sales-dialog [data-close-dialog]').click();assert(!dialog.hidden,'Pending shipment modal closed');
 if(document.body.classList.contains('portal-wpreview'))assert(PortalWorkspace.close()===false,'Shared modal closed during shipping');
 resolveShip();await wait();await wait();
 assert(!SalesOnlineOrders.isBusy()&&document.querySelector('[data-online-detail]').textContent.includes('Sendt'),'Successful shipment not reflected');
 const call=apiCalls.filter(x=>x.action==='online_order_ship').at(-1);
 assert(call.payload.tracking_number==='TRACK-DRAFT'&&call.payload.expected_revision==='v2'&&call.payload.csrf_token==='fixture-token','Shipment did not use latest revision, draft and CSRF');
 assert(!('payment_status' in call.payload),'Shipment attempts to change payment');
 visibleFooter();
 assert(document.documentElement.scrollWidth<=innerWidth+1,'Page has horizontal overflow');
 document.querySelector('#sales-dialog [data-close-dialog]').click();await wait();
 document.querySelector('[data-order="cash"]').click();await wait();
 assert(!document.querySelector('[data-online-detail]'),'Till receipt incorrectly uses online fulfillment');
 assert(errors.length===0,'Browser errors: '+errors.join(';'));
 document.querySelector('#sales-dialog [data-close-dialog]').click();await wait();
 document.querySelector('[data-order="web-paid"]').click();await wait();visibleFooter();
 return {passed:true,width:innerWidth,embedded:document.body.classList.contains('portal-wpreview'),checks:'filters, red unpaid, keyboard, customer, answers, fixed footer, conflict recovery, busy close, shipment, till receipt'};
})()`;
(async()=>{
 const server=http.createServer((req,res)=>{
  const name=new URL(req.url,'http://fixture.test').pathname.slice(1);
  if(!['standalone.html','embedded.html'].includes(name)){res.writeHead(404);res.end();return;}
  res.setHeader('Content-Type','text/html;charset=utf-8');res.end(fs.readFileSync(path.join(dir,name)));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  for(const embedded of [false,true]){
   const name=embedded?'embedded.html':'standalone.html';
   fs.writeFileSync(path.join(dir,name),`<!doctype html><html lang="nb"><meta name="viewport" content="width=device-width"><style>
    *{box-sizing:border-box}body{margin:0;font:16px system-ui}[hidden]{display:none!important}.subtab-content:not(#sales-transactions){display:none!important}#sales-transactions{display:block!important}${styles}</style>
    <body class="${embedded?'portal-wpreview portal-expwebpreview':''}"><div id="portal-legacy">${markup}</div>
    <dialog id="pwp-dialog"><div class="pwp-dialog-shell"><header class="pwp-dialog-head"><h2 id="pwp-dialog-title"></h2><button id="pwp-dialog-close">Lukk</button></header><div id="pwp-dialog-body"></div></div></dialog>
    <script>if(document.body.classList.contains('portal-expwebpreview'))document.body.appendChild(document.getElementById('sales-admin'));</script>
    <script>${stubs}</script><script>${scripts}</script></body></html>`);
   await browser('http://127.0.0.1:'+server.address().port+'/'+name,checks,[1280,390,320],{height:560,outputDir:path.join(dir,embedded?'embedded':'standalone')});
  }
 }finally{await new Promise(resolve=>server.close(resolve));}
 console.log('Online order fixture screenshots:',dir);
})().catch(e=>{console.error(e);process.exitCode=1;});
