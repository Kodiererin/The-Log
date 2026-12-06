const test = require('node:test');
const assert = require('node:assert/strict');
const { createRendererSandbox } = require('./helpers/domSandbox');

function setupSticky() {
  const ctx = createRendererSandbox();
  ctx.runScript('renderer/utils/dom.js');
  ctx.runScript('renderer/utils/sort.js');
  ctx.runScript('renderer/services/storageClient.js');
  ctx.runScript('renderer/services/exportService.js');
  ctx.runScript('renderer/services/backupService.js');
  ctx.runScript('renderer/app.js');
  ctx.runScript('renderer/sticky-notes.js');

  ctx.sandbox.StickyNotesModule.init();
  return ctx;
}

test('StickyNotesModule creates, pins, floats, and updates top pinned bar', () => {
  const { sandbox, getElementById } = setupSticky();
  const { App, StickyNotesModule } = sandbox;

  assert.equal(getElementById('pinned-sticky-bar').classList.contains('hidden'), true);

  const note = StickyNotesModule.createNote({
    title: 'API Keys',
    content: 'Rotate staging key',
    color: 'blue',
    pinned: true,
  });

  assert.equal(App.state.stickyNotes.length, 1);
  assert.equal(getElementById('pinned-sticky-bar').classList.contains('hidden'), false);
  assert.equal(getElementById('sticky-notes-badge').textContent, '1');

  StickyNotesModule.toggleFloat(note.id, true);
  assert.equal(note.floating, true);

  StickyNotesModule.togglePin(note.id);
  assert.equal(note.pinned, false);
  assert.equal(getElementById('pinned-sticky-bar').classList.contains('hidden'), true);
});

test('StickyNotesModule supports board/dock layout mode switching and delete', () => {
  const { sandbox, getElementById } = setupSticky();
  const { App, StickyNotesModule } = sandbox;

  const note = StickyNotesModule.createNote({ title: 'Temp', content: 'Delete me' });
  assert.equal(App.state.stickyNotes.length, 1);

  StickyNotesModule.applyLayoutMode('dock');
  assert.equal(getElementById('sticky-notes-panel').classList.contains('mode-dock'), true);
  assert.equal(App.state.settings.stickyLayout, 'dock');

  StickyNotesModule.openPanel();
  StickyNotesModule.closeIfBoardMode(); // stays open in dock mode
  assert.equal(getElementById('sticky-notes-panel').classList.contains('hidden'), false);

  StickyNotesModule.applyLayoutMode('board');
  StickyNotesModule.closeIfBoardMode(); // closes in board mode
  assert.equal(getElementById('sticky-notes-panel').classList.contains('hidden'), true);

  StickyNotesModule.deleteNote(note.id);
  assert.equal(App.state.stickyNotes.length, 0);
});
