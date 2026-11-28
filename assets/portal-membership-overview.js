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
    const statuses={active:'Aktiv',expired:'Utløpt',pending:'Ventende',cancelled:'Avsluttet',
        completed:'Gjennomført',paid:'Betalt',unpaid:'Ubetalt',failed:'Mislykket'};
    const methods={vipps:'Vipps',cash:'Kontant',stripe:'Kort',card:'Kort',faktura:'Faktura',bank:'Bank'};
    function detail(member) {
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
        host.innerHTML=`<p class="pmv-plan">${esc(member.plan_name)}</p><dl class="pmv-person-data">${fields.map(([label,value])=>
            `<div><dt>${esc(label)}</dt><dd>${esc(value||'Ikke registrert')}</dd></div>`).join('')}</dl>
            <header class="pmv-payments-head"><h3>Betalinger</h3><strong>${esc(money(member.total_paid))} gjennomført</strong></header>
            <p class="pmv-muted">Registrerte betalinger for dette medlemskapet.</p>
            <div class="pmv-payments">${member.payments.length?member.payments.map(payment=>
                `<section class="pmv-payment"><div><strong>${esc(payment.item_name||member.plan_name)}</strong>
                <small>${esc(time(payment.transaction_date))} · ${esc(methods[payment.payment_method]||payment.payment_method||'Ikke oppgitt')}</small></div>
                <div><strong>+${esc(money(payment.selling_price))}</strong><small>${esc(statuses[payment.payment_status]||payment.payment_status)}</small>
                ${Number(payment.cost_price)?`<small>Kostnad: ${esc(money(payment.cost_price))}</small>`:''}</div></section>`).join(''):
            '<p>Ingen betalinger er knyttet til dette medlemskapet i betalingsjournalen.</p>'}</div>`;
        window.PortalWorkspace.showTemporary(host,
            `${member.first_name||''} ${member.last_name||''}`.trim()||'Medlemsopplysninger');
    }
    async function mount(parent) {
        if (!parent || parent.querySelector('.pmv-overview')) return;
        const host=document.createElement('section'); host.className='pmv-overview';
        parent.classList.add('pmv-managed'); parent.prepend(host);
        host.innerHTML='<header class="pmv-toolbar"><div><h3>Medlemmer</h3><p>Personopplysninger og betaling per medlemskap</p></div><button type="button" class="btn btn-outline-secondary" data-pmv-reload>Oppdater</button></header><div class="pmv-filters"><label>Søk<input type="search" placeholder="Navn, e-post, medlemsnummer" data-pmv-search></label><label>Status<select data-pmv-status><option value="">Alle medlemmer</option><option value="active">Aktive</option><option value="expired">Utløpte</option><option value="pending">Ventende</option><option value="cancelled">Avsluttede</option></select></label></div><p role="status" data-pmv-message></p><div class="pmv-list"></div>';
        let rows=[],busy=false;
        const list=host.querySelector('.pmv-list'),message=host.querySelector('[data-pmv-message]');
        function render() {
            const search=host.querySelector('[data-pmv-search]').value.toLocaleLowerCase('nb-NO');
            const status=host.querySelector('[data-pmv-status]').value;
            const visible=rows.filter(member=>(!status || member.status===status ||
                (status==='cancelled' && Number(member.cancellation_active))) &&
                [member.first_name,member.last_name,member.email,member.phone,member.member_code,member.plan_name]
                    .join(' ').toLocaleLowerCase('nb-NO').includes(search));
            message.textContent=`${visible.length} av ${rows.length} medlemskap`;
            list.innerHTML=visible.map(member=>`<button type="button" class="pmv-row" data-member="${esc(member.member_id)}">
                <span><strong>${esc(`${member.first_name||''} ${member.last_name||''}`.trim()||'Navn ikke registrert')}</strong>
                <small>${esc(member.email||member.phone||'Kontaktinfo mangler')}</small></span>
                <span><strong>${esc(member.plan_name||'Plan mangler')}</strong><small>${esc(member.member_code)}</small></span>
                <span><strong>${esc(statuses[member.status]||member.status||'Ukjent status')}</strong>
                <small>Til ${esc(date(member.expiration_date))}</small></span>
                <span><strong>${esc(money(member.total_paid))}</strong><small>${member.payments.length} registrerte betalinger</small></span>
                </button>`).join('')||'<p>Ingen medlemmer passer til valgene.</p>';
        }
        async function load() {
            if (busy) return;
            busy=true;message.textContent='Henter medlemmer og betalinger …';
            try {
                const response=await fetch('/api/portal_memberships.php',{credentials:'same-origin',cache:'no-store'});
                const result=await response.json();
                if (!response.ok || !result.success) throw Error(result.message||'Kunne ikke hente medlemmer.');
                rows=result.members;render();
            } catch(error) {rows=[];list.replaceChildren();message.textContent=error.message;}
            finally {busy=false;}
        }
        host.querySelector('[data-pmv-search]').addEventListener('input',render);
        host.querySelector('[data-pmv-status]').addEventListener('change',render);
        host.querySelector('[data-pmv-reload]').addEventListener('click',load);
        list.addEventListener('click',event=>{
            const row=event.target.closest('[data-member]');
            const member=rows.find(item=>String(item.member_id)===row?.dataset.member);
            if (member) detail(member);
        });
        document.addEventListener('portal:content-committed',load);
        await load();
    }
    window.PortalMembershipOverview={mount};
})();
