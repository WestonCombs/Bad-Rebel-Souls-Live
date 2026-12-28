const $ = (q, root = document) => root.querySelector(q);
const $$ = (q, root = document) => Array.from(root.querySelectorAll(q));
const escapeText = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[c]);
const icons = {
  play:'<path fill="currentColor" stroke="none" d="M6 3v18l15-9Z"/>',
  pause:'<path fill="currentColor" stroke="none" d="M5 4h5v16H5zM14 4h5v16h-5z"/>',
  volume:'<path d="M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  muted:'<path d="M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6"/>',
  lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3M12 15v2"/>',
  right:'<path d="M4 12h16m-7-7 7 7-7 7"/>',
  left:'<path d="M20 12H4m7-7-7 7 7 7"/>',
  down:'<path d="M12 4v16m-7-7 7 7 7-7"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18M7 14h1m4 0h1m4 0h.1M7 17h1m4 0h1"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6.8v5.5l3.5 2"/>',
  pin:'<path d="M12 22s7.3-7.7 7.3-13a7.3 7.3 0 1 0-14.6 0C4.7 14.3 12 22 12 22Z"/><circle cx="12" cy="9" r="2.6"/>',
  external:'<path d="M5 19 19 5M6 5h13v13"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  bolt:'<path fill="currentColor" stroke="none" d="M12 1H22l-9 9h6L3 24l6-11H3Z"/>',
  menu:'<path d="M3 5h18M3 12h18M3 19h18"/>',
  fb:'<path fill="currentColor" stroke="none" d="M22.9 12a10.9 10.9 0 1 0-12.6 10.77v-7.61H7.54V12h2.76V9.6c0-2.73 1.63-4.24 4.12-4.24 1.2 0 2.45.22 2.45.22v2.68h-1.38c-1.36 0-1.79.85-1.79 1.71V12h3.04l-.49 3.16H13.7v7.61A10.9 10.9 0 0 0 22.9 12Z"/>',
  check:'<path d="m5 12 4 4L20 5"/>',
  plus:'<path d="M12 4v16M4 12h16"/>',
  prev:'<path d="m15 6-6 6 6 6"/>',
  next:'<path d="m9 6 6 6-6 6"/>',
  search:'<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
  inbox:'<path d="M3 13 6 4h12l3 9v6H3v-6h5l1 2h6l1-2h5"/>'
};
const icon = name => '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+icons[name]+'</svg>';
$$('[data-icon]').forEach(node => node.outerHTML = icon(node.dataset.icon));

const nav = $('.bar #nav');
const toggle = $('.bar .toggle[aria-controls="nav"]');
function menu(open) {
  nav.classList.toggle('open',open);
  toggle.setAttribute('aria-expanded',String(open));
  toggle.innerHTML=icon(open?'close':'menu');
}
if(nav && toggle){
  toggle.onclick=()=>menu(!nav.classList.contains('open'));
  nav.onclick=()=>menu(false);
  document.addEventListener('keydown',e=>{if(e.key==='Escape')menu(false)});
}

function dateLabel(day, opts = {weekday:'short',month:'short',day:'numeric',year:'numeric'}) {
  return new Date(day+'T12:00:00').toLocaleDateString('en-US',opts);
}
function timeLabel(t) {
  return t ? new Date('2000-01-01T'+t).toLocaleTimeString('en-US',{hour:'numeric', minute:'2-digit'}) : 'Time TBD';
}
async function request(path, data) {
  let res;
  try {
    res = await fetch(path, data ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)} : {});
  } catch {
    throw new Error('Cannot reach the local server. Check that it’s running and try again.');
  }
  const result = await res.json().catch(()=>({}));
  if(!res.ok) throw new Error(result.error || 'Couldn’t load booking data. Please try again.');
  return result;
}
