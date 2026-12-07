// Disposable HTTP fixture; actual notification client, stylesheet and existing toast implementation.
const fs=require('node:fs'),http=require('node:http');
const browser=require('./chromium_fixture');
let rows=[],receipts=new Map(),acks=[],decisions=[],failAck=false,failDecision=false;
const stamp='2026-03-01 15:30:00';
function reset(){
    acks=[];decisions=[];failAck=false;failDecision=false;
    rows=[
        {resource_id:'pending',source_type:'event_ticket',registration_id:'original-registration',status:'pending',can_decide:true,payment_status:'unpaid',ticket_price:150,amount_due:150,payment_group:'same-event-payment'},
        {resource_id:'paid',source_type:'event_ticket',status:'approved',can_decide:false,payment_status:'paid',ticket_price:100,amount_due:0,payment_group:'same-event-payment'},
        ...Array.from({length:30},(_,i)=>({resource_id:'extra-'+i,source_type:'event_ticket',status:'approved',can_decide:false,payment_status:'paid'})),
        {resource_id:'rental-row',module:'rental',service:'rental-1',source_type:'rental_request',status:'pending',can_decide:true,payment_status:'unpaid',start_date:'2026-12-12',start_time:'16:00:00',end_date:'2026-12-13',end_time:'11:00:00'},
        {resource_id:'booking-row',module:'reservation',service:'service-1',source_type:'service_booking',status:'pending',can_decide:true,payment_status:'unpaid',staff_name:'Anne Utfører',booking_date:'2026-12-10',start_time:'13:00:00',end_time:'14:00:00',show_address:true,address:'Kundeveien 9, 4010 Stavanger'},
        {resource_id:'member',module:'membership',service:'plan-1',source_type:'membership',status:'active',can_decide:false,payment_status:'paid',amount:300}
    ].map(row=>({module:'events',service:'event-1',customer_name:'Test Kunde',email:'test@example.invalid',phone:'12345678',created_at:stamp,quantity:1,...row}));
    receipts=new Map();
}
const server=http.createServer(async(req,res)=>{
    let raw='';for await(const chunk of req)raw+=chunk;
    const url=new URL(req.url,'http://fixture.invalid'),body=raw?JSON.parse(raw):null;
    const json=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
    if(url.pathname==='/favicon.ico'){res.writeHead(204);res.end();return;}
    if(url.pathname==='/test'){
        if(body.action==='review')reset();
        if(body.action==='empty')rows=[];
        if(body.action==='incoming')rows.push({...rows[0],resource_id:'incoming'});
        if(body.action==='unpolled')rows.push({...rows[0],resource_id:'unpolled-product',module:'sales',service:'sale-1',source_type:'sales_order',status:'paid',can_decide:false,payment_status:'paid',address:'Nettveien 1, 4000 Stavanger',order_number:'NETT-12',amount:200,order_items:[{name:'Valgt produkt <img src=x>',quantity:2,amount:200},{name:'Annen vare',quantity:1,amount:50}]});
        if(body.action==='failAck')failAck=true;
        if(body.action==='failDecision')failDecision=true;
        json({success:true,acks,decisions});return;
    }
    if(url.pathname==='/api/notice_feed.php'){
        if(body){
            if(failAck){failAck=false;json({success:false,message:'Kvittering feilet.'},500);return;}
            acks.push(body.receipts);
            const ids=body.receipts.flatMap(key=>receipts.get(key)||[]);
            rows=rows.filter(row=>!ids.includes(row.resource_id));
            json({success:true});return;
        }
        const module=url.searchParams.get('module'),service=url.searchParams.get('service_id');
        if(module){
            const selected=rows.filter(r=>r.module===module&&r.service===service).map(row=>{
                const receipt='row:'+row.resource_id;receipts.set(receipt,[row.resource_id]);
                return {...row,receipt};
            });
            const receipt='batch:'+Date.now()+':'+Math.random();
            receipts.set(receipt,selected.map(row=>row.resource_id));
            json({success:true,csrf_token:'fixture-csrf',decision_tokens:{rental:'rental-token',service:'service-token'},
                details:{rows:selected,receipt,snapshot:'fixture-snapshot',next_offset:selected.length,more:false}});return;
        }
        const groups=new Map();
        for(const row of rows){
            const key=row.module+row.service;
            if(!groups.has(key))groups.set(key,{module_key:row.module,service_id:row.service,
                title:row.module==='events'?'Arrangement <img src=x onerror=alert(1)>':row.module,count:0,newest:stamp});
            groups.get(key).count++;
        }
        json({success:true,csrf_token:'fixture-csrf',services:[...groups.values(),
            {module_key:'events',service_id:'empty-event',title:'Ingen nye',count:'0',newest:stamp}]});return;
    }
    if(url.pathname==='/api/get_rental_schedule.php'){json({success:true,requests:[{id:'rental-row',decision_version:'version'}]});return;}
    if(['/api/approve_registration.php','/api/reject_registration.php','/api/update_rental_schedule.php','/api/services/respond_booking.php'].includes(url.pathname)){
        if(failDecision){failDecision=false;json({success:false,message:'Behandlingen feilet.'},409);return;}
        decisions.push({path:url.pathname,body});json({success:true});return;
    }
    if(url.pathname.startsWith('/assets/')){
        res.setHeader('Content-Type',url.pathname.endsWith('.css')?'text/css':'text/javascript');
        res.end(fs.readFileSync('.'+url.pathname));return;
    }
    reset();
    if(url.searchParams.has('empty'))rows=[];
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.end(`<!doctype html><html lang="no"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
        <link rel="stylesheet" href="/assets/registration-notices.css"><style>body{font-family:system-ui;background:#edf2ee;margin:16px}.module-tabs{display:none}#tenant-notifications{max-width:600px}.po-notice-card{position:relative;padding:12px;margin:8px 0}.po-notice-dismiss{position:absolute;right:0;top:0}</style>
        <body class="${url.searchParams.get('mode')==='legacy'?'':'portal-expwebpreview exp-is-ready'}">
        <h1>Registreringer</h1><div class="module-tabs">${['events','membership','rental','reservation'].map(m=>`<button data-module="${m}"></button>`).join('')}</div>
        <span id="po-notice-count"></span><div id="tenant-notifications"></div>
        ${fs.readFileSync('includes/toast_notification.php','utf8')}
        <script>window.PortalOverview={tab:key=>document.querySelector('[data-module="'+key+'"]')};window.noticeBroadcasts=[];document.addEventListener('portal:notices',e=>noticeBroadcasts.push(e.detail));</script>
        <script src="/assets/tenant_notifications.js"></script></body></html>`);
});
const checks=`(async()=>{
    const check=(ok,message)=>{if(!ok)throw new Error(message);};
    const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    const until=async fn=>{for(let i=0;i<100;i++){if(fn())return;await wait(30);}throw new Error('Wait timed out');};
    const test=async action=>(await fetch('/test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action})})).json();
    check(!document.querySelector('dialog[open]'),'Notifications must not automatically open a list');
    check(document.querySelectorAll('.toast-notification').length>0,'Existing toast system announces registrations');
    const initialToastCount=document.querySelectorAll('.toast-notification:not(.hiding)').length;
    await TenantNotifications.check();TenantNotifications.render();
    check(document.querySelectorAll('.toast-notification:not(.hiding)').length===initialToastCount,'Unchanged unread state must not fire another toast');
    await test('unpolled');await TenantNotifications.check();
    check(document.querySelectorAll('.toast-notification:not(.hiding)').length===1,'A new service replaces the previous activity toast rather than leaving orphaned toasts');
    await test('empty');await TenantNotifications.check();
    await until(()=>!document.querySelector('.toast-notification'));
    await TenantNotifications.check();
    check(!document.querySelector('.toast-notification'),'An empty feed never announces activity and removes stale toast');
    check(noticeBroadcasts.at(-1).services.length===0,'No toast and no green outlines use the same empty state');
    await TenantNotifications.openService('events','not-unread');
    check(!document.querySelector('.toast-notification'),'Opening a service without unread activity must not fire an empty-state toast');
    await test('review');await TenantNotifications.check();
    check(document.querySelector('.toast-notification'),'Genuinely new activity still announces after an empty feed');
    if(document.body.classList.contains('portal-expwebpreview')){
        const toastBounds=document.querySelector('.toast-notification-container').getBoundingClientRect();
        check(toastBounds.left>=0&&toastBounds.right<=innerWidth,'Toast stays within mobile viewport above island');
    }
    check(!document.querySelector('#tenant-notifications img'),'Service names are text, not executable HTML');
    check(noticeBroadcasts.at(-1).services.find(s=>s.id==='event-1')?.count===32,'Unread services broadcast for highlight bridge');
    check(!TenantNotifications.snapshot().some(s=>s.module_key==='sales'),'Product is absent from the cached poll');
    await test('unpolled');
    check(await TenantNotifications.openIfNew('sales','sale-1',{title:'Nettprodukt'}),'Fresh selected activity opens without waiting for the next poll');
    check(document.querySelector('dialog[open] .rn-entry'),'New product activity opens a modal list, not just a toast');
    const product=document.querySelector('dialog[open] .rn-entry');
    check(product.textContent.includes('Nettveien 1, 4000 Stavanger')&&product.textContent.includes('NETT-12'),'Online order displays full shipping address and order number');
    check(product.querySelectorAll('.rn-order-items li').length===2&&product.textContent.includes('Valgt produkt <img src=x> × 2'),'Order contents preserve full product names and quantities as safe text');
    check(!product.querySelector('img'),'Order contents cannot inject markup');
    document.querySelector('dialog[open] .rn-ack').click();
    await until(()=>!document.querySelector('dialog[open]'));
    check(await TenantNotifications.openIfNew('sales','sale-1',{title:'Nettprodukt'})===false,'Empty activity reports customer-view fallback');
    check(!document.querySelector('dialog[open]'),'Empty activity does not leave an empty list');
    await TenantNotifications.openService('events','event-1');
    let dialog=document.querySelector('dialog[open]');
    check(dialog&&dialog.querySelectorAll('.rn-entry').length===32,'Only the selected service opens with every returned row');
    check(dialog.querySelectorAll('.rn-actions').length===1,'Only pending unpaid row has approval/rejection');
    check(dialog.querySelector('[data-notice-resource="paid"] .is-paid'),'Payment status shown as read-only');
    check(dialog.querySelector('[data-notice-resource="pending"] .rn-status').textContent==='Ubetalt','Payment status is not replaced by registration approval status');
    const eventFacts=dialog.querySelector('[data-notice-resource="pending"] .rn-facts').textContent;
    check(eventFacts.includes('Billettpris')&&eventFacts.includes('Å betale')&&eventFacts.includes('01.03.2026 kl. 15:30'),'Event displays ticket price, amount due and Norwegian booking date/time');
    check([...dialog.querySelectorAll('[data-notice-resource="pending"] .rn-facts dd')].at(-1).textContent===[...dialog.querySelectorAll('[data-notice-resource="paid"] .rn-facts dd')].at(-1).textContent,'Separate participants retain the same visible payment group');
    check(dialog.querySelector('[data-notice-resource="pending"] .rn-contact').textContent.includes('test@example.invalid')&&dialog.querySelector('[data-notice-resource="pending"] .rn-contact').textContent.includes('12345678'),'Participant email and telephone remain available');
    check(!dialog.querySelector('[data-notice-resource="member"]'),'No other service data in this window');
    let bounds=dialog.getBoundingClientRect(),save=dialog.querySelector('.rn-ack').getBoundingClientRect();
    check(bounds.left>=-1&&bounds.right<=innerWidth+1&&save.bottom<=innerHeight,'Modal and acknowledgement fit viewport');
    check(dialog.querySelector('.rn-body').scrollHeight>dialog.querySelector('.rn-body').clientHeight,'Long list scrolls inside fixed modal');
    dialog.querySelector('.rn-body').scrollTop=99999;
    check(dialog.querySelector('.rn-ack').getBoundingClientRect().bottom<=innerHeight,'Acknowledgement stays reachable while scrolling');
    const oldToastCount=document.querySelectorAll('.toast-notification').length;
    await test('incoming');await TenantNotifications.check();
    await until(()=>document.querySelectorAll('.toast-notification').length>oldToastCount);
    check(dialog.querySelectorAll('.rn-entry').length===32,'Toast announces live arrivals without changing the open list snapshot');
    dialog.querySelector('.rn-ack').click();
    await until(()=>!document.querySelector('dialog[open]'));await TenantNotifications.check();
    await until(()=>TenantNotifications.snapshot().find(s=>s.service_id==='event-1')?.count===1);
    check(TenantNotifications.snapshot().find(s=>s.service_id==='event-1')?.count===1,'Incoming entry survives acknowledging open snapshot');
    check(TenantNotifications.snapshot().find(s=>s.service_id==='plan-1')?.count===1,'Another service remains unread');
    await TenantNotifications.openService('events','event-1');
    await test('failDecision');document.querySelector('dialog[open] .rn-approve').click();
    await until(()=>document.querySelector('dialog[open] .rn-error')?.textContent.includes('Behandlingen feilet'));
    check(document.querySelector('dialog[open]')&&!document.querySelector('dialog[open] .rn-approve').disabled,'Failed decision keeps usable list open');
    document.querySelector('dialog[open] .rn-reject').click();
    await until(()=>!document.querySelector('dialog[open]'));
    let state=await test('state');
    check(state.decisions.at(-1).path==='/api/reject_registration.php','Event rejection calls real domain endpoint contract');
    check(state.decisions.at(-1).body.registration_id==='original-registration','Ticket action targets its original shared registration, never the ticket ID');
    await TenantNotifications.check();
    await TenantNotifications.openService('rental','rental-1');
    check(document.querySelector('dialog[open] .rn-facts').textContent.includes('12.12.2026 kl. 16:00')&&document.querySelector('dialog[open] .rn-facts').textContent.includes('13.12.2026 kl. 11:00'),'Rental shows both dates and both times');
    document.querySelector('dialog[open] .rn-approve').click();
    await until(()=>!document.querySelector('dialog[open]'));
    state=await test('state');
    check(state.decisions.at(-1).body.expected_version==='version'&&state.decisions.at(-1).body.csrf_token==='rental-token','Rental uses fresh request version and existing CSRF');
    await TenantNotifications.check();
    await TenantNotifications.openService('reservations','service-1');
    check(document.querySelector('dialog[open] .rn-facts').textContent.includes('10.12.2026 · 13:00–14:00')&&document.querySelector('dialog[open] .rn-facts').textContent.includes('Kundeveien 9, 4010 Stavanger'),'Service displays booked slot and customer work address');
    check(document.querySelector('dialog[open] .rn-facts').textContent.includes('Utføres avAnne Utfører'),'Service notice displays assigned employee');
    document.querySelector('dialog[open] .rn-approve').click();await until(()=>!document.querySelector('dialog[open]'));
    state=await test('state');
    check(state.decisions.at(-1).path==='/api/services/respond_booking.php'&&state.decisions.at(-1).body.action==='approve','Free booking uses existing response/email flow: '+JSON.stringify(state.decisions));
    await TenantNotifications.check();
    await TenantNotifications.openService('membership','plan-1');
    check(document.querySelector('dialog[open] .rn-facts').textContent.includes('Medlemspris')&&document.querySelector('dialog[open] .rn-facts').textContent.includes('300'),'Membership notice displays the membership price');
    await test('failAck');document.querySelector('dialog[open] .rn-ack').click();
    await until(()=>document.querySelector('dialog[open] .rn-error')?.textContent.includes('Kvittering feilet'));
    check(document.querySelector('dialog[open]')&&!document.querySelector('dialog[open] .rn-ack').disabled,'Failed acknowledgement retains list and retry');
    document.querySelector('dialog[open] .rn-ack').click();await until(()=>!document.querySelector('dialog[open]'));
    await TenantNotifications.check();await until(()=>TenantNotifications.snapshot().length===0);
    check(TenantNotifications.snapshot().length===0,'Unread indicators clear after successful review');
    await test('review');await TenantNotifications.check();
    await until(()=>TenantNotifications.snapshot().find(s=>s.service_id==='event-1')?.count===32);
    let allOpened=false;
    const acksBeforeAll=(await test('state')).acks.length;
    await TenantNotifications.openService('events','event-1',{openAll:()=>{allOpened=true;}});
    const completeBounds=document.querySelector('dialog[open] .rn-footer .rn-more').getBoundingClientRect();
    const acknowledgementBounds=document.querySelector('dialog[open] .rn-ack').getBoundingClientRect();
    check(completeBounds.left>=0&&completeBounds.right<=innerWidth&&acknowledgementBounds.bottom<=innerHeight,'Vis alle and acknowledgement stay reachable on mobile');
    document.querySelector('dialog[open] .rn-footer .rn-more').click();
    await until(()=>allOpened&&!document.querySelector('dialog[open]'));
    check((await test('state')).acks.length===acksBeforeAll,'Vis alle must not acknowledge unread registrations');
    check(TenantNotifications.snapshot().find(s=>s.service_id==='event-1')?.count===32,'Vis alle preserves unread state');
    await TenantNotifications.openService('events','event-1');
    return {passed:true,width:innerWidth,legacy:!document.body.classList.contains('portal-expwebpreview'),checks:'toast, selected list, pending/paid, mobile scroll, fresh approvals, scoped acknowledgement, incoming preservation, errors'};
})()`;
(async()=>{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+server.address().port;
    await browser(origin,checks,[1280,390,320],{height:700});
    await browser(origin+'/?mode=legacy',checks,[390],{height:700});
    await browser(origin+'/?empty=1',`(async()=>{
        await TenantNotifications.check();
        if(TenantNotifications.snapshot().length || document.querySelector('.toast-notification'))
            throw new Error('Login with no new activity must not show a toast, including string zero counts');
        return {passed:true,checks:'empty login stays silent'};
    })()`,[390],{height:700});
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
