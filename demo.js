(() => {
  const stage = document.querySelector('#demo');
  const video = stage.querySelector('video'), play = stage.querySelector('#demoPlay');
  const range = stage.querySelector('input'), expand = stage.querySelector('#demoFull');
  function render() {
    stage.classList.toggle('playing',!video.paused);
    const t = Math.min(12,video.currentTime);
    range.value=t;
    range.style.setProperty('--played', t / 12 * 100+'%');
    const d = new Date((17.5*3600 + t*450)*1000);
    const label=d.toISOString().slice(11,19);
    stage.querySelector('time').textContent=label;
    range.setAttribute('aria-valuetext',label);
    play.setAttribute('aria-label', video.paused?'Reproduzir demonstração':'Pausar demonstração');
    play.querySelector('path').setAttribute('d',video.paused?'M7 4l13 8-13 8Z':'M6 4h4v16H6ZM14 4h4v16h-4Z');
  }
  function toggle(){
    if(video.paused)video.play().catch(()=>{stage.querySelector('.sample-controls label').textContent='Vídeo indisponível'});
    else video.pause();
  }
  range.oninput=()=>{video.currentTime=Number(range.value);render()};
  for(const event of ['timeupdate','play','pause','ended','seeked'])video.addEventListener(event,render);
  play.onclick=video.onclick=toggle;
  expand.onclick=async()=>{
    if(document.fullscreenElement)return document.exitFullscreen();
    if(document.fullscreenEnabled)try{await stage.requestFullscreen();return}catch{}
    stage.classList.toggle('expanded');
  };
  document.addEventListener('keydown',e=>{if(e.key==='Escape')stage.classList.remove('expanded')});
  render();
})();
if ('IntersectionObserver' in window && !location.hash) {
  const observer=new IntersectionObserver(([entry])=>{
    if(!entry.isIntersecting)return;
    entry.target.classList.add('reveal');
    observer.disconnect();
  });
  observer.observe(document.getElementById('funciona'));
}
