/* Standalone creation flows for the expwebpreview company workspace. */
(() => {
    'use strict';
    const titles = {events:'Nytt arrangement',membership:'Ny medlemskapsplan',rental:'Nytt leieobjekt',sales:'Nytt salgsprodukt',services:'Ny reservasjonstjeneste'};
    const subtitles = {events:'Arrangementer',membership:'Medlemskap',rental:'Utleie',sales:'Sales',services:'Timebestilling'};
    const weekdays = [['monday','Mandag'],['tuesday','Tirsdag'],['wednesday','Onsdag'],['thursday','Torsdag'],['friday','Fredag'],['saturday','Lørdag'],['sunday','Søndag']];
    const field = (name,label,type='text',extra={}) => ({name,label,type,...extra});
    const commonEventFields = [
        field('title','Arrangementsnavn','text',{required:true}),field('description','Beskrivelse','textarea',{wide:true}),
        field('event_image_url','Arrangementsbilde (URL)','url',{wide:true}),field('min_attendees','Min. deltakere','number',{min:0}),
        field('max_attendees','Maks. deltakere','number',{min:0}),field('registration_deadline','Frist for min. deltakere','text',{pattern:'[0-9]{2}\\.[0-9]{2}\\.[0-9]{4}',placeholder:'DD.MM.ÅÅÅÅ'}),
        field('start_date','Startdato','text',{required:true,pattern:'[0-9]{2}\\.[0-9]{2}\\.[0-9]{4}',placeholder:'DD.MM.ÅÅÅÅ'}),field('start_time','Starttid','time',{required:true}),
        field('end_date','Sluttdato','text',{pattern:'[0-9]{2}\\.[0-9]{2}\\.[0-9]{4}',placeholder:'DD.MM.ÅÅÅÅ'}),field('end_time','Sluttid','time'),field('age_limit','Aldersgrense','number',{min:0}),
        field('event_address','Gateadresse'),field('venue_name','Stedsnavn'),field('event_postal','Postnummer'),field('event_city','Poststed')
    ];
    const definitions = {
        events:[
            {title:'Påmelding',intro:'Velg hvordan deltakere skal registrere seg.',fields:[
                field('registration_type','Registrering','radio',{required:true,options:[['signup','Påmelding'],['none','Uten påmelding'],['binding','Bindende']]}),
                field('binding_payment_method','Betalingsmåte for bindende påmelding','radio',{optionsFrom:'noncash_methods'}),
                field('ticket_price','Billettpris (NOK)','number',{min:0,step:'.01'}),field('is_public','Vis priser offentlig','checkbox',{checked:true})
            ]},
            {title:'Detaljer',fields:commonEventFields},
            {title:'Betaling og gjennomgang',intro:'Velg godkjente betalingsmåter. Medlemsfordeler og medlemspriser settes opp separat etter opprettelse.',fields:[
                field('allowed_payment_methods','Tillatte betalingsmåter','checks',{optionsFrom:'payment_methods'}),
                field('default_payment_method','Standard betalingsmåte','select',{optionsFrom:'payment_methods'}),
                field('form_fields','Påmeldingsfelt','entityfields',{wide:true})
            ]}
        ],
        membership:[
            {title:'Plan',fields:[field('name','Plannavn','text',{required:true}),field('description','Beskrivelse','textarea',{wide:true}),
                field('price','Pris (NOK)','number',{required:true,min:0,step:'.01'}),
                field('billing_cycle','Faktureringsperiode','select',{required:true,options:[['monthly','Månedlig'],['quarterly','Kvartalsvis'],['yearly','Årlig']]}),
                field('benefits','Fordeler','textarea',{wide:true}),field('plan_image_url','Bilde-URL','url',{wide:true}),
                field('for_sale','Til salgs / tilbys','checkbox',{checked:true}),
                field('payment_methods','Betalingsmåter','checks',{optionsFrom:'payment_methods'})]}
        ],
        rental:[
            {title:'Objekt',fields:[field('object_name','Objektnavn','text',{required:true}),field('category','Kategori','select',{required:true,optionsFrom:'rental_categories'}),
                field('description','Beskrivelse','textarea',{wide:true}),field('serial_number','Serienummer'),
                field('condition_notes','Tilstandsmerknader','textarea',{wide:true}),
                field('is_available','Tilgjengelig for utleie','checkbox',{checked:true}),field('images','Bilder (URL-er)','images',{wide:true})]},
            {title:'Ukentlig prising',intro:'Fyll inn alle sju dagsprisene. Samlede prisgrupper kan koble sammen to perioder.',fields:[
                ...weekdays.map(([key,label])=>field(`daily_prices.${key}`,`${label} · NOK`,'number',{min:0,max:99999999.99,step:'.01'})),
                field('price_groups','Koblede dagsprisgrupper','pricegroups',{wide:true}),
                field('deposit_enabled','Depositum','checkbox'),
                field('deposit_amount','Depositum (NOK)','number',{min:0,step:'.01'}),
                field('market_price','Markedspris (NOK)','number',{min:0,step:'.01'}),
                field('payment_methods','Betalingsmåter','checks',{optionsFrom:'payment_methods'})
            ]},
            {title:'Kategoridetaljer',intro:'Valgfri informasjon som følger den valgte objekttypen.',fields:[
                field('type_data_section','Detaljer','typeheading',{wide:true}),
                field('form_fields','Kundeopplysninger','entityfields',{wide:true})
            ]}
        ],
        sales:[
            {title:'Produkt',intro:'Start med det kunden ser i nettbutikken og kassen.',fields:[
                field('name','Produktnavn','text',{required:true,maxlength:180}),field('description','Beskrivelse','textarea',{wide:true}),
                field('img_product','Bildeadresse','url',{wide:true}),field('unit','Enhet','text')]},
            {title:'Pris og salg',intro:'Sett pris og velg hvor produktet skal kunne selges.',fields:[
                field('selling_price','Salgspris (NOK)','number',{required:true,min:0,step:'.01'}),field('cost_price','Kostpris (NOK)','number',{min:0,step:'.01'}),
                field('visibility','Synlighet','select',{required:true,options:[['kiosk','Kasse'],['online','Nett'],['both','Kasse og nett']]}),
                field('is_active','Aktiv','checkbox',{checked:true})]},
            {title:'Lager og avgift',intro:'Lager og rabatt er valgfritt. Mva vises når virksomheten er registrert.',fields:[
                field('stock_quantity','Startbeholdning','number',{min:0,step:1}),field('reorder_level','Varsel ved lav beholdning','number',{min:0,step:1}),
                field('low_stock_threeshold','Lavlagergrense','number',{min:0,step:1}),field('discount_percent','Rabatt (%)','number',{min:0,max:100,step:'.01'}),
                field('discount_starts_at','Rabatt starter','datetime-local'),field('discount_ends_at','Rabatt slutter','datetime-local'),
                field('tax_class','Mva-klasse','select',{options:[['standard','Standard'],['food','Næringsmidler'],['transport','Transport'],['exempt','Unntatt'],['custom','Egen sats / nullsats']]}),
                field('tax_rate','Mva-sats (%)','number',{min:0,max:100,step:'.01'}),field('item_taxable','Mva-pliktig','checkbox',{checked:true})]}
        ],
        services:[
            {title:'Tjeneste',intro:'Gi bestillingssiden et tydelig navn og en kort forklaring.',fields:[
                field('service_name','Navn','text',{required:true}),field('service_type','Kategori'),
                field('description','Beskrivelse','textarea',{wide:true}),field('img_url','Bildeadresse','url',{wide:true})]},
            {title:'Pris og kapasitet',intro:'Bestem hvor lenge tjenesten varer, og hvor mange som kan bestille.',fields:[
                field('price','Pris (NOK)','number',{min:0,step:1}),field('duration','Varighet (min)','number',{required:true,min:1,step:1}),
                field('requires_address','Skal tjenesten utføres på bedriftens adresse?','select',{required:true,options:[['1','Ja'],['0','Nei']]}),
                field('capacity','Kapasitet','number',{min:1,step:1}),field('max_daily_bookings','Maks. bestillinger per dag','number',{min:1,step:1}),
                field('buffer_before_minutes','Pause før (min)','number',{min:0,step:1}),field('buffer_after_minutes','Pause etter (min)','number',{min:0,step:1}),
            ]},
            {title:'Tilgjengelighet',intro:'Velg tidspunkt, betalingsmåter og hvem som utfører tjenesten.',fields:[
                field('available_from','Tilgjengelig fra','time'),field('available_to','Tilgjengelig til','time'),
                field('payment_methods','Betalingsmåter','checks',{optionsFrom:'payment_methods'}),
                field('assigned_staff','Tilknytt ansatte','checks',{optionsFrom:'staff'}),
                field('is_active','Aktiv','checkbox',{checked:true})]}
        ]
    };
    let dialog = null, active = null, opener = null, state = null, hostElement = null, hostWasHidden = false, hiddenSiblings = [], requestRevision = 0;
    const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    const normalizedModule = key => ['reservation','reservations'].includes(key) ? 'services' : key;
    function csrfFromPage() {
        let data = {};
        try { data = JSON.parse(document.getElementById('pwp-data')?.textContent || '{}'); } catch (_) {}
        return data.csrf_token || data.csrfToken || data.entity_form_csrf || data.entityFormCsrfToken ||
            window.entityFormCsrfToken || window.csrfToken || window.csrf_token || '';
    }
    function optionList(name) {
        const value = state?.options?.[name];
        if (!Array.isArray(value)) return [];
        return value.map(item => Array.isArray(item) ? item : [
            String(item.value ?? item.id ?? item.method_type ?? item.name ?? ''),
            String(item.label ?? item.method_name ?? item.name ?? [item.first_name,item.last_name].filter(Boolean).join(' ') ?? item.value ?? '')
        ]).filter(pair => pair[0] !== '');
    }
    function dynamicRentalFields() {
        const schemas = state?.options?.rental_schemas || {};
        const category = state?.values?.category;
        const fields = schemas[category]?.fields || {};
        return Object.entries(fields).map(([name,item]) => field(
            `type_data.${name}`, item.label || name,
            item.type === 'checkbox' ? 'checkbox' : (item.type === 'select' ? 'select' : (item.type === 'number' ? 'number' : (item.type === 'textarea' ? 'textarea' : 'text'))),
            {required:!!item.required,wide:item.type === 'textarea',min:item.min,step:item.step,options:Array.isArray(item.options)?item.options.map(value=>[value,value]):undefined}
        ));
    }
    function optionsFor(def) {
        if (def.options) return def.options;
        if (def.optionsFrom === 'payment_methods') return optionList('payment_methods');
        if (def.optionsFrom === 'noncash_methods') return optionList('payment_methods').filter(([value])=>value!=='cash');
        if (def.optionsFrom === 'staff') return optionList('staff');
        if (def.optionsFrom === 'rental_categories') {
            const values = state?.options?.rental_schemas || {};
            return Object.entries(values).map(([key,item])=>[key,item.label||key]);
        }
        return [];
    }
    function currentSteps() {
        const steps = definitions[state.module].map(step => ({...step,fields:[...step.fields]}));
        if (state.module === 'rental') steps[2].fields = [...dynamicRentalFields(),...steps[2].fields.filter(item=>item.name==='form_fields')];
        if (state.module === 'rental' && state.values.category==='venue') steps[1].fields=steps[1].fields.filter(item=>item.name!=='market_price');
        if (state.module === 'rental' && !state.values.deposit_enabled) steps[1].fields=steps[1].fields.filter(item=>item.name!=='deposit_amount');
        const options = state.options || {};
        if (state.module === 'sales') {
            steps[2].fields = steps[2].fields.filter(item => options.tax_registered || !['tax_class','tax_rate','item_taxable'].includes(item.name));
        }
        return steps;
    }
    function control(def) {
        const value = state.values[def.name] ?? '';
        const required = def.required ? ' required' : '';
        const wide = def.wide ? ' pcw-field--wide' : '';
        const attr = `${required}${def.min !== undefined ? ` min="${esc(def.min)}"` : ''}${def.max !== undefined ? ` max="${esc(def.max)}"` : ''}${def.step ? ` step="${esc(def.step)}"` : ''}${def.maxlength ? ` maxlength="${esc(def.maxlength)}"` : ''}`;
        if (def.type === 'checkbox') return `<label class="pcw-field pcw-check${wide}"><input type="checkbox" name="${esc(def.name)}" ${state.values[def.name] ?? def.checked ? 'checked' : ''}>${esc(def.label)}</label>`;
        if (def.type === 'radio') return `<fieldset class="pcw-field pcw-field--wide"><legend>${esc(def.label)}</legend><div class="pcw-choice-row">${(def.options||[]).map(([v,l])=>`<label class="pcw-choice"><input type="radio" name="${esc(def.name)}" value="${esc(v)}" ${String(value || def.options[0]?.[0])===String(v)?'checked':''}${required}>${esc(l)}</label>`).join('')}</div></fieldset>`;
        if (def.type === 'checks') {
            const selected = Array.isArray(value) ? value.map(String) : [];
            const options = optionsFor(def);
            return `<fieldset class="pcw-field pcw-field--wide"><legend>${esc(def.label)}</legend>${options.length ? `<div class="pcw-payment-list">${options.map(([v,l])=>`<label><input type="checkbox" name="${esc(def.name)}" value="${esc(v)}" ${selected.includes(String(v))?'checked':''}>${esc(l)}</label>`).join('')}</div>` : '<small>Ingen valg er tilgjengelige for denne modulen.</small>'}</fieldset>`;
        }
        if (def.type === 'select') {
            const opts = optionsFor(def);
            return `<label class="pcw-field${wide}">${esc(def.label)}<select name="${esc(def.name)}"${required}><option value="">Velg</option>${opts.map(([v,l])=>`<option value="${esc(v)}" ${String(value)===String(v)?'selected':''}>${esc(l)}</option>`).join('')}</select></label>`;
        }
        if (def.type === 'images') {
            const imgs = Array.isArray(value) && value.length ? value : [{url:'',caption:'',is_primary:true}];
            return `<div class="pcw-field pcw-field--wide"><span>${esc(def.label)}</span><div class="pcw-grid">${imgs.map((image,index)=>`<div class="pcw-group"><label class="pcw-field">Bilde ${index+1} URL<input type="url" class="image-url-input" data-image-url="${index}" value="${esc(typeof image==='string'?image:image.url)}"></label><label class="pcw-field">Bildetekst<input type="text" data-image-caption="${index}" value="${esc(typeof image==='string'?'':image.caption)}"></label><label class="pcw-field pcw-check"><input type="radio" name="primary_image_choice" data-image-primary="${index}" ${image.is_primary||(!imgs.some(entry=>entry.is_primary)&&index===0)?'checked':''}>Hovedbilde</label></div>`).join('')}</div><button class="pcw-button" type="button" data-add-image>Legg til bildefelt</button><small>Tomt bilde blir utelatt.</small></div>`;
        }
        if (def.type === 'pricegroups') {
            const groups=state.values.price_groups||[];
            const start=state.values.pendingPriceStart;
            const draft=state.values.groupDraft;
            return `<div class="pcw-field pcw-field--wide"><span>${esc(def.label)} · maks. 2 grupper</span><div class="pcw-day-picks">${weekdays.map(([key,label],index)=>{
                const day=index+1, grouped=groups.find(group=>{const a=Number(group.start_day),b=Number(group.end_day);return a===7&&b===1?[7,1].includes(day):day>=a&&day<=b;});
                const draftContains=draft && (draft.start_day===7&&draft.end_day===1?[7,1].includes(day):day>=draft.start_day&&day<=draft.end_day);
                const selected=day===start||draftContains;
                const disabled=groups.length>=2&&!grouped&&!selected;
                const range=grouped || (draftContains?draft:null);
                const mark=range?(day===Number(range.start_day)?'&lt;':day===Number(range.end_day)?'&gt;':'−'):'';
                return `<button type="button" class="pcw-day-pick" data-pick-day="${day}" aria-label="${label}${range?' · koblet':''}" aria-pressed="${!!grouped||selected}" ${disabled?'disabled':''}>${label}<span class="pcw-day-price">${mark}</span><span class="pcw-day-check" aria-hidden="true">${grouped||selected?'✓':''}</span></button>`;
            }).join('')}</div><small>${start?'Velg sluttdag for å koble dagene. Søndag–mandag kobler over ukegrensen.':'Trykk en startdag og deretter en sluttdag for én samlet pris.'}</small>${draft?`<div class="pcw-group"><strong>${esc(weekdays[draft.start_day-1]?.[1])}–${esc(weekdays[draft.end_day-1]?.[1])}</strong><label class="pcw-field">Samlet pris for perioden (NOK)<input type="number" min="0" max="99999999.99" step=".01" data-group-price value="${esc(draft.price||'')}"></label><div class="pcw-foot-side"><button type="button" class="pcw-button" data-cancel-group>Avbryt</button><button type="button" class="pcw-button pcw-button--primary" data-confirm-group>Bekreft gruppe</button></div></div>`:''}<div>${groups.map(group=>`<div class="pcw-group-summary"><span>Gruppe ${group.slot} · ${esc(weekdays[Number(group.start_day)-1]?.[1])}–${esc(weekdays[Number(group.end_day)-1]?.[1])} · ${esc(group.price)} NOK</span><button type="button" class="pcw-button" data-remove-group="${group.slot}">Fjern</button></div>`).join('')}</div></div>`;
        }
        if (def.type === 'entityfields') {
            const fields=state.values.form_fields || state.options.form_fields || [];
            if (!['sales','services'].includes(state.module)) {
                return `<fieldset class="pcw-field pcw-field--wide"><legend>${esc(def.label)}</legend><div class="pcw-groups">${fields.map((item,index)=>{
                    const name=item.field_name || item.name || `field_${index}`, always=['first_name','last_name'].includes(name);
                    return `<div class="pcw-group"><strong>${esc(item.field_label || item.label || name)}</strong><div class="pcw-choice-row"><label class="pcw-choice"><input type="checkbox" data-entity-field="${esc(name)}" data-entity-key="is_visible" ${always||Number(item.is_visible)?'checked':''} ${always?'disabled':''}>Vis felt</label><label class="pcw-choice"><input type="checkbox" data-entity-field="${esc(name)}" data-entity-key="is_required" ${always||Number(item.is_required)?'checked':''} ${always?'disabled':''}>Påkrevd</label></div></div>`;
                }).join('')}</div><small>Fornavn og etternavn er alltid synlige og påkrevde.</small></fieldset>`;
            }
            return `<fieldset class="pcw-field pcw-field--wide"><legend>${esc(def.label)}</legend><div class="pcw-groups">${fields.map((item,index)=>{
                const name=item.field_name || item.name || `field_${index}`;
                const label=item.field_label || item.label || name;
                const always=state.module!=='sales' && ['first_name','last_name'].includes(name);
                const custom=name.startsWith('custom_');
                const type=item.field_type || item.type || 'text';
                const optionValues=Array.isArray(item.options)?item.options.map(option=>typeof option==='object'?option.label||option.value:option).join(', '):'';
                return `<div class="pcw-group"><div class="pcw-grid"><label class="pcw-field">Feltnavn<input type="text" data-custom-label="${esc(name)}" value="${esc(label)}" ${custom?'required':''} ${custom?'':'disabled'}></label><label class="pcw-field">Felttype<select data-custom-type="${esc(name)}" ${custom?'':'disabled'}>${['text','textarea','number','email','tel','select','checkbox','date'].map(option=>`<option value="${option}" ${type===option?'selected':''}>${option}</option>`).join('')}</select></label>${custom?`<label class="pcw-field pcw-field--wide" data-custom-options-wrap="${esc(name)}" ${type==='select'?'':'hidden'}>Valg for nedtrekksliste, separert med komma<input type="text" data-custom-options="${esc(name)}" value="${esc(optionValues)}" placeholder="For eksempel: Liten, Middels, Stor" ${type==='select'?'required':''}></label>`:''}</div><div class="pcw-choice-row"><label class="pcw-choice"><input type="checkbox" data-entity-field="${esc(name)}" data-entity-key="is_visible" ${always||Number(item.is_visible)?'checked':''} ${always?'disabled':''}>Vis felt</label><label class="pcw-choice"><input type="checkbox" data-entity-field="${esc(name)}" data-entity-key="is_required" ${always||Number(item.is_required)?'checked':''} ${always?'disabled':''}>Påkrevd</label></div>${custom?`<button class="pcw-button" type="button" data-remove-custom-field="${esc(name)}">Fjern egendefinert felt</button>`:''}</div>`;
            }).join('')}</div><div class="pcw-foot-side"><button class="pcw-button" type="button" data-add-custom-field>Legg til egendefinert felt</button></div><small>${state.module==='sales'?'Velg hvilke opplysninger kunden skal fylle ut for varen.':'Fornavn og etternavn er alltid synlige og påkrevde.'} Nye felt kan redigeres videre under Skjemafelt etter opprettelse.</small></fieldset>`;
        }
        if (def.type === 'typeheading') return `<div class="pcw-field pcw-field--wide"><span>${esc(def.label)}</span></div>`;
        let disabled='';
        if(def.name.startsWith('daily_prices.')) {
            const key=def.name.split('.')[1], day=weekdays.findIndex(item=>item[0]===key)+1;
            const ranges=[...(state.values.price_groups||[]),...(state.values.groupDraft?[state.values.groupDraft]:[])];
            const used=day===state.values.pendingPriceStart || ranges.some(group=>{
                const start=Number(group.start_day),end=Number(group.end_day);
                return start===7&&end===1 ? [7,1].includes(day) : day>=start&&day<=end;
            });
            if(used) disabled=' disabled';
        }
        const imageModule=state.module==='services'&&def.name==='img_url'?' data-portal-image-module="reservation"':'';
        const tag = def.type === 'textarea' ? `<textarea name="${esc(def.name)}"${attr}>${esc(value)}</textarea>` : `<input type="${esc(def.type)}" name="${esc(def.name)}" value="${esc(value)}"${attr}${disabled}${imageModule}${def.pattern?` pattern="${esc(def.pattern)}"`:''}${def.placeholder?` placeholder="${esc(def.placeholder)}"`:''}>`;
        return `<label class="pcw-field${wide}">${esc(def.label)}${tag}</label>`;
    }
    function collect() {
        if (!dialog) return;
        const form = dialog.querySelector('.pcw-content');
        form.querySelectorAll('[name]').forEach(node => {
            const name = node.name;
            if (node.type === 'checkbox' && name.startsWith('type_data.')) {
                state.values.type_data ||= {}; state.values.type_data[name.split('.')[1]]=node.checked;
            } else if (node.type === 'checkbox' && !['allowed_payment_methods','payment_methods','staff_ids','assigned_staff'].includes(name)) state.values[name] = node.checked;
            else if (node.type === 'radio') { if (node.checked && name!=='primary_image_choice') state.values[name] = node.value; }
            else if (node.type !== 'checkbox') {
                if (name.includes('.')) {
                    const [root, child] = name.split('.');
                    state.values[root] ||= {}; state.values[root][child] = node.value;
                } else state.values[name] = node.value;
            }
        });
        ['allowed_payment_methods','payment_methods','staff_ids','assigned_staff'].forEach(name => {
            const found = [...form.querySelectorAll(`input[type="checkbox"][name="${name}"]:checked`)].map(node=>node.value);
            if (form.querySelector(`input[type="checkbox"][name="${name}"]`)) state.values[name] = found;
        });
        form.querySelectorAll('[data-entity-field]').forEach(node=>{
            const record=(state.values.form_fields||state.options.form_fields||[]).find(item=>String(item.field_name||item.name)===node.dataset.entityField);
            if(record) record[node.dataset.entityKey]=node.checked?1:0;
        });
        form.querySelectorAll('[data-custom-label]').forEach(node=>{
            const record=(state.values.form_fields||[]).find(item=>String(item.field_name||item.name)===node.dataset.customLabel);
            if(record) record.field_label=node.value.trim();
        });
        form.querySelectorAll('[data-custom-type]').forEach(node=>{
            const record=(state.values.form_fields||[]).find(item=>String(item.field_name||item.name)===node.dataset.customType);
            if(record) record.field_type=node.value;
        });
        form.querySelectorAll('[data-custom-options]').forEach(node=>{
            const record=(state.values.form_fields||[]).find(item=>String(item.field_name||item.name)===node.dataset.customOptions);
            if(record) record.options=node.value.split(',').map(value=>value.trim()).filter(Boolean);
        });
        const imageNodes = [...form.querySelectorAll('[data-image-url]')];
        if (imageNodes.length) state.values.images = imageNodes.map((node,index)=>({url:node.value.trim(),caption:form.querySelector(`[data-image-caption="${index}"]`)?.value.trim()||'',is_primary:form.querySelector(`[data-image-primary="${index}"]`)?.checked||false})).filter(item=>item.url);
        const groupPrice=form.querySelector('[data-group-price]');
        if(groupPrice&&state.values.groupDraft) state.values.groupDraft.price=groupPrice.value;
    }
    function render() {
        if (!dialog || !state) return;
        const steps = currentSteps();
        state.step = Math.max(0,Math.min(state.step,steps.length));
        const review = state.step === steps.length;
        const step = steps[state.step];
        const progress = steps.map((item,index)=>`<span data-active="${index<=state.step}"></span>`).join('');
        const content = review ? renderReview() : `${step.intro?`<p class="pcw-intro">${esc(step.intro)}</p>`:''}<div class="pcw-grid">${step.fields.map(control).join('') || '<p>Ingen kategorispesifikke felt er tilgjengelige.</p>'}</div>`;
        dialog.innerHTML = `<div class="pcw-shell"><header class="pcw-head"><div class="pcw-headline"><div><h2>${esc(titles[state.module])}</h2></div><button class="pcw-close" type="button" aria-label="Lukk">&times;</button></div><div class="pcw-progress" aria-hidden="true">${progress}</div><div class="pcw-step-label">${review?'Gjennomgang':`Steg ${state.step+1} av ${steps.length} · ${esc(step.title)}`}</div></header><main class="pcw-content">${content}</main><p class="pcw-notice" role="alert" hidden></p><p class="pcw-status" role="status"></p><footer class="pcw-foot"><button class="pcw-button" type="button" data-back ${state.step===0?'disabled':''}>${review?'Tilbake':'Forrige'}</button><div class="pcw-foot-side"><button class="pcw-button" type="button" data-cancel>Avbryt</button><button class="pcw-button pcw-button--primary" type="button" data-next>${review?'Opprett':'Neste'}</button></div></footer></div>`;
        dialog.querySelector('.pcw-close').addEventListener('click',()=>close());
        dialog.querySelector('[data-cancel]').addEventListener('click',()=>close());
        dialog.querySelector('[data-back]').addEventListener('click',()=>{collect();state.step=Math.max(0,state.step-1);render();});
        dialog.querySelector('[data-next]').addEventListener('click',()=>review?submit():advance());
        dialog.querySelector('.pcw-content').addEventListener('input',collect);
        dialog.querySelector('.pcw-content').addEventListener('change',collect);
        dialog.querySelector('[data-add-custom-field]')?.addEventListener('click',()=>{
            collect();
            const fields=state.values.form_fields ||= [];
            if (fields.length>=40) { notice('Du kan ha maksimalt 40 skjemafelt.'); return; }
            let suffix=fields.length+1, name=`custom_${suffix}`;
            while(fields.some(item=>String(item.field_name||item.name)===name)){suffix++;name=`custom_${suffix}`;}
            fields.push({field_name:name,field_label:'',field_type:'text',options:[],is_visible:1,is_required:0});
            render();
            dialog.querySelector(`[data-custom-label="${name}"]`)?.focus();
        });
        dialog.querySelectorAll('[data-remove-custom-field]').forEach(button=>button.addEventListener('click',()=>{
            collect();
            state.values.form_fields=(state.values.form_fields||[]).filter(item=>String(item.field_name||item.name)!==button.dataset.removeCustomField);
            render();
        }));
        dialog.querySelectorAll('[data-custom-type]').forEach(select=>select.addEventListener('change',()=>{
            collect();
            const record=(state.values.form_fields||[]).find(item=>String(item.field_name||item.name)===select.dataset.customType);
            if(record)record.field_type=select.value;
            render();
        }));
        dialog.querySelector('[data-add-image]')?.addEventListener('click',()=>{collect();state.values.images ||= [];state.values.images.push({url:'',caption:'',is_primary:false});render();});
        dialog.querySelector('[name="category"]')?.addEventListener('change',event=>{collect();state.values.category=event.target.value;render();});
        dialog.querySelectorAll('[name="registration_type"]').forEach(node=>node.addEventListener('change',()=>{collect();render();}));
        dialog.querySelector('[name="deposit_enabled"]')?.addEventListener('change',()=>{collect();render();});
        dialog.querySelectorAll('[data-pick-day]').forEach(button=>button.addEventListener('click',()=>{
            collect();
            const day=Number(button.dataset.pickDay);
            if(state.values.pendingPriceStart===undefined) state.values.pendingPriceStart=day;
            else {
                const start=Number(state.values.pendingPriceStart),end=day;
                const overlap=(state.values.price_groups||[]).some(group=>{
                    const days=Number(group.start_day)===7&&Number(group.end_day)===1?[7,1]:Array.from({length:Number(group.end_day)-Number(group.start_day)+1},(_,index)=>Number(group.start_day)+index);
                    const candidate=start===7&&end===1?[7,1]:start<end?Array.from({length:end-start+1},(_,index)=>start+index):[];
                    return candidate.some(item=>days.includes(item));
                });
                if(start===end|| (start>=end&&!(start===7&&end===1))) {notice('Velg en sluttdag etter startdagen, eller søndag–mandag over ukegrensen.');return;}
                if(overlap) {notice('Denne perioden overlapper en eksisterende prisgruppe.');return;}
                state.values.groupDraft={slot:state.values.price_groups.some(group=>Number(group.slot)===1)?2:1,start_day:start,end_day:end,price:''};
                delete state.values.pendingPriceStart;
            }
            notice('');render();
        }));
        dialog.querySelector('[data-confirm-group]')?.addEventListener('click',()=>{
            collect();
            const draft=state.values.groupDraft, price=Number(draft?.price);
            if(!draft||draft.price===''||!Number.isFinite(price)||price<0||price>99999999.99||! /^\d+(?:\.\d{1,2})?$/.test(String(draft.price))) {
                notice('Oppgi en gyldig samlet pris med opptil to desimaler.');return;
            }
            state.values.price_groups.push({...draft,price:price.toFixed(2)});
            delete state.values.groupDraft;notice('');render();
        });
        dialog.querySelector('[data-cancel-group]')?.addEventListener('click',()=>{delete state.values.groupDraft;delete state.values.pendingPriceStart;render();});
        dialog.querySelectorAll('[data-remove-group]').forEach(button=>button.addEventListener('click',()=>{
            collect();
            state.values.price_groups=state.values.price_groups.filter(group=>Number(group.slot)!==Number(button.dataset.removeGroup));
            state.values.price_groups.forEach((group,index)=>group.slot=index+1);
            render();
        }));
        if (state.values.pendingPriceStart!==undefined && !state.values.groupDraft) {
            const cancel=document.createElement('button');
            cancel.type='button';cancel.className='pcw-button';
            cancel.dataset.cancelGroup='';cancel.textContent='Avbryt kobling';
            dialog.querySelector('.pcw-day-picks')?.after(cancel);
        }
        if (state.module === 'rental' && state.values.category) {
            const categories = optionsFor({optionsFrom:'rental_categories'});
            const select = dialog.querySelector('[name="category"]');
            if (select && !categories.length) {
                // Categories must come from the adapter to match the installed rental schema.
                select.closest('label').insertAdjacentHTML('beforeend','<small>Objektkategorier kunne ikke lastes. Prøv igjen.</small>');
            }
        }
        if (state.module === 'rental') {
            dialog.querySelectorAll('[data-group]').forEach(node=>{
                const group=state.values.price_groups?.[Number(node.dataset.group)];
                if (group) node.value=group[node.dataset.part] || '';
            });
            const rates=state.values.daily_prices || {};
            dialog.querySelectorAll('[name^="daily_prices."]').forEach(node=>{node.value=rates[node.name.split('.')[1]] ?? '';});
            const typeData=state.values.type_data || {};
            dialog.querySelectorAll('[name^="type_data."]').forEach(node=>{const key=node.name.split('.')[1]; if(node.type==='checkbox')node.checked=!!Number(typeData[key]); else node.value=typeData[key] ?? '';});
            dialog.querySelectorAll('[data-entity-field]').forEach(node=>{
                const record=(state.values.form_fields||state.options.form_fields||[]).find(item=>String(item.field_name||item.name)===node.dataset.entityField);
                if(record) node.checked=!!Number(record[node.dataset.entityKey]);
            });
        }
        if(state.module==='events') dialog.querySelectorAll('[data-entity-field]').forEach(node=>{
            const record=(state.values.form_fields||state.options.form_fields||[]).find(item=>String(item.field_name||item.name)===node.dataset.entityField);
            if(record) node.checked=!!Number(record[node.dataset.entityKey]);
        });
        if (state.module === 'events') {
            const reg = state.values.registration_type || 'signup';
            const price = dialog.querySelector('[name="ticket_price"]');
            if (price) { price.disabled=reg==='none'; if(reg==='none')price.value='0'; }
            const deadline = dialog.querySelector('[name="registration_deadline"]');
            if (deadline) deadline.required=Number(state.values.min_attendees||0)>0;
        }
    }
    function renderReview() {
        collect();
        const labels=new Map(currentSteps().flatMap(step=>step.fields).map(def=>[def.name,def]));
        const money=value=>Number(value||0).toLocaleString('nb-NO',{style:'currency',currency:'NOK'});
        const humanValue=(name,value)=>{
            const def=labels.get(name);
            if (name==='price_groups') return value.map(group=>`${weekdays[group.start_day-1][1]}–${weekdays[group.end_day-1][1]}: ${money(group.price)}`).join('\n')||'Ingen koblinger';
            if (name==='daily_prices') return weekdays.map(([key,label])=>`${label}: ${value[key]!==undefined&&value[key]!==''?money(value[key]):'Dekkes av kobling'}`).join('\n');
            if (name==='images') return value.map(image=>image.caption||image.url).join('\n')||'Ingen bilder';
            if (name==='type_data') return Object.entries(value).map(([key,item])=>`${labels.get('type_data.'+key)?.label||key}: ${typeof item==='boolean'?(item?'Ja':'Nei'):item}`).join('\n');
            if (Array.isArray(value)) {
                const options=def?optionsFor(def):[];
                return value.map(item=>options.find(([key])=>String(key)===String(item))?.[1]||item).join(', ')||'Ingen valgt';
            }
            if (def?.options || def?.optionsFrom) return optionsFor(def).find(([key])=>String(key)===String(value))?.[1]||value;
            return typeof value==='boolean'?(value?'Ja':'Nei'):value;
        };
        const rows=[];
        Object.entries(state.values).forEach(([name,value])=>{
            if (state.module==='rental' && name==='deposit_amount' && !state.values.deposit_enabled) return;
            if (state.module==='events' && state.values.registration_type==='none'
                && ['ticket_price','min_attendees','max_attendees','registration_deadline','allowed_payment_methods','default_payment_method','binding_payment_method'].includes(name)) return;
            if (state.module==='events' && name==='binding_payment_method' && state.values.registration_type!=='binding') return;
            if (['csrf_token','form_fields','membership_pricing','payment_timing_methods','deposit_enabled','groupDraft','pendingPriceStart'].includes(name) || value === '' || value === null || value === undefined) return;
            if (!labels.has(name) && !['daily_prices','price_groups','type_data','images'].includes(name)) return;
            let label=labels.get(name)?.label||name;
            if (name==='price_groups') label='Sammenkoblede dagspriser';
            if (name==='daily_prices') label='Dagspriser';
            if (name==='type_data') label='Kategoridetaljer';
            if (name==='images') label='Bilder';
            const display=humanValue(name,value);
            rows.push(`<div class="pcw-review-row"><dt>${esc(label)}</dt><dd>${esc(display)}</dd></div>`);
        });
        return `<p class="pcw-intro">Kontroller opplysningene. Du kan gå tilbake og endre feltene før opprettelse.</p><dl class="pcw-review">${rows.join('')||'<div class="pcw-review-row"><dt>Opplysninger</dt><dd>Ingen feltdata</dd></div>'}</dl>`;
    }
    function notice(message) { const box=dialog?.querySelector('.pcw-notice'); if(box){box.textContent=message;box.hidden=!message;} }
    function validateStep() {
        const fields=currentSteps()[state.step]?.fields || [];
        const content=dialog.querySelector('.pcw-content');
        if (!content.querySelectorAll(':invalid').length) {
            if (state.module==='events' && state.step===1) {
                if(state.values.registration_type==='binding' && !state.values.binding_payment_method) {
                    notice('Velg en elektronisk betalingsmåte for bindende påmelding.'); return false;
                }
                const min=Number(state.values.min_attendees||0), deadline=state.values.registration_deadline, start=state.values.start_date;
                if(min>0 && !deadline) { notice('Velg fristdato når minimum deltakerantall er satt.'); return false; }
                const dateKey=value=>{const match=String(value||'').match(/^(\d{2})\.(\d{2})\.(\d{4})$/);return match?`${match[3]}-${match[2]}-${match[1]}`:'';};
                if(deadline && start && (!dateKey(deadline)||!dateKey(start)||dateKey(deadline)>=dateKey(start))) { notice('Fristen for minimum deltakere må være før startdato.'); return false; }
                const minimum=Number(state.values.min_attendees||0),maximum=Number(state.values.max_attendees||0);
                if(minimum>0&&maximum>0&&minimum>maximum){notice('Maksimalt deltakerantall må være minst like høyt som minimum.');return false;}
                if(state.values.end_date && dateKey(state.values.end_date) && dateKey(state.values.start_date) && dateKey(state.values.end_date)<dateKey(state.values.start_date)){
                    notice('Sluttdato kan ikke være før startdato.');return false;
                }
            }
            if (state.module==='rental' && state.step===1) {
                if(state.values.pendingPriceStart!==undefined||state.values.groupDraft){notice('Fullfør eller avbryt den påbegynte prisgruppen før du går videre.');return false;}
                for (const group of state.values.price_groups || []) {
                    if ((group.start_day || group.end_day || group.price) && (!group.start_day || !group.end_day || group.price==='')) {
                        notice('Fyll ut fra-dag, til-dag og pris for hver prisgruppe som brukes.'); return false;
                    }
                }
                const used=new Set();
                for (const group of state.values.price_groups||[]) {
                    const start=Number(group.start_day),end=Number(group.end_day);
                    if(start<1||start>7||end<1||end>7||(start>=end&&!(start===7&&end===1))) {notice('Prisgruppens sluttdag må komme etter startdagen, med søndag–mandag som ukegrense.');return false;}
                    const days=start===7&&end===1?[7,1]:Array.from({length:end-start+1},(_,index)=>start+index);
                    if(days.some(day=>used.has(day))) {notice('Prisgruppene kan ikke overlappe.');return false;}
                    days.forEach(day=>used.add(day));
                }
                if(weekdays.some(([key],index)=>(state.values.daily_prices?.[key]===undefined || state.values.daily_prices?.[key]==='')&&!used.has(index+1))) {notice('Fyll inn dagspris for alle dager som ikke er dekket av en samlet prisgruppe.');return false;}
            }
            if(state.module==='events' && state.step===2 && state.values.registration_type!=='none') {
                const selected=(state.values.form_fields||[]).filter(item=>Number(item.is_visible)).map(item=>item.field_name);
                if(!selected.includes('email')&&!selected.includes('phone')) {notice('Vis minst ett kontaktfelt: e-post eller telefon.');return false;}
            }
            if(state.module==='services' && fields.some(field=>field.name==='assigned_staff') && !(state.values.assigned_staff||[]).length) {notice('Velg minst én ansatt som kan utføre tjenesten.');return false;}
            if (fields.length) return true;
            return true;
        }
        const invalid=content.querySelector(':invalid');
        invalid.reportValidity?.(); invalid.focus?.({preventScroll:true});
        notice('Kontroller de markerte feltene før du går videre.');
        return false;
    }
    function advance() {
        collect(); notice('');
        if (!validateStep()) return;
        state.step++; render();
    }
    function payload() {
        collect();
        const values={...state.values};
        if (state.module==='events') {
            const methods=Array.isArray(values.allowed_payment_methods)?values.allowed_payment_methods:[];
            if(values.registration_type==='binding') {
                const electronic=methods.filter(method=>method!=='cash');
                if(values.binding_payment_method && !electronic.includes(values.binding_payment_method)) electronic.push(values.binding_payment_method);
                methods.splice(0,methods.length,...electronic);
            }
            values.ticket_price=values.registration_type==='none'?0:Number(values.ticket_price||0);
            values.end_date=values.end_date||null; values.end_time=values.end_time||null;
            values.registration_deadline=values.registration_deadline||null;
            values.min_attendees=values.min_attendees||null; values.max_attendees=values.max_attendees||null; values.age_limit=values.age_limit||null;
            values.venue_name=values.venue_name||''; values.event_address=values.event_address||''; values.event_city=values.event_city||''; values.event_postal=values.event_postal||'';
            values.event_image_url=values.event_image_url||null;
            values.is_public=values.is_public?1:0;
            values.is_member_exclusive=0; values.memberverification=0; values.membership_pricing=[];
            values.payment_timing_methods=['arrival',...methods.filter(method=>method!=='cash')];
            values.default_payment_method=methods.includes(values.default_payment_method)?values.default_payment_method:(methods[0]||null);
            values.form_fields=values.registration_type==='none'?[]:(values.form_fields||state.options.form_fields||[]);
            values.payment_methods=values.registration_type==='none'?[]:methods;
            values.csrf_token=state.csrfToken || csrfFromPage();
        } else if (state.module==='membership') {
            values.form_fields=values.form_fields||state.options.form_fields||[];
            values.image_url=values.plan_image_url||null; delete values.plan_image_url;
            values.for_sale=values.for_sale?1:0;
            values.price=Number(values.price);
            values.payment_methods=values.payment_methods||[];
        } else if (state.module==='rental') {
            values.pricing_model='weekly';
            values.deposit_amount=values.deposit_enabled?Number(values.deposit_amount||0):0;
            delete values.deposit_enabled;
            values.market_price=values.market_price===''?null:Number(values.market_price);
            values.is_available=values.is_available?1:0;
            const groupedDays=new Set();
            values.price_groups.forEach(group=>{
                const days=group.start_day===7&&group.end_day===1?[7,1]:Array.from({length:group.end_day-group.start_day+1},(_,index)=>group.start_day+index);
                days.forEach(day=>groupedDays.add(day));
            });
            values.daily_prices=Object.fromEntries(weekdays.map(([key],index)=>[key,groupedDays.has(index+1)||values.daily_prices?.[key]===''||values.daily_prices?.[key]===undefined?null:Number(values.daily_prices[key]).toFixed(2)]));
            values.price_groups=(values.price_groups||[]).map(group=>({...group,start_day:Number(group.start_day),end_day:Number(group.end_day),price:Number(group.price).toFixed(2)}));
            values.payment_methods=values.payment_methods||[];
            values.form_fields=values.form_fields||state.options.form_fields||[];
            values.csrf_token=state.csrfToken || csrfFromPage();
            values.type_data=Object.fromEntries(Object.entries(values.type_data||{}).map(([key,value])=>[key,typeof value==='boolean'?(value?1:0):value]));
            if(values.category==='venue') delete values.market_price;
            delete values.groupDraft; delete values.pendingPriceStart;
        } else if (state.module==='sales') {
            ['selling_price','cost_price','stock_quantity','reorder_level','low_stock_threeshold','discount_percent','tax_rate'].forEach(key=>{if(values[key]!==undefined && values[key]!=='')values[key]=Number(values[key]);});
            values.is_active=values.is_active?1:0;
            values.form_fields=values.form_fields||state.options.form_fields||[];
            if(state.options.tax_registered!==true) ['tax_class','tax_rate','item_taxable'].forEach(key=>delete values[key]);
            else values.item_taxable=values.item_taxable?1:0;
        } else if (state.module==='services') {
            ['price','duration','capacity','buffer_before_minutes','buffer_after_minutes'].forEach(key=>{if(values[key]==='' || values[key]===undefined) delete values[key]; else values[key]=Number(values[key]);});
            values.max_daily_bookings=values.max_daily_bookings===''||values.max_daily_bookings===undefined?null:Number(values.max_daily_bookings);
            values.service_type=values.service_type||'other'; values.img_url=values.img_url||null;
            values.is_active=values.is_active?1:0;
            values.assigned_staff=(values.assigned_staff||[]).map(value=>String(value));
            values.payment_methods=Array.isArray(values.payment_methods)?values.payment_methods:[];
            values.form_fields=values.form_fields||state.options.form_fields||[];
            values.entity_type='reservation_service';
        }
        return values;
    }
    async function submit() {
        if (state.busy) return;
        notice(''); const button=dialog.querySelector('[data-next]'); button.disabled=true; button.textContent='Oppretter…'; state.busy=true;
        dialog.querySelectorAll('.pcw-close,[data-cancel],[data-back]').forEach(item=>item.disabled=true);
        const values=payload();
        try {
            const response=await fetch('/api/portal_creation.php', {
                method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json','Accept':'application/json'},
                body:JSON.stringify({module:state.module,csrf_token:state.csrfToken||csrfFromPage(),values})
            });
            const result=await response.json();
            if (!response.ok || !result.success) throw new Error(result.message||'Kunne ikke opprette. Kontroller opplysningene og prøv igjen.');
            const detail={module:state.module,id:result.id,kiosk:state.module==='sales' && values.visibility==='kiosk'};
            state.busy=false;
            state.submittedSuccess=true;
            close(true);
            document.dispatchEvent(new CustomEvent('portal:wizard-created',{detail}));
        } catch(error) {
            notice(error.message || 'En feil oppstod. Utkastet er beholdt.');
            dialog.querySelector('.pcw-status').textContent='Opplysningene er fortsatt lagret i dette skjemaet.';
        } finally {
            if(state) state.busy=false;
            if (button.isConnected) {button.disabled=false;button.textContent='Opprett';}
            if (dialog && state) {
                dialog.querySelectorAll('.pcw-close,[data-cancel]').forEach(item=>item.disabled=false);
                const back=dialog.querySelector('[data-back]');
                if (back) back.disabled=state.step===0;
            }
        }
    }
    function dirty() {
        return !!state?.ready && JSON.stringify(state.values)!==state.baseline;
    }
    function canLeave() {
        if(state?.busy) return false;
        if(dirty()&&!window.confirm('Du har endringer som ikke er lagret. Vil du forkaste dem?')) return false;
        if(dialog) close(true);
        return true;
    }
    function close(force=false) {
        if (!dialog || state?.busy || (!force && dirty()&&!window.confirm('Du har endringer som ikke er lagret. Vil du forkaste dem?'))) return false;
        requestRevision++;
        dialog.remove(); dialog=null; active=null; state=null;
        hiddenSiblings.forEach(({node,hidden})=>{if(node.isConnected)node.hidden=hidden;});
        hiddenSiblings=[]; if(hostElement)hostElement.hidden=hostWasHidden; hostElement=null; hostWasHidden=false;
        opener?.focus?.({preventScroll:true});
        return true;
    }
    async function open(key,host) {
        key=normalizedModule(key);
        if (!Object.hasOwn(titles,key)) return false;
        if (dialog && !close()) return false;
        if(!(host instanceof HTMLElement)) return false;
        const request=++requestRevision;
        opener=document.activeElement; active=key; hostElement=host; hostWasHidden=host.hidden; host.hidden=false;
        hiddenSiblings=[...host.parentElement.children].filter(node=>node!==host).map(node=>({node,hidden:node.hidden}));
        hiddenSiblings.forEach(({node})=>{node.hidden=true;});
        state={module:key,step:0,values:{},options:{},csrfToken:'',baseline:'',busy:false};
        dialog=document.createElement('section'); dialog.className='pcw-root'; dialog.setAttribute('aria-label',titles[key]); dialog.dataset.module=key;
        host.append(dialog);
        dialog.innerHTML='<div class="pcw-shell"><header class="pcw-head"><div class="pcw-headline"><div><span class="pcw-kicker">Henter skjema</span><h2>Opprettelse</h2></div><button class="pcw-close" type="button" aria-label="Lukk veiviseren">&times;</button></div><div class="pcw-loading"><span class="pcw-skeleton"></span><span class="pcw-skeleton"></span><span class="pcw-skeleton"></span></div></header></div>';
        dialog.querySelector('.pcw-close').addEventListener('click',()=>close());
        try {
            const response=await fetch(`/api/portal_creation.php?module=${encodeURIComponent(key)}`,{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
            const result=await response.json();
            if(request!==requestRevision||!dialog||active!==key) return false;
            if (!response.ok || !result.success) throw new Error(result.message||'Kunne ikke laste opprettelsesskjemaet.');
            state.options=result.options||{};
            state.csrfToken=result.csrf_token||state.options.csrf_token||'';
            if(key==='sales') {
                const sales=state.options.sales||{};
                state.options.tax_registered=Number(sales.tax_registered)===1;
                state.csrfToken=state.csrfToken||sales.csrf_token||'';
            }
            if (key==='events') state.values={registration_type:'signup',ticket_price:'',allowed_payment_methods:[],default_payment_method:'',payment_methods:[],form_fields:(state.options.form_fields||[]).map(item=>({...item}))};
            if (key==='membership') state.values={billing_cycle:'monthly',for_sale:true,payment_methods:[],form_fields:(state.options.form_fields||[]).map(item=>({...item}))};
            if (key==='rental') state.values={category:'',daily_prices:{},price_groups:[],deposit_amount:'',is_available:true,images:[],type_data:{},form_fields:(state.options.form_fields||[]).map(item=>({...item}))};
            if (key==='sales') state.values={visibility:'kiosk',unit:'stk.',is_active:true,stock_quantity:'0',cost_price:'',selling_price:'',form_fields:(state.options.form_fields||state.options.sales?.form_fields||[]).map(item=>({...item})),...(state.options.tax_registered?{tax_class:'standard',tax_rate:25,item_taxable:true}:{})};
            if (key==='services') state.values={price:'0',duration:'60',requires_address:'1',service_type:'',capacity:'1',buffer_before_minutes:'0',buffer_after_minutes:'0',max_daily_bookings:'',payment_methods:[],available_from:'09:00',available_to:'17:00',is_active:true,assigned_staff:(state.options.assigned_staff||[]).map(value=>String(value)),form_fields:(state.options.form_fields||state.options.services?.form_fields||[]).map(item=>({...item}))};
            state.ready=true;
            state.baseline=JSON.stringify(state.values);
            render();
            return true;
        } catch(error) {
            if(request!==requestRevision||!dialog||active!==key) return false;
            dialog.innerHTML=`<div class="pcw-shell"><header class="pcw-head"><div class="pcw-headline"><div><span class="pcw-kicker">${esc(subtitles[key])}</span><h2>${esc(titles[key])}</h2></div><button class="pcw-close" type="button" aria-label="Lukk">&times;</button></div></header><main class="pcw-content"><p>${esc(error.message)}</p><button class="pcw-button" type="button" data-retry>Prøv igjen</button></main></div>`;
            dialog.querySelector('.pcw-close').addEventListener('click',()=>close(true));
            dialog.querySelector('[data-retry]').addEventListener('click',()=>{close(true);open(key,host);});
            return false;
        }
    }
    window.PortalCreationWizard={open,canLeave,reset:()=>close(true)};
})();
