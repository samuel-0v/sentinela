import {localDate,midnight} from './timeline.js?v=220';

export function recordingDate(file,id){
  const p=file.appProperties;
  if(!file.ownedByMe||file.shared||p?.camera_version!=='2'||(p.source_camera??'sala')!==id||!/^[\w-]+$/.test(file.id||''))return;
  const start=Date.parse(id==='sala'?p.camera_bundle_start:p['bundle_'+id]);
  if(Number.isFinite(start)&&Date.parse(p.camera_bundle_end)>start)return localDate(start);
}

export function monthDays(key){
  const [year,month]=key.split('-').map(Number);
  const first=new Date(Date.UTC(year,month-1,1));
  const count=new Date(Date.UTC(year,month,0)).getUTCDate();
  return {offset:first.getUTCDay(),dates:Array.from({length:count},(_,i)=>key+'-'+String(i+1).padStart(2,'0'))};
}
export function calendar(button,field,camera,fetchDays,onPick){
  const dialog=document.createElement('dialog');
  dialog.id='calendar';
  dialog.setAttribute('aria-labelledby','monthName');
  dialog.innerHTML=`<div class="monthHead"><button aria-label="Mês anterior">‹</button>
    <strong id="monthName"></strong><button aria-label="Próximo mês">›</button>
    <button aria-label="Fechar calendário">×</button></div>
    <div class="week" aria-hidden="true"><span>D</span><span>S</span><span>T</span><span>Q</span><span>Q</span><span>S</span><span>S</span></div>
    <div class="days"></div><p role="status"></p>`;
  document.body.append(dialog);
  const [prev,next,close]=dialog.querySelectorAll('button');
  const month=dialog.querySelector('strong'),grid=dialog.querySelector('.days'),status=dialog.querySelector('p');
  const monthFormat=new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'America/Sao_Paulo'});
  const today=()=>localDate(Date.now());
  let key,job,dates=new Set(),cache;
  function draw(){
    month.textContent=monthFormat.format(midnight(key+'-01'));
    next.disabled=key>=today().slice(0,7);
    const page=monthDays(key);
    grid.replaceChildren(...page.dates.map((date,i)=>{
      const b=document.createElement('button');
      if(!i)b.style.gridColumnStart=page.offset+1;
      b.textContent=i+1;b.disabled=date>today();
      b.dataset.day=date;
      b.setAttribute('aria-pressed',String(field.value===date));
      if(date===today())b.setAttribute('aria-current','date');
      b.onclick=()=>{dialog.close();field.value=date;onPick()};
      return b;
    }));
    mark();
  }
  function mark(){
    for(const b of grid.children){
      const d=b.dataset.day,found=dates.has(d);
      b.classList.toggle('recorded',found);
      b.setAttribute('aria-label',d.split('-').reverse().join('/')+(found?', com gravação':''));
    }
  }
  function turn(d){
    const [y,m]=key.split('-').map(Number);
    key=new Date(Date.UTC(y,m-1+d,1)).toISOString().slice(0,7);draw();
  }
  function cancel(){job?.abort();dates.clear();grid.replaceChildren();status.textContent=''}
  prev.onclick=()=>turn(-1);next.onclick=()=>turn(1);
  close.onclick=()=>dialog.close();
  dialog.onclose=()=>{if(!dialog.open)cancel()};
  dialog.onclick=e=>{if(e.target===dialog){
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
  }};
  button.onclick=async()=>{
    cancel();key=field.value.slice(0,7);
    const ctrl=job=new AbortController();
    const id=camera.value;
    const cached=cache?.id===id&&Date.now()-cache.at<120000;
    if(cached)dates=new Set(cache.dates);
    draw();dialog.showModal();
    status.textContent='Consultando dias com gravações…';
    try{
      if(!cached)await fetchDays(id,ctrl.signal,page=>{
        if(ctrl.signal.aborted)return;
        for(const date of page)dates.add(date);
        mark();
      });
      if(ctrl.signal.aborted)return;
      if(!cached)cache={id,at:Date.now(),dates:new Set(dates)};
      status.textContent=dates.size?'O ponto indica dias com gravações.':'Nenhuma gravação encontrada.';
    }catch{if(!ctrl.signal.aborted)status.textContent='Não foi possível verificar todos os dias. Escolha uma data para consultar.'}
  };
  return {
    sync(){button.querySelector('span').textContent=field.value.split('-').reverse().join('/')},
    update(id,date,available){
      if(cache?.id===id){
        if(available)cache.dates.add(date);else cache.dates.delete(date);
      }
    },
    clear(){cache=null;if(dialog.open)dialog.close();cancel();button.querySelector('span').textContent=''}
  };
}
