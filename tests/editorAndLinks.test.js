const test = require('node:test');
const assert = require('node:assert/strict');
const { createRendererSandbox } = require('./helpers/domSandbox');

function setupAppGraphAndOutline() {
  const ctx = createRendererSandbox();

  // Mock vis.DataSet and vis.Network to verify graph edges
  const graphRecords = { nodes: [], edges: [], destroyed: 0 };
  ctx.sandbox.window.vis = {
    DataSet: class {
      constructor() { this.items = []; }
      add(item) { this.items.push(item); }
    },
    Network: class {
      constructor(_container, data) {
        graphRecords.nodes = data.nodes.items;
        graphRecords.edges = data.edges.items;
      }
      on() {}
      destroy() { graphRecords.destroyed++; }
    },
  };
  ctx.sandbox.vis = ctx.sandbox.window.vis;

  ctx.runScript('renderer/utils/dom.js');
  ctx.runScript('renderer/utils/sort.js');
  ctx.runScript('renderer/services/storageClient.js');
  ctx.runScript('renderer/services/exportService.js');
  ctx.runScript('renderer/services/backupService.js');
  ctx.runScript('renderer/app.js');
  ctx.runScript('renderer/outline.js');

  return { ...ctx, graphRecords };
}

test('duplicatePage clones tags independently and restorePage clears stale deleted folderId', () => {
  const { sandbox } = setupAppGraphAndOutline();
  const { App } = sandbox;

  const folder = App.createFolder('Temp Folder');
  const page = App.createPage('📝', 'Original', folder.id);
  App.addTagToPage(page.id, 'Work');
  App.addTagToPage(page.id, '  work '); // deduped

  assert.deepEqual(Array.from(App.getPage(page.id).tags), ['work']);

  const copy = App.duplicatePage(page.id);
  App.addTagToPage(copy.id, 'urgent');
  assert.deepEqual(Array.from(App.getPage(page.id).tags), ['work']);
  assert.deepEqual(Array.from(App.getPage(copy.id).tags), ['work', 'urgent']);

  // Delete page, delete folder, then restore page -> folderId should be cleared
  App.deletePage(page.id);
  App.deleteFolder(folder.id);
  const restored = App.restorePage(page.id);
  assert.equal(restored.folderId, null);
  assert.equal(restored.folderName, null);
});

test('deleteFolder exits folder-overview when deleting the currently viewed folder', () => {
  const { sandbox, getElementById } = setupAppGraphAndOutline();
  const { App } = sandbox;

  const folder = App.createFolder('Projects');
  App.state.activeFolderOverview = folder.id;
  App.showView('folder-overview');
  assert.equal(App.state.activeView, 'folder-overview');

  App.deleteFolder(folder.id);
  assert.equal(App.state.activeFolderOverview, null);
  assert.equal(App.state.activeView, 'empty');
  assert.equal(getElementById('empty-state').classList.contains('hidden'), false);
});

test('Knowledge Graph parses Quill Delta {ops} wiki-links into directed edges and destroys old network', () => {
  const { sandbox, graphRecords } = setupAppGraphAndOutline();
  const { App } = sandbox;

  const p1 = App.createPage('📄', 'Home');
  const p2 = App.createPage('🎯', 'Roadmap');
  App.updatePage(p1.id, {
    content: JSON.stringify({ ops: [{ insert: 'See [[Roadmap]] for Q4.\n' }] }),
  });

  App.showView('graph');
  assert.equal(graphRecords.nodes.length, 2);
  assert.equal(graphRecords.edges.length, 1);
  assert.equal(graphRecords.edges[0].from, p1.id);
  assert.equal(graphRecords.edges[0].to, p2.id);

  // Re-opening destroys previous vis.Network instance cleanly
  App.showView('graph');
  assert.equal(graphRecords.destroyed, 1);
});

test('OutlineModule extracts h1-h4 headings and toggles visibility', () => {
  const { sandbox, getElementById, createMockElement } = setupAppGraphAndOutline();
  const { OutlineModule } = sandbox;

  const fakeEditor = createMockElement('div');
  const h1 = createMockElement('h1'); h1.textContent = 'Introduction';
  const h2 = createMockElement('h2'); h2.textContent = 'Details';
  fakeEditor.querySelectorAll = () => [h1, h2];

  sandbox.document.querySelector = (sel) => (sel === '.ql-editor' ? fakeEditor : null);

  OutlineModule.init();
  OutlineModule.toggle();

  const outlinePanel = getElementById('outline-panel');
  const outlineList = getElementById('outline-list');
  assert.equal(outlinePanel.classList.contains('hidden'), false);
  assert.equal(outlineList.children.length, 2);
  assert.equal(outlineList.children[0].textContent, 'Introduction');
  assert.equal(outlineList.children[1].textContent, 'Details');

  OutlineModule.hide();
  assert.equal(outlinePanel.classList.contains('hidden'), true);
});
