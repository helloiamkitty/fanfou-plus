(() => {
  window.FFX = window.FFX || {};

  function findProfileAlbumUrl(userId) {
    // Prefer an actual album link on the page if Fanfou renders one
    const albumLink = document.querySelector(
      '#sidebar a[href*="/album/"], #panel a[href*="/album/"], #user_stats a[href*="/album/"]'
    );
    if (albumLink && albumLink.href) {
      return albumLink.href;
    }
    return window.FFX.dom.getAlbumUrl(userId);
  }

  function renderProfileControls(pageInfo, settings) {
    if (!pageInfo || pageInfo.type !== 'profile') return;
    const panel = document.querySelector('#panel');
    if (!panel) return;

    const { el } = window.FFX.dom;
    const isStarred = window.FFX.storage.isSpecialFollow(settings.specialFollows, pageInfo.userId);

    let bar = document.querySelector('#ffx-profile-actions');
    if (!bar) {
      bar = el('div', { id: 'ffx-profile-actions', className: 'ffx-profile-actions' });
      const titleEl = panel.querySelector('h1');
      if (titleEl && titleEl.nextSibling) {
        panel.insertBefore(bar, titleEl.nextSibling);
      } else {
        panel.appendChild(bar);
      }
    }

    bar.innerHTML = '';

    const starBtn = el('button', {
      type: 'button',
      className: `ffx-action-btn ${isStarred ? 'is-starred' : ''}`,
      textContent: isStarred ? '★ 已特别关注' : '☆ 特别关注',
      onClick: async () => {
        await window.FFX.storage.toggleSpecialFollow({
          id: pageInfo.userId,
          name: pageInfo.userName || pageInfo.userId,
          avatar: pageInfo.avatar || '',
        });
      },
    });

    const albumBtn = el('a', {
      className: 'ffx-action-btn ffx-action-album',
      href: findProfileAlbumUrl(pageInfo.userId),
      textContent: '📷 浏览相册消息',
      title: '用增强相册消息流查看该用户历史带图消息（不受半年可见限制影响）',
    });

    bar.appendChild(starBtn);
    bar.appendChild(albumBtn);
  }

  function organizeHomeSidebar(sidebar, specialSect) {
    // Wrap #user_top and #user_stats into a single clean profile card if they are separate
    const userTop = sidebar.querySelector('#user_top');
    const userStats = sidebar.querySelector('#user_stats');
    let profileCard = sidebar.querySelector('#ffx-profile-card');

    if ((userTop || userStats) && !profileCard) {
      const { el } = window.FFX.dom;
      // Check if they are already inside a shared .first-sect container
      const firstSect = sidebar.querySelector('.first-sect');
      if (firstSect && (firstSect.contains(userTop) || firstSect.contains(userStats))) {
        firstSect.id = firstSect.id || 'ffx-profile-card';
        firstSect.classList.add('ffx-profile-card');
        profileCard = firstSect;
      } else {
        profileCard = el('div', { id: 'ffx-profile-card', className: 'sect ffx-profile-card' });
        sidebar.insertBefore(profileCard, sidebar.firstChild);
        if (userTop) profileCard.appendChild(userTop);
        if (userStats) profileCard.appendChild(userStats);
      }
    }

    // Find the "我的 5 个入口" navigation block (#navtabs)
    const navTabs =
      sidebar.querySelector('#navtabs') ||
      Array.from(sidebar.querySelectorAll('.stabs')).find((s) =>
        Boolean(s.querySelector('a[href*="/home"], a[href*="/privatemsg"], a[href*="/favorites"]'))
      );

    // Order the 3 kept sections cleanly: Profile -> Special Follow -> NavTabs
    const kept = new Set();
    if (profileCard) {
      kept.add(profileCard);
      profileCard.classList.add('ffx-sb-keep');
      profileCard.classList.remove('ffx-sb-hidden');
    }
    if (specialSect) {
      kept.add(specialSect);
      specialSect.classList.add('ffx-sb-keep');
      specialSect.classList.remove('ffx-sb-hidden');
      if (profileCard && profileCard.nextSibling !== specialSect) {
        profileCard.insertAdjacentElement('afterend', specialSect);
      }
    }
    if (navTabs) {
      kept.add(navTabs);
      navTabs.classList.add('ffx-sb-keep', 'ffx-sb-nav');
      navTabs.classList.remove('ffx-sb-hidden');
      const anchor = specialSect || profileCard;
      if (anchor && anchor.nextSibling !== navTabs) {
        anchor.insertAdjacentElement('afterend', navTabs);
      }
    }

    // Hide all other sidebar sections on /home
    Array.from(sidebar.children).forEach((child) => {
      if (!kept.has(child)) {
        child.classList.add('ffx-sb-hidden');
      }
    });
  }

  function organizeProfileSidebar(sidebar, specialSect) {
    // Wrap #user_infos and #user_stats into a unified X-style profile card
    const userInfos = sidebar.querySelector('#user_infos');
    const userStats = sidebar.querySelector('#user_stats');
    let profileCard = sidebar.querySelector('#ffx-profile-card');

    if ((userInfos || userStats) && !profileCard) {
      const { el } = window.FFX.dom;
      const firstSect = sidebar.querySelector('.first-sect');
      if (firstSect && (firstSect.contains(userInfos) || firstSect.contains(userStats))) {
        firstSect.id = firstSect.id || 'ffx-profile-card';
        firstSect.classList.add('ffx-profile-card');
        profileCard = firstSect;
      } else {
        profileCard = el('div', { id: 'ffx-profile-card', className: 'sect ffx-profile-card' });
        sidebar.insertBefore(profileCard, sidebar.firstChild);
        if (userInfos) profileCard.appendChild(userInfos);
        if (userStats) profileCard.appendChild(userStats);
      }
    }

    // Style any .stabs on profile page with the same modern nav card class
    const stabs = sidebar.querySelectorAll('.stabs');
    stabs.forEach((s) => s.classList.add('ffx-sb-nav'));

    // Keep clean order: Profile Info/Stats -> Profile Nav Tabs -> Special Follow -> Friends/Other
    if (specialSect) {
      const firstNav = sidebar.querySelector('.stabs.ffx-sb-nav');
      const anchor = firstNav || profileCard;
      if (anchor && anchor.nextSibling !== specialSect) {
        anchor.insertAdjacentElement('afterend', specialSect);
      }
    }
  }

  function renderSidebarWidget(settings, pageInfo) {
    const sidebar = document.querySelector('#sidebar');
    if (!sidebar) return;

    const { el, getProfileUrl, getAlbumUrl } = window.FFX.dom;
    const list = (settings && settings.specialFollows) || [];

    let sect = document.querySelector('#ffx-special-sidebar');
    if (!sect) {
      sect = el('div', { id: 'ffx-special-sidebar', className: 'sect ffx-special-sidebar' });
      const firstSect = sidebar.querySelector('.first-sect');
      if (firstSect && firstSect.nextSibling) {
        sidebar.insertBefore(sect, firstSect.nextSibling);
      } else {
        sidebar.insertBefore(sect, sidebar.firstChild);
      }
    }

    sect.innerHTML = '';

    const header = el('div', { className: 'ffx-sidebar-head' }, [
      el('h2', { textContent: '特别关注' }),
      el('span', { className: 'ffx-sidebar-count', textContent: String(list.length) }),
    ]);
    sect.appendChild(header);

    if (list.length === 0) {
      sect.appendChild(
        el('p', {
          className: 'ffx-sidebar-empty',
          textContent: '在用户主页点 ☆ 即可添加到这里，随时一键直达主页或相册。',
        })
      );
    } else {
      const ul = el('ul', { className: 'ffx-special-list' });
      list.forEach((user) => {
        const avatarNode = user.avatar
          ? el('img', {
              className: 'ffx-special-avatar',
              src: user.avatar,
              alt: user.name || user.id,
            })
          : el('span', {
              className: 'ffx-special-avatar ffx-special-avatar-fallback',
              textContent: (user.name || user.id || '?').slice(0, 1).toUpperCase(),
            });

        const li = el('li', { className: 'ffx-special-item' }, [
          el(
            'a',
            {
              className: 'ffx-special-user',
              href: getProfileUrl(user.id),
              title: `访问 ${user.name || user.id} 的主页`,
            },
            [
              avatarNode,
              el('span', { className: 'ffx-special-name', textContent: user.name || user.id }),
            ]
          ),
          el('span', { className: 'ffx-special-links' }, [
            el('a', {
              className: 'ffx-special-album-link',
              href: getAlbumUrl(user.id),
              textContent: '相册',
              title: `查看 ${user.name || user.id} 的相册消息`,
            }),
            el('button', {
              type: 'button',
              className: 'ffx-special-remove',
              textContent: '×',
              title: '取消特别关注',
              onClick: (e) => {
                e.preventDefault();
                e.stopPropagation();
                window.FFX.storage.removeSpecialFollow(user.id);
              },
            }),
          ]),
        ]);
        ul.appendChild(li);
      });
      sect.appendChild(ul);
    }

    if (pageInfo && pageInfo.type === 'home') {
      organizeHomeSidebar(sidebar, sect);
    } else if (pageInfo && pageInfo.type === 'profile') {
      organizeProfileSidebar(sidebar, sect);
    }
  }

  function processPosts(posts, settings, pageInfo) {
    const specialFollows = (settings && settings.specialFollows) || [];
    const isProfilePage = Boolean(pageInfo && pageInfo.type === 'profile');

    posts.forEach((li) => {
      if (li.classList.contains('sys')) return;
      if (isProfilePage) {
        li.classList.remove('ffx-special-post');
        return;
      }
      const authorId = li.dataset.ffxAuthor;
      if (!authorId) return;

      const isStarred = window.FFX.storage.isSpecialFollow(specialFollows, authorId);
      li.classList.toggle('ffx-special-post', isStarred);
    });
  }

  window.FFX.specialFollow = {
    renderProfileControls,
    renderSidebarWidget,
    processPosts,
  };
})();
