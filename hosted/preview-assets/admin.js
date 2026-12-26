const desk=$('#desk'), form=$('#record'), fields=form.elements, editor=$('#edit');
const filter=$('#filter'), search=$('#search'), order=$('#order');
let db, month, selected='', editing=null, saving=false, toastTimer;
const tone=state=>({'New':'request','In review':'request','Confirmed':'confirmed','On hold':'hold','Blocked':'blocked'}[state]||'closed');
const options=list=>list.map(s=>'<option>'+escapeText(s)+'</option>').join('');
const ref=id=>'BRS-'+String(id).padStart(4,'0');
function notify(message){
  const toast=$('.toast');
  toast.textContent=message;toast.hidden=false;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>toast.hidden=true,3000);
}
async function load(){
  try{
    const data=await request('/api/admin');
    if(!db){
      filter.innerHTML+=options(data.statuses);
      fields.kind.innerHTML=options(data.kinds);
      fields.zone.innerHTML=data.zones.map((v,i)=>'<option value="'+v+'">'+['Eastern','Central','Mountain','Arizona','Pacific','Alaska','Hawaii'][i]+'</option>').join('');
      month=data.today.slice(0,7);
    }
    db=data;
    $('#mail-pending').textContent = data.emailDeliveryDisabled
      ? 'Email delivery is disabled in this rehearsal.'
      : String(data.pendingEmails ?? 0) + ' pending email notifications';
    $('#retry-mail').hidden = data.emailDeliveryDisabled === true;
    $('#load-error').textContent='';
    desk.hidden=false;
    render();
  }catch(err){$('#load-error').textContent=err.message+' Refresh to retry.'}
}
function render(){
  const states=['New','On hold','Confirmed','Blocked'];
  $('#stats').innerHTML=states.map((s,i)=>
    '<button data-state="'+s+'" aria-pressed="'+(s===filter.value)+'">'+['New inquiries','On hold','Confirmed','Blocked dates'][i]+
    '<strong>'+db.records.filter(r=>r.status===s).length+'</strong></button>').join('');
  $$('[data-state]').forEach(button=>button.onclick=()=>{
    const status=button.dataset.state;
    selected='';search.value='';filter.value=filter.value===status?'':status;render();
  });
  calendar();
  list();
}
function list(){
  const value=search.value.trim().toLowerCase();
  const rows=db.records.filter(r=>(!selected||r.day===selected)&&(!filter.value||filter.value===r.status)&&
    [r.venue,r.city,r.name,r.email,r.phone,r.day,ref(r.id)].join(' ').toLowerCase().includes(value));
  if(order.value==='date')rows.sort((a,b)=>Number(a.day<db.today)-Number(b.day<db.today)||a.day.localeCompare(b.day));
  $('#list-label').textContent=(selected?dateLabel(selected):'Records')+' ('+rows.length+')';
  $('#clear').hidden=!selected&&!filter.value&&!value;
  $('#list').innerHTML=rows.map(r=>
    '<button class="record" data-record="'+r.id+'"><span><strong>'+dateLabel(r.day,{month:'short',day:'numeric',year:'numeric'})+
    '</strong><small>'+dateLabel(r.day,{weekday:'short'})+(r.time?' · '+timeLabel(r.time):'')+'</small></span>'+
    '<span><strong>'+escapeText(r.venue||'Unavailable')+'</strong><small>'+
    escapeText([r.city,r.name,r.listed?'Listed on site':''].filter(Boolean).join(' · ')||ref(r.id))+
    '</small></span><span class="badge '+tone(r.status)+'">'+r.status+'</span>'+icon('next')+'</button>').join('')||
    '<p class="empty">'+(selected?'No matching records on this date.':'No matching records.')+'</p>';
  $$('[data-record]').forEach(b=>b.onclick=()=>edit(db.records.find(r=>r.id===Number(b.dataset.record))));
}
function calendar(){
  $('#month').textContent=dateLabel(month+'-01',{month:'long',year:'numeric'});
  const [y,m]=month.split('-').map(Number);
  const count=new Date(y,m,0).getDate(),offset=new Date(y,m-1,1).getDay();
  let grid=['Su','Mo','Tu','We','Th','Fr','Sa'].map(s=>'<span>'+s+'</span>').join('')+'<div></div>'.repeat(offset);
  for(let i=1;i<=count;i++){
    const day=month+'-'+String(i).padStart(2,'0');
    const rows=db.records.filter(r=>r.day===day&&tone(r.status)!=='closed');
    const active=rows.find(r=>tone(r.status)!=='request')||rows[0];
    const label=dateLabel(day)+(rows.length?' · '+rows.map(r=>r.status).join(', '):'');
    grid+='<button class="'+(day===db.today?'now ':'')+(active?'mark '+tone(active.status):'')+'" data-day="'+day+'" title="'+label+
      '" aria-label="'+label+'" aria-pressed="'+(selected===day)+'">'+i+'</button>';
  }
  $('#calendar').innerHTML=grid;
  $$('[data-day]').forEach(b=>b.onclick=()=>choose(selected===b.dataset.day?'':b.dataset.day));
}
function choose(day){
  selected=day;filter.value='';search.value='';
  if(day)month=day.slice(0,7);
  render();
}
function shiftMonth(delta){
  const [y,m]=month.split('-').map(Number);
  month=new Date(Date.UTC(y,m-1+delta,1)).toISOString().slice(0,7);
  selected='';render();
}
$('#prev').onclick=()=>shiftMonth(-1);
$('#next').onclick=()=>shiftMonth(1);
$('#all').onclick=$('#clear').onclick=()=>choose('');
$('#today').onclick=()=>choose(db.today);
filter.onchange=render;search.oninput=list;order.onchange=list;

function updateVisibility(){
  const confirmed=fields.status.value==='Confirmed';
  $('#listing').hidden=!confirmed;
  if(!confirmed)fields.listed.checked=false;
  fields.source.disabled=!confirmed;
}
fields.status.onchange=updateVisibility;
function edit(row,block=false){
  if(!db)return;
  editing=row||null;
  const blocked=block||row?.status==='Blocked';
  form.reset();
  $('#edit-error').textContent=$('#remove-error').textContent='';
  $('#ref').textContent=row?ref(row.id):'Band calendar';
  $('#edit-title').textContent=blocked?(row?'Edit block':'Block a date'):(row?'Edit booking':'Add booking');
  fields.status.innerHTML=options(blocked?['Blocked']:db.statuses.filter(s=>s!=='Blocked'));
  $('#state-field').hidden=blocked;
  $('#booking-fields').hidden=blocked;
  $$('#booking-fields input,#booking-fields select,#booking-fields textarea').forEach(el=>el.disabled=blocked);
  $('#venue-field span').textContent=blocked?'Reason (optional)':'Venue or event name';
  fields.venue.required=!blocked;
  fields.day.min=row&&row.day<db.today?row.day:db.today;
  fields.day.value=(selected>=db.today?selected:db.today);
  fields.status.value=blocked?'Blocked':'On hold';
  if(row){
    for(const key of Object.keys(row)){
      const el=fields.namedItem(key);
      if(el)el.type==='checkbox'?el.checked=!!row[key]:el.value=row[key];
    }
  }
  $('#remove').hidden=!row;
  $('#remove').textContent=blocked?'Unblock':'Delete';
  $('#save').textContent=row?'Save changes':blocked?'Block date':'Save booking';
  $('#confirm').hidden=true;form.hidden=false;
  updateVisibility();
  editor.showModal();editor.scrollTop=0;
}
$('#block').onclick=()=>edit(null,true);
$('#add').onclick=()=>edit(null);
$('.close').onclick=$('#cancel').onclick=()=>{if(!saving)editor.close()};
editor.oncancel=e=>{if(saving)e.preventDefault()};
$('#remove').onclick=()=>{
  const blocked=editing.status==='Blocked';
  $('#confirm-text').textContent=blocked?'Reopen '+dateLabel(editing.day)+' to booking inquiries?':
    'Delete '+editing.venue+' on '+dateLabel(editing.day)+'? This permanently removes the booking, contact and notes.';
  $('#destroy').textContent=blocked?'Unblock date':'Delete record';
  form.hidden=true;$('#confirm').hidden=false;$('#keep').focus();
};
$('#keep').onclick=()=>{form.hidden=false;$('#confirm').hidden=true};
async function save(remove){
  if(saving)return;
  saving=true;
  const message=$(remove?'#remove-error':'#edit-error');
  message.textContent='';
  const data=editing?{id:editing.id,version:editing.version}:{};
  if(!remove){
    Object.assign(data,Object.fromEntries(new FormData(form)));
    data.listed=fields.listed.checked;
    if(fields.source.disabled&&editing)data.source=editing.source;
  }
  const controls=$$('button',editor);
  controls.forEach(el=>el.disabled=true);
  try{
    await request(remove?'/api/remove':'/api/record',data);
    editor.close();
    if(!remove){
      month=data.day.slice(0,7);
      if(selected)selected=data.day;
      filter.value=search.value='';
    }
    await load();
    notify(remove?'Record removed':data.status==='Blocked'?'Date blocked':'Booking saved');
  }catch(err){
    message.textContent=err.message;
    message.scrollIntoView({block:'center'});
  }finally{
    controls.forEach(el=>el.disabled=false);saving=false;
  }
}
form.onsubmit=e=>{e.preventDefault();save(false)};
$('#destroy').onclick=()=>save(true);
window.addEventListener('focus',()=>{if(!editor.open)load()});
window.addEventListener('pageshow',e=>{if(e.persisted)load()});
load();

$('#retry-mail').onclick = async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const result = await request('/api/retry-email', {});
    notify(result.staging ? 'Email is disabled on preview.' : result.sent + ' notifications sent.');
    await load();
  } catch (error) {
    notify(error.message);
  } finally {
    button.disabled = false;
  }
};