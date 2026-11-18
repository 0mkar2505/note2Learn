(function () {
  const key = 'note2learn-theme';
  const root = document.documentElement;
  let saved = 'light';
  try {
    saved = localStorage.getItem(key) || 'light';
  } catch {}
  root.dataset.theme = saved === 'dark' ? 'dark' : 'light';

  function updateButtons() {
    document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
      button.setAttribute('aria-checked', String(root.dataset.theme === 'dark'));
      button.title =
        root.dataset.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
    });
  }

  function setTheme(theme, remember) {
    root.dataset.theme = theme === 'dark' ? 'dark' : 'light';
    updateButtons();
    if (remember) {
      try {
        localStorage.setItem(key, root.dataset.theme);
      } catch {}
    }
  }

  function setup() {
    updateButtons();
    document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
      button.addEventListener('click', () => {
        setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark', true);
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setup, { once: true });
  } else setup();

  window.addEventListener('storage', (event) => {
    if (event.key === key) setTheme(event.newValue, false);
  });

  window.addEventListener('pageshow', (event) => {
    updateButtons();
    if (!event.persisted) return;
    const main = document.querySelector('main');
    if (
      main &&
      !main.closest('[hidden]') &&
      typeof main.animate === 'function' &&
      !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      main.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180 });
    }
  });
})();
