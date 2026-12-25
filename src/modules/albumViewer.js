(() => {
  window.FFX = window.FFX || {};

  const state = {
    initialized: false,
    userId: '',
    userName: '',
    items: [], // [{ photoUrl, thumbUrl, largeUrl, isGif, captionHtml, captionText, stampText, loaded, loading }]
    seenUrls: new Set(),
    nextPageUrl: null,
    loadedPages: 0,
    loadingPage: false,
    queue: [],
    activeFetches: 0,
    maxConcurrency: 3,
    lightboxIndex: -1,
    settings: null,
  };

  let toolbarEl = null;
  let feedEl = null;
  let footerEl = null;
  let lightboxEl = null;
  let scrollObserver = null;

  function parseAlbumDoc(doc, baseUrl) {
    const albumContainer = doc.querySelector('#album') || doc;
    const links = Array.from(
      albumContainer.querySelectorAll('a.photo, td a[href*="/photo/"], a[href*="/photo/"]')
    );

    const extracted = [];
    links.forEach((a) => {
      const href = a.getAttribute('href');
      if (!href || !/\/photo\//i.test(href)) return;
      const photoUrl = new URL(href, baseUrl).href;
      const img = a.querySelector('img');
      if (!img) return;
      const thumbUrl = new URL(img.getAttribute('src') || img.src, baseUrl).href;
      const { largeUrl } = window.FFX.dom.upgradePhotoUrl(thumbUrl);
      const isGif = a.classList.contains('gif') || /\.gif(?:[?@#]|$)/i.test(thumbUrl);
      extracted.push({
        photoUrl,
        thumbUrl,
        largeUrl: largeUrl || thumbUrl,
        isGif,
        captionHtml: '',
        captionText: '',
        stampText: '',
        loaded: false,
        loading: false,
      });
    });

    // Find next page link from .paginator
    let nextPageUrl = null;
    const paginator = doc.querySelector('.paginator');
    if (paginator) {
      const pagLinks = Array.from(paginator.querySelectorAll('a[href]'));
      // 1) Explicit "下一页" / "下页" / rel="next"
      let nextA = pagLinks.find(
        (a) =>
          a.getAttribute('rel') === 'next' ||
          /下一?页|下页|›|»/.test((a.textContent || '').trim())
      );
      // 2) Fallback: link right after li.current
      if (!nextA) {
        const curLi = paginator.querySelector('li.current');
        if (curLi && curLi.nextElementSibling) {
          nextA = curLi.nextElementSibling.querySelector('a[href]');
        }
      }
      if (nextA && !nextA.classList.contains('nolink')) {
        nextPageUrl = new URL(nextA.getAttribute('href'), baseUrl).href;
      }
    }

    return { items: extracted, nextPageUrl };
  }

  function sanitizeCaptionHtml(node, baseUrl) {
    if (!node) return '';
    const clone = node.cloneNode(true);
    clone.querySelectorAll('script, style, iframe').forEach((el) => el.remove());
    clone.querySelectorAll('a[href]').forEach((a) => {
      try {
        a.href = new URL(a.getAttribute('href'), baseUrl).href;
      } catch (_) {
        // ignore invalid href
      }
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    });
    return clone.innerHTML.trim();
  }

  async function fetchPhotoDetails(item) {
    if (item.loaded || item.loading) return;
    item.loading = true;
    try {
      const resp = await fetch(item.photoUrl, { credentials: 'include' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const html = await resp.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');

      const descEl =
        doc.querySelector('#photo p.description') ||
        doc.querySelector('#photo .description') ||
        doc.querySelector('#photo p:not(.view):not(.stamp):not(.op)');
      const stampEl = doc.querySelector('#photo p.stamp') || doc.querySelector('#photo .stamp');
      const viewImg = doc.querySelector('#photo p.view img') || doc.querySelector('#photo img');

      if (viewImg && viewImg.getAttribute('src')) {
        item.largeUrl = new URL(viewImg.getAttribute('src'), item.photoUrl).href;
      }
      if (descEl) {
        item.captionHtml = sanitizeCaptionHtml(descEl, item.photoUrl);
        item.captionText = descEl.textContent.trim();
      } else {
        item.captionText = '（无文字说明）';
      }
      if (stampEl) {
        item.stampText = stampEl.textContent.replace(/\s+/g, ' ').trim();
      }
      item.loaded = true;
    } catch (err) {
      item.captionText = '（加载消息内容失败，点击原页查看）';
      item.loaded = true;
    } finally {
      item.loading = false;
      updateCardDom(item);
      if (state.lightboxIndex >= 0 && state.items[state.lightboxIndex] === item) {
        renderLightboxContent();
      }
    }
  }

  function enqueueDetailFetch(item) {
    if (item.loaded || item.loading) return;
    state.queue.push(item);
    pumpQueue();
  }

  function pumpQueue() {
    while (state.activeFetches < state.maxConcurrency && state.queue.length > 0) {
      const next = state.queue.shift();
      if (!next || next.loaded || next.loading) continue;
      state.activeFetches += 1;
      fetchPhotoDetails(next).finally(() => {
        state.activeFetches -= 1;
        pumpQueue();
      });
    }
  }

  function updateCardDom(item) {
    if (!item.cardEl) return;
    const captionEl = item.cardEl.querySelector('.ffx-album-caption');
    const stampEl = item.cardEl.querySelector('.ffx-album-stamp');
    const imgEl = item.cardEl.querySelector('.ffx-album-img');

    if (imgEl && item.largeUrl && imgEl.src !== item.largeUrl && imgEl.dataset.ffxFallback !== '1') {
      imgEl.src = item.largeUrl;
    }
    if (captionEl) {
      captionEl.classList.remove('is-loading');
      if (item.captionHtml) {
        captionEl.innerHTML = item.captionHtml;
      } else {
        captionEl.textContent = item.captionText || '（无文字说明）';
      }
    }
    if (stampEl) {
      stampEl.textContent = item.stampText || '';
    }
  }

  function createCard(item, index) {
    const { el } = window.FFX.dom;
    const img = el('img', {
      className: 'ffx-album-img',
      src: item.largeUrl,
      alt: '相册图片',
      loading: 'lazy',
    });
    img.addEventListener(
      'error',
      () => {
        img.dataset.ffxFallback = '1';
        if (img.src !== item.thumbUrl) {
          img.src = item.thumbUrl;
        }
      },
      { once: true }
    );

    const mediaChildren = [img];
    if (item.isGif) {
      mediaChildren.push(el('span', { className: 'ffx-gif-tag', textContent: 'GIF' }));
    }

    const card = el('article', { className: 'ffx-album-card' }, [
      el(
        'div',
        {
          className: 'ffx-album-media',
          title: '点击查看大图与完整消息',
          onClick: () => openLightbox(index),
        },
        mediaChildren
      ),
      el('div', { className: 'ffx-album-body' }, [
        el('div', {
          className: 'ffx-album-caption is-loading',
          textContent: '正在加载消息正文...',
        }),
        el('div', { className: 'ffx-album-meta' }, [
          el('span', { className: 'ffx-album-stamp', textContent: '' }),
          el('a', {
            className: 'ffx-album-orig-link',
            href: item.photoUrl,
            target: '_blank',
            rel: 'noopener noreferrer',
            textContent: '原页 ↗',
          }),
        ]),
      ]),
    ]);

    item.cardEl = card;
    return card;
  }

  function appendItems(newItems) {
    if (!feedEl) return;
    let added = 0;
    newItems.forEach((item) => {
      if (state.seenUrls.has(item.photoUrl)) return;
      state.seenUrls.add(item.photoUrl);
      const idx = state.items.length;
      state.items.push(item);
      const card = createCard(item, idx);
      feedEl.appendChild(card);
      enqueueDetailFetch(item);
      added += 1;
    });
    updateToolbarStats();
    updateFooter();
    return added;
  }

  async function loadNextPage() {
    if (state.loadingPage || !state.nextPageUrl) return;
    state.loadingPage = true;
    updateFooter();

    try {
      const targetUrl = state.nextPageUrl;
      const resp = await fetch(targetUrl, { credentials: 'include' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const html = await resp.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const parsed = parseAlbumDoc(doc, targetUrl);
      state.loadedPages += 1;
      state.nextPageUrl = parsed.nextPageUrl !== targetUrl ? parsed.nextPageUrl : null;
      appendItems(parsed.items);
    } catch (err) {
      console.warn('[FFX] Failed to load next album page:', err);
    } finally {
      state.loadingPage = false;
      updateFooter();
    }
  }

  function ensureLightbox() {
    if (lightboxEl && document.contains(lightboxEl)) return lightboxEl;
    const { el } = window.FFX.dom;

    lightboxEl = el('div', { id: 'ffx-lightbox', className: 'ffx-lightbox ffx-hidden' }, [
      el('div', {
        className: 'ffx-lightbox-backdrop',
        onClick: closeLightbox,
      }),
      el('div', { className: 'ffx-lightbox-dialog' }, [
        el('button', {
          type: 'button',
          className: 'ffx-lightbox-close',
          textContent: '×',
          title: '关闭 (Esc)',
          onClick: closeLightbox,
        }),
        el('button', {
          type: 'button',
          className: 'ffx-lightbox-nav ffx-lightbox-prev',
          textContent: '‹',
          title: '上一条 (←)',
          onClick: () => stepLightbox(-1),
        }),
        el('div', { className: 'ffx-lightbox-stage' }, [
          el('img', { className: 'ffx-lightbox-img', alt: '' }),
        ]),
        el('div', { className: 'ffx-lightbox-info' }, [
          el('div', { className: 'ffx-lightbox-caption' }),
          el('div', { className: 'ffx-lightbox-meta' }, [
            el('span', { className: 'ffx-lightbox-stamp' }),
            el('span', { className: 'ffx-lightbox-counter' }),
            el('a', {
              className: 'ffx-lightbox-orig',
              target: '_blank',
              rel: 'noopener noreferrer',
              textContent: '打开原页面 ↗',
            }),
          ]),
        ]),
        el('button', {
          type: 'button',
          className: 'ffx-lightbox-nav ffx-lightbox-next',
          textContent: '›',
          title: '下一条 (→)',
          onClick: () => stepLightbox(1),
        }),
      ]),
    ]);

    document.body.appendChild(lightboxEl);

    document.addEventListener('keydown', (e) => {
      if (state.lightboxIndex < 0) return;
      if (e.key === 'Escape') {
        closeLightbox();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepLightbox(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepLightbox(1);
      }
    });

    return lightboxEl;
  }

  function renderLightboxContent() {
    if (!lightboxEl || state.lightboxIndex < 0) return;
    const item = state.items[state.lightboxIndex];
    if (!item) return;

    if (!item.loaded && !item.loading) {
      fetchPhotoDetails(item);
    }

    const imgEl = lightboxEl.querySelector('.ffx-lightbox-img');
    const captionEl = lightboxEl.querySelector('.ffx-lightbox-caption');
    const stampEl = lightboxEl.querySelector('.ffx-lightbox-stamp');
    const counterEl = lightboxEl.querySelector('.ffx-lightbox-counter');
    const origEl = lightboxEl.querySelector('.ffx-lightbox-orig');
    const prevBtn = lightboxEl.querySelector('.ffx-lightbox-prev');
    const nextBtn = lightboxEl.querySelector('.ffx-lightbox-next');

    imgEl.src = item.largeUrl || item.thumbUrl;
    if (item.captionHtml) {
      captionEl.innerHTML = item.captionHtml;
    } else {
      captionEl.textContent = item.loaded ? item.captionText || '（无文字说明）' : '正在加载消息正文...';
    }
    stampEl.textContent = item.stampText || '';
    counterEl.textContent = `${state.lightboxIndex + 1} / ${state.items.length}`;
    origEl.href = item.photoUrl;

    prevBtn.disabled = state.lightboxIndex <= 0;
    nextBtn.disabled = state.lightboxIndex >= state.items.length - 1 && !state.nextPageUrl;
  }

  function openLightbox(index) {
    ensureLightbox();
    state.lightboxIndex = index;
    lightboxEl.classList.remove('ffx-hidden');
    document.body.classList.add('ffx-no-scroll');
    renderLightboxContent();
  }

  function closeLightbox() {
    state.lightboxIndex = -1;
    if (lightboxEl) lightboxEl.classList.add('ffx-hidden');
    document.body.classList.remove('ffx-no-scroll');
  }

  async function stepLightbox(delta) {
    const nextIdx = state.lightboxIndex + delta;
    if (nextIdx < 0) return;
    if (nextIdx >= state.items.length) {
      if (state.nextPageUrl && !state.loadingPage) {
        await loadNextPage();
        if (nextIdx < state.items.length) {
          state.lightboxIndex = nextIdx;
          renderLightboxContent();
        }
      }
      return;
    }
    state.lightboxIndex = nextIdx;
    renderLightboxContent();
    // Preload next album page when approaching the end
    if (state.items.length - state.lightboxIndex <= 3 && state.nextPageUrl && !state.loadingPage) {
      loadNextPage();
    }
  }

  function updateToolbarStats() {
    if (!toolbarEl) return;
    const statsEl = toolbarEl.querySelector('.ffx-album-stats');
    if (statsEl) {
      statsEl.textContent = `已加载 ${state.loadedPages} 页 · 共 ${state.items.length} 条相册消息`;
    }
  }

  function updateFooter() {
    if (!footerEl) return;
    const btn = footerEl.querySelector('.ffx-album-load-more');
    const info = footerEl.querySelector('.ffx-album-footer-info');

    if (state.loadingPage) {
      if (info) info.textContent = '正在加载下一页相册消息...';
      if (btn) {
        btn.disabled = true;
        btn.textContent = '加载中...';
      }
    } else if (state.nextPageUrl) {
      if (info) info.textContent = '继续向下滚动会自动加载下一页';
      if (btn) {
        btn.disabled = false;
        btn.classList.remove('ffx-hidden');
        btn.textContent = '加载下一页';
      }
    } else {
      if (info) info.textContent = `已展示全部 ${state.items.length} 条相册消息`;
      if (btn) btn.classList.add('ffx-hidden');
    }
  }

  function applyVisibilityAndLayout(settings) {
    const albumEl = document.querySelector('#album');
    if (!albumEl || !toolbarEl || !feedEl || !footerEl) return;

    const enhanced = settings ? settings.albumEnhanced !== false : true;
    const layout = (settings && settings.albumLayout) || 'feed';

    albumEl.classList.toggle('ffx-hidden', enhanced);
    const paginator = document.querySelector('.paginator');
    if (paginator) paginator.classList.toggle('ffx-hidden', enhanced);

    feedEl.classList.toggle('ffx-hidden', !enhanced);
    footerEl.classList.toggle('ffx-hidden', !enhanced);
    feedEl.classList.toggle('is-grid', layout === 'grid');

    const modeBtn = toolbarEl.querySelector('.ffx-album-mode-btn');
    if (modeBtn) {
      modeBtn.textContent = enhanced ? '切回原版相册' : '开启增强相册流';
    }
    toolbarEl.querySelectorAll('.ffx-album-layout-btn').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.layout === layout);
      b.classList.toggle('ffx-hidden', !enhanced);
    });
  }

  function init(pageInfo, settings) {
    state.settings = settings;
    if (!pageInfo || (pageInfo.type !== 'album' && !pageInfo.hasAlbum)) return;

    const albumEl = document.querySelector('#album');
    if (!albumEl) return;

    if (state.initialized) {
      applyVisibilityAndLayout(settings);
      return;
    }

    state.initialized = true;
    state.userId = pageInfo.userId || '';
    const crumbTitle = document.querySelector('#crumb h3');
    state.userName = crumbTitle ? crumbTitle.textContent.trim() : state.userId || '用户';

    const { el } = window.FFX.dom;

    toolbarEl = el('div', { id: 'ffx-album-toolbar', className: 'ffx-album-toolbar' }, [
      el('div', { className: 'ffx-album-title-wrap' }, [
        el('span', { className: 'ffx-album-title', textContent: '📷 增强相册消息流' }),
        el('span', { className: 'ffx-album-stats', textContent: '' }),
      ]),
      el('div', { className: 'ffx-album-controls' }, [
        el('button', {
          type: 'button',
          className: 'ffx-album-btn ffx-album-layout-btn',
          dataset: { layout: 'feed' },
          textContent: '单栏消息流',
          onClick: () => window.FFX.storage.set({ albumLayout: 'feed' }),
        }),
        el('button', {
          type: 'button',
          className: 'ffx-album-btn ffx-album-layout-btn',
          dataset: { layout: 'grid' },
          textContent: '双栏卡片',
          onClick: () => window.FFX.storage.set({ albumLayout: 'grid' }),
        }),
        el('button', {
          type: 'button',
          className: 'ffx-album-btn ffx-album-mode-btn',
          textContent: '切回原版相册',
          onClick: async () => {
            const cur = await window.FFX.storage.get();
            window.FFX.storage.set({ albumEnhanced: !(cur.albumEnhanced !== false) });
          },
        }),
      ]),
    ]);

    feedEl = el('div', { id: 'ffx-album-feed', className: 'ffx-album-feed' });

    footerEl = el('div', { id: 'ffx-album-footer', className: 'ffx-album-footer' }, [
      el('span', { className: 'ffx-album-footer-info', textContent: '' }),
      el('button', {
        type: 'button',
        className: 'ffx-album-btn ffx-album-load-more',
        textContent: '加载下一页',
        onClick: loadNextPage,
      }),
    ]);

    albumEl.parentNode.insertBefore(toolbarEl, albumEl);
    albumEl.parentNode.insertBefore(feedEl, albumEl);
    albumEl.parentNode.insertBefore(footerEl, albumEl);

    // Parse initial page
    const parsed = parseAlbumDoc(document, window.location.href);
    state.loadedPages = 1;
    state.nextPageUrl = parsed.nextPageUrl;
    appendItems(parsed.items);

    applyVisibilityAndLayout(settings);

    // Infinite scroll on enhanced album
    scrollObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (
            entry.isIntersecting &&
            state.settings &&
            state.settings.albumEnhanced !== false &&
            state.nextPageUrl &&
            !state.loadingPage
          ) {
            loadNextPage();
          }
        });
      },
      { rootMargin: '420px 0px' }
    );
    scrollObserver.observe(footerEl);
  }

  window.FFX.albumViewer = {
    init,
  };
})();
