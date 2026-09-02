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

    quill = new Quill('#quill-editor', {
      theme: 'snow',
      modules: {
        syntax: true,
        toolbar: '#toolbar',
      },
      placeholder: 'Start writing something wonderful…',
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

    btnCancel.addEventListener('click', () => {
      overlay.classList.add('hidden');
    });

    btnSave.addEventListener('click', () => {
      saveSketchpad();
      overlay.classList.add('hidden');
    });

    btnClear.addEventListener('click', () => {
      if (fabricCanvas) {
        fabricCanvas.clear();
        fabricCanvas.backgroundColor = '#ffffff';
      }
    });

    // Color buttons
    document.querySelectorAll('.color-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        document.querySelectorAll('.color-btn').forEach(b => b.classList.remove('active'));
        e.target.classList.add('active');
        if (fabricCanvas) {
          fabricCanvas.freeDrawingBrush.color = e.target.style.backgroundColor || '#000';
        }
      });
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
    }

    // Reset UI
    if (fabricCanvas) {
      document.querySelectorAll('.color-btn').forEach(b => b.classList.remove('active'));
      document.getElementById('sketch-color-black').classList.add('active');
      fabricCanvas.freeDrawingBrush.color = '#000000';
      
      if (existingState) {
        fabricCanvas.loadFromJSON(existingState, fabricCanvas.renderAll.bind(fabricCanvas));
      } else {
        fabricCanvas.clear();
        fabricCanvas.backgroundColor = '#ffffff';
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
    showSaveState('saved');
  }, 400);

  function saveCurrentPage() {
    if (!currentPageId || !quill) return;
    const content = JSON.stringify(quill.getContents());
    App.updatePage(currentPageId, { content });
    isDirty = false;
    showSaveState('saved');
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
    if (wordCountEl) wordCountEl.textContent = `${wordCount} words`;
    if (charCountEl) charCountEl.textContent = `${charCount} characters`;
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
    const backlinks = [];
    const linkRegex = new RegExp(`\\[\\[${escapeRegExp(currentPage.title)}\\]\\]`, 'gi');

    window.App.state.pages.forEach(p => {
      if (p.id === currentPage.id || !p.content) return;
      try {
        const delta = JSON.parse(p.content);
        let fullText = '';
        delta.forEach(op => { if (typeof op.insert === 'string') fullText += op.insert; });
        if (linkRegex.test(fullText)) {
          backlinks.push(p);
        }
      } catch (e) {
        if (linkRegex.test(p.content)) backlinks.push(p);
      }
    });

    if (backlinks.length > 0) {
      section.classList.remove('hidden');
      backlinks.forEach(bl => {
        const li = document.createElement('li');
        li.textContent = `📄 ${bl.title}`;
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

  function escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function saveCurrent() {
    clearTimeout(saveTimer);
    saveCurrentPage();
  }

  function getQuill() {
    return quill;
  }

  return { init, loadPage, saveCurrent, getQuill };
})();

window.EditorModule = EditorModule;
