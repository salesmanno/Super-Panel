/* Customer-side inputs only. All persistence happens in the authenticated portal. */
window.ExpPreviewInlineEditor = function(post) {
    'use strict';
    let pending=null, active=null, queuedReload=false;
    const labels={address_street:'Gateadresse',address_zip:'Postnummer',address_city:'Poststed',address_country:'Land'};
    const text = value => {
        const template=document.createElement('template');
        template.innerHTML=String(value||'');
        return template.content.textContent || '';
    };
    function current() {
        if (!active) return {};
        return active.kind==='about'?{about_us:active.target.innerText}:
            Object.fromEntries([...active.toolbar.querySelectorAll('input')].map(input=>[input.name,input.value]));
    }
    const dirty=()=>!!active && JSON.stringify(current())!==active.baseline;
    function signal() {post('editing-state',{dirty:dirty(),active:!!active});}
    function finish(restore) {
        if(active){
            if(active.kind==='about'){
                if(restore)active.target.innerHTML=active.original;
                for(const [key,value] of Object.entries(active.attributes)){
                    if(value===null)active.target.removeAttribute(key);else active.target.setAttribute(key,value);
                }
                active.target.style.cssText=active.style;
            }
            active.target.removeEventListener('input',signal);
            active.toolbar.remove();
        }
        pending=null;active=null;signal();
        if(queuedReload){queuedReload=false;post('reload-request');}
    }
    function canLeave(){
        if(active?.busy)return false;
        if(dirty()&&!confirm('Du har ulagrede endringer. Vil du forkaste dem?'))return false;
        if(active||pending)finish(true);
        return true;
    }
    function start(message) {
        if(!pending||message.requestId!==pending.requestId||message.kind!==pending.kind)return;
        const {target,kind,requestId}=pending;
        const toolbar=document.createElement('div');
        toolbar.setAttribute('role','group');toolbar.setAttribute('aria-label',kind==='about'?'Rediger Om oss':'Adresse på kartet');
        Object.assign(toolbar.style,{padding:'12px',margin:'10px 0',background:'#ffffff',color:'#18374c',borderRadius:'8px',boxShadow:'0 3px 15px #17365420'});
        active={target,kind,requestId,toolbar,busy:false,original:target.innerHTML,originalValue:message.values.about_us,style:target.style.cssText,attributes:{}};
        if(kind==='about'){
            for(const key of ['contenteditable','role','tabindex','aria-label'])active.attributes[key]=target.getAttribute(key);
            target.textContent=text(message.values.about_us);
            target.setAttribute('contenteditable','plaintext-only');
            target.setAttribute('role','textbox');target.setAttribute('tabindex','0');target.setAttribute('aria-label','Om oss');
            Object.assign(target.style,{whiteSpace:'pre-wrap',outline:'2px solid #315c91',outlineOffset:'5px'});
        } else {
            for(const [name,label] of Object.entries(labels)){
                const wrap=document.createElement('label');wrap.textContent=label;
                Object.assign(wrap.style,{display:'inline-grid',gap:'5px',margin:'0 12px 10px 0',maxWidth:'100%',fontSize:'13px'});
                const input=document.createElement('input');
                input.type='text';input.name=name;input.value=message.values[name]||'';
                input.setAttribute('aria-label',label);
                Object.assign(input.style,{maxWidth:'100%',boxSizing:'border-box',padding:'9px',border:'1px solid #9fb6c8',borderRadius:'5px',fontSize:'16px',color:'#18374c',background:'#fff'});
                wrap.appendChild(input);toolbar.appendChild(wrap);
            }
            toolbar.appendChild(document.createElement('br'));
        }
        const status=document.createElement('span');status.setAttribute('role','status');
        for(const [action,label] of [['save','Lagre'],['cancel','Avbryt']]){
            const button=document.createElement('button');button.type='button';button.textContent=label;
            Object.assign(button.style,{padding:'9px 16px',margin:'0 8px 0 0',border:'1px solid #315c91',borderRadius:'6px',background:action==='save'?'#315c91':'white',color:action==='save'?'white':'#18374c',cursor:'pointer'});
            button.addEventListener('click',()=>{
                if(!active||active.busy)return;
                if(action==='cancel'){finish(true);return;}
                active.busy=true;status.textContent='Lagrer …';
                for(const control of toolbar.querySelectorAll('button,input'))control.disabled=true;
                const values=current();
                if(kind==='about'&&JSON.stringify(values)===active.baseline)values.about_us=active.originalValue;
                post('edit-save',{kind,requestId,values});
            });
            toolbar.appendChild(button);
        }
        toolbar.appendChild(status);
        active.status=status;
        target.after(toolbar);
        active.baseline=JSON.stringify(current());
        toolbar.addEventListener('input',signal);target.addEventListener('input',signal);
        (kind==='about'?target:toolbar.querySelector('input')).focus({preventScroll:true});
        signal();
    }
    window.addEventListener('beforeunload',event=>{if(dirty()){event.preventDefault();event.returnValue='';}});
    return {
        owns:node=>!!active&&(active.target.contains(node)||active.toolbar.contains(node)),
        select(target){
            if(!canLeave())return;
            const kind=target.dataset.expEdit;
            if(!['about','address'].includes(kind))return;
            const requestId=crypto.randomUUID();
            pending={target,kind,requestId};
            post('edit-field',{kind,requestId});
        },
        receive(message){
            if(message.type==='edit-start')start(message);
            if(message.type==='edit-cancel')finish(true);
            if(message.type==='edit-result'&&message.requestId===(active||pending)?.requestId){
                if(message.success){finish(false);return;}
                if(active){
                    active.busy=false;active.status.textContent=message.message||'Kunne ikke lagre.';
                    for(const control of active.toolbar.querySelectorAll('button,input'))control.disabled=false;
                }else{
                    const error=document.createElement('p');error.setAttribute('role','alert');
                    error.textContent=message.message||'Kunne ikke åpne redigeringen.';pending.target.after(error);pending=null;
                }
            }
        },
        canLeave,
        reload(){if(active||pending){queuedReload=true;return false;}return true;},
        cancel:()=>finish(true)
    };
};
