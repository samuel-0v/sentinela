import {settings,shortcutDay} from './settings.js?v=280';
import {recordingTools} from './exports.js?v=280';
import {mobilePlayer} from './mobile.js?v=260';
import { calendar, recordingDate } from './calendar.js?v=220';
import { neighbour, receive } from './playback.js';
import { RangeSource } from './media.js';
import { createPlayer, pref, store } from './player.js?v=240';
import { localDate, clock, hm, shift, timeline, readClips, offsetAt } from './timeline.js?v=220';

  const clientId = '1085435801954-u0dkeqim6tvfvl1uaoi7p7rmag3ite6k.apps.googleusercontent.com';
  const owner = '747ad28b5a8fccb568d4ea7e2005d7f13ccc5b31fdaa1ff7bef7bba4c075e815';
  const el = id => document.getElementById(id);
const camera=el('camera'), day=el('day'), remember=el('remember');
day.value=day.max=localDate(Date.now());
const status=text=>{el(el('gate').hidden?'status':'loginStatus').textContent=text};
let noticeTimer;
function notify(text){
  el('info').textContent=text;
  const notice=el('notice');
  clearTimeout(noticeTimer);
  notice.hidden=!text||!mobile.expanded();
  notice.textContent=notice.hidden?'':text;
  if(!notice.hidden)noticeTimer=setTimeout(()=>notice.hidden=true,3500);
}
const player=createPlayer({progress,ended,jump,failure,notify,changeCamera});
const mobile=mobilePlayer(player,notify);
const rail=timeline(el('timeline'),(clip,t)=>choose(clip,t,true),thumbnail);
const actions=recordingTools({player,notify,fileSource,listDay,
  current:()=>({file:currentFile(),files,time:point,camera:selectedCamera,mode}),
  visit(id,t){
    const clip=id===selectedCamera&&day.value===localDate(t)&&clips.find(c=>c.start<=t&&t<c.end);
    if(clip)choose(clip,t,true);
    else{
      camera.value=id;day.value=localDate(t);
      loadDay(true,t,true);
    }
    el('archive').scrollIntoView();
  }
});
const picker=calendar(el('pickDay'),day,camera,availableDays,()=>loadDay(true));
let token, client, expiry, request, refreshTimer;
let selected,clips=[],files=[],media,warm,point,mode='original',lastWrite=0,watched=false;
let selectedCamera='',movingDay=false;
remember.checked=pref('remember',false)===true;
const marks=()=>pref('marks',{});
const currentFile=()=>selected?.file;
function save(force=false){
  if(!watched||!remember.checked||!selected||mode!=='original'||!player.ready()||!Number.isFinite(point))return;
  if(!force&&Date.now()-lastWrite<5000)return;
  const saved=marks();
  saved[selectedCamera]=Math.floor(point);
  store('marks',saved);lastWrite=Date.now();resumeButton();
}
function resumeButton(){
  const row=document.querySelector('.resume');
  const parent=el('screen').hidden?el('emptyResume'):document.querySelector('.watch');
  if(row.parentElement!==parent)parent.append(row);
  const t=marks()[camera.value];
  const btn=el('continue');
  btn.hidden=!remember.checked||!Number.isFinite(t)||t>Date.now()||t<=0;
  if(btn.hidden)return;
  btn.textContent='Continuar · '+localDate(t).slice(5).split('-').reverse().join('/')+' '+clock(t);
  btn.onclick=()=>{day.value=localDate(t);loadDay(true,t,true)};
}
remember.onchange=()=>{
  store('remember',remember.checked);
  if(remember.checked)save(true);else store('marks',null);
  resumeButton();
};
const protect=settings({remember,actions,resumeButton,lock(){
  if(!el('archive').hidden)logout('Aplicativo bloqueado. Entre novamente para continuar.');
}});
function cancelWarm(){warm?.ctrl.abort();warm=null}
// Only retry an interrupted Original in this tab. A new selection, logout
// or manual retry cancels the pending operation and its timer.
let recovery, retryTimer, pendingDay;
function reconnect(){
  if(!navigator.onLine||!token)return;
  if(pendingDay){
    const args=pendingDay;
    pendingDay=null;
    void loadDay(...args);
  }
  if(!recovery||document.hidden)return;
  const {file,auto,attempt}=recovery;
  if(currentFile()===file && mode==='original')original(auto,false,attempt);
}
window.addEventListener('online',reconnect);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)reconnect()});
window.addEventListener('offline',cancelWarm);
function stopMedia(){
  clearTimeout(retryTimer);recovery=null;
  media?.ctrl.abort();media=null;player.close();
}
function clearPlayer(cross=false,switching=false){
  mobile.closePip();el('cameraTitle').textContent='';
  save(true);stopMedia();cancelWarm();selected=null;point=undefined;watched=false;
  el('clock').textContent='';
  el('continue').hidden=true;el('continue').textContent='';el('continue').onclick=null;
  files=[];clips=[];rail.clear();el('screen').hidden=!cross&&!switching;
  if(switching)player.message('Abrindo outra câmera…');
  if(cross)player.message('Consultando o próximo dia…');
  el('times').replaceChildren();el('open').removeAttribute('href');notify('');
  if(!cross&&!switching)exitFull();
}
function exitFull(){
  mobile.reset();
}
function logout(message,forget=false){
  request?.abort();clearTimeout(expiry);clearTimeout(refreshTimer);
  for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();
  token=null;pendingDay=null;picker.clear();clearPlayer();camera.replaceChildren();syncCameraChoices();
  actions.reset(forget);
  if(forget)store('marks',null);
  el('archive').hidden=el('exit').hidden=true;
  el('status').textContent='';day.value=day.max=localDate(Date.now());
  el('gate').hidden=false;el('login').disabled=el('switch').disabled=!client;
  status(message);
}
  async function drive(path, params, signal) {
    const url = new URL('https://www.googleapis.com/drive/v3/' + path);
    url.search = new URLSearchParams(params);
    const res = await fetch(url, { signal, cache: 'no-store', headers: { Authorization: 'Bearer ' + token } });
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
  }
  const validCamera = id => /^[a-z][a-z0-9_-]{0,31}$/.test(id);
  async function loadCameras(signal) {
    const params = {
      q: "trashed = false and 'me' in owners and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='sentinela_kind' and value='camera' }",
      fields: 'nextPageToken,files(name,appProperties,ownedByMe,shared)', pageSize: '1000'
    };
    const names = new Map();
    do {
      const result = await drive('files', params, signal);
      if (signal.aborted) return;
      for (const folder of result.files || []) {
        const id = folder.appProperties?.sentinela_camera;
        if (id && validCamera(id) && folder.ownedByMe && !folder.shared && folder.name) names.set(id,folder.name);
      }
      params.pageToken = result.nextPageToken;
    } while (params.pageToken);
    // Older installations indexed these cameras without tagged folders.
    if (!names.has('sala')) names.set('sala','Sala');
    if (!names.has('camera2')) names.set('camera2','Câmera 2');
    const sorted = [...names].sort((a,b) => a[1].localeCompare(b[1],'pt-BR'));
    camera.replaceChildren(...sorted.map(([id,name]) => new Option(name,id)));
    camera.value = 'sala';
  }

// A preview uses its own cursor and abort signal. Reuse already-read pages
// without moving the main decoder or borrowing its authorization lifetime.
async function thumbnail(clip,t,host,signal){
  if(!token||!clip.file.size||document.hidden)throw Error('unavailable');
  const job=fileSource(clip.file,true);
  signal.addEventListener('abort',()=>job.ctrl.abort(),{once:true});
  const active=media?.id===clip.file.id?media:warm?.id===clip.file.id?warm:null;
  if(active)for(const [key,page] of active.source.cache)job.source.cache.set(key,page);
  await player.thumbnail(job.source,offsetAt(clip,t),host,signal);
}
function fileSource(file,previewOnly=false,report){
  const ctrl=new AbortController();
  let received=0,reads=0;
  const url='https://www.googleapis.com/drive/v3/files/'+file.id+'?alt=media';
  async function download(start,end){
    if(previewOnly&&(start==null||++reads>6))throw Error('preview-limit');
    const headers={Authorization:'Bearer '+token};
    if(start!=null)headers.Range='bytes='+start+'-'+end;
    for(let attempt=0;attempt<2;attempt++){
      if(ctrl.signal.aborted)throw Error('cancelled');
      const attemptCtrl=new AbortController();
      const abort=()=>attemptCtrl.abort();
      ctrl.signal.addEventListener('abort',abort,{once:true});
      const timeout=setTimeout(abort,start==null?120000:30000);
      try{
        const res=await fetch(url,{headers,signal:attemptCtrl.signal,cache:'no-store',referrerPolicy:'no-referrer'});
        if(res.ok&&(start==null||res.status===206)){
          if(start==null){
            const blob=await receive(res,file.size,(bytes,total)=>{
              report?.(bytes,total);
              if(media?.ctrl===ctrl)player.busy('Baixando arquivo',bytes,total);
            });
            return {ok:true,blob:()=>blob};
          }
          const bytes=await res.arrayBuffer();
          received+=bytes.byteLength;
          if(media?.ctrl===ctrl&&!player.ready())player.busy('Lendo gravação',received);
          return {status:res.status,headers:res.headers,arrayBuffer:()=>bytes};
        }
        if(res.status<500||attempt)return res;
        await res.body?.cancel();
      }catch(e){
        if(ctrl.signal.aborted)throw e;
        if(attempt||!navigator.onLine){
          if(start!=null && (e instanceof TypeError || e.name==='AbortError'||!navigator.onLine))
            throw Error('network');
          throw e;
        }
      }
      finally{clearTimeout(timeout);ctrl.signal.removeEventListener('abort',abort)}
      await new Promise(resolve=>setTimeout(resolve,500));
    }
  }
  return {id:file.id,ctrl,source:new RangeSource(file.size,download,ctrl.signal),download};
}
function switchMode(next){
  mode=next;
  el('photo').disabled=el('favorite').disabled=next==='preview';
  el('original').setAttribute('aria-pressed',String(next==='original'));
  el('preview').setAttribute('aria-pressed',String(next==='preview'));
}
function preview(){
  if(!selected)return;
  save(true);stopMedia();cancelWarm();switchMode('preview');
  exitFull();
  const frame=el('previewFrame');frame.hidden=false;
  frame.src='https://drive.google.com/file/d/'+currentFile().id+'/preview';
  notify('Prévia do Drive · A linha do tempo seleciona o bloco. Use Original para ir ao segundo exato.');
}
function failure(error){
  if(!selected||!media)return;
  if(error.message==='401')return logout('Sessão expirada. Entre novamente.');
  const file=currentFile();
  const whole=media.whole;
  const offline=!navigator.onLine;
  const interrupted=error.message==='network'||(offline&&['player','timeout','decode','start'].includes(error.message));
  if(!whole&&interrupted&&(offline||media.attempt<3)){
    const auto=player.ready()?player.active():media.auto;
    const attempt=offline?0:media.attempt+1;
    stopMedia();cancelWarm();
    recovery={file,auto,attempt};
    const text=offline?'Aguardando conexão':'Reconectando';
    player.message(text+' · '+clock(point),[['Tentar agora',()=>original(auto)]]);
    if(!offline)retryTimer=setTimeout(reconnect,1500*2**(attempt-1));
    return;
  }
  stopMedia();cancelWarm();exitFull();
  if(error.message==='no-range'){
    const mb=file.size?' ('+Math.ceil(file.size/1e6)+' MB)':'';
    player.message('Leitura parcial indisponível.',[['Abrir arquivo inteiro'+mb,()=>original(false,true)],['Prévia do Drive',()=>preview()]]);
    return;
  }
  const messages={
    network:'A conexão com o Drive foi interrompida.',
    start:'O Original não iniciou neste navegador.',
    decode:'Não foi possível decodificar o Original.',
    seek:'Não foi possível ir até este horário.',
    duration:'Duração do arquivo indisponível.',
    player:'O módulo de reprodução não carregou.',
    timeout:'A gravação demorou para abrir.',
    '403':'Acesso ao arquivo negado.',
    '404':'Arquivo não encontrado.',
    '429':'Limite de leitura do Drive atingido.'
  };
  const actions=[['Tentar Original de novo',()=>original(false,whole)]];
  if(!whole&&file.size>0&&!['403','404','429'].includes(error.message))
    actions.push(['Abrir inteiro ('+Math.ceil(file.size/1e6)+' MB)',()=>original(false,true)]);
  player.message(messages[error.message]||'Falha na leitura do Original.',actions);
  notify((error.code?'Original 3.0 · '+error.code+'. ':'')+'Você também pode escolher a prévia do Drive.');
}
async function original(auto=false,whole=false,attempt=0){
  if(!selected||!token)return;
  const file=currentFile();
  // At a continuous boundary keep the last few pages for an immediate rewind.
  const previous=auto&&warm?.id===file.id&&warm.ahead&&media&&!media.whole&&
    files[files.indexOf(file)-1]?.id===media.id ? media : null;
  if(previous){media=null;player.close()}else stopMedia();
  switchMode('original');notify('');
  if(warm?.id===file.id&&!warm.ctrl.signal.aborted){media=warm;warm=null}
  else {cancelWarm();media=fileSource(file)}
  if(previous){warm=previous;warm.ahead=false}
  const job=media;job.whole=whole;job.auto=auto;job.attempt=attempt;
  if(!player.prepared(job.source))player.busy(whole?'Baixando arquivo completo…':'Preparando gravação…');
  let source=job.source;
  if(!(file.size>0)&&!whole)return failure(Error('no-range'));
  if(whole){
    try{
      const res=await job.download();
      if(!res.ok)throw Error(String(res.status));
      const blob=await res.blob();
      if(job!==media)return;
      if(!blob.size||file.size&&blob.size!==file.size)throw Error('incomplete');
      source=new File([blob],'video.mkv',{type:'video/x-matroska'});
    }catch(e){if(media===job)failure(e);return}
  }
  await player.load(source,offsetAt(selected,point),auto);
}
el('preview').onclick=()=>{if(mode!=='preview')preview()};
el('original').onclick=()=>{if(!player.ready())original()};
function highlight(){
  const list=el('times');
  list.querySelector('[aria-current]')?.removeAttribute('aria-current');
  const btn=Array.from(list.children).find(b=>b.dataset.id===currentFile()?.id);
  if(btn){
    btn.setAttribute('aria-current','true');
    if(btn.offsetTop<list.offsetTop+list.scrollTop||btn.offsetTop+btn.offsetHeight>list.offsetTop+list.scrollTop+list.clientHeight)
      list.scrollTop=btn.offsetTop-list.offsetTop;
  }
}
function choose(clip,t=clip.start,auto=false,keepPreview=false){
  const same=currentFile()?.id===clip.file.id;
  const samePlayer=same&&player.ready();
  if(!same){save(true);watched=false;lastWrite=0}
  selected=clip;selectedCamera=camera.value;point=t;
  if(warm&&same&&(warm.ahead?clip.file.end-t>48000:t-clip.file.start>12000))cancelWarm();
  el('open').href='https://drive.google.com/file/d/'+clip.file.id+'/view';
  el('cameraTitle').textContent=camera.selectedOptions[0].textContent;
  rail.move(t,true);highlight();notify('');
  if(keepPreview&&mode==='preview')preview();
  else if(samePlayer){player.message('');player.seek(offsetAt(clip,t),auto)}
  else original(auto);
}
function progress(seconds,duration,playing){
  if(!selected||mode!=='original')return;
  const file=currentFile();
  const row=file.clips.findLast?.(c=>c.offset<=seconds+.001)||
    [...file.clips].reverse().find(c=>c.offset<=seconds+.001)||file.clips[0];
  if(playing&&row!==selected&&row.start-selected.end>2500)
    notify('Intervalo sem gravação. Reprodução retomada às '+clock(row.start)+'.');
  selected=row;
  point=Math.min(row.end-1,row.start+Math.max(0,seconds-row.offset)*1000);
  player.stamp(point);rail.move(point);
  if(!playing)return;
  if(media?.attempt){
    media.playingSince??=performance.now();
    if(performance.now()-media.playingSince>15000)media.attempt=0;
  }
  watched=true;save();
  const target=document.hidden||!navigator.onLine?null:neighbour(files,file,seconds,duration,Number(el('speed').value),navigator.connection);
  if(warm&&warm.id!==target?.file.id)cancelWarm();
  if(!target||warm)return;
  const job=warm=fileSource(target.file);
  job.ahead=target.ahead;
  const {source}=job;
  const last=Math.floor((source.size-1)/source.chunk);
  if(last<2)return; // Don't fetch an entire short recording speculatively.
  // The previous file only needs its header and final seek index.
  const load=target.ahead
    ? player.prepare(source)
    : Promise.all([source.part(0),source.part(last)]);
  load.catch(()=>{if(warm===job)job.ctrl.abort()});
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelWarm()});
function jump(seconds){
  if(!selected||!player.ready())return;
  const t=point+seconds*1000;
  const clip=clips.find(c=>c.start<=t&&t<c.end);
  if(clip)choose(clip,t,player.active());
  else notify('Sem trecho às '+clock(t)+'. Escolha outro horário.');
}
function ended(){
  if(!selected)return;
  const file=currentFile(),next=files[files.indexOf(file)+1];
  const last=file.clips.at(-1).end;
  if(next){
    const first=next.clips[0];
    if(Math.abs(first.start-last)<=2500)choose(first,first.start,true);
    else {
      exitFull();
      player.message('Intervalo sem gravação.',[['Continuar às '+clock(first.start),()=>choose(first,first.start,true)]]);
    }
  }else if(day.value<localDate(Date.now())&&!movingDay){
    day.value=shift(day.value,1);loadDay(true,last,true,true);
  }else {mobile.closePip();notify('Fim das gravações disponíveis.')}
}
function renderList(){
  const list=el('times');
  const old=new Map([...list.children].map(b=>[b.dataset.id,b]));
  let next=list.firstChild;
  for(const file of [...files].reverse()){
    const btn=old.get(file.id)||document.createElement('button');
    old.delete(file.id);btn.dataset.id=file.id;
    btn.textContent=hm(file.start)+' – '+hm(file.end);
    btn.onclick=()=>choose(file.clips[0],file.clips[0].start,player.active(),true);
    if(btn!==next)list.insertBefore(btn,next);next=btn.nextSibling;
  }
  for(const btn of old.values())btn.remove();
  highlight();
}
async function availableDays(id,signal,add){
  if(!validCamera(id))return;
  // Do not request descriptions, filenames or file contents for the calendar.
  const filter=id==='sala'?"key='camera_version' and value='2'":"key='source_camera' and value='"+id+"'";
  const params={q:"trashed = false and 'me' in owners and appProperties has { "+filter+" }",
    fields:'nextPageToken,files(id,appProperties,ownedByMe,shared)',pageSize:'1000'};
  do{
    const result=await drive('files',params,signal);
    add((result.files||[]).map(f=>recordingDate(f,id)).filter(Boolean));
    params.pageToken=result.nextPageToken;
  }while(params.pageToken&&!signal.aborted);
}
async function listDay(date,id,signal){
  const main=id==='sala';
  const filter=main?"key='camera_day' and value='"+date+"'":"key='source_camera' and value='"+id+"'";
  const params={
    q:"trashed = false and 'me' in owners and appProperties has { "+filter+" }",
    fields:'nextPageToken,files(id,description,appProperties,ownedByMe,shared,size)',pageSize:'1000'
  };
  const rows=[];
  do{
    const result=await drive('files',params,signal);
    for(const f of result.files||[]){
      const props=f.appProperties;
      if(recordingDate(f,id)!==date)continue;
      const start=Date.parse(main?props.camera_bundle_start:props['bundle_'+id]);
      const end=Date.parse(props.camera_bundle_end);
      const file={id:f.id,start,end,size:Number(f.size),description:f.description};
      file.clips=readClips(file);delete file.description;
      rows.push(file);
    }
    params.pageToken=result.nextPageToken;
  }while(params.pageToken&&!signal.aborted);
  return rows.sort((a,b)=>a.start-b.start);
}
function changeCamera(direction){
  if(!selected||camera.length<2||!player.ready())return;
  camera.selectedIndex=(camera.selectedIndex+direction+camera.length)%camera.length;
  return loadDay(true,point,player.active(),false,true);
}
// Keep the native selector for large lists and reuse its playback handler.
function syncCameraChoices(){
  const group=el('cameraChoices');
  camera.hidden=camera.length===2;
  group.hidden=!camera.hidden;
  if(group.hidden){group.replaceChildren();return}
  for(const option of camera.options){
    let button=group.children[option.index];
    if(!button){
      button=document.createElement('button');
      button.onclick=()=>{
        if(button.getAttribute('aria-pressed')==='true')return;
        camera.value=button.value;
        camera.dispatchEvent(new Event('change'));
      };
      group.append(button);
    }
    button.value=option.value;
    button.textContent=option.text;
    button.setAttribute('aria-pressed',String(option.selected));
  }
}

async function loadDay(reset=false,target,auto=false,cross=false,switching=false){
  if(el('archive').hidden)return;
  pendingDay=null;
  clearTimeout(refreshTimer);request?.abort();
  if(reset)clearPlayer(cross,switching);
  if(!selected&&!cross)resumeButton();
  const date=day.value,id=camera.value;
  day.max=localDate(Date.now());picker.sync();syncCameraChoices();
  if(!token||!/^\d{4}-\d\d-\d\d$/.test(date)||date>day.max)return status('Escolha uma data até hoje.');
  if(!validCamera(id))return status('Escolha uma câmera.');
  request=new AbortController();
  const {signal}=request;
  const name=camera.selectedOptions[0].textContent;
  el('today').setAttribute('aria-pressed',String(date===day.max));
  el('yesterday').setAttribute('aria-pressed',String(date===shift(day.max,-1)));
  if(!selected)status('Consultando o Drive…');
  movingDay=cross;
  try{
    if(!navigator.onLine)throw Error('offline');
    const result=await listDay(date,id,signal);
    if(signal.aborted)return;
    picker.update(id,date,result.length>0);
    if(!result.length){clearPlayer();resumeButton();return status(name+' · Nenhuma gravação privada nesta data.')}
    const kept=result.find(f=>f.id===currentFile()?.id);
    if(!kept&&selected)clearPlayer();
    files=result;clips=files.flatMap(f=>f.clips);
    el('screen').hidden=false;
    renderList();resumeButton();
    if(kept){
      selected=kept.clips.find(c=>c.start<=point&&point<c.end)||kept.clips[0];
      rail.update(clips);
      if(recovery)recovery.file=kept;
    }else{
      const exact=clips.find(c=>c.start<=target&&target<c.end);
      const clip=exact||(cross?clips[0]:target!=null?clips.find(c=>c.start>=target):null)||files.at(-1).clips[0];
      const t=exact?target:clip.start;
      rail.set(clips,date,t);
      const gap=target!=null&&!exact&&(!cross||Math.abs(clip.start-target)>2500);
      choose(clip,t,auto&&!gap);
      if(gap)exitFull();
      if(gap)notify('Sem gravação às '+clock(target)+'. Trecho disponível às '+clock(t)+'. Toque para assistir.');
    }
    status(name+' · '+files.length+(files.length===1?' gravação':' gravações'));
  }catch(e){
    if(signal.aborted)return;
    if(!navigator.onLine&&e.message!=='401'){
      pendingDay=[reset,target,auto,cross,switching];
      status('Sem conexão. A lista será atualizada quando a internet voltar.');
      return;
    }
    if(cross||switching)clearPlayer();
    if(e.message==='401')logout('Sessão expirada. Entre novamente.');
    else status('Não foi possível consultar o Drive. Nova tentativa em um minuto.');
  }finally{
    if(!signal.aborted&&token&&!pendingDay){
      movingDay=false;
      refreshTimer=setTimeout(()=>loadDay(),60000);
    }
  }
}
  async function authorized(result) {
    if (!result.access_token) return logout('O Google não autorizou o acesso.');
    token = result.access_token;
    expiry = setTimeout(() => logout('Sessão expirada. Entre novamente.'), Number(result.expires_in || 3600) * 1000);
    request = new AbortController();
    const { signal } = request;
    try {
      const { user } = await drive('about', { fields: 'user(permissionId)' }, signal);
      const bytes = new TextEncoder().encode('sentinela-v1:' + user.permissionId);
      const hash = await crypto.subtle.digest('SHA-256', bytes);
      if (signal.aborted) return;
      // The UI check selects the recorder account. Drive enforces access to every file.
      if (Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('') !== owner)
        return logout('Escolha a mesma conta Google configurada no Sentinela Connect para salvar as gravações.');
      await loadCameras(signal);
      if (signal.aborted) return;
      el('gate').hidden = true;
      el('exit').hidden = el('archive').hidden = false;
      protect();
      if(signal.aborted)return;
      day.value=shortcutDay(location.hash,Date.now());
      actions.update();
      await loadDay();
    } catch {
      if (!signal.aborted) logout('Não foi possível confirmar a conta. Tente novamente.');
    }
  }
  el('exit').onclick=()=>logout('Você saiu do Sentinela.',true);
  window.addEventListener('pagehide',()=>logout(''));
  el('refresh').onclick=()=>loadDay();
  camera.onchange=()=>loadDay(true,point,player.active());
  day.onchange=()=>loadDay(true);
  el('today').onclick=()=>{day.value=localDate(Date.now());loadDay(true)};
  el('yesterday').onclick=()=>{day.value=shift(localDate(Date.now()),-1);loadDay(true)};
  if (!clientId) status('A integração com o Google aguarda configuração.');
  const script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.onerror = () => {
    status('Falha ao carregar o login do Google. Recarregue a página.');
    window.addEventListener('online',()=>{
      if(!client)location.reload();
    },{once:true});
  };
  script.onload = () => {
    client = google.accounts.oauth2.initTokenClient({
      client_id: clientId, scope: 'https://www.googleapis.com/auth/drive.file',
      include_granted_scopes: false, callback: authorized,
      error_callback: () => logout('Login interrompido. Permita a janela do Google e tente novamente.')
    });
    status('');
    el('login').disabled = el('switch').disabled = false;
    el('login').onclick = () => connect('');
    el('switch').onclick = () => connect('select_account');
    function connect(prompt) {
      el('login').disabled = el('switch').disabled = true;
      status('Confirme sua conta na janela do Google.');
      client.requestAccessToken({ prompt });
    }
  };
  document.head.append(script);
