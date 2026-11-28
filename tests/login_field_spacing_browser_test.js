// Renders the real login template; no authentication or production API calls.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const browser=require('./chromium_fixture');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'login-field-spacing-'));
let html=execFileSync('php',['-r','include "pages/company_login.php";'],{encoding:'utf8'});
html=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')
    .replace(/<link rel="stylesheet" href="\/pages\/company_login.css[^"]*">/,
        '<style>'+fs.readFileSync('pages/company_login.css','utf8')+'</style>')
    .replaceAll('/attached_assets/salesman-removebg-preview_1761762992662.png',
        'data:image/png;base64,'+fs.readFileSync('attached_assets/salesman-removebg-preview_1761762992662.png').toString('base64'));
const fixture=path.join(dir,'index.html');fs.writeFileSync(fixture,html);
const checks=`(async()=>{
 const assert=(v,m)=>{if(!v)throw Error(m)};
 assert(getComputedStyle(document.querySelector('.form-floating')).position==='relative','Bootstrap not loaded');
 for(const zoom of [1,1.25]){
  document.querySelector('.login-section').style.zoom=zoom;
  for(const name of ['username','password']){
   const input=document.getElementById(name),label=document.querySelector('label[for="'+name+'"]');
   input.value=name==='username'?'testbruker':'test-password';
   input.focus();input.blur();
   await new Promise(r=>setTimeout(r,180));
   const range=document.createRange();range.selectNodeContents(label);
   const labelRect=range.getBoundingClientRect();
   const rect=input.getBoundingClientRect(),style=getComputedStyle(input);
   const valueTop=rect.top+(parseFloat(style.borderTopWidth)+parseFloat(style.paddingTop))*zoom;
   assert(labelRect.bottom<=valueTop+2,'Label overlaps '+name+' at '+zoom+': '+labelRect.bottom+' / '+valueTop);
   assert(rect.height>=56*zoom,'Field height collapsed');
  }
 }
 document.querySelector('.login-section').style.zoom=1;
 assert(document.documentElement.scrollWidth<=innerWidth+1,'Mobile horizontal overflow');
 return{passed:true,width:innerWidth,filledLabelsSeparated:true};
})()`;
browser(fixture,checks,[1280,390,320],{ignoreCertificateErrors:true}).catch(error=>{console.error(error);process.exitCode=1;});
