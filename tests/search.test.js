const test = require('node:test');
const assert = require('node:assert/strict');
const { createRendererSandbox } = require('./helpers/domSandbox');

function setupSearch() {
  const ctx = createRendererSandbox();
  ctx.runScript('renderer/utils/dom.js');
  ctx.runScript('renderer/utils/sort.js');
  ctx.runScript('renderer/services/storageClient.js');
  ctx.runScript('renderer/services/exportService.js');
  ctx.runScript('renderer/services/backupService.js');
  ctx.runScript('renderer/app.js');
  ctx.runScript('renderer/workspace.js');
  ctx.runScript('renderer/search.js');

  const { App, WorkspaceModule, SearchModule } = ctx.sandbox;

  App.state.folders = [
    { id: 'f_open', name: 'Engineering', locked: false },
    { id: 'f_lock', name: 'Secret Vault', locked: true },
  ];
  App.state.pages = [
    {
      id: 'p_open',
      title: 'API Architecture',
      icon: '📐',
      tags: ['backend', 'specs'],
      folderId: 'f_open',
      content: JSON.stringify({ ops: [{ insert: 'REST gateway and auth flow\n' }] }),
    },
    {
      id: 'p_secret',
      title: 'Master Passwords',
      icon: '🔐',
      tags: ['private'],
      folderId: 'f_lock',
      content: JSON.stringify({ ops: [{ insert: 'Top secret gateway credentials\n' }] }),
    },
  ];
  App.state.stickyNotes = [
    { id: 'sn1', title: 'Deploy Checklist', content: 'Verify gateway health', color: 'yellow' },
  ];

  WorkspaceModule.init();
  SearchModule.init();
  return ctx;
}

test('SearchModule searches unlocked pages, sticky notes, and folders while hiding locked notebook pages', () => {
  const { sandbox, getElementById } = setupSearch();
  const { SearchModule } = sandbox;

  const input = getElementById('search-input');
  const resultsEl = getElementById('search-results');

  SearchModule.open();
  input.value = 'gateway';
  input.dispatchEvent({ type: 'input' });

  // Should find p_open and sn1, but NOT p_secret (locked folder)
  assert.equal(resultsEl.children.length, 2);
  assert.ok(resultsEl.children[0].innerHTML.includes('API Architecture'));
  assert.ok(resultsEl.children[1].innerHTML.includes('Deploy Checklist'));
  assert.equal(resultsEl.children.some(c => c.innerHTML.includes('Master Passwords')), false);

  // #tag search
  input.value = '#specs';
  input.dispatchEvent({ type: 'input' });
  assert.equal(resultsEl.children.length, 1);
  assert.ok(resultsEl.children[0].innerHTML.includes('API Architecture'));

  // Folder search
  input.value = 'Engineering';
  input.dispatchEvent({ type: 'input' });
  assert.equal(resultsEl.children.length, 1);
  assert.ok(resultsEl.children[0].innerHTML.includes('Folder'));
});

test('SearchModule keyboard Enter navigates to top result and Escape closes modal', () => {
  const { sandbox, getElementById } = setupSearch();
  const { App, SearchModule } = sandbox;

  let navigatedTo = null;
  App.navigateToPage = (id) => { navigatedTo = id; };

  SearchModule.open();
  const input = getElementById('search-input');
  input.value = 'Architecture';
  input.dispatchEvent({ type: 'input' });

  // Pressing Enter without arrowing selects first match
  input.dispatchEvent({ type: 'keydown', key: 'Enter' });
  assert.equal(navigatedTo, 'p_open');
  assert.equal(getElementById('search-overlay').classList.contains('hidden'), true);

  // Escape closes
  SearchModule.open();
  assert.equal(getElementById('search-overlay').classList.contains('hidden'), false);
  input.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(getElementById('search-overlay').classList.contains('hidden'), true);
});
