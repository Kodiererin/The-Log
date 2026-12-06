/* ─────────────────────────────────────────────────────────────
   SIDEBAR.JS — Page List, Folders, Drag-and-Drop, Context Menu,
                Inline Rename, Bookmarks, Custom Icons
   ───────────────────────────────────────────────────────────── */

'use strict';

const SidebarModule = (() => {
  let contextTarget = null;
  let draggingFolderId = null;
  let draggingPageId = null;

  function clearFolderDragIndicators() {
    document.querySelectorAll('.folder-item').forEach(el => {
      el.classList.remove('drag-folder-before', 'drag-folder-after');
    });
  }

  function clearPageDragIndicators() {
    document.querySelectorAll('.page-item').forEach(el => {
      el.classList.remove('drag-page-before', 'drag-page-after');
    });
  }

  // ── Render full sidebar ────────────────────────────────────
  function render() {
    const list          = document.getElementById('pages-list');
    const bmList        = document.getElementById('bookmarks-list');
    const bmLabel       = document.getElementById('bookmarks-section-label');
    const recentList    = document.getElementById('recent-list');
    const recentLabel   = document.getElementById('recent-section-label');
    const archivedList  = document.getElementById('archived-list');
    const archivedLabel = document.getElementById('archived-section-label');

    const pages   = App.state.pages || [];
    const folders = App.state.folders || [];
    const wm      = window.WorkspaceModule;
    const wsSort  = (App.state.settings && App.state.settings.workspaceSort) || 'manual';

    list.innerHTML   = '';
    bmList.innerHTML = '';
    if (recentList) recentList.innerHTML = '';
    if (archivedList) archivedList.innerHTML = '';

    const isPageHiddenByLock = (p) => Boolean(p.folderId && wm && wm.isFolderLockedNow(p.folderId));

    // Render Recent section (top 5 recently edited unlocked pages)
    if (recentList && recentLabel) {
      const recentPages = [...pages]
        .filter(p => !isPageHiddenByLock(p))
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
        .slice(0, 5);
      if (recentPages.length > 0) {
        recentLabel.style.display = 'flex';
        recentPages.forEach(page => recentList.appendChild(createPageItem(page, true)));
      } else {
        recentLabel.style.display = 'none';
      }
    }

    // Render bookmarks section
    const bookmarked = pages.filter(p => p.bookmarked && !isPageHiddenByLock(p));
    if (bookmarked.length > 0) {
      bmLabel.style.display = 'flex';
      bookmarked.forEach(page => bmList.appendChild(createPageItem(page, true)));
    } else {
      bmLabel.style.display = 'none';
    }

    // Group pages by folderId
    const folderIds = new Set(folders.map(f => f.id));
    const pagesByFolder = {};
    folders.forEach(f => { pagesByFolder[f.id] = []; });
    const ungrouped = [];

    pages.forEach(page => {
      if (page.folderId && folderIds.has(page.folderId)) {
        pagesByFolder[page.folderId].push(page);
      } else {
        ungrouped.push(page);
      }
    });

    const activeFolders   = folders.filter(f => !f.archived);
    const archivedFolders = folders.filter(f => f.archived);

    if (pages.length === 0 && activeFolders.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'nav-section-label';
      Object.assign(empty.style, {
        fontWeight: '400', color: 'var(--text-muted)',
        textTransform: 'none', letterSpacing: 'normal',
      });
      empty.textContent = 'No pages yet. Create one!';
      list.appendChild(empty);
    } else {
      const renderFolderTree = (parentId, targetUl, pool) => {
        pool
          .filter(f => (f.parentId || null) === parentId)
          .forEach(f => {
            const fSort = f.sortMode || wsSort || 'manual';
            const fPages = wm ? wm.sortPages(pagesByFolder[f.id] || [], fSort) : (pagesByFolder[f.id] || []);
            const folderEl = createFolderItem(f, fPages, pool, renderFolderTree);
            targetUl.appendChild(folderEl);
          });
      };

      const activePoolIds = new Set(activeFolders.map(f => f.id));
      activeFolders
        .filter(f => !f.parentId || !activePoolIds.has(f.parentId))
        .forEach(f => {
          const fSort = f.sortMode || wsSort || 'manual';
          const fPages = wm ? wm.sortPages(pagesByFolder[f.id] || [], fSort) : (pagesByFolder[f.id] || []);
          list.appendChild(createFolderItem(f, fPages, activeFolders, renderFolderTree));
        });

      const sortedUngrouped = wm ? wm.sortPages(ungrouped, wsSort) : ungrouped;
      sortedUngrouped.forEach(page => list.appendChild(createPageItem(page, false)));
    }

    // Archived folders section
    if (archivedList && archivedLabel) {
      if (archivedFolders.length > 0) {
        archivedLabel.classList.remove('hidden');
        archivedList.classList.remove('hidden');
        archivedFolders.forEach(f => {
          const fPages = pagesByFolder[f.id] || [];
          archivedList.appendChild(createFolderItem(f, fPages, [], null));
        });
      } else {
        archivedLabel.classList.add('hidden');
        archivedList.classList.add('hidden');
      }
    }

    setActive(App.state.activePage);
    App.refreshIcons();
  }

  function initRootDropZone(listEl) {
    listEl.addEventListener('dragover', (e) => {
      if (e.dataTransfer.types.includes('text/sidebar-page-id')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
      } else if (e.dataTransfer.types.includes('text/sidebar-folder-id')) {
        if (!e.target.closest('.folder-item')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          clearFolderDragIndicators();
          const folderItems = listEl.querySelectorAll('.folder-item');
          const lastFolder = folderItems[folderItems.length - 1];
          if (lastFolder && lastFolder.dataset.folderId !== draggingFolderId) {
            lastFolder.classList.add('drag-folder-after');
          }
        }
      }
    });

    listEl.addEventListener('drop', (e) => {
      if (e.dataTransfer.types.includes('text/sidebar-folder-id')) {
        if (e.target.closest('.folder-item')) return;
        const sourceFolderId = e.dataTransfer.getData('text/sidebar-folder-id') || draggingFolderId;
        clearFolderDragIndicators();
        if (sourceFolderId) {
          e.preventDefault();
          App.reorderFolders(sourceFolderId, null, 'end');
        }
        return;
      }

      if (e.target.closest('.folder-header') || e.target.closest('.folder-pages')) return;
      const pageId = e.dataTransfer.getData('text/sidebar-page-id');
      if (pageId) {
        e.preventDefault();
        App.movePageToFolder(pageId, null);
      }
    });
  }

  // ── Build a folder list item ────────────────────────────────
  function createFolderItem(folderObj, pages, folderPool = [], renderSubTree = null) {
    const folderId   = folderObj.id;
    const folderName = folderObj.name;
    const folderIcon = folderObj.icon || '📁';
    const wm         = window.WorkspaceModule;
    const isLocked   = Boolean(wm && wm.isFolderLockedNow(folderId));

    const wrapper = document.createElement('li');
    wrapper.className = 'folder-item';
    wrapper.dataset.folderId = folderId;

    const collapsed = isLocked || (App.state.collapsedFolders && App.state.collapsedFolders.has(folderId));

    const folderSort = folderObj.sortMode || 'manual';
    const sortLabel  = window.SortUtils ? window.SortUtils.getSortLabel(folderSort) : folderSort;

    wrapper.innerHTML = `
      <div class="folder-header" data-folder-id="${folderId}">
        <span class="folder-drag-grip" title="Drag to reorder folder">
          <i data-lucide="grip-vertical"></i>
        </span>
        <span class="folder-chevron ${collapsed ? 'collapsed' : ''}">
          <i data-lucide="chevron-down"></i>
        </span>
        ${folderObj.color ? `<span class="folder-color-dot" style="background:${escapeHtml(folderObj.color)}"></span>` : ''}
        <span class="folder-icon" title="Click to change folder icon">${escapeHtml(folderIcon)}</span>
        <span class="folder-name">${escapeHtml(folderName)}</span>
        ${isLocked ? '<span class="folder-lock-badge" title="Locked notebook"><i data-lucide="lock"></i></span>' : ''}
        ${folderSort !== 'manual' ? `<span class="folder-sort-pill" title="Folder sort: ${sortLabel} (click to cycle)">${sortLabel}</span>` : ''}
        <div class="folder-header-actions">
          <button class="folder-sort-btn ${folderSort !== 'manual' ? 'sort-active' : ''}" data-folder-id="${folderId}" title="Sort folder pages (${sortLabel})">
            <i data-lucide="arrow-up-down"></i>
          </button>
          <button class="folder-add-page-btn" data-folder-id="${folderId}" title="New page in folder">
            <i data-lucide="plus"></i>
          </button>
          <button class="folder-menu-btn" data-folder-id="${folderId}" title="Folder options">
            <i data-lucide="more-horizontal"></i>
          </button>
        </div>
      </div>
      <ul class="folder-subfolders ${collapsed ? 'hidden' : ''}"></ul>
      <ul class="folder-pages ${collapsed ? 'hidden' : ''}"></ul>
    `;

    const folderHeader = wrapper.querySelector('.folder-header');
    folderHeader.draggable = true;

    // Folder drag-and-drop source
    folderHeader.addEventListener('dragstart', (e) => {
      const nameEl = folderHeader.querySelector('.folder-name');
      if (
        (nameEl && nameEl.contentEditable === 'true') ||
        e.target.closest('.folder-sort-btn') ||
        e.target.closest('.folder-sort-pill') ||
        e.target.closest('.folder-add-page-btn') ||
        e.target.closest('.folder-menu-btn')
      ) {
        e.preventDefault();
        return;
      }
      draggingFolderId = folderId;
      e.dataTransfer.setData('text/sidebar-folder-id', folderId);
      e.dataTransfer.setData('text/plain', folderId);
      e.dataTransfer.effectAllowed = 'move';
      wrapper.classList.add('dragging-folder');
    });

    folderHeader.addEventListener('dragend', () => {
      draggingFolderId = null;
      wrapper.classList.remove('dragging-folder');
      clearFolderDragIndicators();
      document.querySelectorAll('.drag-target-folder').forEach(el => el.classList.remove('drag-target-folder'));
    });

    // Click icon to pick folder icon
    wrapper.querySelector('.folder-icon').addEventListener('click', (e) => {
      e.stopPropagation();
      App.openEmojiPicker(e.currentTarget, (emoji) => {
        App.updateFolderIcon(folderId, emoji);
      });
    });

    // Double-click folder name to rename inline
    wrapper.querySelector('.folder-name').addEventListener('dblclick', (e) => {
      e.stopPropagation();
      startFolderRename(folderId);
    });

    // Toggle collapse (or unlock if locked)
    folderHeader.addEventListener('click', async (e) => {
      if (
        e.target.closest('.folder-sort-btn') ||
        e.target.closest('.folder-sort-pill') ||
        e.target.closest('.folder-add-page-btn') ||
        e.target.closest('.folder-menu-btn') ||
        e.target.closest('.folder-icon')
      ) return;
      if (folderHeader.querySelector('.folder-name').contentEditable === 'true') return;
      if (isLocked && wm) {
        const ok = await wm.unlockFolderPrompt(folderId);
        if (!ok) return;
        if (App.state.collapsedFolders) App.state.collapsedFolders.delete(folderId);
        render();
        return;
      }
      toggleFolder(folderId, wrapper);
    });

    const cycleThisFolderSort = (e) => {
      e.stopPropagation();
      const folder = App.state.folders.find(f => f.id === folderId);
      if (!folder || !window.SortUtils) return;
      const nextMode = window.SortUtils.getNextSortMode(folder.sortMode || 'manual');
      setFolderSortMode(folderId, nextMode);
    };

    const sortBtn = wrapper.querySelector('.folder-sort-btn');
    if (sortBtn) sortBtn.addEventListener('click', cycleThisFolderSort);
    const sortPill = wrapper.querySelector('.folder-sort-pill');
    if (sortPill) sortPill.addEventListener('click', cycleThisFolderSort);

    // Add page inside folder button
    wrapper.querySelector('.folder-add-page-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      App.createPageInFolder(folderId);
    });

    // Folder options menu button
    wrapper.querySelector('.folder-menu-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      showFolderContextMenu(e, folderId, folderName);
    });

    // Folder context menu on right-click
    folderHeader.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      showFolderContextMenu(e, folderId, folderName);
    });

    // Drag & Drop target for reordering folders on wrapper
    wrapper.addEventListener('dragover', (e) => {
      if (!e.dataTransfer.types.includes('text/sidebar-folder-id')) return;
      if (draggingFolderId === folderId) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';

      const rect = wrapper.getBoundingClientRect();
      const isAfter = e.clientY > rect.top + rect.height / 2;
      clearFolderDragIndicators();
      wrapper.classList.add(isAfter ? 'drag-folder-after' : 'drag-folder-before');
    });

    wrapper.addEventListener('dragleave', (e) => {
      if (!wrapper.contains(e.relatedTarget)) {
        wrapper.classList.remove('drag-folder-before', 'drag-folder-after');
      }
    });

    wrapper.addEventListener('drop', (e) => {
      if (!e.dataTransfer.types.includes('text/sidebar-folder-id')) return;
      e.preventDefault();
      e.stopPropagation();

      const rect = wrapper.getBoundingClientRect();
      const position = e.clientY > rect.top + rect.height / 2 ? 'after' : 'before';
      const sourceFolderId = e.dataTransfer.getData('text/sidebar-folder-id') || draggingFolderId;

      clearFolderDragIndicators();
      if (sourceFolderId && sourceFolderId !== folderId) {
        App.reorderFolders(sourceFolderId, folderId, position);
      }
    });

    // Drag & Drop target for Pages into Folders
    folderHeader.addEventListener('dragover', (e) => {
      if (!e.dataTransfer.types.includes('text/sidebar-page-id')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      folderHeader.classList.add('drag-target-folder');
    });

    folderHeader.addEventListener('dragleave', (e) => {
      if (!folderHeader.contains(e.relatedTarget)) {
        folderHeader.classList.remove('drag-target-folder');
      }
    });

    folderHeader.addEventListener('drop', (e) => {
      if (!e.dataTransfer.types.includes('text/sidebar-page-id')) return;
      e.preventDefault();
      folderHeader.classList.remove('drag-target-folder');
      const pageId = e.dataTransfer.getData('text/sidebar-page-id');
      if (pageId) {
        App.movePageToFolder(pageId, folderId);
      }
    });

    const pagesList = wrapper.querySelector('.folder-pages');

    pagesList.addEventListener('dragover', (e) => {
      if (e.dataTransfer.types.includes('text/sidebar-page-id')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        folderHeader.classList.add('drag-target-folder');
      }
    });

    pagesList.addEventListener('dragleave', (e) => {
      if (!wrapper.contains(e.relatedTarget)) {
        folderHeader.classList.remove('drag-target-folder');
      }
    });

    pagesList.addEventListener('drop', (e) => {
      if (!e.dataTransfer.types.includes('text/sidebar-page-id')) return;
      e.preventDefault();
      folderHeader.classList.remove('drag-target-folder');
      const pageId = e.dataTransfer.getData('text/sidebar-page-id');
      if (pageId) {
        App.movePageToFolder(pageId, folderId);
      }
    });

    const subUl = wrapper.querySelector('.folder-subfolders');
    if (!isLocked && subUl && renderSubTree && folderPool.length > 0) {
      renderSubTree(folderId, subUl, folderPool);
      if (subUl.children.length === 0) subUl.classList.add('hidden');
    }

    if (!isLocked) {
      pages.forEach(page => {
        const li = createPageItem(page, false);
        li.classList.add('folder-child');
        pagesList.appendChild(li);
      });
    }

    return wrapper;
  }

  function toggleFolder(folderId, wrapper) {
    if (!App.state.collapsedFolders) App.state.collapsedFolders = new Set();
    const chevron   = wrapper.querySelector('.folder-chevron');
    const pagesList = wrapper.querySelector('.folder-pages');
    const subUl     = wrapper.querySelector('.folder-subfolders');
    const isCollapsed = App.state.collapsedFolders.has(folderId);

    if (isCollapsed) {
      App.state.collapsedFolders.delete(folderId);
      chevron.classList.remove('collapsed');
      pagesList.classList.remove('hidden');
      if (subUl && subUl.children.length > 0) subUl.classList.remove('hidden');
    } else {
      App.state.collapsedFolders.add(folderId);
      chevron.classList.add('collapsed');
      pagesList.classList.add('hidden');
      if (subUl) subUl.classList.add('hidden');
    }
    if (App.persistCollapsedFolders) App.persistCollapsedFolders();
  }

  function setFolderSortMode(folderId, mode) {
    const folder = App.state.folders.find(f => f.id === folderId);
    if (!folder) return;
    folder.sortMode = mode;
    StorageClient.saveFolders(App.state.folders);
    render();
    if (window.WorkspaceModule && App.state.activeView === 'folder-overview' && App.state.activeFolderOverview === folderId) {
      window.WorkspaceModule.renderFolderOverview(folderId);
    }
    const label = window.SortUtils ? window.SortUtils.getSortLabel(mode) : mode;
    AppUtils.showToast(`"${folder.name}" sorted by ${label}`);
  }

  function showFolderContextMenu(e, folderId, folderName) {
    const menu = document.getElementById('folder-context-menu');
    if (!menu) return;
    menu.dataset.folderId = folderId;

    const folder = App.state.folders.find(f => f.id === folderId);
    const currentSort = (folder && folder.sortMode) || 'manual';
    menu.querySelectorAll('.folder-sort-option').forEach(opt => {
      opt.classList.toggle('active-sort', opt.dataset.sort === currentSort);
    });

    menu.classList.remove('hidden');
    const x = Math.min(e.clientX, window.innerWidth - 220);
    const y = Math.min(e.clientY, window.innerHeight - 440);
    menu.style.left = x + 'px';
    menu.style.top  = Math.max(46, y) + 'px';
    App.refreshIcons();
  }

  // ── Build a single page list item ─────────────────────────
  function createPageItem(page, isBookmarkPane) {
    const li = document.createElement('li');
    li.className = 'page-item';
    li.dataset.id = page.id;
    if (isBookmarkPane) li.dataset.pane = 'bookmark';

    li.draggable = true;

    li.addEventListener('dragstart', (e) => {
      e.stopPropagation();
      draggingPageId = page.id;
      e.dataTransfer.setData('text/sidebar-page-id', page.id);
      e.dataTransfer.setData('text/plain', page.id);
      e.dataTransfer.effectAllowed = 'move';
      li.classList.add('dragging-page');
    });

    li.addEventListener('dragend', () => {
      draggingPageId = null;
      li.classList.remove('dragging-page');
      clearPageDragIndicators();
      document.querySelectorAll('.drag-target-folder').forEach(el => el.classList.remove('drag-target-folder'));
    });

    if (!isBookmarkPane) {
      li.addEventListener('dragover', (e) => {
        if (!e.dataTransfer.types.includes('text/sidebar-page-id')) return;
        if (draggingPageId === page.id) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        const rect = li.getBoundingClientRect();
        const isAfter = e.clientY > rect.top + rect.height / 2;
        clearPageDragIndicators();
        li.classList.add(isAfter ? 'drag-page-after' : 'drag-page-before');
      });

      li.addEventListener('dragleave', (e) => {
        if (!li.contains(e.relatedTarget)) {
          li.classList.remove('drag-page-before', 'drag-page-after');
        }
      });

      li.addEventListener('drop', (e) => {
        if (!e.dataTransfer.types.includes('text/sidebar-page-id')) return;
        e.preventDefault();
        e.stopPropagation();
        const rect = li.getBoundingClientRect();
        const position = e.clientY > rect.top + rect.height / 2 ? 'after' : 'before';
        const sourcePageId = e.dataTransfer.getData('text/sidebar-page-id') || draggingPageId;
        clearPageDragIndicators();
        document.querySelectorAll('.drag-target-folder').forEach(el => el.classList.remove('drag-target-folder'));
        if (sourcePageId && sourcePageId !== page.id && App.reorderPage) {
          App.reorderPage(sourcePageId, page.id, position);
        }
      });
    }

    let tagHtml = '';
    if (page.tags && page.tags.length > 0) {
      tagHtml = `<span class="page-item-tags">`;
      page.tags.slice(0, 2).forEach(tag => {
        tagHtml += `<span class="page-tag-pill">${escapeHtml(tag)}</span>`;
      });
      tagHtml += `</span>`;
    }

    const starIcon = page.bookmarked
      ? `<span class="page-bookmark-star active" title="Remove bookmark">★</span>`
      : '';

    li.innerHTML = `
      <span class="page-item-icon" title="Click to change icon">${escapeHtml(page.icon || '📄')}</span>
      <span class="page-item-title">${escapeHtml(page.title || 'Untitled')}</span>
      ${tagHtml}
      ${starIcon}
      <button class="page-item-menu" data-id="${page.id}" title="More options">
        <i data-lucide="more-horizontal"></i>
      </button>
    `;

    // Click icon directly on page item to pick new icon
    li.querySelector('.page-item-icon').addEventListener('click', (e) => {
      e.stopPropagation();
      App.openEmojiPicker(e.currentTarget, (emoji) => {
        App.updatePage(page.id, { icon: emoji });
        if (App.state.activePage === page.id) {
          const display = document.getElementById('page-icon-display');
          if (display) display.textContent = emoji;
        }
        render();
      });
    });

    li.querySelectorAll('.page-tag-pill').forEach(pill => {
      pill.addEventListener('click', (e) => {
        e.stopPropagation();
        if (window.WorkspaceModule) {
          window.WorkspaceModule.openSmartView('tag', pill.textContent);
        }
      });
    });

    li.addEventListener('click', (e) => {
      if (e.target.closest('.page-item-menu')) return;
      if (e.target.closest('.page-bookmark-star')) return;
      if (e.target.closest('.page-item-icon')) return;
      if (e.target.closest('.page-tag-pill')) return;
      if (li.classList.contains('renaming')) return;
      App.navigateToPage(page.id);
    });

    const star = li.querySelector('.page-bookmark-star');
    if (star) {
      star.addEventListener('click', (e) => {
        e.stopPropagation();
        App.toggleBookmark(page.id);
      });
    }

    li.querySelector('.page-item-menu').addEventListener('click', (e) => {
      e.stopPropagation();
      showContextMenu(e, page.id);
    });

    li.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showContextMenu(e, page.id);
    });

    return li;
  }

  function setActive(id) {
    document.querySelectorAll('.page-item').forEach(item => {
      item.classList.toggle('active', item.dataset.id === id);
    });
  }

  function updatePageTitle(pageId, newTitle) {
    document.querySelectorAll(`.page-item[data-id="${pageId}"] .page-item-title`).forEach(el => {
      el.textContent = newTitle || 'Untitled';
    });
    if (App.state.activePage === pageId) {
      const bcTitle = document.getElementById('breadcrumb-title');
      if (bcTitle) bcTitle.textContent = newTitle || 'Untitled';
    }
  }

  function showContextMenu(e, pageId) {
    contextTarget = pageId;
    const menu = document.getElementById('context-menu');
    menu.classList.remove('hidden');

    const page = App.getPage(pageId);
    const bmItem = document.getElementById('ctx-bookmark');
    if (page && page.bookmarked) {
      bmItem.innerHTML = '<i data-lucide="bookmark-x"></i> Remove Bookmark';
    } else {
      bmItem.innerHTML = '<i data-lucide="bookmark"></i> Bookmark';
    }

    const x = Math.min(e.clientX, window.innerWidth  - 220);
    const y = Math.min(e.clientY, window.innerHeight - 320);
    menu.style.left = x + 'px';
    menu.style.top  = Math.max(46, y) + 'px';
    App.refreshIcons();
  }

  function startRename(pageId) {
    const li = document.querySelector(`#pages-list .page-item[data-id="${pageId}"]`)
             || document.querySelector(`#bookmarks-list .page-item[data-id="${pageId}"]`);
    if (!li || li.classList.contains('renaming')) return;

    const titleSpan = li.querySelector('.page-item-title');
    const page = App.getPage(pageId);
    if (!page || !titleSpan) return;

    li.classList.add('renaming');
    li.draggable = false;

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'rename-input';
    input.value = page.title || '';
    input.placeholder = 'Untitled';

    li.insertBefore(input, titleSpan.nextSibling);
    input.focus();
    input.select();

    let finished = false;
    const cleanup = () => {
      li.classList.remove('renaming');
      li.draggable = true;
      if (input.parentNode) input.remove();
    };

    const finish = () => {
      if (finished) return;
      finished = true;
      const newTitle = input.value.trim();
      cleanup();
      App.updatePage(pageId, { title: newTitle });
      titleSpan.textContent = newTitle || 'Untitled';

      if (App.state.activePage === pageId) {
        const titleInput = document.getElementById('page-title');
        if (titleInput) titleInput.value = newTitle;
      }
      updatePageTitle(pageId, newTitle);
      if (window.WorkspaceModule && window.WorkspaceModule.renderTabs) {
        window.WorkspaceModule.renderTabs();
      }
    };

    const cancel = () => {
      if (finished) return;
      finished = true;
      cleanup();
    };

    input.addEventListener('blur', finish);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(); }
      else if (e.key === 'Escape') { e.preventDefault(); cancel(); }
    });
  }

  function init() {
    initRootDropZone(document.getElementById('pages-list'));
    render();

    document.getElementById('ctx-rename').addEventListener('click', () => {
      document.getElementById('context-menu').classList.add('hidden');
      if (contextTarget) startRename(contextTarget);
    });

    document.getElementById('ctx-icon').addEventListener('click', () => {
      document.getElementById('context-menu').classList.add('hidden');
      if (!contextTarget) return;
      const targetEl = document.querySelector(`.page-item[data-id="${contextTarget}"] .page-item-icon`);
      if (targetEl) {
        App.openEmojiPicker(targetEl, (emoji) => {
          App.updatePage(contextTarget, { icon: emoji });
          if (App.state.activePage === contextTarget) {
            const display = document.getElementById('page-icon-display');
            if (display) display.textContent = emoji;
          }
          render();
        });
      }
    });

    document.getElementById('ctx-bookmark').addEventListener('click', () => {
      document.getElementById('context-menu').classList.add('hidden');
      if (contextTarget) App.toggleBookmark(contextTarget);
    });

    document.getElementById('ctx-duplicate').addEventListener('click', () => {
      document.getElementById('context-menu').classList.add('hidden');
      if (contextTarget) { App.duplicatePage(contextTarget); render(); }
    });

    const ctxSplit = document.getElementById('ctx-split-open');
    if (ctxSplit) {
      ctxSplit.addEventListener('click', () => {
        document.getElementById('context-menu').classList.add('hidden');
        if (contextTarget && window.WorkspaceModule) {
          window.WorkspaceModule.openSplitView(contextTarget);
        }
      });
    }

    const ctxSaveTpl = document.getElementById('ctx-save-template');
    if (ctxSaveTpl) {
      ctxSaveTpl.addEventListener('click', () => {
        document.getElementById('context-menu').classList.add('hidden');
        if (contextTarget && window.WorkspaceModule) {
          window.WorkspaceModule.savePageAsTemplate(contextTarget);
        }
      });
    }

    document.getElementById('ctx-move-to-folder').addEventListener('click', () => {
      document.getElementById('context-menu').classList.add('hidden');
      if (contextTarget) showMoveFolderDialog(contextTarget);
    });

    const btnExportMd = document.getElementById('ctx-export-md');
    if (btnExportMd) {
      btnExportMd.addEventListener('click', () => {
        document.getElementById('context-menu').classList.add('hidden');
        if (contextTarget && App.exportToMarkdown) App.exportToMarkdown(contextTarget);
      });
    }

    const btnExportPdf = document.getElementById('ctx-export-pdf');
    if (btnExportPdf) {
      btnExportPdf.addEventListener('click', () => {
        document.getElementById('context-menu').classList.add('hidden');
        if (contextTarget && App.exportToPdf) App.exportToPdf(contextTarget);
      });
    }

    document.getElementById('ctx-delete').addEventListener('click', () => {
      document.getElementById('context-menu').classList.add('hidden');
      if (!contextTarget) return;

      const wasActive = App.state.activePage === contextTarget;
      App.deletePage(contextTarget);
      render();

      if (wasActive) {
        App.state.activePage = null;
        const wm = window.WorkspaceModule;
        const nextUnlocked = App.state.pages.find(p => !p.folderId || !wm || !wm.isFolderLockedNow(p.folderId));
        if (nextUnlocked) {
          App.navigateToPage(nextUnlocked.id);
        } else {
          if (wm && wm.renderTabs) wm.renderTabs();
          App.showView('empty');
        }
      }
      contextTarget = null;
    });

    const folderMenu = document.getElementById('folder-context-menu');
    if (folderMenu) {
      const bindFolderCtx = (id, fn) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener('click', () => {
          const fid = folderMenu.dataset.folderId;
          folderMenu.classList.add('hidden');
          if (fid) fn(fid);
        });
      };

      bindFolderCtx('ctx-folder-overview', (fid) => {
        if (window.WorkspaceModule) window.WorkspaceModule.openFolderOverview(fid);
      });

      bindFolderCtx('ctx-folder-new-sub', (fid) => {
        const sub = App.createFolder('New Sub-Folder', fid);
        if (App.state.collapsedFolders) App.state.collapsedFolders.delete(fid);
        render();
        setTimeout(() => startFolderRename(sub.id), 80);
      });

      bindFolderCtx('ctx-folder-settings', (fid) => {
        if (window.WorkspaceModule) window.WorkspaceModule.openFolderSettings(fid);
      });

      bindFolderCtx('ctx-folder-rename', (fid) => startFolderRename(fid));

      bindFolderCtx('ctx-folder-icon', (fid) => {
        const targetEl = document.querySelector(`.folder-item[data-folder-id="${fid}"] .folder-icon`);
        if (targetEl) {
          App.openEmojiPicker(targetEl, (emoji) => App.updateFolderIcon(fid, emoji));
        }
      });

      bindFolderCtx('ctx-folder-archive', (fid) => {
        const folder = App.state.folders.find(f => f.id === fid);
        if (!folder) return;
        folder.archived = !folder.archived;
        StorageClient.saveFolders(App.state.folders);
        render();
        App.showToast(folder.archived ? `Archived "${folder.name}"` : `Restored "${folder.name}"`);
      });

      folderMenu.querySelectorAll('.folder-sort-option').forEach(opt => {
        opt.addEventListener('click', () => {
          const fid = folderMenu.dataset.folderId;
          const mode = opt.dataset.sort;
          folderMenu.classList.add('hidden');
          if (fid && mode) setFolderSortMode(fid, mode);
        });
      });

      bindFolderCtx('ctx-folder-export-md', (fid) => {
        if (window.WorkspaceModule) window.WorkspaceModule.exportFolderMarkdown(fid);
      });

      bindFolderCtx('ctx-folder-export-pdf', (fid) => {
        if (window.WorkspaceModule) window.WorkspaceModule.exportFolderPdf(fid);
      });

      bindFolderCtx('ctx-folder-delete', (fid) => App.deleteFolder(fid));
    }

    App.refreshIcons();
  }

  function showMoveFolderDialog(pageId) {
    App.openMoveFolderDialog(pageId);
  }

  function startFolderRename(folderId) {
    const folderHeader = document.querySelector(`.folder-item[data-folder-id="${folderId}"] .folder-header`);
    if (!folderHeader || folderHeader.classList.contains('renaming')) return;
    const nameSpan = folderHeader.querySelector('.folder-name');
    if (!nameSpan) return;

    const folderObj = (App.state.folders || []).find(f => f.id === folderId);
    const originalText = (folderObj && folderObj.name) || nameSpan.textContent || 'Folder';

    folderHeader.classList.add('renaming');
    folderHeader.draggable = false;

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'rename-input folder-rename-input';
    input.value = originalText;
    input.placeholder = 'Folder name';

    folderHeader.insertBefore(input, nameSpan.nextSibling);
    input.focus();
    input.select();

    let finished = false;
    const cleanup = () => {
      folderHeader.classList.remove('renaming');
      folderHeader.draggable = true;
      if (input.parentNode) input.remove();
    };

    const finish = () => {
      if (finished) return;
      finished = true;
      const newName = input.value.trim() || originalText || 'Folder';
      cleanup();
      nameSpan.textContent = newName;
      App.renameFolderById(folderId, newName);
    };

    const cancel = () => {
      if (finished) return;
      finished = true;
      cleanup();
      nameSpan.textContent = originalText;
    };

    input.addEventListener('click', (e) => e.stopPropagation());
    input.addEventListener('mousedown', (e) => e.stopPropagation());
    input.addEventListener('blur', finish);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(); }
      else if (e.key === 'Escape') { e.preventDefault(); cancel(); }
    });
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.appendChild(document.createTextNode(str));
    return div.innerHTML;
  }

  return { init, render, setActive, startRename, startFolderRename, updatePageTitle };
})();

window.SidebarModule = SidebarModule;
