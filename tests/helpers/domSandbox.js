const fs = require('fs');
const path = require('path');
const vm = require('vm');

function createMockElement(tagName = 'div', id = '') {
  const listeners = {};
  const classes = new Set();
  const children = [];

  const el = {
    tagName: tagName.toUpperCase(),
    id,
    style: {},
    dataset: {},
    value: '',
    textContent: '',
    _innerHTML: '',
    className: '',
    draggable: false,
    checked: false,
    scrollHeight: 80,
    scrollLeft: 0,
    parentNode: null,
    children,
    classList: {
      add: (...c) => c.forEach(x => classes.add(x)),
      remove: (...c) => c.forEach(x => classes.delete(x)),
      toggle: (c, force) => {
        if (force === undefined) classes.has(c) ? classes.delete(c) : classes.add(c);
        else force ? classes.add(c) : classes.delete(c);
      },
      contains: (c) => classes.has(c),
    },
    setAttribute: (k, v) => {
      if (k === 'id') el.id = String(v);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        el.dataset[camel] = String(v);
      }
    },
    getAttribute: (k) => (k === 'id' ? el.id : null),
    addEventListener: (ev, fn) => {
      (listeners[ev] = listeners[ev] || []).push(fn);
    },
    dispatchEvent: (evObj) => {
      const ev = typeof evObj === 'string' ? { type: evObj } : evObj;
      if (!ev.preventDefault) ev.preventDefault = () => {};
      if (!ev.stopPropagation) ev.stopPropagation = () => {};
      if (!ev.target) ev.target = el;
      if (!ev.currentTarget) ev.currentTarget = el;
      const list = listeners[ev.type] || [];
      list.forEach(fn => fn(ev));
    },
    appendChild: (child) => {
      if (child) {
        if (child.nodeType === 11 && Array.isArray(child.children)) {
          const moved = child.children.splice(0, child.children.length);
          moved.forEach(m => {
            m.parentNode = el;
            children.push(m);
          });
        } else {
          child.parentNode = el;
          children.push(child);
        }
      }
      return child;
    },
    insertBefore: (newNode, refNode) => {
      newNode.parentNode = el;
      const idx = children.indexOf(refNode);
      if (idx === -1) children.push(newNode);
      else children.splice(idx, 0, newNode);
      return newNode;
    },
    remove: () => {
      if (el.parentNode && Array.isArray(el.parentNode.children)) {
        const idx = el.parentNode.children.indexOf(el);
        if (idx !== -1) el.parentNode.children.splice(idx, 1);
      }
      el.parentNode = null;
    },
    querySelector: () => createMockElement('div'),
    querySelectorAll: () => [],
    closest: () => null,
    contains: (other) => other === el || children.includes(other),
    focus: () => { el._focused = true; },
    blur: () => { el.dispatchEvent({ type: 'blur' }); },
    select: () => { el._selected = true; },
    scrollIntoView: () => {},
    getBoundingClientRect: () => ({ top: 40, bottom: 70, left: 100, right: 380, width: 280, height: 30 }),
  };

  Object.defineProperty(el, 'innerHTML', {
    get: () => {
      if (el._innerHTML) return el._innerHTML;
      if (children.length > 0) {
        return children
          .map(c => (c.nodeType === 3 ? String(c.textContent).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : c.innerHTML || ''))
          .join('');
      }
      return '';
    },
    set: (val) => {
      el._innerHTML = String(val);
      if (val === '') children.length = 0;
    },
  });

  Object.defineProperty(el, 'nextSibling', {
    get: () => {
      if (!el.parentNode) return null;
      const idx = el.parentNode.children.indexOf(el);
      return idx >= 0 ? el.parentNode.children[idx + 1] || null : null;
    },
  });

  return el;
}

function createRendererSandbox(overrides = {}) {
  const elements = {};
  const docListeners = {};

  const getElementById = (id) => {
    if (!elements[id]) elements[id] = createMockElement('div', id);
    return elements[id];
  };

  const document = {
    body: createMockElement('body'),
    getElementById,
    createElement: (tag) => createMockElement(tag),
    createDocumentFragment: () => {
      const frag = createMockElement('#fragment');
      frag.nodeType = 11;
      return frag;
    },
    createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }),
    createRange: () => ({ selectNodeContents: () => {} }),
    querySelector: overrides.querySelector || (() => null),
    querySelectorAll: overrides.querySelectorAll || (() => []),
    addEventListener: (ev, fn) => {
      (docListeners[ev] = docListeners[ev] || []).push(fn);
    },
    dispatchEvent: (evObj) => {
      const ev = typeof evObj === 'string' ? { type: evObj } : evObj;
      if (!ev.preventDefault) ev.preventDefault = () => {};
      if (!ev.stopPropagation) ev.stopPropagation = () => {};
      (docListeners[ev.type] || []).forEach(fn => fn(ev));
    },
  };

  const sandbox = {
    window: {
      innerWidth: 1280,
      innerHeight: 820,
      addEventListener: () => {},
      removeEventListener: () => {},
      getSelection: () => ({ removeAllRanges: () => {}, addRange: () => {} }),
      api: overrides.api || {
        getPages: async () => [],
        savePages: async () => true,
        getTrash: async () => [],
        saveTrash: async () => true,
        getFolders: async () => [],
        saveFolders: async () => true,
        getStickyNotes: async () => [],
        saveStickyNotes: async () => true,
        getTemplates: async () => [],
        saveTemplates: async () => true,
        getSnapshots: async () => ({}),
        saveSnapshots: async () => true,
        getCalendarPlans: async () => [],
        saveCalendarPlans: async () => true,
        getSettings: async () => ({ theme: 'dark', sidebarWidth: 260, workspaceSort: 'manual' }),
        saveSettings: async () => true,
        getVaultLockStatus: async () => ({ enabled: false }),
        setVaultLock: async () => ({ enabled: false }),
        verifyVaultLock: async () => ({ ok: true }),
        saveAttachment: async () => null,
        exportBackup: async () => true,
        importBackup: async () => null,
        chooseBackupDir: async () => null,
        writeRollingBackup: async () => ({ ok: true }),
        exportMarkdown: async () => true,
        importMarkdown: async () => null,
        exportPdf: async () => true,
        exportFolderMarkdown: async () => ({ ok: true, count: 1 }),
        exportFolderPdf: async () => ({ ok: true }),
        onWindowStateChanged: () => {},
        onBeforeClose: () => {},
      },
      lucide: { createIcons: () => {} },
    },
    document,
    navigator: { clipboard: { writeText: async () => {} } },
    requestAnimationFrame: (fn) => fn(),
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    confirm: () => true,
    alert: () => {},
    console,
  };

  sandbox.window.window = sandbox.window;
  sandbox.window.document = document;

  const root = path.resolve(__dirname, '..', '..');

  const runScript = (relPath) => {
    const code = fs.readFileSync(path.join(root, relPath), 'utf8');
    vm.runInNewContext(code, sandbox, { filename: relPath });
    // Mirror window exports onto sandbox global scope like browsers do
    for (const key of ['AppUtils', 'SortUtils', 'StorageClient', 'ExportService', 'BackupService', 'App', 'SidebarModule', 'StickyNotesModule', 'WorkspaceModule', 'CalendarModule', 'SearchModule', 'OutlineModule']) {
      if (sandbox.window[key] !== undefined) sandbox[key] = sandbox.window[key];
    }
  };

  return { sandbox, elements, getElementById, createMockElement, runScript };
}

module.exports = { createMockElement, createRendererSandbox };
