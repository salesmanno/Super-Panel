/* One user-scoped feed for legacy and the actual customer preview. */
window.TenantNotifications = (() => {
    'use strict';
    let services=[], otherPolls=[], csrf='', busy=false, timer, active=null, revision=0, quietNext=false, checkAgain=false;
    let announcedServices=new Map(), activityToast=null;
    const names={events:'Arrangementer',rental:'Utleie',membership:'Medlemskap',sales:'Salg',reservation:'Timebestillinger'};
    const kinds={event_registration:'Påmelding',event_ticket:'Billettkjøp',rental_request:'Leieforespørsel',
        rental_contract:'Leieavtale',membership:'Medlemskap',membership_renewal:'Fornyelse',service_booking:'Timebestilling',sales_order:'Kjøp'};
    const statuses={pending:'Venter',waiting:'Venter',approved:'Godkjent',confirmed:'Godkjent',active:'Aktiv',
        paid:'Betalt',completed:'Fullført',rejected:'Avslått',cancelled:'Avsluttet',refunded:'Refundert',payment_pending:'Avventer betaling',expired:'Utløpt'};
    const paymentStatuses={paid:'Betalt',completed:'Betalt',betalt:'Betalt',unpaid:'Ubetalt',pending:'Avventer betaling',
        payment_pending:'Avventer betaling',partial:'Delbetalt',authorized:'Reservert',failed:'Betaling feilet',
        cancelled:'Kansellert',refunded:'Refundert',free:'Gratis',unknown:'Uavklart'};
    const money=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value))
        ?new Intl.NumberFormat('nb-NO',{style:'currency',currency:'NOK'}).format(Number(value)):'Ikke oppgitt';
    function dateText(value,withTime=false) {
        if(typeof value!=='string')return 'Ikke oppgitt';
        const match=value.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
        if(!match)return 'Ikke oppgitt';
        return `${match[3]}.${match[2]}.${match[1]}`+(withTime&&match[4]?` kl. ${match[4]}:${match[5]}`:'');
    }
    const timeText=value=>typeof value==='string'&&/^\d{2}:\d{2}/.test(value)?value.slice(0,5):'Ikke oppgitt';
    const previewModule=module=>module==='reservation'?'reservations':module;
    const node=(tag,text,cls)=>{
        const n=document.createElement(tag);
        if(text!==undefined)n.textContent=text;
        if(cls)n.className=cls;
        return n;
    };
    const button=(text,cls,action)=>{
        const b=node('button',text,cls);b.type='button';b.onclick=action;return b;
    };
    const host=()=>document.getElementById('tenant-notifications');
    const describe=item=>`${item.count} nye registreringer · ${item.title}`;
    const hasModule=module=>!!window.PortalOverview?.tab(module);
    // This is also the exact set sent to the preview for green service outlines.
    const unreadServices=()=>services.filter(s=>Number.isSafeInteger(s.count)&&s.count>0
        &&typeof s.service_id==='string'&&s.service_id.trim()!=='');
    function broadcast() {
        document.dispatchEvent(new CustomEvent('portal:notices',{detail:{services:unreadServices().map(s=>({
            module:previewModule(s.module_key),id:s.service_id,count:s.count
        }))}}));
    }
    async function request(url,body) {
        const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
        try {
            const response=await fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json'},
                body:JSON.stringify(body),signal:controller.signal}:{cache:'no-store',signal:controller.signal});
            const data=await response.json();
            if(!response.ok||!data.success)throw new Error(data.message||'Kunne ikke hente registreringene.');
            return data;
        } finally {clearTimeout(timeout);}
    }
    function showError(message) {
        const target=host();if(!target)return;
        target.replaceChildren(node('p',message,'po-error'),button('Prøv igjen','btn btn-sm btn-outline-primary',check));
        target.querySelector('p').setAttribute('role','alert');
    }
    function render() {
        const target=host();
        const count=services.reduce((sum,s)=>sum+s.count,0);
        const badge=document.getElementById('po-notice-count');
        if(badge)badge.textContent=count+otherPolls.length?String(count+otherPolls.length):'';
        if(target){
            target.dataset.count=String(count+otherPolls.length);target.replaceChildren();
            if(!count&&!otherPolls.length)target.append(node('p','Ingen nye registreringer. Du er oppdatert.','po-empty'));
            for(const service of services){
                const card=node('article',undefined,'po-notice-card');
                const open=button('','po-notice-open',()=>openService(service));
                open.append(node('small',names[service.module_key]||service.module_key),
                    node('strong',service.title),node('span',`${service.count} nye · Se på →`));
                const dismiss=button('×','po-notice-dismiss',()=>dismissService(service,dismiss));
                dismiss.setAttribute('aria-label',`Kvitter ut nye registreringer for ${service.title}`);
                card.append(open,dismiss);target.append(card);
            }
            for(const poll of otherPolls){
                const card=node('article',undefined,'po-notice-card');
                const labels={payment_received:'Betaling mottatt',cancellation:'Kansellering'};
                const label=labels[poll.action_type]||'Ny oppdatering';
                const open=button('','po-notice-open',()=>runOther(poll,false,card));
                open.append(node('small',names[poll.module_source]||poll.module_source),node('strong',label),node('span','Åpne →'));
                const close=button('×','po-notice-dismiss',()=>runOther(poll,true,card));close.setAttribute('aria-label','Lukk varsel');
                card.append(open,close);target.append(card);
            }
        }
        broadcast();
        // Reuse the existing toast host, not a separate notification framework.
        const unread=unreadServices();
        const current=new Map(unread.map(s=>[s.module_key+':'+s.service_id,s]));
        const visible=!document.body.classList.contains('portal-expwebpreview')||document.body.classList.contains('exp-is-ready');
        if(activityToast){
            const remaining=current.get(activityToast.key);
            if(!remaining || remaining.count!==activityToast.count || remaining.newest!==activityToast.newest){
                window.toast?.close?.(activityToast.id);
                activityToast=null;
            }
        }
        const service=unread.find(s=>{
            const previous=announcedServices.get(s.module_key+':'+s.service_id);
            return !previous || s.count>previous.count || s.newest>previous.newest;
        });
        if(visible&&service&&!quietNext&&window.toast?.show){
            // Keep only one activity toast. Otherwise an older toast can survive
            // after the last unread service has been acknowledged.
            if(activityToast){
                window.toast?.close?.(activityToast.id);
                activityToast=null;
            }
            let manuallyClosed=false;
            const safe=String(`${service.title}: ${service.count} nye registreringer. ${document.body.classList.contains('portal-expwebpreview')?'Velg «Se på» i øya og trykk på tjenesten.':'Åpne varslene for å se mer.'}`)
                .replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
            const id=window.toast.show('Nye registreringer',safe,'info',{duration:9000,onClose:()=>{
            if(manuallyClosed)dismissService(service,{disabled:false});
            }});
            activityToast={id,key:service.module_key+':'+service.service_id,count:service.count,newest:service.newest};
            document.getElementById(id)?.querySelector('.toast-notification-close')?.addEventListener('click',()=>{manuallyClosed=true;},{capture:true});
        }
        if(visible)announcedServices=current;
        quietNext=false;
    }
    async function check() {
        if(busy){checkAgain=true;return;}
        busy=true;const version=revision;
        try {
            const result=await request('/api/notice_feed.php');
            if(version!==revision)return;
            csrf=result.csrf_token;
            services=(result.services||[]).filter(s=>hasModule(s.module_key)&&typeof s.service_id==='string'&&s.service_id.trim()!==''
                &&Number.isSafeInteger(Number(s.count))&&Number(s.count)>0)
                .map(s=>({...s,count:Number(s.count)}));
            otherPolls=(result.other_polls||[]).filter(p=>hasModule(p.module_source));
            render();
        } catch(error){showError(error.name==='AbortError'?'Det tar for lang tid å hente varsler. Prøv igjen.':error.message);}
        finally{busy=false;if(checkAgain){checkAgain=false;check();}}
    }
    async function runOther(poll,dismissed,card) {
        if(card.dataset.busy)return;
        card.dataset.busy='true';card.querySelectorAll('button').forEach(b=>b.disabled=true);
        try {
            if(!dismissed&&await window.PortalOverview.open(poll.module_source,poll)===false)return;
            revision++;
            await request('/api/set_polling_complete.php',{poll_id:poll.id,csrf_token:csrf,dismissed});
            otherPolls=otherPolls.filter(p=>p.id!==poll.id);render();
        }catch(error){showError(error.message);}
        finally{delete card.dataset.busy;card.querySelectorAll('button').forEach(b=>b.disabled=false);}
    }
    function makeDialog(service, options = {}) {
        const dialog=node('dialog',undefined,'registration-notices');
        dialog.id='registration-notices';dialog.setAttribute('aria-labelledby','registration-notices-title');
        const header=node('header',undefined,'rn-header');
        const heading=node('div');heading.append(node('small',names[service.module_key]||'Registreringer'));
        const title=node('h2',service.title);title.id='registration-notices-title';heading.append(title);
        const close=button('×','rn-close',()=>dialog.close());
        close.setAttribute('aria-label','Lukk listen uten å kvittere');
        header.append(heading,close);
        const body=node('div',undefined,'rn-body');
        const error=node('p','','rn-error');error.setAttribute('role','alert');
        const footer=node('footer',undefined,'rn-footer');
        const ack=button('Jeg er oppdatert','rn-ack',()=>acknowledgeView(view));
        ack.disabled=true;
        if (options.openAll) {
            const all=button(options.allLabel||'Vis alle','rn-more',async()=>{
                if(view.acting)return;
                // Switching to the complete overview does not acknowledge unread entries.
                dialog.close();
                try { await options.openAll(); }
                catch(error) { window.toast?.quickError?.('Kunne ikke åpne oversikten',error.message); }
            });
            footer.append(all);
        }
        footer.append(error,ack);dialog.append(header,body,footer);document.body.append(dialog);
        const view={dialog,body,error,ack,close,service,receipts:[],offset:0,more:false,loading:false,acting:false,paymentGroups:new Map()};
        dialog.addEventListener('cancel',event=>{if(view.acting)event.preventDefault();});
        dialog.addEventListener('close',()=>{if(active===view)active=null;dialog.remove();});
        dialog.showModal();
        return view;
    }
    async function loadPage(view, initialResult = null) {
        if(view.loading)return;
        view.loading=true;
        view.error.textContent='';view.ack.disabled=true;
        view.moreButton?.remove();
        const loading=node('p','Henter nye registreringer …','rn-empty');view.body.append(loading);
        try {
            const result=initialResult || await request('/api/notice_feed.php?'+new URLSearchParams({
                module:view.service.module_key,service_id:view.service.service_id,offset:view.offset,
                ...(view.snapshot?{snapshot:view.snapshot}:{})
            }));
            if(!view.dialog.open)return;
            csrf=result.csrf_token;view.tokens=result.decision_tokens;
            const details=result.details;
            view.snapshot=details.snapshot;
            view.receipts.push(details.receipt);view.offset=details.next_offset;view.more=details.more;
            for(const row of details.rows)view.body.append(renderRow(row,view));
            if(!view.offset)view.body.append(node('p','Ingen nye registreringer for denne tjenesten.','rn-empty'));
            if(view.more){
                view.moreButton=button('Vis flere','rn-more',()=>loadPage(view));view.body.append(view.moreButton);
                view.ack.title='Kvitterer bare ut registreringene du har hentet inn i listen.';
            }else{
                view.ack.removeAttribute('title');
            }
        } catch(error){view.error.textContent=error.message;
            view.moreButton=button('Prøv igjen','rn-more',()=>loadPage(view));view.body.append(view.moreButton);
        } finally{loading.remove();view.loading=false;view.ack.disabled=!view.receipts.length;}
    }
    function renderRow(row,view) {
        const card=node('article',undefined,'rn-entry');
        card.dataset.noticeResource=row.resource_id;
        const top=node('div',undefined,'rn-entry-top');
        const paid=['paid','completed','betalt'].includes(String(row.payment_status).toLowerCase());
        top.append(node('span',kinds[row.source_type]||'Registrering','rn-kind'),
            node('span',paymentStatuses[String(row.payment_status).toLowerCase()]||'Uavklart betaling',paid?'rn-status is-paid':'rn-status is-unpaid'));
        card.append(top,node('h3',row.customer_name));
        const facts=node('dl',undefined,'rn-facts');
        const fact=(label,value)=>{const pair=node('div');pair.append(node('dt',label),node('dd',value||'Ikke oppgitt'));facts.append(pair);};
        const openSalesOrder = async orderId => {
            if (!orderId) return;
            view.dialog.close();
            if (typeof window.PortalOpenSalesOrder === 'function') {
                await window.PortalOpenSalesOrder(orderId);
                return;
            }
            const salesTab = document.querySelector('[data-bs-target="#tab-sales"], a[href="#tab-sales"]');
            if (salesTab && window.bootstrap?.Tab) window.bootstrap.Tab.getOrCreateInstance(salesTab).show();
            const txTab = document.querySelector('a[href="#sales-transactions"],[data-bs-target="#sales-transactions"]');
            if (txTab && window.bootstrap?.Tab) window.bootstrap.Tab.getOrCreateInstance(txTab).show();
            if (typeof window.SalesAdminShowOrder === 'function') {
                await window.SalesAdminShowOrder(String(orderId));
            }
        };
        if(row.source_type==='sales_order'){
            fact('Bestilt',dateText(row.created_at,true));
            if(row.order_number){
                const pair=node('div');
                pair.append(node('dt','Ordre'));
                const dd=node('dd');
                if(row.order_id){
                    const link=node('button',row.order_number,'rn-order-link');
                    link.type='button';
                    link.style.cssText='padding:0;border:0;background:transparent;color:#176c69;font:inherit;font-weight:700;text-decoration:underline;cursor:pointer';
                    link.addEventListener('click',()=>openSalesOrder(row.order_id));
                    dd.append(link);
                }else dd.textContent=row.order_number;
                pair.append(dd);
                facts.append(pair);
            }
            fact('Ordresum',money(row.order_total ?? row.amount));
            fact('Levering',`${row.fulfillment_status==='shipped'?'Sendt':'Ikke sendt'}${row.freighter?` · ${row.freighter}`:''}${row.address?` · ${row.address}`:''}`);
        } else {
            fact('Bestilt',dateText(row.created_at,true));
            fact('Status',statuses[row.status]||'Registrert');
            if(row.source_type==='service_booking'){
                fact('Utføres av',row.staff_name||'Ikke tildelt');
                fact('Avtalt time',`${dateText(row.booking_date)} · ${timeText(row.start_time)}–${timeText(row.end_time)}`);
                if(row.show_address)fact('Kundens adresse',row.address);
            }
            if(['rental_request','rental_contract'].includes(row.source_type)){
                fact('Fra',`${dateText(row.start_date)} kl. ${timeText(row.start_time)}`);
                fact('Til',`${dateText(row.end_date)} kl. ${timeText(row.end_time)}`);
            }
            if(['event_registration','event_ticket'].includes(row.source_type)){
                fact('Billettpris',money(row.ticket_price));
                fact('Å betale',money(row.amount_due));
            }
            if(['membership','membership_renewal'].includes(row.source_type))fact('Medlemspris',money(row.amount));
            if(row.payment_group){
                if(!view.paymentGroups.has(row.payment_group))view.paymentGroups.set(row.payment_group,view.paymentGroups.size+1);
                fact('Betalingskobling',`Bestilling ${view.paymentGroups.get(row.payment_group)} · samme nummer betyr felles betaling`);
            }
        }
        card.append(facts);
        if(row.source_type==='sales_order'&&Array.isArray(row.order_items)){
            const list=node('ul',undefined,'rn-order-items');
            for(const item of row.order_items)list.append(node('li',`${item.name} × ${Number(item.quantity).toLocaleString('nb-NO')} · ${money(item.amount)}`));
            card.append(node('h4','Varer'),list);
        }
        const contact=node('div',undefined,'rn-contact');
        for(const [label,value,scheme] of [['E-post',row.email,'mailto:'],['Telefon',row.phone,'tel:']]){
            const pair=node('div');
            pair.append(node('small',label));
            if(value){
                const link=node('a',value);link.href=scheme+encodeURIComponent(value);pair.append(link);
            }else pair.append(node('span','Ikke oppgitt'));
            contact.append(pair);
        }
        card.append(contact);
        if(row.source_type!=='sales_order' && Number(row.quantity)>1)card.append(node('p',`${Number(row.quantity)} personer / enheter`,'rn-date'));
        if(row.source_type==='sales_order' && row.order_id){
            const actions=node('div',undefined,'rn-actions');
            const openBtn=button('Åpne salgsordre','rn-approve',()=>openSalesOrder(row.order_id));
            actions.append(openBtn);
            card.append(actions);
        } else if(row.can_decide){
            const actions=node('div',undefined,'rn-actions');
            actions.append(button('Avslå','rn-reject',()=>decide(row,view,'reject')),
                button('Godkjenn','rn-approve',()=>decide(row,view,'approve')));
            card.append(actions);
        }
        return card;
    }
    function lock(view,value) {
        view.acting=value;
        view.dialog.querySelectorAll('button').forEach(b=>b.disabled=value);
    }
    async function ack(receipts) {
        revision++;
        await request('/api/notice_feed.php',{csrf_token:csrf,receipts});
        quietNext=true;
    }
    async function acknowledgeView(view) {
        if(view.acting||view.loading)return;
        lock(view,true);view.error.textContent='';
        try {
            await ack(view.receipts);view.dialog.close();await check();
        } catch(error){view.error.textContent=error.message;}
        finally{lock(view,false);}
    }
    async function decide(row,view,action) {
        if(view.acting||view.loading)return;
        lock(view,true);view.error.textContent='';
        let decided=false;
        try {
            if(['event_registration','event_ticket'].includes(row.source_type)){
                await request(action==='approve'?'/api/approve_registration.php':'/api/reject_registration.php',{
                    registration_id:row.registration_id||row.resource_id,approval_reason:'manual approval',rejection_reason:'Avslått av administrator'
                });
            } else if(row.source_type==='rental_request'){
                const fresh=await request('/api/get_rental_schedule.php?request_id='+encodeURIComponent(row.resource_id));
                const schedule=(fresh.requests||[]).find(r=>String(r.id)===String(row.resource_id));
                if(!schedule?.decision_version)throw new Error('Forespørselen kunne ikke bekreftes. Åpne listen på nytt.');
                await request('/api/update_rental_schedule.php',{id:row.resource_id,csrf_token:view.tokens.rental,
                    expected_version:schedule.decision_version,status:action==='approve'?'approved':'rejected'});
            } else if(row.source_type==='service_booking'){
                await request('/api/services/respond_booking.php',{booking_id:row.resource_id,action,csrf_token:view.tokens.service});
            } else throw new Error('Denne registreringen behandles i sin modul.');
            decided=true;
            // A decision acknowledges this row only, not every other registration in the window.
            await ack([row.receipt]);
            view.dialog.close();
            document.dispatchEvent(new CustomEvent('portal:content-committed'));
            await check();
        } catch(error){
            if(decided){
                // Never offer to repeat a successful decision after a failed acknowledgement.
                view.body.querySelector(`[data-notice-resource="${CSS.escape(row.resource_id)}"] .rn-actions`)?.remove();
                view.error.textContent='Behandlingen er lagret, men varselet kunne ikke kvitteres. Bruk «Jeg er oppdatert» for å prøve igjen.';
            }else view.error.textContent=error.message;
        }finally{lock(view,false);}
    }
    async function openService(serviceOrModule,id,options = {}) {
        const module=serviceOrModule==='reservations'?'reservation':serviceOrModule;
        const service=typeof serviceOrModule==='object'?serviceOrModule:services.find(s=>s.module_key===module&&String(s.service_id)===String(id));
        if(!service)return false;
        if(active?.acting&&active.dialog.open)return;
        active?.dialog.close();
        const view=makeDialog(service,options);active=view;await loadPage(view);
    }
    async function openIfNew(module,id,options = {}) {
        module=module==='reservations'?'reservation':module;
        if(active?.acting&&active.dialog.open)throw new Error('Vent til behandlingen er ferdig.');
        // Check the selected service now, not the last background-poll snapshot.
        // Errors must not be mistaken for an empty activity list.
        const result=await request('/api/notice_feed.php?'+new URLSearchParams({module,service_id:id,offset:0}));
        csrf=result.csrf_token;
        if(!result.details?.rows?.length)return false;
        const service={module_key:module,service_id:String(id),title:options.title||'Nye registreringer'};
        active?.dialog.close();
        const view=makeDialog(service,options);active=view;
        await loadPage(view,result);
        return true;
    }
    async function dismissService(service,trigger) {
        trigger.disabled=true;
        try {
            // Snapshot first; acknowledge only what this request actually retrieved.
            const receipts=[];let offset=0,more=true;
            // Freeze the upper bound when dismissing: later arrivals belong to the next alert.
            let snapshot=service.snapshot||null;
            while(more&&receipts.length<100){
                const result=await request('/api/notice_feed.php?'+new URLSearchParams({
                    module:service.module_key,service_id:service.service_id,offset,...(snapshot?{snapshot}:{})
                }));
                csrf=result.csrf_token;snapshot=result.details.snapshot;
                receipts.push(result.details.receipt);offset=result.details.next_offset;more=result.details.more;
            }
            await ack(receipts);await check();
        }catch(error){showError(error.message);}
        finally{trigger.disabled=false;}
    }
    function start(){check();if(!timer)timer=setInterval(check,10000);}
    document.addEventListener('exp-preview:ready',()=>render());
    return {start,check,render,describe,openService,openIfNew,snapshot:()=>services.map(s=>({...s}))};
})();
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',TenantNotifications.start);
else TenantNotifications.start();
