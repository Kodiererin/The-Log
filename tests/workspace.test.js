const test = require('node:test');
const assert = require('node:assert/strict');
const { createRendererSandbox } = require('./helpers/domSandbox');

function setupWorkspace() {
  const ctx = createRendererSandbox();
  ctx.runScript('renderer/utils/dom.js');
  ctx.runScript('renderer/utils/sort.js');
  ctx.runScript('renderer/services/storageClient.js');
  ctx.runScript('renderer/services/exportService.js');
  ctx.runScript('renderer/services/backupService.js');
  ctx.runScript('renderer/app.js');
  ctx.runScript('renderer/workspace.js');

  ctx.sandbox.App.state.pages = [
    {
      id: 'p1',
      title: 'Sprint Plan',
      icon: '🎯',
      content: JSON.stringify({
        ops: [
          { insert: 'Ship v2' },
          { insert: '\n', attributes: { list: 'unchecked' } },
          { insert: 'Write tests' },
          { insert: '\n', attributes: { list: 'checked' } },
        ],
      }),
      updatedAt: 500,
      createdAt: 100,
    },
    {
      id: 'p2',
      title: 'Architecture',
      icon: '🏗️',
      content: JSON.stringify({ ops: [{ insert: 'Overview\n' }] }),
      updatedAt: 200,
      createdAt: 50,
    },
  ];

  ctx.sandbox.App.state.folders = [
    { id: 'f1', name: 'Work', parentId: null, sortMode: 'manual' },
    { id: 'f2', name: 'Backend', parentId: 'f1', sortMode: 'updated' },
  ];

  ctx.sandbox.WorkspaceModule.init();
  return ctx;
}

test('WorkspaceModule prevents circular folder nesting via isDescendantFolder', () => {
  const { sandbox } = setupWorkspace();
  const { WorkspaceModule } = sandbox;

  assert.equal(WorkspaceModule.isDescendantFolder('f2', 'f1'), true);
  assert.equal(WorkspaceModule.isDescendantFolder('f1', 'f2'), false);
  assert.equal(WorkspaceModule.isDescendantFolder('f1', 'f1'), true);
});

test('WorkspaceModule computes open task count badge and manages open page tabs', () => {
  const { sandbox, getElementById } = setupWorkspace();
  const { App, WorkspaceModule } = sandbox;

  WorkspaceModule.updateOpenTasksBadge();
  assert.equal(getElementById('tasks-open-badge').textContent, '1');
  assert.equal(getElementById('tasks-open-badge').classList.contains('hidden'), false);

  WorkspaceModule.ensureTab('p1');
  WorkspaceModule.ensureTab('p2');
  WorkspaceModule.ensureTab('p1'); // should not duplicate
  assert.deepEqual(Array.from(App.state.openTabs), ['p1', 'p2']);

  App.state.activePage = 'p1';
  WorkspaceModule.closeTab('p1');
  assert.deepEqual(Array.from(App.state.openTabs), ['p2']);
});

test('WorkspaceModule captures version snapshots up to limit of 12 and saves custom templates', () => {
  const { sandbox } = setupWorkspace();
  const { App, WorkspaceModule } = sandbox;

  for (let i = 0; i < 15; i++) {
    App.state.pages[0].title = `Sprint Plan v${i}`;
    WorkspaceModule.captureSnapshot('p1', true);
  }
  assert.equal(App.state.snapshots.p1.length, 12);
  assert.equal(App.state.snapshots.p1[0].title, 'Sprint Plan v14');

  WorkspaceModule.savePageAsTemplate('p1');
  assert.equal(App.state.customTemplates.length, 1);
  assert.equal(App.state.customTemplates[0].name, 'Sprint Plan v14');
});
