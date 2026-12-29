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
export function timeline(root,onSelect){
  root.innerHTML=`
  <div class="scale"><input aria-label="Ir para horário" type="time" step="1" required>
  <button type="button" class="go">Ir</button>
  <div class="modes"><button>Dia</button><button>Hora</button></div></div>
  <div class="axis"><div class="rail"><div></div><i></i></div>
  <input type="range" min="0" step="1" aria-label="Escolher horário na linha do tempo"></div>
  <div class="marks"></div><div class="feedback" role="status"></div>`;
  const find=s=>root.querySelector(s);
  const slider=find('[type=range]'),field=find('[type=time]'),go=find('.go');
  const [whole,hour]=root.querySelectorAll('.modes button');
  let clips=[],day,point,origin,drag=false,editing=false,span=3600000;
  function mark(t){
    slider.value=(t-origin)/1000;
    slider.setAttribute('aria-valuetext',clock(t));
    find('i').style.left=Math.max(0,Math.min(100,(t-origin)/span*100))+'%';
    if(!editing)field.value=clock(t);
  }
  function draw(){
    if(!Number.isFinite(point))return;
    origin=span===3600000?Math.floor(point/span)*span:midnight(day);
    slider.max=span/1000-1;
    whole.setAttribute('aria-pressed',String(span===86400000));
    hour.setAttribute('aria-pressed',String(span===3600000));
    const bars=[];
    for(const c of clips){
      const a=Math.max(0,(c.start-origin)/span),b=Math.min(1,(c.end-origin)/span);
      if(a>=b)continue;
      const bar=document.createElement('span');
      bar.style.left=a*100+'%';bar.style.width=(b-a)*100+'%';bars.push(bar);
    }
    find('.rail div').replaceChildren(...bars);
    find('.marks').replaceChildren(...[0,1,2,3,4].map(i=>{
      const tick=document.createElement('span');tick.textContent=i===4&&span===86400000?'24:00':hm(origin+i*span/4);return tick;
    }));
    mark(point);
  }
  const feedback=s=>{find('.feedback').textContent=s};
  function select(t){
    drag=editing=false;
    const clip=clips.find(c=>c.start<=t&&t<c.end);
    if(!clip){feedback('Sem gravação às '+clock(t)+'. Horário anterior mantido.');mark(point);return}
    feedback('');point=t;draw();onSelect(clip,t);
  }
  field.oninput=()=>{editing=true};
  go.onclick=()=>{if(field.reportValidity())select(midnight(day)+field.valueAsNumber)};
  field.onkeydown=e=>{if(e.key==='Enter')go.click();if(e.key==='Escape'){editing=false;mark(point)}};
  whole.onclick=()=>{span=86400000;draw()};
  hour.onclick=()=>{span=3600000;draw()};
  slider.oninput=()=>{drag=true;editing=false;mark(origin+slider.valueAsNumber*1000)};
  slider.onchange=()=>select(origin+slider.valueAsNumber*1000);
  slider.onpointercancel=()=>{drag=false;mark(point)};
  return {
    set(list,date,t){day=date;clips=list;point=t;editing=drag=false;feedback('');draw()},
    update(list){clips=list;if(!drag)draw()},
    move(t){if(drag)return;point=t;if(t<origin||t>=origin+span)draw();else mark(t)},
    clear(){clips=[];point=undefined;feedback('');field.value='';find('.rail div').replaceChildren()}
  };
}
