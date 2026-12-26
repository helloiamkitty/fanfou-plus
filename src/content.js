(() => {
  const FFX = window.FFX;
  if (!FFX || !FFX.storage || !FFX.dom) return;

  let currentSettings = null;
  let pageInfo = null;
  let refreshTimer = null;

  function getStreamPosts() {
    const stream = document.querySelector('#stream');
    if (!stream) return [];
    return Array.from(stream.querySelectorAll('ol > li')).filter(
      (li) => !li.classList.contains('sys')
    );
  }

  function markActiveTopNav() {
    const navLinks = Array.from(document.querySelectorAll('#navigation li a[href]'));
    if (navLinks.length === 0) return;

    const curPath = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
    let matched = null;

    for (const a of navLinks) {
      a.classList.remove('ffx-nav-active');
      try {
        const linkPath = new URL(a.getAttribute('href'), window.location.origin).pathname.replace(/\/+$/, '') || '/';
        if (curPath === linkPath) {
          matched = a;
          break;
        }
        if (linkPath !== '/' && curPath.startsWith(`${linkPath}/`)) {
          matched = a;
        }
      } catch (_) {
        // ignore invalid href
      }
    }

    if (matched) {
      matched.classList.add('ffx-nav-active');
    }
  }

  function runAll(settings) {
    currentSettings = settings;
    pageInfo = FFX.dom.getPageInfo();

    if (document.body) {
      document.body.classList.toggle('ffx-page-home', pageInfo.type === 'home');
      document.body.classList.toggle('ffx-page-profile', pageInfo.type === 'profile');
    }

    markActiveTopNav();

    // 1. Sidebar special-follow quick access, home sidebar cleanup & profile buttons
    FFX.specialFollow.renderSidebarWidget(settings, pageInfo);
    FFX.specialFollow.renderProfileControls(pageInfo, settings);

    // 2. Timeline enhancements: filter/repost separation, special-follow badges, enlarged photos, auto-load
    if (pageInfo.hasStream) {
      FFX.timelineFilter.applyFilter(settings, pageInfo);
      const posts = getStreamPosts();
      FFX.specialFollow.processPosts(posts, settings, pageInfo);
      FFX.imageEnlarger.processPosts(posts, settings, pageInfo);
      FFX.autoLoad.update(settings);
      if (FFX.browseEnhance) {
        FFX.browseEnhance.update(posts, pageInfo);
      }
    } else {
      FFX.imageEnlarger.applyBodyClass(settings.imageSize);
    }

    // 3. Album enhanced viewer
    if (pageInfo.type === 'album' || pageInfo.hasAlbum) {
      FFX.albumViewer.init(pageInfo, settings);
    }
  }

  function scheduleStreamRefresh() {
    if (refreshTimer) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      if (!currentSettings) return;
      FFX.timelineFilter.applyFilter(currentSettings, pageInfo);
      const posts = getStreamPosts();
      FFX.specialFollow.processPosts(posts, currentSettings, pageInfo);
      FFX.imageEnlarger.processPosts(posts, currentSettings, pageInfo);
      FFX.autoLoad.update(currentSettings);
      if (FFX.browseEnhance) {
        FFX.browseEnhance.update(posts, pageInfo);
      }
    }, 60);
  }

  function hasNewPostNodes(mutations) {
    for (const m of mutations) {
      if (!m.addedNodes || m.addedNodes.length === 0) continue;
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        // Ignore our own injected UI elements
        if (node.className && typeof node.className === 'string' && node.className.includes('ffx-')) {
          continue;
        }
        if (node.tagName === 'LI' || node.tagName === 'OL' || (node.querySelector && node.querySelector('li'))) {
          return true;
        }
      }
    }
    return false;
  }

  function observeTimeline() {
    const stream = document.querySelector('#stream');
    if (stream) {
      const streamObserver = new MutationObserver((mutations) => {
        if (hasNewPostNodes(mutations)) {
          scheduleStreamRefresh();
        }
      });
      streamObserver.observe(stream, { childList: true, subtree: true });
    }

    const pagination = document.querySelector('.pagination');
    if (pagination) {
      let pagTimer = null;
      const pagObserver = new MutationObserver((mutations) => {
        // Ignore mutations on our own elements
        const relevant = mutations.some((m) => {
          const target = m.target;
          if (target && target.closest && target.closest('#ffx-autoload-bar')) return false;
          return true;
        });
        if (!relevant || pagTimer) return;
        pagTimer = setTimeout(() => {
          pagTimer = null;
          if (currentSettings) {
            FFX.autoLoad.update(currentSettings);
          }
        }, 120);
      });
      pagObserver.observe(pagination, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class'],
      });
    }
  }

  function initBackToTop() {
    if (!pageInfo) return;
    const supported =
      pageInfo.hasStream ||
      pageInfo.hasAlbum ||
      pageInfo.type === 'home' ||
      pageInfo.type === 'profile' ||
      pageInfo.type === 'album' ||
      pageInfo.type === 'browse' ||
      pageInfo.type === 'mentions' ||
      pageInfo.type === 'favorites' ||
      pageInfo.type === 'search';
    if (!supported) return;
    if (document.querySelector('#ffx-back-to-top')) return;

    const btn = document.createElement('button');
    btn.id = 'ffx-back-to-top';
    btn.type = 'button';
    btn.className = 'ffx-back-to-top';
    btn.title = '回到顶部';
    btn.setAttribute('aria-label', '回到顶部');
    btn.innerHTML =
      '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M12 4.586l-7.293 7.293 1.414 1.414L11 8.414V20h2V8.414l4.879 4.879 1.414-1.414L12 4.586z"/></svg>';

    btn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    document.body.appendChild(btn);

    let ticking = false;
    const syncVisibility = () => {
      ticking = false;
      const y = window.scrollY || window.pageYOffset || 0;
      btn.classList.toggle('is-visible', y > 320);
    };

    window.addEventListener(
      'scroll',
      () => {
        if (!ticking) {
          ticking = true;
          requestAnimationFrame(syncVisibility);
        }
      },
      { passive: true }
    );
    syncVisibility();
  }

  async function bootstrap() {
    // Skip login / register pages
    if (document.body && document.body.classList.contains('beforelogin')) return;

    const settings = await FFX.storage.get();
    runAll(settings);
    initBackToTop();
    observeTimeline();

    FFX.storage.onChange((nextSettings) => {
      runAll(nextSettings);
    });
  }

  bootstrap();
})();
