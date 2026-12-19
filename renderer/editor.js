/* ─────────────────────────────────────────────────────────────
   EDITOR.JS — Quill Rich Text Editor with Custom Diagram Embed Blot
   Supports headings, font sizes, text colors, text alignment,
   image uploads, divider lines, and diagram embeds.
   ───────────────────────────────────────────────────────────── */

'use strict';

// ── Register Custom Diagram Embed Blot in Quill ──────────────
let DiagramBlotRegistered = false;

function registerDiagramBlot() {
  if (DiagramBlotRegistered) return;
  DiagramBlotRegistered = true;

  const BlockEmbed = Quill.import('blots/block/embed');

  class DiagramBlot extends BlockEmbed {
    static create(value) {
      const node = super.create();
      node.setAttribute('contenteditable', 'false');

      let code = '';
      let svg = '';

      if (typeof value === 'string') {
        code = value;
      } else if (value && typeof value === 'object') {
        code = value.code || '';
        svg  = value.svg || '';
      }

      node.setAttribute('data-mermaid', encodeURIComponent(code));
      node.classList.add('diagram-block');

      if (svg) {
        node.innerHTML = svg;
      } else if (code) {
        node.innerHTML = `<div class="diagram-rendering">Rendering diagram…</div>`;
        setTimeout(async () => {
          try {
            const renderId = `mermaid-blot-${Math.random().toString(36).substring(2, 9)}`;
            const { svg: renderedSvg } = await window.mermaid.render(renderId, code);
            node.innerHTML = renderedSvg;
          } catch (e) {
            node.innerHTML = `<div class="diagram-error-msg">Failed to render diagram</div>`;
          }
        }, 50);
      } else {
        node.innerHTML = `<div class="diagram-empty-hint">Empty diagram</div>`;
      }

      return node;
    }

    static value(node) {
      const rawCode = node.getAttribute('data-mermaid') || '';
      let code = '';
      try {
        code = decodeURIComponent(rawCode);
      } catch {
        code = rawCode;
      }
      return {
        code: code,
        svg: node.innerHTML
      };
    }
  }

  DiagramBlot.blotName = 'diagram';
  DiagramBlot.tagName = 'div';
  DiagramBlot.className = 'diagram-block';

  Quill.register(DiagramBlot, true);
}

let SketchBlotRegistered = false;
function registerSketchBlot() {
  if (SketchBlotRegistered) return;
  SketchBlotRegistered = true;

  const BlockEmbed = Quill.import('blots/block/embed');

  class SketchBlot extends BlockEmbed {
    static create(value) {
      const node = super.create();
      node.setAttribute('contenteditable', 'false');
      node.classList.add('sketch-block');

      let dataUri = '';
      let state = '';

      if (value && typeof value === 'object') {
        dataUri = value.dataUri || '';
        state = value.state || '';
      }

      node.setAttribute('data-sketch-state', encodeURIComponent(state));

      if (dataUri) {
        const img = document.createElement('img');
        img.src = dataUri;
        img.style.maxWidth = '100%';
        img.style.borderRadius = '8px';
        img.style.border = '1px solid var(--border)';
        node.appendChild(img);
      } else {
        node.innerHTML = `<div class="diagram-empty-hint">Empty sketch</div>`;
      }

      return node;
    }

    static value(node) {
      const rawState = node.getAttribute('data-sketch-state') || '';
      let state = '';
      try { state = decodeURIComponent(rawState); } catch { state = rawState; }
      const img = node.querySelector('img');
      return {
        dataUri: img ? img.src : '',
        state: state
      };
    }
  }

  SketchBlot.blotName = 'sketch';
  SketchBlot.tagName = 'div';
  SketchBlot.className = 'sketch-block';

  Quill.register(SketchBlot, true);
}

let DividerBlotRegistered = false;
function registerDividerBlot() {
  if (DividerBlotRegistered) return;
  DividerBlotRegistered = true;

  const BlockEmbed = Quill.import('blots/block/embed');
  class DividerBlot extends BlockEmbed {}
  DividerBlot.blotName = 'divider';
  DividerBlot.tagName = 'hr';
  DividerBlot.className = 'editor-divider';
  Quill.register(DividerBlot, true);
}

const EditorModule = (() => {
  let quill = null;
  let saveTimer = null;
  let currentPageId = null;
  let isDirty = false;

  const scheduleOutlineUpdate = debounce(() => {
    if (window.OutlineModule) window.OutlineModule.update();
  }, 800);

  // ── Init Quill ─────────────────────────────────────────────
  function init() {
    if (quill) return;

    registerDiagramBlot();
    registerSketchBlot();
    registerDividerBlot();

    quill = new Quill('#quill-editor', {
      theme: 'snow',
      modules: {
        syntax: true,
        toolbar: '#toolbar',
      },
      placeholder: 'Start writing, or type / for commands and [[ to link pages…',
    });

    // Track text changes (pure save scheduling, no DOM node replacement)
    quill.on('text-change', () => {
      if (!currentPageId) return;
      isDirty = true;
      showSaveState('saving');
      scheduleAutoSave();
      scheduleOutlineUpdate();
      updateWordCount();
    });

    initInlineEditorMenus();
    initAttachmentHandlers();
    initNotebookTools();

    // Initial word count update when editor is ready
    updateWordCount();

    // Focus mode toggle
    const btnFocusMode = document.getElementById('btn-focus-mode');
    if (btnFocusMode) {
      btnFocusMode.addEventListener('click', () => {
        document.body.classList.toggle('focus-mode');
        // Change icon based on state
        const icon = btnFocusMode.querySelector('i');
        if (document.body.classList.contains('focus-mode')) {
          icon.setAttribute('data-lucide', 'minimize');
        } else {
          icon.setAttribute('data-lucide', 'maximize');
        }
        if (window.lucide) window.lucide.createIcons({ root: btnFocusMode });
      });
    }

    // Handle double-click on diagram block in Quill to edit diagram
    const editorRoot = quill.root;
    editorRoot.addEventListener('dblclick', (e) => {
      const block = e.target.closest('.diagram-block');
      if (block) {
        const rawCode = block.getAttribute('data-mermaid');
        if (rawCode && window.DiagramModule) {
          let code = '';
          try { code = decodeURIComponent(rawCode); } catch { code = rawCode; }
          window.DiagramModule.openWithCode(code);
        }
      }
    });

    // Title input
    const titleInput = document.getElementById('page-title');
    titleInput.addEventListener('input', () => {
      if (!currentPageId) return;
      isDirty = true;
      showSaveState('saving');
      scheduleTitleSave(titleInput.value);
    });

    titleInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        quill.focus();
      }
    });

    // Toolbar scroll shadow
    const qlEditorEl = document.querySelector('.ql-editor');
    const toolbar    = document.getElementById('toolbar');
    if (qlEditorEl && toolbar) {
      qlEditorEl.addEventListener('scroll', () => {
        if (qlEditorEl.scrollTop > 2) {
          toolbar.classList.add('toolbar-scrolled');
        } else {
          toolbar.classList.remove('toolbar-scrolled');
        }
      }, { passive: true });
    }

    // ── Sketch (Whiteboard) Initialization ──────────────────────
    initSketchpad();
  }

  let fabricCanvas = null;
  let activeSketchBlot = null; // If editing an existing sketch
  let currentSketchTool = 'pen';
  let currentSketchColor = '#000000';
  let sketchShapeDrawing = false;
  let sketchStartPt = null;
  let sketchActiveObj = null;

  function setSketchTool(tool) {
    currentSketchTool = tool;
    const map = {
      select: 'tool-select',
      pen:    'tool-pen',
      rect:   'tool-rect',
      circle: 'tool-circle',
      arrow:  'tool-arrow',
      text:   'tool-text',
    };
    Object.values(map).forEach(id => {
      const btn = document.getElementById(id);
      if (btn) btn.classList.remove('active');
    });
    const activeBtn = document.getElementById(map[tool]);
    if (activeBtn) activeBtn.classList.add('active');

    if (!fabricCanvas) return;
    fabricCanvas.isDrawingMode = tool === 'pen';
    fabricCanvas.selection = tool === 'select';
    fabricCanvas.defaultCursor = tool === 'select' ? 'default' : 'crosshair';
    fabricCanvas.forEachObject(obj => {
      obj.selectable = tool === 'select';
      obj.evented = tool === 'select';
    });
    if (tool !== 'select') fabricCanvas.discardActiveObject();
    fabricCanvas.renderAll();
  }

  function closeSketchpad() {
    const overlay = document.getElementById('sketch-overlay');
    if (overlay) overlay.classList.add('hidden');
    activeSketchBlot = null;
  }

  function initSketchpad() {
    const btnSketch = document.getElementById('btn-insert-sketch');
    const overlay = document.getElementById('sketch-overlay');
    const btnCancel = document.getElementById('btn-sketch-cancel');
    const btnSave = document.getElementById('btn-sketch-save');
    const btnClear = document.getElementById('btn-sketch-clear');

    if (!btnSketch || !overlay) return;

    btnSketch.addEventListener('click', () => {
      openSketchpad();
    });

    btnCancel.addEventListener('click', closeSketchpad);

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeSketchpad();
    });

    btnSave.addEventListener('click', () => {
      saveSketchpad();
      closeSketchpad();
    });

    btnClear.addEventListener('click', () => {
      if (fabricCanvas) {
        fabricCanvas.clear();
        fabricCanvas.backgroundColor = '#ffffff';
        fabricCanvas.renderAll();
      }
    });

    const toolBindings = [
      ['tool-select', 'select'],
      ['tool-pen',    'pen'],
      ['tool-rect',   'rect'],
      ['tool-circle', 'circle'],
      ['tool-arrow',  'arrow'],
      ['tool-text',   'text'],
    ];
    toolBindings.forEach(([id, tool]) => {
      const btn = document.getElementById(id);
      if (btn) btn.addEventListener('click', () => setSketchTool(tool));
    });

    // Color buttons
    document.querySelectorAll('.color-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        document.querySelectorAll('.color-btn').forEach(b => b.classList.remove('active'));
        e.target.classList.add('active');
        currentSketchColor = e.target.style.backgroundColor || '#000000';
        if (fabricCanvas) {
          fabricCanvas.freeDrawingBrush.color = currentSketchColor;
          const activeObj = fabricCanvas.getActiveObject();
          if (activeObj) {
            if (activeObj.type === 'i-text') activeObj.set('fill', currentSketchColor);
            else if (activeObj.set) activeObj.set('stroke', currentSketchColor);
            fabricCanvas.renderAll();
          }
        }
      });
    });

    document.addEventListener('keydown', (e) => {
      if (overlay.classList.contains('hidden')) return;
      if (e.key === 'Escape') {
        closeSketchpad();
        return;
      }
      if (!fabricCanvas) return;
      const activeObj = fabricCanvas.getActiveObject();
      if (activeObj && activeObj.isEditing) return;

      const k = e.key.toLowerCase();
      if (k === 'v') setSketchTool('select');
      else if (k === 'p') setSketchTool('pen');
      else if (k === 'r') setSketchTool('rect');
      else if (k === 'c') setSketchTool('circle');
      else if (k === 'a') setSketchTool('arrow');
      else if (k === 't') setSketchTool('text');
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (activeObj) {
          fabricCanvas.remove(activeObj);
          fabricCanvas.discardActiveObject();
          fabricCanvas.renderAll();
        }
      }
    });

    // Handle double-click on sketch block in Quill to re-edit
    quill.root.addEventListener('dblclick', (e) => {
      const block = e.target.closest('.sketch-block');
      if (block) {
        const rawState = block.getAttribute('data-sketch-state');
        if (rawState) {
          let state = '';
          try { state = decodeURIComponent(rawState); } catch { state = rawState; }
          openSketchpad(state, block);
        }
      }
    });
  }

  function attachSketchCanvasListeners() {
    if (!fabricCanvas) return;

    fabricCanvas.on('mouse:down', (opt) => {
      if (currentSketchTool === 'pen' || currentSketchTool === 'select') return;
      const pointer = fabricCanvas.getPointer(opt.e);

      if (currentSketchTool === 'text') {
        const txt = new fabric.IText('Text', {
          left: pointer.x,
          top: pointer.y,
          fill: currentSketchColor,
          fontSize: 18,
          fontFamily: 'Inter, sans-serif',
        });
        fabricCanvas.add(txt);
        fabricCanvas.setActiveObject(txt);
        setSketchTool('select');
        txt.enterEditing();
        txt.selectAll();
        return;
      }

      sketchShapeDrawing = true;
      sketchStartPt = pointer;

      if (currentSketchTool === 'rect') {
        sketchActiveObj = new fabric.Rect({
          left: pointer.x,
          top: pointer.y,
          width: 0,
          height: 0,
          fill: 'transparent',
          stroke: currentSketchColor,
          strokeWidth: 2.5,
          rx: 4,
          ry: 4,
        });
        fabricCanvas.add(sketchActiveObj);
      } else if (currentSketchTool === 'circle') {
        sketchActiveObj = new fabric.Ellipse({
          left: pointer.x,
          top: pointer.y,
          rx: 0,
          ry: 0,
          fill: 'transparent',
          stroke: currentSketchColor,
          strokeWidth: 2.5,
        });
        fabricCanvas.add(sketchActiveObj);
      } else if (currentSketchTool === 'arrow') {
        sketchActiveObj = new fabric.Line([pointer.x, pointer.y, pointer.x, pointer.y], {
          stroke: currentSketchColor,
          strokeWidth: 2.5,
        });
        fabricCanvas.add(sketchActiveObj);
      }
    });

    fabricCanvas.on('mouse:move', (opt) => {
      if (!sketchShapeDrawing || !sketchActiveObj || !sketchStartPt) return;
      const pointer = fabricCanvas.getPointer(opt.e);

      if (currentSketchTool === 'rect') {
        sketchActiveObj.set({
          left: Math.min(sketchStartPt.x, pointer.x),
          top: Math.min(sketchStartPt.y, pointer.y),
          width: Math.abs(pointer.x - sketchStartPt.x),
          height: Math.abs(pointer.y - sketchStartPt.y),
        });
      } else if (currentSketchTool === 'circle') {
        sketchActiveObj.set({
          left: Math.min(sketchStartPt.x, pointer.x),
          top: Math.min(sketchStartPt.y, pointer.y),
          rx: Math.abs(pointer.x - sketchStartPt.x) / 2,
          ry: Math.abs(pointer.y - sketchStartPt.y) / 2,
        });
      } else if (currentSketchTool === 'arrow') {
        sketchActiveObj.set({ x2: pointer.x, y2: pointer.y });
      }
      fabricCanvas.renderAll();
    });

    fabricCanvas.on('mouse:up', (opt) => {
      if (!sketchShapeDrawing) return;
      sketchShapeDrawing = false;

      if (currentSketchTool === 'arrow' && sketchStartPt && sketchActiveObj) {
        const pointer = fabricCanvas.getPointer(opt.e);
        const dx = pointer.x - sketchStartPt.x;
        const dy = pointer.y - sketchStartPt.y;
        if (Math.hypot(dx, dy) > 8) {
          const angle = Math.atan2(dy, dx) * (180 / Math.PI) + 90;
          const head = new fabric.Triangle({
            left: pointer.x,
            top: pointer.y,
            originX: 'center',
            originY: 'center',
            angle,
            width: 12,
            height: 14,
            fill: currentSketchColor,
          });
          const group = new fabric.Group([sketchActiveObj, head]);
          fabricCanvas.remove(sketchActiveObj);
          fabricCanvas.add(group);
        } else {
          fabricCanvas.remove(sketchActiveObj);
        }
        fabricCanvas.renderAll();
      }

      sketchActiveObj = null;
      sketchStartPt = null;
    });
  }

  function openSketchpad(existingState = null, blotNode = null) {
    activeSketchBlot = blotNode;
    const overlay = document.getElementById('sketch-overlay');
    overlay.classList.remove('hidden');

    if (!fabricCanvas && window.fabric) {
      fabricCanvas = new fabric.Canvas('sketch-canvas', {
        isDrawingMode: true,
        backgroundColor: '#ffffff'
      });
      fabricCanvas.freeDrawingBrush.width = 3;
      fabricCanvas.freeDrawingBrush.color = '#000000';
      attachSketchCanvasListeners();
    }

    if (fabricCanvas) {
      document.querySelectorAll('.color-btn').forEach(b => b.classList.remove('active'));
      document.getElementById('sketch-color-black').classList.add('active');
      currentSketchColor = '#000000';
      fabricCanvas.freeDrawingBrush.color = '#000000';
      setSketchTool('pen');

      if (existingState) {
        fabricCanvas.loadFromJSON(existingState, () => {
          fabricCanvas.backgroundColor = '#ffffff';
          fabricCanvas.renderAll();
        });
      } else {
        fabricCanvas.clear();
        fabricCanvas.backgroundColor = '#ffffff';
        fabricCanvas.renderAll();
      }
    }
  }

  function saveSketchpad() {
    if (!fabricCanvas || !quill) return;
    const dataUri = fabricCanvas.toDataURL({ format: 'png', quality: 1 });
    const state = JSON.stringify(fabricCanvas.toJSON());

    if (activeSketchBlot) {
      // Update existing
      activeSketchBlot.setAttribute('data-sketch-state', encodeURIComponent(state));
      const img = activeSketchBlot.querySelector('img');
      if (img) img.src = dataUri;
    } else {
      // Insert new
      const range = quill.getSelection(true);
      quill.insertEmbed(range.index, 'sketch', { dataUri, state }, Quill.sources.USER);
      quill.setSelection(range.index + 1, Quill.sources.SILENT);
    }
  }

  function scheduleAutoSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveCurrentPage(), 800);
  }

  const scheduleTitleSave = debounce((title) => {
    if (!currentPageId) return;
    App.updatePage(currentPageId, { title });
    if (window.SidebarModule && window.SidebarModule.updatePageTitle) {
      window.SidebarModule.updatePageTitle(currentPageId, title);
    }
    if (window.WorkspaceModule && window.WorkspaceModule.renderTabs) {
      window.WorkspaceModule.renderTabs();
    }
    showSaveState('saved');
  }, 400);

  function updateFooterTimestamp(ts) {
    const el = document.getElementById('editor-footer-updated');
    if (!el) return;
    if (!ts) {
      el.textContent = '';
      return;
    }
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    let label;
    if (diffSec < 60) label = 'Updated just now';
    else if (diffSec < 3600) label = `Updated ${Math.floor(diffSec / 60)}m ago`;
    else if (diffSec < 86400) label = `Updated ${Math.floor(diffSec / 3600)}h ago`;
    else label = `Updated ${new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
    el.textContent = label;
  }

  function saveCurrentPage() {
    if (!currentPageId || !quill) return;
    const content = JSON.stringify(quill.getContents());
    const updated = App.updatePage(currentPageId, { content });
    isDirty = false;
    showSaveState('saved');
    updateFooterTimestamp((updated && updated.updatedAt) || Date.now());
    if (window.WorkspaceModule) {
      window.WorkspaceModule.captureSnapshot(currentPageId, false);
      window.WorkspaceModule.updateOpenTasksBadge();
    }
  }

  // ── External Attachment Storage (prevents base64 JSON bloat) ──
  function insertImageFile(file) {
    if (!file || !quill) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const dataUrl = ev.target.result;
      let src = dataUrl;
      if (window.StorageClient && window.StorageClient.saveAttachment) {
        try {
          const savedUrl = await window.StorageClient.saveAttachment({ dataUrl, name: file.name || 'image' });
          if (savedUrl) src = savedUrl;
        } catch (_) {}
      }
      const range = quill.getSelection(true) || { index: quill.getLength() };
      quill.insertEmbed(range.index, 'image', src, Quill.sources.USER);
      quill.setSelection(range.index + 1, 0, Quill.sources.SILENT);
    };
    reader.readAsDataURL(file);
  }

  function initNotebookTools() {
    // 1. Insert horizontal divider
    const btnDivider = document.getElementById('btn-insert-divider');
    if (btnDivider) {
      btnDivider.addEventListener('click', () => {
        if (!quill) return;
        const range = quill.getSelection(true) || { index: quill.getLength() };
        quill.insertText(range.index, '\n', Quill.sources.USER);
        quill.insertEmbed(range.index + 1, 'divider', true, Quill.sources.USER);
        quill.insertText(range.index + 2, '\n', Quill.sources.USER);
        quill.setSelection(range.index + 3, 0, Quill.sources.SILENT);
      });
    }

    // 2. Insert formatted timestamp
    const btnTimestamp = document.getElementById('btn-insert-timestamp');
    if (btnTimestamp) {
      btnTimestamp.addEventListener('click', () => {
        if (!quill) return;
        const now = new Date();
        const datePart = now.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
        const timePart = now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
        const stamp = `${datePart} · ${timePart}`;
        const range = quill.getSelection(true) || { index: quill.getLength() };
        quill.insertText(range.index, stamp, { bold: true }, Quill.sources.USER);
        quill.insertText(range.index + stamp.length, ' ', { bold: false }, Quill.sources.USER);
        quill.setSelection(range.index + stamp.length + 1, 0, Quill.sources.SILENT);
      });
    }

    // 3. Copy page as Markdown
    const btnCopyMd = document.getElementById('btn-copy-md');
    if (btnCopyMd) {
      btnCopyMd.addEventListener('click', async () => {
        const page = currentPageId ? App.getPage(currentPageId) : null;
        if (!page) return;
        let md = '';
        if (window.ExportService && window.ExportService.pageToHtmlAndMd) {
          md = window.ExportService.pageToHtmlAndMd(page).markdown || '';
        } else {
          md = `# ${page.title || 'Untitled'}\n\n${quill ? quill.getText() : ''}`;
        }
        try {
          await navigator.clipboard.writeText(md);
          App.showToast('Copied page as Markdown');
        } catch (_) {
          App.showToast('Could not copy to clipboard');
        }
      });
    }

    // 4. Cozy reading width toggle (persisted)
    const editorArea = document.getElementById('editor-area');
    const btnWidth = document.getElementById('btn-reading-width');
    const applyWidth = (cozy) => {
      if (editorArea) editorArea.classList.toggle('cozy-width', Boolean(cozy));
      if (btnWidth) btnWidth.classList.toggle('active', Boolean(cozy));
    };
    applyWidth(App.state && App.state.settings && App.state.settings.cozyWidth);
    if (btnWidth) {
      btnWidth.addEventListener('click', () => {
        const next = !(App.state.settings && App.state.settings.cozyWidth);
        App.state.settings.cozyWidth = next;
        App.persistSettings();
        applyWidth(next);
        App.showToast(next ? 'Cozy reading width enabled' : 'Full editor width enabled');
      });
    }

    // 5. In-Note Find & Replace
    const findBar = document.getElementById('note-find-bar');
    const findInput = document.getElementById('note-find-input');
    const replaceInput = document.getElementById('note-replace-input');
    const countEl = document.getElementById('note-find-count');
    const btnOpenFind = document.getElementById('btn-note-find');
    const btnPrev = document.getElementById('btn-find-prev');
    const btnNext = document.getElementById('btn-find-next');
    const btnClose = document.getElementById('btn-find-close');
    const btnReplaceOne = document.getElementById('btn-replace-one');
    const btnReplaceAll = document.getElementById('btn-replace-all');

    let matches = [];
    let activeMatchIdx = -1;

    const computeMatches = () => {
      matches = [];
      if (!quill || !findInput) return;
      const needle = findInput.value;
      if (!needle) {
        if (countEl) countEl.textContent = '0/0';
        return;
      }
      const hay = quill.getText().toLowerCase();
      const q = needle.toLowerCase();
      let from = 0;
      while (from <= hay.length - q.length) {
        const idx = hay.indexOf(q, from);
        if (idx === -1) break;
        matches.push({ index: idx, length: needle.length });
        from = idx + Math.max(1, needle.length);
      }
      if (matches.length === 0) {
        activeMatchIdx = -1;
        if (countEl) countEl.textContent = '0/0';
      } else {
        if (activeMatchIdx < 0 || activeMatchIdx >= matches.length) activeMatchIdx = 0;
        if (countEl) countEl.textContent = `${activeMatchIdx + 1}/${matches.length}`;
      }
    };

    const focusMatch = (idx) => {
      if (!quill || matches.length === 0) return;
      activeMatchIdx = ((idx % matches.length) + matches.length) % matches.length;
      const m = matches[activeMatchIdx];
      quill.setSelection(m.index, m.length, Quill.sources.SILENT);
      if (countEl) countEl.textContent = `${activeMatchIdx + 1}/${matches.length}`;
      try {
        const bounds = quill.getBounds(m.index, m.length);
        if (bounds && quill.root) {
          quill.root.scrollTop = Math.max(0, bounds.top - 120);
        }
      } catch (_) {}
    };

    const openFind = () => {
      if (!findBar) return;
      findBar.classList.remove('hidden');
      if (btnOpenFind) btnOpenFind.classList.add('active');
      if (quill) {
        const sel = quill.getSelection();
        if (sel && sel.length > 0 && sel.length < 80) {
          const selectedText = quill.getText(sel.index, sel.length).trim();
          if (selectedText && findInput) findInput.value = selectedText;
        }
      }
      if (findInput) {
        findInput.focus();
        findInput.select();
      }
      computeMatches();
      if (matches.length > 0) focusMatch(0);
    };

    const closeFind = () => {
      if (!findBar) return;
      findBar.classList.add('hidden');
      if (btnOpenFind) btnOpenFind.classList.remove('active');
    };

    if (btnOpenFind) btnOpenFind.addEventListener('click', () => {
      if (findBar && findBar.classList.contains('hidden')) openFind();
      else closeFind();
    });
    if (btnClose) btnClose.addEventListener('click', closeFind);
    if (findInput) {
      findInput.addEventListener('input', () => {
        activeMatchIdx = 0;
        computeMatches();
        if (matches.length > 0) focusMatch(0);
      });
      findInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          focusMatch(activeMatchIdx + (e.shiftKey ? -1 : 1));
        } else if (e.key === 'Escape') {
          e.preventDefault();
          closeFind();
        }
      });
    }
    if (btnPrev) btnPrev.addEventListener('click', () => focusMatch(activeMatchIdx - 1));
    if (btnNext) btnNext.addEventListener('click', () => focusMatch(activeMatchIdx + 1));

    if (btnReplaceOne) {
      btnReplaceOne.addEventListener('click', () => {
        if (!quill || matches.length === 0 || activeMatchIdx < 0) return;
        const m = matches[activeMatchIdx];
        const repl = replaceInput ? replaceInput.value : '';
        quill.deleteText(m.index, m.length, Quill.sources.USER);
        quill.insertText(m.index, repl, Quill.sources.USER);
        computeMatches();
        if (matches.length > 0) focusMatch(Math.min(activeMatchIdx, matches.length - 1));
      });
    }

    if (btnReplaceAll) {
      btnReplaceAll.addEventListener('click', () => {
        if (!quill || !findInput || !findInput.value) return;
        computeMatches();
        if (matches.length === 0) return;
        const repl = replaceInput ? replaceInput.value : '';
        const replacedCount = matches.length;
        // Replace from bottom to top so earlier indices remain valid
        for (let i = matches.length - 1; i >= 0; i--) {
          const m = matches[i];
          quill.deleteText(m.index, m.length, Quill.sources.USER);
          quill.insertText(m.index, repl, Quill.sources.USER);
        }
        computeMatches();
        App.showToast(`Replaced ${replacedCount} match${replacedCount === 1 ? '' : 'es'}`);
      });
    }

    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
        if (App.state.activeView === 'editor') {
          e.preventDefault();
          openFind();
        }
      }
    });
  }

  function initAttachmentHandlers() {
    if (!quill) return;
    const toolbar = quill.getModule('toolbar');
    if (toolbar) {
      toolbar.addHandler('image', () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.addEventListener('change', () => {
          if (input.files && input.files[0]) insertImageFile(input.files[0]);
        });
        input.click();
      });
    }

    quill.root.addEventListener('paste', (e) => {
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      for (const item of items) {
        if (item.type && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            e.stopPropagation();
            insertImageFile(file);
            return;
          }
        }
      }
    }, true);

    quill.root.addEventListener('drop', (e) => {
      const files = e.dataTransfer && e.dataTransfer.files;
      if (!files || files.length === 0) return;
      const imgFile = Array.from(files).find(f => f.type && f.type.startsWith('image/'));
      if (imgFile) {
        e.preventDefault();
        e.stopPropagation();
        insertImageFile(imgFile);
      }
    }, true);
  }

  // ── Pure CSS/SVG Save State Indicator (Zero DOM replacement during typing) ──
  function showSaveState(state) {
    const indicator = document.getElementById('autosave-indicator');
    if (!indicator) return;
    const label   = indicator.querySelector('.save-label');
    const spinner = indicator.querySelector('.save-icon-spinner');
    const check   = indicator.querySelector('.save-icon-check');

    indicator.className = '';

    if (state === 'saving') {
      indicator.classList.add('save-saving');
      if (label) label.textContent = 'Saving…';
      if (spinner) spinner.classList.remove('hidden');
      if (check) check.classList.add('hidden');
    } else if (state === 'saved') {
      indicator.classList.add('save-saved');
      if (label) label.textContent = 'Saved';
      if (spinner) spinner.classList.add('hidden');
      if (check) check.classList.remove('hidden');
    } else {
      indicator.classList.add('save-idle');
    }
  }

  function updateWordCount() {
    if (!quill) return;
    const text = quill.getText().trim();
    const charCount = text.length;
    // Word count logic: split by whitespace and filter out empty strings
    const wordCount = text.length > 0 ? text.split(/\s+/).filter(word => word.length > 0).length : 0;
    
    const wordCountEl = document.getElementById('word-count');
    const charCountEl = document.getElementById('char-count');
    const readTimeEl  = document.getElementById('reading-time');
    if (wordCountEl) wordCountEl.textContent = `${wordCount} words`;
    if (charCountEl) charCountEl.textContent = `${charCount} characters`;
    if (readTimeEl) {
      const mins = Math.ceil(wordCount / 200);
      readTimeEl.textContent = wordCount === 0 ? '< 1 min read' : `${mins} min read`;
    }
  }

  function loadPage(page) {
    if (!quill) return;

    if (currentPageId && isDirty) {
      saveCurrentPage();
    }

    currentPageId = page.id;
    isDirty = false;

    const titleInput = document.getElementById('page-title');
    titleInput.value = page.title || '';

    const iconDisplay = document.getElementById('page-icon-display');
    iconDisplay.textContent = page.icon || '📄';

    quill.enable();
    if (page.content) {
      try {
        const delta = JSON.parse(page.content);
        quill.setContents(delta, 'silent');
      } catch {
        quill.setText(page.content, 'silent');
      }
    } else {
      quill.setContents([], 'silent');
    }

    showSaveState('idle');
    updateWordCount();
    updateFooterTimestamp(page.updatedAt || page.createdAt || null);

    if (window.OutlineModule) window.OutlineModule.update();
    renderBacklinks(page);

    setTimeout(() => {
      if (!page.title) {
        titleInput.focus();
      } else {
        quill.focus();
        const len = quill.getLength();
        quill.setSelection(len, 0);
      }
    }, 30);
  }

  function renderBacklinks(currentPage) {
    const section = document.getElementById('backlinks-section');
    const list = document.getElementById('backlinks-list');
    if (!section || !list) return;

    list.innerHTML = '';
    if (!currentPage.title || !currentPage.title.trim()) {
      section.classList.add('hidden');
      return;
    }

    const backlinks = [];
    const linkRegex = new RegExp(`\\[\\[${escapeRegExp(currentPage.title.trim())}\\]\\]`, 'i');

    window.App.state.pages.forEach(p => {
      if (p.id === currentPage.id || !p.content) return;
      const fullText = window.App.extractPlainText(p.content);
      if (linkRegex.test(fullText)) {
        backlinks.push(p);
      }
    });

    if (backlinks.length > 0) {
      section.classList.remove('hidden');
      backlinks.forEach(bl => {
        const li = document.createElement('li');
        li.textContent = `${bl.icon || '📄'} ${bl.title || 'Untitled'}`;
        li.addEventListener('click', () => {
          if (window.App && window.App.navigateToPage) {
            window.App.navigateToPage(bl.id);
          }
        });
        list.appendChild(li);
      });
    } else {
      section.classList.add('hidden');
    }
  }

  // ── Slash Commands (/) & [[Wiki-Link]] Autocomplete ─────────
  const SLASH_COMMANDS = [
    { id: 'h1',       label: 'Heading 1',       desc: 'Large section heading',      icon: 'heading-1' },
    { id: 'h2',       label: 'Heading 2',       desc: 'Medium section heading',     icon: 'heading-2' },
    { id: 'h3',       label: 'Heading 3',       desc: 'Small section heading',      icon: 'type' },
    { id: 'todo',     label: 'Checklist',       desc: 'Track tasks with checkboxes', icon: 'check-square' },
    { id: 'bullet',   label: 'Bullet List',     desc: 'Create a bulleted list',     icon: 'list' },
    { id: 'numbered', label: 'Numbered List',   desc: 'Create a numbered list',     icon: 'list' },
    { id: 'quote',    label: 'Blockquote',      desc: 'Highlight a quote or callout', icon: 'file-text' },
    { id: 'code',     label: 'Code Block',      desc: 'Insert formatted code',      icon: 'code' },
    { id: 'divider',  label: 'Divider',         desc: 'Insert a horizontal line',   icon: 'minus' },
    { id: 'diagram',  label: 'Mermaid Diagram', desc: 'Open diagram builder',       icon: 'git-merge' },
    { id: 'sketch',   label: 'Sketch Canvas',   desc: 'Draw & insert a whiteboard', icon: 'pen-tool' },
    { id: 'date',     label: "Today's Date",    desc: 'Insert current local date',  icon: 'calendar' },
  ];

  let inlineMenuEl = null;
  let inlineMenuMode = null; // 'slash' | 'wikilink'
  let inlineMenuItems = [];
  let inlineMenuIndex = 0;
  let inlineTriggerRange = null;

  function ensureInlineMenuEl() {
    if (inlineMenuEl) return inlineMenuEl;
    inlineMenuEl = document.createElement('div');
    inlineMenuEl.id = 'editor-inline-menu';
    inlineMenuEl.className = 'editor-inline-menu hidden';
    document.body.appendChild(inlineMenuEl);
    return inlineMenuEl;
  }

  function closeInlineMenu() {
    inlineMenuMode = null;
    inlineMenuItems = [];
    inlineMenuIndex = 0;
    inlineTriggerRange = null;
    if (inlineMenuEl) inlineMenuEl.classList.add('hidden');
  }

  function positionInlineMenu(caretIndex) {
    if (!inlineMenuEl || !quill) return;
    const bounds = quill.getBounds(caretIndex);
    const rootRect = quill.root.getBoundingClientRect();
    const top = Math.min(window.innerHeight - 280, rootRect.top + bounds.bottom + 6);
    const left = Math.min(window.innerWidth - 280, Math.max(16, rootRect.left + bounds.left));
    inlineMenuEl.style.top = top + 'px';
    inlineMenuEl.style.left = left + 'px';
  }

  function renderInlineMenu() {
    const menu = ensureInlineMenuEl();
    menu.innerHTML = '';

    if (inlineMenuItems.length === 0) {
      closeInlineMenu();
      return;
    }

    const header = document.createElement('div');
    header.className = 'editor-inline-header';
    header.textContent = inlineMenuMode === 'wikilink' ? 'Link to Page' : 'Commands';
    menu.appendChild(header);

    inlineMenuItems.forEach((item, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `editor-inline-item${idx === inlineMenuIndex ? ' active' : ''}`;
      if (inlineMenuMode === 'wikilink') {
        btn.innerHTML = `
          <span class="inline-item-emoji">${App.escapeHtml(item.icon || '📄')}</span>
          <span class="inline-item-text">
            <strong>${App.escapeHtml(item.title || 'Untitled')}</strong>
          </span>
        `;
      } else {
        btn.innerHTML = `
          <span class="inline-item-icon"><i data-lucide="${item.icon}"></i></span>
          <span class="inline-item-text">
            <strong>${item.label}</strong>
            <small>${item.desc}</small>
          </span>
        `;
      }
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        executeInlineMenuItem(idx);
      });
      menu.appendChild(btn);
    });

    menu.classList.remove('hidden');
    App.refreshIcons();

    const activeEl = menu.querySelector('.editor-inline-item.active');
    if (activeEl) activeEl.scrollIntoView({ block: 'nearest' });
  }

  function executeInlineMenuItem(idx) {
    const item = inlineMenuItems[idx];
    if (!item || !quill || !inlineTriggerRange) {
      closeInlineMenu();
      return;
    }

    const { index, length } = inlineTriggerRange;
    const mode = inlineMenuMode;
    closeInlineMenu();

    quill.deleteText(index, length, Quill.sources.USER);

    if (mode === 'wikilink') {
      const linkText = `[[${item.title || 'Untitled'}]] `;
      quill.insertText(index, linkText, Quill.sources.USER);
      quill.setSelection(index + linkText.length, 0, Quill.sources.SILENT);
      return;
    }

    const cmd = item.id;
    quill.setSelection(index, 0, Quill.sources.SILENT);
    if (cmd === 'h1') quill.formatLine(index, 1, 'header', 1, Quill.sources.USER);
    else if (cmd === 'h2') quill.formatLine(index, 1, 'header', 2, Quill.sources.USER);
    else if (cmd === 'h3') quill.formatLine(index, 1, 'header', 3, Quill.sources.USER);
    else if (cmd === 'todo') quill.formatLine(index, 1, 'list', 'check', Quill.sources.USER);
    else if (cmd === 'bullet') quill.formatLine(index, 1, 'list', 'bullet', Quill.sources.USER);
    else if (cmd === 'numbered') quill.formatLine(index, 1, 'list', 'ordered', Quill.sources.USER);
    else if (cmd === 'quote') quill.formatLine(index, 1, 'blockquote', true, Quill.sources.USER);
    else if (cmd === 'code') quill.formatLine(index, 1, 'code-block', true, Quill.sources.USER);
    else if (cmd === 'divider') {
      quill.insertEmbed(index, 'divider', true, Quill.sources.USER);
      quill.setSelection(index + 1, 0, Quill.sources.SILENT);
    } else if (cmd === 'diagram') {
      if (window.DiagramModule) window.DiagramModule.open();
    } else if (cmd === 'sketch') {
      openSketchpad();
    } else if (cmd === 'date') {
      const today = App.getLocalDateString ? App.getLocalDateString() : new Date().toLocaleDateString();
      quill.insertText(index, today + ' ', Quill.sources.USER);
      quill.setSelection(index + today.length + 1, 0, Quill.sources.SILENT);
    }
  }

  function updateInlineMenus() {
    if (!quill || !currentPageId) return;
    const sel = quill.getSelection();
    if (!sel || sel.length > 0) {
      closeInlineMenu();
      return;
    }

    const lookback = Math.min(sel.index, 60);
    const textBefore = quill.getText(sel.index - lookback, lookback);

    // 1. Check [[wiki-link]] trigger
    const wikiMatch = textBefore.match(/\[\[([^\[\]\n]*)$/);
    if (wikiMatch) {
      const query = wikiMatch[1].toLowerCase();
      inlineMenuMode = 'wikilink';
      inlineTriggerRange = {
        index: sel.index - wikiMatch[0].length,
        length: wikiMatch[0].length,
      };
      inlineMenuItems = App.state.pages
        .filter(p => p.id !== currentPageId && (p.title || 'Untitled').toLowerCase().includes(query))
        .slice(0, 8);
      inlineMenuIndex = 0;
      positionInlineMenu(sel.index);
      renderInlineMenu();
      return;
    }

    // 2. Check /slash command trigger at start of line or after space
    const slashMatch = textBefore.match(/(?:^|\n|\s)(\/[a-z0-9]*)$/i);
    if (slashMatch) {
      const cmdToken = slashMatch[1];
      const query = cmdToken.slice(1).toLowerCase();
      inlineMenuMode = 'slash';
      inlineTriggerRange = {
        index: sel.index - cmdToken.length,
        length: cmdToken.length,
      };
      inlineMenuItems = SLASH_COMMANDS.filter(c =>
        c.id.includes(query) || c.label.toLowerCase().includes(query)
      );
      inlineMenuIndex = 0;
      positionInlineMenu(sel.index);
      renderInlineMenu();
      return;
    }

    closeInlineMenu();
  }

  function initInlineEditorMenus() {
    if (!quill) return;

    quill.on('text-change', (_delta, _old, source) => {
      if (source === Quill.sources.USER) {
        updateInlineMenus();
      }
    });

    quill.on('selection-change', (range) => {
      if (!range) closeInlineMenu();
    });

    quill.root.addEventListener('keydown', (e) => {
      if (!inlineMenuMode || inlineMenuItems.length === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        inlineMenuIndex = (inlineMenuIndex + 1) % inlineMenuItems.length;
        renderInlineMenu();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        inlineMenuIndex = (inlineMenuIndex - 1 + inlineMenuItems.length) % inlineMenuItems.length;
        renderInlineMenu();
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        executeInlineMenuItem(inlineMenuIndex);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeInlineMenu();
      }
    }, true);

    document.addEventListener('click', (e) => {
      if (inlineMenuEl && !inlineMenuEl.contains(e.target) && !quill.root.contains(e.target)) {
        closeInlineMenu();
      }
    });
  }

  function escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function saveCurrent() {
    clearTimeout(saveTimer);
    if (!currentPageId) return;
    const titleInput = document.getElementById('page-title');
    if (titleInput) {
      const currentTitle = titleInput.value;
      const existing = App.getPage(currentPageId);
      if (existing && existing.title !== currentTitle) {
        App.updatePage(currentPageId, { title: currentTitle });
        if (window.SidebarModule && window.SidebarModule.updatePageTitle) {
          window.SidebarModule.updatePageTitle(currentPageId, currentTitle);
        }
      }
    }
    saveCurrentPage();
  }

  function getQuill() {
    return quill;
  }

  return { init, loadPage, saveCurrent, getQuill };
})();

window.EditorModule = EditorModule;
