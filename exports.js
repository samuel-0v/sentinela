import {clock,localDate,midnight,offsetAt} from './timeline.js?v=220';
import {pref,store} from './player.js?v=240';

const el=id=>document.getElementById(id);
const date=t=>localDate(t).split('-').reverse().join('/');
const size=n=>(n/1e6).toLocaleString('pt-BR',{maximumFractionDigits:1})+' MB';
const filename=(t,ext)=>'sentinela-'+localDate(t)+'-'+clock(t).replaceAll(':','-')+'.'+ext;

// One Drive block can contain several independently timed recordings.
export function interval(file,start,end){
  const first=file.clips.findIndex(c=>c.start<=start&&start<c.end);
  if(first<0||!(end>start))throw Error('range');
  const from=offsetAt(file.clips[first],start);
  for(let i=first;i<file.clips.length;i++){
    const c=file.clips[i];
    if(i>first&&Math.abs(c.start-file.clips[i-1].end)>500)throw Error('gap');
    if(end<=c.end){
      const to=offsetAt(c,end);
      if(!(to>from))throw Error('range');
      return {from:Math.round(from*1000),to:Math.round(to*1000)};
    }
  }
  throw Error('range');
}
function wallTime(file,ms){
  const c=file.clips.findLast(c=>c.offset*1000<=ms)||file.clips[0];
  return c.start+ms-c.offset*1000;
}
function cutInWorker(blob,range,signal){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./trim-worker.js?v=240',import.meta.url),{type:'module'});
    const cancel=()=>finish(null,Error('cancelled'));
    function finish(result,error){
      signal.removeEventListener('abort',cancel);
      worker.terminate();
      if(error)reject(error);else resolve(result);
    }
    signal.addEventListener('abort',cancel,{once:true});
    worker.onerror=()=>finish(null,Error('format'));
    worker.onmessage=({data})=>finish(data,data.error&&Error(data.error));
    worker.postMessage({blob,...range});
  });
}

export function recordingTools({player,current,visit,notify,fileSource}){
  let active;
  function close(){
    if(!active)return;
    const panel=active;active=null;
    panel.job?.ctrl.abort();
    if(panel.url)URL.revokeObjectURL(panel.url);
    panel.dialog.close();panel.dialog.remove();
  }
  function open(title){
    close();
    const dialog=document.createElement('dialog');
    dialog.id='recordTool';dialog.setAttribute('aria-labelledby','recordTitle');
    dialog.innerHTML='<button class="dismiss" aria-label="Fechar">×</button><h2 id="recordTitle"></h2><section></section><p role="status"></p>';
    const panel=active={dialog,body:dialog.querySelector('section'),status:dialog.querySelector('p')};
    dialog.querySelector('h2').textContent=title;
    dialog.querySelector('button').onclick=close;
    dialog.oncancel=e=>{e.preventDefault();close()};
    document.body.append(dialog);dialog.showModal();
    return panel;
  }
  function saveLink(panel,blob,name,label){
    panel.url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.className='action';link.href=panel.url;link.download=name;link.textContent=label;
    panel.body.append(link);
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
        saveLink(panel,blob,filename(time,'png'),'Salvar foto');
        const preview=new Image();preview.alt='Foto da gravação';preview.src=panel.url;
        panel.body.prepend(preview);
        panel.status.textContent=image.width+' × '+image.height+' · PNG';
      },'image/png');
    }catch{fail()}
  };

  function prepare(cut){
    const {file,time}=current();
    if(!file)return;
    const first=Math.ceil(file.clips[0].start/1000)*1000,last=Math.floor(file.clips.at(-1).end/1000)*1000;
    const panel=open(cut?'Recortar vídeo':'Baixar original');
    const {body,status}=panel;
    if(!Number.isSafeInteger(file.size)||file.size<=0||file.size>160e6){
      status.textContent='Tamanho desconhecido ou acima de 160 MB. Use Abrir no Drive para baixar o original.';return;
    }
    const info=document.createElement('p');
    info.textContent=date(first)+' · '+clock(first)+' – '+clock(last)+' · '+size(file.size);
    body.append(info);
    const form=document.createElement('form');
    if(cut){
      form.innerHTML='<div class="range"><label>Início<input name="start" type="time" step="1" required></label><label>Fim<input name="end" type="time" step="1" required></label></div><p>O navegador lê o bloco inteiro e mantém a qualidade e o áudio originais. Confira o início ajustado ao quadro-chave antes de salvar.</p>';
      const t=Math.max(first,Math.min(last-1000,Math.floor(time/1000)*1000));
      form.elements.start.value=clock(t);form.elements.end.value=clock(Math.min(last,t+30000));
    }else form.innerHTML='<p>O arquivo MKV inclui todo o bloco e o áudio disponível, mesmo com o player silenciado.</p>';
    const submit=document.createElement('button');
    submit.className='action';submit.textContent=cut?'Preparar trecho':'Baixar MKV · '+size(file.size);
    form.append(submit);body.append(form);
    const progress=document.createElement('progress');
    progress.hidden=true;progress.max=file.size;progress.setAttribute('aria-label','Leitura do arquivo');body.append(progress);
    form.onsubmit=async e=>{
      e.preventDefault();
      if(submit.disabled)return;
      let range,end;
      if(cut){
        const at=field=>{
          const t=midnight(localDate(first))+field.valueAsNumber;
          return t<first&&t+86400000<=last?t+86400000:t;
        };
        end=at(form.elements.end);
        try{range=interval(file,at(form.elements.start),end)}
        catch(error){
          status.textContent=error.message==='gap'?'Há uma lacuna na gravação. Escolha um período contínuo.':'Escolha início e fim dentro do bloco, com o fim depois do início.';return;
        }
      }
      for(const field of form.elements)field.disabled=true;
      progress.hidden=false;progress.value=0;status.textContent='Lendo o original… Feche para cancelar.';
      const job=panel.job=fileSource(file,false,n=>progress.value=n);
      try{
        const res=await job.download();
        if(!res.ok)throw Error(String(res.status));
        let blob=await res.blob();
        if(active!==panel)return;
        if(blob.size!==file.size)throw Error('short');
        let start=file.start;
        if(cut){
          status.textContent='Preparando trecho no aparelho…';
          const result=await cutInWorker(blob,range,job.ctrl.signal);
          if(active!==panel)return;
          start=wallTime(file,result.start);blob=result.blob;
        }
        form.remove();progress.remove();
        info.textContent=cut?'Trecho gerado · '+clock(start)+' – '+clock(end):info.textContent;
        status.textContent=cut?'Início ajustado ao quadro-chave. Confira o intervalo antes de salvar.':'Se o download não começar, toque em Salvar original.';
        saveLink(panel,blob,filename(start,'mkv'),(cut?'Salvar trecho':'Salvar original')+' · '+size(blob.size));
        if(!cut)body.querySelector('a').click();
      }catch(error){
        if(active!==panel)return;
        progress.hidden=true;
        for(const field of form.elements)field.disabled=false;
        status.textContent=['format','empty'].includes(error.message)?'Não foi possível recortar esse intervalo. Tente outro ou baixe o original.':'Falha ao ler o arquivo. Confira a conexão e tente novamente.';
      }
    };
  }
  el('cut').onclick=()=>prepare(true);
  el('download').onclick=()=>prepare(false);
  return {update,reset(forget){close();if(forget)store('favorites',null);el('favorites').classList.remove('hasMarks')}};
}
