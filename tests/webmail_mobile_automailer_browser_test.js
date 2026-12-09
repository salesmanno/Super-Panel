// Disposable UI/API fixture; never connects to a mailbox or changes live data.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const browser = require('./chromium_fixture');
const source = fs.readFileSync('modules/webmail_content.php', 'utf8');
const rendered = execFileSync('php', ['-r', 'include "modules/webmail_content.php";'], {encoding:'utf8'});
const css = execFileSync('curl', ['--fail','--silent','--show-error','--max-time','30',
    'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css'], {encoding:'utf8'});
const controller = source.slice(source.indexOf('const wmColToTemplate'), source.indexOf('/* ===== MALER ===== */'));
if (!controller.includes('async function saveAutomailerSettings')) throw Error('AutoMailer controller not found');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'webmail-mobile-'));
const fixture = path.join(dir, 'fixture.html');
fs.writeFileSync(fixture, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<style>${css}</style>${rendered.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')}
<script>
let saved;
const escapeH = value => String(value).replaceAll('<', '&lt;');
window.fetch = async (url, options = {}) => {
    if (options.method === 'POST') saved = JSON.parse(options.body);
    const result = {success:true, modules:['sales','rental'], settings:{automail_sales_order:1}};
    return {text:async()=>JSON.stringify(result)};
};
${controller}
</script>`);
const checks = `(async()=>{
    const check=(value,message)=>{if(!value)throw Error(message);};
    await loadAutomailerSettings();
    check(!document.body.textContent.includes('Kjør DB-migrasjon'),'migration button removed');
    check(typeof wmRunDbMigration === 'undefined','migration action removed');
    const panel=document.getElementById('wmAutomailerBody');
    check(panel.classList.contains('show'),'AutoMailer expanded by default');
    const input=document.getElementById('am_automail_sales_order');
    check(input.checked,'saved state loaded');
    check(input.getBoundingClientRect().width>0,'checkbox visible');
    const bounds=document.getElementById('wmAutomailerAccordion').getBoundingClientRect();
    check(bounds.width>0&&bounds.right<=innerWidth+1,'AutoMailer fits viewport');
    input.click();
    await saveAutomailerSettings();
    check(saved.automail_sales_order===0,'unchecked setting saved');
    check(saved.automail_parcel_sent===0,'other setting preserved');
    return {passed:true,width:innerWidth};
})()`;
browser(fixture, checks, [375, 768, 1280]).catch(error => {console.error(error);process.exitCode=1;});
