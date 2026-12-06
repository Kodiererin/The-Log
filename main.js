const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const Store = require('electron-store');

// ─── Startup Performance Flags ────────────────────────────────────────────────
// Must be set before app is ready
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=512');

// Prevent multiple instances (avoids double-click slowness on EXE)
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
  process.exit(0);
}

const store = new Store();

let mainWindow;
let isForceClosing = false;

function createWindow() {
  isForceClosing = false;
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 800,
    minHeight: 600,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#0f0f0f',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      spellcheck: false,
    },
    show: false,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    paintWhenInitiallyHidden: true,
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.on('maximize', () => {
    mainWindow.webContents.send('window-state-changed', 'maximized');
  });

  mainWindow.on('unmaximize', () => {
    mainWindow.webContents.send('window-state-changed', 'normal');
  });

  mainWindow.on('close', (e) => {
    if (!isForceClosing && mainWindow && !mainWindow.isDestroyed()) {
      e.preventDefault();
      mainWindow.webContents.send('app-before-close');
      setTimeout(() => {
        if (!isForceClosing) {
          isForceClosing = true;
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
        }
      }, 600);
    }
  });
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ─── IPC: Window Controls ──────────────────────────────────────────────────
ipcMain.on('window-minimize', () => mainWindow.minimize());
ipcMain.on('window-maximize', () => {
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.on('window-close', () => mainWindow.close());
ipcMain.on('app-ready-to-close', () => {
  isForceClosing = true;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
});

// ─── IPC: Pages Storage ────────────────────────────────────────────────────
ipcMain.handle('get-pages', () => store.get('pages', []));
ipcMain.handle('save-pages', (_, pages) => { store.set('pages', pages); return true; });

// ─── IPC: Trash Storage ────────────────────────────────────────────────────
ipcMain.handle('get-trash', () => store.get('trash', []));
ipcMain.handle('save-trash', (_, trash) => { store.set('trash', trash); return true; });

// ─── IPC: Folders Storage ─────────────────────────────────────────────────
ipcMain.handle('get-folders', () => store.get('folders', []));
ipcMain.handle('save-folders', (_, folders) => { store.set('folders', folders); return true; });

// ─── IPC: Sticky Notes Storage ────────────────────────────────────────────
ipcMain.handle('get-sticky-notes', () => store.get('stickyNotes', []));
ipcMain.handle('save-sticky-notes', (_, notes) => { store.set('stickyNotes', notes); return true; });

// ─── IPC: Settings Storage ─────────────────────────────────────────────────
ipcMain.handle('get-settings', () => store.get('settings', { theme: 'dark', sidebarWidth: 260 }));
ipcMain.handle('save-settings', (_, settings) => { store.set('settings', settings); return true; });

// ─── IPC: Offline Backup Export & Import ──────────────────────────────────
ipcMain.handle('export-backup', async (_, backupData) => {
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Export Offline Backup',
    defaultPath: `The-Logs-Backup-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: 'JSON Backup (*.json)', extensions: ['json'] }],
  });

  if (canceled || !filePath) return false;
  fs.writeFileSync(filePath, JSON.stringify(backupData, null, 2), 'utf-8');
  return true;
});

ipcMain.handle('import-backup', async () => {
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
});

ipcMain.handle('export-markdown', async (event, { content, defaultTitle }) => {
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Export as Markdown',
    defaultPath: `${defaultTitle || 'Untitled'}.md`,
    filters: [{ name: 'Markdown (*.md)', extensions: ['md'] }],
  });
  if (canceled || !filePath) return false;
  fs.writeFileSync(filePath, content, 'utf-8');
  return true;
});

ipcMain.handle('export-pdf', async (event, { defaultTitle }) => {
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Export to PDF',
    defaultPath: `${defaultTitle || 'Untitled'}.pdf`,
    filters: [{ name: 'PDF Document (*.pdf)', extensions: ['pdf'] }],
  });
  if (canceled || !filePath) return false;
  
  try {
    const pdfBuffer = await mainWindow.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { marginType: 'default' }
    });
    fs.writeFileSync(filePath, pdfBuffer);
    return true;
  } catch (e) {
    throw new Error('Could not generate PDF: ' + e.message);
  }
});

ipcMain.handle('import-markdown', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Import Markdown',
    properties: ['openFile'],
    filters: [{ name: 'Markdown (*.md)', extensions: ['md'] }],
  });

  if (canceled || !filePaths || filePaths.length === 0) return null;
  try {
    const raw = fs.readFileSync(filePaths[0], 'utf-8');
    const path = require('path');
    const title = path.parse(filePaths[0]).name;
    return { title, content: raw };
  } catch (err) {
    throw new Error('Could not read Markdown file: ' + err.message);
  }
});
