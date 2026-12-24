const frame=document.querySelector('iframe');
function resizePhone(){
  const outer=frame.parentElement;
  const inPhone=window.innerWidth<=420;
  const width=inPhone?window.innerWidth:390;
  const height=inPhone?window.innerHeight-90:844;
  const zoom=inPhone?1:Math.min(1,(window.innerHeight-130)/844);
  frame.style.width=width+'px';
  frame.style.height=height+'px';
  frame.style.transform='scale('+zoom+')';
  outer.style.width=width*zoom+'px';
  outer.style.height=height*zoom+'px';
}
resizePhone();
window.addEventListener('resize',resizePhone);
