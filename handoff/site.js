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
let acceptingInquiries=false;
let scheduleRevision=0;
function setAvailability(on){
  acceptingInquiries=on;
  $$('[data-book]').forEach(button=>{
    button.disabled=!on;
    if(!button.dataset.openText) button.dataset.openText=button.innerHTML;
    button.innerHTML=on?button.dataset.openText:'Booking unavailable';
  });
  $('#advance').disabled=!on||saving;
  const closed='Booking is unavailable. Please check back later.';
  if(!on&&booking.open&&!form.hidden) $('#failure').textContent=closed;
  if(on&&$('#failure').textContent===closed) $('#failure').textContent='';
}
async function refresh() {
  const revision=++scheduleRevision;
  try {
    const next=await request('/api/schedule');
    if(revision!==scheduleRevision)return;
    schedule=next;
    setAvailability(schedule.acceptingInquiries===true);
    renderShows(schedule.shows);
  } catch(err) {
    if(revision!==scheduleRevision)return;
    setAvailability(false);
    $('#dates').innerHTML='<p class="error">'+escapeText(err.message)+'</p>';
  }
}
$$('.close').forEach(btn=>btn.onclick=()=>btn.closest('dialog').close());

const booking=$('#booking'), form=$('#inquiry'), fields=form.elements;
let step=1, saving=false, simulatedBooking=false, localInquiryOverview=false;
let inquiryAttempt;
const bookingNote=$('.sheet-actions .helper',form);
const originalBookingNote=bookingNote.textContent;
const bookingInbox='badrebelsouls@yahoo.com';
function checkDate(){
  const day=fields.day.value, hint=$('#date-check');
  const invalid=!day?'':day<fields.day.min?'Please select today or a future date.':
    schedule?.unavailable.includes(day)?'Unavailable. Please choose a different date.':'';
  fields.day.setCustomValidity(invalid);
  hint.className='full '+(invalid?'error':'notice');
  hint.textContent=invalid||(day?(simulatedBooking?'Available in the sample calendar.':'Open for inquiries.'):'');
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
    $$('input, select, textarea',section).forEach(el=>{
      el.disabled=!visible||(!(simulatedBooking||localInquiryOverview)&&Boolean(el.closest('[data-preview-field]')));
    });
  }
  $('#progress').textContent='Booking inquiry · '+n+' of 2';
  $('#step-heading').textContent=n===1?'Book the band':'Your contact details';
  $('#previous').hidden=n===1;
  $('#advance').innerHTML=(n===1?'Continue':simulatedBooking?'Simulate inquiry':'Submit inquiry')+icon('right');
  $('#failure').textContent='';
  if(n===2) $('#recap').textContent=[dateLabel(fields.day.value),fields.venue.value,fields.city.value].join(' · ');
  booking.scrollTop=0;
  $('#step-heading').focus({preventScroll:true});
}
async function openBooking(){
  if(saving||booking.open)return;
  await refresh();
  if(!acceptingInquiries||booking.open)return;
  menu(false);
  $('#receipt').hidden=true;
  $('#booking-confirmation').hidden=true;
  $('#email-preview').hidden=true;
  form.hidden=false;
  booking.showModal();
  changeStep(1);
  $('#advance').disabled=true;
  try {
    simulatedBooking=schedule.simulatedBooking===true;
    localInquiryOverview=schedule.localInquiryOverview===true;
    const expandedInquiry=simulatedBooking||localInquiryOverview;
    bookingNote.textContent=simulatedBooking?'Simulated booking preview. Use sample details. Nothing is saved or sent.':originalBookingNote;
    for(const label of $$('[data-preview-field]',form)){
      label.hidden=!expandedInquiry;
      const field=$('input,select',label);
      field.disabled=!expandedInquiry;
      field.required=expandedInquiry;
    }
    fields.time.required=fields.phone.required=expandedInquiry;
    if(expandedInquiry) fields.phone.pattern='.*\\S.*';
    else fields.phone.removeAttribute('pattern');
    $('#time-optional').hidden=$('#phone-optional').hidden=expandedInquiry;
    $('#venue-label').textContent=expandedInquiry?'Venue':'Venue or event name';
    const kind=fields.kind.value;
    fields.kind.innerHTML='<option value="">Choose type</option>'+schedule.kinds.map(t=>'<option>'+escapeText(t)+'</option>').join('');
    fields.kind.value=kind;
    fields.day.min=schedule.today;
    checkDate();
    $('#advance').disabled=!acceptingInquiries;
  } catch(err){
    $('#failure').textContent=err.message+' Close and reopen to retry.';
  }
}
$$('[data-book]').forEach(btn=>btn.onclick=openBooking);
setAvailability(false);
window.addEventListener('focus',refresh);
window.addEventListener('pageshow',e=>{if(e.persisted)refresh()});
setInterval(()=>{if(!document.hidden)refresh()},3000);
if(new URLSearchParams(window.location.search).has('booking'))openBooking();
else refresh();
$('#previous').onclick=()=>changeStep(1);
$('#done').onclick=()=>{
  const confirmation=$('#booking-confirmation');
  const heading=$('h2',confirmation);
  heading.textContent=simulatedBooking?'Simulation complete':'Inquiry saved';
  $('.helper',confirmation).textContent=simulatedBooking
    ? 'Nothing was sent or saved. No date was reserved.'
    : 'Synthetic record saved in the disposable database. No real inquiry, message, signature, agreement or public show was created.';
  $('#receipt').hidden=true;
  confirmation.hidden=false;
  booking.scrollTop=0;
  heading.focus();
};
$('#close-confirmation').onclick=()=>booking.close();
booking.oncancel=e=>{if(saving)e.preventDefault()};
function showBookingReceipt(reference){
  $('#reference').textContent=reference;
  $('#saved-event').textContent=$('#recap').textContent;
  $('#receipt').hidden=false;form.hidden=true;
  form.reset();
  $('#receipt h2').focus();
}
function showEmailPreview(){
  const value=key=>fields[key].value.trim();
  const overview=[
    ['To',bookingInbox],
    ['Subject','New Bad Rebel Souls booking inquiry'],
    ['Event',value('eventName')],
    ['Event type',value('kind')],
    ['Date',dateLabel(value('day'))],
    ['Venue',value('venue')],
    ['City and state',value('city')],
    ['Start time (venue local)',timeLabel(value('time'))],
    ['Set length',value('setLength')],
    ['PA and lights provided',value('paAndLights')],
    ['Requester',value('name')],
    ['Phone',value('phone')],
    ['Contact email',value('email')],
    ['Budget',value('budget')],
    ['Event details',value('details')],
  ];
  const rows=overview.filter(([,detail])=>detail).map(([label,detail])=>{
    const row=document.createElement('div');
    const name=document.createElement('strong');
    name.textContent=label+':';
    row.append(name,' '+detail);
    return row;
  });
  $('.booking-email').replaceChildren(...rows);
  $('#email-preview').hidden=false;
}
form.onsubmit=async e=>{
  e.preventDefault();
  if(saving||!acceptingInquiries)return;
  if(step===1){changeStep(2);return}
  if(simulatedBooking){
    $('#receipt h2').textContent='Inquiry simulated';
    $('#receipt .helper').textContent='Nothing was saved or sent. No date was reserved.';
    showEmailPreview();
    showBookingReceipt('Local preview');
    return;
  }
  const data={};
  for(const field of $$('input,select,textarea',form)){
    if(localInquiryOverview||!field.closest('[data-preview-field]')) data[field.name]=field.value.trim();
  }
  saving=true;
  const buttons=[$('#advance'),$('#previous'),$('.close',booking)];
  buttons.forEach(b=>b.disabled=true);
  try {
    if(localInquiryOverview){
      const payload=JSON.stringify(data);
      if(inquiryAttempt?.payload!==payload) inquiryAttempt={payload,id:crypto.randomUUID()};
      data.requestId=inquiryAttempt.id;
    }
    const {id}=await request('/api/inquire',data);
    inquiryAttempt=undefined;
    showBookingReceipt('Local inquiry · BRS-'+String(id).padStart(4,'0'));
  } catch(err){
    $('#failure').textContent=err.message;
    if(err.message.startsWith('Booking is unavailable.')){
      setAvailability(false);
    }else if(err.message.includes('unavailable')){
      schedule.unavailable.push(data.day);
      checkDate();
    }
  } finally {
    buttons.forEach(b=>b.disabled=false);
    saving=false;
    $('#advance').disabled=!acceptingInquiries;
  }
};
