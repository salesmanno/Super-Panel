/* One authenticated source for preview text/address editing and its settings fallback. */
(() => {
    'use strict';
    const dataNode = document.getElementById('pwp-data');
    if (!dataNode) return;
    async function request(method='GET',payload={}) {
        const data = JSON.parse(dataNode.textContent);
        const response = await fetch('/api/portal_preview_content.php',{
            method,credentials:'same-origin',cache:'no-store',
            ...(method==='POST'?{headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,csrf:data.payment_csrf})}:{})
        });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message || 'Kunne ikke hente eller lagre innholdet.');
        return result.values;
    }
    const save = (kind,values)=>request('POST',{kind,values});
    function mount(host) {
        let destroyed=false, baseline='', pending=false;
        const status=document.createElement('p');
        status.setAttribute('role','status'); status.textContent='Henter tekst og adresse …';
        host.replaceChildren(status);
        const dirty=()=>baseline!==''&&baseline!==JSON.stringify([...host.querySelectorAll('input,textarea')].map(input=>input.value));
        request().then(values=>{
            if(destroyed)return;
            host.replaceChildren();
            for(const [kind,title,fields] of [
                ['about','Om oss',[['about_us','Om bedriften']]],
                ['address','Adresse på kartet',[['address_street','Gateadresse'],['address_zip','Postnummer'],['address_city','Poststed'],['address_country','Land']]]
            ]){
                const form=document.createElement('form');
                form.className='pwp-inline-settings';
                const heading=document.createElement('h2');heading.textContent=title;form.appendChild(heading);
                for(const [name,label] of fields){
                    const wrap=document.createElement('label');wrap.textContent=label;
                    const input=document.createElement(kind==='about'?'textarea':'input');
                    input.name=name;input.value=values[name]||'';input.className='form-control';
                    if(kind==='about')input.rows=10;
                    wrap.appendChild(input);form.appendChild(wrap);
                }
                const button=document.createElement('button');button.type='submit';button.className='btn btn-primary';button.textContent='Lagre';
                const feedback=document.createElement('p');feedback.setAttribute('role','status');
                form.append(button,feedback);host.appendChild(form);
                form.addEventListener('submit',async event=>{
                    event.preventDefault();if(pending)return;
                    pending=true;button.disabled=true;feedback.textContent='Lagrer …';
                    const payload=Object.fromEntries(new FormData(form));
                    try{
                        await save(kind,payload);
                        if(destroyed)return;
                        // Preserve dirty state in the other form when only one section was saved.
                        for(const input of form.querySelectorAll('input,textarea'))input.defaultValue=payload[input.name]??'';
                        baseline=JSON.stringify([...host.querySelectorAll('input,textarea')].map(input=>input.defaultValue));
                        feedback.textContent='Lagret.';
                    }catch(error){if(!destroyed)feedback.textContent=error.message;}
                    finally{pending=false;button.disabled=false;}
                });
            }
            for(const input of host.querySelectorAll('input,textarea'))input.defaultValue=input.value;
            baseline=JSON.stringify([...host.querySelectorAll('input,textarea')].map(input=>input.value));
        }).catch(error=>{if(!destroyed)status.textContent=error.message;});
        return {destroy:()=>{destroyed=true;},canClose:()=>!pending&&(!dirty()||confirm('Du har ulagrede endringer. Vil du forkaste dem?'))};
    }
    window.PortalPreviewContent={load:()=>request(),save,mount};
})();
