(() => {
  window.FFX = window.FFX || {};

  let statusBar = null;
  let lastTriggerAt = 0;
  let lastScrollY = 0;
  let consecutiveLoads = 0;
  let scrollListenerBound = false;
  let isFetching = false;

  const COOLDOWN_MS = 1400;
  const MAX_CONSECUTIVE_LOADS = 6;

  function isBrowsePage() {
    return /^\/browse(?:\/|$)/i.test(window.location.pathname || '');
  }

  function isReloadButton(el) {
    if (!el) return false;
    if (el.classList.contains('more-browse')) return true;
    const onclick = el.getAttribute('onclick') || '';
    return /location\.reload/i.test(onclick);
  }

  function getMoreButton() {
    if (isBrowsePage()) return null;

    const primary = document.querySelector('#pagination-more, .pagination a.more.more-left');
    if (primary && !isReloadButton(primary)) return primary;

    const candidates = Array.from(document.querySelectorAll('.pagination a.more')).filter(
      (a) => !isReloadButton(a)
    );
    if (candidates.length === 0) return null;

    const moreTextBtn = candidates.find((a) => /更多|加载/.test((a.textContent || '').trim()));
    if (moreTextBtn) return moreTextBtn;

    const nonTopBtn = candidates.find((a) => !/顶|刷新|top/i.test((a.textContent || '').trim()));
    return nonTopBtn || null;
  }

  function getPaginatorNextLink() {
    if (isBrowsePage()) return null;
    const paginator = document.querySelector('.paginator');
    if (!paginator) return null;
    const links = Array.from(paginator.querySelectorAll('a[href]'));
    let nextA = links.find(
      (a) =>
        a.getAttribute('rel') === 'next' ||
        /下一?页|下页|›|»/.test((a.textContent || '').trim())
    );
    if (!nextA) {
      const curLi = paginator.querySelector('li.current');
      if (curLi && curLi.nextElementSibling) {
        nextA = curLi.nextElementSibling.querySelector('a[href]');
      }
    }
    if (nextA && !nextA.classList.contains('nolink')) {
      return nextA;
    }
    return null;
  }

  function getTriggerTarget() {
    const moreBtn = getMoreButton();
    if (moreBtn) {
      return { mode: 'more-click', el: moreBtn };
    }
    const nextLink = getPaginatorNextLink();
    if (nextLink && document.querySelector('#stream ol')) {
      return { mode: 'paginator-fetch', el: nextLink };
    }
    return null;
  }

  function isNoMore() {
    const noMore = document.querySelector('.pagination .no-more');
    return Boolean(noMore && noMore.offsetParent !== null);
  }

  function isNearViewport() {
    const anchor = statusBar || document.querySelector('.pagination') || document.querySelector('.paginator');
    if (!anchor) return false;
    const rect = anchor.getBoundingClientRect();
    return rect.top <= window.innerHeight + 360;
  }

  function canTrigger(target) {
    if (!target || !target.el) return false;
    if (isNoMore()) return false;
    if (isFetching) return false;
    if (target.mode === 'more-click' && target.el.classList.contains('loading')) return false;
    if (!isNearViewport()) return false;
    if (Date.now() - lastTriggerAt < COOLDOWN_MS) return false;
    if (consecutiveLoads >= MAX_CONSECUTIVE_LOADS) return false;
    return true;
  }

  async function fetchNextPaginatorPage(nextLink) {
    const streamOl = document.querySelector('#stream ol');
    const paginator = document.querySelector('.paginator');
    if (!streamOl || !paginator || !nextLink) return;

    const url = nextLink.href;
    if (!url) return;

    isFetching = true;
    updateStatusText('正在加载更多...');
    try {
      const resp = await fetch(url, { credentials: 'include' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const html = await resp.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');

      const newItems = Array.from(doc.querySelectorAll('#stream ol > li'));
      newItems.forEach((li) => {
        streamOl.appendChild(document.importNode(li, true));
      });

      const newPaginator = doc.querySelector('.paginator');
      if (newPaginator) {
        paginator.innerHTML = newPaginator.innerHTML;
      } else {
        paginator.innerHTML = '';
      }
    } catch (err) {
      console.warn('[FFX] autoLoad paginator error:', err);
    } finally {
      isFetching = false;
      updateStatusText();
    }
  }

  function triggerLoad(target) {
    if (!canTrigger(target)) return;
    lastTriggerAt = Date.now();
    consecutiveLoads += 1;

    if (target.mode === 'paginator-fetch') {
      fetchNextPaginatorPage(target.el);
      return;
    }

    updateStatusText('正在加载更多...');
    target.el.dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        view: window,
      })
    );
    setTimeout(() => {
      updateStatusText();
    }, 1500);
  }

  function updateStatusText(customText) {
    if (!statusBar) return;
    const label = statusBar.querySelector('.ffx-autoload-label');
    if (!label) return;

    let nextLabel = '向下滚动自动加载更多';
    if (customText) {
      nextLabel = customText;
    } else if (isNoMore() || !getTriggerTarget()) {
      nextLabel = '已经到底啦';
    } else if (consecutiveLoads >= MAX_CONSECUTIVE_LOADS) {
      nextLabel = '继续向下滚动以加载更多';
    }

    if (label.textContent !== nextLabel) {
      label.textContent = nextLabel;
    }
  }

  function ensureStatusBar() {
    const anchor = document.querySelector('.pagination') || document.querySelector('.paginator');
    if (!anchor) return;

    // Hide old numbered .paginator on stream pages once auto-load takes over
    if (anchor.classList.contains('paginator') && document.querySelector('#stream ol')) {
      anchor.classList.add('ffx-hidden');
    }

    if (!statusBar || !document.contains(statusBar)) {
      const { el } = window.FFX.dom;
      statusBar = el('div', { id: 'ffx-autoload-bar', className: 'ffx-autoload-bar' }, [
        el('span', { className: 'ffx-autoload-label', textContent: '向下滚动自动加载更多' }),
      ]);
      anchor.insertAdjacentElement('afterend', statusBar);
    }
    updateStatusText();
  }

  function bindScrollListener() {
    if (scrollListenerBound) return;
    scrollListenerBound = true;

    let scrollTimer = null;
    window.addEventListener(
      'scroll',
      () => {
        const curY = window.scrollY || window.pageYOffset || 0;
        if (curY > lastScrollY + 40) {
          consecutiveLoads = 0;
        }
        lastScrollY = curY;

        if (scrollTimer) return;
        scrollTimer = setTimeout(() => {
          scrollTimer = null;
          const target = getTriggerTarget();
          if (target) triggerLoad(target);
        }, 150);
      },
      { passive: true }
    );
  }

  function update() {
    const target = getTriggerTarget();
    if (!target && !statusBar) return;
    ensureStatusBar();
    bindScrollListener();
    updateStatusText();
  }

  window.FFX.autoLoad = {
    update,
  };
})();
