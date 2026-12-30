import {swipeDirection} from './mobile.js?v=230';
import {screenAwake} from './playback.js';
import {clock} from './timeline.js?v=220';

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
export function createPlayer({progress,ended,jump,failure,notify,changeCamera}){
  const stage=$('stage'),surface=$('surface'),view=$('view'),hint=$('hint'),speed=$('speed');
  const awake=screenAwake(document,globalThis.navigator?.wakeLock);
  const loadingBox=$('loading');
  let activeBox,standby,busyTimer;
  function busy(label,bytes=0,total=0){
    if(!loadingBox?.querySelector)return;
    const bar=loadingBox.querySelector('progress');
    const known=bytes>0&&total>0;
    if(known)bar.value=Math.min(1,bytes/total);else bar.removeAttribute('value');
    const detail=known?Math.floor(bar.value*100)+'%':bytes?(bytes/1048576).toLocaleString('pt-BR',{maximumFractionDigits:1})+' MB':'';
    loadingBox.querySelector('span').textContent=label+(detail?' · '+detail:'');
    loadingBox.hidden=false;
  }
  function idle(){
    clearTimeout(busyTimer);
    if(loadingBox)loadingBox.hidden=true;
  }
  function waitFor(label){
    clearTimeout(busyTimer);
    busyTimer=setTimeout(()=>busy(label),350);
  }
  const android=/Android/i.test(globalThis.navigator?.userAgent||'');
  let decoderFailure,preferSoftware=false,reopen,audioEnabled=false;
  // Expose only stable, local codes. Decoder messages can include private URLs.
  function diagnostic(step,error){
    const names=['TypeError','RangeError','InvalidStateError','NotSupportedError','AbortError','CompileError','RuntimeError','NetworkError'];
    const i=names.indexOf(error?.name);
    return step+(i<0?'':String(i+1));
  }
  let player,session=0,playing=false,ready=false,started=false,loading=false,finished=false;
  let pendingSeek,verifySeek,position=0,duration=0,interval,fade,deadline,muted=pref('muted',true);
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
    awake(playing);
    controls.onDisplayChange?.();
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
  function dispose(p,container){
    if(!p)return;
    // Keep the native video mounted while the media pipeline detaches its listeners.
    if(container)container.style.display='none';
    // A deferred timeupdate from pause must not reach a retired MSE task.
    for(const element of [p.video,p.audio]){
      if(!element)continue;
      element.ontimeupdate=element.onended=element.onwaiting=null;
      element.muted=true;
      element.pause();
    }
    p.destroy().catch(()=>{}).finally(()=>container?.remove());
  }
  function close(){
    idle();awake(false);session++;clearInterval(interval);clearTimeout(deadline);clearTimeout(tapTimer);clearTimeout(fade);
    pendingSeek=verifySeek=null;decoderFailure=reopen=null;audioEnabled=false;lastTap=gesture=null;pointers.clear();
    const old=player;player=null;
    dispose(old,activeBox);
    activeBox=null;scale(1);playing=ready=started=loading=finished=false;
    $('previewFrame').removeAttribute('src');$('previewFrame').hidden=true;
    $('overlay').hidden=true;hint.replaceChildren();$('resolution').textContent='';
    stage.classList.remove('quiet');
  }
  function message(text,actions=[]){
    idle();hint.textContent=text;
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
  // The demuxer ignores a second seek until the first one completes.
  // Serialize them and keep only the last destination for this player.
  function release(p){
    if(player!==p)return;
    clearTimeout(deadline);idle();
    loading=false;
    const next=pendingSeek;
    pendingSeek=null;
    if(next)return seek(next.offset,next.play);
  }
  async function moveDecoder(p){
    const target=position;
    await p.seek(BigInt(Math.round(target*1000)));
    // Some demuxers resolve seek() even when the old frame is still playing.
    if(p===player)verifySeek={target,since:performance.now()};
  }
  async function seek(offset,play=playing){
    if(!ready)return;
    if(loading){pendingSeek={offset,play};return}
    const p=player;
    position=Math.min(Math.max(0,offset),Math.max(0,duration-.1));
    if(finished){started=false;finished=false}
    if(!started){
      if(play)return toggle();
      progress(position,duration,false);show();return;
    }
    loading=true;waitFor('Buscando horário…');
    deadline=setTimeout(()=>{if(p===player)decoderFailure('seek',play,'ST')},20000);
    try{
      await moveDecoder(p);
      if(player===p&&!pendingSeek)await applySpeed();
    }catch{
      if(player===p)decoderFailure('seek',play,'S');
      return;
    }
    if(player!==p)return;
    if(pendingSeek)return release(p);
    release(p);
    if(play&&!playing)return toggle();
    progress(position,duration,playing);show();
  }
  async function toggle(){
    if(!ready||loading)return;
    if(!playing&&started&&!audioEnabled&&!muted)
      return reopen(true,preferSoftware,'Ativando o som…');
    const p=player;
    const wantPlay=!playing;
    loading=true;
    let step='P';
    if(wantPlay)waitFor('Iniciando vídeo…');
    if(wantPlay)deadline=setTimeout(()=>{if(p===player)decoderFailure('start',true,step+'T')},20000);
    try{
      if(playing){await p.pause();if(p!==player)return;playing=false}
      else{
        if(finished){position=0;started=false;finished=false}
        if(verifySeek)verifySeek.since=performance.now();
        if(!started){
          // Volume zero still starts the entire audio decoder and AudioWorklet.
          // Omit the track on mute, then reopen at the same position on demand.
          audioEnabled=!muted;
          await p.play({video:true,audio:audioEnabled,subtitle:false});
          if(p!==player)return;
          started=true;
          step='S';
          if(position>0)await moveDecoder(p);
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
    }finally{release(p)}
  }
  function build(AV,software,host=view){
    const container=document.createElement('div');
    container.style.width=container.style.height='100%';
    const p=new AV({container,enableWorker:false,enableWebGPU:false,enableWebCodecs:!software,enableHardware:!software,
      // The library checks support for the exact codecs before calling this.
      ...(software||android?{checkUseMSE:()=>!software}:{}),
      getWasm(type,codecId,media){
        const name=type==='decoder'?(media===0?'hevc':'aac'):type==='resampler'?'resample':'stretchpitch';
        return new URL('libmedia/'+name+'.wasm',location.href).href;
      }
    });
    // WebGL normally discards the last frame after compositing. Keep it
    // readable for a paused photo, only on this player's own canvas.
    if(typeof p.createCanvas==='function'&&host===view){
      const create=p.createCanvas.bind(p);
      p.createCanvas=()=>{
        const canvas=create(),context=canvas.getContext.bind(canvas);
        canvas.getContext=(kind,options)=>context(kind,kind.includes('webgl')
          ?{...options,preserveDrawingBuffer:true}:options);
        return canvas;
      };
    }
    host.append(container);
    return {p,container};
  }
  async function firstFrame(p,offset,valid){
    // Render one silent frame. No audio pipeline, wake lock or resume mark.
    let timer;
    const rendered=new Promise(resolve=>p.on('firstVideoRendered',resolve));
    const prime=async()=>{
      await p.play({video:true,audio:false,subtitle:false});
      if(!valid())return;
      if(p.video){
        p.video.muted=true;
        if(p.video.readyState<2)await new Promise(resolve=>p.video.addEventListener('loadeddata',resolve,{once:true}));
      }else await rendered;
      if(!valid())return;
      await p.pause();
      if(valid()&&(offset>0||Number(p.currentTime)>0))
        await p.seek(BigInt(Math.round(offset*1000)));
    };
    try{
      await Promise.race([prime(),new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(Error('poster')),8000);
      })]);
    }finally{clearTimeout(timer)}
  }
  async function thumbnail(source,offset,host,signal){
    const AV=await loadLibrary();
    if(signal.aborted)return;
    const {p,container}=build(AV,preferSoftware,host);
    const valid=()=>!signal.aborted;
    let timer,fail;
    const stopped=new Promise((_,reject)=>{
      fail=()=>reject(Error('thumbnail'));
      timer=setTimeout(fail,7000);
      signal.addEventListener('abort',()=>{dispose(p,container);fail()},{once:true});
      p.on('error',fail);
    });
    async function render(){
      await p.load(source.loader(AV,fail));
      if(!valid())return;
      await firstFrame(p,offset,valid);
      if(!valid())return;
      const shown=Number(p.currentTime)/1000;
      if(!Number.isFinite(shown)||Math.abs(shown-offset)>2)throw Error('thumbnail-time');
    }
    try{await Promise.race([render(),stopped])}finally{clearTimeout(timer)}
  }
  function prepared(source){return standby?.source===source&&standby?.ready&&(!standby.primed||muted)}
  async function prepare(source){
    const AV=await loadLibrary();
    if(source.signal.aborted)return;
    standby?.dispose();
    const item=standby=build(AV,preferSoftware);
    const {p,container}=item;
    item.source=source;
    container.style.cssText='position:absolute;inset:0;width:100%;height:100%;visibility:hidden;pointer-events:none';
    container.setAttribute('aria-hidden','true');
    const valid=()=>standby===item;
    item.dispose=()=>{
      if(!valid())return;
      standby=null;
      source.signal.removeEventListener('abort',item.dispose);
      dispose(p,container);
    };
    source.signal.addEventListener('abort',item.dispose,{once:true});
    item.fail=item.dispose;
    p.on('error',()=>{if(valid())item.dispose()});
    try{
      await p.load(source.loader(AV,e=>item.fail(e)));
      if(!valid())return;
      if(muted){
        await firstFrame(p,0,valid);
        item.primed=true;
      }
      item.ready=valid();
    }catch{item.dispose()}
  }
  async function load(source,offset,autoplay,software=preferSoftware,poster=true){
    if(standby&&!prepared(source))standby.dispose();
    const id=++session;
    const valid=()=>session===id;
    const fail=e=>{if(valid())failure(e)};
    // Decoder failures can happen after a successful MKV probe. Reopen the
    // same source with its range cache, keeping the user's selected offset.
    reopen=(resume,useSoftware,text)=>{
      if(!valid())return;
      const at=pendingSeek?.offset??(ready?position:offset);
      resume=pendingSeek?.play??resume;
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
      const entry=prepared(source)?standby:null;
      if(entry){
        standby=null;
        source.signal.removeEventListener('abort',entry.dispose);
        entry.container.style.visibility='visible';
        entry.container.removeAttribute('aria-hidden');
        entry.fail=fail;
      }
      const item=entry||build(AV,software);
      activeBox=item.container;
      const p=player=item.p;
      p.on('error',()=>{
        if(valid())decoderFailure('decode',ready?(playing||loading):autoplay);
      });
      p.on('ended',()=>{
        if(!valid()||finished)return;
        playing=false;finished=true;buttons();ended();
      });
      if(!entry)await p.load(source instanceof File?source:source.loader(AV,fail));
      if(!valid())return;
      duration=Number(p.getDuration())/1000;
      if(!(duration>0))throw Error('duration');
      const stream=p.getStreams().find(s=>s.mediaType==='Video')?.codecparProxy;
      if(stream?.width&&stream?.height)$('resolution').textContent=stream.width+' × '+stream.height;
      clearTimeout(deadline);
      position=Math.max(0,Math.min(offset,duration-.1));
      if(entry?.primed&&muted){
        started=true;
        if(position>0)await moveDecoder(p);
      }else if(!autoplay&&poster&&stream){
        busy('Preparando primeira imagem…');
        try{
          await firstFrame(p,position,valid);
          if(!valid())return;
          started=true;
        }catch{
          if(!valid())return;
          close();
          return load(source,offset,false,software,false);
        }
      }
      if(!valid())return;
      ready=true;message('');$('overlay').hidden=false;size();buttons();progress(position,duration,false);
      interval=setInterval(()=>{
        if(!playing||loading||!valid())return;
        const current=Number(p.currentTime)/1000;
        if(verifySeek){
          const elapsed=(performance.now()-verifySeek.since)/1000;
          const delta=current-verifySeek.target;
          if(!Number.isFinite(delta)||delta < -2||delta > 2+elapsed*Number(speed.value)){
            if(elapsed>2.5)decoderFailure('seek',true,'S0');
            return;
          }
          verifySeek=null;
        }
        if(Number.isFinite(current)){
          position=current;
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
    if(playing&&!muted&&!audioEnabled){
      notify('');
      return reopen(playing,preferSoftware,'Ativando o som…');
    }
    if(audioEnabled)player.setVolume(muted?0:1);
    buttons();
  };
  speed.onchange=()=>{store('speed',Number(speed.value));applySpeed();show()};
  $('zoom').onclick=()=>{scale(zoom>=4?1:Math.floor(zoom)+1);show()};
  document.addEventListener('keydown',e=>{
    if(e.target.closest('[role=slider],dialog'))return;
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
    if(!gesture||gesture.gap)return;
    const dx=e.x-gesture.x,dy=e.y-gesture.y;
    const direction=swipeDirection(dx,dy,surface.clientWidth,zoom);
    if(direction&&e.pointerType==='touch'){
      clearTimeout(tapTimer);lastTap=null;changeCamera?.(direction);return;
    }
    if(Math.hypot(dx,dy)>10)return;
    const side=(e.x-surface.getBoundingClientRect().left)/surface.clientWidth;
    const dir=side<.35?-1:side>.65?1:0;
    clearTimeout(tapTimer);
    if(dir&&lastTap===dir){lastTap=null;jump(dir*10);show();return}
    lastTap=dir;tapTimer=setTimeout(()=>{lastTap=null},300);
    if(!playing&&!dir)toggle();else show();
  };
  const controls={load,close,message,seek,show,prepare,prepared,busy,thumbnail,
    display:()=>player?.video||activeBox?.querySelector?.('video,canvas'),
    stamp:t=>{$('clock').textContent=clock(t)},
    active:()=>playing,ready:()=>ready,position:()=>position};
  return controls;
}
