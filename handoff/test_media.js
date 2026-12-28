const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {readFileSync} = require('node:fs');

const script = readFileSync('media.js','utf8');

function page({watch=false, search='', autoplay='allowed', reduced=false, channels,
  storagePeers, rejectGesture=false, failSend=false, playerId, deliveries, hostname='',
  pagesSeeking=false}={}){
  const handlers={};
  function deliver(callback){
    if(deliveries) deliveries.push(callback);
    else callback();
  }
  let activated=false;
  const video={
    paused:true, currentTime:0, controls:false, muted:false, volume:1,
    hasAttribute(key){return key in this},
    removeAttribute(key){if(key==='crossorigin') delete this.crossOrigin},
    focus(){document.activeElement=this},
    load(){this.error=null;this.reloaded=true},
    pause(){this.paused=true;this.onpause?.()},
    play(){
      if(this.rejectOnce){
        const name=this.rejectOnce;
        delete this.rejectOnce;
        return Promise.reject({name});
      }
      if(activated && rejectGesture || !activated && (autoplay==='blocked' || autoplay==='muted' && !this.muted)){
        return Promise.reject({name:'NotAllowedError'});
      }
      const wasPaused=this.paused;
      this.paused=false;
      if(wasPaused) this.onplay?.();
      this.onplaying?.();
      return Promise.resolve();
    }
  };
  const button={setAttribute(key,value){this[key]=value},focus(){document.activeElement=this}};
  const sound={setAttribute(key,value){this[key]=value}};
  const status={};
  const nodes=watch
    ? {'#promo':video,'#start-promo':button,'#view-error':status}
    : {'#stage':video,'#motion':button,'#performance-sound':sound,'#performance-status':status,'.performance-controls':{hidden:true}};
  const document={hidden:false,addEventListener(key, handler){handlers[key]=handler}};
  const BroadcastChannel=channels && class {
    constructor(){channels.push(this)}
    postMessage(data){
      if(failSend) throw Error('Channel closed');
      for(const other of channels) if(other!==this) deliver(()=>other.onmessage?.({data}));
    }
  };
  storagePeers?.push(handlers);
  const localStorage=storagePeers ? {
    setItem(key,newValue){
      for(const peer of storagePeers) if(peer!==handlers) deliver(()=>peer.storage?.({key,newValue}));
    },
    removeItem(){}
  } : {setItem(){throw Error('Storage unavailable')}};
  const playerScript=pagesSeeking
    ? script.replace('const pagesMediaOrigin=null;', "const pagesMediaOrigin='https://badrebelsouls.com';")
    : script;
  vm.runInNewContext(playerScript,{
    $:key=>nodes[key], $$:()=>[], icon:name=>'<svg data-icon="'+name+'"></svg>', document, location:{search,hostname}, URLSearchParams,
    BroadcastChannel, matchMedia:()=>({matches:reduced}),
    ...(playerId ? {crypto:{randomUUID:()=>playerId},Date:{now:()=>1000}} : {}),
    window:{BroadcastChannel,localStorage,addEventListener(key,handler){handlers[key]=handler}}
  });
  return {video, button, sound, status, handlers, document,
    click(control=button){activated=true;control.onclick()}};
}

test('one control starts the paired performance and pauses and resumes at the same position',()=>{
  const {video,button}=page();
  assert.equal(video.src,'/hero.mp4');
  assert.equal(video.paused,false);
  assert.equal(video.muted,false);
  assert.equal(button['aria-label'],'Pause performance');
  assert.equal(button.innerHTML,'<svg data-icon="pause"></svg>');
  video.currentTime=12;
  button.onclick();
  assert.equal(video.paused,true);
  assert.equal(video.currentTime,12);
  assert.equal(button['aria-label'],'Play performance');
  button.onclick();
  assert.equal(video.currentTime,12);
  assert.equal(video.paused,false);
});

test('muted autoplay shows Pause, and a separate gesture enables sound in place',async()=>{
  const {video,button,sound,click}=page({autoplay:'muted'});
  await new Promise(setImmediate);
  assert.equal(video.muted,true);
  assert.equal(video.paused,false);
  assert.equal(button['aria-label'],'Pause performance');
  assert.equal(button.innerHTML,'<svg data-icon="pause"></svg>');
  assert.equal(sound['aria-label'],'Enable performance sound');
  video.currentTime=5;
  click();
  assert.equal(video.paused,true);
  assert.equal(button['aria-label'],'Play performance');
  assert.equal(button.innerHTML,'<svg data-icon="play"></svg>');
  click();
  assert.equal(video.paused,false);
  assert.equal(video.muted,true);
  click(sound);
  assert.equal(video.muted,false);
  assert.equal(video.currentTime,5);
  assert.equal(button['aria-label'],'Pause performance');
  assert.equal(sound['aria-label'],'Mute performance');
});

test('when both autoplay attempts are blocked, a gesture recovers playback',async()=>{
  const {video,button,sound,status,click}=page({autoplay:'blocked'});
  await new Promise(setImmediate);
  assert.equal(video.paused,true);
  assert.equal(button['aria-label'],'Play performance');
  assert.match(status.textContent,/Autoplay was blocked/);
  click();
  assert.equal(video.paused,false);
  assert.equal(video.muted,true);
  click(sound);
  assert.equal(video.muted,false);
});

test('leaving during autoplay rejection prevents the muted retry',async()=>{
  const {video,handlers}=page({autoplay:'muted'});
  handlers.pagehide();
  await new Promise(setImmediate);
  assert.equal(video.paused,true);
});

test('the comparison remains silent and a hidden page pauses the single player',()=>{
  const {video,button,sound,handlers,document}=page({search:'?design=video'});
  assert.equal(video.muted,true);
  assert.equal(sound.hidden,true);
  document.hidden=true;
  handlers.visibilitychange();
  document.hidden=false;
  handlers.visibilitychange();
  assert.equal(video.paused,true);
  assert.equal(button['aria-label'],'Play performance');
});

test('reduced motion starts on the poster and still permits playback with sound',()=>{
  const {video,button}=page({reduced:true});
  assert.equal(video.src,undefined);
  assert.equal(video.paused,true);
  button.onclick();
  assert.equal(video.paused,false);
  assert.equal(video.muted,false);
});

test('starting either successful player pauses the other across tabs',async()=>{
  const channels=[];
  const home=page({channels}), watch=page({watch:true,channels});
  await new Promise(setImmediate);
  watch.button.onclick();
  assert.equal(watch.video.src,'/promo.mp4');
  assert.equal(watch.video.controls,true);
  assert.equal(watch.video.muted,false);
  assert.equal(home.video.paused,true);
  home.button.onclick();
  await new Promise(setImmediate);
  assert.equal(home.video.paused,false);
  assert.equal(watch.video.paused,true);
});

test('storage events coordinate both directions without BroadcastChannel',async()=>{
  const storagePeers=[];
  const home=page({storagePeers}), watch=page({watch:true,storagePeers});
  await new Promise(setImmediate);
  watch.click();
  assert.equal(home.video.paused,true);
  home.click();
  await new Promise(setImmediate);
  assert.equal(watch.video.paused,true);
});

test('a send failure reaches peers that still have an open BroadcastChannel',async()=>{
  const channels=[], storagePeers=[];
  const home=page({channels,storagePeers}), watch=page({watch:true,channels,storagePeers,failSend:true});
  await new Promise(setImmediate);
  watch.click();
  assert.equal(home.video.paused,true);
  assert.equal(watch.video.paused,false);
});

test('simultaneous successful starts resolve to one winner despite reordered duplicate delivery',async()=>{
  for(const reverse of [false,true]){
    const channels=[], storagePeers=[], deliveries=[];
    const home=page({channels,storagePeers,deliveries,reduced:true,playerId:'a'});
    const watch=page({watch:true,channels,storagePeers,deliveries,playerId:'b'});
    watch.click();
    home.click();
    await new Promise(setImmediate);
    assert.equal(home.video.paused,false);
    assert.equal(watch.video.paused,false);
    if(reverse) deliveries.reverse();
    for(const deliver of deliveries.splice(0)) deliver();
    assert.equal(home.video.paused,true);
    assert.equal(watch.video.paused,false);
    home.click();
    await new Promise(setImmediate);
    for(const deliver of deliveries.splice(0)) deliver();
    assert.equal(home.video.paused,false);
    assert.equal(watch.video.paused,true);
  }
});

test('rejected hero unmute leaves Watch playing and restores the muted hero',async()=>{
  const channels=[];
  const watch=page({watch:true,channels});
  watch.click();
  const home=page({channels,autoplay:'muted',rejectGesture:true});
  await new Promise(setImmediate);
  home.click(home.sound);
  assert.equal(watch.video.paused,false);
  await new Promise(setImmediate);
  assert.equal(watch.video.paused,false);
  assert.equal(home.video.muted,true);
  assert.match(home.status.textContent,/Sound was blocked/);
});

test('a later Watch media error exposes a focused retry and reloads the source',()=>{
  const watch=page({watch:true});
  watch.click();
  watch.video.error={code:3};
  watch.video.onerror();
  assert.equal(watch.video.paused,true);
  assert.equal(watch.button.hidden,false);
  assert.equal(watch.document.activeElement,watch.button);
  assert.match(watch.status.textContent,/try again/);
  watch.click();
  assert.equal(watch.video.reloaded,true);
  assert.equal(watch.video.paused,false);
  assert.equal(watch.button.hidden,true);
  assert.equal(watch.status.textContent,'');
});

test('Pages Watch keeps the apex URL after a policy or cancellation rejection',async()=>{
  for(const [name,message] of [['NotAllowedError',/blocked by your browser/],['AbortError',/interrupted/]]){
    const watch=page({watch:true,pagesSeeking:true,hostname:'preview.example.pages.dev'});
    watch.video.rejectOnce=name;
    watch.click();
    await new Promise(setImmediate);
    assert.equal(watch.video.src,'https://badrebelsouls.com/promo.mp4');
    assert.equal(watch.video.crossOrigin,'anonymous');
    assert.equal(watch.button.hidden,false);
    assert.equal(watch.document.activeElement,watch.button);
    assert.match(watch.status.textContent,message);
    watch.click();
    assert.equal(watch.video.src,'https://badrebelsouls.com/promo.mp4');
    assert.equal(watch.video.paused,false);
    assert.equal(watch.status.textContent,'');
  }
});

test('Pages Watch falls back on network and decode errors but retains the source on media cancellation',()=>{
  for(const code of [1,2,3,4]){
    const watch=page({watch:true,pagesSeeking:true,hostname:'example.pages.dev'});
    watch.click();
    watch.video.error={code};
    watch.video.onerror();
    assert.equal(watch.button.hidden,false);
    assert.equal(watch.video.src,code===1?'https://badrebelsouls.com/promo.mp4':'/promo.mp4');
    assert.match(watch.status.textContent,code===1?/interrupted/:/Stream unavailable/);
    if(code!==1) assert.equal(watch.video.crossOrigin,undefined);
  }
  const apex=page({watch:true,pagesSeeking:true,hostname:'badrebelsouls.com'});
  apex.click();
  apex.video.error={code:2};
  apex.video.onerror();
  assert.equal(apex.video.src,'/promo.mp4');
  assert.equal(apex.video.crossOrigin,undefined);
  assert.doesNotMatch(apex.status.textContent,/Stream unavailable/);
});

test('playback and local pause work with both coordination transports blocked',async()=>{
  const home=page(), watch=page({watch:true});
  watch.click();
  await new Promise(setImmediate);
  assert.equal(home.video.paused,false);
  assert.equal(watch.video.paused,false);
  home.document.hidden=true;
  home.handlers.visibilitychange();
  assert.equal(home.video.paused,true);
  assert.equal(watch.video.paused,false);
});
