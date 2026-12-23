(() => {
  const el = id => document.getElementById(id);
  const seek = el('seek'), toggle = el('toggle'), view = el('view');
  let player, playing = false, ended = false, dragging = false, ready = false;
  const time = ms => [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60]
    .map(x => String(x).padStart(2,'0')).join(':');
  function fail() {
    ready = false;
    el('hint').textContent = 'Não foi possível reproduzir.';
    parent.postMessage('sentinela:error', location.origin);
  }
  function state(active) {
    playing = active;
    toggle.textContent = active ? 'Pausar' : ended ? 'Rever' : 'Reproduzir';
    el('hint').replaceChildren();
    if (!active) {
      const button = document.createElement('button');
      button.textContent = toggle.textContent;
      button.onclick = () => toggle.click();
      el('hint').append(button);
    }
  }
  window.addEventListener('message', async event => {
    if (event.origin !== location.origin || event.source !== parent || player || !(event.data instanceof File)) return;
    try {
      player = new AVPlayer({
        container: view, enableWorker: false, enableWebGPU: false,
        getWasm(type, codecId, media) {
          const module = type === 'decoder' ? (media === 0 ? 'hevc' : 'aac')
            : type === 'resampler' ? 'resample' : 'stretchpitch';
          return new URL('libmedia/' + module + '.wasm', location.href).href;
        }
      });
      player.on('error', fail);
      player.on('ended', () => { ended = true; state(false); });
      await player.load(event.data);
      const duration = Number(player.getDuration());
      if (!(duration > 0)) throw Error();
      seek.max = duration / 1000;
      ready = true;
      state(false);
      new ResizeObserver(() => player.resize(view.clientWidth, view.clientHeight)).observe(view);
      setInterval(() => {
        if (!ready) return;
        if (!dragging) seek.value = Number(player.currentTime) / 1000;
        el('clock').textContent = time(seek.valueAsNumber * 1000) + ' / ' + time(duration);
      }, 250);
      parent.postMessage('sentinela:ready', location.origin);
    } catch { fail(); }
  });
  toggle.onclick = async () => {
    if (!ready || toggle.disabled) return;
    toggle.disabled = true;
    try {
      if (playing) { await player.pause(); state(false); }
      else {
        if (ended) await player.seek(0n);
        ended = false;
        await player.play();
        await player.resume();
        state(true);
      }
    } catch { fail(); }
    finally { toggle.disabled = false; }
  };
  seek.oninput = () => { dragging = true; };
  seek.onchange = async () => {
    try {
      if (ready) { ended = false; await player.seek(BigInt(Math.round(seek.valueAsNumber * 1000))); }
    } catch { fail(); }
    finally { dragging = false; }
  };
  el('volume').oninput = e => player?.setVolume(e.target.valueAsNumber);
  el('full').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  if (!document.fullscreenEnabled) el('full').hidden = true;
  window.addEventListener('pagehide', () => player?.destroy());
})();
