// The hero is silent and optional. No video bytes are needed for reduced motion.
const heroVideo=$('#stage'), promo=$('#promo');
if(heroVideo){
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const button=$('#motion');
  function label(playing){
    const text=playing?'Pause background video':'Play background video';
    button.innerHTML=icon(playing?'pause':'play');
    button.setAttribute('aria-label',text);
    button.title=text;
  }
  function still(){
    heroVideo.pause();
    heroVideo.removeAttribute('src');
    heroVideo.load();
    label(false);
  }
  function play(){
    heroVideo.muted=true;
    if(!heroVideo.hasAttribute('src'))heroVideo.src='/hero.mp4';
    heroVideo.play().catch(()=>label(false));
  }
  heroVideo.onplaying=()=>label(true);
  heroVideo.onpause=()=>label(false);
  heroVideo.onerror=()=>{button.hidden=true;heroVideo.hidden=true};
  button.onclick=()=>heroVideo.paused?play():heroVideo.pause();
  const applyMotion=()=>motion.matches?still():play();
  motion.addEventListener('change',applyMotion);
  applyMotion();
}

// Keep sound local to one player, even when Watch is opened in another tab.
const music=$('.music');
if(music && new URLSearchParams(location.search).get('design')==='video') music.remove();
const song=$('#song');
const playback=(song || promo) && window.BroadcastChannel
  ? new BroadcastChannel('brs-playback') : null;

if(song){
  const toggleSong=$('#music-toggle'), mute=$('#music-mute');
  const volume=$('#music-volume'), status=$('#music-status');
  let pendingVisit=true;
  music.hidden=false;
  song.src='/MO.mp3';

  function showPlayback(){
    const stopped=song.paused;
    toggleSong.toggleAttribute('data-ready',stopped);
    toggleSong.innerHTML=icon(stopped?'play':'pause')+(stopped?'Play music':'Pause music');
  }
  function showVolume(){
    const silent=song.muted || song.volume===0;
    mute.innerHTML=icon(silent?'muted':'volume');
    mute.title=silent?'Unmute music':'Mute music';
    mute.setAttribute('aria-label',mute.title);
    volume.value=String(Math.round(song.volume*100));
    volume.setAttribute('aria-valuetext',volume.value+'%');
  }
  function setVolume(){
    const requested=Number(volume.value)/100;
    song.volume=requested;
    song.muted=requested===0;
    showVolume();
    if(song.volume!==requested && requested>0) status.textContent='Use your device volume buttons.';
  }
  function startMusic(){
    pendingVisit=false;
    status.textContent='';
    if(song.error) song.load();
    song.play().catch(error=>{
      showPlayback();
      // Policy blocks leave a visible Play music button. Never retry on unrelated clicks.
      if(!['NotAllowedError','AbortError'].includes(error.name))
        status.textContent='Music unavailable. Press Play music to retry.';
    });
  }
  function stopMusic(){
    pendingVisit=false;
    song.pause();
    showPlayback();
  }
  song.onplay=()=>{playback?.postMessage('song');showPlayback()};
  song.onpause=showPlayback;
  song.onvolumechange=showVolume;
  toggleSong.onclick=()=>song.paused?startMusic():stopMusic();
  volume.oninput=setVolume;
  mute.onclick=()=>{
    if(!song.volume) volume.value=volume.defaultValue;
    if(!song.volume || song.muted) setVolume();
    else song.muted=true;
  };
  if(playback) playback.onmessage=({data})=>{
    if(data==='promo' || (data==='song' && !song.paused)) stopMusic();
  };
  window.addEventListener('pagehide',stopMusic);
  $$('a[href="/watch"]').forEach(link=>link.addEventListener('click',stopMusic));
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden) stopMusic();
    else if(pendingVisit) startMusic();
  });
  setVolume();
  showPlayback();
  if(!document.hidden) startMusic();
}
if(promo){
  const launch=$('#start-promo');
  const stopBackground=()=>playback?.postMessage('promo');
  if(playback) playback.onmessage=({data})=>{
    if(data==='song' && !promo.paused) stopBackground();
  };
  promo.onplay=stopBackground;
  launch.onclick=()=>{
    stopBackground();
    launch.hidden=true;
    promo.controls=true;
    promo.muted=false;
    if(!promo.hasAttribute('src'))promo.src='/promo.mp4';
    promo.play().catch(()=>{
      launch.hidden=false;
      $('#view-error').textContent='Playback didn’t start. Check the local video and try again.';
    });
    promo.focus();
  };
  promo.onplaying=()=>{$('#view-error').textContent='';launch.hidden=true};
  window.addEventListener('pagehide',()=>promo.pause());
}
