const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const MAX_BOOT_ATTEMPTS = 2;
const MAX_VERSION_BACKUPS = 5;

function stripBom(str) {
  if (typeof str !== 'string') return '';
  return str.charCodeAt(0) === 0xFEFF ? str.slice(1) : str;
}

function readValidJson(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) {
      return { ok: false, error: 'missing' };
    }
    const raw = stripBom(fs.readFileSync(filePath, 'utf8')).trim();
    if (!raw) {
      return { ok: false, error: 'empty' };
    }
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { ok: false, error: 'invalid-root' };
    }
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function hasWorkspaceData(data) {
  if (!data || typeof data !== 'object') return false;
  if (Array.isArray(data.pages) && data.pages.length > 0) return true;
  if (Array.isArray(data.folders) && data.folders.length > 0) return true;
  if (Array.isArray(data.stickyNotes) && data.stickyNotes.length > 0) return true;
  if (Array.isArray(data.customTemplates) && data.customTemplates.length > 0) return true;
  if (Array.isArray(data.trash) && data.trash.length > 0) return true;
  if (data.snapshots && typeof data.snapshots === 'object' && Object.keys(data.snapshots).length > 0) return true;
  if (data.vaultLock && data.vaultLock.enabled) return true;
  return false;
}

function copyDirRecursiveSync(src, dest, { overwrite = true } = {}) {
  if (!src || !fs.existsSync(src)) return 0;
  let copied = 0;
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copied += copyDirRecursiveSync(srcPath, destPath, { overwrite });
    } else if (entry.isFile()) {
      if (overwrite || !fs.existsSync(destPath)) {
        fs.copyFileSync(srcPath, destPath);
        copied += 1;
      }
    }
  }
  return copied;
}

function parseKeyValueMeta(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null;
    const raw = stripBom(fs.readFileSync(filePath, 'utf8'));
    const result = {};
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith(';')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim();
      if (key) result[key] = val;
    }
    return Object.keys(result).length > 0 ? result : null;
  } catch (_) {
    return null;
  }
}

function sanitizeLabel(label) {
  return String(label || 'snapshot').replace(/[^a-zA-Z0-9._-]+/g, '_');
}

function writeJsonAtomicSync(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function updateGoodConfigMirror(userDataDir) {
  const configPath = path.join(userDataDir, 'config.json');
  const parsed = readValidJson(configPath);
  if (!parsed.ok) return false;
  const goodPath = path.join(userDataDir, 'config.json.good');
  const existingGood = readValidJson(goodPath);
  // Never overwrite a non-empty good mirror with an empty config
  if (existingGood.ok && hasWorkspaceData(existingGood.data) && !hasWorkspaceData(parsed.data)) {
    return false;
  }
  try {
    fs.copyFileSync(configPath, goodPath);
    return true;
  } catch (_) {
    return false;
  }
}

function backupUserDataSync({ userDataDir, backupRootDir, label = 'pre-upgrade', version = 'unknown', reason = 'version-guard', maxKeep = MAX_VERSION_BACKUPS }) {
  if (!userDataDir || !backupRootDir) return { ok: false, reason: 'missing-paths' };
  const configPath = path.join(userDataDir, 'config.json');
  const parsed = readValidJson(configPath);
  if (!parsed.ok) {
    return { ok: false, reason: `config-${parsed.error}` };
  }

  fs.mkdirSync(backupRootDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const folderName = `${sanitizeLabel(label)}-${stamp}`;
  const destDir = path.join(backupRootDir, folderName);
  fs.mkdirSync(destDir, { recursive: true });

  fs.copyFileSync(configPath, path.join(destDir, 'config.json'));

  const attachSrc = path.join(userDataDir, 'attachments');
  const attachmentCount = copyDirRecursiveSync(attachSrc, path.join(destDir, 'attachments'), { overwrite: true });

  writeJsonAtomicSync(path.join(destDir, 'backup-meta.json'), {
    version,
    reason,
    createdAt: new Date().toISOString(),
    hasWorkspaceData: hasWorkspaceData(parsed.data),
    attachmentCount,
  });

  updateGoodConfigMirror(userDataDir);

  // Prune old backups beyond maxKeep
  try {
    const dirs = fs.readdirSync(backupRootDir, { withFileTypes: true })
      .filter(d => d.isDirectory() && /^(pre-upgrade|pre-install|auto-snapshot|recovery)-/.test(d.name))
      .map(d => {
        const full = path.join(backupRootDir, d.name);
        let mtime = 0;
        try { mtime = fs.statSync(full).mtimeMs; } catch (_) {}
        return { name: d.name, full, mtime };
      })
      .sort((a, b) => b.mtime - a.mtime);

    for (const old of dirs.slice(maxKeep)) {
      try { fs.rmSync(old.full, { recursive: true, force: true }); } catch (_) {}
    }
  } catch (_) {}

  return { ok: true, backupDir: destDir, attachmentCount };
}

function collectBackupCandidates({ userDataDir, installGuardDir, legacyUserDataDirs = [] }) {
  const candidates = [];
  const pushCandidate = (configPath, label, attachmentsDir = null) => {
    if (!configPath) return;
    const parsed = readValidJson(configPath);
    if (!parsed.ok) return;
    candidates.push({
      configPath,
      attachmentsDir: attachmentsDir || path.join(path.dirname(configPath), 'attachments'),
      label,
      data: parsed.data,
      hasData: hasWorkspaceData(parsed.data),
    });
  };

  if (installGuardDir) {
    const guardData = path.join(installGuardDir, 'data-backup');
    pushCandidate(path.join(guardData, 'cairn', 'config.json'), 'installer-backup', path.join(guardData, 'cairn', 'attachments'));
    pushCandidate(path.join(guardData, 'Cairn', 'config.json'), 'installer-backup-product', path.join(guardData, 'Cairn', 'attachments'));
    pushCandidate(path.join(guardData, 'the-logs', 'config.json'), 'installer-backup-legacy', path.join(guardData, 'the-logs', 'attachments'));
    pushCandidate(path.join(guardData, 'The Logs', 'config.json'), 'installer-backup-legacy-product', path.join(guardData, 'The Logs', 'attachments'));
    pushCandidate(path.join(guardData, 'config.json'), 'installer-backup-root', path.join(guardData, 'attachments'));
  }

  if (userDataDir) {
    pushCandidate(path.join(userDataDir, 'config.json.good'), 'known-good-mirror', path.join(userDataDir, 'attachments'));
    pushCandidate(path.join(userDataDir, 'config.json.bak'), 'store-bak', path.join(userDataDir, 'attachments'));

    const backupsDir = path.join(userDataDir, 'backups');
    if (fs.existsSync(backupsDir)) {
      try {
        const dirs = fs.readdirSync(backupsDir, { withFileTypes: true })
          .filter(d => d.isDirectory())
          .map(d => {
            const full = path.join(backupsDir, d.name);
            let mtime = 0;
            try { mtime = fs.statSync(full).mtimeMs; } catch (_) {}
            return { name: d.name, full, mtime };
          })
          .sort((a, b) => b.mtime - a.mtime);

        for (const d of dirs) {
          pushCandidate(path.join(d.full, 'config.json'), `snapshot:${d.name}`, path.join(d.full, 'attachments'));
        }
      } catch (_) {}
    }
  }

  for (const legacyDir of legacyUserDataDirs) {
    if (legacyDir && legacyDir !== userDataDir) {
      pushCandidate(path.join(legacyDir, 'config.json'), `legacy:${path.basename(legacyDir)}`, path.join(legacyDir, 'attachments'));
    }
  }

  // Prefer backups that actually contain workspace data first, keeping priority order within each tier
  const withData = candidates.filter(c => c.hasData);
  return withData.length > 0 ? withData[0] : (candidates[0] || null);
}

function restoreFromCandidate(userDataDir, candidate) {
  if (!candidate) return false;
  fs.mkdirSync(userDataDir, { recursive: true });
  const targetConfig = path.join(userDataDir, 'config.json');
  fs.copyFileSync(candidate.configPath, targetConfig);
  if (candidate.attachmentsDir && fs.existsSync(candidate.attachmentsDir)) {
    copyDirRecursiveSync(candidate.attachmentsDir, path.join(userDataDir, 'attachments'), { overwrite: false });
  }
  updateGoodConfigMirror(userDataDir);
  return true;
}

function ensureValidUserData({ userDataDir, installGuardDir = null, legacyUserDataDirs = [] }) {
  fs.mkdirSync(userDataDir, { recursive: true });
  const configPath = path.join(userDataDir, 'config.json');

  if (!fs.existsSync(configPath)) {
    const best = collectBackupCandidates({ userDataDir, installGuardDir, legacyUserDataDirs });
    if (best && restoreFromCandidate(userDataDir, best)) {
      return { restored: true, reason: 'restored-missing-config', source: best.label };
    }
    return { restored: false, reason: 'fresh-install' };
  }

  const parsed = readValidJson(configPath);
  if (!parsed.ok) {
    // Preserve corrupt file for forensics before replacing
    const corruptName = `config.corrupt.${Date.now()}.json`;
    try {
      fs.copyFileSync(configPath, path.join(userDataDir, corruptName));
    } catch (_) {}

    const best = collectBackupCandidates({ userDataDir, installGuardDir, legacyUserDataDirs });
    if (best && restoreFromCandidate(userDataDir, best)) {
      return { restored: true, reason: 'recovered-corrupt-config', source: best.label, corruptCopy: corruptName };
    }

    fs.writeFileSync(configPath, '{}', 'utf8');
    return { restored: true, reason: 'reset-unrecoverable-config', source: 'empty-fallback', corruptCopy: corruptName };
  }

  // Valid config, but empty workspace after install/upgrade when old backup exists with real data
  if (!hasWorkspaceData(parsed.data)) {
    const best = collectBackupCandidates({ userDataDir, installGuardDir, legacyUserDataDirs });
    if (best && best.hasData && restoreFromCandidate(userDataDir, best)) {
      return { restored: true, reason: 'restored-old-data', source: best.label };
    }
  } else {
    // Also ensure any missing attachments from installer backup are restored
    if (installGuardDir) {
      ['cairn', 'the-logs'].forEach((pkgName) => {
        const guardAttach = path.join(installGuardDir, 'data-backup', pkgName, 'attachments');
        if (fs.existsSync(guardAttach)) {
          copyDirRecursiveSync(guardAttach, path.join(userDataDir, 'attachments'), { overwrite: false });
        }
      });
    }
    updateGoodConfigMirror(userDataDir);
  }

  return { restored: false, reason: 'ok' };
}

function getDefaultInstallStatePath(userDataDir) {
  return path.join(userDataDir, 'install-state.json');
}

function readInstallState(userDataDir) {
  const statePath = getDefaultInstallStatePath(userDataDir);
  const parsed = readValidJson(statePath);
  if (parsed.ok) return parsed.data;
  return {
    lastHealthyVersion: null,
    lastStartedVersion: null,
    bootAttempts: 0,
    upgradePending: false,
    previousVersion: null,
    previousInstDir: null,
    rollbackDir: null,
    lastProcessedInstallId: null,
    rolledBackFrom: null,
    lastCrashReason: null,
    pendingNotice: null,
  };
}

function saveInstallState(userDataDir, state) {
  writeJsonAtomicSync(getDefaultInstallStatePath(userDataDir), state);
}

function hasRollbackBinary(rollbackDir) {
  if (!rollbackDir || !fs.existsSync(rollbackDir)) return false;
  return fs.existsSync(path.join(rollbackDir, 'Cairn.exe')) || fs.existsSync(path.join(rollbackDir, 'The Logs.exe'));
}

function prepareStartup({
  userDataDir,
  installGuardDir = null,
  currentVersion = '1.0.0',
  legacyUserDataDirs = [],
  maxBootAttempts = MAX_BOOT_ATTEMPTS,
}) {
  fs.mkdirSync(userDataDir, { recursive: true });
  const backupsDir = path.join(userDataDir, 'backups');
  const state = readInstallState(userDataDir);
  const guardMeta = installGuardDir
    ? parseKeyValueMeta(path.join(installGuardDir, 'install-guard.meta'))
    : null;

  // Detect NSIS install/upgrade event
  const installId = guardMeta ? (guardMeta.installId || guardMeta.installedAt || '') : '';
  const isNewNsisInstall = Boolean(guardMeta && installId && installId !== state.lastProcessedInstallId);
  const isVersionChanged = Boolean(state.lastHealthyVersion && state.lastHealthyVersion !== currentVersion);

  if (isNewNsisInstall) {
    state.lastProcessedInstallId = installId;
    state.upgradePending = true;
    state.bootAttempts = 0;
    state.previousVersion = guardMeta.previousVersion || state.lastHealthyVersion || null;
    state.previousInstDir = guardMeta.previousInstDir || state.previousInstDir || null;
    state.rollbackDir = guardMeta.rollbackDir || (installGuardDir ? path.join(installGuardDir, 'previous-app') : null);
    state.rolledBackFrom = null;
  } else if (isVersionChanged && !state.upgradePending) {
    state.upgradePending = true;
    state.bootAttempts = 0;
    state.previousVersion = state.lastHealthyVersion;
  }

  // Ensure a pre-upgrade backup exists before any writes happen on a new version
  if (state.upgradePending && state.lastDataBackupForVersion !== currentVersion) {
    const backupRes = backupUserDataSync({
      userDataDir,
      backupRootDir: backupsDir,
      label: `pre-upgrade-${state.previousVersion || 'prev'}`,
      version: state.previousVersion || currentVersion,
      reason: 'startup-upgrade-guard',
    });
    if (backupRes.ok) {
      state.lastDataBackupForVersion = currentVersion;
    }
  }

  // Validate and restore user data BEFORE electron-store loads config.json
  const dataCheck = ensureValidUserData({ userDataDir, installGuardDir, legacyUserDataDirs });

  if (dataCheck.restored) {
    state.pendingNotice = {
      type: 'data-restored',
      reason: dataCheck.reason,
      source: dataCheck.source,
      version: currentVersion,
    };
  } else if (isNewNsisInstall || isVersionChanged) {
    const cfg = readValidJson(path.join(userDataDir, 'config.json'));
    if (cfg.ok && hasWorkspaceData(cfg.data)) {
      state.pendingNotice = {
        type: 'upgrade-data-preserved',
        fromVersion: state.previousVersion,
        version: currentVersion,
      };
    }
  }

  // Check if newly installed version crashed repeatedly on startup
  const effectiveRollbackDir = state.rollbackDir || (installGuardDir ? path.join(installGuardDir, 'previous-app') : null);
  const canRollback = Boolean(
    state.upgradePending &&
    state.bootAttempts >= maxBootAttempts &&
    state.previousInstDir &&
    hasRollbackBinary(effectiveRollbackDir)
  );

  if (state.upgradePending && state.bootAttempts >= maxBootAttempts) {
    if (canRollback) {
      saveInstallState(userDataDir, state);
      return {
        action: 'rollback-required',
        state,
        dataCheck,
        rollbackInfo: {
          currentVersion,
          previousVersion: state.previousVersion || 'previous version',
          previousInstDir: state.previousInstDir,
          rollbackDir: effectiveRollbackDir,
          lastCrashReason: state.lastCrashReason || 'Repeated startup crash detected',
        },
      };
    }

    // No binary rollback available (e.g. dev/portable): recover data safely & enter safe mode
    const best = collectBackupCandidates({ userDataDir, installGuardDir, legacyUserDataDirs });
    if (best) restoreFromCandidate(userDataDir, best);
    state.bootAttempts = 0;
    state.upgradePending = false;
    state.pendingNotice = {
      type: 'safe-mode-recovery',
      version: currentVersion,
      lastCrashReason: state.lastCrashReason || 'Startup crash detected',
    };
    saveInstallState(userDataDir, state);
    return { action: 'safe-mode', state, dataCheck };
  }

  if (state.upgradePending) {
    state.bootAttempts = (state.bootAttempts || 0) + 1;
  }
  state.lastStartedVersion = currentVersion;
  saveInstallState(userDataDir, state);

  return {
    action: 'continue',
    state,
    dataCheck,
    canRollbackOnCrash: Boolean(state.upgradePending && state.previousInstDir && hasRollbackBinary(effectiveRollbackDir)),
  };
}

function markStartupHealthy({ userDataDir, currentVersion = '1.0.0' }) {
  const state = readInstallState(userDataDir);
  state.bootAttempts = 0;
  state.upgradePending = false;
  state.lastHealthyVersion = currentVersion;
  state.lastHealthyAt = new Date().toISOString();
  state.lastCrashReason = null;
  updateGoodConfigMirror(userDataDir);
  saveInstallState(userDataDir, state);
  return state;
}

function consumeRecoveryNotice({ userDataDir }) {
  const state = readInstallState(userDataDir);
  const notice = state.pendingNotice || null;
  if (notice) {
    state.pendingNotice = null;
    saveInstallState(userDataDir, state);
  }
  return {
    notice,
    lastHealthyVersion: state.lastHealthyVersion,
    rolledBackFrom: state.rolledBackFrom,
  };
}

function recordStartupCrash({ userDataDir, installGuardDir = null, reason = 'Unknown startup crash' }) {
  const state = readInstallState(userDataDir);
  state.lastCrashReason = String(reason).slice(0, 500);
  state.lastCrashAt = new Date().toISOString();
  saveInstallState(userDataDir, state);

  const effectiveRollbackDir = state.rollbackDir || (installGuardDir ? path.join(installGuardDir, 'previous-app') : null);
  const canRollback = Boolean(
    state.upgradePending &&
    state.previousInstDir &&
    hasRollbackBinary(effectiveRollbackDir)
  );
  return { state, canRollback };
}

function escapePowerShellSingleQuote(str) {
  return String(str || '').replace(/'/g, "''");
}

function buildRollbackScriptContent({ pid, rollbackDir, targetDir, userDataDir, installGuardDir, currentVersion, previousVersion }) {
  const exeName = fs.existsSync(path.join(rollbackDir, 'Cairn.exe')) ? 'Cairn.exe' : 'The Logs.exe';
  const exePath = path.join(targetDir, exeName);
  const cairnDataBackup = path.join(installGuardDir, 'data-backup', 'cairn');
  const dataBackupDir = fs.existsSync(cairnDataBackup)
    ? cairnDataBackup
    : path.join(installGuardDir, 'data-backup', 'the-logs');
  return [
    '$ErrorActionPreference = "SilentlyContinue"',
    `$targetPid = ${Number(pid) || 0}`,
    'if ($targetPid -gt 0) {',
    '  for ($i = 0; $i -lt 40; $i++) {',
    '    if (-not (Get-Process -Id $targetPid -ErrorAction SilentlyContinue)) { break }',
    '    Start-Sleep -Milliseconds 250',
    '  }',
    '}',
    `$rollbackDir = '${escapePowerShellSingleQuote(rollbackDir)}'`,
    `$targetDir = '${escapePowerShellSingleQuote(targetDir)}'`,
    `$dataBackupDir = '${escapePowerShellSingleQuote(dataBackupDir)}'`,
    `$userDataDir = '${escapePowerShellSingleQuote(userDataDir)}'`,
    `$exePath = '${escapePowerShellSingleQuote(exePath)}'`,
    'if (Test-Path $dataBackupDir) {',
    '  New-Item -ItemType Directory -Force -Path $userDataDir | Out-Null',
    '  Copy-Item -Path (Join-Path $dataBackupDir "*") -Destination $userDataDir -Recurse -Force',
    '}',
    `if (Test-Path (Join-Path $rollbackDir "${exeName}")) {`,
    '  New-Item -ItemType Directory -Force -Path $targetDir | Out-Null',
    '  $ok = $false',
    '  for ($try = 0; $try -lt 5; $try++) {',
    '    try {',
    '      Get-ChildItem -Path $targetDir -Force -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force -ErrorAction Stop',
    '      Copy-Item -Path (Join-Path $rollbackDir "*") -Destination $targetDir -Recurse -Force -ErrorAction Stop',
    '      $ok = $true',
    '      break',
    '    } catch {',
    '      Start-Sleep -Milliseconds 500',
    '    }',
    '  }',
    '  if (-not $ok) {',
    '    # Fallback via elevated robocopy/xcopy if installed in Program Files',
    '    $cmd = "robocopy `"$rollbackDir`" `"$targetDir`" /MIR /R:3 /W:1"',
    '    Start-Process -FilePath "cmd.exe" -ArgumentList "/c $cmd" -Verb RunAs -Wait',
    '  }',
    '}',
    'if (Test-Path $exePath) {',
    '  Start-Process -FilePath $exePath',
    '}',
  ].join('\r\n');
}

function executeRollback({
  userDataDir,
  installGuardDir,
  currentVersion,
  legacyUserDataDirs = [],
  spawnImpl = spawn,
  pid = process.pid,
}) {
  const state = readInstallState(userDataDir);
  const rollbackDir = state.rollbackDir || (installGuardDir ? path.join(installGuardDir, 'previous-app') : null);
  const targetDir = state.previousInstDir;

  if (!targetDir || !hasRollbackBinary(rollbackDir)) {
    return { ok: false, reason: 'no-rollback-snapshot' };
  }

  // Ensure user data is intact before swapping binaries
  const best = collectBackupCandidates({ userDataDir, installGuardDir, legacyUserDataDirs });
  if (best) {
    restoreFromCandidate(userDataDir, best);
  }

  const previousVersion = state.previousVersion || 'previous version';
  state.upgradePending = false;
  state.bootAttempts = 0;
  state.rolledBackFrom = currentVersion;
  state.pendingNotice = {
    type: 'rolled-back',
    fromVersion: currentVersion,
    toVersion: previousVersion,
  };
  saveInstallState(userDataDir, state);

  const scriptPath = path.join(installGuardDir, 'perform-rollback.ps1');
  fs.mkdirSync(installGuardDir, { recursive: true });
  const scriptContent = buildRollbackScriptContent({
    pid,
    rollbackDir,
    targetDir,
    userDataDir,
    installGuardDir,
    currentVersion,
    previousVersion,
  });
  fs.writeFileSync(scriptPath, scriptContent, 'utf8');

  const child = spawnImpl(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath],
    {
      detached: true,
      stdio: 'ignore',
    }
  );
  if (child && typeof child.unref === 'function') {
    child.unref();
  }

  return { ok: true, previousVersion, targetDir, scriptPath };
}

function getDefaultPaths(app) {
  const userDataDir = app.getPath('userData');
  const appDataDir = app.getPath('appData');
  const localAppData = process.env.LOCALAPPDATA || path.join(appDataDir, '..', 'Local');
  const cairnGuardDir = path.join(localAppData, 'Cairn', 'install-guard');
  const legacyGuardDir = path.join(localAppData, 'The Logs', 'install-guard');
  const installGuardDir = fs.existsSync(cairnGuardDir)
    ? cairnGuardDir
    : (fs.existsSync(legacyGuardDir) ? legacyGuardDir : cairnGuardDir);
  const legacyUserDataDirs = [
    path.join(appDataDir, 'Cairn'),
    path.join(appDataDir, 'cairn'),
    path.join(appDataDir, 'The Logs'),
    path.join(appDataDir, 'the-logs'),
  ].filter(d => path.resolve(d) !== path.resolve(userDataDir));

  return { userDataDir, installGuardDir, legacyUserDataDirs };
}

module.exports = {
  MAX_BOOT_ATTEMPTS,
  readValidJson,
  hasWorkspaceData,
  copyDirRecursiveSync,
  parseKeyValueMeta,
  backupUserDataSync,
  collectBackupCandidates,
  ensureValidUserData,
  readInstallState,
  saveInstallState,
  prepareStartup,
  markStartupHealthy,
  consumeRecoveryNotice,
  recordStartupCrash,
  buildRollbackScriptContent,
  executeRollback,
  updateGoodConfigMirror,
  getDefaultPaths,
};
