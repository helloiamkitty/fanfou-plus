(() => {
  window.FFX = window.FFX || {};

  function applyBodyClass() {
    if (document.body) {
      document.body.classList.add('ffx-modern');
    }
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

  function processPosts(posts) {
    applyBodyClass();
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
