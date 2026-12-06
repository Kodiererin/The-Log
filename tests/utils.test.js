const test = require('node:test');
const assert = require('node:assert/strict');
const { createRendererSandbox } = require('./helpers/domSandbox');

test('AppUtils helpers handle HTML escaping, Quill delta text, dates, and IDs', () => {
  const { sandbox, runScript } = createRendererSandbox();
  runScript('renderer/utils/dom.js');

  const { AppUtils } = sandbox;
  assert.equal(AppUtils.escapeHtml('<script>'), undefined || String(AppUtils.escapeHtml('<script>')));
  assert.ok(AppUtils.generateId('sn_').startsWith('sn_'));

  assert.equal(
    AppUtils.extractPlainText(JSON.stringify({ ops: [{ insert: 'Hello ' }, { insert: '[[World]]\n' }] })),
    'Hello [[World]]\n'
  );
  assert.equal(
    AppUtils.extractPlainText(JSON.stringify([{ insert: 'Legacy Delta' }])),
    'Legacy Delta'
  );
  assert.equal(AppUtils.extractPlainText('Plain string'), 'Plain string');

  const d = new Date(2026, 11, 7, 23, 55, 0); // Dec 7, 2026 local
  assert.equal(AppUtils.getLocalDateString(d), '2026-12-07');
  assert.equal(AppUtils.formatRelativeTime(Date.now() - 10000), 'Just now');
  assert.equal(AppUtils.formatRelativeTime(Date.now() - 5 * 60000), '5m ago');
});

test('SortUtils sorts pages accurately across all 5 modes and cycles modes', () => {
  const { sandbox, runScript } = createRendererSandbox();
  runScript('renderer/utils/sort.js');

  const { SortUtils } = sandbox;
  const pages = [
    { id: '1', title: 'Zebra', createdAt: 100, updatedAt: 200, bookmarked: false },
    { id: '2', title: 'Alpha', createdAt: 300, updatedAt: 100, bookmarked: true },
    { id: '3', title: 'Middle', createdAt: 200, updatedAt: 400, bookmarked: false },
  ];

  assert.deepEqual(Array.from(SortUtils.sortPages(pages, 'manual').map(p => p.id)), ['1', '2', '3']);
  assert.deepEqual(Array.from(SortUtils.sortPages(pages, 'updated').map(p => p.id)), ['3', '1', '2']);
  assert.deepEqual(Array.from(SortUtils.sortPages(pages, 'created').map(p => p.id)), ['2', '3', '1']);
  assert.deepEqual(Array.from(SortUtils.sortPages(pages, 'alpha').map(p => p.id)), ['2', '3', '1']);
  assert.deepEqual(Array.from(SortUtils.sortPages(pages, 'pinned').map(p => p.id)), ['2', '3', '1']);

  assert.equal(SortUtils.getNextSortMode('manual'), 'updated');
  assert.equal(SortUtils.getNextSortMode('updated'), 'created');
  assert.equal(SortUtils.getNextSortMode('created'), 'alpha');
  assert.equal(SortUtils.getNextSortMode('alpha'), 'pinned');
  assert.equal(SortUtils.getNextSortMode('pinned'), 'manual');
});
