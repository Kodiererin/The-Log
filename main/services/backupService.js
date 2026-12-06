const path = require('path');
const fs = require('fs');

async function exportBackup(dialog, mainWindow, backupData) {
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Export Offline Backup',
    defaultPath: `The-Logs-Backup-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: 'JSON Backup (*.json)', extensions: ['json'] }],
  });

  if (canceled || !filePath) return false;
  fs.writeFileSync(filePath, JSON.stringify(backupData, null, 2), 'utf-8');
  return true;
}

async function importBackup(dialog, mainWindow) {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Import Offline Backup',
    properties: ['openFile'],
    filters: [{ name: 'JSON Backup (*.json)', extensions: ['json'] }],
  });

  if (canceled || !filePaths || filePaths.length === 0) return null;
  try {
    const raw = fs.readFileSync(filePaths[0], 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    throw new Error('Could not read or parse backup file: ' + err.message);
  }
}

async function chooseBackupDir(dialog, mainWindow) {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Auto-Backup Folder',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (canceled || !filePaths || filePaths.length === 0) return null;
  return filePaths[0];
}

function writeRollingBackup({ dir, data, maxKeep = 7 }) {
  if (!dir) return false;
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10);
  const filePath = path.join(dir, `The-Logs-AutoBackup-${stamp}.json`);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');

  const files = fs.readdirSync(dir)
    .filter(f => /^The-Logs-AutoBackup-\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .sort()
    .reverse();

  files.slice(maxKeep).forEach(oldFile => {
    try { fs.unlinkSync(path.join(dir, oldFile)); } catch (_) {}
  });
  return { ok: true, filePath };
}

module.exports = {
  exportBackup,
  importBackup,
  chooseBackupDir,
  writeRollingBackup,
};
