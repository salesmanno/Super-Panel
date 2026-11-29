// Use the real booking answer renderer, without authentication or production data.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const browser=require('./chromium_fixture');
const source=fs.readFileSync('modules/reservations_content.php','utf8');
const renderer=source.slice(source.indexOf('function bookingAnswerHtml('),source.indexOf('function renderScheduleTable('));
if(!renderer.includes('function bookingAnswerHtml('))throw Error('Booking answer renderer missing');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'booking-answers-'));
const fixture=path.join(dir,'index.html');
fs.writeFileSync(fixture,`<!doctype html><meta name="viewport" content="width=device-width"><style>
body{margin:20px;font:16px system-ui;color:#183449}.booking{border:1px solid #dbe4e9;padding:20px;border-radius:12px;overflow-wrap:anywhere;max-width:600px}
</style><section class="booking"><h2>Timebestilling</h2><div id="answers"></div></section><script>${renderer}
document.querySelector('#answers').innerHTML=bookingAnswerHtml([
{label:'Kvadratmeter',value:'120.5',display_value:'120.5'},
{label:'Nøkkel tilgjengelig',value:'1',display_value:'Ja'},
{label:'Kommentar <img src=x onerror="window.bad=true">',value:'<script>window.bad=true<\\/script>'}
]);</script>`);
browser(fixture,`(async()=>{
const text=document.querySelector('#answers').textContent;
if(!text.includes('Kvadratmeter: 120.5')||!text.includes('Nøkkel tilgjengelig: Ja'))throw Error('Custom answers not readable');
if(window.bad||document.querySelector('#answers img,#answers script'))throw Error('Unsafe answer rendered as HTML');
if(document.documentElement.scrollWidth>innerWidth)throw Error('Booking answers overflow on mobile');
return {passed:true,width:innerWidth,customLabels:true,escaped:true};
})()`,[1280,390]).catch(error=>{console.error(error);process.exitCode=1;});
