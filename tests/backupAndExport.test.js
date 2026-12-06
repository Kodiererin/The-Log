const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const exportServiceMain = require(path.resolve(__dirname, '../main/services/exportService'));
const { createRendererSandbox } = require('./helpers/domSandbox');

test('main exportFolderMarkdown writes sanitized Markdown files and deduplicates matching titles', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thelogs-exp-'));
  try {
    const fakeDialog = {
      showOpenDialog: async () => ({ canceled: false, filePaths: [tmpDir] }),
    };

    const res = await exportServiceMain.exportFolderMarkdown(fakeDialog, null, {
      folderName: 'Sprint: Q4/Notes',
      pages: [
        { title: 'Spec', contentMd: '# Spec 1' },
        { title: 'Spec', contentMd: '# Spec 2' },
        { title: 'Bad*Name?', contentMd: '# Clean' },
      ],
    });

    assert.equal(res.ok, true);
    assert.equal(res.count, 3);
    assert.ok(fs.existsSync(path.join(res.dir, 'Spec.md')));
    assert.ok(fs.existsSync(path.join(res.dir, 'Spec_2.md')));
    assert.ok(fs.existsSync(path.join(res.dir, 'Bad_Name_.md')));
    assert.equal(fs.readFileSync(path.join(res.dir, 'Spec_2.md'), 'utf8'), '# Spec 2');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('main exportMarkdown and importMarkdown round-trip file content', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thelogs-md-'));
  try {
    const mdFile = path.join(tmpDir, 'Release Notes.md');
    const fakeDialog = {
      showSaveDialog: async () => ({ canceled: false, filePath: mdFile }),
      showOpenDialog: async () => ({ canceled: false, filePaths: [mdFile] }),
    };

    const saved = await exportServiceMain.exportMarkdown(fakeDialog, null, {
      content: '# Release\n- Item 1\n',
      defaultTitle: 'Release Notes',
    });
    assert.equal(saved, true);

    const imported = await exportServiceMain.importMarkdown(fakeDialog, null);
    assert.equal(imported.title, 'Release Notes');
    assert.equal(imported.content, '# Release\n- Item 1\n');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('BackupService runRollingBackup respects daily cadence and force flag', async () => {
  let writtenPayload = null;
  const ctx = createRendererSandbox({
    api: {
      writeRollingBackup: async (payload) => { writtenPayload = payload; return { ok: true }; },
      onWindowStateChanged: () => {},
      onBeforeClose: () => {},
    },
  });

  ctx.runScript('renderer/utils/dom.js');
  ctx.runScript('renderer/services/storageClient.js');
  ctx.runScript('renderer/services/backupService.js');

  const { AppUtils, BackupService } = ctx.sandbox;
  const state = {
    pages: [{ id: 'p1', title: 'Alpha' }],
    folders: [],
    stickyNotes: [],
    customTemplates: [],
    trash: [],
    settings: { autoBackupDir: 'C:/Backups', autoBackupEnabled: true },
  };

  let persisted = 0;
  const firstRun = await BackupService.runRollingBackup(state, () => { persisted++; }, false);
  assert.equal(firstRun, true);
  assert.equal(persisted, 1);
  assert.equal(state.settings.lastAutoBackupDate, AppUtils.getLocalDateString());
  assert.equal(writtenPayload.data.pages[0].title, 'Alpha');

  // Second run same day without force should skip
  const secondRun = await BackupService.runRollingBackup(state, () => { persisted++; }, false);
  assert.equal(secondRun, false);
  assert.equal(persisted, 1);

  // With force=true should write again
  const forcedRun = await BackupService.runRollingBackup(state, () => { persisted++; }, true);
  assert.equal(forcedRun, true);
});
