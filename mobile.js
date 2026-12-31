// The horizontal swipe belongs to the camera only at the original scale.
export function swipeDirection(dx,dy,width,zoom){
  if(zoom!==1||Math.abs(dx)<Math.max(56,Math.min(120,width*.2))||Math.abs(dx)<1.8*Math.abs(dy))return 0;
  return dx<0?1:-1;
}

export function mobilePlayer(player,notify){
  const el=id=>document.getElementById(id);
  const stage=el('stage'),full=el('full'),rail=el('timeline'),dock=el('railDock');
  const tools=el('railToggle'),tray=el('railTray'),pip=el('pip');
  const landscape=matchMedia('(orientation:landscape)');
  const touch=matchMedia('(pointer:coarse)');
  const expanded=()=>document.fullscreenElement===stage||stage.classList.contains('expanded');
  let automatic=false,watcher,historyEntry=false;
  // Native dialogs and real fullscreen have their own Android back handling.
  // Only intercept a close while a player overlay is actually open.
  function dismiss(){
    if(!tray.hidden)panel(false);
    else if(stage.classList.contains('expanded'))exit();
  }
  function backControl(){
    const needed=!tray.hidden||stage.classList.contains('expanded');
    if('CloseWatcher' in window){
      if(!needed){watcher?.destroy();watcher=null}
      else if(!watcher){
        watcher=new CloseWatcher();
        watcher.onclose=()=>{watcher=null;dismiss()};
      }
    }else if(needed&&!historyEntry){
      history.pushState({...history.state,sentinelaExpanded:true},'');
      historyEntry=true;
    }else if(!needed&&historyEntry){
      historyEntry=false;
      if(history.state?.sentinelaExpanded)history.back();
    }
  }
  window.addEventListener('pagehide',()=>{
    historyEntry=false;
    watcher?.destroy();
    watcher=null;
  });
  window.addEventListener('popstate',()=>{
    if(!historyEntry)return;
    historyEntry=false;
    dismiss();
    backControl();
  });
  function panel(open){
    tray.hidden=!open;
    stage.classList.toggle('withRail',open);
    tools.setAttribute('aria-expanded',String(open));
    backControl();
    player.show();
  }
  function sync(){
    const large=expanded();
    tools.hidden=!large;
    full.setAttribute('aria-label',large?'Sair da tela cheia':'Tela cheia');
    full.setAttribute('aria-pressed',String(large));
    if(!large)panel(false);else backControl();
    const parent=large?tray:dock;
    if(rail.parentElement!==parent)parent.append(rail);
    player.show();
  }
  function exit(){
    automatic=false;
    stage.classList.remove('expanded');
    if(document.fullscreenElement===stage)document.exitFullscreen().catch(()=>{});
    sync();
  }
  full.onclick=async()=>{
    if(expanded())return exit();
    automatic=false;
    if(document.fullscreenEnabled){
      try{await stage.requestFullscreen();return}catch{}
    }
    stage.classList.add('expanded');sync();
  };
  tools.onclick=()=>panel(tray.hidden);
  el('hideRail').onclick=()=>{panel(false);tools.focus()};
  document.addEventListener('fullscreenchange',sync);
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||watcher||document.querySelector('dialog[open]'))return;
    dismiss();
  });
  landscape.addEventListener('change',()=>{
    if(!landscape.matches){if(automatic)exit();return}
    if(!touch.matches||expanded()||!player.ready()||document.hidden||document.pictureInPictureElement||document.querySelector('dialog[open]'))return;
    // Physical rotation is not a user activation. Chrome can reject native fullscreen.
    automatic=true;stage.classList.add('expanded');sync();
  });

  const floating=pictureWindow(document,pip,player,notify);
  player.onDisplayChange=()=>floating.refresh();
  sync();
  return {exit,expanded,closePip:floating.close,reset(){floating.close();exit()}};
}

// A decoded canvas has no PiP API. Pass its local video track to a muted
// video element. Audio stays in the original decoder. No media leaves the tab.
export function pictureWindow(doc,button,player,notify){
  let current=null;
  const possible=!!doc.pictureInPictureEnabled;
  const source=()=>player.display();
  const native=v=>v?.tagName==='VIDEO'&&typeof v.requestPictureInPicture==='function';
  function refresh(){
    const v=source();
    if(current&&v&&current.source!==v&&player.active()){
      // A continuous block change replaces the decoder's canvas.
      if(!current.stream||!v.captureStream)return close();
      const item=current;
      try{
        const old=item.stream;
        item.stream=v.captureStream(30);
        item.source=v;
        item.video.srcObject=item.stream;
        old.getTracks().forEach(track=>track.stop());
        item.video.play().catch(()=>{if(item===current)close()});
      }catch{return close()}
    }
    button.hidden=!possible||(!current&&!native(v)&&!v?.captureStream);
    button.setAttribute('aria-pressed',String(!!current));
    button.setAttribute('aria-label',current?'Fechar janela flutuante':'Abrir janela flutuante');
  }
  function close(){
    const item=current;
    if(!item)return;
    current=null;
    const {video,stream}=item;
    video.removeEventListener('leavepictureinpicture',close);
    if(doc.pictureInPictureElement===video)doc.exitPictureInPicture().catch(()=>{});
    if(stream){
      stream.getTracks().forEach(track=>track.stop());
      video.srcObject=null;video.remove();
    }
    refresh();
  }
  button.onclick=async()=>{
    if(current)return close();
    const v=source();
    if(!v||!player.active()){notify('Inicie a reprodução para usar a janela flutuante.');return}
    let item,timer;
    try{
      const stream=native(v)?null:v.captureStream(30);
      const video=stream?doc.createElement('video'):v;
      current=item={video,stream,source:v};
      video.addEventListener('leavepictureinpicture',close);
      if(stream){
        video.className='pipSource';video.muted=true;video.playsInline=true;
        video.setAttribute('aria-hidden','true');
        doc.body.append(video);video.srcObject=stream;
        await Promise.race([video.play(),new Promise((_,reject)=>{timer=setTimeout(reject,2400)})]);
      }
      if(current!==item)return;
      await video.requestPictureInPicture();
      if(current!==item){
        if(doc.pictureInPictureElement===video)await doc.exitPictureInPicture();
        return;
      }
      refresh();
    }catch{
      if(item&&current!==item)return;
      close();notify('Janela flutuante indisponível. Confira a permissão de PiP do navegador.');
    }finally{clearTimeout(timer)}
  };
  refresh();
  return {refresh,close};
}
