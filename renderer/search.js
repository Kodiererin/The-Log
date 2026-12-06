/* ─────────────────────────────────────────────────────────────
   SEARCH.JS — Ctrl+K Unified Quick Search Modal
   Searches Pages (Titles, Tags, Contents), Sticky Notes, & Folders
   ───────────────────────────────────────────────────────────── */

'use strict';

const SearchModule = (() => {
  let isOpen = false;
  let focusedIndex = -1;
  let filteredItems = [];

  function open() {
    if (isOpen) return;
    isOpen = true;
    focusedIndex = -1;
    filteredItems = [];

    const overlay = document.getElementById('search-overlay');
    overlay.classList.remove('hidden');

    const input = document.getElementById('search-input');
    input.value = '';
    input.focus();

    renderResults('');
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    document.getElementById('search-overlay').classList.add('hidden');
    document.getElementById('search-input').value = '';
  }

  function getPagePlainText(page) {
    if (!page.content) return '';
    if (window.App && window.App.extractPlainText) {
      return window.App.extractPlainText(page.content).replace(/\n+/g, ' ');
    }
    return String(page.content).replace(/\n+/g, ' ');
  }

  function extractContentSnippet(fullText, query) {
    if (!query) return '';
    const lowerText = fullText.toLowerCase();
    const lowerQuery = query.toLowerCase();
    const idx = lowerText.indexOf(lowerQuery);
    if (idx === -1) return '';

    const start = Math.max(0, idx - 25);
    const end = Math.min(fullText.length, idx + query.length + 55);
    let snippet = fullText.substring(start, end).trim();
    if (start > 0) snippet = '…' + snippet;
    if (end < fullText.length) snippet = snippet + '…';
    return snippet;
  }

  function renderResults(query) {
    const container = document.getElementById('search-results');
    const pages = App.state.pages || [];
    const stickyNotes = App.state.stickyNotes || [];
    const folders = App.state.folders || [];
    container.innerHTML = '';

    const q = query.trim().toLowerCase();
    const isTagSearch = q.startsWith('#');
    const tagQuery = isTagSearch ? q.slice(1) : null;
    const wm = window.WorkspaceModule;
    const unlockedPages = pages.filter(p => !p.folderId || !wm || !wm.isFolderLockedNow(p.folderId));

    const results = [];

    if (q === '') {
      unlockedPages.slice(0, 14).forEach(p => results.push({ type: 'page', item: p, snippet: '' }));
      stickyNotes.slice(0, 6).forEach(n => results.push({ type: 'sticky', item: n, snippet: (n.content || '').trim().slice(0, 80) }));
    } else if (isTagSearch) {
      unlockedPages
        .filter(p => (p.tags || []).some(t => t.toLowerCase().includes(tagQuery)))
        .slice(0, 20)
        .forEach(p => results.push({ type: 'page', item: p, snippet: '' }));
    } else {
      unlockedPages.forEach(p => {
        const titleMatch   = (p.title || 'Untitled').toLowerCase().includes(q);
        const tagMatch     = (p.tags || []).some(t => t.toLowerCase().includes(q));
        const plainText    = getPagePlainText(p);
        const contentMatch = plainText.toLowerCase().includes(q);

        if (titleMatch || tagMatch || contentMatch) {
          const snippet = contentMatch ? extractContentSnippet(plainText, q) : '';
          results.push({ type: 'page', item: p, snippet });
        }
      });

      stickyNotes.forEach(n => {
        const titleMatch   = (n.title || '').toLowerCase().includes(q);
        const contentMatch = (n.content || '').toLowerCase().includes(q);
        if (titleMatch || contentMatch) {
          const snippet = contentMatch ? extractContentSnippet(n.content || '', q) : '';
          results.push({ type: 'sticky', item: n, snippet });
        }
      });

      folders.forEach(f => {
        if ((f.name || '').toLowerCase().includes(q)) {
          results.push({ type: 'folder', item: f, snippet: '' });
        }
      });
    }

    filteredItems = results.slice(0, 24);

    if (filteredItems.length === 0) {
      container.innerHTML = `
        <div class="search-empty">
          ${isTagSearch
            ? `No pages with tag <strong>#${escapeHtml(tagQuery)}</strong>`
            : `No results found for "<strong>${escapeHtml(query)}</strong>"`}
          <div class="search-hint">Search pages, sticky notes, folders, or use <code>#tag</code></div>
        </div>`;
      return;
    }

    filteredItems.forEach((entry, idx) => {
      const el = document.createElement('div');
      el.className = 'search-result-item';
      el.dataset.idx = idx;

      if (entry.type === 'page') {
        const page = entry.item;
        const title = page.title || 'Untitled';
        const highlightedTitle = q && !isTagSearch ? highlightMatch(title, q) : escapeHtml(title);
        const highlightedSnippet = entry.snippet && q ? highlightMatch(entry.snippet, q) : '';

        let tagHtml = '';
        if (page.tags && page.tags.length > 0) {
          tagHtml = `<span class="search-result-tags">`;
          page.tags.slice(0, 3).forEach(tag => {
            const isMatch = isTagSearch && tag.toLowerCase().includes(tagQuery);
            tagHtml += `<span class="search-result-tag${isMatch ? ' tag-match' : ''}">#${escapeHtml(tag)}</span>`;
          });
          tagHtml += `</span>`;
        }

        el.innerHTML = `
          <span class="search-result-icon">${escapeHtml(page.icon || '📄')}</span>
          <div class="search-result-info">
            <div class="search-result-header-row">
              <span class="search-result-title">${highlightedTitle}</span>
              ${tagHtml}
            </div>
            ${highlightedSnippet ? `<div class="search-result-snippet">${highlightedSnippet}</div>` : ''}
          </div>
        `;
      } else if (entry.type === 'sticky') {
        const note = entry.item;
        const title = (note.title || '').trim() || 'Sticky Note';
        const highlightedTitle = q ? highlightMatch(title, q) : escapeHtml(title);
        const highlightedSnippet = entry.snippet && q ? highlightMatch(entry.snippet, q) : escapeHtml(entry.snippet || '');

        el.innerHTML = `
          <span class="search-result-icon">🗒️</span>
          <div class="search-result-info">
            <div class="search-result-header-row">
              <span class="search-result-title">${highlightedTitle}</span>
              <span class="search-result-tag tag-match">Sticky Note</span>
            </div>
            ${highlightedSnippet ? `<div class="search-result-snippet">${highlightedSnippet}</div>` : ''}
          </div>
        `;
      } else {
        const folder = entry.item;
        const highlightedTitle = q ? highlightMatch(folder.name || 'Folder', q) : escapeHtml(folder.name || 'Folder');
        const count = pages.filter(p => p.folderId === folder.id).length;

        el.innerHTML = `
          <span class="search-result-icon">${escapeHtml(folder.icon || '📁')}</span>
          <div class="search-result-info">
            <div class="search-result-header-row">
              <span class="search-result-title">${highlightedTitle}</span>
              <span class="search-result-tag">Folder · ${count} page${count === 1 ? '' : 's'}</span>
            </div>
          </div>
        `;
      }

      el.addEventListener('click', () => activateEntry(entry));
      el.addEventListener('mouseenter', () => setFocus(idx));
      container.appendChild(el);
    });

    if (focusedIndex >= 0) setFocus(Math.min(focusedIndex, filteredItems.length - 1));
  }

  async function activateEntry(entry) {
    if (!entry) return;
    close();
    if (entry.type === 'page') {
      App.navigateToPage(entry.item.id);
    } else if (entry.type === 'sticky') {
      if (window.StickyNotesModule) {
        window.StickyNotesModule.openPanel(entry.item.id);
      }
    } else if (entry.type === 'folder') {
      const wm = window.WorkspaceModule;
      if (wm && wm.isFolderLockedNow(entry.item.id)) {
        const ok = await wm.unlockFolderPrompt(entry.item.id);
        if (!ok) return;
      }
      if (App.state.collapsedFolders) {
        App.state.collapsedFolders.delete(entry.item.id);
        if (App.persistCollapsedFolders) App.persistCollapsedFolders();
        if (window.SidebarModule) window.SidebarModule.render();
      }
      const firstPage = (App.state.pages || []).find(p => p.folderId === entry.item.id);
      if (firstPage) App.navigateToPage(firstPage.id);
      else if (wm) wm.openFolderOverview(entry.item.id);
    }
  }

  function setFocus(idx) {
    focusedIndex = idx;
    const items = document.querySelectorAll('.search-result-item');
    items.forEach((el, i) => {
      el.classList.toggle('focused', i === idx);
    });
    if (idx >= 0 && items[idx]) {
      items[idx].scrollIntoView({ block: 'nearest' });
    }
  }

  function highlightMatch(text, query) {
    const escaped = escapeHtml(text);
    const q = escapeHtml(query);
    const regex = new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
    return escaped.replace(regex, '<mark>$1</mark>');
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.appendChild(document.createTextNode(str));
    return div.innerHTML;
  }

  function init() {
    const overlay = document.getElementById('search-overlay');
    const input   = document.getElementById('search-input');

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close();
    });

    input.addEventListener('input', () => {
      focusedIndex = -1;
      renderResults(input.value);
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { close(); return; }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (filteredItems.length > 0) {
          setFocus(focusedIndex < 0 ? 0 : Math.min(focusedIndex + 1, filteredItems.length - 1));
        }
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (filteredItems.length > 0) {
          setFocus(Math.max(focusedIndex - 1, 0));
        }
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const target = focusedIndex >= 0 ? filteredItems[focusedIndex] : filteredItems[0];
        if (target) activateEntry(target);
      }
    });
  }

  return { init, open, close };
})();

window.SearchModule = SearchModule;
