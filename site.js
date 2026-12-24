const toggle = $('.toggle');
function menu(open) {
  $('#nav').classList.toggle('open',open);
  toggle.setAttribute('aria-expanded',String(open));
  toggle.innerHTML=icon(open?'close':'menu');
}
toggle.onclick=()=>menu(!$('#nav').classList.contains('open'));
$('#nav').onclick=()=>menu(false);
document.addEventListener('keydown',e=>{if(e.key==='Escape')menu(false)});

let schedule;
const detail = $('#detail');
function showDetails(show) {
  const {day,venue,city,time,street,source,tz,utc,id}=show;
  $('#event',detail).innerHTML =
    '<p class="eyebrow">Bad Rebel Souls live</p><h2>'+escapeText(venue)+'</h2>'+
    '<p class="meta">'+icon('calendar')+dateLabel(day,{weekday:'long',month:'long',day:'numeric',year:'numeric'})+'</p>'+
    '<p class="meta">'+icon('pin')+escapeText([street,city].filter(Boolean).join(', '))+'</p>'+
    '<p class="meta">'+icon('clock')+timeLabel(time)+(time?' '+tz:'')+'</p>'+
    (source?'<a class="text-link event-link" target="_blank" rel="noopener noreferrer" href="'+escapeText(source)+'">Official event listing'+icon('external')+'</a>':'')+
    '<p class="helper">Save a file to import into your calendar. It doesn’t reserve admission.</p>'+
    '<div class="sheet-actions"><button class="btn primary" id="save-show">'+icon('calendar')+'Save calendar file</button></div>';
  $('#save-show').onclick=()=>calendarFile(show);
  detail.showModal();
}
function calendarFile({day,venue,city,time,street,source,tz,utc,id}) {
  const clean=v=>v.replace(/[\\,;]/g,'\\$&').replace(/[\r\n]+/g,' ');
  const start=day.replaceAll('-','');
  const stamp=new Date().toISOString().replace(/[-:]/g,'').slice(0,15)+'Z';
  const body=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Bad Rebel Souls//Shows//EN','BEGIN:VEVENT',
    'UID:'+id+'-badrebelsouls@local','DTSTAMP:'+stamp,
    time?'DTSTART:'+utc:'DTSTART;VALUE=DATE:'+start,
    'SUMMARY:Bad Rebel Souls at '+clean(venue),'LOCATION:'+clean([venue,street,city].filter(Boolean).join(', ')),
    ...(source?['URL:'+source]:[]),
    'END:VEVENT','END:VCALENDAR',''].join('\r\n');
  const url=URL.createObjectURL(new Blob([body],{type:'text/calendar'}));
  const a=document.createElement('a');
  a.href=url;a.download='Bad-Rebel-Souls-'+day+'.ics';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
}
function renderShows(shows) {
  $('#dates').innerHTML=shows.map(({day,venue,city,time,tz},i)=>
    '<article class="show"><time class="date-stamp" datetime="'+day+'" aria-label="'+dateLabel(day)+'"><strong>'+day.slice(-2)+
    '</strong><span><b>'+dateLabel(day,{month:'short'})+'</b>'+dateLabel(day,{weekday:'short'})+'</span></time>'+
    '<h3>'+escapeText(venue)+'</h3>'+
    '<p class="meta location">'+icon('pin')+escapeText(city)+'</p><p class="meta time">'+icon('clock')+timeLabel(time)+(time?' '+tz:'')+'</p>'+
    '<button class="btn small" data-show="'+i+'">Details'+icon('external')+'</button></article>').join('')||
    '<p class="empty">No public shows announced yet. Check back for new dates.</p>';
  $$('[data-show]').forEach(btn=>btn.onclick=()=>showDetails(shows[btn.dataset.show]));
}
async function refresh() {
  try {
    schedule=await request('/api/schedule');
    renderShows(schedule.shows);
  } catch(err) {
    $('#dates').innerHTML='<p class="error">'+escapeText(err.message)+'</p>';
  }
}
refresh();
window.addEventListener('pageshow',e=>{if(e.persisted)refresh()});
window.addEventListener('focus',()=>{if(!$('dialog[open]'))refresh()});
$$('.close').forEach(btn=>btn.onclick=()=>btn.closest('dialog').close());

const booking=$('#booking'), form=$('#inquiry'), fields=form.elements;
let step=1, saving=false;
function checkDate(){
  const day=fields.day.value, hint=$('#date-check');
  const invalid=!day?'':day<fields.day.min?'Please select today or a future date.':
    schedule?.unavailable.includes(day)?'Unavailable. Please choose a different date.':'';
  fields.day.setCustomValidity(invalid);
  hint.className='full '+(invalid?'error':'notice');
  hint.textContent=invalid||(day?'Open for inquiries.':'');
}
fields.day.oninput=checkDate;
for(const key of ['venue','city','name','email']){
  const input=fields[key];
  input.oninput=()=>{
    const validEmail=key!=='email'||/^[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+$/.test(input.value.trim());
    input.setCustomValidity(!input.value.trim()?'Please complete this field.':validEmail?'':'Please enter an email such as name@example.com.');
  };
}
function changeStep(n) {
  step=n;
  for(const [id,visible] of [['event-step',n===1],['contact-step',n===2]]){
    const section=$('#'+id);
    section.hidden=!visible;
    $$('input, select, textarea',section).forEach(el=>el.disabled=!visible);
  }
  $('#progress').textContent='Booking inquiry · '+n+' of 2';
  $('#step-heading').textContent=n===1?'Book the band':'Your contact details';
  $('#previous').hidden=n===1;
  $('#advance').innerHTML=(n===1?'Continue':'Submit inquiry')+icon('right');
  $('#failure').textContent='';
  if(n===2) $('#recap').textContent=[dateLabel(fields.day.value),fields.venue.value,fields.city.value].join(' · ');
  booking.scrollTop=0;
  $('#step-heading').focus({preventScroll:true});
}
async function openBooking(){
  if(saving||booking.open)return;
  menu(false);
  $('#receipt').hidden=true;
  form.hidden=false;
  booking.showModal();
  changeStep(1);
  $('#advance').disabled=true;
  try {
    schedule=await request('/api/schedule');
    const kind=fields.kind.value;
    fields.kind.innerHTML='<option value="">Choose type</option>'+schedule.kinds.map(t=>'<option>'+escapeText(t)+'</option>').join('');
    fields.kind.value=kind;
    fields.day.min=schedule.today;
    checkDate();
    $('#advance').disabled=false;
  } catch(err){
    $('#failure').textContent=err.message+' Close and reopen to retry.';
  }
}
$$('[data-book]').forEach(btn=>btn.onclick=openBooking);
$('#previous').onclick=()=>changeStep(1);
$('#done').onclick=()=>booking.close();
booking.oncancel=e=>{if(saving)e.preventDefault()};
form.onsubmit=async e=>{
  e.preventDefault();
  if(saving)return;
  if(step===1){changeStep(2);return}
  const data={};
  for(const field of $$('input,select,textarea',form)) data[field.name]=field.value.trim();
  saving=true;
  const buttons=[$('#advance'),$('#previous'),$('.close',booking)];
  buttons.forEach(b=>b.disabled=true);
  try {
    const {id}=await request('/api/inquire',data);
    $('#reference').textContent='Local inquiry · BRS-'+String(id).padStart(4,'0');
    $('#saved-event').textContent=$('#recap').textContent;
    $('#receipt').hidden=false;form.hidden=true;
    form.reset();
    $('#receipt h2').focus();
  } catch(err){
    $('#failure').textContent=err.message;
    if(err.message.includes('unavailable')){
      schedule.unavailable.push(data.day);
      checkDate();
    }
  } finally {
    buttons.forEach(b=>b.disabled=false);
    saving=false;
  }
};
