(() => {
  const root = document.documentElement;
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const icons = {
    dark: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>',
    light: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M20.9 12.5A8.5 8.5 0 0 1 11.5 3a8.7 8.7 0 1 0 9.4 9.5Z"/></svg>'
  };
  let choice = null;
  const read = () => {
    try { choice = localStorage.getItem('sentinela-theme'); }
    catch { choice = null; }
  };
  const apply = () => {
    const dark = choice === 'dark' || (choice !== 'light' && media.matches);
    root.classList.toggle('dark', dark);
    const button = document.querySelector('.theme-toggle');
    if (button) {
      button.innerHTML = icons[dark ? 'dark' : 'light'];
      button.setAttribute('aria-label', dark ? 'Usar tema claro' : 'Usar tema escuro');
      button.title = button.getAttribute('aria-label');
    }
  };
  read();
  apply();
  media.addEventListener?.('change', () => { if (choice !== 'dark' && choice !== 'light') apply(); });
  window.addEventListener('storage', event => {
    if (event.key === 'sentinela-theme') { read(); apply(); }
  });
  document.addEventListener('click', event => {
    if (!event.target.closest('.theme-toggle')) return;
    choice = root.classList.contains('dark') ? 'light' : 'dark';
    try { localStorage.setItem('sentinela-theme', choice); } catch {}
    apply();
  });
})();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
