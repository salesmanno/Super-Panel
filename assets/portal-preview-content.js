/* One authenticated source for preview text/address editing and its settings fallback. */
(() => {
    'use strict';
    const dataNode = document.getElementById('pwp-data');
    if (!dataNode) return;
    async function request(method='GET',payload={},full=false) {
        const data = JSON.parse(dataNode.textContent);
        const query = method==='GET'&&Object.keys(payload).length ? '?'+new URLSearchParams(payload) : '';
        const response = await fetch('/api/portal_preview_content.php'+query,{
            method,credentials:'same-origin',cache:'no-store',
            ...(method==='POST'?{headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,csrf:data.payment_csrf})}:{})
        });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message || 'Kunne ikke hente eller lagre innholdet.');
        return full ? result : result.values;
    }
    const save = (kind,values,selection={})=>request('POST',{kind,values,...selection});
    function mount(host,options={}) {
        let destroyed=false, baseline='', pending=false;
        const status=document.createElement('p');
        status.setAttribute('role','status'); status.textContent='Henter tekst og adresse …';
        host.replaceChildren(status);
        const dirty=()=>baseline!==''&&baseline!==JSON.stringify([...host.querySelectorAll('input,textarea')].map(input=>input.value));
        (options.initial?Promise.resolve(options.initial):request('GET',options.id?{id:options.id}:{},true)).then(({values,sources={}})=>{
            if(destroyed)return;
            host.replaceChildren();
            for(const [kind,title,fields] of [
                ['about','Om oss',[['about_us','Om bedriften']]],
                ['address','Adresse på kartet',[['contact_address','Egen besøksadresse'],['address_street','Gateadresse'],['address_zip','Postnummer'],['address_city','Poststed'],['address_state','Fylke / region'],['address_country','Land']]],
                ['company_contact','Kontaktinformasjon',[['contact_email','Kontakt-e-post'],['contact_phone','Telefon'],['website','Nettside'],['address_street','Gateadresse'],['address_zip','Postnummer'],['address_city','Poststed'],['address_state','Fylke / region'],['address_country','Land'],['contact_address','Egen besøksadresse']]],
                ['company_seo','SEO og deling',[['seo_title','Søketittel (SEO)'],['seo_description','Søkebeskrivelse'],['site_title','Sidetittel'],['site_description','Sidebeskrivelse'],['seo_keywords','Nøkkelord'],['canonical_url','Kanonisk URL']]]
            ]){
                if(options.kind&&options.kind!==kind)continue;
                if(!options.kind&&(kind==='company_contact'||kind==='company_seo'))continue;
                const form=document.createElement('form');
                form.className='pwp-inline-settings';
                const heading=document.createElement('h2');heading.textContent=title;form.appendChild(heading);
                const hint=document.createElement('p');
                hint.className='text-muted';
                hint.textContent=kind==='about'
                    ? (sources.about==='website'?'Nettsiden bruker en egen Om oss-tekst. Det er denne teksten du redigerer. Tømmes den, vises firmaets tekst igjen.':'Nettsiden bruker firmaets Om oss-tekst.')
                    : kind==='company_contact'
                        ? 'Oppdater kontaktinformasjon og adresse som vises til kundene.'
                        : kind==='company_seo'
                            ? (sources.has_website_general===false?'Opprett websideinnstillinger før du oppdaterer SEO-feltene.':'Titler og beskrivelser som brukes når nettsiden finnes i søkemotorer og deles.')
                            : (sources.address==='website'?'Kartet bruker egen besøksadresse nedenfor, ikke firmaadressen. Endring av firmaadressen fjerner ikke denne overstyringen.':'Kartet bruker firmaadressen. En egen besøksadresse vil overstyre den.');
                form.appendChild(hint);
                for(const [name,label] of fields){
                    const wrap=document.createElement('label');wrap.textContent=label;
                    const multiline=kind==='about'||name==='seo_description'||name==='site_description';
                    const input=document.createElement(multiline?'textarea':'input');
                    input.name=name;input.value=values[name]||'';input.className='form-control';
                    if(kind==='about')input.rows=10;
                    else if(multiline)input.rows=3;
                    if(name==='contact_email')input.type='email';
                    if(name==='contact_phone')input.type='tel';
                    if(name==='canonical_url')input.placeholder='https://eksempel.no/';
                    if(name==='contact_address'){
                        input.disabled=sources.has_website_general===false;
                        input.placeholder='Tomt felt bruker firmaadressen';
                        if(input.disabled)wrap.appendChild(document.createTextNode(' – opprett websideinnstillinger først'));
                    }
                    if(kind==='company_seo'&&sources.has_website_general===false){
                        input.disabled=true;
                    }
                    wrap.appendChild(input);form.appendChild(wrap);
                }
                const button=document.createElement('button');button.type='submit';button.className='btn btn-primary';button.textContent='Lagre';
                if(kind==='company_seo'&&sources.has_website_general===false)button.disabled=true;
                const feedback=document.createElement('p');feedback.setAttribute('role','status');
                form.append(button,feedback);host.appendChild(form);
                form.addEventListener('submit',async event=>{
                    event.preventDefault();if(pending)return;
                    pending=true;button.disabled=true;feedback.textContent='Lagrer …';
                    const payload=Object.fromEntries(new FormData(form));
                    try{
                        await save(kind,payload,{
                            ...(options.id?{id:options.id}:{}),
                            ...(sources[kind]?{expected_source:sources[kind]}:{})
                        });
                        if(destroyed)return;
                        // Preserve dirty state in the other form when only one section was saved.
                        for(const input of form.querySelectorAll('input,textarea'))input.defaultValue=payload[input.name]??'';
                        baseline=JSON.stringify([...host.querySelectorAll('input,textarea')].map(input=>input.defaultValue));
                        feedback.textContent='Lagret. Kundesiden oppdateres etter endringen.';
                    }catch(error){if(!destroyed)feedback.textContent=error.message;}
                    finally{pending=false;button.disabled=false;}
                });
            }
            for(const input of host.querySelectorAll('input,textarea'))input.defaultValue=input.value;
            baseline=JSON.stringify([...host.querySelectorAll('input,textarea')].map(input=>input.value));
        }).catch(error=>{if(!destroyed)status.textContent=error.message;});
        return {destroy:()=>{destroyed=true;},canClose:()=>!pending&&(!dirty()||confirm('Du har ulagrede endringer. Vil du forkaste dem?'))};
    }
    let openRevision=0;
    async function open(type,id){
        const revision=++openRevision;
        const result=await request('GET',{kind:type,id},true);
        if(revision!==openRevision)return;
        const host=document.createElement('div');
        let editor=null,destroyed=false;
        const opened=window.PortalWorkspace.showTemporary(host,
            {about:'Om oss',company_address:'Firma- og besøksadresse',company_contact:'Kontaktinformasjon',company_seo:'SEO og deling',staff:'Ansatt'}[type],{
                beforeClose:()=>!editor||editor.canClose(),
                onClose:()=>{destroyed=true;editor?.destroy();}
            });
        if(!opened)return;
        if(type!=='staff'){
            const mappedKind={about:'about',company_address:'address',company_contact:'company_contact',company_seo:'company_seo'}[type]||'address';
            editor=mount(host,{id,kind:mappedKind,initial:result});
            return;
        }
        Promise.resolve(result.values).then(values=>{
            if(destroyed)return;
            host.replaceChildren();
            const heading=document.createElement('h2');
            heading.textContent=[values.first_name,values.last_name].filter(Boolean).join(' ');
            const details=document.createElement('dl');details.className='pwp-inline-settings';
            for(const [label,value] of [
                ['Stilling',values.job_title],['Avdeling',values.department],['E-post',values.email],
                ['Telefon',values.phone],['Status',String(values.is_active)==='1'?'Aktiv':'Inaktiv']
            ]){
                const term=document.createElement('dt'),description=document.createElement('dd');
                term.textContent=label;description.textContent=value||'Ikke oppgitt';details.append(term,description);
            }
            host.append(heading,details);
        }).catch(error=>{if(!destroyed){host.textContent=error.message;host.setAttribute('role','alert');}});
    }
    window.PortalPreviewContent={load:()=>request(),save,mount,open};
})();
