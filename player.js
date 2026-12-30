import {clock} from './timeline.js';

const $=id=>document.getElementById(id);
const icons={
  play:'M7 4l13 8-13 8Z',pause:'M6 4h4v16H6ZM14 4h4v16h-4Z',
  sound:'M3 9h4l5-4v14l-5-4H3z M16 9q3 3 0 6 M19 6q6 6 0 12',
  mute:'M3 9h4l5-4v14l-5-4H3z M16 10l5 5m0-5-5 5',
  zoom:'M17 10a7 7 0 1 1-14 0a7 7 0 1 1 14 0 M15 15l6 6 M7 10h6m-3-3v6'
};
const svg=k=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[k]+'"/></svg>';
export const pref=(key,fallback)=>{try{return JSON.parse(localStorage.getItem('sw-'+key))??fallback}catch{return fallback}};
export function store(key,value){
  try{
    if(value==null)localStorage.removeItem('sw-'+key);
    else localStorage.setItem('sw-'+key,JSON.stringify(value));
  }catch{}
}
let library;
function loadLibrary(){
  if(!library)library=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='libmedia/avplayer.js';
    script.onload=()=>resolve(window.AVPlayer);
    script.onerror=()=>{library=null;reject(Error('player'))};
    document.head.append(script);
  });
  return library;
}

// v1.4.0 clamps the public API to 2×. Only use 4× when the actual renderer
// exposes the required controls. Never change the bundled library on disk.
async function rate(p,n){
  if(n!==4){p.setPlaybackRate(n);return}
  if(p.useMSE&&p.video){
    p.setPlaybackRate(2);p.video.playbackRate=4;
    if(p.video.playbackRate!==4)throw Error('rate');
    return;
  }
  p.setPlaybackRate(2);
  const audio=window.AVPlayer.AudioRenderThread;
  if(!p.VideoRenderThread?.setPlayRate||!p.VideoDecoderThread?.setPlayRate||
     (p.getSelectedAudioStreamId()>=0&&!audio?.setPlayTempo))throw Error('rate');
  // Without an audio clock, the decoder's 4× frame discard can overshoot.
  // The renderer controls the clock. Keep normal frame selection for video only.
  const hasAudio=p.getSelectedAudioStreamId()>=0;
  await Promise.all([p.VideoRenderThread.setPlayRate(p.taskId,4),
    p.VideoDecoderThread.setPlayRate(p.taskId,hasAudio?4:2),
    hasAudio?audio.setPlayTempo(p.taskId,4):null]);
}
export function createPlayer({progress,ended,jump,failure,notify}){
  const stage=$('stage'),surface=$('surface'),view=$('view'),hint=$('hint'),speed=$('speed');
  const android=/Android/i.test(globalThis.navigator?.userAgent||'');
  let decoderFailure,preferSoftware=false,reopen,audioEnabled=false;
  // Expose only stable, local codes. Decoder messages can include private URLs.
  function diagnostic(step,error){
    const names=['TypeError','RangeError','InvalidStateError','NotSupportedError','AbortError','CompileError','RuntimeError','NetworkError'];
    const i=names.indexOf(error?.name);
    return step+(i<0?'':String(i+1));
  }
  let player,session=0,playing=false,ready=false,started=false,loading=false,finished=false;
  let position=0,duration=0,interval,fade,deadline,muted=pref('muted',true);
  let zoom=1,x=0,y=0,gesture,tapTimer,lastTap;
  speed.value=String(pref('speed',1)).replace(/^0\./,'.');
  if(!speed.value)speed.value='1';
  const size=()=>player?.resize(view.clientWidth,view.clientHeight);
  new ResizeObserver(size).observe(view);
  function show(){
    clearTimeout(fade);stage.classList.remove('quiet');
    if(playing)fade=setTimeout(()=>stage.classList.add('quiet'),2800);
  }
  function buttons(){
    $('toggle').innerHTML=svg(playing?'pause':'play');
    $('toggle').setAttribute('aria-label',playing?'Pausar':'Reproduzir');
    $('sound').innerHTML=svg(muted?'mute':'sound');
    $('sound').setAttribute('aria-label',muted?'Ativar som':'Silenciar');
    show();
  }
  function scale(z,dx=0,dy=0){
    zoom=Math.min(4,Math.max(1,z));
    const clamp=(v,b)=>Math.max(-b,Math.min(v,b));
    x=clamp(dx,view.clientWidth*(zoom-1)/2);
    y=clamp(dy,view.clientHeight*(zoom-1)/2);
    view.style.transform='translate('+x+'px,'+y+'px) scale('+zoom+')';
    $('zoom').innerHTML=svg('zoom')+Number(zoom.toFixed(1)).toLocaleString('pt-BR')+'×';
  }
  function close(){
    session++;clearInterval(interval);clearTimeout(deadline);clearTimeout(tapTimer);clearTimeout(fade);
    decoderFailure=reopen=null;audioEnabled=false;lastTap=gesture=null;pointers.clear();
    const old=player;player=null;
    if(old)old.destroy().catch(()=>{});
    view.replaceChildren();scale(1);playing=ready=started=loading=finished=false;
    $('previewFrame').removeAttribute('src');$('previewFrame').hidden=true;
    $('overlay').hidden=true;hint.replaceChildren();$('resolution').textContent='';
    stage.classList.remove('quiet');
  }
  function message(text,actions=[]){
    hint.textContent=text;
    for(const [title,action] of actions){
      const button=document.createElement('button');
      button.textContent=title;button.onclick=action;hint.append(button);
    }
  }
  async function applySpeed(){
    const p=player;
    if(!p||!started)return;
    try {await rate(p,Number(speed.value))}
    catch {
      if(player!==p)return;
      p.setPlaybackRate(2);speed.value='2';store('speed',2);
      notify('Este navegador permite até 2× neste vídeo.');
    }
  }
  async function seek(offset){
    if(!ready||loading)return;
    const p=player;
    position=Math.min(Math.max(0,offset),Math.max(0,duration-.1));finished=false;
    if(started){
      loading=true;
      try{await p.seek(BigInt(Math.round(position*1000)));if(p===player)await applySpeed()}
      catch{if(p===player)decoderFailure('seek',playing)}
      finally{if(p===player)loading=false}
    }
    if(player===p){progress(position,duration,playing);show()}
  }
  async function toggle(){
    if(!ready||loading)return;
    const p=player;
    const wantPlay=!playing;
    loading=true;
    let step='P';
    if(wantPlay)deadline=setTimeout(()=>{if(p===player)decoderFailure('start',true,step+'T')},20000);
    try{
      if(playing){await p.pause();if(p!==player)return;playing=false}
      else{
        if(finished){position=0;started=false;finished=false}
        if(!started){
          // Volume zero still starts the entire audio decoder and AudioWorklet.
          // Omit the track on mute, then reopen at the same position on demand.
          audioEnabled=!muted;
          await p.play({video:true,audio:audioEnabled,subtitle:false});
          if(p!==player)return;
          started=true;
          step='S';
          if(position>0)await p.seek(BigInt(Math.round(position*1000)));
        }else{
          // AVPlayer.play unpauses the renderer. resume only unlocks audio.
          await p.play({video:true,audio:audioEnabled,subtitle:false});
        }
        if(p!==player)return;
        step='A';
        if(audioEnabled){
          p.setVolume(muted?0:1);
          await p.resume();
        }else if(p.video){
          p.video.muted=true;
          if(p.video.paused)await p.video.play();
        }
        if(p!==player)return;
        step='V';playing=true;await applySpeed();
      }
      if(p===player)buttons();
    }catch(e){
      if(p!==player)return;
      if(e?.name==='NotAllowedError'&&!audioEnabled){playing=false;buttons();notify('Toque em reproduzir para continuar.')}
      else decoderFailure('start',wantPlay,diagnostic(step,e));
    }finally{if(p===player){clearTimeout(deadline);loading=false}}
  }
  async function load(source,offset,autoplay,software=preferSoftware){
    const id=++session;
    const valid=()=>session===id;
    const fail=e=>{if(valid())failure(e)};
    // Decoder failures can happen after a successful MKV probe. Reopen the
    // same source with its range cache, keeping the user's selected offset.
    reopen=(resume,useSoftware,text)=>{
      if(!valid())return;
      const at=ready?position:offset;
      close();
      message(text);
      void load(source,at,resume,useSoftware);
    };
    decoderFailure=(reason,resume,code='D')=>{
      if(!valid())return;
      if(audioEnabled&&!muted){
        muted=true;
        notify('Tentando reproduzir sem áudio.');
        return reopen(resume,software,'Retomando sem áudio…');
      }
      if(software){
        preferSoftware=false;
        return fail(Object.assign(Error(reason),{code}));
      }
      reopen(resume,true,'Tentando o Original em modo compatível…');
    };
    deadline=setTimeout(()=>fail(Error('timeout')),45000);
    try{
      const AV=await loadLibrary();
      if(!valid())return;
      const container=document.createElement('div');
      container.style.width=container.style.height='100%';view.replaceChildren(container);
      const p=player=new AV({container,enableWorker:false,enableWebGPU:false,enableWebCodecs:!software,enableHardware:!software,
        // The library checks support for the exact codecs before calling this.
        ...(software||android?{checkUseMSE:()=>!software}:{}),
        getWasm(type,codecId,media){
          const name=type==='decoder'?(media===0?'hevc':'aac'):type==='resampler'?'resample':'stretchpitch';
          return new URL('libmedia/'+name+'.wasm',location.href).href;
        }
      });
      p.on('error',()=>{
        if(valid())decoderFailure('decode',ready?(playing||loading):autoplay);
      });
      p.on('ended',()=>{
        if(!valid()||finished)return;
        playing=false;finished=true;buttons();ended();
      });
      await p.load(source instanceof File?source:source.loader(AV,fail));
      if(!valid())return;
      duration=Number(p.getDuration())/1000;
      if(!(duration>0))throw Error('duration');
      const stream=p.getStreams().find(s=>s.mediaType==='Video')?.codecparProxy;
      if(stream?.width&&stream?.height)$('resolution').textContent=stream.width+' × '+stream.height;
      clearTimeout(deadline);
      position=Math.max(0,Math.min(offset,duration-.1));
      ready=true;message('');$('overlay').hidden=false;size();buttons();progress(position,duration,false);
      interval=setInterval(()=>{
        if(!playing||loading||!valid())return;
        position=Number(p.currentTime)/1000;
        if(Number.isFinite(position)){
          if(software&&position>offset+.1)preferSoftware=true;
          progress(position,duration,true);
        }
      },250);
      if(autoplay)await toggle();
    }catch(e){
      if(!valid())return;
      if(e?.message==='player'||e?.message==='duration')fail(e);
      else decoderFailure('decode',autoplay);
    }
  }
  $('toggle').onclick=toggle;
  $('back').onclick=()=>jump(-10);
  $('forward').onclick=()=>jump(10);
  $('sound').onclick=()=>{
    if(!ready||loading)return;
    muted=!muted;store('muted',muted);
    if(started&&!muted&&!audioEnabled){
      notify('');
      return reopen(playing,preferSoftware,'Ativando o som…');
    }
    if(audioEnabled)player.setVolume(muted?0:1);
    buttons();
  };
  speed.onchange=()=>{store('speed',Number(speed.value));applySpeed();show()};
  $('zoom').onclick=()=>{scale(zoom>=4?1:Math.floor(zoom)+1);show()};
  $('full').onclick=async()=>{
    if(document.fullscreenElement)return document.exitFullscreen();
    if(document.fullscreenEnabled)try{await stage.requestFullscreen();return}catch{}
    stage.classList.toggle('expanded');
  };
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape')stage.classList.remove('expanded');
    if(!ready||e.target.closest('button,input,select,iframe')||e.altKey||e.ctrlKey||e.metaKey)return;
    if(e.key===' '){e.preventDefault();toggle()}
    if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();jump(e.key==='ArrowRight'?10:-10)}
  });
  stage.addEventListener('focusin',show);
  stage.addEventListener('mousemove',show);
  const pointers=new Map();
  const distance=()=>{const [a,b]=[...pointers.values()];return Math.hypot(a.x-b.x,a.y-b.y)};
  surface.onpointerdown=e=>{
    if(!ready)return;
    surface.setPointerCapture(e.pointerId);pointers.set(e.pointerId,e);
    gesture={x:e.x,y:e.y,dx:x,dy:y,z:zoom,gap:pointers.size===2?distance():0};
  };
  surface.onpointermove=e=>{
    if(!pointers.has(e.pointerId)||!gesture)return;
    pointers.set(e.pointerId,e);
    const g=gesture;
    if(g.gap&&pointers.size===2)scale(g.z*distance()/g.gap,g.dx,g.dy);
    else if(!g.gap&&zoom>1)scale(zoom,g.dx+e.x-g.x,g.dy+e.y-g.y);
  };
  surface.onpointercancel=()=>{pointers.clear();gesture=null};
  surface.onpointerup=e=>{
    pointers.delete(e.pointerId);
    if(!gesture||gesture.gap||Math.hypot(e.x-gesture.x,e.y-gesture.y)>10)return;
    const side=(e.x-surface.getBoundingClientRect().left)/surface.clientWidth;
    const dir=side<.35?-1:side>.65?1:0;
    clearTimeout(tapTimer);
    if(dir&&lastTap===dir){lastTap=null;jump(dir*10);show();return}
    lastTap=dir;tapTimer=setTimeout(()=>{lastTap=null},300);
    if(!playing&&!dir)toggle();else show();
  };
  return {load,close,message,seek,show,stamp:t=>{$('clock').textContent=clock(t)},
    active:()=>playing,ready:()=>ready,position:()=>position};
}
