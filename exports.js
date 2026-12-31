import {clock,localDate,midnight,offsetAt} from './timeline.js?v=220';
import {pref,store} from './player.js?v=240';

const el=id=>document.getElementById(id);
const date=t=>localDate(t).split('-').reverse().join('/');
const size=n=>(n/1e6).toLocaleString('pt-BR',{maximumFractionDigits:1})+' MB';
const filename=(t,ext)=>'sentinela-'+localDate(t)+'-'+clock(t).replaceAll(':','-')+'.'+ext;

const limit=30*60000;
const durationText=ms=>{
  const s=Math.round(ms/1000);
  return Math.floor(s/60)+' min '+String(s%60).padStart(2,'0')+' s';
};

// Camera timestamps describe wall time. MKV offsets describe stored media.
// Keep each instant only once and read each participating file just once.
export function planCut(files,start,end){
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)throw Error('range');
  if(end-start>limit)throw Error('limit');
  let cursor=start,total=0,estimate=0,duration=0;
  const parts=[],warnings=[];
  function note(kind,at,until){
    if(until-at>2000)warnings.push({kind,at,until});
  }
  for(const file of files){
    const ranges=[];
    let used=0;
    for(const clip of file.clips){
      const a=Math.max(start,clip.start),b=Math.min(end,clip.end);
      if(b<=a)continue;
      if(a>cursor)note('gap',cursor,a);
      if(a<cursor)note('overlap',a,Math.min(cursor,b));
      if(b<=cursor)continue;
      const begin=Math.max(cursor,a);
      const from=Math.round(offsetAt(clip,begin)*1000),to=Math.round(offsetAt(clip,b)*1000);
      if(to<=from)continue;
      const prev=ranges.at(-1);
      if(prev&&Math.abs(prev.to-from)<=1){
        prev.to=to;prev.end=b;
      }else ranges.push({from,to,begin,end:b});
      used+=to-from;cursor=b;
    }
    if(!ranges.length)continue;
    if(parts.length===4)throw Error('limit');
    if(!Number.isSafeInteger(file.size)||file.size<=0||file.size>160e6)throw Error('size');
    const stored=file.clips.reduce((n,c)=>n+c.end-c.start,0);
    total+=file.size;duration+=used;
    estimate+=file.size*Math.min(1,used/stored);
    parts.push({file,ranges});
  }
  if(!parts.length)throw Error('missing');
  note('gap',cursor,end);
  return {parts,total,estimate,duration,warnings};
}

function append(worker,blob,ranges,last,signal){
  return new Promise((resolve,reject)=>{
    const cancel=()=>finish(null,Error('cancelled'));
    function finish(result,error){
      signal.removeEventListener('abort',cancel);
      worker.onmessage=worker.onerror=null;
      if(error)reject(error);else resolve(result);
    }
    signal.addEventListener('abort',cancel,{once:true});
    worker.onerror=()=>finish(null,Error('format'));
    worker.onmessage=({data})=>finish(data,data.error&&Error(data.error));
    worker.postMessage({blob,ranges,last});
  });
}

const errors={
  missing:'Não há gravação nesse período. Escolha outros horários.',
  range:'Escolha um horário de início e um fim posterior.',
  limit:'Selecione até 30 minutos e no máximo quatro blocos.',
  size:'Um bloco tem tamanho desconhecido ou ultrapassa 160 MB.',
  incompatible:'O formato de vídeo ou áudio mudou. Exporte os blocos separadamente.',
  format:'Formato incompatível com o recorte. Baixe o original.',
  empty:'Não há quadros suficientes. Amplie o intervalo.'
};

export function shareFile(api,blob,name){
  if(!api.share||!api.canShare)return null;
  try{
    const type=name.endsWith('.png')?'image/png':'video/x-matroska';
    const files=[new File([blob],name,{type})];
    return api.canShare({files})?()=>api.share({files}):null;
  }catch{return null}
}

export function recordingTools({player,current,visit,notify,fileSource,listDay}){
  let active;
  function close(){
    if(!active)return;
    const panel=active;active=null;
    panel.ctrl.abort();panel.job?.ctrl.abort();
    if(panel.url)URL.revokeObjectURL(panel.url);
    panel.dialog.close();panel.dialog.remove();
  }
  function open(title){
    close();
    const dialog=document.createElement('dialog');
    dialog.id='recordTool';dialog.setAttribute('aria-labelledby','recordTitle');
    dialog.innerHTML='<button class="dismiss" aria-label="Fechar">×</button><h2 id="recordTitle"></h2><section></section><p role="status"></p>';
    const panel=active={dialog,ctrl:new AbortController(),body:dialog.querySelector('section'),status:dialog.querySelector('p')};
    dialog.querySelector('h2').textContent=title;
    dialog.querySelector('button').onclick=close;
    dialog.oncancel=e=>{e.preventDefault();close()};
    document.body.append(dialog);dialog.showModal();
    return panel;
  }
  function saveLink(panel,blob,name,label,shareLabel){
    panel.url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.className='action';link.href=panel.url;link.download=name;link.textContent=label;
    panel.body.append(link);
    if(!shareLabel)return;
    const share=shareFile(navigator,blob,name);
    if(!share){
      const help=document.createElement('small');
      help.className='shareHelp';
      help.textContent='Para compartilhar, salve o arquivo e abra-o no seu dispositivo.';
      panel.body.append(help);
      return;
    }
    const button=document.createElement('button');
    button.className='shareFile';button.textContent=shareLabel;
    button.onclick=async()=>{
      button.disabled=true;
      try{await share()}
      catch(error){
        if(error.name!=='AbortError')panel.status.textContent='Não foi possível compartilhar. Salve o arquivo e envie pelo seu dispositivo.';
      }finally{button.disabled=false}
    };
    panel.body.append(button);
  }
  function saved(){
    const list=pref('favorites',[]);
    return Array.isArray(list)?list.filter(m=>typeof m?.camera==='string'&&Number.isSafeInteger(m.time)&&m.time>0&&m.time<8640000000000000):[];
  }
  function update(){el('favorites').classList.toggle('hasMarks',saved().length>0)}
  function write(list){
    store('favorites',list.length?list:null);update();
    return JSON.stringify(saved())===JSON.stringify(list);
  }
  el('favorite').onclick=()=>{
    const {camera,time,mode}=current();
    if(!player.ready()||mode!=='original')return notify('Abra o Original para marcar um momento.');
    const t=Math.floor(time/1000)*1000,list=saved();
    if(list.some(m=>m.camera===camera&&m.time===t))return notify('Este momento já está nos favoritos.');
    list.unshift({camera,time:t});
    notify(write(list)?'Favorito salvo às '+clock(t)+'. Abra a estrela ao lado da câmera.':'O navegador bloqueou o armazenamento local.');
  };
  el('favorites').onclick=()=>{
    const panel=open('Favoritos');
    function render(){
      panel.body.replaceChildren();
      const list=saved();
      panel.status.textContent=list.length?'Salvos neste navegador até você remover ou sair.':'Use Marcar na gravação para guardar um horário neste navegador.';
      for(const {camera,time} of list){
        const option=Array.from(el('camera').options).find(o=>o.value===camera);
        const row=document.createElement('div'),go=document.createElement('button'),remove=document.createElement('button');
        row.className='savedRow';go.disabled=!option;
        go.textContent=(option?.textContent||'Câmera indisponível')+' · '+date(time)+' · '+clock(time);
        go.onclick=()=>{close();visit(camera,time)};
        remove.textContent='Remover';
        remove.setAttribute('aria-label','Remover '+go.textContent);
        remove.onclick=()=>{
          if(write(list.filter(m=>m.camera!==camera||m.time!==time)))render();
          else panel.status.textContent='Não foi possível remover este favorito.';
        };
        row.append(go,remove);panel.body.append(row);
      }
    }
    render();
  };
  el('photo').onclick=()=>{
    const {time,mode}=current(),source=player.display();
    if(!player.ready()||mode!=='original'||!source)return notify('Inicie o Original para capturar uma foto.');
    const image=document.createElement('canvas');
    image.width=source.videoWidth||source.width;image.height=source.videoHeight||source.height;
    const panel=open('Foto · '+clock(time));
    const fail=()=>{panel.status.textContent='Sem imagem disponível. Reproduza o vídeo e tente novamente.'};
    try{
      const ctx=image.getContext('2d');
      ctx.drawImage(source,0,0);
      if(!ctx.getImageData(image.width>>1,image.height>>1,1,1).data[3])return fail();
      image.toBlob(blob=>{
        if(active!==panel)return;
        if(!blob)return fail();
        saveLink(panel,blob,filename(time,'png'),'Salvar foto','Compartilhar foto');
        const preview=new Image();preview.alt='Foto da gravação';preview.src=panel.url;
        panel.body.prepend(preview);
        panel.status.textContent=image.width+' × '+image.height+' · PNG';
      },'image/png');
    }catch{fail()}
  };

  function prepare(cut){
    const {file,files,camera,time}=current();
    if(!file)return;
    const first=Math.ceil(file.clips[0].start/1000)*1000,last=Math.floor(file.clips.at(-1).end/1000)*1000;
    const panel=open(cut?'Recortar vídeo':'Baixar original');
    const {body,status}=panel;
    if(!Number.isSafeInteger(file.size)||file.size<=0||file.size>160e6){
      status.textContent='Tamanho desconhecido ou acima de 160 MB. Use Abrir no Drive para baixar o original.';return;
    }
    const info=document.createElement('p');
    const day=midnight(localDate(first));
    info.textContent=cut?date(first)+' · Até 30 min e 4 blocos':date(first)+' · '+clock(first)+' – '+clock(last)+' · '+size(file.size);
    body.append(info);
    const form=document.createElement('form');
    const summary=document.createElement('p');
    summary.setAttribute('aria-live','polite');
    const submit=document.createElement('button');
    submit.className='action';submit.textContent=cut?'Preparar trecho':'Baixar MKV · '+size(file.size);
    const warning=document.createElement('div');
    warning.className='cutWarning';warning.hidden=true;
    warning.innerHTML='<p role="alert"></p><button type="button">Ajustar horários</button><button type="button" class="action">Continuar mesmo assim</button>';
    const [adjust,proceed]=warning.querySelectorAll('button');
    adjust.onclick=()=>form.elements.start.focus();
    proceed.onclick=()=>prepareExport(true);
    let plan,revision=0,tomorrow;
    async function preview(){
      const version=++revision;
      warning.hidden=true;submit.hidden=false;plan=null;submit.disabled=true;status.textContent='';summary.textContent='';
      const start=day+form.elements.start.valueAsNumber;
      let stop=day+form.elements.end.valueAsNumber;
      if(stop<start&&stop+86400000-start<=limit)stop+=86400000;
      try{
        let available=files;
        if(stop>day+86400000&&stop-start<=limit&&files.at(-1).clips.at(-1).end<stop){
          summary.textContent='Verificando o próximo dia…';
          tomorrow??=listDay(localDate(day+86400000),camera,panel.ctrl.signal).catch(error=>{tomorrow=null;throw error});
          available=files.concat(await tomorrow);
          if(version!==revision||active!==panel)return;
        }
        const selection=planCut(available,start,stop);
        const n=selection.parts.length;
        plan=selection;
        summary.textContent=(stop>=day+86400000?'Fim no dia seguinte. ':'')+
          n+(n===1?' bloco':' blocos')+' · Leitura de '+size(plan.total)+' · Estimativa de '+size(plan.estimate)+' e '+durationText(plan.duration);
        const issue=plan.warnings[0];
        if(issue){
          const more=plan.warnings.length-1;
          warning.querySelector('p').textContent=(issue.kind==='gap'?'Sem gravação':'Sobreposição')+
            ' de '+clock(issue.at)+' a '+clock(issue.until)+'. '+
            (more?'Outras ocorrências: '+more+'. ':'')+
            'Ao continuar, o vídeo pula lacunas e remove horários repetidos. A emenda pode avançar até o próximo quadro-chave.';
          warning.hidden=false;submit.hidden=true;
        }
        submit.disabled=false;
      }catch(error){
        if(version!==revision)return;
        summary.textContent=errors[error.message]||'Falha ao consultar as gravações. Tente novamente.';
      }
    }
    if(cut){
      form.innerHTML='<div class="range"><label>Início<input name="start" type="time" step="1" required></label><label>Fim<input name="end" type="time" step="1" required></label></div><p>O MKV mantém a qualidade e o áudio disponíveis. O início pode voltar ao quadro-chave anterior.</p>';
      const t=Math.max(first,Math.min(last-1000,Math.floor(time/1000)*1000));
      form.elements.start.value=clock(t);form.elements.end.value=clock(Math.min(last,t+30000));
      form.append(summary,warning);form.oninput=preview;preview();
    }else{
      plan={parts:[{file}],total:file.size};
      form.innerHTML='<p>O arquivo MKV inclui todo o bloco e o áudio disponível, mesmo com o player silenciado.</p>';
    }
    form.append(submit);body.append(form);
    const progress=document.createElement('progress'),cancel=document.createElement('button');
    progress.hidden=cancel.hidden=true;
    progress.setAttribute('aria-label','Progresso da exportação');
    cancel.type='button';cancel.textContent='Cancelar';cancel.onclick=close;
    body.append(progress,cancel);
    form.onsubmit=e=>{e.preventDefault();prepareExport(false)};
    async function prepareExport(confirmed){
      if(submit.disabled||!plan||(!confirmed&&plan.warnings?.length))return;
      const {parts,total}=plan;
      for(const field of form.elements)field.disabled=true;
      progress.hidden=cancel.hidden=false;progress.value=0;progress.max=total;
      const {signal}=panel.ctrl;
      let worker,completed=0,output,start=parts[0].file.start,end,duration,skipped;
      try{
        if(cut)worker=new Worker(new URL('./trim-worker.js?v=251',import.meta.url),{type:'module'});
        for(const [index,part] of parts.entries()){
          const label='bloco '+(index+1)+' de '+parts.length;
          status.textContent='Lendo '+label+'…';
          const job=panel.job=fileSource(part.file,false,n=>progress.value=completed+n);
          const res=await job.download();
          if(!res.ok)throw Error(String(res.status));
          const blob=await res.blob();
          if(signal.aborted)return;
          if(blob.size!==part.file.size)throw Error('short');
          completed+=blob.size;progress.value=completed;
          if(!cut){output=blob;break}
          status.textContent='Processando '+label+'…';
          const result=await append(worker,blob,part.ranges,index===parts.length-1,signal);
          if(signal.aborted)return;
          if(result.blob){
            ({start,end,duration,skipped}=result);
            output=result.blob;
          }
        }
        if(!output)throw Error('empty');
        form.remove();progress.remove();cancel.remove();
        if(cut)info.textContent='Trecho gerado · '+clock(start)+' – '+clock(end)+(localDate(start)!==localDate(end)?' (dia seguinte)':'');
        status.textContent=cut?'Duração efetiva de '+durationText(duration)+'. '+
          (skipped?'Trechos sem quadro-chave utilizável ficaram de fora. ':'')+'Confira os horários antes de salvar.'
          :'Se o download não começar, toque em Salvar original.';
        saveLink(panel,output,filename(start,'mkv'),(cut?'Salvar trecho':'Salvar original')+' · '+size(output.size),cut?'Compartilhar trecho':null);
        if(!cut)body.querySelector('a').click();
      }catch(error){
        if(signal.aborted)return;
        progress.hidden=cancel.hidden=true;
        for(const field of form.elements)field.disabled=false;
        status.textContent=errors[error.message]||'Falha ao ler o arquivo. Confira a conexão e tente novamente.';
      }finally{worker?.terminate();panel.job=null}
    }
  }
  el('cut').onclick=()=>prepare(true);
  el('download').onclick=()=>prepare(false);
  return {update,reset(forget){close();if(forget)store('favorites',null);el('favorites').classList.remove('hasMarks')}};
}
