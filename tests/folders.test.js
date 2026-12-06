const test = require('node:test');
const assert = require('node:assert/strict');
const { createRendererSandbox } = require('./helpers/domSandbox');

function setupAppAndSidebar() {
  const saved = { folders: null, pages: null };
  const ctx = createRendererSandbox({
    api: {
      getPages: async () => [],
      savePages: async (p) => { saved.pages = p; return true; },
      getTrash: async () => [],
      saveTrash: async () => true,
      getFolders: async () => [],
      saveFolders: async (f) => { saved.folders = f; return true; },
      getStickyNotes: async () => [],
      saveStickyNotes: async () => true,
      getTemplates: async () => [],
      saveTemplates: async () => true,
      getSnapshots: async () => ({}),
      saveSnapshots: async () => true,
      getSettings: async () => ({ theme: 'dark', sidebarWidth: 260, workspaceSort: 'manual' }),
      saveSettings: async () => true,
      getVaultLockStatus: async () => ({ enabled: false }),
      onWindowStateChanged: () => {},
      onBeforeClose: () => {},
    },
  });

  ctx.runScript('renderer/utils/dom.js');
  ctx.runScript('renderer/utils/sort.js');
  ctx.runScript('renderer/services/storageClient.js');
  ctx.runScript('renderer/services/exportService.js');
  ctx.runScript('renderer/services/backupService.js');
  ctx.runScript('renderer/app.js');
  ctx.runScript('renderer/sidebar.js');

  return { ...ctx, saved };
}

test('Folder inline rename creates an editable input, disables drag while editing, and saves on Enter or blur', () => {
  const { sandbox, createMockElement, saved } = setupAppAndSidebar();
  const { App, SidebarModule } = sandbox;

  const folder = App.createFolder('Initial Name');
  App.createPage('📄', 'Doc in folder', folder.id);

  // Build mock DOM matching .folder-item[data-folder-id="..."] .folder-header
  const folderHeader = createMockElement('div');
  folderHeader.classList.add('folder-header');
  folderHeader.draggable = true;

  const nameSpan = createMockElement('span');
  nameSpan.classList.add('folder-name');
  nameSpan.textContent = 'Initial Name';
  folderHeader.appendChild(nameSpan);

  folderHeader.querySelector = (sel) => (sel === '.folder-name' ? nameSpan : null);

  sandbox.document.querySelector = (sel) => {
    if (sel === `.folder-item[data-folder-id="${folder.id}"] .folder-header`) return folderHeader;
    return null;
  };

  SidebarModule.startFolderRename(folder.id);

  // While renaming: draggable must be disabled and a real <input> must be inserted
  assert.equal(folderHeader.draggable, false);
  assert.equal(folderHeader.classList.contains('renaming'), true);
  const input = folderHeader.children.find(c => c.tagName === 'INPUT');
  assert.ok(input, 'Expected an <input> element for folder rename');
  assert.equal(input.value, 'Initial Name');

  // Typing other keys first must NOT break Enter (regression test for old { once: true } bug)
  input.dispatchEvent({ type: 'keydown', key: 'a' });
  input.value = 'Engineering Notes';
  input.dispatchEvent({ type: 'keydown', key: 'Enter' });

  assert.equal(folder.name, 'Engineering Notes');
  assert.equal(App.state.pages[0].folderName, 'Engineering Notes');
  assert.equal(folderHeader.draggable, true);
  assert.equal(folderHeader.classList.contains('renaming'), false);
  assert.ok(saved.folders.some(f => f.name === 'Engineering Notes'));
});

test('Folder inline rename cancels cleanly on Escape without mutating folder name', () => {
  const { sandbox, createMockElement } = setupAppAndSidebar();
  const { App, SidebarModule } = sandbox;

  const folder = App.createFolder('Original');
  const folderHeader = createMockElement('div');
  folderHeader.draggable = true;
  const nameSpan = createMockElement('span');
  nameSpan.textContent = 'Original';
  folderHeader.appendChild(nameSpan);
  folderHeader.querySelector = (sel) => (sel === '.folder-name' ? nameSpan : null);

  sandbox.document.querySelector = (sel) =>
    sel === `.folder-item[data-folder-id="${folder.id}"] .folder-header` ? folderHeader : null;

  SidebarModule.startFolderRename(folder.id);
  const input = folderHeader.children.find(c => c.tagName === 'INPUT');
  input.value = 'Should Not Save';
  input.dispatchEvent({ type: 'keydown', key: 'Escape' });

  assert.equal(folder.name, 'Original');
  assert.equal(nameSpan.textContent, 'Original');
  assert.equal(folderHeader.draggable, true);
});

test('reorderFolders and reorderPage handle ordering and switch auto-sort back to manual', () => {
  const { sandbox } = setupAppAndSidebar();
  const { App } = sandbox;

  const f1 = App.createFolder('F1');
  const f2 = App.createFolder('F2');
  const f3 = App.createFolder('F3');
  f1.sortMode = 'updated';

  App.reorderFolders(f3.id, f1.id, 'before');
  assert.deepEqual(Array.from(App.state.folders.map(f => f.id)), [f3.id, f1.id, f2.id]);

  App.reorderFolders(f3.id, null, 'end');
  assert.deepEqual(Array.from(App.state.folders.map(f => f.id)), [f1.id, f2.id, f3.id]);

  const p1 = App.createPage('📄', 'P1', f1.id);
  const p2 = App.createPage('📄', 'P2', f1.id);
  // App.createPage unshifts, so state.pages is [p2, p1]
  App.reorderPage(p1.id, p2.id, 'before');
  assert.deepEqual(Array.from(App.state.pages.map(p => p.id)), [p1.id, p2.id]);
  assert.equal(f1.sortMode, 'manual');
});
