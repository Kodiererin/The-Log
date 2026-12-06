/* ─────────────────────────────────────────────────────────────
   DIAGRAM.JS — Mermaid.js Diagram Editor Modal & Native Embed Insertion
   Gallery tab with drag-and-drop, Code tab for custom syntax,
   native Quill Embed Blot insertion, re-editable diagrams
   ───────────────────────────────────────────────────────────── */

'use strict';

const DiagramModule = (() => {
  let diagramCounter = 0;
  let activeTab = 'gallery';
  let galleryPreviewed = false;

  const DIAGRAM_TYPES = [
    { key: 'flowchart',        label: 'Flowchart',    emoji: '🔀' },
    { key: 'sequenceDiagram',  label: 'Sequence',     emoji: '↕️' },
    { key: 'classDiagram',     label: 'Class',        emoji: '🗂️' },
    { key: 'erDiagram',        label: 'ER Diagram',   emoji: '🔗' },
    { key: 'gantt',            label: 'Gantt',        emoji: '📅' },
    { key: 'stateDiagram-v2',  label: 'State',        emoji: '🔄' },
    { key: 'pie',              label: 'Pie Chart',    emoji: '🥧' },
    { key: 'mindmap',          label: 'Mind Map',     emoji: '🧠' },
  ];

  const TEMPLATES = {
    flowchart: `flowchart TD
    A[Start] --> B{Is it working?}
    B -- Yes --> C[Great!]
    B -- No --> D[Debug]
    D --> B`,

    sequenceDiagram: `sequenceDiagram
    participant Alice
    participant Bob
    Alice->>Bob: Hello Bob!
    Bob-->>Alice: Hi Alice!`,

    classDiagram: `classDiagram
    class Animal {
        +String name
        +makeSound()
    }
    class Dog {
        +fetch()
    }
    Animal <|-- Dog`,

    erDiagram: `erDiagram
    CUSTOMER ||--o{ ORDER : places
    ORDER ||--|{ LINE-ITEM : contains
    CUSTOMER {
        string name
        string email
    }`,

    gantt: `gantt
    title Project Plan
    dateFormat YYYY-MM-DD
    section Phase 1
    Research :a1, 2024-01-01, 7d
    Design   :after a1, 5d
    section Phase 2
    Build    :2024-01-14, 10d`,

    'stateDiagram-v2': `stateDiagram-v2
    [*] --> Idle
    Idle --> Running : Start
    Running --> Done : Finish
    Running --> Error : Fail
    Error --> Idle : Reset
    Done --> [*]`,

    pie: `pie title Market Share
    "Chrome" : 65
    "Firefox" : 15
    "Safari" : 12
    "Edge" : 8`,

    mindmap: `mindmap
  root((The Logs))
    Notes
      Rich text
      Headings
    Diagrams
      Flowcharts
      ER Diagrams
    Features
      Search
      Tags`,
  };

  let renderTimeout = null;
  let savedSelectionIndex = 0;

  // ── Init ──────────────────────────────────────────────────
  function init() {
    mermaid.initialize({
      startOnLoad: false,
      theme: document.body.classList.contains('theme-light') ? 'default' : 'dark',
      securityLevel: 'loose',
      fontFamily: 'Inter, sans-serif',
    });

    document.getElementById('diagram-tab-gallery').addEventListener('click', () => switchTab('gallery'));
    document.getElementById('diagram-tab-code').addEventListener('click', () => switchTab('code'));

    document.getElementById('diagram-type-select').addEventListener('change', (e) => {
      const template = TEMPLATES[e.target.value] || '';
      document.getElementById('diagram-code-input').value = template;
      scheduleRender();
    });

    document.getElementById('diagram-code-input').addEventListener('input', () => scheduleRender());

    document.getElementById('btn-diagram-insert').addEventListener('click', () => {
      if (activeTab !== 'gallery') {
        insertFromCodeTab();
      }
    });

    document.getElementById('btn-diagram-close').addEventListener('click', close);
    document.getElementById('diagram-overlay').addEventListener('click', (e) => {
      if (e.target === document.getElementById('diagram-overlay')) close();
    });

    document.getElementById('btn-insert-diagram').addEventListener('click', open);

    initDropZone();
  }

  function saveQuillSelection() {
    const quill = window.EditorModule ? window.EditorModule.getQuill() : null;
    if (!quill) { savedSelectionIndex = 0; return; }
    const sel = quill.getSelection();
    savedSelectionIndex = sel ? sel.index : quill.getLength();
  }

  function initDropZone() {
    const editorBody = document.getElementById('editor-body');
    if (!editorBody) return;

    editorBody.addEventListener('dragover', (e) => {
      if (!e.dataTransfer.types.includes('application/x-diagram-type')) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'copy';
      editorBody.classList.add('diagram-drop-active');
    }, { capture: true });

    editorBody.addEventListener('dragleave', (e) => {
      if (!editorBody.contains(e.relatedTarget)) {
        editorBody.classList.remove('diagram-drop-active');
      }
    });

    editorBody.addEventListener('drop', async (e) => {
      if (!e.dataTransfer.types.includes('application/x-diagram-type')) return;
      e.preventDefault();
      e.stopPropagation();
      editorBody.classList.remove('diagram-drop-active');
      const diagramType = e.dataTransfer.getData('application/x-diagram-type');
      if (!diagramType) return;

      const quill = window.EditorModule ? window.EditorModule.getQuill() : null;
      let dropIndex = quill ? quill.getLength() : 0;
      if (quill) {
        try {
          const bounds = quill.root.getBoundingClientRect();
          const relY = e.clientY - bounds.top + quill.root.scrollTop;
          const lines = quill.getLines(0, quill.getLength());
          let accumulated = 0;
          for (const line of lines) {
            const lb = quill.getBounds(accumulated, 0);
            if (lb && relY <= lb.top + lb.height) {
              dropIndex = accumulated;
              break;
            }
            accumulated += line.length();
          }
        } catch (_) {}
      }

      close();
      await insertDiagramOfType(diagramType, dropIndex);
    }, { capture: true });
  }

  function open() {
    saveQuillSelection();

    const overlay = document.getElementById('diagram-overlay');
    overlay.classList.remove('hidden');

    const isDark = document.body.classList.contains('theme-dark');
    mermaid.initialize({
      startOnLoad: false,
      theme: isDark ? 'dark' : 'default',
      securityLevel: 'loose',
      fontFamily: 'Inter, sans-serif',
    });

    galleryPreviewed = false;
    switchTab('gallery');
    renderGallery();
  }

  function openWithCode(code) {
    open();
    switchTab('code');
    const input = document.getElementById('diagram-code-input');
    if (input) {
      input.value = code;
      scheduleRender();
    }
  }

  function close() {
    document.getElementById('diagram-overlay').classList.add('hidden');
    document.getElementById('diagram-preview-area').innerHTML = '';
    clearTimeout(renderTimeout);
  }

  function switchTab(tab) {
    activeTab = tab;

    const galleryBtn  = document.getElementById('diagram-tab-gallery');
    const codeBtn     = document.getElementById('diagram-tab-code');
    const galleryPane = document.getElementById('diagram-gallery-pane');
    const codePane    = document.getElementById('diagram-code-pane');
    const previewPane = document.getElementById('diagram-preview-pane');
    const insertBtn   = document.getElementById('btn-diagram-insert');
    const typeSelect  = document.getElementById('diagram-type-select');

    if (tab === 'gallery') {
      galleryBtn.classList.add('active');
      codeBtn.classList.remove('active');
      galleryPane.classList.remove('hidden');
      codePane.classList.add('hidden');
      previewPane.classList.add('hidden');
      if (insertBtn) insertBtn.classList.add('hidden');
      if (typeSelect) typeSelect.classList.add('hidden');
      if (!galleryPreviewed) renderGallery();
    } else {
      codeBtn.classList.add('active');
      galleryBtn.classList.remove('active');
      galleryPane.classList.add('hidden');
      codePane.classList.remove('hidden');
      previewPane.classList.remove('hidden');
      if (insertBtn) insertBtn.classList.remove('hidden');
      if (typeSelect) typeSelect.classList.remove('hidden');

      const input = document.getElementById('diagram-code-input');
      if (!input.value.trim()) {
        const typeSelect2 = document.getElementById('diagram-type-select');
        typeSelect2.value = 'flowchart';
        input.value = TEMPLATES['flowchart'];
      }
      scheduleRender();
    }
  }

  async function renderGallery() {
    if (galleryPreviewed) return;
    galleryPreviewed = true;

    const grid = document.getElementById('diagram-gallery-grid');
    grid.innerHTML = '';

    for (let i = 0; i < DIAGRAM_TYPES.length; i++) {
      const type = DIAGRAM_TYPES[i];
      const card = document.createElement('div');
      card.className = 'diagram-gallery-card';
      card.draggable = true;
      card.dataset.diagramType = type.key;
      card.title = `Click to insert · or drag onto editor`;

      card.innerHTML = `
        <div class="gallery-card-preview" id="gallery-preview-${type.key}">
          <span class="gallery-card-placeholder">${type.emoji}</span>
        </div>
        <div class="gallery-card-label">
          <span class="gallery-drag-hint">⠿</span>
          ${type.label}
        </div>
      `;

      card.addEventListener('click', async () => {
        close();
        await insertDiagramOfType(type.key, savedSelectionIndex);
      });

      card.addEventListener('dragstart', (e) => {
        e.dataTransfer.effectAllowed = 'copy';
        e.dataTransfer.setData('application/x-diagram-type', type.key);
        e.dataTransfer.setData('text/plain', type.key);
        card.classList.add('dragging');

        const ghost = document.createElement('div');
        ghost.className = 'diagram-drag-ghost';
        ghost.textContent = `${type.emoji} ${type.label}`;
        document.body.appendChild(ghost);
        e.dataTransfer.setDragImage(ghost, 60, 20);
        setTimeout(() => {
          if (ghost.parentNode) ghost.parentNode.removeChild(ghost);
        }, 0);
      });

      card.addEventListener('dragend', () => card.classList.remove('dragging'));

      grid.appendChild(card);

      ((t, idx) => {
        setTimeout(async () => {
          const overlayEl = document.getElementById('diagram-overlay');
          if (activeTab !== 'gallery' || (overlayEl && overlayEl.classList.contains('hidden'))) return;
          const previewEl = document.getElementById(`gallery-preview-${t.key}`);
          if (!previewEl) return;
          try {
            diagramCounter++;
            const renderId = `gallery-mini-${t.key}-${diagramCounter}`;
            const { svg } = await mermaid.render(renderId, TEMPLATES[t.key]);
            previewEl.innerHTML = svg;
            const svgEl = previewEl.querySelector('svg');
            if (svgEl) {
              svgEl.style.maxWidth = '100%';
              svgEl.style.maxHeight = '105px';
              svgEl.removeAttribute('width');
              svgEl.removeAttribute('height');
            }
          } catch (_) {}
        }, 100 + idx * 120);
      })(type, i);
    }
  }

  function scheduleRender() {
    clearTimeout(renderTimeout);
    renderTimeout = setTimeout(renderPreview, 500);
  }

  async function renderPreview() {
    const code = document.getElementById('diagram-code-input').value.trim();
    const preview = document.getElementById('diagram-preview-area');
    const errorBadge = document.getElementById('diagram-error-badge');

    if (!code) {
      preview.innerHTML = '<div class="diagram-empty-hint">Type Mermaid code to see a preview…</div>';
      errorBadge.classList.add('hidden');
      return;
    }

    try {
      diagramCounter++;
      const id = `mermaid-preview-${diagramCounter}`;
      const { svg } = await mermaid.render(id, code);
      preview.innerHTML = svg;
      errorBadge.classList.add('hidden');
    } catch (err) {
      errorBadge.classList.remove('hidden');
      preview.innerHTML = `<div class="diagram-error-msg">
        <strong>Syntax Error</strong><br>
        <small>${escapeHtml(err.message || 'Invalid diagram syntax')}</small>
      </div>`;
    }
  }

  async function insertDiagramOfType(type, atIndex) {
    const code = TEMPLATES[type];
    if (!code) return;
    await _doInsert(code, atIndex);
  }

  async function insertFromCodeTab() {
    const code = document.getElementById('diagram-code-input').value.trim();
    if (!code) return;
    const idx = savedSelectionIndex;
    close();
    await _doInsert(code, idx);
  }

  async function _doInsert(code, atIndex) {
    const quill = window.EditorModule ? window.EditorModule.getQuill() : null;
    if (!quill) return;

    quill.enable();

    let renderedSvg = '';
    try {
      diagramCounter++;
      const id = `mermaid-insert-${diagramCounter}`;
      const result = await mermaid.render(id, code);
      renderedSvg = result.svg;
    } catch (err) {
      alert('Diagram render failed: ' + (err.message || String(err)));
      return;
    }

    document.querySelectorAll('[id^="dmermaid"]').forEach(el => el.remove());

    const insertAt = (typeof atIndex === 'number' && atIndex >= 0)
      ? Math.min(atIndex, quill.getLength())
      : quill.getLength();

    quill.focus();
    // Use Quill's native insertEmbed with our registered DiagramBlot!
    quill.insertEmbed(insertAt, 'diagram', { code: code, svg: renderedSvg }, 'user');
    quill.insertText(insertAt + 1, '\n', 'user');

    setTimeout(() => {
      quill.setSelection(insertAt + 2, 0);
      if (window.App) window.App.persistPages();
    }, 50);
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.appendChild(document.createTextNode(String(str)));
    return div.innerHTML;
  }

  return { init, open, openWithCode, close };
})();

window.DiagramModule = DiagramModule;
