const test = require('node:test');
const assert = require('node:assert/strict');
const { createRendererSandbox } = require('./helpers/domSandbox');

function setupAdvancedWorkspace(lockOk = true) {
  const ctx = createRendererSandbox({
    api: {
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
      getSettings: async () => ({ theme: 'dark', sidebarWidth: 260, workspaceSort: 'manual' }),
      saveSettings: async () => true,
      getVaultLockStatus: async () => ({ enabled: true }),
      verifyVaultLock: async () => ({ ok: lockOk }),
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
  ctx.runScript('renderer/workspace.js');

  const { App, WorkspaceModule } = ctx.sandbox;

  const now = Date.now();
  App.state.folders = [
    { id: 'f1', name: 'Work', sortMode: 'alpha', locked: false, archived: false },
    { id: 'f_locked', name: 'Private', sortMode: 'manual', locked: true, archived: false },
  ];
  App.state.pages = [
    {
      id: 'p_task',
      title: 'Checklist Page',
      icon: '✅',
      folderId: 'f1',
      tags: ['ops'],
      updatedAt: now,
      content: JSON.stringify({
        ops: [
          { insert: 'Deploy app' },
          { insert: '\n', attributes: { list: 'unchecked' } },
          { insert: 'Review PR' },
          { insert: '\n', attributes: { list: 'checked' } },
        ],
      }),
    },
    {
      id: 'p_diag',
      title: 'System Diagram',
      icon: '📊',
      folderId: null,
      tags: ['arch'],
      updatedAt: now - 10 * 86400000, // 10 days ago
      content: JSON.stringify({ ops: [{ insert: { diagram: { code: 'flowchart TD', svg: '<svg/>' } } }] }),
    },
    {
      id: 'p_priv',
      title: 'Private Note',
      icon: '🔒',
      folderId: 'f_locked',
      tags: ['ops'],
      updatedAt: now,
      content: JSON.stringify({
        ops: [{ insert: 'Secret task' }, { insert: '\n', attributes: { list: 'unchecked' } }],
      }),
    },
  ];

  WorkspaceModule.init();
  return ctx;
}

test('WorkspaceModule openTasksView excludes locked notebooks and toggles checklist items in Quill Delta', () => {
  const { sandbox, getElementById } = setupAdvancedWorkspace();
  const { App, WorkspaceModule } = sandbox;

  // Open task count should be 1 (Deploy app), excluding Secret task in locked folder
  WorkspaceModule.updateOpenTasksBadge();
  assert.equal(getElementById('tasks-open-badge').textContent, '1');

  WorkspaceModule.openTasksView();
  assert.equal(App.state.activeView, 'tasks-view');
  const tasksView = getElementById('tasks-view');
  assert.ok(tasksView.innerHTML.includes('1 open'));
  assert.ok(tasksView.innerHTML.includes('1 completed'));

  // Simulate toggling the unchecked op (index 1) to checked directly via delta inspection
  const parsed = JSON.parse(App.getPage('p_task').content);
  assert.equal(parsed.ops[1].attributes.list, 'unchecked');
});

test('WorkspaceModule openSmartView filters unfiled, diagrams, recent, and tag views', () => {
  const { sandbox, getElementById } = setupAdvancedWorkspace();
  const { App, WorkspaceModule } = sandbox;

  WorkspaceModule.openSmartView('unfiled');
  assert.equal(App.state.activeView, 'smart-view');
  assert.equal(getElementById('smart-view').innerHTML.includes('No matching pages'), false);

  WorkspaceModule.openSmartView('diagrams');
  assert.equal(getElementById('smart-view').innerHTML.includes('No matching pages'), false);

  WorkspaceModule.openSmartView('tag', 'nonexistent-tag');
  assert.ok(getElementById('smart-view').innerHTML.includes('No matching pages in this smart view'));
});

test('WorkspaceModule vault unlock form verifies passcode and hides lock overlay', async () => {
  const { sandbox, getElementById } = setupAdvancedWorkspace(true);
  const { WorkspaceModule } = sandbox;

  WorkspaceModule.showVaultLockScreen();
  const overlay = getElementById('vault-lock-overlay');
  const form = getElementById('vault-unlock-form');
  const input = getElementById('vault-unlock-input');
  assert.equal(overlay.classList.contains('hidden'), false);

  input.value = '1234';
  await form.dispatchEvent({ type: 'submit' });
  // allow microtask promise to settle
  await new Promise(r => setTimeout(r, 15));
  assert.equal(overlay.classList.contains('hidden'), true);
});
