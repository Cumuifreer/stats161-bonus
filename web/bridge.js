(() => {
  const { saved, study, game, token, group } = window.boardConfig;
  // Private storage view per board. Original saves never cross a study session.
  const storage = { ...(saved.storage || {}) };
  const api = {
    getItem: (k) => storage[k] ?? null,
    setItem: (k, v) => {
      storage[k] = String(v);
    },
    removeItem: (k) => {
      delete storage[k];
    },
    clear: () => Object.keys(storage).forEach((k) => delete storage[k]),
    key: (i) => Object.keys(storage)[i] ?? null,
    get length() {
      return Object.keys(storage).length;
    }
  };
  Object.defineProperty(window, 'localStorage', { value: api });
  if ('serviceWorker' in navigator)
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        controller: null,
        addEventListener() {},
        register() {
          return Promise.reject(Error('Local study mode'));
        }
      }
    });
  window.addEventListener(
    'click',
    (e) => {
      if (e.composedPath().some((el) => el?.matches?.('a[href]'))) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true
  );
  if (!study) return;
  let valid = saved.valid || 0,
    invalid = saved.invalid || 0,
    ended = false,
    busy = false,
    previous = '';
  const lab = (window.lab = {
    saved,
    move(ok) {
      ok ? valid++ : invalid++;
    },
    read: () => ({}),
    capture: () => null
  });
  const restrictions = {
    water: { buttons: '#btn-restart,#btn-next,#btn-share2', keys: ['r'] },
    gems: { buttons: '#restart', keys: [] },
    2048: {
      buttons:
        '.ai-toggle,.restart-button,.grid-size-selector,.settings-bar,.shortcuts-hint,.retry-button,.keep-playing-button',
      keys: ['a', 'r', 'n']
    },
    retro: {
      buttons:
        '.prev,.next,.reset,.hamburger,.collection-name,[data-id="show-solution"],[data-id="choose-collection"]',
      keys: ['s', 'r', 'n', 'p', 'c', '.', ',']
    }
  }[game];
  function intercept(e) {
    if (
      ended ||
      valid + invalid >= 12 ||
      lab.read()?.terminal ||
      (e.type === 'click'
        ? e.composedPath().some((el) => el?.matches?.(restrictions.buttons))
        : restrictions.keys.includes(e.key?.toLowerCase()))
    ) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }
  for (const type of ['click', 'keydown', 'keyup']) window.addEventListener(type, intercept, true);
  window.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent =
      restrictions.buttons + '{display:none!important}' + (game === '2048' ? 'body{zoom:.78}' : '');
    document.head.append(style);
  });
  function packet() {
    const state = lab.capture();
    const metrics = { valid, invalid, ...lab.read() };
    const checkpoint = state === null ? null : { storage, valid, invalid, game: state };
    return { metrics, checkpoint };
  }
  // Only the human host uses this on an explicit Save & exit, including during a bomb animation.
  lab.pausePacket = async () => {
    let p = packet();
    for (let i = 0; !p.checkpoint && i < 40; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      p = packet();
    }
    return p;
  };
  const endpoint = '/api/board/' + token;
  async function tick() {
    if (busy || ended || document.hidden) return;
    busy = true;
    try {
      const p = packet(),
        signature = JSON.stringify(p.checkpoint);
      if (signature === previous || group === 'ai') delete p.checkpoint;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(p)
      });
      if (!response.ok) return;
      const out = await response.json();
      previous = signature;
      ended = out.ended;
      if (parent !== window) parent.postMessage({ kind: 'board-progress', ...out }, location.origin);
    } catch {
    } finally {
      busy = false;
    }
  }
  // Flush completed inputs before a participant navigates away.
  window.addEventListener('pagehide', () => {
    if (!ended)
      navigator.sendBeacon(endpoint, new Blob([JSON.stringify(packet())], { type: 'application/json' }));
  });
  window.addEventListener('load', tick);
  setInterval(tick, 500);
  window.addEventListener('keydown', () => setTimeout(tick, 0));
  window.addEventListener('click', () => setTimeout(tick, 0));
})();
