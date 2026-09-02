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

    quill = new Quill('#quill-editor', {
      theme: 'snow',
      modules: {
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
