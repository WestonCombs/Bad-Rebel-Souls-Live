const heroVideo=$('#stage'), promo=$('#promo');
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
  const audio=$('#performance-audio');
  const prompt=$('#performance-prompt');
  const listen=$('#listen-only');
  const keepVideo=$('#keep-video');
  const heroSource=silentPreview?'/hero.mp4':'/mo.mp4?v=1080p';
  if(silentPreview){
    heroVideo.poster='/hero-poster.jpg';
    heroVideo.parentElement.classList.add('performance--preview');
  }
  let media=heroVideo;
  let bufferTimer;
  let declined=false;

  function clearBufferPrompt(){
    clearTimeout(bufferTimer);
    bufferTimer=undefined;
    if(prompt.contains(document.activeElement)) button.focus();
    prompt.hidden=true;
  }
  function watchBuffering(){
    if(silentPreview || media!==heroVideo || declined || heroVideo.paused ||
      bufferTimer!==undefined || !prompt.hidden) return;
    bufferTimer=setTimeout(()=>{
      bufferTimer=undefined;
      if(!heroVideo.paused && !document.hidden && heroVideo.readyState<3) prompt.hidden=false;
    },5000);
  }
  listen.onclick=()=>{
    const offset=heroVideo.currentTime;
    media=audio;
    heroVideo.pause();
    heroVideo.removeAttribute('src');
    heroVideo.load();
    button.setAttribute('aria-controls',audio.id);
    sound.setAttribute('aria-controls',audio.id);
    clearBufferPrompt();
    audio.src='/mo-audio.m4a';
    audio.currentTime=offset;
    playOnGesture();
  };
  keepVideo.onclick=()=>{
    declined=true;
    clearBufferPrompt();
  };
  $('.performance-controls').hidden=false;
  sound.hidden=silentPreview;
  heroVideo.muted=silentPreview;
  let playRequest=0;

  function showPlayback(){
    const playing=!media.paused && !media.ended;
    const label=playing?'Pause performance':'Play performance';
    button.setAttribute('aria-label',label);
    button.innerHTML=icon(playing?'pause':'play');
    sound.setAttribute('aria-label',media.muted?'Enable performance sound':'Mute performance');
    sound.innerHTML=icon(media.muted?'muted':'volume');
  }
  function stop(){
    playRequest++;
    clearBufferPrompt();
    media.pause();
    showPlayback();
  }
  function reportError(){
    clearBufferPrompt();
    status.textContent='Performance unavailable. Press Play to retry.';
    showPlayback();
  }
  function claimAudio(request){
    if(request===playRequest && !media.paused && !media.muted){
      announcePlayback();
    }
  }
  function loadMedia(){
    media.src=media===audio?'/mo-audio.m4a':heroSource;
  }
  function playOnGesture(enablingSound=false){
    status.textContent='';
    const request=++playRequest;
    if(!media.hasAttribute('src')) loadMedia();
    else if(media.error) loadMedia();
    // Call play in the activation handler so mobile browsers can allow sound.
    media.play().then(()=>claimAudio(request)).catch(error=>{
      if(request!==playRequest) return;
      clearBufferPrompt();
      media.muted=true;
      if(error.name==='NotAllowedError'){
        status.textContent=enablingSound
          ? 'Sound was blocked. Try the sound button again.'
          : 'Playback was blocked. Press Play to try again.';
        showPlayback();
      }else if(error.name!=='AbortError'){
        reportError();
      }
    });
    watchBuffering();
    showPlayback();
  }
  button.onclick=()=>{
    if(!media.paused && !media.ended) stop();
    else playOnGesture();
  };
  sound.onclick=()=>{
    playRequest++;
    status.textContent='';
    media.muted=!media.muted;
    if(!media.muted && !media.paused && !media.ended) playOnGesture(true);
    else showPlayback();
  };
  for(const player of [heroVideo,audio]){
    player.onplay=player.onpause=player.onended=player.onvolumechange=()=>{
      if(player===media) showPlayback();
    };
    player.onerror=()=>{if(player===media) reportError()};
  }
  heroVideo.onwaiting=watchBuffering;
  heroVideo.onplaying=clearBufferPrompt;
  heroVideo.onplay=()=>{showPlayback();watchBuffering()};
  onOtherPlayback(()=>{
    if(!silentPreview) stop();
  });
  document.addEventListener('brs:gallery-open',stop);
  window.addEventListener('pagehide',stop);
  $$('a[href="/watch"], a[href="/watch.html"]').forEach(link=>link.addEventListener('click',stop));
  document.addEventListener('visibilitychange',()=>{if(document.hidden) stop()});
  showPlayback();
  if(!document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches){
    const request=++playRequest;
    loadMedia();
    media.play().then(()=>claimAudio(request)).catch(error=>{
      if(request!==playRequest) return;
      if(error.name!=='NotAllowedError' || silentPreview){
        if(error.name!=='AbortError' && media.error) reportError();
        else if(error.name==='NotAllowedError'){
          clearBufferPrompt();
          status.textContent='Autoplay was blocked. Press Play to start the performance.';
        }
        showPlayback();
        return;
      }
      clearBufferPrompt();
      media.muted=true;
      media.play().catch(error=>{
        if(request===playRequest && error.name!=='AbortError'){
          if(media.error){
            reportError();
            return;
          }
          clearBufferPrompt();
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
  function offerRetry(message){
    const focusWasOnPlayer=document.activeElement===promo;
    stop();
    launch.hidden=false;
    promo.controls=false;
    status.textContent=message;
    if(focusWasOnPlayer) launch.focus();
  }
  function reportMediaError(){
    if(promo.error?.code===1) offerRetry('Playback was interrupted. Press Play to try again.');
    else offerRetry('Playback couldn’t continue. Press Play to try again.');
  }
  onOtherPlayback(stop);
  document.addEventListener('brs:gallery-open',stop);
  launch.onclick=()=>{
    launch.hidden=true;
    promo.controls=true;
    promo.muted=false;
    if(!promo.hasAttribute('src'))promo.src='/promo.mp4';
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
