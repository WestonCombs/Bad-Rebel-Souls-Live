// Run with node --test test_media.js. Simulate motion preferences without
// changing any accessibility or sound setting on the user's computer.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const script = fs.readFileSync('media.js','utf8');
function page(isHome, reduced, options={}){
  const handlers={};
  const video={
    paused:true,muted:false,controls:false,
    removeAttribute(k){delete this[k]},hasAttribute(k){return k in this},
    load(){},focus(){},pause(){this.paused=true;this.onpause?.()},
    play(){this.paused=false;this.onplay?.();this.onplaying?.();return Promise.resolve()}
  };
  const button={setAttribute(k,v){this[k]=v},toggleAttribute(k,v){this[k]=v}};
  const motion={matches:reduced,addEventListener(k,fn){handlers[k]=fn}};
  const song={...video,attempts:0,play(){
    this.attempts++;
    if(options.blocked && this.attempts===1) return Promise.reject({name:'NotAllowedError'});
    return video.play.call(this);
  }};
  const toggle={...button},mute={...button}, volume={...button,value:'30',defaultValue:'30'};
  const music={hidden:true,remove(){delete nodes['#song']}};
  const nodes=isHome?{'#stage':video,'#motion':button,'.music':music,'#song':song,
     '#music-toggle':toggle,'#music-volume':volume,'#music-mute':mute,'#music-status':{}}:
     {'#promo':video,'#start-promo':button,'#view-error':{}};
  const document={hidden:!!options.hidden,addEventListener(k,fn){handlers[k]=fn}};
  const watch={addEventListener(k,fn){handlers.watch=fn}};
  const BroadcastChannel=options.channels && class {
    constructor(){options.channels.push(this)}
    postMessage(data){for(const other of options.channels) if(other!==this) other.onmessage?.({data})}
  };
  vm.runInNewContext(script,{
    $:s=>nodes[s],$$:s=>s==='a[href="/watch"]'?[watch]:[],icon:k=>k,document,
    URLSearchParams,location:{search:options.search}, BroadcastChannel,
    matchMedia:()=>motion,window:{BroadcastChannel,addEventListener(k,fn){handlers[k]=fn}}
  });
  return {video,button,handlers,motion,song,toggle,mute,volume,music,document};
}
test('reduced motion uses the poster and permits explicit playback',()=>{
  const {video,button,motion,handlers}=page(true,true);
  assert.equal(video.src,undefined);
  assert.equal(video.paused,true);
  button.onclick();
  assert.equal(video.muted,true);
  assert.equal(video.paused,false);
  motion.matches=true;handlers.change();
  assert.equal(video.src,undefined);
  assert.equal(video.paused,true);
});
test('silent autoplay, pause, and stop other audio on navigation',()=>{
  const {video,button,handlers,song}=page(true,false);
  assert.equal(video.src,'/hero.mp4');
  assert.equal(video.muted,true);
  assert.equal(video.paused,false);
  button.onclick();assert.equal(video.paused,true);
  handlers.pagehide();assert.equal(song.paused,true);
});
test('full video deferred until Play, controls and sound, pause on exit',()=>{
  const {video,button,handlers}=page(false,false);
  assert.equal(video.src,undefined);
  assert.equal(video.paused,true);
  button.onclick();
  assert.equal(video.src,'/promo.mp4');
  assert.equal(video.muted,false);
  assert.equal(video.paused,false);
  assert.equal(video.controls,true);
  handlers.pagehide();assert.equal(video.paused,true);
});
test('supplied song autoplays independently at 30% and responds to pause, mute and volume',()=>{
  const {song,video,toggle,mute,volume,music}=page(true,false);
  assert.equal(music.hidden,false);
  assert.equal(song.src,'/MO.mp3');
  assert.equal(song.paused,false);
  assert.equal(song.muted,false);
  assert.equal(song.volume,.3);
  assert.match(toggle.innerHTML,/Pause music/);
  toggle.onclick();assert.equal(song.paused,true);
  assert.equal(video.paused,false);
  toggle.onclick();
  volume.value='48';volume.oninput();
  assert.equal(song.volume,.48);
  mute.onclick();assert.equal(song.muted,true);
  mute.onclick();assert.equal(song.muted,false);
  assert.equal(song.volume,.48);
  volume.value='0';volume.oninput();
  assert.equal(song.muted,true);
  mute.onclick();assert.equal(song.volume,.3);
  assert.equal(video.muted,true);
});
test('blocked autoplay shows Play music until a visitor starts playback',async()=>{
  const {song,video,toggle,handlers}=page(true,true,{blocked:true});
  await Promise.resolve();
  assert.equal(song.paused,true);
  assert.match(toggle.innerHTML,/Play music/);
  assert.equal(song.attempts,1);
  toggle.onclick();assert.equal(song.paused,false);
  assert.equal(video.src,undefined);
  handlers.watch();assert.equal(song.paused,true);
});
test('background tabs wait until visible and never auto-resume after a pause',()=>{
  const {song,document,handlers}=page(true,false,{hidden:true});
  assert.equal(song.attempts,0);
  document.hidden=false;handlers.visibilitychange();
  assert.equal(song.paused,false);
  document.hidden=true;handlers.visibilitychange();
  document.hidden=false;handlers.visibilitychange();
  assert.equal(song.paused,true);
  assert.equal(song.attempts,1);
});
test('promo wins across tabs, including native play and a second homepage visit',()=>{
  const channels=[];
  const home=page(true,false,{channels}),watch=page(false,false,{channels});
  assert.equal(home.song.paused,false);
  watch.button.onclick();
  assert.equal(home.song.paused,true);
  assert.equal(watch.video.paused,false);
  const second=page(true,false,{channels});
  assert.equal(second.song.paused,true);
  watch.video.pause();
  home.toggle.onclick();assert.equal(home.song.paused,false);
  watch.video.play();assert.equal(home.song.paused,true);
});
test('video comparison keeps the original silent experience',()=>{
  const {music,song,video}=page(true,false,{search:'?design=video'});
  assert.equal(music.hidden,true);
  assert.equal(song.attempts,0);
  assert.equal(song.src,undefined);
  assert.equal(video.muted,true);
  assert.equal(video.paused,false);
});
