/* Company-scoped people and ledger entries, one payment history per membership. */
(() => {
    'use strict';
    const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const money=value=>Number(value||0).toLocaleString('nb-NO',{style:'currency',currency:'NOK'});
    const date=value=>{
        if (!value) return 'Ikke registrert';
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
            const [year,month,day]=String(value).split('-');return `${day}.${month}.${year}`;
        }
        const parsed=new Date(String(value).replace(' ','T'));
        return Number.isNaN(parsed.valueOf())?String(value):parsed.toLocaleDateString('nb-NO');
    };
    const time=value=>{
        if (!value) return 'Tidspunkt mangler';
        const parsed=new Date(String(value).replace(' ','T'));
        return Number.isNaN(parsed.valueOf())?String(value):
            parsed.toLocaleString('nb-NO',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
    };
    const statuses={active:'Aktiv',expired:'Utløpt',pending:'Ventende',cancelled:'Avsluttet',canceled:'Avsluttet',terminated:'Avsluttet',ended:'Avsluttet',
        completed:'Gjennomført',paid:'Betalt',unpaid:'Ubetalt',failed:'Mislykket'};
    const methods={vipps:'Vipps',cash:'Kontant',stripe:'Kort',card:'Kort',faktura:'Faktura',bank:'Bank'};
    const endedStatuses=new Set(['cancelled','canceled','terminated','ended']);
    const sortLabels={
        next_expiry:'Neste utløp',
        last_expiry:'Siste utløp',
        surname:'Etternavn A–Å',
        first_name:'Fornavn A–Å'
    };
    const compareText=(a,b)=>String(a||'').localeCompare(String(b||''),'nb',{sensitivity:'base'});
    const expiryValue=member=>{
        const value=String(member.expiration_date||'');
        const parsed=Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(value)?`${value}T00:00:00`:value.replace(' ','T'));
        return Number.isNaN(parsed)?null:parsed;
    };
    function detail(member, onSaved) {
        const host=document.createElement('article');
        host.className='pmv-person';
        const fields=[
            ['Kunde-ID',member.customer_id],['Medlemsnummer',member.member_code],
            ['Medlemskapsplan',member.plan_name],['Status',statuses[member.status]||member.status],
            ['E-post',member.email],['Telefon',member.phone],['Adresse',member.address_street],
            ['Postnummer',member.address_zip],['Poststed',member.address_city],['Fødselsdato',date(member.date_of_birth)],
            ['Fra',date(member.join_date)],['Til',date(member.expiration_date)],
            ['Betalingsstatus',statuses[member.payment_status]||member.payment_status],
            ['Automatisk fornyelse',Number(member.auto_renew)?'Ja':'Nei'],
            ['Oppsigelse',Number(member.cancellation_active)?'Registrert':'Nei'],
            ['Notater',member.notes]
        ];
        host.innerHTML=`<div class="d-flex justify-content-between align-items-center gap-2 mb-3"><p class="pmv-plan mb-0">${esc(member.plan_name)}</p>
            <button type="button" class="btn btn-outline-secondary btn-sm" data-pmv-edit ${member.customer_id?'':'disabled'}>Rediger personopplysninger</button></div><dl class="pmv-person-data">${fields.map(([label,value])=>
            `<div><dt>${esc(label)}</dt><dd>${esc(value||'Ikke registrert')}</dd></div>`).join('')}</dl>
            <header class="pmv-payments-head"><h3>Betalinger</h3><strong>${esc(money(member.total_paid))} gjennomført</strong></header>
            <p class="pmv-muted">Registrerte betalinger for dette medlemskapet.</p>
            <div class="pmv-payments">${(Array.isArray(member.payments)?member.payments:[]).length?member.payments.map(payment=>
                `<section class="pmv-payment"><div><strong>${esc(payment.item_name||member.plan_name)}</strong>
                <small>${esc(time(payment.transaction_date))} · ${esc(methods[payment.payment_method]||payment.payment_method||'Ikke oppgitt')}</small></div>
                <div><strong>+${esc(money(payment.selling_price))}</strong><small>${esc(statuses[payment.payment_status]||payment.payment_status)}</small>
                ${Number(payment.cost_price)?`<small>Kostnad: ${esc(money(payment.cost_price))}</small>`:''}</div></section>`).join(''):
            '<p>Ingen betalinger er knyttet til dette medlemskapet i betalingsjournalen.</p>'}</div>`;
        window.PortalWorkspace.showTemporary(host,
            `${member.first_name||''} ${member.last_name||''}`.trim()||'Medlemsopplysninger');
        host.querySelector('[data-pmv-edit]').addEventListener('click',()=>{
            const form=document.createElement('form');
            form.className='pmv-person';
            const inputs=[
                ['first_name','Fornavn','text',member.first_name],
                ['last_name','Etternavn','text',member.last_name],
                ['email','E-post','email',member.email],
                ['phone','Telefon','tel',member.phone],
                ['address','Gateadresse','text',member.address_street],
                ['address_zip','Postnummer','text',member.address_zip],
                ['poststed','Poststed','text',member.address_city],
                ['dateofbirth','Fødselsdato','date',member.date_of_birth]
            ];
            form.innerHTML=`<h3>Rediger personopplysninger</h3><p class="pmv-muted">Endringene gjelder kundeprofilen og kundens medlemskap. Fødselsdato er ikke fødselsnummer.</p>
                <div class="row g-3">${inputs.map(([key,label,type,value])=>`<div class="col-12 col-sm-6"><label class="form-label" for="pmv-edit-${key}">${label}</label><input class="form-control" id="pmv-edit-${key}" name="${key}" type="${type}" value="${esc(value)}"></div>`).join('')}
                <div class="col-12"><label class="form-label" for="pmv-edit-notes">Notater</label><textarea class="form-control" id="pmv-edit-notes" name="notes" rows="3">${esc(member.notes)}</textarea></div></div>
                <p class="mt-3" role="status" data-pmv-save-message></p><div class="d-flex gap-2 flex-wrap"><button type="submit" class="btn btn-primary">Lagre</button><button type="button" class="btn btn-outline-secondary" data-pmv-cancel>Avbryt</button></div>`;
            const birth=form.elements.dateofbirth;
            const today=new Date();
            birth.max=`${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
            let saving=false,leaving=false;
            const dirty=()=>inputs.some(([key,,,value])=>form.elements[key].value!==String(value??'')) ||
                form.elements.notes.value!==String(member.notes??'');
            const beforeClose=()=>{
                if(saving) return false;
                if(leaving || !dirty()) return true;
                leaving=window.confirm('Du har ulagrede endringer. Vil du forkaste dem?');
                return leaving;
            };
            form.querySelector('[data-pmv-cancel]').addEventListener('click',()=>{if(beforeClose()) detail(member,onSaved);});
            form.addEventListener('submit',async event=>{
                event.preventDefault();
                if(saving || !form.reportValidity()) return;
                saving=true;
                const data=Object.fromEntries(new FormData(form));data.member_id=member.member_id;
                const message=form.querySelector('[data-pmv-save-message]');
                form.querySelectorAll('input,textarea,button').forEach(input=>input.disabled=true);
                message.textContent='Lagrer …';
                try {
                    const response=await fetch('/api/update_member.php',{method:'POST',credentials:'same-origin',
                        headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
                    const result=await response.json();
                    if(!response.ok || !result.success) throw Error(result.message||'Kunne ikke lagre personopplysningene.');
                    for(const [key] of inputs) {
                        const target={address:'address_street',poststed:'address_city',dateofbirth:'date_of_birth'}[key]||key;
                        member[target]=data[key];
                    }
                    member.notes=data.notes;saving=false;leaving=true;
                    detail(member,onSaved);
                    if(onSaved) await onSaved();
                    if(typeof window.loadMembers==='function') window.loadMembers();
                } catch(error) {message.textContent=error.message;}
                finally {saving=false;form.querySelectorAll('input,textarea,button').forEach(input=>input.disabled=false);}
            });
            window.PortalWorkspace.showTemporary(form,'Rediger personopplysninger',{beforeClose});
        });
    }
    async function mount(parent) {
        if (!parent || parent.querySelector('.pmv-overview')) return;
        const host=document.createElement('section'); host.className='pmv-overview';
        parent.classList.add('pmv-managed'); parent.prepend(host);
         host.innerHTML='<header class="pmv-toolbar"><div><h3>Medlemmer</h3><p>Personopplysninger og betaling per medlemskap</p></div><button type="button" class="btn btn-outline-secondary" data-pmv-reload>Oppdater</button></header><div class="pmv-filters"><label>Søk<input type="search" placeholder="Navn, e-post, telefon, adresse eller medlemsnummer" data-pmv-search name="pmv-local-filter" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="pmv-search-hint" data-lpignore="true" data-1p-ignore="true"></label><span id="pmv-search-hint" class="pmv-search-hint">Søket filtrerer listen lokalt.</span><label>Status<select data-pmv-status><option value="">Alle ikke-avsluttede</option><option value="active">Aktive</option><option value="expired">Utløpte</option><option value="pending">Ventende</option><option value="ended">Avsluttede</option></select></label><div class="pmv-sort"><button type="button" class="pmv-sort-toggle" data-pmv-sort-toggle aria-expanded="false" aria-controls="pmv-sort-select"><span class="pmv-sort-glyph" aria-hidden="true"><i></i><i></i><i></i></span><span>Sorter</span></button><label class="pmv-sort-select-label" for="pmv-sort-select">Sorter medlemskap<select id="pmv-sort-select" data-pmv-sort><option value="next_expiry">Neste utløp</option><option value="last_expiry">Siste utløp</option><option value="surname">Etternavn A–Å</option><option value="first_name">Fornavn A–Å</option></select></label><span class="pmv-sort-current" data-pmv-sort-current aria-live="polite">Neste utløp</span></div></div><p role="status" data-pmv-message></p><div class="pmv-list"></div>';
        let rows=[],busy=false;
        const list=host.querySelector('.pmv-list'),message=host.querySelector('[data-pmv-message]');
         const searchInput=host.querySelector('[data-pmv-search]');
         const sortSelect=host.querySelector('[data-pmv-sort]');
         const sortToggle=host.querySelector('[data-pmv-sort-toggle]');
         let sortMode='next_expiry';
        function render() {
             const search=searchInput.value.trim().toLocaleLowerCase('nb-NO');
            const status=host.querySelector('[data-pmv-status]').value;
             const visible=rows.filter(member=>{
                 const ended=endedStatuses.has(String(member.status||'').toLocaleLowerCase('en'));
                 return (status==='ended'?ended:!ended && (!status || member.status===status)) &&
                 [member.first_name,member.last_name,member.email,member.phone,member.member_code,member.plan_name,
                     member.address_street,member.address_zip,member.address_city]
                     .join(' ').toLocaleLowerCase('nb-NO').includes(search);
             });
             visible.sort((a,b)=>{
                 if (sortMode==='surname') return compareText(a.last_name,b.last_name)||compareText(a.first_name,b.first_name);
                 if (sortMode==='first_name') return compareText(a.first_name,b.first_name)||compareText(a.last_name,b.last_name);
                 const aDate=expiryValue(a),bDate=expiryValue(b);
                 if (aDate===null) return bDate===null?0:1;
                 if (bDate===null) return -1;
                 return sortMode==='last_expiry'?bDate-aDate:aDate-bDate;
             });
            message.textContent=`${visible.length} av ${rows.length} medlemskap`;
             list.innerHTML=visible.map(member=>`<button type="button" class="pmv-row" data-member="${esc(member.member_id)}" aria-label="Vis ${esc(`${member.first_name||''} ${member.last_name||''}`.trim()||'medlemsopplysninger')}">
                <span><strong>${esc(`${member.first_name||''} ${member.last_name||''}`.trim()||'Navn ikke registrert')}</strong>
                 <small>${esc(member.email||'E-post mangler')}</small><small>${esc(member.phone||'Telefon mangler')}</small></span>
                <span><strong>${esc(member.plan_name||'Plan mangler')}</strong><small>${esc(member.member_code)}</small></span>
                <span><strong>${esc(statuses[member.status]||member.status||'Ukjent status')}</strong>
                 <small>Til ${esc(date(member.expiration_date))}</small><small>${esc([member.address_street,`${member.address_zip||''} ${member.address_city||''}`.trim()].filter(Boolean).join(' · ')||'Adresse mangler')}</small></span>
                 <span><strong>${esc(money(member.total_paid))}</strong><small>${(Array.isArray(member.payments)?member.payments:[]).length} registrerte betalinger</small></span>
                </button>`).join('')||'<p>Ingen medlemmer passer til valgene.</p>';
        }
        async function load() {
            if (busy) return;
            busy=true;message.textContent='Henter medlemmer og betalinger …';
            try {
                const response=await fetch('/api/portal_memberships.php',{credentials:'same-origin',cache:'no-store'});
                const result=await response.json();
                if (!response.ok || !result.success) throw Error(result.message||'Kunne ikke hente medlemmer.');
                 rows=Array.isArray(result.members)?result.members:[];render();
            } catch(error) {rows=[];list.replaceChildren();message.textContent=error.message;}
            finally {busy=false;}
        }
        host.querySelector('[data-pmv-search]').addEventListener('input',render);
        host.querySelector('[data-pmv-status]').addEventListener('change',render);
         sortSelect.addEventListener('change',()=>{
             sortMode=sortSelect.value;
             host.querySelector('[data-pmv-sort-current]').textContent=sortLabels[sortMode]||sortLabels.next_expiry;
             render();
         });
         sortToggle.addEventListener('click',()=>{
             const expanded=sortToggle.getAttribute('aria-expanded')==='true';
             sortToggle.setAttribute('aria-expanded',String(!expanded));
             host.querySelector('.pmv-sort').classList.toggle('is-open',!expanded);
             if (!expanded) sortSelect.focus();
         });
         sortSelect.addEventListener('keydown',event=>{
             if (event.key==='Escape') {
                 sortToggle.setAttribute('aria-expanded','false');
                 host.querySelector('.pmv-sort').classList.remove('is-open');
                 sortToggle.focus();
             }
         });
        host.querySelector('[data-pmv-reload]').addEventListener('click',load);
        list.addEventListener('click',event=>{
            const row=event.target.closest('[data-member]');
            const member=rows.find(item=>String(item.member_id)===row?.dataset.member);
            if (member) detail(member,load);
        });
        document.addEventListener('portal:content-committed',load);
        await load();
    }
    window.PortalMembershipOverview={mount};
})();
