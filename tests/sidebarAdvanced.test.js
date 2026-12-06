const test = require('node:test');
const assert = require('node:assert/strict');
const { createRendererSandbox } = require('./helpers/domSandbox');

function setupSidebarFull() {
  const ctx = createRendererSandbox();
  ctx.runScript('renderer/utils/dom.js');
  ctx.runScript('renderer/utils/sort.js');
  ctx.runScript('renderer/services/storageClient.js');
  ctx.runScript('renderer/services/exportService.js');
  ctx.runScript('renderer/services/backupService.js');
  ctx.runScript('renderer/app.js');
  ctx.runScript('renderer/workspace.js');
  ctx.runScript('renderer/sidebar.js');
  return ctx;
}

test('SidebarModule renders Recent, Bookmarks, nested sub-folders, and Archived folders properly', () => {
  const { sandbox, getElementById } = setupSidebarFull();
  const { App, SidebarModule } = sandbox;

  const rootFolder = App.createFolder('Root');
  rootFolder.color = '#6366f1';
  rootFolder.sortMode = 'alpha';
  const subFolder = App.createFolder('Sub', rootFolder.id);
  const archFolder = App.createFolder('Old Project');
  archFolder.archived = true;

  const p1 = App.createPage('📄', 'Beta', rootFolder.id);
  const p2 = App.createPage('⭐', 'Alpha', rootFolder.id);
  p2.bookmarked = true;
  App.createPage('📄', 'Sub Doc', subFolder.id);

  SidebarModule.render();

  const pagesList = getElementById('pages-list');
  const bmList = getElementById('bookmarks-list');
  const recentList = getElementById('recent-list');
  const archivedList = getElementById('archived-list');

  // Top-level pagesList has 1 active root folder (subFolder is nested inside rootFolder, archFolder is in archivedList)
  assert.equal(pagesList.children.length, 1);
  assert.ok(pagesList.children[0].innerHTML.includes('Root'));
  assert.ok(pagesList.children[0].innerHTML.includes('A–Z'));
  assert.equal(bmList.children.length, 1);
  assert.equal(recentList.children.length, 3);
  assert.equal(archivedList.children.length, 1);
  assert.equal(archivedList.classList.contains('hidden'), false);
});

test('SidebarModule startRename updates page title on Enter and restores draggable state', () => {
  const { sandbox, createMockElement } = setupSidebarFull();
  const { App, SidebarModule } = sandbox;

  const page = App.createPage('📄', 'Old Title');

  const li = createMockElement('li');
  li.classList.add('page-item');
  li.draggable = true;
  const titleSpan = createMockElement('span');
  titleSpan.classList.add('page-item-title');
  titleSpan.textContent = 'Old Title';
  li.appendChild(titleSpan);
  li.querySelector = (sel) => (sel === '.page-item-title' ? titleSpan : null);

  sandbox.document.querySelector = (sel) =>
    sel === `#pages-list .page-item[data-id="${page.id}"]` ? li : null;

  SidebarModule.startRename(page.id);
  assert.equal(li.draggable, false);
  assert.equal(li.classList.contains('renaming'), true);

  const input = li.children.find(c => c.tagName === 'INPUT');
  assert.ok(input);
  input.value = 'New Page Title';
  input.dispatchEvent({ type: 'keydown', key: 'Enter' });

  assert.equal(App.getPage(page.id).title, 'New Page Title');
  assert.equal(titleSpan.textContent, 'New Page Title');
  assert.equal(li.draggable, true);
  assert.equal(li.classList.contains('renaming'), false);
});
