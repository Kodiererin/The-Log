const path = require('path');
const fs = require('fs');
const { sanitizeFilename } = require('../utils/crypto');

async function exportMarkdown(dialog, mainWindow, { content, defaultTitle }) {
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Export as Markdown',
    defaultPath: `${sanitizeFilename(defaultTitle, 'Untitled')}.md`,
    filters: [{ name: 'Markdown (*.md)', extensions: ['md'] }],
  });
  if (canceled || !filePath) return false;
  fs.writeFileSync(filePath, content, 'utf-8');
  return true;
}

async function importMarkdown(dialog, mainWindow) {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Import Markdown',
    properties: ['openFile'],
    filters: [{ name: 'Markdown (*.md)', extensions: ['md'] }],
  });

  if (canceled || !filePaths || filePaths.length === 0) return null;
  try {
    const raw = fs.readFileSync(filePaths[0], 'utf-8');
    const title = path.parse(filePaths[0]).name;
    return { title, content: raw };
  } catch (err) {
    throw new Error('Could not read Markdown file: ' + err.message);
  }
}

async function exportPdf(dialog, mainWindow, { defaultTitle }) {
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Export to PDF',
    defaultPath: `${sanitizeFilename(defaultTitle, 'Untitled')}.pdf`,
    filters: [{ name: 'PDF Document (*.pdf)', extensions: ['pdf'] }],
  });
  if (canceled || !filePath) return false;

  try {
    const pdfBuffer = await mainWindow.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { marginType: 'default' },
    });
    fs.writeFileSync(filePath, pdfBuffer);
    return true;
  } catch (e) {
    throw new Error('Could not generate PDF: ' + e.message);
  }
}

async function exportFolderMarkdown(dialog, mainWindow, { folderName, pages }) {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: `Export "${folderName}" Markdown Folder`,
    properties: ['openDirectory', 'createDirectory'],
  });
  if (canceled || !filePaths || filePaths.length === 0) return false;

  const safeFolder = sanitizeFilename(folderName, 'Notebook');
  const targetDir = path.join(filePaths[0], safeFolder);
  fs.mkdirSync(targetDir, { recursive: true });

  const usedNames = new Set();
  (pages || []).forEach((p, idx) => {
    const base = sanitizeFilename(p.title, `Untitled_${idx + 1}`);
    let candidate = base;
    let n = 2;
    while (usedNames.has(candidate.toLowerCase())) {
      candidate = `${base}_${n++}`;
    }
    usedNames.add(candidate.toLowerCase());
    fs.writeFileSync(path.join(targetDir, `${candidate}.md`), p.contentMd || '', 'utf-8');
  });
  return { ok: true, count: (pages || []).length, dir: targetDir };
}

async function exportFolderPdf(dialog, BrowserWindow, mainWindow, { folderName, htmlDocument }) {
  const safeFolder = sanitizeFilename(folderName, 'Notebook');
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: `Export "${folderName}" to PDF`,
    defaultPath: `${safeFolder}.pdf`,
    filters: [{ name: 'PDF Document (*.pdf)', extensions: ['pdf'] }],
  });
  if (canceled || !filePath) return false;

  const printWin = new BrowserWindow({
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  try {
    await printWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(htmlDocument));
    const pdfBuffer = await printWin.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { marginType: 'default' },
    });
    fs.writeFileSync(filePath, pdfBuffer);
    return { ok: true, filePath };
  } finally {
    if (!printWin.isDestroyed()) printWin.destroy();
  }
}

module.exports = {
  exportMarkdown,
  importMarkdown,
  exportPdf,
  exportFolderMarkdown,
  exportFolderPdf,
};
