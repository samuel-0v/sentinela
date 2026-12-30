const zone = {timeZone:'America/Sao_Paulo'};
const dateFmt=new Intl.DateTimeFormat('sv-SE',zone);
const timeFmt=new Intl.DateTimeFormat('pt-BR',{...zone,hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'});
export const localDate=t=>dateFmt.format(t);
export const clock=t=>timeFmt.format(t);
export const hm=t=>clock(t).slice(0,5);
export const midnight=date=>Date.parse(date+'T00:00:00-03:00');
export const shift=(date,d)=>localDate(midnight(date)+d*86400000);
export const offsetAt=(clip,t)=>clip.offset+(t-clip.start)/1000;
export function readClips(file){
  let meta;
  try {meta=JSON.parse(file.description)} catch {}
  const clips=[];
  if(meta?.version===2 && Array.isArray(meta.clips)){
    for(const row of meta.clips){
      const start=Date.parse(row?.start),duration=row?.duration,offset=row?.offset;
      if(!Number.isFinite(start)||!Number.isFinite(duration)||duration<=0||!Number.isFinite(offset)||offset<0)continue;
      if(start<file.start-1000||start>=file.end||duration>86400||offset>86400)continue;
      clips.push({start,end:start+duration*1000,offset,file});
    }
  }
  return clips.length?clips:[{start:file.start,end:file.end,offset:0,file,estimated:true}];
}

const DAY=86400000;
export const zoomSpan=span=>Math.max(60000,Math.min(DAY,span));
export function dragTime(start,dx,width,span,day){
  const t=start-dx*span/width;
  return Math.max(day,Math.min(day+DAY-1000,Math.round(t/1000)*1000));
}
export function ranges(list){
  const result=[];
  for(const {start,end} of [...list].sort((a,b)=>a.start-b.start)){
    const prev=result.at(-1);
    if(prev&&start<=prev.end)prev.end=Math.max(prev.end,end);
    else result.push({start,end});
  }
  return result;
}
const steps=[1,2,5,10,15,30,60,120,300,600,900,1800,3600,7200,10800,14400,21600,43200,86400];
export function timeline(root,onSelect,thumbnail){
  root.innerHTML=`
    <div class="scale"><input aria-label="Ir para horário" type="time" step="1" required>
    <button type="button" class="go">Ir</button>
    <div class="modes"><button>Dia</button><button>Hora</button></div></div>
    <div class="axis" role="slider" tabindex="0" aria-label="Horário da gravação" aria-valuemin="0" aria-valuemax="86399" aria-describedby="railHelp">
      <div class="track"><div class="band"></div><div class="ticksRail"></div></div><i></i>
      <div class="peek" hidden><div class="still"></div><span></span></div>
    </div>
    <div class="railTools"><button aria-label="Diminuir zoom da linha do tempo">−</button>
    <span class="keyRecorded">Gravação</span><span class="keyGap">Sem gravação</span>
    <button aria-label="Aumentar zoom da linha do tempo">+</button></div>
    <div id="railHelp">Arraste para buscar. Segure para ver a miniatura.</div>
    <div class="feedback" role="status"></div><button class="returnTime" hidden>Voltar à reprodução</button>`;
  const find=s=>root.querySelector(s);
  const axis=find('.axis'),field=find('input'),go=find('.go'),band=find('.band'),ticks=find('.ticksRail');
  const peek=find('.peek'),still=find('.still'),label=find('.peek span'),back=find('.returnTime');
  const [whole,hour]=root.querySelectorAll('.modes button');
  const [minus,plus]=root.querySelectorAll('.railTools button');
  const fingers=new Map();
  let clips=[],bars=[],day,point,center,span=3600000,editing=false,gesture,query,timer,hold,frame;
  const feedback=text=>{find('.feedback').textContent=text};
  const at=t=>clips.find(c=>c.start<=t&&t<c.end);
  function draw(){
    if(!Number.isFinite(center))return;
    const w=axis.clientWidth||320,left=center-span/2;
    const x=t=>(t-left)*w/span;
    const start=Math.max(0,x(day)),end=Math.min(w,x(day+DAY));
    band.style.left=start+'px';band.style.width=(end-start)+'px';
    const blocks=[];
    for(const bar of bars){
      if(bar.start>=left+span)break;
      if(bar.end<=left)continue;
      const a=Math.max(start,x(bar.start)),b=Math.min(end,x(bar.end));
      if(b<=a)continue;
      const block=document.createElement('span');
      block.style.left=(a-start)+'px';block.style.width=(b-a)+'px';blocks.push(block);
    }
    band.replaceChildren(...blocks);
    const step=1000*(steps.find(s=>s*1000*w/span>=(span<300000?74:60))||86400);
    const marks=[];
    for(let n=Math.max(0,Math.ceil((left-day)/(step/5)));n*step/5<=DAY;n++){
      const t=day+n*step/5,px=x(t);
      if(px>w)break;
      const tick=document.createElement('span');tick.style.left=px+'px';
      if(n%5===0){
        tick.className='major';
        if(px>=(step<60000?30:21)&&px<=w-(step<60000?30:21))
          tick.textContent=t===day+DAY?'24:00':step<60000?clock(t):hm(t);
      }
      marks.push(tick);
    }
    ticks.replaceChildren(...marks);
    axis.setAttribute('aria-valuenow',Math.floor((center-day)/1000));
    axis.setAttribute('aria-valuetext',clock(center)+(at(center)?'':', sem gravação'));
    if(!editing)field.value=clock(center);
    whole.setAttribute('aria-pressed',String(span===DAY));
    hour.setAttribute('aria-pressed',String(span===3600000));
    minus.disabled=span===DAY;plus.disabled=span===60000;
  }
  function redraw(){
    if(!frame)frame=requestAnimationFrame(()=>{frame=null;draw()});
  }
  function stopPeek(){
    clearTimeout(hold);clearTimeout(timer);query?.abort();query=null;
    peek.hidden=true;still.classList.remove('visible');still.replaceChildren();
  }
  function showPeek(){
    stopPeek();
    const t=center,clip=at(t);
    peek.hidden=false;
    label.textContent=clock(t)+(clip?'':' · Sem gravação');
    if(!clip||!thumbnail||navigator.connection?.saveData||['slow-2g','2g'].includes(navigator.connection?.effectiveType))return;
    timer=setTimeout(async()=>{
      const job=query=new AbortController();
      try{
        await thumbnail(clip,t,still,job.signal);
        if(!job.signal.aborted)still.classList.add('visible');
      }catch{if(!job.signal.aborted)job.abort()}
    },350);
  }
  function cancel(){
    gesture=null;fingers.clear();stopPeek();
  }
  function follow(){
    cancel();back.hidden=true;feedback('');editing=false;center=point;draw();
  }
  function select(t){
    cancel();editing=false;
    const clip=at(t);
    center=t;draw();back.hidden=!!clip;
    if(!clip){feedback('Sem gravação às '+clock(t)+'. O vídeo foi mantido.');return}
    feedback('');point=t;onSelect(clip,t);
  }
  field.oninput=()=>{editing=true};
  go.onclick=()=>{if(field.reportValidity())select(day+field.valueAsNumber)};
  field.onkeydown=e=>{if(e.key==='Enter')go.click();if(e.key==='Escape')follow()};
  back.onclick=follow;
  function zoom(value){span=zoomSpan(value);draw()}
  whole.onclick=()=>zoom(DAY);hour.onclick=()=>zoom(3600000);
  minus.onclick=()=>zoom(span*2);plus.onclick=()=>zoom(span/2);
  axis.onkeydown=e=>{
    if(e.key==='Escape')return follow();
    if(e.key==='+'||e.key==='=')return zoom(span/2);
    if(e.key==='-')return zoom(span*2);
    const delta={ArrowLeft:-1,ArrowRight:1,ArrowDown:-1,ArrowUp:1,PageUp:60,PageDown:-60}[e.key];
    if(!delta&&!['Home','End'].includes(e.key))return;
    e.preventDefault();
    select(e.key==='Home'?clips[0].start:e.key==='End'?Math.max(clips.at(-1).start,clips.at(-1).end-1000):
      dragTime(center,-delta*(e.shiftKey?10:1),1,1000,day));
  };
  const distance=()=>{
    const [a,b]=fingers.values();return Math.max(1,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY));
  };
  axis.oncontextmenu=e=>e.preventDefault();
  axis.onpointerdown=e=>{
    if(!Number.isFinite(center)||e.button!==0||fingers.size>=2)return;
    axis.setPointerCapture(e.pointerId);fingers.set(e.pointerId,e);
    if(fingers.size===2){
      stopPeek();center=gesture.start;
      gesture={start:center,span,gap:distance()};draw();return;
    }
    editing=false;gesture={x:e.clientX,start:center,moved:false};
    const rect=axis.getBoundingClientRect();
    hold=setTimeout(()=>{
      const dx=rect.left+rect.width/2-e.clientX;
      center=dragTime(gesture.start,dx,rect.width,span,day);
      gesture.start=center;gesture.moved=true;
      redraw();showPeek();
    },180);
  };
  axis.onpointermove=e=>{
    if(!fingers.has(e.pointerId)||!gesture)return;
    fingers.set(e.pointerId,e);
    if(gesture.gap){
      if(fingers.size===2){span=zoomSpan(gesture.span*gesture.gap/distance());redraw()}
      return;
    }
    const dx=e.clientX-gesture.x;
    if(!gesture.moved&&Math.abs(dx)<4)return;
    clearTimeout(hold);gesture.moved=true;
    const t=dragTime(gesture.start,dx,axis.clientWidth,span,day);
    if(t!==center){center=t;redraw();showPeek()}
  };
  axis.onpointerup=e=>{
    if(!fingers.delete(e.pointerId)||!gesture||fingers.size)return;
    if(gesture.gap){cancel();if(back.hidden)center=point;draw();return}
    const rect=axis.getBoundingClientRect();
    const dx=gesture.moved?e.clientX-gesture.x:rect.left+rect.width/2-e.clientX;
    select(dragTime(gesture.start,dx,rect.width,span,day));
  };
  axis.onpointercancel=axis.onlostpointercapture=e=>{if(fingers.has(e.pointerId))follow()};
  new ResizeObserver(redraw).observe(axis);
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&gesture)follow()});
  return {
    set(list,date,t){clips=list;bars=ranges(list);day=midnight(date);point=t;follow()},
    update(list){clips=list;bars=ranges(list);redraw()},
    move(t,explicit=false){
      point=t;
      if(explicit)return follow();
      if(gesture||!back.hidden)return;
      center=t;redraw();
    },
    clear(){cancel();clips=bars=[];point=center=undefined;feedback('');field.value='';band.replaceChildren();ticks.replaceChildren()}
  };
}
