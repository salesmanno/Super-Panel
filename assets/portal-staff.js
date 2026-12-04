/* Tenant-scoped staff editing; module grants use the existing managed-user API. */
(() => {
    'use strict';
    const data = JSON.parse(document.getElementById('pwp-data')?.textContent || '{}');
    if (!data.experimental || !data.can_manage_company) return;
    const fields = {first_name:'Fornavn',last_name:'Etternavn',email:'E-post',phone:'Telefon',job_title:'Stilling',department:'Avdeling'};
    const node = (tag,text,className) => {
        const el=document.createElement(tag);
        if(text!==undefined)el.textContent=text;
        if(className)el.className=className;
        return el;
    };
    async function request(body) {
        const response=await fetch('/api/portal_staff.php',body?{
            method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',
            body:JSON.stringify({...body,csrf_token:data.payment_csrf})
        }:{credentials:'same-origin',cache:'no-store'});
        const result=await response.json();
        if(!response.ok||!result.success)throw Error(result.message||'Kunne ikke hente ansatte.');
        return result;
    }
    async function mount(host) {
        host.replaceChildren(node('p','Henter ansatte …'));
        try {
            const result=await request();
            const toolbar=node('div',undefined,'portal-staff-toolbar');
            const add=node('button','Legg til ansatt');add.type='button';add.onclick=()=>open();
            toolbar.append(node('h2','Ansatte'),add);
            const list=node('div');list.id='portal-staff-list';
            for(const person of result.staff) {
                const card=node('article',undefined,'portal-staff-card');
                const name=[person.first_name,person.last_name].filter(Boolean).join(' ');
                card.append(node('h3',name),node('p',person.job_title||'Ingen stilling oppgitt'),
                    node('p',person.email||''),node('p',Number(person.is_active)===1?'Aktiv':'Inaktiv'));
                const gear=node('button',undefined,'portal-staff-gear');gear.type='button';
                gear.innerHTML='<i class="bi bi-gear" aria-hidden="true"></i>';
                gear.setAttribute('aria-label','Administrer '+name);
                gear.onclick=()=>open(String(person.id));card.append(gear);list.append(card);
            }
            if(!result.staff.length)list.append(node('p','Ingen ansatte registrert. Legg til den første ansatte ovenfor.'));
            host.replaceChildren(toolbar,list);
        }catch(error) {
            const retry=node('button','Prøv igjen');retry.type='button';retry.onclick=()=>mount(host);
            host.replaceChildren(node('p',error.message),retry);
        }
    }
    async function moduleControls(host,person) {
        const response=await fetch('/api/company_users.php',{credentials:'same-origin',cache:'no-store'});
        const result=await response.json();
        if(!response.ok||!result.success)throw Error(result.message||'Kunne ikke hente modultilgang.');
        const accounts=result.users.filter(user=>String(user.staff_id)===String(person.id));
        host.replaceChildren(node('h3','Modultilgang'));
        if(!accounts.length) {
            host.append(node('p','Denne ansatte har ingen tilknyttet innloggingsbruker. Ansattregistrering oppretter ikke en ny innlogging.'));
            return;
        }
        for(const user of accounts) {
            host.append(node('p',user.username+(user.is_active?'':' · Inaktiv innlogging')));
            if(user.is_supervisor) {
                host.append(node('p','Firmaveileder · har automatisk alle bedriftens aktive moduler.'));
                continue;
            }
            const list=node('div',undefined,'portal-staff-modules');
            const feedback=node('p');feedback.setAttribute('role','status');
            let busy=false;
            for(const module of result.modules) {
                const label=node('label'),check=node('input');check.type='checkbox';
                check.checked=user.modules.includes(String(module.id));
                check.addEventListener('change',async()=>{
                    if(busy)return;
                    busy=true;list.querySelectorAll('input').forEach(input=>input.disabled=true);
                    const selected=check.checked;
                    feedback.textContent='Lagrer modultilgang …';
                    try {
                        const saved=await fetch('/api/company_users.php',{method:'POST',credentials:'same-origin',
                            headers:{'Content-Type':'application/json'},body:JSON.stringify({
                                action:selected?'grant':'revoke',user_id:user.id,module_id:String(module.id),csrf_token:result.csrf_token
                            })});
                        const state=await saved.json();
                        if(!saved.ok||!state.success)throw Error(state.message||'Tilgangen kunne ikke lagres.');
                        const confirmed=await fetch('/api/company_users.php',{credentials:'same-origin',cache:'no-store'});
                        const snapshot=await confirmed.json();
                        if(!confirmed.ok||!snapshot.success)throw Error(snapshot.message||'Kunne ikke bekrefte lagringen.');
                        const account=snapshot.users.find(row=>String(row.id)===String(user.id));
                        if(!account||account.modules.includes(String(module.id))!==selected)throw Error('Lagret modultilgang samsvarer ikke. Åpne oversikten på nytt.');
                        user.modules=account.modules;
                        feedback.textContent=module.name+(selected?' er aktivert.':' er fjernet.');
                        document.dispatchEvent(new CustomEvent('portal:content-committed'));
                    }catch(error){check.checked=!selected;feedback.textContent=error.message;}
                    finally{busy=false;list.querySelectorAll('input').forEach(input=>input.disabled=false);}
                });
                const title=node('span',module.name);
                label.append(check,title);list.append(label);
            }
            host.append(list,feedback);
        }
    }
    let opening=0;
    async function open(id=null) {
        const revision=++opening;
        let result;
        try{result=await request();}catch(error){window.alert(error.message);return;}
        if(revision!==opening)return;
        let person=id?result.staff.find(row=>String(row.id)===String(id)):null;
        if(id&&!person){window.alert('Den ansatte finnes ikke i denne bedriften.');return;}
        const host=node('section'),form=node('form',undefined,'portal-staff-form');
        const status=node('p');status.setAttribute('role','status');
        const inputs={};
        let pending=false,baseline='',destroyed=false;
        const signature=()=>JSON.stringify(Object.values(inputs).map(input=>input.value));
        const canClose=()=>!pending&&(signature()===baseline||window.confirm('Forkaste ulagrede ansattendringer?'));
        if(!window.PortalWorkspace.showTemporary(host,person?'Administrer ansatt':'Legg til ansatt',{
            beforeClose:canClose,onClose:()=>{destroyed=true;}
        }))return;
        for(const [key,title] of Object.entries(fields)) {
            const label=node('label',title),input=node('input');
            input.name=key;input.type=key==='email'?'email':key==='phone'?'tel':'text';
            input.maxLength=key==='phone'?50:['department','job_title'].includes(key)?100:255;
            input.required=['first_name','last_name','email'].includes(key);
            input.value=person?.[key]||'';inputs[key]=input;
            label.append(input);form.append(label);
        }
        const actions=node('div',undefined,'staff-wide paw-actions');
        const save=node('button','Lagre ansatt');save.type='submit';actions.append(save);
        const remove=node('button','Inaktiver ansatt');remove.type='button';
        if(person&&Number(person.is_active)===1)actions.append(remove);
        form.append(actions);host.append(form,status);
        baseline=signature();
        async function persist(action) {
            if(pending)return;
            pending=true;host.querySelectorAll('button,input').forEach(el=>el.disabled=true);
            status.textContent='Lagrer …';
            try {
                const state=await request({action,id:person?.id||'',version:person?.version,
                    values:Object.fromEntries(Object.entries(inputs).map(([key,input])=>[key,input.value]))});
                person=state.staff.find(row=>String(row.id)===String(state.id));
                baseline=signature();
                status.textContent=state.changed?'Ansattendringen er lagret.':'Ingen endringer å lagre.';
                if(action==='deactivate')remove.remove();
                else if(person&&Number(person.is_active)===1&&!remove.isConnected)actions.append(remove);
                document.dispatchEvent(new CustomEvent('portal:staff-updated'));
            }catch(error){status.textContent=error.message;}
            finally{pending=false;host.querySelectorAll('button,input').forEach(el=>el.disabled=false);}
        }
        form.onsubmit=event=>{event.preventDefault();if(form.reportValidity())persist(person?'update':'create');};
        remove.onclick=()=>{
            if(window.confirm('Inaktivere denne ansatte? Tilknyttede innlogginger deaktiveres også. Historikken beholdes.'))persist('deactivate');
        };
        if(person) {
            const access=node('section');host.append(access);
            moduleControls(access,person).catch(error=>{if(!destroyed)access.replaceChildren(node('p',error.message));});
        }
    }
    window.PortalStaff={mount,open};
    document.addEventListener('portal:staff-updated',()=>{
        document.querySelectorAll('[data-portal-staff-host]').forEach(host=>mount(host));
    });
})();
