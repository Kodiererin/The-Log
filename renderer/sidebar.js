/* ─────────────────────────────────────────────────────────────
   SIDEBAR.JS — Optimized Page List, Folders, Filter, Drag-and-Drop,
                Context Menu, Inline Rename, Bookmarks & Lazy Hydration
   ───────────────────────────────────────────────────────────── */

'use strict';

const SidebarModule = (() => {
  const HTML_ESCAPE_MAP = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  };
  const HTML_ESCAPE_RE = /[&<>"']/g;

  const SVG_GRIP = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="12" r="1"></circle><circle cx="9" cy="5" r="1"></circle><circle cx="9" cy="19" r="1"></circle><circle cx="15" cy="12" r="1"></circle><circle cx="15" cy="5" r="1"></circle><circle cx="15" cy="19" r="1"></circle></svg>';
  const SVG_CHEVRON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>';
  const SVG_LOCK = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>';
  const SVG_SORT = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21 16-4 4-4-4"></path><path d="M17 20V4"></path><path d="m3 8 4-4 4 4"></path><path d="M7 4v16"></path></svg>';
  const SVG_PLUS = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>';
  const SVG_MORE = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="1"></circle><circle cx="19" cy="12" r="1"></circle><circle cx="5" cy="12" r="1"></circle></svg>';

  let contextTarget = null;
  let draggingFolderId = null;
  let draggingPageId = null;
  let filterQuery = '';
  let pendingFolderChildren = new Map();
  let lastRenderMetrics = { pagesCount: 0, foldersCount: 0, lazyCollapsedCount: 0 };

  function escapeHtml(str) {
    return String(str || '').replace(HTML_ESCAPE_RE, ch => HTML_ESCAPE_MAP[ch]);
  }

  function clearFolderDragIndicators() {
    document.querySelectorAll('.folder-item.drag-folder-before, .folder-item.drag-folder-after').forEach(el => {
      el.classList.remove('drag-folder-before', 'drag-folder-after');
    });
  }

  function clearPageDragIndicators() {
    document.querySelectorAll('.page-item.drag-page-before, .page-item.drag-page-after').forEach(el => {
      el.classList.remove('drag-page-before', 'drag-page-after');
    });
  }

  function insertTopRecent(topList, page, limit = 5) {
    const ts = page.updatedAt || 0;
    if (topList.length === limit && ts <= (topList[limit - 1].updatedAt || 0)) return;
    let insertAt = topList.length;
    for (let i = 0; i < topList.length; i++) {
      if (ts > (topList[i].updatedAt || 0)) {
        insertAt = i;
        break;
      }
    }
    topList.splice(insertAt, 0, page);
    if (topList.length > limit) topList.pop();
  }

  function matchesPageFilter(page, queryLower) {
    if (!queryLower) return true;
    if ((page.title || 'Untitled').toLowerCase().includes(queryLower)) return true;
    if (Array.isArray(page.tags)) {
      return page.tags.some(t => String(t).toLowerCase().includes(queryLower));
    }
    return false;
  }

  function buildFolderBranchData(folder, pagesByFolder, foldersByParent, wm, wsSort, queryLower) {
    const isLocked = Boolean(wm && wm.isFolderLockedNow(folder.id));
    const fSort = folder.sortMode || wsSort || 'manual';
    const rawPages = pagesByFolder.get(folder.id) || [];
    const subFoldersRaw = foldersByParent.get(folder.id) || [];

    if (!queryLower) {
      const sortedPages = wm ? wm.sortPages(rawPages, fSort) : rawPages;
      return {
        folder,
        isLocked,
        fSort,
        pages: sortedPages,
        subBranches: subFoldersRaw.map(sf => buildFolderBranchData(sf, pagesByFolder, foldersByParent, wm, wsSort, '')),
      };
    }

    if (isLocked) {
      const nameMatch = (folder.name || '').toLowerCase().includes(queryLower);
      return nameMatch ? { folder, isLocked: true, fSort, pages: [], subBranches: [] } : null;
    }

    const folderNameMatch = (folder.name || '').toLowerCase().includes(queryLower);
    const matchingPages = folderNameMatch ? rawPages : rawPages.filter(p => matchesPageFilter(p, queryLower));
    const matchingSubs = [];
    subFoldersRaw.forEach(sf => {
      const branch = buildFolderBranchData(sf, pagesByFolder, foldersByParent, wm, wsSort, queryLower);
      if (branch) matchingSubs.push(branch);
    });

    if (!folderNameMatch && matchingPages.length === 0 && matchingSubs.length === 0) {
      return null;
    }
    const sortedPages = wm ? wm.sortPages(matchingPages, fSort) : matchingPages;
    return {
      folder,
      isLocked: false,
      fSort,
      pages: sortedPages,
      subBranches: matchingSubs,
    };
  }

  function hydrateFolderChildren(wrapper, branch) {
    if (!wrapper || !branch || branch.isLocked) return;
    const subUl = wrapper.querySelector('.folder-subfolders');
    const pagesUl = wrapper.querySelector('.folder-pages');

    if (subUl && branch.subBranches.length > 0 && subUl.children.length === 0) {
      const subFrag = document.createDocumentFragment();
      branch.subBranches.forEach(subBranch => {
        subFrag.appendChild(createFolderItemFromBranch(subBranch, Boolean(filterQuery)));
      });
      subUl.appendChild(subFrag);
    }

    if (pagesUl && branch.pages.length > 0 && pagesUl.children.length === 0) {
      const pageFrag = document.createDocumentFragment();
      branch.pages.forEach(page => {
        const li = createPageItem(page, false);
        li.classList.add('folder-child');
        pageFrag.appendChild(li);
      });
      pagesUl.appendChild(pageFrag);
    }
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
    if (!list) return;

    const pages      = App.state.pages || [];
    const folders    = App.state.folders || [];
    const wm         = window.WorkspaceModule;
    const wsSort     = (App.state.settings && App.state.settings.workspaceSort) || 'manual';
    const queryLower = filterQuery.trim().toLowerCase();

    pendingFolderChildren = new Map();
    lastRenderMetrics = { pagesCount: pages.length, foldersCount: folders.length, lazyCollapsedCount: 0 };

    list.innerHTML = '';
    if (bmList) bmList.innerHTML = '';
    if (recentList) recentList.innerHTML = '';
    if (archivedList) archivedList.innerHTML = '';

    // Single-pass index of folders and pages (O(F + N))
    const activeFolders = [];
    const archivedFolders = [];
    const activeFolderIdSet = new Set();
    const allFolderIdSet = new Set();
    const pagesByFolder = new Map();
    const foldersByParent = new Map();

    for (let i = 0; i < folders.length; i++) {
      const f = folders[i];
      allFolderIdSet.add(f.id);
      pagesByFolder.set(f.id, []);
      if (f.archived) {
        archivedFolders.push(f);
      } else {
        activeFolders.push(f);
        activeFolderIdSet.add(f.id);
        const pid = f.parentId || null;
        if (!foldersByParent.has(pid)) foldersByParent.set(pid, []);
        foldersByParent.get(pid).push(f);
      }
    }

    const ungrouped = [];
    const bookmarked = [];
    const recentPages = [];
    const lockedFolderCache = new Map();
    const isFolderLocked = (fid) => {
      if (!fid || !wm) return false;
      if (!lockedFolderCache.has(fid)) {
        lockedFolderCache.set(fid, Boolean(wm.isFolderLockedNow(fid)));
      }
      return lockedFolderCache.get(fid);
    };

    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      const locked = isFolderLocked(page.folderId);
      if (!locked && !queryLower) {
        insertTopRecent(recentPages, page, 5);
        if (page.bookmarked) bookmarked.push(page);
      }

      if (page.folderId && allFolderIdSet.has(page.folderId)) {
        pagesByFolder.get(page.folderId).push(page);
      } else if (!queryLower || matchesPageFilter(page, queryLower)) {
        ungrouped.push(page);
      }
    }

    // Recent section (hidden while filtering so filtered workspace tree is front and center)
    if (recentList && recentLabel) {
      if (!queryLower && recentPages.length > 0) {
        recentLabel.style.display = 'flex';
        const recentFrag = document.createDocumentFragment();
        recentPages.forEach(page => recentFrag.appendChild(createPageItem(page, true)));
        recentList.appendChild(recentFrag);
      } else {
        recentLabel.style.display = 'none';
      }
    }

    // Bookmarks section
    if (bmList && bmLabel) {
      if (!queryLower && bookmarked.length > 0) {
        bmLabel.style.display = 'flex';
        const bmFrag = document.createDocumentFragment();
        bookmarked.forEach(page => bmFrag.appendChild(createPageItem(page, true)));
        bmList.appendChild(bmFrag);
      } else {
        bmLabel.style.display = 'none';
      }
    }

    // Main workspace folders + ungrouped pages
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
      const mainFrag = document.createDocumentFragment();
      let renderedBranchCount = 0;

      const rootFolders = activeFolders.filter(f => !f.parentId || !activeFolderIdSet.has(f.parentId));
      rootFolders.forEach(f => {
        const branch = buildFolderBranchData(f, pagesByFolder, foldersByParent, wm, wsSort, queryLower);
        if (branch) {
          renderedBranchCount++;
          mainFrag.appendChild(createFolderItemFromBranch(branch, Boolean(queryLower)));
        }
      });

      const sortedUngrouped = wm ? wm.sortPages(ungrouped, wsSort) : ungrouped;
      sortedUngrouped.forEach(page => mainFrag.appendChild(createPageItem(page, false)));

      if (queryLower && renderedBranchCount === 0 && sortedUngrouped.length === 0) {
        const noMatch = document.createElement('li');
        noMatch.className = 'nav-section-label';
        Object.assign(noMatch.style, {
          fontWeight: '400', color: 'var(--text-muted)',
          textTransform: 'none', letterSpacing: 'normal',
        });
        noMatch.textContent = 'No matching pages or folders';
        mainFrag.appendChild(noMatch);
      }

      list.appendChild(mainFrag);
    }

    // Archived folders section
    if (archivedList && archivedLabel) {
      if (!queryLower && archivedFolders.length > 0) {
        archivedLabel.classList.remove('hidden');
        archivedList.classList.remove('hidden');
        const archFrag = document.createDocumentFragment();
        archivedFolders.forEach(f => {
          const branch = {
            folder: f,
            isLocked: isFolderLocked(f.id),
            fSort: f.sortMode || wsSort || 'manual',
            pages: pagesByFolder.get(f.id) || [],
            subBranches: [],
          };
          archFrag.appendChild(createFolderItemFromBranch(branch, false));
        });
        archivedList.appendChild(archFrag);
      } else {
        archivedLabel.classList.add('hidden');
        archivedList.classList.add('hidden');
      }
    }

    setActive(App.state.activePage);
  }

  function createFolderItemFromBranch(branch, forceExpand = false) {
    const folderObj  = branch.folder;
    const folderId   = folderObj.id;
    const folderName = folderObj.name;
    const folderIcon = folderObj.icon || '📁';
    const isLocked   = branch.isLocked;
    const folderSort = folderObj.sortMode || 'manual';
    const sortLabel  = window.SortUtils ? window.SortUtils.getSortLabel(folderSort) : folderSort;

    const wrapper = document.createElement('li');
    wrapper.className = 'folder-item';
    wrapper.dataset.folderId = folderId;

    const isCollapsedSetting = App.state.collapsedFolders && App.state.collapsedFolders.has(folderId);
    const collapsed = isLocked || (!forceExpand && isCollapsedSetting);
    const pageCount = branch.pages.length;

    wrapper.innerHTML = `
      <div class="folder-header" data-folder-id="${escapeHtml(folderId)}" draggable="true">
        <span class="folder-drag-grip" title="Drag to reorder folder">${SVG_GRIP}</span>
        <span class="folder-chevron ${collapsed ? 'collapsed' : ''}">${SVG_CHEVRON}</span>
        ${folderObj.color ? `<span class="folder-color-dot" style="background:${escapeHtml(folderObj.color)}"></span>` : ''}
        <span class="folder-icon" title="Click to change folder icon">${escapeHtml(folderIcon)}</span>
        <span class="folder-name">${escapeHtml(folderName)}</span>
        ${isLocked ? `<span class="folder-lock-badge" title="Locked notebook">${SVG_LOCK}</span>` : ''}
        ${folderSort !== 'manual' ? `<span class="folder-sort-pill" title="Folder sort: ${escapeHtml(sortLabel)} (click to cycle)">${escapeHtml(sortLabel)}</span>` : ''}
        ${!isLocked && pageCount > 0 ? `<span class="folder-count-pill">${pageCount}</span>` : ''}
        <div class="folder-header-actions">
          <button type="button" class="folder-sort-btn ${folderSort !== 'manual' ? 'sort-active' : ''}" data-folder-id="${escapeHtml(folderId)}" title="Sort folder pages (${escapeHtml(sortLabel)})">${SVG_SORT}</button>
          <button type="button" class="folder-add-page-btn" data-folder-id="${escapeHtml(folderId)}" title="New page in folder">${SVG_PLUS}</button>
          <button type="button" class="folder-menu-btn" data-folder-id="${escapeHtml(folderId)}" title="Folder options">${SVG_MORE}</button>
        </div>
      </div>
      <ul class="folder-subfolders ${collapsed || branch.subBranches.length === 0 ? 'hidden' : ''}"></ul>
      <ul class="folder-pages ${collapsed ? 'hidden' : ''}"></ul>
    `;

    pendingFolderChildren.set(folderId, branch);

    if (!collapsed) {
      hydrateFolderChildren(wrapper, branch);
    } else if (!isLocked && (branch.pages.length > 0 || branch.subBranches.length > 0)) {
      lastRenderMetrics.lazyCollapsedCount += branch.pages.length + branch.subBranches.length;
    }

    return wrapper;
  }

  function createPageItem(page, isBookmarkPane) {
    const li = document.createElement('li');
    li.className = 'page-item';
    li.dataset.id = page.id;
    if (isBookmarkPane) li.dataset.pane = 'bookmark';
    li.draggable = true;

    let tagHtml = '';
    if (page.tags && page.tags.length > 0) {
      tagHtml = '<span class="page-item-tags">';
      const limit = Math.min(2, page.tags.length);
      for (let i = 0; i < limit; i++) {
        tagHtml += `<span class="page-tag-pill">${escapeHtml(page.tags[i])}</span>`;
      }
      tagHtml += '</span>';
    }

    const starIcon = page.bookmarked
      ? '<span class="page-bookmark-star active" title="Remove bookmark">★</span>'
      : '';

    li.innerHTML = `
      <span class="page-item-icon" title="Click to change icon">${escapeHtml(page.icon || '📄')}</span>
      <span class="page-item-title">${escapeHtml(page.title || 'Untitled')}</span>
      ${tagHtml}
      ${starIcon}
      <button type="button" class="page-item-menu" data-id="${escapeHtml(page.id)}" title="More options">${SVG_MORE}</button>
    `;

    return li;
  }

  function toggleFolder(folderId, wrapper) {
    if (!App.state.collapsedFolders) App.state.collapsedFolders = new Set();
    const chevron   = wrapper.querySelector('.folder-chevron');
    const pagesList = wrapper.querySelector('.folder-pages');
    const subUl     = wrapper.querySelector('.folder-subfolders');
    const isCollapsed = App.state.collapsedFolders.has(folderId);

    if (isCollapsed) {
      App.state.collapsedFolders.delete(folderId);
      const branch = pendingFolderChildren.get(folderId);
      if (branch) hydrateFolderChildren(wrapper, branch);
      if (chevron) chevron.classList.remove('collapsed');
      if (pagesList) pagesList.classList.remove('hidden');
      if (subUl && subUl.children.length > 0) subUl.classList.remove('hidden');
      setActive(App.state.activePage);
    } else {
      App.state.collapsedFolders.add(folderId);
      if (chevron) chevron.classList.add('collapsed');
      if (pagesList) pagesList.classList.add('hidden');
      if (subUl) subUl.classList.add('hidden');
    }
    if (App.persistCollapsedFolders) App.persistCollapsedFolders();
  }

  function toggleAllFolders() {
    const folders = (App.state.folders || []).filter(f => !f.archived);
    if (folders.length === 0) return;
    if (!App.state.collapsedFolders) App.state.collapsedFolders = new Set();
    const wm = window.WorkspaceModule;
    const unlockable = folders.filter(f => !(wm && wm.isFolderLockedNow(f.id)));
    if (unlockable.length === 0) return;

    const anyExpanded = unlockable.some(f => !App.state.collapsedFolders.has(f.id));
    if (anyExpanded) {
      unlockable.forEach(f => App.state.collapsedFolders.add(f.id));
    } else {
      unlockable.forEach(f => App.state.collapsedFolders.delete(f.id));
    }
    if (App.persistCollapsedFolders) App.persistCollapsedFolders();
    render();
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

  function showFolderContextMenu(e, folderId) {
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

  function setActive(id) {
    const nav = document.getElementById('sidebar-nav');
    const scope = nav || document;
    scope.querySelectorAll('.page-item.active').forEach(item => {
      if (item.dataset.id !== id) item.classList.remove('active');
    });
    if (id) {
      scope.querySelectorAll(`.page-item[data-id="${id}"]`).forEach(item => {
        item.classList.add('active');
      });
    }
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
    if (!menu) return;
    menu.classList.remove('hidden');

    const page = App.getPage(pageId);
    const bmItem = document.getElementById('ctx-bookmark');
    if (bmItem) {
      bmItem.innerHTML = page && page.bookmarked
        ? '<i data-lucide="bookmark-x"></i> Remove Bookmark'
        : '<i data-lucide="bookmark"></i> Bookmark';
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

  function initDelegatedNavigationEvents() {
    const nav = document.getElementById('sidebar-nav');
    const pagesList = document.getElementById('pages-list');
    if (!nav) return;

    // Single delegated click handler for all folders and pages
    nav.addEventListener('click', async (e) => {
      const target = e.target;
      if (!target || typeof target.closest !== 'function') return;

      const folderIcon = target.closest('.folder-icon');
      if (folderIcon) {
        e.stopPropagation();
        const folderId = folderIcon.closest('.folder-item')?.dataset.folderId;
        if (folderId) {
          App.openEmojiPicker(folderIcon, (emoji) => App.updateFolderIcon(folderId, emoji));
        }
        return;
      }

      const sortTrigger = target.closest('.folder-sort-btn, .folder-sort-pill');
      if (sortTrigger) {
        e.stopPropagation();
        const folderId = sortTrigger.closest('.folder-item')?.dataset.folderId;
        const folder = (App.state.folders || []).find(f => f.id === folderId);
        if (folder && window.SortUtils) {
          setFolderSortMode(folderId, window.SortUtils.getNextSortMode(folder.sortMode || 'manual'));
        }
        return;
      }

      const addBtn = target.closest('.folder-add-page-btn');
      if (addBtn) {
        e.stopPropagation();
        const folderId = addBtn.dataset.folderId || addBtn.closest('.folder-item')?.dataset.folderId;
        if (folderId) App.createPageInFolder(folderId);
        return;
      }

      const folderMenuBtn = target.closest('.folder-menu-btn');
      if (folderMenuBtn) {
        e.stopPropagation();
        const folderId = folderMenuBtn.dataset.folderId || folderMenuBtn.closest('.folder-item')?.dataset.folderId;
        if (folderId) showFolderContextMenu(e, folderId);
        return;
      }

      const folderHeader = target.closest('.folder-header');
      if (folderHeader) {
        const nameEl = folderHeader.querySelector('.folder-name');
        if (nameEl && nameEl.contentEditable === 'true') return;
        const wrapper = folderHeader.closest('.folder-item');
        const folderId = wrapper?.dataset.folderId;
        if (!folderId) return;
        const wm = window.WorkspaceModule;
        if (wm && wm.isFolderLockedNow(folderId)) {
          const ok = await wm.unlockFolderPrompt(folderId);
          if (!ok) return;
          if (App.state.collapsedFolders) App.state.collapsedFolders.delete(folderId);
          render();
          return;
        }
        toggleFolder(folderId, wrapper);
        return;
      }

      const pageIcon = target.closest('.page-item-icon');
      if (pageIcon) {
        e.stopPropagation();
        const pageId = pageIcon.closest('.page-item')?.dataset.id;
        if (pageId) {
          App.openEmojiPicker(pageIcon, (emoji) => {
            App.updatePage(pageId, { icon: emoji });
            if (App.state.activePage === pageId) {
              const display = document.getElementById('page-icon-display');
              if (display) display.textContent = emoji;
            }
            render();
          });
        }
        return;
      }

      const tagPill = target.closest('.page-tag-pill');
      if (tagPill) {
        e.stopPropagation();
        if (window.WorkspaceModule) window.WorkspaceModule.openSmartView('tag', tagPill.textContent);
        return;
      }

      const star = target.closest('.page-bookmark-star');
      if (star) {
        e.stopPropagation();
        const pageId = star.closest('.page-item')?.dataset.id;
        if (pageId) App.toggleBookmark(pageId);
        return;
      }

      const pageMenuBtn = target.closest('.page-item-menu');
      if (pageMenuBtn) {
        e.stopPropagation();
        const pageId = pageMenuBtn.dataset.id || pageMenuBtn.closest('.page-item')?.dataset.id;
        if (pageId) showContextMenu(e, pageId);
        return;
      }

      const pageItem = target.closest('.page-item');
      if (pageItem && !pageItem.classList.contains('renaming')) {
        const pageId = pageItem.dataset.id;
        if (pageId) App.navigateToPage(pageId);
      }
    });

    nav.addEventListener('dblclick', (e) => {
      const folderName = e.target?.closest?.('.folder-name');
      if (folderName) {
        e.stopPropagation();
        const folderId = folderName.closest('.folder-item')?.dataset.folderId;
        if (folderId) startFolderRename(folderId);
      }
    });

    nav.addEventListener('contextmenu', (e) => {
      const folderHeader = e.target?.closest?.('.folder-header');
      if (folderHeader) {
        e.preventDefault();
        e.stopPropagation();
        const folderId = folderHeader.closest('.folder-item')?.dataset.folderId;
        if (folderId) showFolderContextMenu(e, folderId);
        return;
      }
      const pageItem = e.target?.closest?.('.page-item');
      if (pageItem) {
        e.preventDefault();
        const pageId = pageItem.dataset.id;
        if (pageId) showContextMenu(e, pageId);
      }
    });

    // Delegated drag-and-drop for pages & folders
    nav.addEventListener('dragstart', (e) => {
      const target = e.target;
      if (!target || typeof target.closest !== 'function') return;

      const folderHeader = target.closest('.folder-header');
      if (folderHeader) {
        const nameEl = folderHeader.querySelector('.folder-name');
        if (
          (nameEl && nameEl.contentEditable === 'true') ||
          target.closest('.folder-sort-btn, .folder-sort-pill, .folder-add-page-btn, .folder-menu-btn')
        ) {
          e.preventDefault();
          return;
        }
        const wrapper = folderHeader.closest('.folder-item');
        const folderId = wrapper?.dataset.folderId;
        if (!folderId) return;
        draggingFolderId = folderId;
        e.dataTransfer.setData('text/sidebar-folder-id', folderId);
        e.dataTransfer.setData('text/plain', folderId);
        e.dataTransfer.effectAllowed = 'move';
        wrapper.classList.add('dragging-folder');
        return;
      }

      const pageItem = target.closest('.page-item');
      if (pageItem) {
        e.stopPropagation();
        const pageId = pageItem.dataset.id;
        if (!pageId) return;
        draggingPageId = pageId;
        e.dataTransfer.setData('text/sidebar-page-id', pageId);
        e.dataTransfer.setData('text/plain', pageId);
        e.dataTransfer.effectAllowed = 'move';
        pageItem.classList.add('dragging-page');
      }
    });

    nav.addEventListener('dragend', () => {
      draggingFolderId = null;
      draggingPageId = null;
      nav.querySelectorAll('.dragging-folder').forEach(el => el.classList.remove('dragging-folder'));
      nav.querySelectorAll('.dragging-page').forEach(el => el.classList.remove('dragging-page'));
      clearFolderDragIndicators();
      clearPageDragIndicators();
      nav.querySelectorAll('.drag-target-folder').forEach(el => el.classList.remove('drag-target-folder'));
    });

    nav.addEventListener('dragover', (e) => {
      if (!e.dataTransfer) return;
      const types = Array.from(e.dataTransfer.types);
      const isPageDrag = types.includes('text/sidebar-page-id');
      const isFolderDrag = types.includes('text/sidebar-folder-id');
      if (!isPageDrag && !isFolderDrag) return;

      const target = e.target;
      if (isFolderDrag) {
        const folderItem = target?.closest?.('.folder-item');
        if (folderItem) {
          const targetFolderId = folderItem.dataset.folderId;
          if (draggingFolderId === targetFolderId) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          const rect = folderItem.getBoundingClientRect();
          const isAfter = e.clientY > rect.top + rect.height / 2;
          clearFolderDragIndicators();
          folderItem.classList.add(isAfter ? 'drag-folder-after' : 'drag-folder-before');
        } else if (pagesList && pagesList.contains(target)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          clearFolderDragIndicators();
          const folderItems = pagesList.querySelectorAll('.folder-item');
          const lastFolder = folderItems[folderItems.length - 1];
          if (lastFolder && lastFolder.dataset.folderId !== draggingFolderId) {
            lastFolder.classList.add('drag-folder-after');
          }
        }
        return;
      }

      // Page drag
      const pageItem = target?.closest?.('.page-item');
      if (pageItem && pageItem.dataset.pane !== 'bookmark' && draggingPageId !== pageItem.dataset.id) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const rect = pageItem.getBoundingClientRect();
        const isAfter = e.clientY > rect.top + rect.height / 2;
        clearPageDragIndicators();
        pageItem.classList.add(isAfter ? 'drag-page-after' : 'drag-page-before');
        return;
      }

      const folderItem = target?.closest?.('.folder-item');
      if (folderItem) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        nav.querySelectorAll('.drag-target-folder').forEach(el => el.classList.remove('drag-target-folder'));
        const header = folderItem.querySelector('.folder-header');
        if (header) header.classList.add('drag-target-folder');
        return;
      }

      if (pagesList && pagesList.contains(target)) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
      }
    });

    nav.addEventListener('dragleave', (e) => {
      const pageItem = e.target?.closest?.('.page-item');
      if (pageItem && !pageItem.contains(e.relatedTarget)) {
        pageItem.classList.remove('drag-page-before', 'drag-page-after');
      }
      const folderItem = e.target?.closest?.('.folder-item');
      if (folderItem && !folderItem.contains(e.relatedTarget)) {
        folderItem.classList.remove('drag-folder-before', 'drag-folder-after');
        const header = folderItem.querySelector('.folder-header');
        if (header) header.classList.remove('drag-target-folder');
      }
    });

    nav.addEventListener('drop', (e) => {
      if (!e.dataTransfer) return;
      const types = Array.from(e.dataTransfer.types);
      const isPageDrag = types.includes('text/sidebar-page-id');
      const isFolderDrag = types.includes('text/sidebar-folder-id');
      if (!isPageDrag && !isFolderDrag) return;

      const target = e.target;
      if (isFolderDrag) {
        const folderItem = target?.closest?.('.folder-item');
        const sourceFolderId = e.dataTransfer.getData('text/sidebar-folder-id') || draggingFolderId;
        clearFolderDragIndicators();
        if (folderItem) {
          e.preventDefault();
          const targetFolderId = folderItem.dataset.folderId;
          const rect = folderItem.getBoundingClientRect();
          const position = e.clientY > rect.top + rect.height / 2 ? 'after' : 'before';
          if (sourceFolderId && targetFolderId && sourceFolderId !== targetFolderId) {
            App.reorderFolders(sourceFolderId, targetFolderId, position);
          }
        } else if (pagesList && pagesList.contains(target) && sourceFolderId) {
          e.preventDefault();
          App.reorderFolders(sourceFolderId, null, 'end');
        }
        return;
      }

      const pageItem = target?.closest?.('.page-item');
      const sourcePageId = e.dataTransfer.getData('text/sidebar-page-id') || draggingPageId;
      clearPageDragIndicators();
      nav.querySelectorAll('.drag-target-folder').forEach(el => el.classList.remove('drag-target-folder'));

      if (pageItem && pageItem.dataset.pane !== 'bookmark') {
        e.preventDefault();
        const rect = pageItem.getBoundingClientRect();
        const position = e.clientY > rect.top + rect.height / 2 ? 'after' : 'before';
        if (sourcePageId && sourcePageId !== pageItem.dataset.id && App.reorderPage) {
          App.reorderPage(sourcePageId, pageItem.dataset.id, position);
        }
        return;
      }

      const folderItem = target?.closest?.('.folder-item');
      if (folderItem && sourcePageId) {
        e.preventDefault();
        const folderId = folderItem.dataset.folderId;
        if (folderId) App.movePageToFolder(sourcePageId, folderId);
        return;
      }

      if (pagesList && pagesList.contains(target) && sourcePageId) {
        e.preventDefault();
        App.movePageToFolder(sourcePageId, null);
      }
    });
  }

  function setFilter(query) {
    filterQuery = String(query || '');
    const input = document.getElementById('sidebar-filter-input');
    const clearBtn = document.getElementById('btn-sidebar-filter-clear');
    if (input && input.value !== filterQuery) input.value = filterQuery;
    if (clearBtn) clearBtn.classList.toggle('hidden', !filterQuery.trim());
    render();
  }

  function getFilter() {
    return filterQuery;
  }

  function initFilterControls() {
    const filterInput = document.getElementById('sidebar-filter-input');
    const clearBtn = document.getElementById('btn-sidebar-filter-clear');
    const toggleAllBtn = document.getElementById('btn-toggle-all-folders');

    if (filterInput) {
      filterInput.addEventListener('input', (e) => {
        setFilter(e.target.value);
      });
      filterInput.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && filterQuery) {
          e.preventDefault();
          setFilter('');
        }
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        setFilter('');
        if (filterInput) filterInput.focus();
      });
    }

    if (toggleAllBtn) {
      toggleAllBtn.addEventListener('click', toggleAllFolders);
    }
  }

  function init() {
    initDelegatedNavigationEvents();
    initFilterControls();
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

  return {
    init,
    render,
    setActive,
    startRename,
    startFolderRename,
    updatePageTitle,
    setFilter,
    getFilter,
    toggleAllFolders,
    toggleFolder,
    getRenderMetrics: () => ({ ...lastRenderMetrics }),
  };
})();

window.SidebarModule = SidebarModule;
