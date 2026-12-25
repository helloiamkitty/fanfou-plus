(() => {
  window.FFX = window.FFX || {};

  const DEFAULTS = {
    timelineFilter: 'all', // 'all' | 'original' | 'original_and_quote' | 'repost' | 'photo' | 'special'
    dimReposts: true,
    autoLoadEnabled: true,
    imageSize: 'large', // 'off' | 'medium' | 'large' | 'full'
    albumEnhanced: true,
    albumLayout: 'feed', // 'feed' | 'grid'
    specialFollows: [], // [{ id, name, avatar, addedAt }]
  };

  const listeners = new Set();

  function get() {
    return new Promise((resolve) => {
      try {
        chrome.storage.sync.get(DEFAULTS, (items) => {
          if (chrome.runtime.lastError) {
            resolve({ ...DEFAULTS });
            return;
          }
          resolve({ ...DEFAULTS, ...items });
        });
      } catch (_) {
        resolve({ ...DEFAULTS });
      }
    });
  }

  function set(partial) {
    return new Promise((resolve) => {
      try {
        chrome.storage.sync.set(partial, () => resolve());
      } catch (_) {
        resolve();
      }
    });
  }

  function normalizeId(id) {
    return String(id || '').trim();
  }

  function isSpecialFollow(list, id) {
    const target = normalizeId(id).toLowerCase();
    if (!target || !Array.isArray(list)) return false;
    return list.some((u) => normalizeId(u.id).toLowerCase() === target);
  }

  async function toggleSpecialFollow(user) {
    const id = normalizeId(user && user.id);
    if (!id) return { added: false, list: [] };

    const settings = await get();
    const list = Array.isArray(settings.specialFollows) ? [...settings.specialFollows] : [];
    const idx = list.findIndex((u) => normalizeId(u.id).toLowerCase() === id.toLowerCase());

    let added = false;
    if (idx >= 0) {
      list.splice(idx, 1);
      added = false;
    } else {
      list.unshift({
        id,
        name: (user.name || id).trim(),
        avatar: user.avatar || '',
        addedAt: Date.now(),
      });
      added = true;
    }

    await set({ specialFollows: list });
    return { added, list };
  }

  async function removeSpecialFollow(id) {
    const target = normalizeId(id).toLowerCase();
    const settings = await get();
    const list = (settings.specialFollows || []).filter(
      (u) => normalizeId(u.id).toLowerCase() !== target
    );
    await set({ specialFollows: list });
    return list;
  }

  function onChange(cb) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  }

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'sync') return;
      get().then((settings) => {
        listeners.forEach((cb) => {
          try {
            cb(settings, changes);
          } catch (err) {
            console.warn('[FFX] storage listener error:', err);
          }
        });
      });
    });
  }

  window.FFX.storage = {
    DEFAULTS,
    get,
    set,
    onChange,
    isSpecialFollow,
    toggleSpecialFollow,
    removeSpecialFollow,
  };
})();
