// Exercises the real service editor without customer data or authentication bypass.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const browser=require('./chromium_fixture');
const source=fs.readFileSync('modules/reservations_content.php','utf8');
const form=source.match(/<form id="service-form">[\s\S]*?<\/form>/)[0];
const functions=source.slice(source.indexOf('async function editService('),source.indexOf('async function goToServiceShareLink('));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'service-workplace-editor-'));
const fixture=path.join(dir,'index.html');
fs.writeFileSync(fixture,`<!doctype html><meta name="viewport" content="width=device-width">
<div id="createServiceModal"><h1 id="serviceModalTitle"></h1>${form}</div>
<script>
let allServices=[{id:'service',name:'Renhold',required_address:false,is_active:1}],allPaymentMethods=['cash'],allStaff=[{id:'worker'}],saved=[];
const bootstrap={Modal:class{show(){}static getInstance(){return{hide(){}}}}};
function renderPaymentMethodsCheckboxes(){}function renderStaffCheckboxes(){}function loadServices(){}
function alert(message){throw Error(message)}
fetch=async(url,options)=>({ok:true,json:async()=>url.includes('get_entity_form_fields')?{success:true,csrf_token:'token'}:(saved.push(JSON.parse(options.body)),{success:true})});
${functions}
</script>`);
browser(fixture,`(async()=>{
 const check=(value,message)=>{if(!value)throw Error(message)};
 await editService('service');
 const select=document.querySelector('#service-required-address');
 check(select.value==='0','Existing customer workplace selected');
 select.value='1';await saveService();
 check(saved.at(-1).required_address===true,'Company workplace submitted as bool true');
 allServices[0].required_address=true;await editService('service');
 check(select.value==='1','Reload company workplace');
 select.value='0';await saveService();
 check(saved.at(-1).required_address===false,'Customer workplace submitted as bool false');
 check(saved.at(-1).id==='service'&&saved.at(-1).csrf_token==='token','Existing object and CSRF preserved');
 return {passed:true,workplaceEditor:true,width:innerWidth};
})()`,[1280,390]).catch(error=>{console.error(error);process.exitCode=1});
