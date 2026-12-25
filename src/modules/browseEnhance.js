(() => {
  window.FFX = window.FFX || {};

  const CACHE_KEY = 'ffx_follow_cache_v1';
  const CACHE_TTL_MS = 10 * 60 * 1000;
  const MAX_CONCURRENCY = 3;

  let topBarEl = null;
  let bottomBarEl = null;
  let refreshing = false;
  const inflight = new Map();
  const queue = [];
  let activeCount = 0;

  function loadCache() {
    try {
      const raw = sessionStorage.getItem(CACHE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function saveCache(cache) {
    try {
      sessionStorage.setItem(CACHE_KEY, JSON.stringify(cache));
    } catch (_) {
      // ignore quota errors
    }
  }

  function getCachedStatus(userId) {
    const cache = loadCache();
    const entry = cache[userId.toLowerCase()];
    if (!entry) return null;
    if (Date.now() - entry.ts > CACHE_TTL_MS) return null;
    return entry;
  }

  function setCachedStatus(userId, data) {
    const cache = loadCache();
    cache[userId.toLowerCase()] = { ...data, ts: Date.now() };
    saveCache(cache);
  }

  function getOwnUserId() {
    // In Fanfou's top navigation, the second item ("空间") links to /{myUserId}
    const navLinks = Array.from(document.querySelectorAll('#navigation li a'));
    for (const a of navLinks) {
      if (/空间|我的/.test((a.textContent || '').trim())) {
        const id = window.FFX.dom.extractUserIdFromHref(a.getAttribute('href'));
        if (id) return id;
      }
    }
    const userTopLink = document.querySelector('#user_top a[href]');
    if (userTopLink) {
      return window.FFX.dom.extractUserIdFromHref(userTopLink.getAttribute('href'));
    }
    return null;
  }

  async function fetchFollowStatus(userId) {
    const cached = getCachedStatus(userId);
    if (cached) return cached;

    const key = userId.toLowerCase();
    if (inflight.has(key)) return inflight.get(key);

    const promise = new Promise((resolve) => {
      queue.push({ userId, resolve });
      pumpQueue();
    });
    inflight.set(key, promise);
    promise.finally(() => inflight.delete(key));
    return promise;
  }

  function pumpQueue() {
    while (activeCount < MAX_CONCURRENCY && queue.length > 0) {
      const task = queue.shift();
      activeCount += 1;
      runFetchFollowStatus(task.userId)
        .then(task.resolve)
        .catch(() => task.resolve({ status: 'unknown' }))
        .finally(() => {
          activeCount -= 1;
          pumpQueue();
        });
    }
  }

  async function runFetchFollowStatus(userId) {
    const url = window.FFX.dom.getProfileUrl(userId);
    const resp = await fetch(url, { credentials: 'include' });
    if (!resp.ok) return { status: 'unknown' };
    const html = await resp.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');

    const panel = doc.querySelector('#panel') || doc;
    const addLink = panel.querySelector('a[href*="/friend.add/"]');
    const removeLink = panel.querySelector('a[href*="/friend.remove/"]');

    if (addLink) {
      const addUrl = new URL(addLink.getAttribute('href'), window.location.origin).href;
      const tokenAttr =
        addLink.getAttribute('token') ||
        addLink.dataset.token ||
        (doc.querySelector('input[name="token"]') && doc.querySelector('input[name="token"]').value) ||
        '';
      const data = { status: 'not_following', addUrl, token: tokenAttr };
      setCachedStatus(userId, data);
      return data;
    }

    if (removeLink) {
      const data = { status: 'following' };
      setCachedStatus(userId, data);
      return data;
    }

    const relationText = (panel.querySelector('#relation') && panel.querySelector('#relation').textContent) || '';
    if (/正在关注|互相关注|已关注/.test(relationText)) {
      const data = { status: 'following' };
      setCachedStatus(userId, data);
      return data;
    }

    const data = { status: 'unknown' };
    setCachedStatus(userId, data);
    return data;
  }

  async function executeFollow(userId, info) {
    if (!info || !info.addUrl) return false;
    try {
      // Fanfou accepts POST to /friend.add/{id} with action=friend.add & token, or GET with token
      const body = new URLSearchParams();
      body.set('action', 'friend.add');
      body.set('friend', userId);
      if (info.token) body.set('token', info.token);
      body.set('ajax', 'yes');

      const resp = await fetch(info.addUrl, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: body.toString(),
      });

      if (resp.ok) {
        setCachedStatus(userId, { status: 'following' });
        return true;
      }
      return false;
    } catch (err) {
      console.warn('[FFX] follow request failed:', err);
      return false;
    }
  }

  function updateAllButtonsForAuthor(userId, state) {
    const key = userId.toLowerCase();
    document.querySelectorAll(`.ffx-follow-btn[data-user="${CSS.escape(key)}"]`).forEach((btn) => {
      if (state === 'loading') {
        btn.disabled = true;
        btn.textContent = '关注中...';
      } else if (state === 'followed') {
        btn.disabled = true;
        btn.classList.add('is-followed');
        btn.textContent = '已关注';
      } else {
        btn.disabled = false;
        btn.textContent = '+ 关注';
      }
    });
  }

  function attachFollowButton(li, authorId, info) {
    if (li.querySelector('.ffx-follow-btn')) return;
    const authorEl = li.querySelector('a.author');
    if (!authorEl) return;

    const { el } = window.FFX.dom;
    const btn = el('button', {
      type: 'button',
      className: 'ffx-follow-btn',
      dataset: { user: authorId.toLowerCase() },
      textContent: '+ 关注',
      title: `关注 ${authorEl.textContent.trim() || authorId}`,
      onClick: async (e) => {
        e.preventDefault();
        e.stopPropagation();
        updateAllButtonsForAuthor(authorId, 'loading');
        const ok = await executeFollow(authorId, info);
        if (ok) {
          updateAllButtonsForAuthor(authorId, 'followed');
        } else {
          // Fallback: open user profile in new tab if AJAX follow was rejected
          updateAllButtonsForAuthor(authorId, 'idle');
          window.open(window.FFX.dom.getProfileUrl(authorId), '_blank', 'noopener');
        }
      },
    });

    authorEl.insertAdjacentElement('afterend', btn);
  }

  function processFollowButtons(posts) {
    const ownId = getOwnUserId();
    const ownKey = ownId ? ownId.toLowerCase() : '';

    posts.forEach((li) => {
      if (li.classList.contains('sys')) return;
      if (li.dataset.ffxFollowChecked === '1') return;
      li.dataset.ffxFollowChecked = '1';

      const authorId = li.dataset.ffxAuthor;
      if (!authorId) return;
      if (ownKey && authorId.toLowerCase() === ownKey) return;

      fetchFollowStatus(authorId).then((info) => {
        if (info && info.status === 'not_following' && document.contains(li)) {
          attachFollowButton(li, authorId, info);
        }
      });
    });
  }

  async function refreshBrowseStream() {
    if (refreshing) return;
    const streamOl = document.querySelector('#stream ol');
    if (!streamOl) {
      window.location.reload();
      return;
    }

    refreshing = true;
    setRefreshLoading(true);
    try {
      const url = window.location.origin + window.location.pathname;
      const resp = await fetch(url, { credentials: 'include', cache: 'no-store' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const html = await resp.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const newOl = doc.querySelector('#stream ol');
      if (!newOl) {
        window.location.reload();
        return;
      }

      streamOl.innerHTML = '';
      Array.from(newOl.children).forEach((child) => {
        streamOl.appendChild(document.importNode(child, true));
      });

      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      console.warn('[FFX] browse refresh failed, reloading page:', err);
      window.location.reload();
    } finally {
      refreshing = false;
      setRefreshLoading(false);
    }
  }

  function setRefreshLoading(loading) {
    document.querySelectorAll('.ffx-browse-refresh-btn').forEach((btn) => {
      btn.disabled = loading;
      btn.classList.toggle('is-loading', loading);
      const label = btn.querySelector('.ffx-refresh-text');
      if (label) {
        label.textContent = loading ? '刷新中...' : '换一批';
      }
    });
  }

  function createRefreshButton() {
    const { el } = window.FFX.dom;
    return el(
      'button',
      {
        type: 'button',
        className: 'ffx-browse-refresh-btn',
        onClick: refreshBrowseStream,
      },
      [
        el('span', { className: 'ffx-refresh-icon', textContent: '↻' }),
        el('span', { className: 'ffx-refresh-text', textContent: '换一批' }),
      ]
    );
  }

  function ensureBrowseBars() {
    const stream = document.querySelector('#stream');
    if (!stream) return;

    const { el } = window.FFX.dom;

    if (!topBarEl || !document.contains(topBarEl)) {
      topBarEl = el('div', { id: 'ffx-browse-bar', className: 'ffx-browse-bar' }, [
        el('div', { className: 'ffx-browse-title-wrap' }, [
          el('span', { className: 'ffx-browse-title', textContent: '随便看看' }),
          el('span', { className: 'ffx-browse-sub', textContent: '广场最新动态' }),
        ]),
        createRefreshButton(),
      ]);
      stream.parentNode.insertBefore(topBarEl, stream);
    }

    if (!bottomBarEl || !document.contains(bottomBarEl)) {
      bottomBarEl = el('div', { id: 'ffx-browse-footer', className: 'ffx-browse-footer' }, [
        createRefreshButton(),
      ]);
      const pag = document.querySelector('.pagination');
      if (pag) {
        pag.insertAdjacentElement('afterend', bottomBarEl);
      } else {
        stream.insertAdjacentElement('afterend', bottomBarEl);
      }
    }
  }

  function update(posts, pageInfo) {
    if (!pageInfo || pageInfo.type !== 'browse') return;
    ensureBrowseBars();
    processFollowButtons(posts);
  }

  window.FFX.browseEnhance = {
    update,
  };
})();
