import {pref,store} from './player.js?v=240';
import {localDate,shift} from './timeline.js?v=220';

export function shortcutDay(hash,now){
  const today=localDate(now);
  return hash==='#ontem'?shift(today,-1):today;
}

// A GitHub Pages origin can contain other apps. Only touch Sentinela's
// cached scripts, styles and decoders under the current project path.
export async function playerCache(storage,scope,clear=false){
  let bytes=0;
  for(const name of await storage.keys()){
    if(!/^sentinela-web-\d+\.\d+\.\d+$/.test(name))continue;
    const cache=await storage.open(name);
    for(const request of await cache.keys()){
      const url=new URL(request.url);
      if(!url.href.startsWith(scope)||!/[.](js|css|wasm)$/.test(url.pathname))continue;
      if(clear){await cache.delete(request);continue}
      const response=await cache.match(request);
      if(response)bytes+=(await response.blob()).size;
    }
  }
  return bytes;
}

export function settings({remember,actions,resumeButton,lock}){
  const el=id=>document.getElementById(id);
  const panel=el('settings'),status=el('settingsStatus'),clear=el('clearCache');
  const scope=new URL('./',location.href).href;
  let locked=pref('lock',false)===true;
  function protect(){
    if(document.hidden&&locked)lock();
  }
  document.addEventListener('visibilitychange',protect);
  window.addEventListener('storage',event=>{
    if(event.key==='sw-remember')remember.checked=pref('remember',false)===true;
    if(event.key==='sw-marks')resumeButton();
    if(event.key==='sw-favorites')actions.update();
    if(event.key==='sw-lock'){
      locked=pref('lock',false)===true;
      el('lockApp').checked=locked;
      protect();
    }
  });
  async function cacheSize(remove=false){
    clear.disabled=true;
    el('cacheSize').textContent='Calculando…';
    try{
      if(remove)await playerCache(caches,scope,true);
      const bytes=await playerCache(caches,scope);
      el('cacheSize').textContent=bytes?Math.ceil(bytes/1024).toLocaleString('pt-BR')+' KB':'Vazio';
      clear.disabled=!bytes;
      if(remove)status.textContent='Cache do player limpo.';
    }catch{el('cacheSize').textContent='Indisponível neste navegador'}
  }
  function saved(){
    const count=(pref('favorites',[])?.length||0)+Object.keys(pref('marks',{})).length;
    el('savedCount').textContent=count===1?'1 registro':count+' registros';
    el('clearSaved').disabled=!count;
  }
  el('preferences').onclick=()=>{
    status.textContent='';
    el('darkMode').checked=document.documentElement.classList.contains('dark');
    el('keepPosition').checked=remember.checked;
    el('lockApp').checked=locked;
    saved();cacheSize();panel.showModal();
  };
  el('darkMode').onchange=()=>document.querySelector('.theme-toggle').click();
  el('keepPosition').onchange=()=>{
    remember.checked=el('keepPosition').checked;
    remember.onchange();saved();
  };
  el('lockApp').onchange=()=>{
    locked=el('lockApp').checked;
    store('lock',locked);
    status.textContent=pref('lock',null)===locked?'':'Preferência válida apenas nesta aba.';
  };
  clear.onclick=()=>cacheSize(true);
  el('clearSaved').onclick=()=>{
    if(!confirm('Apagar todos os favoritos e posições deste navegador? As gravações no Drive serão mantidas.'))return;
    remember.checked=el('keepPosition').checked=false;
    remember.onchange();store('favorites',null);
    actions.update();resumeButton();saved();
    status.textContent=el('clearSaved').disabled?'Dados apagados. A retomada foi desativada.':'Não foi possível apagar todos os dados.';
  };
  return protect;
}
