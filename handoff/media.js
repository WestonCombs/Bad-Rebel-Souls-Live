const heroVideo=$('#stage'), promo=$('#promo');
const pagesMediaOrigin=null;
const pagesMediaEnabled=pagesMediaOrigin && location.hostname.endsWith('.pages.dev');

function setMediaSource(video,path){
  if(pagesMediaEnabled) video.crossOrigin='anonymous';
  video.src=(pagesMediaEnabled?pagesMediaOrigin:'')+path;
}

function useLocalMedia(video,path){
  if(!pagesMediaEnabled || video.src!==pagesMediaOrigin+path) return false;
  video.removeAttribute('crossorigin');
  video.src=path;
  return true;
}

const playbackKey='brs-playback';
const playerId=globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36);
let latestClaim={time:0, player:''};
let playback;
if((heroVideo || promo) && window.BroadcastChannel){
  try{
    playback=new BroadcastChannel(playbackKey);
  }catch{
    // Some browser contexts expose BroadcastChannel but block its use.
  }
}

function announcePlayback(){
  // Keep local starts ordered even when the clock has not ticked.
  latestClaim={time:Math.max(Date.now(),latestClaim.time+1),player:playerId};
  const message=JSON.stringify(latestClaim);
  if(playback){
    try{
      playback.postMessage(message);
    }catch{
      // Storage can still reach peers if the channel fails after opening.
    }
  }
  // Send the same claim on both transports so peers with different access can agree.
  try{
    window.localStorage.setItem(playbackKey,message);
    window.localStorage.removeItem(playbackKey);
  }catch{
    // Playback still works when the browser also blocks storage.
  }
}

function onOtherPlayback(handler){
  function receive(message){
    let claim;
    try{
      claim=JSON.parse(message);
    }catch{
      return;
    }
    if(!Number.isSafeInteger(claim?.time) || typeof claim.player!=='string' ||
      claim.time<latestClaim.time ||
      (claim.time===latestClaim.time && claim.player<=latestClaim.player)) return;
    // Agree on one winner even if simultaneous claims arrive in different orders.
    latestClaim=claim;
    handler();
  }
  if(playback) playback.onmessage=({data})=>receive(data);
  window.addEventListener('storage',event=>{
    if(event.key===playbackKey && event.newValue) receive(event.newValue);
  });
}

if(heroVideo){
  const button=$('#motion');
  const sound=$('#performance-sound');
  const status=$('#performance-status');
  const silentPreview=new URLSearchParams(location.search).get('design')==='video';
  $('.performance-controls').hidden=false;
  sound.hidden=silentPreview;
  heroVideo.muted=silentPreview;
  let playRequest=0;

  function showPlayback(){
    const playing=!heroVideo.paused && !heroVideo.ended;
    const label=playing?'Pause performance':'Play performance';
    button.setAttribute('aria-label',label);
    button.innerHTML=icon(playing?'pause':'play');
    sound.setAttribute('aria-label',heroVideo.muted?'Enable performance sound':'Mute performance');
    sound.innerHTML=icon(heroVideo.muted?'muted':'volume');
  }
  function stop(){
    playRequest++;
    heroVideo.pause();
    showPlayback();
  }
  function reportError(){
    if(useLocalMedia(heroVideo,'/hero.mp4')){
      stop();
      status.textContent='Stream unavailable. Press Play to use the local video.';
      return;
    }
    status.textContent='Performance unavailable. Press Play to retry.';
    showPlayback();
  }
  function claimAudio(request){
    if(request===playRequest && !heroVideo.paused && !heroVideo.muted){
      announcePlayback();
    }
  }
  function playOnGesture(enablingSound=false){
    status.textContent='';
    const request=++playRequest;
    if(!heroVideo.hasAttribute('src')) setMediaSource(heroVideo,'/hero.mp4');
    else if(heroVideo.error) heroVideo.load();
    // Call play in the activation handler so mobile browsers can allow sound.
    heroVideo.play().then(()=>claimAudio(request)).catch(error=>{
      if(request!==playRequest) return;
      heroVideo.muted=true;
      if(error.name==='NotAllowedError'){
        status.textContent=enablingSound
          ? 'Sound was blocked. Try the sound button again.'
          : 'Playback was blocked. Press Play to try again.';
        showPlayback();
      }else if(error.name!=='AbortError'){
        reportError();
      }
    });
    showPlayback();
  }
  button.onclick=()=>{
    if(!heroVideo.paused && !heroVideo.ended) stop();
    else playOnGesture();
  };
  sound.onclick=()=>{
    playRequest++;
    status.textContent='';
    heroVideo.muted=!heroVideo.muted;
    if(!heroVideo.muted && !heroVideo.paused && !heroVideo.ended) playOnGesture(true);
    else showPlayback();
  };
  heroVideo.onplay=heroVideo.onplaying=heroVideo.onpause=heroVideo.onended=heroVideo.onvolumechange=showPlayback;
  heroVideo.onerror=reportError;
  onOtherPlayback(()=>{
    if(!silentPreview) stop();
  });
  window.addEventListener('pagehide',stop);
  $$('a[href="/watch"]').forEach(link=>link.addEventListener('click',stop));
  document.addEventListener('visibilitychange',()=>{if(document.hidden) stop()});
  showPlayback();
  if(!document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches){
    const request=++playRequest;
    setMediaSource(heroVideo,'/hero.mp4');
    heroVideo.play().then(()=>claimAudio(request)).catch(error=>{
      if(request!==playRequest) return;
      if(error.name!=='NotAllowedError' || silentPreview){
        if(error.name!=='AbortError' && heroVideo.error) reportError();
        showPlayback();
        return;
      }
      heroVideo.muted=true;
      heroVideo.play().catch(error=>{
        if(request===playRequest && error.name!=='AbortError'){
          if(heroVideo.error){
            reportError();
            return;
          }
          status.textContent='Autoplay was blocked. Press Play to start the performance.';
          showPlayback();
        }
      });
    });
  }
}

if(promo){
  const launch=$('#start-promo');
  const status=$('#view-error');
  let playRequest=0;
  let playing=false;
  let announced=false;
  function announcePromo(){
    if(promo.muted || promo.volume===0) announced=false;
    else if(playing && !promo.paused && !announced){
      announced=true;
      announcePlayback();
    }
  }
  function stop(){
    playRequest++;
    playing=announced=false;
    promo.pause();
  }
  function offerRetry(message, mediaFailed=false){
    const focusWasOnPlayer=document.activeElement===promo;
    stop();
    launch.hidden=false;
    promo.controls=false;
    status.textContent=mediaFailed && useLocalMedia(promo,'/promo.mp4')
      ? 'Stream unavailable. Press Play to use the local video.'
      : message;
    if(focusWasOnPlayer) launch.focus();
  }
  function reportMediaError(){
    if(promo.error?.code===1) offerRetry('Playback was interrupted. Press Play to try again.');
    else offerRetry('Playback couldn’t continue. Press Play to try again.',
      [2,3,4].includes(promo.error?.code));
  }
  onOtherPlayback(stop);
  launch.onclick=()=>{
    launch.hidden=true;
    promo.controls=true;
    promo.muted=false;
    if(!promo.hasAttribute('src'))setMediaSource(promo,'/promo.mp4');
    else if(promo.error)promo.load();
    const request=++playRequest;
    promo.play().catch(error=>{
      if(request!==playRequest) return;
      if(error.name==='NotAllowedError'){
        offerRetry('Playback was blocked by your browser. Press Play to try again.');
      }else if(error.name==='AbortError'){
        offerRetry('Playback was interrupted. Press Play to try again.');
      }else{
        reportMediaError();
      }
    });
    promo.focus();
  };
  promo.onplaying=()=>{
    playing=true;
    status.textContent='';
    launch.hidden=true;
    announcePromo();
  };
  promo.onpause=()=>{playing=announced=false};
  promo.onwaiting=()=>{playing=false};
  promo.onvolumechange=announcePromo;
  promo.onerror=reportMediaError;
  window.addEventListener('pagehide',stop);
}
