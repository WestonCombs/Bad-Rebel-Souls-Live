const desk=$('#desk'), form=$('#record'), fields=form.elements, editor=$('#edit');

const filter=$('#filter'), search=$('#search'), order=$('#order');

let db, month, selected='', editing=null, saving=false, toastTimer;

const configuration=location.pathname==='/admin/configuration';

const tone=state=>({'New':'request','In review':'request','Confirmed':'confirmed','Booked':'confirmed','On hold':'hold','Blocked':'blocked'}[state]||'closed');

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

    if(configuration){

      const config=$('#intake-config');

      config.elements.accepting.checked=data.acceptingInquiries===true;

      config.elements.accepting.disabled=false;

      $('button',config).disabled=false;

      $('#intake-state').textContent=data.acceptingInquiries===true?'Booking is enabled.':'Booking is unavailable.';

      $('#load-error').textContent='';

      return;

    }

    if(!db){

      filter.innerHTML+=options(data.statuses);

      fields.kind.innerHTML=options(data.kinds);

      fields.zone.innerHTML=data.zones.map((v,i)=>'<option value="'+v+'">'+['Eastern','Central','Mountain','Arizona','Pacific','Alaska','Hawaii'][i]+'</option>').join('');

      month=data.today.slice(0,7);

    }

    db=data;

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

  const confirmed=fields.status.value==='Confirmed'&&!editing?.isInquiry;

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

  $('#workflow-error').textContent='';

  $('#ref').textContent=row?ref(row.id):'Band calendar';

  const protectedHistory=Boolean(row?.bandSigned||row?.requesterSigned||row?.status==='Booked');
  $('#edit-title').textContent=protectedHistory
    ? 'Booking details (read-only)'
    : blocked?(row?'Edit block':'Block a date'):(row?'Edit booking':'Add booking');

  const inquiryDetails=$('#inquiry-details');

  inquiryDetails.textContent=[

    row?.eventName && 'Event: '+row.eventName,

    row?.setLength && 'Set length: '+row.setLength,

    row?.paAndLights && 'PA and lights provided: '+row.paAndLights,

  ].filter(Boolean).join(' · ');

  inquiryDetails.hidden=!inquiryDetails.textContent;

  const statusOptions=db.statuses.filter(s=>s!=='Blocked'&&s!=='Booked'&&

    (!row?.isInquiry||s!=='Confirmed'||row.status==='Confirmed'));

  fields.status.innerHTML=options(blocked?['Blocked']:statusOptions);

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

  const hasContract=row?.bandSigned!=null;

  $('#demo-contract').hidden=!hasContract;

  if(hasContract){

    $('#contract-event').textContent=[row.eventName||row.kind,dateLabel(row.day),row.venue,row.city,

      row.time?timeLabel(row.time)+' venue local':'[Start time unspecified]'].join(' · ');

    $('#contract-performance').textContent=(row.setLength?'Requested set length: '+row.setLength+' · ':'')+'[Performance arrangements unspecified]';

    $('#contract-technical').textContent=(row.paAndLights?'Requested PA/lights response: '+row.paAndLights+' · ':'')+'[Technical arrangements unspecified]';

    $('#demo-band-marker').textContent=row.bandSigned?'Simulated marker recorded':'[Awaiting simulated band marker]';

    $('#demo-requester-marker').textContent=row.requesterSigned?'Simulated marker recorded':'[Awaiting simulated requester marker]';

    $('#contract-signatures').textContent=row.status+' · Band: '+(row.bandSigned?'Simulated signature recorded':'Waiting')+

      ' · Requester: '+(row.requesterSigned?'Simulated signature recorded':'Waiting');

    for(const party of ['band','requester']){

      const link=$('#'+party+'-signing-link');

      const url='/demo-sign/'+party+'/'+row[party+'Invite'];

      link.href=new URL(url,db.signingOrigin||location.origin).href;

      const to=party==='band'?'badrebelsouls@yahoo.com':row.email;

      $('#'+party+'-email').textContent=[

        'DEMO PREVIEW ONLY · NOT SENT',

        'To: '+to,

        'Subject: Mock signing invitation · '+ref(row.id),

        '',

        'DUMMY / NOT A REAL AGREEMENT',

        'Review the synthetic performance outline and record your '+party+' demo marker.',

        'This is a test. No real signature, agreement or booking will be created.',

        '',

        link.href,

      ].join('\n');

    }



  }

  $('#confirm-inquiry').hidden=!row?.isInquiry||!['New','In review','On hold'].includes(row.status);

  $('#contract-history-note').hidden=!protectedHistory;
  $('#confirm').hidden=true;form.hidden=protectedHistory;

  updateVisibility();

  if(!editor.open)editor.showModal();

  editor.scrollTop=0;

}

async function workflow(route, party){

  if(saving)return;

  saving=true;

  const id=editing.id;

  $('#workflow-error').textContent='';

  try{

    await request(route,{id,version:editing.version,...(party?{party}:{})});

    await load();

    const updated=db.records.find(row=>row.id===id);

    if(updated)edit(updated);

  }catch(err){$('#workflow-error').textContent=err.message}

  finally{saving=false}

}

$('#confirm-inquiry').onclick=()=>workflow('/api/confirm-inquiry');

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

$('#intake-config').onsubmit=async event=>{

  event.preventDefault();

  const config=event.currentTarget;

  const button=$('button',config);

  button.disabled=true;

  $('#load-error').textContent='';

  try{

    await request('/api/configuration',{acceptingInquiries:config.elements.accepting.checked});

    await load();

  }catch(err){

    $('#load-error').textContent=err.message;

    $('#intake-state').textContent='Booking configuration could not be verified. Reload to retry.';

    config.elements.accepting.disabled=true;

  }

};

$('#configuration').hidden=!configuration;

$('#booking-title').hidden=configuration;

window.addEventListener('focus',()=>{if(!configuration&&!editor.open)load()});

window.addEventListener('pageshow',e=>{if(e.persisted)load()});

load();
