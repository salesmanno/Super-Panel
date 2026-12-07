// Actual editor and CSS, fixture API only; no application database is contacted.
const fs=require('node:fs'),http=require('node:http');
const browser=require('./chromium_fixture');
const defaults=[
 ['first_name','Fornavn','text',1],['last_name','Etternavn','text',1],['phone','Telefon','tel',0],['email','E-post','email',1],
 ['street_address','Gateadresse','text',0],['postal_code','Postnummer','text',0],['city','Poststed','text',0],['birth_date','Fødselsdato','date',0]
].map(([field_name,field_label,field_type,is_required],i)=>({field_name,field_label,field_type,is_visible:1,is_required,sort_order:i}));
const original=[...defaults,
 {field_name:'zip',field_label:'Postboks',field_type:'text',is_visible:1,is_required:1,sort_order:8},
 {field_name:'po_box',field_label:'Postboksadresse',field_type:'text',is_visible:1,is_required:0,sort_order:9},
 {field_name:'area',field_label:'Kvadratmeter',field_type:'number',is_visible:1,is_required:0,sort_order:10}];
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://fixture.invalid');
 if(url.pathname==='/favicon.ico'){res.writeHead(204);return res.end();}
 if(url.pathname.startsWith('/assets/')){
  res.setHeader('Content-Type',url.pathname.endsWith('.css')?'text/css':'text/javascript');
  return res.end(fs.readFileSync('.'+url.pathname));
 }
 if(url.pathname==='/api/get_entity_form_fields.php'){
  res.setHeader('Content-Type','application/json');
  return res.end(JSON.stringify({success:true,fields:original,contact_fields:defaults,presets:[],revision:'a'.repeat(64),csrf_token:'fixture'}));
 }
 if(url.pathname==='/api/save_entity_form_fields.php'){
  let body='';for await(const c of req)body+=c;
  res.setHeader('Content-Type','application/json');
  return res.end(JSON.stringify({success:true,fields:JSON.parse(body).fields,revision:'b'.repeat(64)}));
 }
 res.setHeader('Content-Type','text/html; charset=utf-8');
 res.end(`<!doctype html><html lang="no"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <link rel="stylesheet" href="/assets/entity-form-fields.css"><style>body{margin:12px;font-family:system-ui}*{box-sizing:border-box}input,select,button{max-width:100%}input,select{width:100%}input[type=checkbox]{width:auto}button{cursor:pointer}.entity-fields-editor{max-width:800px;margin:auto}.form-control,.form-select{padding:8px}.btn{padding:8px}.small{font-size:12px}[hidden]{display:none!important}.visually-hidden{position:absolute;width:1px;height:1px;overflow:hidden}</style>
 <body><div id="fields"></div><script src="/assets/entity-form-fields.js"></script></body></html>`);
});
const checks=`(async()=>{
 const check=(ok,msg)=>{if(!ok)throw Error(msg)};
 const host=document.getElementById('fields');
 let writes=0,saves=0,payload;
 const fetchBase=window.fetch;
 window.fetch=async(url,options)=>{
  if(options?.method==='POST'){writes++;payload=JSON.parse(options.body);}
  return fetchBase(url,options);
 };
 for(const type of ['reservation_service','sales_product']){
  const editor=EntityFormFields.mount(host,{entityType:type,entityId:'fixture',eventLayout:true,onSaved:()=>saves++});
  await editor.refresh();
  check(!editor.isDirty()&&writes===saves,'Opening never writes or changes existing definitions');
  check(!host.querySelector('[data-prop="is_visible"]'),'Active list has no Vis checkbox');
  const rows=[...host.querySelectorAll('[data-field-row]')];
  check(!rows[0].querySelector('[data-move-active="-1"]')&&rows[0].querySelector('[data-move-active="1"]'),'Top row has no up arrow');
  check(!rows.at(-1).querySelector('[data-move-active="1"]')&&rows.at(-1).querySelector('[data-move-active="-1"]'),'Bottom row has no down arrow');
  // Reorder in-place without network calls
  const secondName=rows[1].dataset.fieldRow;
  rows[1].querySelector('[data-move-active="-1"]').click();
  check(host.querySelectorAll('[data-field-row]')[0].dataset.fieldRow===secondName&&writes===saves,'Vertical arrow reorders locally without network call');
  host.querySelectorAll('[data-field-row]')[0].querySelector('[data-move-active="1"]').click();
  const postal=host.querySelectorAll('[data-field-row="postal_code"],[data-field-row="zip"]');
  check(postal.length===1,'Postnummer aliases appear once, not as conflicting fields');
  check(host.querySelector('[data-field-row="po_box"]'),'A real postbox address is preserved separately');
  check(host.querySelector('.entity-postal-hint'),'Duplicate postal fields are reported');
  host.querySelector('[data-edit-field="postal_code"]').click();
  host.querySelector('[data-postal-cleanup]').click();
  const draft=editor.getFields();
  check(draft.filter(f=>['postal_code','zip'].includes(f.field_name)&&f.is_visible).length===1,'Explicit cleanup keeps one active postal field');
  check(draft.find(f=>f.field_name==='postal_code').is_required,'Required status is preserved when consolidating');
  check(draft.find(f=>f.field_name==='zip')&&!draft.find(f=>f.field_name==='zip').is_visible,'Legacy postal key is retained as hidden, not deleted');
  check(draft.find(f=>f.field_name==='po_box').is_visible,'Real postbox field is not merged');
  check(editor.isDirty()&&writes===saves,'Postal cleanup stays local until aggregate save');
  host.querySelector('[data-close-field]').click();
  host.querySelector('[data-edit-field="area"]').click();
  const label=host.querySelector('[data-prop="field_label"]');label.value='Areal i m²';label.dispatchEvent(new Event('input',{bubbles:true}));
  check(await editor.save(),'Combined save works');
  check(writes===saves&&payload.fields.find(f=>f.field_name==='area').field_label==='Areal i m²','One commit preserves custom fields and pending postal cleanup');
  check(!editor.isDirty()&&!host.querySelector('.entity-field-row'),'Saved field editor collapses');
  // Remove postal field -> moves to + Nytt felt list, disabling all aliases
  host.querySelector('[data-remove-active="postal_code"]').click();
  check(!editor.getFields().some(f=>['zip','postal_code'].includes(f.field_name)&&f.is_visible),'Removing grouped postal field hides every legacy alias');
  // Open + Nytt felt -> see removed postal field + dashed inline custom field box
  host.querySelector('[data-open-available]').click();
  check(host.querySelector('[data-available-row="postal_code"]'),'Removed field appears in + Nytt felt list');
  host.querySelector('[data-add-available="postal_code"]').click();
  check(editor.getFields().filter(f=>['zip','postal_code'].includes(f.field_name)&&f.is_visible).length===1,'Re-adding grouped postal field does not restore duplicates');
  // Create custom field inline inside dashed skeleton box -> OK puts it in available list -> + moves to active list
  host.querySelector('[data-open-custom-inline]').click();
  const cLabel=host.querySelector('[data-custom-label]');cLabel.value='Allergier';cLabel.dispatchEvent(new Event('input',{bubbles:true}));
  host.querySelector('[data-custom-ok]').click();
  const created=editor.getFields().find(f=>f.field_label==='Allergier');
  check(created&&!created.is_visible,'OK saves new custom field into available/removed list first');
  check(host.querySelector('[data-available-row="'+created.field_name+'"]'),'New custom field appears in available list with + button');
  host.querySelector('[data-add-available="'+created.field_name+'"]').click();
  check(editor.getFields().find(f=>f.field_name===created.field_name).is_visible,'Clicking + moves new custom field to active list');
  // Confirm changes inside + Nytt felt saves and returns to active list
  host.querySelector('[data-confirm-available]').click();
  await new Promise(r=>setTimeout(r,80));
  check(writes===saves&&host.querySelector('[data-active-list]')&&host.querySelector('[data-field-row="'+created.field_name+'"]'),'Bekreft endringer saves and returns to active list');
  check(document.documentElement.scrollWidth<=innerWidth+1,'Compact field list does not overflow mobile');
 }
 return {passed:true,width:innerWidth,checks:'active list, vertical arrows, required switch, Fjern, + Nytt felt, inline custom box, postal aliases and aggregate save'};
})()`;
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 await browser('http://127.0.0.1:'+server.address().port,checks,[1280,390,320],{height:700});
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
