(() => {
  window.FFX = window.FFX || {};

  const RESERVED_PATHS = new Set([
    '',
    'home',
    'mentions',
    'privatemsg',
    'favorites',
    'friends',
    'followers',
    'album',
    'photo',
    'photos',
    'statuses',
    'search',
    'browse',
    'settings',
    'login',
    'logout',
    'register',
    'reset',
    'finder',
    'invites',
    'apps',
    'q',
    'rsd',
    'help',
    'about',
    'privacy',
    'agreement',
    'oauth',
    'api',
  ]);

  function extractUserIdFromHref(href) {
    if (!href) return null;
    try {
      const url = new URL(href, window.location.origin);
      if (!/fanfou\.com$/i.test(url.hostname)) return null;
      const segments = url.pathname.split('/').filter(Boolean);
      if (segments.length === 0) return null;
      const first = decodeURIComponent(segments[0]);
      if (RESERVED_PATHS.has(first.toLowerCase())) {
        if ((first === 'album' || first === 'favorites' || first === 'friends' || first === 'followers') && segments[1]) {
          return decodeURIComponent(segments[1]);
        }
        return null;
      }
      // Avoid paths like /p.2 or /foo.html
      if (/^p\.\d+$/i.test(first)) return null;
      return first;
    } catch (_) {
      return null;
    }
  }

  function getPageInfo() {
    const pathname = window.location.pathname || '/';
    const segments = pathname.split('/').filter(Boolean).map((s) => {
      try {
        return decodeURIComponent(s);
      } catch (_) {
        return s;
      }
    });

    const first = (segments[0] || '').toLowerCase();
    const hasStream = Boolean(document.querySelector('#stream'));
    const hasPanel = Boolean(document.querySelector('#panel'));
    const hasAlbum = Boolean(document.querySelector('#album'));

    if (first === 'album' && segments[1]) {
      return {
        type: 'album',
        userId: segments[1],
        hasStream,
        hasAlbum,
      };
    }

    if (first === 'photo' && segments[1]) {
      return {
        type: 'photo',
        photoId: segments[1],
        hasStream,
      };
    }

    if (first === 'home' || pathname === '/') {
      return {
        type: 'home',
        hasStream,
      };
    }

    if (first === 'mentions' || first === 'browse' || first === 'search' || first === 'favorites') {
      return {
        type: first,
        hasStream,
      };
    }

    if (segments[0] && !RESERVED_PATHS.has(first) && hasPanel) {
      const nameEl = document.querySelector('#panel h1');
      const avatarEl =
        document.querySelector('#avatar img') ||
        document.querySelector('#user_top img') ||
        document.querySelector('#crumb a.avatar img');
      return {
        type: 'profile',
        userId: segments[0],
        userName: nameEl ? nameEl.textContent.trim() : segments[0],
        avatar: avatarEl ? avatarEl.src : '',
        hasStream,
      };
    }

    return {
      type: 'other',
      hasStream,
      hasAlbum,
    };
  }

  function upgradePhotoUrl(src) {
    if (!src) return { largeUrl: '', originalUrl: '' };
    let upgraded = src;

    // Fanfou classic CDN uses /ff/m0/... (small thumbnail) vs /ff/n0/... (normal ~596px)
    if (/\/m0\//i.test(upgraded)) {
      upgraded = upgraded.replace(/\/m0\//i, '/n0/');
    }

    // Some Fanfou CDN images append @120w_120h_1l.jpg or @100w_1l.jpg resize suffixes
    if (/@\d+w[^/?#]*$/i.test(upgraded)) {
      // Keep animated gif untouched if it's .gif@...
      if (/\.gif@/i.test(upgraded)) {
        upgraded = upgraded.replace(/@[^/?#]+$/, '');
      } else {
        upgraded = upgraded.replace(/@\d+w[^/?#]*$/i, '@596w_1l.jpg');
      }
    }

    return {
      largeUrl: upgraded,
      originalUrl: src,
    };
  }

  function classifyPost(li) {
    if (!li) {
      return {
        type: 'original',
        hasPhoto: false,
        authorId: null,
        authorName: null,
        authorAvatar: null,
      };
    }

    const contentEl = li.querySelector('span.content');
    const stampEl = li.querySelector('span.stamp');
    const authorEl = li.querySelector('a.author');
    const avatarLink = li.querySelector('a.avatar');
    const avatarImg = li.querySelector('a.avatar img');

    let authorId = null;
    let authorName = null;
    if (authorEl) {
      authorId = extractUserIdFromHref(authorEl.getAttribute('href'));
      authorName = authorEl.textContent.trim();
    } else if (avatarLink) {
      authorId = extractUserIdFromHref(avatarLink.getAttribute('href'));
      authorName = avatarLink.getAttribute('title') || (avatarImg && avatarImg.alt) || authorId;
    } else {
      // On a user profile page, posts may not repeat a.author
      const page = getPageInfo();
      if (page.type === 'profile') {
        authorId = page.userId;
        authorName = page.userName;
      }
    }

    const hasPhoto = Boolean(li.querySelector('a.photo'));

    // Extract clean text without photo element text
    let text = '';
    if (contentEl) {
      const clone = contentEl.cloneNode(true);
      clone.querySelectorAll('a.photo').forEach((node) => node.remove());
      text = (clone.textContent || '').replace(/\u00a0/g, ' ').trim();
    }

    const stampText = stampEl ? (stampEl.textContent || '') : '';
    const hasStampRepost = /转自/.test(stampText);

    // Pure repost: starts directly with 转@ / RT@ / RT @ / 「@
    const isPureRepost = /^(?:转\s*@|RT\s*@|「\s*@)/i.test(text);
    // Quote repost: contains 转@ / RT@ after author's own words, or stamp says 转自
    const hasRepostMarker = /(?:转\s*@|RT\s*@)/i.test(text);

    let type = 'original';
    if (isPureRepost) {
      type = 'pure-rt';
    } else if (hasRepostMarker || hasStampRepost) {
      type = 'quote-rt';
    }

    return {
      type,
      hasPhoto,
      authorId,
      authorName,
      authorAvatar: avatarImg ? avatarImg.src : '',
    };
  }

  function getAlbumUrl(userId) {
    if (!userId) return '#';
    return `${window.location.origin}/album/${encodeURIComponent(userId)}`;
  }

  function getProfileUrl(userId) {
    if (!userId) return '#';
    return `${window.location.origin}/${encodeURIComponent(userId)}`;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([k, v]) => {
      if (v === null || v === undefined || v === false) return;
      if (k === 'className') {
        node.className = v;
      } else if (k === 'textContent') {
        node.textContent = v;
      } else if (k === 'innerHTML') {
        node.innerHTML = v;
      } else if (k === 'dataset' && typeof v === 'object') {
        Object.entries(v).forEach(([dk, dv]) => {
          node.dataset[dk] = dv;
        });
      } else if (k.startsWith('on') && typeof v === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else {
        node.setAttribute(k, v === true ? '' : String(v));
      }
    });
    const list = Array.isArray(children) ? children : [children];
    list.forEach((child) => {
      if (child === null || child === undefined || child === false) return;
      if (typeof child === 'string' || typeof child === 'number') {
        node.appendChild(document.createTextNode(String(child)));
      } else {
        node.appendChild(child);
      }
    });
    return node;
  }

  window.FFX.dom = {
    RESERVED_PATHS,
    extractUserIdFromHref,
    getPageInfo,
    upgradePhotoUrl,
    classifyPost,
    getAlbumUrl,
    getProfileUrl,
    escapeHtml,
    el,
  };
})();
