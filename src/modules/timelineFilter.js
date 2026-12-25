(() => {
  window.FFX = window.FFX || {};

  const FILTER_TABS = [
    { key: 'all', label: '全部' },
    { key: 'original', label: '仅原创' },
    { key: 'original_and_quote', label: '原创+带评' },
    { key: 'repost', label: '仅转发' },
    { key: 'photo', label: '带图' },
    { key: 'special', label: '★ 特别关注' },
  ];

  let barEl = null;
  let emptyEl = null;

  function ensureTag(li, type) {
    const stamp = li.querySelector('span.stamp');
    if (!stamp) return;
    let badge = stamp.querySelector('.ffx-rt-badge');
    if (type === 'original') {
      if (badge) badge.remove();
      return;
    }
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'ffx-rt-badge';
      stamp.insertBefore(badge, stamp.firstChild);
    }
    const nextText = type === 'pure-rt' ? '↻ 转发' : '↻ 带评转发';
    if (badge.textContent !== nextText) {
      badge.textContent = nextText;
    }
    if (badge.dataset.type !== type) {
      badge.dataset.type = type;
    }
  }

  function splitRepostSegments(contentEl) {
    // Extract photo nodes first so we can keep them intact with original event listeners
    const photos = Array.from(contentEl.querySelectorAll(':scope > a.photo, a.photo'));
    const photoSet = new Set(photos);

    // Flatten direct childNodes into tokens, splitting text nodes around "转" / "RT" markers
    const segments = [];
    let currentNodes = [];

    function pushSegment(authorNode) {
      segments.push({ authorNode: authorNode || null, nodes: [] });
    }

    const children = Array.from(contentEl.childNodes);
    for (let i = 0; i < children.length; i += 1) {
      const node = children[i];
      if (photoSet.has(node)) continue;

      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent || '';
        const nextNode = children[i + 1];
        const nextIsFormer =
          nextNode &&
          nextNode.nodeType === Node.ELEMENT_NODE &&
          nextNode.tagName === 'A' &&
          (nextNode.classList.contains('former') || /^@/.test(nextNode.textContent || ''));

        // Case 1: Text ends with "转" or "转@" or "RT" or "RT @" right before <a class="former">
        const endMatch = nextIsFormer && text.match(/^(.*?)(?:^|\s*)(?:转|RT)\s*@?\s*$/i);
        if (endMatch) {
          const beforeText = endMatch[1].trimEnd();
          if (beforeText) {
            if (segments.length === 0) currentNodes.push(document.createTextNode(beforeText));
            else segments[segments.length - 1].nodes.push(document.createTextNode(beforeText));
          }
          // Flush top-level commentary before first repost
          if (segments.length === 0) {
            segments.push({ authorNode: null, nodes: currentNodes });
            currentNodes = [];
          }
          // Consume nextNode as the quoted author
          pushSegment(nextNode);
          i += 1;
          continue;
        }

        // Case 2: Inline plain-text "转@用户名" or "RT @用户名" inside a single text node
        const inlineRe = /(?:^|\s)(?:转|RT)\s*(@[^\s:：,，;；]+)\s*/gi;
        let match;
        let lastIndex = 0;
        let matchedAny = false;
        while ((match = inlineRe.exec(text)) !== null) {
          matchedAny = true;
          const before = text.slice(lastIndex, match.index).trimEnd();
          if (before) {
            if (segments.length === 0) currentNodes.push(document.createTextNode(before));
            else segments[segments.length - 1].nodes.push(document.createTextNode(before));
          }
          if (segments.length === 0) {
            segments.push({ authorNode: null, nodes: currentNodes });
            currentNodes = [];
          }
          const authorSpan = document.createElement('span');
          authorSpan.className = 'ffx-quote-author-text';
          authorSpan.textContent = match[1];
          pushSegment(authorSpan);
          lastIndex = inlineRe.lastIndex;
        }
        if (matchedAny) {
          const tail = text.slice(lastIndex);
          if (tail) {
            segments[segments.length - 1].nodes.push(document.createTextNode(tail));
          }
          continue;
        }
      }

      if (segments.length === 0) {
        currentNodes.push(node);
      } else {
        segments[segments.length - 1].nodes.push(node);
      }
    }

    if (segments.length < 2) {
      return null;
    }

    return { segments, photos };
  }

  function hasVisibleContent(nodes) {
    return nodes.some((n) => {
      if (n.nodeType === Node.TEXT_NODE) return Boolean((n.textContent || '').trim());
      return true;
    });
  }

  function appendTrimmedNodes(container, nodes) {
    const cleaned = [...nodes];
    while (
      cleaned.length > 0 &&
      cleaned[0].nodeType === Node.TEXT_NODE &&
      !cleaned[0].textContent.trim()
    ) {
      cleaned.shift();
    }
    if (cleaned.length > 0 && cleaned[0].nodeType === Node.TEXT_NODE) {
      cleaned[0].textContent = cleaned[0].textContent.replace(/^[\s:：]+/, '');
    }
    cleaned.forEach((n) => container.appendChild(n));
  }

  function formatRepostChain(li) {
    if (li.dataset.ffxRepostFormatted === '1') return;
    const type = li.dataset.ffxType;
    if (type !== 'pure-rt' && type !== 'quote-rt') return;

    const contentEl = li.querySelector('span.content');
    if (!contentEl) return;

    const parsed = splitRepostSegments(contentEl);
    if (!parsed) return;

    li.dataset.ffxRepostFormatted = '1';
    const { segments, photos } = parsed;
    const { el } = window.FFX.dom;

    // segments[0]: current user's comment
    // segments[1 .. n-2]: intermediate repost chain (Weibo-style //@user: comment)
    // segments[n-1]: original quoted post inside the Weibo-style quote card
    const userCommentNodes = segments[0].nodes;
    const middleChain = segments.slice(1, -1);
    const originSeg = segments[segments.length - 1];

    const frag = document.createDocumentFragment();

    // 1. Top commentary + intermediate chain (if any)
    const hasTop = hasVisibleContent(userCommentNodes) || middleChain.length > 0;
    if (hasTop) {
      const topDiv = el('span', { className: 'ffx-repost-comment' });
      if (hasVisibleContent(userCommentNodes)) {
        userCommentNodes.forEach((n) => topDiv.appendChild(n));
      }
      middleChain.forEach((seg) => {
        const chainItem = el('span', { className: 'ffx-chain-item' }, [
          el('span', { className: 'ffx-chain-sep', textContent: ' //' }),
        ]);
        if (seg.authorNode) {
          seg.authorNode.classList.add('ffx-chain-author');
          chainItem.appendChild(seg.authorNode);
        }
        if (hasVisibleContent(seg.nodes)) {
          chainItem.appendChild(document.createTextNode(': '));
          appendTrimmedNodes(chainItem, seg.nodes);
        }
        topDiv.appendChild(chainItem);
      });
      frag.appendChild(topDiv);
    }

    // 2. Weibo-style Original Quote Card
    const quoteCard = el('div', { className: 'ffx-quote-card' });
    if (originSeg.authorNode) {
      const header = el('div', { className: 'ffx-quote-header' });
      originSeg.authorNode.classList.add('ffx-quote-author');
      // Ensure author displays with "@" prefix cleanly
      const authorText = (originSeg.authorNode.textContent || '').trim();
      if (authorText && !authorText.startsWith('@')) {
        originSeg.authorNode.textContent = `@${authorText}`;
      }
      header.appendChild(originSeg.authorNode);
      quoteCard.appendChild(header);
    }

    const body = el('div', { className: 'ffx-quote-body' });
    appendTrimmedNodes(body, originSeg.nodes);
    quoteCard.appendChild(body);

    photos.forEach((photoLink) => {
      quoteCard.appendChild(photoLink);
    });

    frag.appendChild(quoteCard);

    contentEl.textContent = '';
    contentEl.appendChild(frag);
  }

  function classifyAndMark(posts) {
    posts.forEach((li) => {
      if (li.classList.contains('sys')) return;
      if (!li.dataset.ffxClassified) {
        const info = window.FFX.dom.classifyPost(li);
        li.dataset.ffxType = info.type;
        li.dataset.ffxHasPhoto = info.hasPhoto ? '1' : '0';
        li.dataset.ffxAuthor = info.authorId || '';
        li.dataset.ffxAuthorName = info.authorName || '';
        li.dataset.ffxAuthorAvatar = info.authorAvatar || '';
        li.dataset.ffxClassified = '1';
      }
      ensureTag(li, li.dataset.ffxType);
      formatRepostChain(li);
    });
  }

  function matchesFilter(li, filterKey, specialFollows) {
    const type = li.dataset.ffxType || 'original';
    const hasPhoto = li.dataset.ffxHasPhoto === '1';
    const authorId = li.dataset.ffxAuthor || '';

    switch (filterKey) {
      case 'original':
        return type === 'original';
      case 'original_and_quote':
        return type === 'original' || type === 'quote-rt';
      case 'repost':
        return type === 'pure-rt' || type === 'quote-rt';
      case 'photo':
        return hasPhoto;
      case 'special':
        return window.FFX.storage.isSpecialFollow(specialFollows, authorId);
      case 'all':
      default:
        return true;
    }
  }

  function ensureBar(settings) {
    const stream = document.querySelector('#stream');
    if (!stream) return null;

    if (!barEl || !document.contains(barEl)) {
      const { el } = window.FFX.dom;
      barEl = el('div', { id: 'ffx-filter-bar', className: 'ffx-filter-bar' });

      const tabsWrap = el('div', { className: 'ffx-filter-tabs' });
      FILTER_TABS.forEach((tab) => {
        const btn = el(
          'button',
          {
            type: 'button',
            className: 'ffx-filter-tab',
            dataset: { filter: tab.key },
            onClick: () => {
              window.FFX.storage.set({ timelineFilter: tab.key });
            },
          },
          [
            el('span', { className: 'ffx-filter-label', textContent: tab.label }),
            el('span', { className: 'ffx-filter-count', textContent: '0' }),
          ]
        );
        tabsWrap.appendChild(btn);
      });

      barEl.appendChild(tabsWrap);
      stream.parentNode.insertBefore(barEl, stream);
    }

    if (!emptyEl || !document.contains(emptyEl)) {
      const { el } = window.FFX.dom;
      emptyEl = el('div', { id: 'ffx-filter-empty', className: 'ffx-filter-empty ffx-hidden' }, [
        el('span', { className: 'ffx-empty-text', textContent: '当前已加载的消息中没有符合筛选条件的内容。' }),
        el('button', {
          type: 'button',
          className: 'ffx-empty-btn',
          textContent: '加载更多',
          onClick: () => {
            const moreBtn = document.querySelector('#pagination-more, .pagination a.more.more-left');
            if (moreBtn) moreBtn.click();
          },
        }),
        el('button', {
          type: 'button',
          className: 'ffx-empty-btn ffx-empty-btn-secondary',
          textContent: '查看全部',
          onClick: () => window.FFX.storage.set({ timelineFilter: 'all' }),
        }),
      ]);
      stream.insertAdjacentElement('afterend', emptyEl);
    }

    updateBarState(settings);
    return barEl;
  }

  function updateBarState(settings) {
    if (!barEl) return;
    const activeFilter = (settings && settings.timelineFilter) || 'all';

    barEl.querySelectorAll('.ffx-filter-tab').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.filter === activeFilter);
    });
  }

  function applyFilter(settings, pageInfo) {
    const stream = document.querySelector('#stream');
    if (!stream) return;

    const posts = Array.from(stream.querySelectorAll('ol > li')).filter(
      (li) => !li.classList.contains('sys')
    );
    classifyAndMark(posts);

    // On /browse ("随便看看"), skip the filter tab bar & never hide posts
    if (pageInfo && pageInfo.type === 'browse') {
      if (barEl && document.contains(barEl)) barEl.remove();
      if (emptyEl && document.contains(emptyEl)) emptyEl.remove();
      posts.forEach((li) => li.classList.remove('ffx-hidden'));
      return;
    }

    ensureBar(settings);

    const activeFilter = (settings && settings.timelineFilter) || 'all';
    const specialFollows = (settings && settings.specialFollows) || [];

    const counts = {
      all: posts.length,
      original: 0,
      original_and_quote: 0,
      repost: 0,
      photo: 0,
      special: 0,
    };

    let visibleCount = 0;

    posts.forEach((li) => {
      const type = li.dataset.ffxType || 'original';
      if (type === 'original') {
        counts.original += 1;
        counts.original_and_quote += 1;
      } else if (type === 'quote-rt') {
        counts.original_and_quote += 1;
        counts.repost += 1;
      } else if (type === 'pure-rt') {
        counts.repost += 1;
      }
      if (li.dataset.ffxHasPhoto === '1') counts.photo += 1;
      if (window.FFX.storage.isSpecialFollow(specialFollows, li.dataset.ffxAuthor)) {
        counts.special += 1;
      }

      const visible = matchesFilter(li, activeFilter, specialFollows);
      li.classList.toggle('ffx-hidden', !visible);
      if (visible) visibleCount += 1;

      const isAllMode = activeFilter === 'all';
      li.classList.toggle('ffx-is-pure-rt', isAllMode && type === 'pure-rt');
      li.classList.toggle('ffx-is-quote-rt', isAllMode && type === 'quote-rt');
    });

    if (barEl) {
      barEl.querySelectorAll('.ffx-filter-tab').forEach((btn) => {
        const key = btn.dataset.filter;
        const countEl = btn.querySelector('.ffx-filter-count');
        if (countEl && key in counts) {
          const next = String(counts[key]);
          if (countEl.textContent !== next) {
            countEl.textContent = next;
          }
        }
      });
    }

    if (emptyEl) {
      emptyEl.classList.toggle('ffx-hidden', visibleCount > 0 || posts.length === 0);
    }
  }

  window.FFX.timelineFilter = {
    applyFilter,
  };
})();
