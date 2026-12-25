// Keep both pages interactive, at matching desktop widths in narrow panels.
const frames = document.querySelectorAll('iframe');
function fit(){
  for(const frame of frames){
    const {clientWidth:w,clientHeight:h}=frame.parentElement;
    const width=Math.max(960,Math.min(2104,document.documentElement.clientWidth));
    const zoom=w/width;
    frame.style.width=width+'px';
    frame.style.height=Math.ceil(h/zoom)+'px';
    frame.style.transform='scale('+zoom+')';
  }
}
fit();
new ResizeObserver(fit).observe(document.querySelector('.preview'));
