const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

test('IPC channels match between main/ipc/registerHandlers.js and preload.js', () => {
  const registerHandlers = fs.readFileSync(path.join(root, 'main/ipc/registerHandlers.js'), 'utf8');
  const mainJs = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');

  const channels = [
    'get-pages', 'save-pages',
    'get-trash', 'save-trash',
    'get-folders', 'save-folders',
    'get-sticky-notes', 'save-sticky-notes',
    'get-templates', 'save-templates',
    'get-snapshots', 'save-snapshots',
    'get-settings', 'save-settings',
    'save-attachment',
    'get-vault-lock-status', 'set-vault-lock', 'verify-vault-lock',
    'choose-backup-dir', 'write-rolling-backup',
    'export-backup', 'import-backup',
    'export-markdown', 'import-markdown', 'export-pdf',
    'export-folder-markdown', 'export-folder-pdf',
    'app-before-close', 'app-ready-to-close',
    'notify-startup-healthy', 'get-install-recovery-status',
  ];

  channels.forEach(ch => {
    assert.ok(registerHandlers.includes(`'${ch}'`) || mainJs.includes(`'${ch}'`), `Missing main handler/event: ${ch}`);
    assert.ok(preload.includes(`'${ch}'`), `Missing preload bridge: ${ch}`);
  });
});

test('All static getElementById calls in renderer scripts exist in renderer/index.html', () => {
  const html = fs.readFileSync(path.join(root, 'renderer/index.html'), 'utf8');
  const jsFiles = [
    'renderer/utils/dom.js',
    'renderer/utils/sort.js',
    'renderer/services/storageClient.js',
    'renderer/services/exportService.js',
    'renderer/services/backupService.js',
    'renderer/app.js',
    'renderer/sidebar.js',
    'renderer/editor.js',
    'renderer/search.js',
    'renderer/diagram.js',
    'renderer/outline.js',
    'renderer/sticky-notes.js',
    'renderer/workspace.js',
  ];

  const dynamicIds = new Set([
    'move-folder-dialog', 'import-backup-dialog', 'app-toast', 'sticky-undo-toast',
    'mfd-select', 'mfd-new-input', 'mfd-new-btn', 'mfd-cancel', 'mfd-confirm',
    'import-btn-cancel', 'import-btn-merge', 'import-btn-replace', 'btn-sticky-empty-new',
    'passcode-prompt-dialog',
  ]);

  const idRegex = /getElementById\(['"]([^'"]+)['"]\)/g;
  for (const rel of jsFiles) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    let m;
    while ((m = idRegex.exec(src)) !== null) {
      const id = m[1];
      if (dynamicIds.has(id)) continue;
      assert.ok(
        html.includes(`id="${id}"`) || html.includes(`id='${id}'`),
        `Missing #${id} in renderer/index.html (referenced in ${rel})`
      );
    }
  }
});

test('All CSS variables are defined, offline font only, and print stylesheet exists', () => {
  const cssFiles = ['main.css', 'titlebar.css', 'sidebar.css', 'editor.css', 'diagram.css', 'sticky-notes.css', 'workspace.css'];
  const allCss = cssFiles.map(f => fs.readFileSync(path.join(root, 'renderer/styles', f), 'utf8')).join('\n');

  assert.equal(allCss.includes('https://fonts.googleapis.com'), false);
  assert.ok(allCss.includes('@media print'));

  const definedVars = new Set();
  const defRegex = /(--[a-zA-Z0-9-]+)\s*:/g;
  let dm;
  while ((dm = defRegex.exec(allCss)) !== null) definedVars.add(dm[1]);

  const useRegex = /var\((--[a-zA-Z0-9-]+)\)/g;
  let um;
  while ((um = useRegex.exec(allCss)) !== null) {
    assert.ok(definedVars.has(um[1]), `Undefined CSS variable ${um[1]}`);
  }
});

test('All data-lucide icons exist in bundled renderer/libs/lucide.min.js', () => {
  const html = fs.readFileSync(path.join(root, 'renderer/index.html'), 'utf8');
  const lucide = fs.readFileSync(path.join(root, 'renderer/libs/lucide.min.js'), 'utf8');
  const sources = [
    html,
    fs.readFileSync(path.join(root, 'renderer/sidebar.js'), 'utf8'),
    fs.readFileSync(path.join(root, 'renderer/editor.js'), 'utf8'),
    fs.readFileSync(path.join(root, 'renderer/sticky-notes.js'), 'utf8'),
    fs.readFileSync(path.join(root, 'renderer/workspace.js'), 'utf8'),
  ];

  const iconRegex = /data-lucide="([a-z0-9-]+)"/g;
  for (const src of sources) {
    let m;
    while ((m = iconRegex.exec(src)) !== null) {
      const iconName = m[1];
      const pascal = iconName.split('-').map(p => p.charAt(0).toUpperCase() + p.slice(1)).join('');
      assert.ok(lucide.includes(pascal), `Icon "${iconName}" (${pascal}) missing from lucide.min.js`);
    }
  }
});
