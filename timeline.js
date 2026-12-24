// The Drive preview is cross-origin. Mark the selected file, never a guessed playhead.
(() => {
  'use strict';
  const root = document.getElementById('timeline');
  const hour = 3600000;
  const clock = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  let files = [], selected, choose, origin, duration = 24 * hour;
  root.innerHTML = `
    <div class="scale"><strong>Linha do tempo</strong>
      <div><button type="button">Dia</button><button type="button">Hora</button></div>
    </div>
    <div class="rail"><div class="spans"></div><i></i>
      <input type="range" min="0" step="1" aria-label="Escolher bloco por horário">
    </div>
    <div class="marks" aria-hidden="true"></div>
    <div class="key"><span>Disponível</span><span>Sem gravação</span></div>
    <div class="feedback" role="status"></div>`;
  const get = selector => root.querySelector(selector);
  const input = get('input'), cursor = get('i'), feedback = get('.feedback');
  const [dayButton, hourButton] = root.querySelectorAll('button');
  function mark(time) {
    cursor.style.left = 100 * (time - origin) / duration + '%';
    input.value = Math.floor((time - origin) / 1000);
    input.setAttribute('aria-valuetext', clock.format(time));
  }
  function draw() {
    if (!selected) return;
    const hourly = duration === hour;
    const [h,m] = clock.format(selected.start).split(':').map(Number);
    origin = Math.floor(selected.start / 60000) * 60000 - (m + (hourly ? 0 : h * 60)) * 60000;
    input.max = duration / 1000 - 1;
    dayButton.setAttribute('aria-pressed', String(!hourly));
    hourButton.setAttribute('aria-pressed', String(hourly));
    const bands = [];
    for (const file of files) {
      const left = Math.max(0, (file.start - origin) / duration);
      const right = Math.min(1, (file.end - origin) / duration);
      if (right <= left) continue;
      const band = document.createElement('span');
      band.style.left = left * 100 + '%';
      band.style.width = (right - left) * 100 + '%';
      bands.push(band);
    }
    get('.spans').replaceChildren(...bands);
    get('.marks').replaceChildren(...Array.from({length:5}, (_,n) => {
      const label = document.createElement('span');
      label.textContent = n === 4 && !hourly ? '24:00' : clock.format(origin + n * duration / 4);
      return label;
    }));
    mark(selected.start);
    feedback.textContent = 'Bloco selecionado · ' + clock.format(selected.start) + ' – ' + clock.format(selected.end);
  }
  dayButton.onclick = () => { duration = hour * 24; draw(); };
  hourButton.onclick = () => { duration = hour; draw(); };
  const target = () => origin + Number(input.value) * 1000;
  input.oninput = () => {
    const time = target();
    mark(time);
    feedback.textContent = clock.format(time);
  };
  input.onchange = () => {
    const time = target();
    const file = files.find(f => f.start <= time && time < f.end);
    if (!file) {
      mark(selected.start);
      feedback.textContent = 'Sem gravação às ' + clock.format(time) + '. Seleção mantida.';
    } else if (file.id !== selected.id) choose(file);
    else draw();
  };
  // Arrow keys move by file without downloading the same block again.
  input.onkeydown = event => {
    const delta = {ArrowLeft:1, ArrowRight:-1, ArrowDown:1, ArrowUp:-1}[event.key];
    if (!delta) return;
    event.preventDefault();
    const next = files[files.findIndex(f => f.id === selected.id) + delta];
    if (next) choose(next);
  };
  window.clearTimeline = () => {
    files = []; selected = choose = undefined; duration = 24 * hour;
    feedback.textContent = ''; get('.spans').replaceChildren();
  };
  window.renderTimeline = (list, current, callback) => {
    files = list; selected = current; choose = callback;
    draw();
  };
  window.selectTimeline = file => { selected = file; draw(); };
})();
