(() => {
  const network=document.createElement('div');
  network.className='network-state';
  network.setAttribute('role','status');
  network.hidden=true;
  document.body.append(network);
  let hideNetwork;
  function connectivity(){
    clearTimeout(hideNetwork);
    network.hidden=false;
    network.textContent=navigator.onLine?'Conexão restabelecida':'Sem conexão';
    if(navigator.onLine)hideNetwork=setTimeout(()=>network.hidden=true,3000);
  }
  if(!navigator.onLine)connectivity();
  addEventListener('offline',connectivity);
  addEventListener('online',connectivity);
  document.addEventListener('fullscreenchange',()=>{
    (document.fullscreenElement||document.body).append(network);
  });
  const install = document.querySelector('.install-app');
  const standalone = matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)');
  let installed = false, invitation = null, guide;
  const apple = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  function display(){
    const app = standalone.matches || navigator.standalone === true;
    document.documentElement.classList.toggle('installed',app);
    if(install)install.hidden = app || installed || !window.isSecureContext;
    if(app || installed)guide?.close();
  }
  display();
  standalone.addEventListener?.('change',display);
  addEventListener('appinstalled',()=>{ installed=true; invitation=null; display() });
  if(install){
    const manifest=document.querySelector('link[rel="manifest"]').href;
    navigator.getInstalledRelatedApps?.().then(apps=>{
      if(apps.some(app=>app.platform==='webapp'&&app.url===manifest)){
        installed=true;
        display();
      }
    }).catch(()=>{ /* Some browsers expose installation state only in the app. */ });
    addEventListener('beforeinstallprompt',event=>{
      event.preventDefault();
      invitation=event;
      display();
    });
    function instructions(){
      if(!guide){
        guide=document.createElement('dialog');
        guide.className='install-guide';
        guide.setAttribute('aria-labelledby','install-title');
        guide.innerHTML=`<form method="dialog"><button class="icon" aria-label="Fechar">×</button></form>
          <img src="beiral/any-192.png" width="56" height="56" alt="">
          <h2 id="install-title">Instalar o Sentinela</h2>
          <p>Abra suas gravações direto da tela inicial. O acesso ao Drive continua exigindo internet.</p>
          <details><summary>Android · Chrome</summary><ol>
            <li>Abra o menu de três pontos do Chrome.</li>
            <li>Toque em <strong>Instalar aplicativo</strong> ou <strong>Adicionar à tela inicial</strong>.</li>
            <li>Escolha <strong>Instalar</strong>, se disponível, e confirme.</li></ol></details>
          <details><summary>iPhone e iPad · Safari</summary><ol>
            <li>Abra esta página no Safari e toque em <strong>Compartilhar</strong>.</li>
            <li>Escolha <strong>Adicionar à Tela de Início</strong>.</li>
            <li>Ative <strong>Abrir como App da Web</strong>, se disponível, e toque em <strong>Adicionar</strong>.</li></ol></details>
          <details><summary>Computador · Chrome ou Edge</summary><p>Use o ícone de instalação na barra de endereço ou procure a opção de instalar este site no menu do navegador.</p></details>`;
        guide.querySelectorAll('details')[apple?1:/Android/.test(navigator.userAgent)?0:2].open=true;
        document.body.append(guide);
      }
      if(!guide.open)guide.showModal();
    }
    install.onclick=async()=>{
      if(!invitation)return instructions();
      const event=invitation;
      invitation=null;
      install.disabled=true;
      try{
        await event.prompt();
        const result=await event.userChoice;
        if(result.outcome==='accepted'){installed=true;display()}
      }catch{instructions()}
      finally{install.disabled=false}
    };
  }
  const splash=document.getElementById('splash');
  if(splash){
    const hide=()=>{splash.hidden=true};
    setTimeout(hide,Math.max(0,700-performance.now()));
    addEventListener('pageshow',e=>{if(e.persisted)hide()});
  }

  if(!('serviceWorker' in navigator)||!window.isSecureContext)return;
  const sw=navigator.serviceWorker;
  const gate=document.getElementById('gate');
  // Never refresh a signed-in page, an OAuth flow, a video, or an open export.
  const safe=()=>
    (!gate || (!gate.hidden && !document.getElementById('login').disabled)) &&
    !Array.from(document.querySelectorAll('video')).some(video=>!video.paused) &&
    !document.fullscreenElement;
  let requested=false;
  sw.addEventListener('controllerchange',()=>{
    if(requested && safe())location.reload();
    requested=false;
    document.querySelector('.app-update')?.remove();
  });
  function offer(reg){
    if(!sw.controller || !reg.waiting || document.querySelector('.app-update'))return;
    const bar=document.createElement('div');
    bar.className='app-update';
    bar.setAttribute('aria-label','Atualização do aplicativo');
    bar.innerHTML='<span>Nova versão disponível</span><button>Atualizar</button><button aria-label="Adiar atualização">Depois</button>';
    const [apply,later]=bar.querySelectorAll('button');
    apply.onclick=()=>{
      if(!reg.waiting || !safe())return;
      requested=true;
      apply.disabled=true;
      reg.waiting.postMessage('apply-update');
      setTimeout(()=>{requested=false;apply.disabled=false},10000);
    };
    const check=()=>{apply.disabled=requested||!safe()};
    const observer=new MutationObserver(check);
    if(gate)observer.observe(document.getElementById('login'),{attributes:true,attributeFilter:['disabled']});
    const video=document.querySelector('video');
    for(const event of ['play','pause'])video?.addEventListener(event,check);
    const remove=()=>{
      observer.disconnect();
      for(const event of ['play','pause'])video?.removeEventListener(event,check);
      bar.remove();
    };
    later.onclick=remove;
    sw.addEventListener('controllerchange',remove,{once:true});
    (gate || document.body).append(bar);
    check();
  }
  sw.register('./sw.js',{updateViaCache:'none'}).then(reg=>{
    const track=()=>{
      const worker=reg.installing;
      worker?.addEventListener('statechange',()=>{
        if(worker.state==='installed')setTimeout(()=>offer(reg),0);
      });
    };
    track();
    offer(reg);
    reg.addEventListener('updatefound',track);
    let last=Date.now();
    document.addEventListener('visibilitychange',()=>{
      if(!document.hidden && Date.now()-last>3600000){
        last=Date.now();
        reg.update().catch(()=>{});
      }
    });
  }).catch(()=>{ /* The web player remains available without installation. */ });
})();
