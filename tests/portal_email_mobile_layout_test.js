// Actual mail markup/styles in the expwebpreview workspace; no account/network.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const browser=require('./chromium_fixture');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'portal-email-mobile-'));
const mail=execFileSync('php',['-r','$_SESSION=[];include "modules/webmail_content.php";'],{encoding:'utf8'});
const css=['portal-website-preview','portal-preview-settings','portal-admin-header','portal-admin-workspace'];
const fixture=path.join(dir,'index.html');
fs.writeFileSync(fixture,`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<style>*,*::before,*::after{box-sizing:border-box}body{margin:0;font-family:system-ui}.btn{padding:8px}
${css.map(key=>fs.readFileSync('assets/'+key+'.css','utf8')).join('\n')}</style>
<body class="portal-wpreview portal-expwebpreview">
<section id="portal-website-preview"><section id="pwp-control-room" class="pwp-control-room is-open">
<div class="pwp-control-inner">E-post</div>
<section id="pwp-admin-workspace"><header class="paw-heading"><h2>E-post</h2><button>Lukk</button></header>
<div id="paw-panes"><section class="paw-pane" data-module="email"><div class="pwp-mounted-surface" id="mail-host"></div></section></div>
</section></section></section>
<script>
const parsed=new DOMParser().parseFromString(${JSON.stringify(mail).replace(/</g,'\\u003c')},'text/html');
for(const style of parsed.querySelectorAll('style'))document.head.appendChild(style);
const shell=parsed.querySelector('.wm-shell');shell.querySelectorAll('script').forEach(s=>s.remove());
document.getElementById('mail-host').appendChild(shell);
</script>`);
const checks=`(async()=>{
 const assert=(ok,message)=>{if(!ok)throw Error(message)};
 const pane=document.querySelector('.paw-pane'),shell=document.querySelector('.wm-shell');
 assert(shell&&document.querySelector('.wm-sidebar')&&document.querySelector('.wm-content-pane'),'Real mail UI missing');
 if(innerWidth<=600){
  assert(getComputedStyle(shell).minHeight==='0px','Standalone 540px minimum still applied');
  assert(shell.getBoundingClientRect().height<=pane.getBoundingClientRect().height+1,'Mail exceeds workspace');
  assert(document.querySelector('#wm-inbox-detail').getBoundingClientRect().height>=40,'Mail message area collapsed');
  assert(getComputedStyle(document.querySelector('.wm-sidebar')).overflowY==='auto','Sidebar controls cannot be reached');
 }
 assert(document.documentElement.scrollWidth<=innerWidth+1,'Mail causes horizontal page overflow');
 return{passed:true,width:innerWidth,height:innerHeight,actualMailMarkup:true};
})()`;
browser(fixture,checks,[1280,390,320],{height:560}).catch(e=>{console.error(e);process.exitCode=1;});
