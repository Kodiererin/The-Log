const test = require('node:test');
const assert = require('node:assert/strict');
const { createRendererSandbox } = require('./helpers/domSandbox');

function setupSidebar() {
  const ctx = createRendererSandbox();
  ctx.runScript('renderer/utils/dom.js');
  ctx.runScript('renderer/utils/sort.js');
  ctx.runScript('renderer/services/storageClient.js');
  ctx.runScript('renderer/services/exportService.js');
  ctx.runScript('renderer/services/backupService.js');
  ctx.runScript('renderer/app.js');
  ctx.runScript('renderer/workspace.js');
  ctx.runScript('renderer/sidebar.js');
  ctx.sandbox.SidebarModule.init();
  return ctx;
}

test('SidebarModule filters pages, tags, and folders without mutating collapsedFolders', () => {
  const { sandbox, getElementById } = setupSidebar();
  const { App, SidebarModule } = sandbox;

  const fWork = App.createFolder('Engineering');
  const fPersonal = App.createFolder('Personal');
  App.state.collapsedFolders.add(fWork.id);

  const p1 = App.createPage('📄', 'API Architecture', fWork.id);
  p1.tags = ['backend'];
  const p2 = App.createPage('📄', 'Grocery List', fPersonal.id);
  p2.tags = ['home'];
  const p3 = App.createPage('📄', 'Standalone Backend Spec', null);

  SidebarModule.render();
  assert.equal(getElementById('pages-list').children.length, 3); // 2 folders + 1 ungrouped

  // Filter by title/tag matches fWork (even though collapsed) and ungrouped p3
  SidebarModule.setFilter('backend');
  assert.equal(SidebarModule.getFilter(), 'backend');
  assert.equal(getElementById('btn-sidebar-filter-clear').classList.contains('hidden'), false);
  assert.equal(getElementById('pages-list').children.length, 2);
  assert.ok(getElementById('pages-list').children[0].innerHTML.includes('Engineering'));
  // collapsedFolders setting must not be mutated by temporary filter expansion
  assert.equal(App.state.collapsedFolders.has(fWork.id), true);

  // Non-matching query displays empty filter state
  SidebarModule.setFilter('nonexistent-xyz');
  assert.equal(getElementById('pages-list').children.length, 1);
  assert.equal(getElementById('pages-list').children[0].textContent, 'No matching pages or folders');

  // Clearing filter restores full list and hides clear button
  SidebarModule.setFilter('');
  assert.equal(getElementById('btn-sidebar-filter-clear').classList.contains('hidden'), true);
  assert.equal(getElementById('pages-list').children.length, 3);
});

test('SidebarModule skips hydrating collapsed folder children and supports toggleAllFolders', () => {
  const { sandbox, getElementById } = setupSidebar();
  const { App, SidebarModule } = sandbox;

  const f1 = App.createFolder('Work');
  const f2 = App.createFolder('Notes');
  App.createPage('📄', 'Doc 1', f1.id);
  App.createPage('📄', 'Doc 2', f1.id);
  App.createPage('📄', 'Doc 3', f2.id);

  // Initially expanded -> 0 lazy-skipped items
  SidebarModule.render();
  assert.equal(SidebarModule.getRenderMetrics().lazyCollapsedCount, 0);

  // Collapse all -> skips building 3 child page nodes
  SidebarModule.toggleAllFolders();
  assert.equal(App.state.collapsedFolders.has(f1.id), true);
  assert.equal(App.state.collapsedFolders.has(f2.id), true);
  assert.equal(SidebarModule.getRenderMetrics().lazyCollapsedCount, 3);
  assert.ok(getElementById('pages-list').children[0].innerHTML.includes('folder-count-pill'));

  // Toggle again -> expands all
  SidebarModule.toggleAllFolders();
  assert.equal(App.state.collapsedFolders.has(f1.id), false);
  assert.equal(App.state.collapsedFolders.has(f2.id), false);
  assert.equal(SidebarModule.getRenderMetrics().lazyCollapsedCount, 0);
});

test('SidebarModule selects top 5 recent pages and escapes unsafe HTML characters', () => {
  const { sandbox, getElementById } = setupSidebar();
  const { App, SidebarModule } = sandbox;

  for (let i = 1; i <= 8; i++) {
    const p = App.createPage('📄', i === 8 ? '<script>alert(1)</script>' : `Note ${i}`);
    p.updatedAt = i * 1000;
  }

  SidebarModule.render();
  const recentList = getElementById('recent-list');
  assert.equal(recentList.children.length, 5);
  // Top item is Note 8 (escaped)
  assert.ok(recentList.children[0].innerHTML.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.equal(recentList.children[0].innerHTML.includes('<script>'), false);
  assert.ok(recentList.children[4].innerHTML.includes('Note 4'));
});

test('SidebarModule renders 500 pages efficiently and navigateToPage avoids redundant full renders', () => {
  const { sandbox } = setupSidebar();
  const { App, SidebarModule } = sandbox;

  const folders = [];
  for (let f = 0; f < 20; f++) {
    const folder = App.createFolder(`Folder ${f}`);
    folders.push(folder);
    if (f % 2 === 0) App.state.collapsedFolders.add(folder.id);
  }
  for (let i = 0; i < 500; i++) {
    const folder = folders[i % folders.length];
    const p = App.createPage('📄', `Page ${i}`, folder.id);
    p.updatedAt = i;
  }

  const start = performance.now();
  SidebarModule.render();
  const elapsedMs = performance.now() - start;

  const metrics = SidebarModule.getRenderMetrics();
  assert.equal(metrics.pagesCount, 500);
  assert.equal(metrics.foldersCount, 20);
  assert.equal(metrics.lazyCollapsedCount, 250);
  assert.ok(elapsedMs < 1000, `Expected fast render (<1000ms), got ${elapsedMs.toFixed(1)}ms`);

  // Verify navigateToPage switches active page without triggering a full render()
  let renderCalls = 0;
  const origRender = SidebarModule.render;
  SidebarModule.render = () => {
    renderCalls++;
    origRender();
  };
  sandbox.window.SidebarModule.render = SidebarModule.render;

  App.navigateToPage(App.state.pages[0].id);
  assert.equal(renderCalls, 0);
});
