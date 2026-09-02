/* ─────────────────────────────────────────────────────────────
   SEARCH.JS — Ctrl+K Quick Search Modal
   Full-text search across Page Titles, Tags, and Note Contents
   ───────────────────────────────────────────────────────────── */

'use strict';

const SearchModule = (() => {
  let isOpen = false;
  let focusedIndex = -1;
  let filteredPages = [];

  function open() {
    if (isOpen) return;
    isOpen = true;
    focusedIndex = -1;
    filteredPages = [];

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
    try {
      const delta = JSON.parse(page.content);
      if (delta && delta.ops) {
        return delta.ops
          .map(op => (typeof op.insert === 'string' ? op.insert : ''))
          .join('')
          .replace(/\n+/g, ' ');
      }
    } catch (_) {
      return String(page.content).replace(/\n+/g, ' ');
    }
    return String(page.content).replace(/\n+/g, ' ');
  }

  function extractContentSnippet(fullText, query, maxLen = 90) {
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
    const pages = App.state.pages;
    container.innerHTML = '';

    const q = query.trim().toLowerCase();
    const isTagSearch = q.startsWith('#');
    const tagQuery = isTagSearch ? q.slice(1) : null;

    if (q === '') {
      filteredPages = pages.slice(0, 20).map(p => ({ page: p, snippet: '' }));
    } else if (isTagSearch) {
      filteredPages = pages
        .filter(p => (p.tags || []).some(t => t.toLowerCase().includes(tagQuery)))
        .slice(0, 20)
        .map(p => ({ page: p, snippet: '' }));
    } else {
      const matches = [];
      pages.forEach(p => {
        const titleMatch = (p.title || 'Untitled').toLowerCase().includes(q);
        const tagMatch   = (p.tags || []).some(t => t.toLowerCase().includes(q));
        const plainText  = getPagePlainText(p);
        const contentMatch = plainText.toLowerCase().includes(q);

        if (titleMatch || tagMatch || contentMatch) {
          const snippet = contentMatch ? extractContentSnippet(plainText, q) : '';
          matches.push({ page: p, snippet });
        }
      });
      filteredPages = matches.slice(0, 20);
    }

    if (filteredPages.length === 0) {
      container.innerHTML = `
        <div class="search-empty">
          ${isTagSearch
            ? `No pages with tag <strong>#${escapeHtml(tagQuery)}</strong>`
            : `No results found for "<strong>${escapeHtml(query)}</strong>"`}
          <div class="search-hint">Search across titles, full note text, or use <code>#tag</code></div>
        </div>`;
      return;
    }

    filteredPages.forEach(({ page, snippet }, idx) => {
      const item = document.createElement('div');
      item.className = 'search-result-item';
      item.dataset.idx = idx;

      const title = page.title || 'Untitled';
      const highlightedTitle = q && !isTagSearch ? highlightMatch(title, q) : escapeHtml(title);
      const highlightedSnippet = snippet && q ? highlightMatch(snippet, q) : '';

      let tagHtml = '';
      if (page.tags && page.tags.length > 0) {
        tagHtml = `<span class="search-result-tags">`;
        page.tags.slice(0, 3).forEach(tag => {
          const isMatch = isTagSearch && tag.toLowerCase().includes(tagQuery);
          tagHtml += `<span class="search-result-tag${isMatch ? ' tag-match' : ''}">#${escapeHtml(tag)}</span>`;
        });
        tagHtml += `</span>`;
      }

      let snippetHtml = '';
      if (highlightedSnippet) {
        snippetHtml = `<div class="search-result-snippet">${highlightedSnippet}</div>`;
      }

      item.innerHTML = `
        <span class="search-result-icon">${page.icon || '📄'}</span>
        <div class="search-result-info">
          <div class="search-result-header-row">
            <span class="search-result-title">${highlightedTitle}</span>
            ${tagHtml}
          </div>
          ${snippetHtml}
        </div>
      `;

      item.addEventListener('click', () => selectPage(page.id));
      item.addEventListener('mouseenter', () => setFocus(idx));
      container.appendChild(item);
    });

    if (focusedIndex >= 0) setFocus(Math.min(focusedIndex, filteredPages.length - 1));
  }

  function selectPage(id) {
    close();
    App.navigateToPage(id);
  }

  function setFocus(idx) {
    focusedIndex = idx;
    document.querySelectorAll('.search-result-item').forEach((el, i) => {
      el.classList.toggle('focused', i === idx);
    });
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
        setFocus(Math.min(focusedIndex + 1, filteredPages.length - 1));
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setFocus(Math.max(focusedIndex - 1, 0));
      }
      if (e.key === 'Enter') {
        if (focusedIndex >= 0 && filteredPages[focusedIndex]) {
          selectPage(filteredPages[focusedIndex].page.id);
        }
      }
    });
  }

  return { init, open, close };
})();

window.SearchModule = SearchModule;
