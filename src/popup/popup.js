(() => {
  const storage = window.FFX.storage;

  const optAlbumEnhanced = document.getElementById('opt-album-enhanced');
  const optTimelineFilter = document.getElementById('opt-timeline-filter');
  const specialCount = document.getElementById('special-count');
  const specialList = document.getElementById('special-list');
  const specialEmpty = document.getElementById('special-empty');
  const addForm = document.getElementById('add-special-form');
  const addInput = document.getElementById('add-special-id');

  function parseUserId(raw) {
    const val = String(raw || '').trim();
    if (!val) return '';
    try {
      if (/^https?:\/\//i.test(val) || val.includes('fanfou.com/')) {
        const normalized = /^https?:\/\//i.test(val) ? val : `https://${val}`;
        const url = new URL(normalized);
        const segs = url.pathname.split('/').filter(Boolean);
        if (segs[0] === 'album' && segs[1]) return decodeURIComponent(segs[1]);
        if (segs[0]) return decodeURIComponent(segs[0]);
      }
    } catch (_) {
      // fall back to raw
    }
    return val.replace(/^@/, '').replace(/^\/+|\/+$/g, '');
  }

  function renderSpecialFollows(list) {
    const items = Array.isArray(list) ? list : [];
    specialCount.textContent = String(items.length);
    specialList.innerHTML = '';
    specialEmpty.classList.toggle('hidden', items.length > 0);

    items.forEach((user) => {
      const li = document.createElement('li');
      li.className = 'special-item';

      const userLink = document.createElement('a');
      userLink.className = 'special-user';
      userLink.href = `https://fanfou.com/${encodeURIComponent(user.id)}`;
      userLink.target = '_blank';
      userLink.rel = 'noopener';

      if (user.avatar) {
        const img = document.createElement('img');
        img.className = 'special-avatar';
        img.src = user.avatar;
        img.alt = user.name || user.id;
        userLink.appendChild(img);
      } else {
        const fallback = document.createElement('span');
        fallback.className = 'special-avatar special-avatar-fallback';
        fallback.textContent = (user.name || user.id || '?').slice(0, 1).toUpperCase();
        userLink.appendChild(fallback);
      }

      const nameSpan = document.createElement('span');
      nameSpan.className = 'special-name';
      nameSpan.textContent = user.name || user.id;
      userLink.appendChild(nameSpan);

      const actions = document.createElement('div');
      actions.className = 'special-actions';

      const albumLink = document.createElement('a');
      albumLink.className = 'btn-chip';
      albumLink.href = `https://fanfou.com/album/${encodeURIComponent(user.id)}`;
      albumLink.target = '_blank';
      albumLink.rel = 'noopener';
      albumLink.textContent = '相册';

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-del';
      delBtn.title = '移除';
      delBtn.textContent = '×';
      delBtn.addEventListener('click', () => {
        storage.removeSpecialFollow(user.id);
      });

      actions.appendChild(albumLink);
      actions.appendChild(delBtn);

      li.appendChild(userLink);
      li.appendChild(actions);
      specialList.appendChild(li);
    });
  }

  function render(settings) {
    optAlbumEnhanced.checked = settings.albumEnhanced !== false;
    optTimelineFilter.value = settings.timelineFilter || 'all';
    renderSpecialFollows(settings.specialFollows);
  }

  optAlbumEnhanced.addEventListener('change', () => {
    storage.set({ albumEnhanced: optAlbumEnhanced.checked });
  });

  optTimelineFilter.addEventListener('change', () => {
    storage.set({ timelineFilter: optTimelineFilter.value });
  });

  addForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = parseUserId(addInput.value);
    if (!id) return;
    const settings = await storage.get();
    if (!storage.isSpecialFollow(settings.specialFollows, id)) {
      await storage.toggleSpecialFollow({ id, name: id, avatar: '' });
    }
    addInput.value = '';
  });

  storage.get().then(render);
  storage.onChange(render);
})();
