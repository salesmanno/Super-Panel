// Actual PHP module markup/styles/functions, isolated from customer data and auth.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const browser=require('./chromium_fixture');
const source=fs.readFileSync('modules/reservations_content.php','utf8');
const style=source.match(/<style>([\s\S]*?)<\/style>/)[1];
const theme=fs.readFileSync('assets/dashboard-module-theme.css','utf8');
const bootstrap=process.env.BOOTSTRAP_TEST_CSS?fs.readFileSync(process.env.BOOTSTRAP_TEST_CSS,'utf8'):'';
const markup=source.slice(source.indexOf('<div id="reservations-schedule"'),source.indexOf('<script>'));
const renderer=source.slice(source.indexOf('function bookingAnswerHtml('),source.indexOf('function renderScheduleTable('));
const functions=source.slice(source.indexOf('let carouselBookings = []'),source.indexOf('function showCancelConfirm('));
const editor=source.slice(source.indexOf('async function openEditPanel('),source.indexOf('async function saveReschedule('));
const events=source.slice(source.indexOf("document.getElementById('tab-reservations')?.addEventListener('hide.bs.tab'"),source.lastIndexOf('</script>'));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'service-booking-carousel-'));
const fixture=path.join(dir,'index.html');
fs.writeFileSync(fixture,`<!doctype html><meta name="viewport" content="width=device-width">
<style>${bootstrap}*{box-sizing:border-box}body{margin:0;padding:12px;font:16px system-ui;color:#183449;background:#f5f8f7}
[hidden]{display:none!important}${bootstrap?'':'.btn{font:inherit;padding:8px 12px;border:1px solid #b7c9cc;border-radius:8px;background:white}'}
.d-flex{display:flex}.gap-2{gap:8px}.small{font-size:.85em}.visually-hidden{position:absolute;clip:rect(0,0,0,0)}
${style}${theme}${fs.readFileSync('assets/portal-website-preview.css','utf8')}#reservations-schedule{display:block!important}#reservations-schedule~*{display:none}</style>
<div class="dashboard-module-theme">${markup}</div><script>
let responseCalls=[],upcomingCalls=0,shouldFail=false;
const future=new Date(Date.now()+86400000*2).toISOString().slice(0,10);
const fixtures=[{id:'a',service_name:'Renhold',booking_date:future,start_time:'10:00:00',end_time:'11:00:00',
 status:'pending',payment_status:'pending',price:0,can_respond:true,customer_first_name:'Test',customer_last_name:'Kunde',
 customer_email:'test@example.test',customer_phone:'12345678',staff_name:'Ansatt',form_answers:[{label:'Kvadratmeter',value:'120.5'}],
 work_address:{kind:'customer',address:'Kundegata 2, 0123 Oslo',map_url:'https://www.google.com/maps/search/?api=1&query=Kundegata'}},
 {id:'b',service_name:'Neste tjeneste',booking_date:future,start_time:'12:00:00',end_time:'13:00:00',
 status:'confirmed',payment_status:'paid',is_paid:true,price:250,can_respond:false,customer_first_name:'<img src=x onerror=window.bad=true>',
 customer_last_name:'Kunde',form_answers:[{label:'Kommentar',value:'<script>window.bad=true<\\/script>'}],work_address:{kind:'company',address:'Firmagata 3',map_url:'javascript:alert(1)'}}];
window.fetch=async(url,options={})=>{
 if(url.includes('get_staff_for_service'))return{ok:true,json:async()=>({success:true,staff:[{id:'staff-1',name:'Ansatt'}]})};
 if(url.includes('respond_booking')){const body=JSON.parse(options.body);responseCalls.push(body);if(shouldFail)return{ok:false,json:async()=>({success:false,message:'Malen mangler'})};fixtures[0].can_respond=false;fixtures[0].status='confirmed';return{ok:true,json:async()=>({success:true,message:'Godkjent. E-post er lagt i sendekø.'})}}
 upcomingCalls++;return{ok:true,json:async()=>({success:true,csrf_token:'safe-token',bookings:fixtures})}
};
async function loadSchedule(){} async function loadNextBooking(){} function showToast(){}
${renderer}${functions}${editor}${events}
</script>`);
browser(fixture,`(async()=>{
 await loadCarouselBookings();
 const check=(ok,msg)=>{if(!ok)throw Error(msg)};
 check(document.querySelector('#carousel-customer').textContent==='Test Kunde','Customer details');
 check(document.querySelector('#carousel-form-answers').textContent.includes('Kvadratmeter: 120.5'),'Custom answer');
 check(document.querySelector('#carousel-work-address').textContent.includes('Kundegata 2'),'Work address');
 check(document.querySelector('#carousel-work-address a')?.href.startsWith('https://www.google.com/maps/'),'Map link');
 const map=document.querySelector('#carousel-work-address iframe');
 check(map?.src.startsWith('https://www.google.com/maps?q=Kundegata%202'),'Real map embed with encoded address');
 check(map.title.includes('Kundegata 2'),'Accessible map title');
 const cardStyle=getComputedStyle(document.querySelector('#booking-carousel'));
 check(cardStyle.backgroundImage==='none','Portal gradient must not cover appointment details');
 const luminance=color=>{const rgb=color.match(/[\\d.]+/g).slice(0,3).map(x=>{x=Number(x)/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4});return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722};
 for(const button of document.querySelectorAll('#booking-carousel .booking-action-row button,#carousel-previous,#carousel-next')){
   if(button.disabled||!button.getClientRects().length)continue;
   const s=getComputedStyle(button),a=luminance(s.color),b=luminance(s.backgroundColor);
   check((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,'Readable button contrast: '+button.textContent.trim());
 }
 check(!document.querySelector('#carousel-respond-actions').hidden,'Free pending controls');
 check(document.querySelector('[data-carousel-cancel]').hidden,'Free decision uses response email flow');
 check(document.querySelector('#carousel-payment').textContent==='Gratis','Free does not say payment due');
 shouldFail=true;await respondToBooking('approve');
 check(document.querySelector('#carousel-feedback').textContent.includes('Malen mangler'),'Visible error');
 check(!document.querySelector('#carousel-respond-actions button').disabled,'Retry available');
 shouldFail=false;await respondToBooking('approve');
 check(responseCalls.at(-1).csrf_token==='safe-token' && responseCalls.at(-1).booking_id==='a','Correct booking and token');
 check(document.querySelector('#carousel-feedback').textContent.includes('E-post'),'Success feedback');
 navigateCarousel(1);
 check(document.querySelector('#carousel-service').textContent==='Neste tjeneste','Next booking');
 check(document.querySelector('#carousel-respond-actions').hidden,'Paid controls hidden');
 check(!document.querySelector('#carousel-customer img,#carousel-form-answers script')&&!window.bad,'Escaped data');
 check(!document.querySelector('#carousel-work-address a'),'Unsafe map excluded');
 document.dispatchEvent(new Event('portal:admin-module-closed'));
 check(carouselIndex===0,'Close resets');
 navigateCarousel(1);document.dispatchEvent(new CustomEvent('portal:admin-module',{detail:{module:'sales'}}));
 check(carouselIndex===0,'Module switch resets');
 navigateCarousel(1);fixtures[1].booking_date='2000-01-01';carouselStartedBookingId=null;
 updateCountdownDisplay();await new Promise(r=>setTimeout(r,30));
 check(carouselIndex===0&&carouselBookings.length===1,'Started booking resets to next');
 const realFetch=window.fetch;let release;
 window.fetch=()=>new Promise(resolve=>{release=resolve});
 const inFlight=loadCarouselBookings();resetCarouselToNext();
 release({ok:true,json:async()=>({success:true,csrf_token:'stale',bookings:fixtures})});
 await inFlight;window.fetch=realFetch;
 check(carouselResponseCsrf!=='stale'&&reservationsCountdownInterval===null,'Response after exit cannot restart view');
 // The full appointment editor must remain reachable in the actual preview.
 document.body.classList.add('portal-expwebpreview');
 await loadCarouselBookings();await openEditPanel();await new Promise(r=>setTimeout(r,30));
 const editPanel=document.getElementById('carousel-edit-panel');
 check(editPanel.classList.contains('show'),'Appointment editor did not open');
 if(innerWidth<=760){
  check(getComputedStyle(editPanel).position==='relative','Appointment editor detached from scroll flow');
  check(getComputedStyle(document.querySelector('.carousel-main-content')).display==='none','Appointment details still crowd the open editor');
  check(editPanel.getBoundingClientRect().top>=-1&&editPanel.getBoundingClientRect().top<innerHeight/2,'Appointment editor opened outside view');
 }
 const touch=(target,type,x,y)=>{const event=new Event(type,{bubbles:true});Object.defineProperty(event,'changedTouches',{value:[{clientX:x,clientY:y}]});target.dispatchEvent(event)};
 const card=document.getElementById('booking-carousel'),label=editPanel.querySelector('label');
 // Swiping inside the editor or starting on an input cannot change bookings.
 initCarouselSwipe();
 const originalIndex=carouselIndex;
 touch(label,'touchstart',200,60);touch(label,'touchend',20,60);
 touch(document.getElementById('edit-new-date'),'touchstart',200,60);touch(card,'touchend',20,60);
 check(carouselIndex===originalIndex,'Editing gesture changed the appointment');
 closeEditPanel();await new Promise(r=>setTimeout(r,320));
 if(innerWidth<=760)check(getComputedStyle(document.querySelector('.carousel-main-content')).display!=='none','Closing editor did not restore appointment');
 // A staff lookup finishing after leaving cannot resurrect the editor.
 let releaseStaff;window.fetch=()=>new Promise(resolve=>{releaseStaff=resolve});
 const pendingEdit=openEditPanel();closeEditPanel();
 releaseStaff({ok:true,json:async()=>({success:true,staff:[]})});
 await pendingEdit;window.fetch=realFetch;await new Promise(r=>setTimeout(r,35));
 check(!editPanel.classList.contains('show'),'Late staff response reopened the editor');
 check(document.documentElement.scrollWidth<=innerWidth,'Mobile overflow');
 await openEditPanel();await new Promise(r=>setTimeout(r,30));
 const save=document.querySelector('#carousel-edit-panel [onclick="saveReschedule()"]');
 save.scrollIntoView({block:'end'});
 check(save.getBoundingClientRect().top>=0&&save.getBoundingClientRect().bottom<=innerHeight+1,'Appointment save cannot be reached');
 return {passed:true,width:innerWidth,customAnswers:true,decisionRetry:true,paidHidden:true,reset:true,escaped:true,mobileEditor:true,lateClose:true};
})()`,[1280,390,320],{height:560}).catch(error=>{console.error(error);process.exitCode=1;});
