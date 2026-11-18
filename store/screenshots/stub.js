// Fake chrome.* API so the real extension pages render outside the extension runtime.
// Storage lives in localStorage under "stub" (shared by every frame on the same origin),
// seeded by shot.html before the frames load.
(() => {
  // Screenshots are taken in one frame: no animations, so switches don't get caught mid-slide.
  const still = document.createElement('style');
  still.textContent = '*, *::after { transition: none !important; }';
  document.documentElement.appendChild(still);
  const read = () => JSON.parse(localStorage.getItem('stub') || '{}');
  const write = s => localStorage.setItem('stub', JSON.stringify(s));
  const listeners = [];
  const notify = changes => listeners.forEach(l => l(changes, 'local'));
  window.chrome = {
    storage: {
      local: {
        get: async k => {
          const s = read();
          if (k == null) return s;
          return Object.fromEntries([].concat(k).filter(x => x in s).map(x => [x, s[x]]));
        },
        set: async o => { write({ ...read(), ...o }); notify(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { newValue: v }]))); },
        remove: async k => { const s = read(); [].concat(k).forEach(x => delete s[x]); write(s); },
      },
      onChanged: { addListener: l => listeners.push(l) },
    },
    runtime: { sendMessage: async () => {}, onMessage: { addListener: l => (window.__msg = l) }, openOptionsPage: () => {} },
    commands: { getAll: async () => [{ name: 'toggle-picker', shortcut: 'Alt+Shift+U' }] },
    tabs: {
      query: async () => [{ id: 1, url: 'https://dailyledger.example/world/ocean-cleanup' }],
      sendMessage: async () => false,
    },
  };
})();
