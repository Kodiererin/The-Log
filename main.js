const { app, BrowserWindow, dialog } = require('electron');
const path = require('path');
const installRecoveryService = require('./main/services/installRecoveryService');
const { registerIpcHandlers } = require('./main/ipc/registerHandlers');

// ─── Startup Performance Flags ────────────────────────────────────────────────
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

let mainWindow = null;
let isForceClosing = false;
let isStartupHealthy = false;
let isHandlingStartupCrash = false;

const recoveryPaths = installRecoveryService.getDefaultPaths(app);
const startupPlan = installRecoveryService.prepareStartup({
  ...recoveryPaths,
  currentVersion: app.getVersion(),
});

function handleStartupFailure(reason) {
  if (isStartupHealthy || isHandlingStartupCrash) return;
  isHandlingStartupCrash = true;

  const { canRollback } = installRecoveryService.recordStartupCrash({
    userDataDir: recoveryPaths.userDataDir,
    installGuardDir: recoveryPaths.installGuardDir,
    reason,
  });

  if (canRollback) {
    try {
      const res = installRecoveryService.executeRollback({
        ...recoveryPaths,
        currentVersion: app.getVersion(),
      });
      if (res && res.ok) {
        try {
          dialog.showMessageBoxSync({
            type: 'warning',
            title: 'The Logs — Restoring Previous Version',
            message: `The Logs v${app.getVersion()} encountered a startup error after installation.`,
            detail: `Restoring your previous working version (${res.previousVersion}). All of your notes and data have been preserved safely.`,
            buttons: ['OK'],
          });
        } catch (_) {}
        app.exit(0);
        return;
      }
    } catch (_) {}
  }
}

process.on('uncaughtException', (err) => {
  if (!isStartupHealthy) {
    handleStartupFailure(err && err.stack ? err.stack : String(err));
  }
});

process.on('unhandledRejection', (reason) => {
  if (!isStartupHealthy && startupPlan && startupPlan.state && startupPlan.state.upgradePending) {
    handleStartupFailure(reason && reason.stack ? reason.stack : String(reason));
  }
});

function createWindow() {
  isForceClosing = false;
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 800,
    minHeight: 600,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#0c0d10',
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

  mainWindow.webContents.on('render-process-gone', (_, details) => {
    if (!isStartupHealthy && details && details.reason !== 'clean-exit') {
      handleStartupFailure(`Renderer crashed during startup: ${details.reason}`);
    }
  });

  mainWindow.webContents.on('did-fail-load', (_, errorCode, errorDescription) => {
    if (!isStartupHealthy) {
      handleStartupFailure(`Failed to load UI (${errorCode}): ${errorDescription}`);
    }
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

registerIpcHandlers(
  () => mainWindow,
  () => {
    isForceClosing = true;
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
  },
  () => {
    isStartupHealthy = true;
  }
);

app.whenReady().then(() => {
  if (startupPlan.action === 'rollback-required') {
    const rb = startupPlan.rollbackInfo || {};
    const res = installRecoveryService.executeRollback({
      ...recoveryPaths,
      currentVersion: app.getVersion(),
    });
    if (res && res.ok) {
      try {
        dialog.showMessageBoxSync({
          type: 'warning',
          title: 'The Logs — Automatic Version Rollback',
          message: `The Logs v${app.getVersion()} crashed repeatedly after installation.`,
          detail: `Rolling back to ${rb.previousVersion || 'the previous version'} and restoring your backed-up data so nothing is lost.`,
          buttons: ['OK'],
        });
      } catch (_) {}
      app.exit(0);
      return;
    }
  }

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
