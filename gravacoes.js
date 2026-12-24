(() => {
  'use strict';
  const clientId = '1085435801954-u0dkeqim6tvfvl1uaoi7p7rmag3ite6k.apps.googleusercontent.com';
  const owner = '747ad28b5a8fccb568d4ea7e2005d7f13ccc5b31fdaa1ff7bef7bba4c075e815';
  const el = id => document.getElementById(id);
  const status = text => { el('status').textContent = text; };
  const zone = { timeZone: 'America/Sao_Paulo' };
  const hour = new Intl.DateTimeFormat('pt-BR', { ...zone, hour: '2-digit', minute: '2-digit' });
  const day = el('day');
  const camera = el('camera');
  const localDate = new Intl.DateTimeFormat('sv-SE', zone);
  day.value = localDate.format(new Date());
  let token, client, expiry, request, refreshTimer;
  let mediaRequest, selected, timer;
  const frame = el('video');
  function stopMedia() {
    mediaRequest?.abort();
    clearTimeout(timer);
    frame.onload = null;
    frame.removeAttribute('src');
    frame.hidden = true;
  }
  function clearPlayer() {
    selected = null;
    window.clearTimeline?.();
    stopMedia();
    el('screen').hidden = true;
    el('info').textContent = '';
    el('open').removeAttribute('href');
    el('times').replaceChildren();
  }
  function logout(message) {
    request?.abort();
    clearTimeout(expiry);
    clearTimeout(refreshTimer);
    token = null;
    clearPlayer();
    camera.replaceChildren();
    el('archive').hidden = el('exit').hidden = true;
    el('gate').hidden = false;
    el('login').disabled = el('switch').disabled = !client;
    status(message);
  }
  async function drive(path, params, signal) {
    const url = new URL('https://www.googleapis.com/drive/v3/' + path);
    url.search = new URLSearchParams(params);
    const res = await fetch(url, { signal, cache: 'no-store', headers: { Authorization: 'Bearer ' + token } });
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
  }
  function mode(original) {
    el('original').setAttribute('aria-pressed', String(original));
    el('preview').setAttribute('aria-pressed', String(!original));
  }
  function preview(message = '') {
    if (!selected) return;
    stopMedia();
    mode(false);
    el('info').textContent = message;
    frame.hidden = false;
    frame.src = 'https://drive.google.com/file/d/' + selected.id + '/preview';
  }
  const fallback = () => preview('O original não abriu. Tente a prévia do Drive ou o link abaixo.');
  window.addEventListener('message', e => {
    if (e.origin !== location.origin || e.source !== frame.contentWindow ||
        !selected || !frame.getAttribute('src')?.startsWith('original.html')) return;
    if (e.data === 'sentinela:error') fallback();
    if (e.data === 'sentinela:ready') {
      clearTimeout(timer);
      el('info').textContent = 'Arquivo original pronto para reproduzir.';
    }
  });
  async function original() {
    if (!selected || !token) return;
    stopMedia();
    mode(true);
    mediaRequest = new AbortController();
    const { signal } = mediaRequest;
    const url = 'https://www.googleapis.com/drive/v3/files/' + selected.id + '?alt=media';
    const size = selected.size ? ' (' + Math.ceil(selected.size / 1e6) + ' MB)' : '';
    el('info').textContent = 'Carregando arquivo original' + size + '…';
    timer = setTimeout(fallback, 180000);
    try {
      const res = await fetch(url, { signal, cache: 'no-store', headers: { Authorization: 'Bearer ' + token } });
      if (signal.aborted) return;
      if (res.status === 401) return logout('Sessão expirada. Entre novamente.');
      if (!res.ok) throw Error();
      const blob = await res.blob();
      if (signal.aborted) return;
      if (!blob.size || (selected.size && blob.size !== selected.size)) throw Error();
      const file = new File([blob], 'video.mkv', { type: 'video/x-matroska' });
      el('info').textContent = 'Preparando o vídeo…';
      frame.onload = () => {
        if (!signal.aborted) frame.contentWindow.postMessage(file, location.origin);
      };
      frame.hidden = false;
      frame.src = 'original.html?v=3';
    } catch { if (!signal.aborted) fallback(); }
  }
  el('original').onclick = original;
  el('preview').onclick = () => preview();
  function choose(file, button) {
    selected = file;
    window.selectTimeline?.(file);
    el('open').href = 'https://drive.google.com/file/d/' + file.id + '/view';
    // Drive has no preview readiness flag. Missing metadata suggests processing.
    if (file.processed) preview();
    else original();
    el('times').querySelector('[aria-current]')?.removeAttribute('aria-current');
    button.setAttribute('aria-current', 'true');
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
  async function loadDay(reset = false) {
    if (el('archive').hidden) return;
    clearTimeout(refreshTimer);
    request?.abort();
    if (reset) clearPlayer();
    if (!token || !/^\d{4}-\d\d-\d\d$/.test(day.value)) return status('Escolha uma data.');
    request = new AbortController();
    const { signal } = request;
    const date = day.value;
    const id = camera.value;
    if (!validCamera(id)) return status('Escolha uma câmera.');
    const name = camera.selectedOptions[0].textContent;
    const main = id === 'sala';
    // Older secondary recordings only have the source index.
    const filter = main ? "key='camera_day' and value='" + date + "'" :
      "key='source_camera' and value='" + id + "'";
    if (!selected) status('Consultando o Drive · ' + name + '…');
    const params = {
      q: "trashed = false and 'me' in owners and appProperties has { " + filter + " }",
      fields: 'nextPageToken,files(id,appProperties,ownedByMe,shared,size,videoMediaMetadata(durationMillis))', pageSize: '1000'
    };
    try {
      const files = [];
      do {
        const result = await drive('files', params, signal);
        if (signal.aborted) return;
        for (const f of result.files || []) {
          const props = f.appProperties;
          if (!f.ownedByMe || f.shared || props?.camera_version !== '2' || !/^[\w-]+$/.test(f.id)) continue;
          if ((props.source_camera ?? 'sala') !== id) continue;
          const start = Date.parse(main ? props.camera_bundle_start : props['bundle_' + id]);
          const end = Date.parse(props.camera_bundle_end);
          if (!Number.isFinite(start) || localDate.format(start) !== date) continue;
          if (end > start) files.push({ id: f.id, start, end, size: Number(f.size), processed: Number(f.videoMediaMetadata?.durationMillis) > 0 });
        }
        params.pageToken = result.nextPageToken;
      } while (params.pageToken);
      if (!files.length) {
        clearPlayer();
        return status(name + ' · Nenhuma gravação privada nesta data.');
      }
      files.sort((a,b) => b.start - a.start);
      const list = el('times');
      const buttons = new Map(Array.from(list.children, button => [button.dataset.id, button]));
      let next = list.firstChild;
      for (const file of files) {
        const button = buttons.get(file.id) || document.createElement('button');
        buttons.delete(file.id);
        button.dataset.id = file.id;
        button.textContent = hour.format(file.start) + ' – ' + hour.format(file.end);
        button.onclick = () => choose(file, button);
        if (button !== next) list.insertBefore(button, next);
        next = button.nextSibling;
      }
      for (const button of buttons.values()) button.remove();
      el('screen').hidden = false;
      // Never restart the player or switch modes while this file is still available.
      if (!files.some(file => file.id === selected?.id)) list.firstChild.click();
      window.renderTimeline?.(files, selected, file => {
        const button = Array.from(list.children).find(item => item.dataset.id === file.id);
        if (button) button.click();
      });
      status(name + ' · ' + (files.length === 1 ? '1 gravação' : files.length + ' gravações'));
    } catch (e) {
      if (signal.aborted) return;
      if (e.message === '401') logout('Sessão expirada. Entre novamente.');
      else status('Não foi possível consultar o Drive. Nova tentativa em um minuto.');
    } finally {
      if (!signal.aborted && token) refreshTimer = setTimeout(() => loadDay(), 60000);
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
      await loadDay();
    } catch {
      if (!signal.aborted) logout('Não foi possível confirmar a conta. Tente novamente.');
    }
  }
  el('exit').onclick = () => logout('Você saiu do Sentinela.');
  window.addEventListener('pagehide', () => logout(''));
  el('refresh').onclick = () => loadDay();
  camera.onchange = () => loadDay(true);
  day.onchange = () => loadDay(true);
  if (!clientId) return status('A integração com o Google aguarda configuração.');
  const script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.onerror = () => status('Falha ao carregar o login do Google. Recarregue a página.');
  script.onload = () => {
    client = google.accounts.oauth2.initTokenClient({
      client_id: clientId, scope: 'https://www.googleapis.com/auth/drive.file',
      include_granted_scopes: false, callback: authorized,
      error_callback: () => logout('Login interrompido. Permita a janela do Google e tente novamente.')
    });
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
})();
