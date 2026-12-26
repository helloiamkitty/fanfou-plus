(() => {
  window.FFX = window.FFX || {};

  let lightboxEl = null;
  let lightboxItems = [];
  let lightboxIndex = -1;
  let delegateBound = false;

  function applyBodyClass() {
    if (document.body) {
      document.body.classList.add('ffx-modern');
    }
  }

  function isImageUrl(url) {
    if (!url) return false;
    return /\.(?:jpe?g|png|gif|webp)(?:[@?#]|$)/i.test(url) || /\/ff\/[mnl]0\//i.test(url);
  }

  function stripResizeSuffix(url) {
    if (!url) return '';
    return url.replace(/@\d+w[^/?#]*$/i, '');
  }

  function resolvePhotoMeta(link) {
    const img = link.querySelector('img');
    const href = link.href || '';
    const nameAttr = link.getAttribute('name') || '';

    const origPageUrl = /^\/photo\//i.test(nameAttr)
      ? new URL(nameAttr, window.location.origin).href
      : href;

    const currentImgSrc = (img && img.src) || '';
    const origImgSrc = (img && img.dataset.ffxOrigSrc) || currentImgSrc;

    let primaryUrl = currentImgSrc;
    let fallbackUrl = currentImgSrc;

    if (isImageUrl(href)) {
      primaryUrl = stripResizeSuffix(href);
      fallbackUrl = href;
    } else if (currentImgSrc) {
      const { largeUrl } = window.FFX.dom.upgradePhotoUrl(origImgSrc);
      primaryUrl = stripResizeSuffix(largeUrl || currentImgSrc);
      fallbackUrl = largeUrl || currentImgSrc;
    }

    // Extract caption & stamp from parent post <li>
    const li = link.closest('li');
    let captionText = '';
    let stampText = '';
    if (li) {
      const contentEl = li.querySelector('span.content');
      if (contentEl) {
        const clone = contentEl.cloneNode(true);
        clone.querySelectorAll('a.photo').forEach((n) => n.remove());
        captionText = (clone.textContent || '').replace(/\s+/g, ' ').trim();
      }
      const stampEl = li.querySelector('span.stamp');
      if (stampEl) {
        stampText = (stampEl.textContent || '').replace(/\s+/g, ' ').trim();
      }
    }

    return {
      link,
      primaryUrl,
      fallbackUrl,
      origImgSrc,
      origPageUrl,
      captionText,
      stampText,
    };
  }

  function ensureLightbox() {
    if (lightboxEl && document.contains(lightboxEl)) return lightboxEl;
    const { el } = window.FFX.dom;

    lightboxEl = el('div', { id: 'ffx-stream-lightbox', className: 'ffx-lightbox ffx-hidden' }, [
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
          title: '上一张 (←)',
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
          title: '下一张 (→)',
          onClick: () => stepLightbox(1),
        }),
      ]),
    ]);

    document.body.appendChild(lightboxEl);

    document.addEventListener('keydown', (e) => {
      if (lightboxIndex < 0) return;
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

  function renderLightbox() {
    if (!lightboxEl || lightboxIndex < 0) return;
    const item = lightboxItems[lightboxIndex];
    if (!item) return;

    const imgEl = lightboxEl.querySelector('.ffx-lightbox-img');
    const captionEl = lightboxEl.querySelector('.ffx-lightbox-caption');
    const stampEl = lightboxEl.querySelector('.ffx-lightbox-stamp');
    const counterEl = lightboxEl.querySelector('.ffx-lightbox-counter');
    const origEl = lightboxEl.querySelector('.ffx-lightbox-orig');
    const prevBtn = lightboxEl.querySelector('.ffx-lightbox-prev');
    const nextBtn = lightboxEl.querySelector('.ffx-lightbox-next');

    imgEl.onerror = () => {
      if (item.fallbackUrl && imgEl.src !== item.fallbackUrl) {
        imgEl.src = item.fallbackUrl;
      } else if (item.origImgSrc && imgEl.src !== item.origImgSrc) {
        imgEl.src = item.origImgSrc;
      }
    };
    imgEl.src = item.primaryUrl || item.fallbackUrl || item.origImgSrc;

    captionEl.textContent = item.captionText || '';
    captionEl.classList.toggle('ffx-hidden', !item.captionText);
    stampEl.textContent = item.stampText || '';
    counterEl.textContent = lightboxItems.length > 1 ? `${lightboxIndex + 1} / ${lightboxItems.length}` : '';
    origEl.href = item.origPageUrl || '#';

    const showNav = lightboxItems.length > 1;
    prevBtn.classList.toggle('ffx-hidden', !showNav);
    nextBtn.classList.toggle('ffx-hidden', !showNav);
    prevBtn.disabled = lightboxIndex <= 0;
    nextBtn.disabled = lightboxIndex >= lightboxItems.length - 1;
  }

  function openLightboxForLink(clickedLink) {
    const stream = document.querySelector('#stream');
    if (!stream) return;

    const allLinks = Array.from(stream.querySelectorAll('ol > li:not(.ffx-hidden) a.photo'));
    lightboxItems = allLinks.map(resolvePhotoMeta);
    const idx = allLinks.indexOf(clickedLink);
    if (idx < 0) {
      lightboxItems = [resolvePhotoMeta(clickedLink)];
      lightboxIndex = 0;
    } else {
      lightboxIndex = idx;
    }

    ensureLightbox();
    lightboxEl.classList.remove('ffx-hidden');
    document.body.classList.add('ffx-no-scroll');
    renderLightbox();
  }

  function closeLightbox() {
    lightboxIndex = -1;
    if (lightboxEl) lightboxEl.classList.add('ffx-hidden');
    document.body.classList.remove('ffx-no-scroll');
  }

  function stepLightbox(delta) {
    const next = lightboxIndex + delta;
    if (next < 0 || next >= lightboxItems.length) return;
    lightboxIndex = next;
    renderLightbox();
  }

  function bindStreamLightbox(pageInfo) {
    if (delegateBound) return;
    // Intercept photo clicks on user profile pages (and other stream pages where Fanfou navigates to a new URL instead of opening a lightbox)
    if (!pageInfo || pageInfo.type === 'home' || pageInfo.type === 'album') return;

    const stream = document.querySelector('#stream');
    if (!stream) return;
    delegateBound = true;

    stream.addEventListener(
      'click',
      (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        const link = e.target && e.target.closest ? e.target.closest('a.photo') : null;
        if (!link || !stream.contains(link)) return;

        e.preventDefault();
        e.stopPropagation();
        openLightboxForLink(link);
      },
      true
    );
  }

  function enhancePhotoLink(link) {
    const img = link.querySelector('img');
    if (!img) return;

    if (img.dataset.ffxEnlarged === '1') return;

    if (!img.dataset.ffxOrigSrc) {
      img.dataset.ffxOrigSrc = img.src || '';
    }

    const origSrc = img.dataset.ffxOrigSrc;
    if (!origSrc) return;

    img.dataset.ffxEnlarged = '1';
    link.classList.add('ffx-photo-enlarged');
    img.loading = 'lazy';

    // Fanfou puts <a class="photo"> before the text (originally floated right).
    // Move it to the end of span.content (after any trailing text nodes) so text is on top and image below.
    const contentEl = link.parentElement;
    if (
      contentEl &&
      contentEl.matches('span.content') &&
      contentEl.lastChild !== link
    ) {
      contentEl.appendChild(link);
    }

    if (img.dataset.ffxFallback === '1') return;

    const { largeUrl } = window.FFX.dom.upgradePhotoUrl(origSrc);
    if (largeUrl && largeUrl !== origSrc && img.src !== largeUrl) {
      img.addEventListener(
        'error',
        () => {
          img.dataset.ffxFallback = '1';
          if (img.src !== origSrc) {
            img.src = origSrc;
          }
        },
        { once: true }
      );
      img.src = largeUrl;
    }
  }

  function processPosts(posts, settings, pageInfo) {
    applyBodyClass();
    bindStreamLightbox(pageInfo);
    posts.forEach((li) => {
      const photoLinks = li.querySelectorAll('span.content a.photo, a.photo');
      photoLinks.forEach((link) => enhancePhotoLink(link));
    });
  }

  window.FFX.imageEnlarger = {
    processPosts,
    applyBodyClass,
  };
})();
