const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const browser=require('./chromium_fixture');
const source=fs.readFileSync('modules/membership_content.php','utf8');
const extract=name=>{
 const match=source.match(new RegExp('function '+name+'\\([^]*?\\n\\}'));
 if(!match)throw Error('Missing function '+name);return match[0];
};
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'member-inline-edit-'));
const fixture=path.join(dir,'index.html');
fs.writeFileSync(fixture,`<!doctype html><meta name="viewport" content="width=device-width">
<table><tbody id="members-table-body"></tbody></table><p id="members-list-count"></p>
<script>
window.errors=[];onerror=m=>errors.push(m);window.alert=m=>errors.push(m);
window.allMembers=[{member_id:'one',customer_id:'customer',first_name:'Anne',last_name:'Test',address:'Testveien 1',poststed:'Oslo',address_zip:'0123',dateofbirth:'1990-01-01'}];
window.escapeH=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
window.customerContactAttribute=escapeH;window.fmtDate=value=>value;
window.calls=[];window.fetch=async(url,options)=>{const data=JSON.parse(options.body);calls.push(data);Object.assign(allMembers[0],data);await new Promise(r=>setTimeout(r,20));return{ok:true,json:async()=>({success:true})}};
window.loadMembers=async()=>renderMembersTable(allMembers);
${extract('renderMembersTable')}
${extract('memberLocalDateKey')}
${extract('memberIsExpiredByDate')}
${extract('toggleMemberAddress')}
${extract('initMemberInlineEditing')}
</script>`);
browser(fixture,`(async()=>{
 const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
 // Deliberately initialize after DOMContentLoaded, as dynamically loaded modules do.
 initMemberInlineEditing();initMemberInlineEditing();await loadMembers();
 assert(document.getElementById('members-list-count').textContent==='Viser 1 av 1 medlemmer','Wrong counter');
 const expand=()=>{const row=document.querySelector('[data-member-id="one"]');toggleMemberAddress('one',row.querySelector('[title="Adresse og notater"]'));};
 expand();
 let cell=document.querySelector('[data-field="dateofbirth"]');cell.click();
 let input=cell.querySelector('input');
 assert(input.type==='date'&&input.value==='1990-01-01','Birth date cannot be edited');
 input.value='1992-02-29';input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));input.blur();
 await new Promise(resolve=>setTimeout(resolve,60));
 assert(calls.length===1&&calls[0].dateofbirth==='1992-02-29','Duplicate save or wrong birth date');
 expand();cell=document.querySelector('[data-field="dateofbirth"]');cell.click();input=cell.querySelector('input');
 assert(input.value==='1992-02-29','Saved birth date not retained');
 input.value='1980-01-01';input.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));input.blur();
 await new Promise(resolve=>setTimeout(resolve,30));
 assert(calls.length===1,'Escape saved discarded data');
 cell=document.querySelector('[data-field="address_zip"]');cell.click();input=cell.querySelector('input');input.value='0456';input.blur();
 await new Promise(resolve=>setTimeout(resolve,60));
 assert(calls.length===2&&calls[1].address_zip==='0456','Postcode edit failed');
 assert(!errors.length,errors.join('; '));
 return {passed:true,width:innerWidth,birthDateEditing:true,postcodeEditing:true,lateInitialization:true,singleSave:true,escape:true};
})()`,[1280,390]).catch(error=>{console.error(error);process.exitCode=1;});
