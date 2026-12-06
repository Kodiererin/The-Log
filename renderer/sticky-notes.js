/* ─────────────────────────────────────────────────────────────
   STICKY-NOTES.JS — Enterprise OneNote-style Sticky Notes
   Top Pinned Strip, Multi-Column Grid Board, Right Side Dock,
   Pop-Out Floating Cards, Color Filters, Search, Convert to Page
   ───────────────────────────────────────────────────────────── */

'use strict';

const StickyNotesModule = (() => {
  const COLORS = [
    { id: 'yellow', label: 'Yellow', hex: '#eab308' },
    { id: 'blue',   label: 'Blue',   hex: '#38bdf8' },
    { id: 'green',  label: 'Green',  hex: '#34d399' },
    { id: 'pink',   label: 'Pink',   hex: '#f472b6' },
    { id: 'purple', label: 'Purple', hex: '#a78bfa' },
    { id: 'slate',  label: 'Slate',  hex: '#94a3b8' },
  ];

  let isPanelOpen = false;
  let layoutMode = 'board'; // 'board' | 'dock'
  let activeFilter = 'all'; // 'all' | 'pinned'
  let activeColorFilter = 'all';
  let searchQuery = '';
  let topZIndex = 8010;
  let undoTimer = null;
  let lastDeleted = null;

  function getNotes() {
    return App.state.stickyNotes || [];
  }

  function getNote(id) {
    return getNotes().find(n => n.id === id) || null;
  }

  function saveNow() {
    if (window.api && window.api.saveStickyNotes) {
      window.api.saveStickyNotes(getNotes());
    }
  }

  function formatRelativeTime(ts) {
    if (!ts) return 'Just now';
    const diff = Date.now() - ts;
    if (diff < 60000) return 'Just now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function getColorHex(colorId) {
    return (COLORS.find(c => c.id === colorId) || COLORS[0]).hex;
  }

  function getStaggeredPosition() {
    const floatingCount = getNotes().filter(n => n.floating).length;
    const offset = (floatingCount % 6) * 28;
    return {
      x: Math.max(20, Math.min(window.innerWidth - 310, window.innerWidth - 340 - offset)),
      y: Math.max(58, Math.min(window.innerHeight - 240, 88 + offset)),
    };
  }

  // ── CRUD ────────────────────────────────────────────────────
  function createNote({ title = '', content = '', color = 'yellow', pinned = false, floating = false } = {}) {
    const pos = getStaggeredPosition();
    const chosenColor = activeColorFilter !== 'all' ? activeColorFilter : color;
    const note = {
      id: App.generateId ? App.generateId() : ('sn_' + Date.now().toString(36)),
      title,
      content,
      color: chosenColor,
      pinned,
      floating,
      minimized: false,
      x: pos.x,
      y: pos.y,
      width: 280,
      height: 210,
      zIndex: ++topZIndex,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    App.state.stickyNotes.unshift(note);
    saveNow();
    render();
    return note;
  }

  function updateNote(id, changes, { rerender = false } = {}) {
    const idx = App.state.stickyNotes.findIndex(n => n.id === id);
    if (idx === -1) return null;
    App.state.stickyNotes[idx] = {
      ...App.state.stickyNotes[idx],
      ...changes,
      updatedAt: Date.now(),
    };
    App.persistStickyNotes();
    if (rerender) {
      render();
    } else {
      renderTopNav();
    }
    return App.state.stickyNotes[idx];
  }

  function togglePin(id) {
    const note = getNote(id);
    if (!note) return;
    note.pinned = !note.pinned;
    note.updatedAt = Date.now();
    saveNow();
    render();
    App.showToast(note.pinned ? 'Sticky note pinned to top bar' : 'Sticky note unpinned');
  }

  function toggleFloat(id, forceState) {
    const note = getNote(id);
    if (!note) return;
    const next = typeof forceState === 'boolean' ? forceState : !note.floating;
    note.floating = next;
    if (next) {
      note.minimized = false;
      note.zIndex = ++topZIndex;
      if (typeof note.x !== 'number' || typeof note.y !== 'number') {
        const pos = getStaggeredPosition();
        note.x = pos.x;
        note.y = pos.y;
      }
    }
    saveNow();
    render();
  }

  function deleteNote(id) {
    const idx = App.state.stickyNotes.findIndex(n => n.id === id);
    if (idx === -1) return;
    const [removed] = App.state.stickyNotes.splice(idx, 1);
    lastDeleted = { note: removed, index: idx };
    saveNow();
    render();
    showUndoToast();
  }

  function restoreLastDeleted() {
    if (!lastDeleted) return;
    const { note, index } = lastDeleted;
    lastDeleted = null;
    const insertAt = Math.min(index, App.state.stickyNotes.length);
    App.state.stickyNotes.splice(insertAt, 0, note);
    saveNow();
    render();
    removeUndoToast();
  }

  function convertToPage(id) {
    const note = getNote(id);
    if (!note) return;
    const title = note.title.trim() || 'Sticky Note';
    const page = App.createPage('📝', title);
    const delta = { ops: [{ insert: (note.content || '') + '\n' }] };
    App.updatePage(page.id, { content: JSON.stringify(delta) });
    if (window.SidebarModule) window.SidebarModule.render();
    closePanel();
    App.navigateToPage(page.id);
    App.showToast(`Converted "${title}" to a page`);
  }

  async function copyNote(id) {
    const note = getNote(id);
    if (!note) return;
    const text = [note.title, note.content].filter(Boolean).join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      App.showToast('Copied sticky note to clipboard');
    } catch {
      App.showToast('Nothing to copy');
    }
  }

  // ── Undo Toast ──────────────────────────────────────────────
  function removeUndoToast() {
    const existing = document.getElementById('sticky-undo-toast');
    if (existing) existing.remove();
    if (undoTimer) {
      clearTimeout(undoTimer);
      undoTimer = null;
    }
  }

  function showUndoToast() {
    removeUndoToast();
    const toast = document.createElement('div');
    toast.id = 'sticky-undo-toast';
    toast.className = 'sticky-undo-toast';
    toast.innerHTML = `
      <span>Sticky note deleted</span>
      <button type="button" class="sticky-undo-btn">Undo</button>
    `;
    toast.querySelector('.sticky-undo-btn').addEventListener('click', restoreLastDeleted);
    document.body.appendChild(toast);
    undoTimer = setTimeout(removeUndoToast, 4500);
  }

  // ── Layout & Panel Open/Close ───────────────────────────────
  function applyLayoutMode(mode) {
    layoutMode = mode === 'dock' ? 'dock' : 'board';
    const panel = document.getElementById('sticky-notes-panel');
    const btnBoard = document.getElementById('btn-sticky-mode-board');
    const btnDock  = document.getElementById('btn-sticky-mode-dock');

    if (panel) {
      panel.classList.toggle('mode-board', layoutMode === 'board');
      panel.classList.toggle('mode-dock', layoutMode === 'dock');
    }
    if (btnBoard) btnBoard.classList.toggle('active', layoutMode === 'board');
    if (btnDock) btnDock.classList.toggle('active', layoutMode === 'dock');

    if (App.state && App.state.settings) {
      App.state.settings.stickyLayout = layoutMode;
      if (App.persistSettings) App.persistSettings();
    }
  }

  function openPanel(focusNoteId = null) {
    isPanelOpen = true;
    const panel = document.getElementById('sticky-notes-panel');
    const btn = document.getElementById('btn-sticky-notes');
    if (panel) panel.classList.remove('hidden');
    if (btn) btn.classList.add('active');
    renderPanel();

    if (focusNoteId) {
      requestAnimationFrame(() => focusPanelNote(focusNoteId));
    }
  }

  function closePanel() {
    isPanelOpen = false;
    const panel = document.getElementById('sticky-notes-panel');
    const btn = document.getElementById('btn-sticky-notes');
    if (panel) panel.classList.add('hidden');
    if (btn) btn.classList.remove('active');
  }

  function togglePanel() {
    if (isPanelOpen) closePanel();
    else openPanel();
  }

  function closeIfBoardMode() {
    if (isPanelOpen && layoutMode === 'board') {
      closePanel();
    }
  }

  function focusPanelNote(id) {
    const card = document.querySelector(`#sticky-notes-list .sticky-card[data-id="${id}"]`);
    if (!card) return;
    card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const titleInput = card.querySelector('.sticky-title-input');
    const bodyInput = card.querySelector('.sticky-body-input');
    if (titleInput && !titleInput.value) titleInput.focus();
    else if (bodyInput) bodyInput.focus();
  }

  function focusFloatingNote(id) {
    const card = document.querySelector(`#floating-sticky-layer .floating-sticky-note[data-id="${id}"]`);
    if (!card) return;
    const note = getNote(id);
    if (note) {
      note.zIndex = ++topZIndex;
      card.style.zIndex = String(note.zIndex);
    }
    card.classList.add('pulse-highlight');
    setTimeout(() => card.classList.remove('pulse-highlight'), 650);
    const textarea = card.querySelector('.floating-sticky-textarea');
    if (textarea) textarea.focus();
  }

  // ── Render Top Navigation & Pinned Sticky Strip ─────────────
  function renderTopNav() {
    const notes = getNotes();
    const badge = document.getElementById('sticky-notes-badge');
    const panelCount = document.getElementById('sticky-panel-count');
    const pinnedBar = document.getElementById('pinned-sticky-bar');
    const strip = document.getElementById('pinned-sticky-strip');

    if (badge) {
      badge.textContent = String(notes.length);
      badge.classList.toggle('hidden', notes.length === 0);
    }
    if (panelCount) {
      panelCount.textContent = String(notes.length);
    }

    if (!strip || !pinnedBar) return;

    const pinnedNotes = notes.filter(n => n.pinned);
    pinnedBar.classList.toggle('hidden', pinnedNotes.length === 0);
    strip.innerHTML = '';

    pinnedNotes.forEach(note => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `pinned-sticky-chip${note.floating ? ' floating-active' : ''}`;
      const label = (note.title || '').trim() || (note.content || '').trim().split('\n')[0] || 'Pinned Note';
      chip.title = `${label} — Click to open floating sticky note`;
      chip.innerHTML = `
        <span class="pinned-sticky-dot" style="background:${getColorHex(note.color)}"></span>
        <span class="pinned-sticky-label">${App.escapeHtml(label)}</span>
      `;
      chip.addEventListener('click', () => {
        if (!note.floating || note.minimized) {
          toggleFloat(note.id, true);
          requestAnimationFrame(() => focusFloatingNote(note.id));
        } else {
          focusFloatingNote(note.id);
        }
      });
      strip.appendChild(chip);
    });
  }

  // ── Color Filter Dots ───────────────────────────────────────
  function renderColorFilters() {
    const container = document.getElementById('sticky-color-filters');
    if (!container) return;

    container.innerHTML = '';

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = `sticky-color-filter-all${activeColorFilter === 'all' ? ' active' : ''}`;
    allBtn.textContent = 'All';
    allBtn.addEventListener('click', () => {
      activeColorFilter = 'all';
      renderColorFilters();
      renderPanel();
    });
    container.appendChild(allBtn);

    COLORS.forEach(c => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = `sticky-color-filter-dot${activeColorFilter === c.id ? ' active' : ''}`;
      dot.style.background = c.hex;
      dot.title = `Filter: ${c.label}`;
      dot.addEventListener('click', () => {
        activeColorFilter = activeColorFilter === c.id ? 'all' : c.id;
        renderColorFilters();
        renderPanel();
      });
      container.appendChild(dot);
    });
  }

  // ── Build Color Palette Popover ─────────────────────────────
  function createColorPalette(currentColor, onSelect) {
    const palette = document.createElement('div');
    palette.className = 'sticky-color-palette hidden';
    COLORS.forEach(c => {
      const swatch = document.createElement('button');
      swatch.type = 'button';
      swatch.className = `sticky-swatch${c.id === currentColor ? ' active' : ''}`;
      swatch.style.background = c.hex;
      swatch.title = c.label;
      swatch.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelect(c.id);
        palette.classList.add('hidden');
      });
      palette.appendChild(swatch);
    });
    return palette;
  }

  function autoResizeTextarea(el) {
    el.style.height = 'auto';
    el.style.height = Math.min(240, Math.max(88, el.scrollHeight)) + 'px';
  }

  function syncInputToSibling(id, field, value, sourceType) {
    if (sourceType !== 'floating') {
      const floatCard = document.querySelector(`#floating-sticky-layer .floating-sticky-note[data-id="${id}"]`);
      if (floatCard) {
        const target = floatCard.querySelector(field === 'title' ? '.floating-sticky-title' : '.floating-sticky-textarea');
        if (target && target.value !== value) target.value = value;
      }
    }
    if (sourceType !== 'panel') {
      const panelCard = document.querySelector(`#sticky-notes-list .sticky-card[data-id="${id}"]`);
      if (panelCard) {
        const target = panelCard.querySelector(field === 'title' ? '.sticky-title-input' : '.sticky-body-input');
        if (target && target.value !== value) {
          target.value = value;
          if (field === 'content') autoResizeTextarea(target);
        }
      }
    }
  }

  function buildPanelCard(note) {
    const card = document.createElement('div');
    card.className = `sticky-card sticky-theme-${note.color || 'yellow'}${note.pinned ? ' pinned' : ''}`;
    card.dataset.id = note.id;

    card.innerHTML = `
      <div class="sticky-card-header">
        <button type="button" class="sticky-color-btn" title="Change color"></button>
        <input type="text" class="sticky-title-input" placeholder="Note title…" value="${App.escapeHtml(note.title || '')}" spellcheck="false" />
        <div class="sticky-card-actions">
          <button type="button" class="sticky-action-btn sticky-pin-btn ${note.pinned ? 'pinned-active' : ''}" title="${note.pinned ? 'Unpin sticky note' : 'Pin to top bar'}">
            <i data-lucide="${note.pinned ? 'pin-off' : 'pin'}"></i>
          </button>
          <button type="button" class="sticky-action-btn sticky-float-btn ${note.floating ? 'float-active' : ''}" title="${note.floating ? 'Dock floating note' : 'Pop out as floating sticky note'}">
            <i data-lucide="picture-in-picture-2"></i>
          </button>
          <button type="button" class="sticky-action-btn sticky-copy-btn" title="Copy note text">
            <i data-lucide="copy"></i>
          </button>
          <button type="button" class="sticky-action-btn sticky-to-page-btn" title="Convert to Page">
            <i data-lucide="file-plus"></i>
          </button>
          <button type="button" class="sticky-action-btn danger sticky-delete-btn" title="Delete sticky note">
            <i data-lucide="trash-2"></i>
          </button>
        </div>
      </div>
      <textarea class="sticky-body-input" placeholder="Write a quick note…"></textarea>
      <div class="sticky-card-footer">
        <span class="sticky-time">${formatRelativeTime(note.updatedAt)}</span>
        <div class="sticky-badges">
          ${note.pinned ? '<span class="sticky-mini-badge is-pinned">Pinned</span>' : ''}
          ${note.floating ? '<span class="sticky-mini-badge">Floating</span>' : ''}
        </div>
      </div>
    `;

    const header = card.querySelector('.sticky-card-header');
    const colorBtn = card.querySelector('.sticky-color-btn');
    const palette = createColorPalette(note.color || 'yellow', (newColor) => {
      updateNote(note.id, { color: newColor }, { rerender: true });
    });
    header.appendChild(palette);

    colorBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      document.querySelectorAll('.sticky-color-palette').forEach(p => {
        if (p !== palette) p.classList.add('hidden');
      });
      palette.classList.toggle('hidden');
    });

    const titleInput = card.querySelector('.sticky-title-input');
    titleInput.addEventListener('input', () => {
      updateNote(note.id, { title: titleInput.value });
      syncInputToSibling(note.id, 'title', titleInput.value, 'panel');
    });

    const bodyInput = card.querySelector('.sticky-body-input');
    bodyInput.value = note.content || '';
    requestAnimationFrame(() => autoResizeTextarea(bodyInput));
    bodyInput.addEventListener('input', () => {
      autoResizeTextarea(bodyInput);
      updateNote(note.id, { content: bodyInput.value });
      syncInputToSibling(note.id, 'content', bodyInput.value, 'panel');
    });

    card.querySelector('.sticky-pin-btn').addEventListener('click', () => togglePin(note.id));
    card.querySelector('.sticky-float-btn').addEventListener('click', () => {
      toggleFloat(note.id);
      if (getNote(note.id)?.floating) {
        requestAnimationFrame(() => focusFloatingNote(note.id));
      }
    });
    card.querySelector('.sticky-copy-btn').addEventListener('click', () => copyNote(note.id));
    card.querySelector('.sticky-to-page-btn').addEventListener('click', () => convertToPage(note.id));
    card.querySelector('.sticky-delete-btn').addEventListener('click', () => deleteNote(note.id));

    return card;
  }

  // ── Render Board / Side Panel Feed ──────────────────────────
  function renderPanel() {
    if (!isPanelOpen) return;
    const container = document.getElementById('sticky-notes-list');
    if (!container) return;

    container.innerHTML = '';

    const q = searchQuery.trim().toLowerCase();
    let list = [...getNotes()];

    if (activeFilter === 'pinned') {
      list = list.filter(n => n.pinned);
    }
    if (activeColorFilter !== 'all') {
      list = list.filter(n => (n.color || 'yellow') === activeColorFilter);
    }
    if (q) {
      list = list.filter(n =>
        (n.title || '').toLowerCase().includes(q) ||
        (n.content || '').toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'sticky-empty-state';
      empty.innerHTML = `
        <i data-lucide="sticky-note"></i>
        <p>${q || activeColorFilter !== 'all'
          ? 'No sticky notes match your current filters.'
          : activeFilter === 'pinned'
            ? 'No pinned sticky notes yet. Pin any note to keep it in the top bar!'
            : 'Capture quick thoughts, reminders, or meeting snippets across a clean multi-column board.'}</p>
        ${!q && activeColorFilter === 'all' && activeFilter === 'all'
          ? '<button type="button" class="sticky-new-btn" id="btn-sticky-empty-new"><i data-lucide="plus"></i> Create Sticky Note</button>'
          : ''}
      `;
      container.appendChild(empty);
      const emptyNew = empty.querySelector('#btn-sticky-empty-new');
      if (emptyNew) {
        emptyNew.addEventListener('click', () => {
          const created = createNote();
          requestAnimationFrame(() => focusPanelNote(created.id));
        });
      }
      App.refreshIcons();
      return;
    }

    const pinned = list.filter(n => n.pinned);
    const others = list.filter(n => !n.pinned);

    if (pinned.length > 0) {
      const sec = document.createElement('div');
      sec.className = 'sticky-section';
      sec.innerHTML = `
        <div class="sticky-section-header">
          <i data-lucide="pin"></i>
          <span>Pinned (${pinned.length})</span>
        </div>
        <div class="sticky-grid"></div>
      `;
      const grid = sec.querySelector('.sticky-grid');
      pinned.forEach(note => grid.appendChild(buildPanelCard(note)));
      container.appendChild(sec);
    }

    if (others.length > 0) {
      const sec = document.createElement('div');
      sec.className = 'sticky-section';
      if (pinned.length > 0) {
        sec.innerHTML = `
          <div class="sticky-section-header">
            <span>Notes (${others.length})</span>
          </div>
          <div class="sticky-grid"></div>
        `;
      } else {
        sec.innerHTML = `<div class="sticky-grid"></div>`;
      }
      const grid = sec.querySelector('.sticky-grid');
      others.forEach(note => grid.appendChild(buildPanelCard(note)));
      container.appendChild(sec);
    }

    App.refreshIcons();
  }

  // ── Render Floating Sticky Notes ────────────────────────────
  function renderFloatingNotes() {
    const layer = document.getElementById('floating-sticky-layer');
    if (!layer) return;

    layer.innerHTML = '';

    const floatingNotes = getNotes().filter(n => n.floating);
    floatingNotes.forEach(note => {
      const card = document.createElement('div');
      card.className = `floating-sticky-note sticky-theme-${note.color || 'yellow'}${note.minimized ? ' minimized' : ''}`;
      card.dataset.id = note.id;

      const clampedX = Math.max(8, Math.min(window.innerWidth - 230, note.x ?? 100));
      const clampedY = Math.max(48, Math.min(window.innerHeight - 60, note.y ?? 90));
      card.style.left = clampedX + 'px';
      card.style.top = clampedY + 'px';
      if (note.width) card.style.width = note.width + 'px';
      if (!note.minimized && note.height) card.style.height = note.height + 'px';
      card.style.zIndex = String(note.zIndex || ++topZIndex);

      card.innerHTML = `
        <div class="floating-sticky-header">
          <button type="button" class="sticky-color-btn" title="Change color"></button>
          <input type="text" class="floating-sticky-title" placeholder="Sticky note…" value="${App.escapeHtml(note.title || '')}" spellcheck="false" />
          <div class="sticky-card-actions">
            <button type="button" class="sticky-action-btn sticky-pin-btn ${note.pinned ? 'pinned-active' : ''}" title="${note.pinned ? 'Unpin' : 'Pin to top bar'}">
              <i data-lucide="${note.pinned ? 'pin-off' : 'pin'}"></i>
            </button>
            <button type="button" class="sticky-action-btn sticky-min-btn" title="${note.minimized ? 'Expand' : 'Collapse'}">
              <i data-lucide="${note.minimized ? 'maximize-2' : 'minus'}"></i>
            </button>
            <button type="button" class="sticky-action-btn sticky-dock-btn" title="Dock back to Sticky Notes">
              <i data-lucide="x"></i>
            </button>
            <button type="button" class="sticky-action-btn danger sticky-delete-btn" title="Delete sticky note">
              <i data-lucide="trash-2"></i>
            </button>
          </div>
        </div>
        <div class="floating-sticky-body">
          <textarea class="floating-sticky-textarea" placeholder="Write a quick note…"></textarea>
        </div>
      `;

      const header = card.querySelector('.floating-sticky-header');
      const colorBtn = card.querySelector('.sticky-color-btn');
      const palette = createColorPalette(note.color || 'yellow', (newColor) => {
        updateNote(note.id, { color: newColor }, { rerender: true });
      });
      header.appendChild(palette);

      colorBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        document.querySelectorAll('.sticky-color-palette').forEach(p => {
          if (p !== palette) p.classList.add('hidden');
        });
        palette.classList.toggle('hidden');
      });

      card.addEventListener('mousedown', () => {
        note.zIndex = ++topZIndex;
        card.style.zIndex = String(note.zIndex);
      });

      header.addEventListener('mousedown', (e) => {
        if (e.target.closest('button') || e.target.closest('input') || e.target.closest('.sticky-color-palette')) return;
        e.preventDefault();
        const startX = e.clientX;
        const startY = e.clientY;
        const origLeft = parseInt(card.style.left, 10) || 0;
        const origTop = parseInt(card.style.top, 10) || 48;

        const onMove = (ev) => {
          const nextX = Math.max(8, Math.min(window.innerWidth - card.offsetWidth - 8, origLeft + (ev.clientX - startX)));
          const nextY = Math.max(48, Math.min(window.innerHeight - 48, origTop + (ev.clientY - startY)));
          card.style.left = nextX + 'px';
          card.style.top = nextY + 'px';
        };

        const onUp = () => {
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
          updateNote(note.id, {
            x: parseInt(card.style.left, 10),
            y: parseInt(card.style.top, 10),
          });
        };

        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      });

      card.addEventListener('mouseup', () => {
        if (!note.minimized) {
          const w = card.offsetWidth;
          const h = card.offsetHeight;
          if (w !== note.width || h !== note.height) {
            updateNote(note.id, { width: w, height: h });
          }
        }
      });

      const titleInput = card.querySelector('.floating-sticky-title');
      titleInput.addEventListener('input', () => {
        updateNote(note.id, { title: titleInput.value });
        syncInputToSibling(note.id, 'title', titleInput.value, 'floating');
      });

      const textarea = card.querySelector('.floating-sticky-textarea');
      textarea.value = note.content || '';
      textarea.addEventListener('input', () => {
        updateNote(note.id, { content: textarea.value });
        syncInputToSibling(note.id, 'content', textarea.value, 'floating');
      });

      card.querySelector('.sticky-pin-btn').addEventListener('click', () => togglePin(note.id));
      card.querySelector('.sticky-min-btn').addEventListener('click', () => {
        updateNote(note.id, { minimized: !note.minimized }, { rerender: true });
      });
      card.querySelector('.sticky-dock-btn').addEventListener('click', () => toggleFloat(note.id, false));
      card.querySelector('.sticky-delete-btn').addEventListener('click', () => deleteNote(note.id));

      layer.appendChild(card);
    });

    App.refreshIcons();
  }

  function render() {
    renderTopNav();
    renderPanel();
    renderFloatingNotes();
  }

  // ── Init & Event Bindings ───────────────────────────────────
  function init() {
    const savedLayout = App.state && App.state.settings && App.state.settings.stickyLayout;
    applyLayoutMode(savedLayout || 'board');
    renderColorFilters();

    const btnToggle    = document.getElementById('btn-sticky-notes');
    const btnQuick     = document.getElementById('btn-quick-sticky');
    const btnNew       = document.getElementById('btn-sticky-new');
    const btnClose     = document.getElementById('btn-sticky-close');
    const btnModeBoard = document.getElementById('btn-sticky-mode-board');
    const btnModeDock  = document.getElementById('btn-sticky-mode-dock');
    const btnBarNew    = document.getElementById('btn-pinned-bar-new');
    const btnBarBoard  = document.getElementById('btn-pinned-bar-board');
    const searchEl     = document.getElementById('sticky-search-input');
    const strip        = document.getElementById('pinned-sticky-strip');

    if (btnToggle) btnToggle.addEventListener('click', togglePanel);

    if (btnQuick) {
      btnQuick.addEventListener('click', () => {
        const created = createNote();
        openPanel(created.id);
      });
    }

    if (btnNew) {
      btnNew.addEventListener('click', () => {
        const created = createNote({ pinned: activeFilter === 'pinned' });
        requestAnimationFrame(() => focusPanelNote(created.id));
      });
    }

    if (btnClose) btnClose.addEventListener('click', closePanel);

    if (btnModeBoard) btnModeBoard.addEventListener('click', () => applyLayoutMode('board'));
    if (btnModeDock)  btnModeDock.addEventListener('click', () => applyLayoutMode('dock'));

    if (btnBarNew) {
      btnBarNew.addEventListener('click', () => {
        const created = createNote({ pinned: true });
        openPanel(created.id);
      });
    }

    if (btnBarBoard) {
      btnBarBoard.addEventListener('click', () => openPanel());
    }

    if (strip) {
      strip.addEventListener('wheel', (e) => {
        if (Math.abs(e.deltaY) > 0) {
          e.preventDefault();
          strip.scrollLeft += e.deltaY;
        }
      }, { passive: false });
    }

    if (searchEl) {
      searchEl.addEventListener('input', () => {
        searchQuery = searchEl.value;
        renderPanel();
      });
    }

    document.querySelectorAll('.sticky-filter-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.sticky-filter-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        activeFilter = tab.dataset.filter || 'all';
        renderPanel();
      });
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.sticky-color-btn') && !e.target.closest('.sticky-color-palette')) {
        document.querySelectorAll('.sticky-color-palette').forEach(p => p.classList.add('hidden'));
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isPanelOpen) {
        closePanel();
      }
    });

    render();
  }

  return {
    init,
    render,
    openPanel,
    closePanel,
    togglePanel,
    createNote,
    deleteNote,
    togglePin,
    toggleFloat,
    applyLayoutMode,
    closeIfBoardMode,
  };
})();

window.StickyNotesModule = StickyNotesModule;
