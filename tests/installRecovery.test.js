const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const installRecovery = require(path.resolve(__dirname, '../main/services/installRecoveryService'));

function makeSandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'thelogs-recovery-'));
  const userDataDir = path.join(root, 'AppData', 'Roaming', 'the-logs');
  const installGuardDir = path.join(root, 'AppData', 'Local', 'The Logs', 'install-guard');
  const legacyDir = path.join(root, 'AppData', 'Roaming', 'The Logs');
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(installGuardDir, { recursive: true });
  return { root, userDataDir, installGuardDir, legacyDir };
}

test('ensureValidUserData recovers corrupt config.json from installer data backup and preserves corrupt copy', () => {
  const { root, userDataDir, installGuardDir } = makeSandbox();
  try {
    const guardBackup = path.join(installGuardDir, 'data-backup', 'the-logs');
    fs.mkdirSync(path.join(guardBackup, 'attachments'), { recursive: true });
    const oldData = { pages: [{ id: 'p1', title: 'Old Note' }], folders: [{ id: 'f1', name: 'Work' }] };
    fs.writeFileSync(path.join(guardBackup, 'config.json'), JSON.stringify(oldData), 'utf8');
    fs.writeFileSync(path.join(guardBackup, 'attachments', 'img.png'), 'pngbytes', 'utf8');

    // Simulate damaged config.json in active userData
    fs.writeFileSync(path.join(userDataDir, 'config.json'), '{ "pages": [CORRUPT', 'utf8');

    const res = installRecovery.ensureValidUserData({ userDataDir, installGuardDir });
    assert.equal(res.restored, true);
    assert.equal(res.reason, 'recovered-corrupt-config');
    assert.equal(res.source, 'installer-backup-legacy');
    assert.ok(fs.existsSync(path.join(userDataDir, res.corruptCopy)));

    const restored = JSON.parse(fs.readFileSync(path.join(userDataDir, 'config.json'), 'utf8'));
    assert.deepEqual(restored.pages, oldData.pages);
    assert.equal(fs.readFileSync(path.join(userDataDir, 'attachments', 'img.png'), 'utf8'), 'pngbytes');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('ensureValidUserData restores old data when config.json is missing or empty after reinstall', () => {
  const { root, userDataDir, installGuardDir, legacyDir } = makeSandbox();
  try {
    // Old data exists in legacy/installer backup while active config.json is empty
    fs.mkdirSync(legacyDir, { recursive: true });
    const oldData = { pages: [{ id: 'p-old', title: 'Important Log' }] };
    fs.writeFileSync(path.join(legacyDir, 'config.json'), JSON.stringify(oldData), 'utf8');
    fs.writeFileSync(path.join(userDataDir, 'config.json'), JSON.stringify({ pages: [], folders: [] }), 'utf8');

    const res = installRecovery.ensureValidUserData({
      userDataDir,
      installGuardDir,
      legacyUserDataDirs: [legacyDir],
    });

    assert.equal(res.restored, true);
    assert.equal(res.reason, 'restored-old-data');
    const restored = JSON.parse(fs.readFileSync(path.join(userDataDir, 'config.json'), 'utf8'));
    assert.equal(restored.pages[0].title, 'Important Log');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('backupUserDataSync snapshots config and attachments and prunes older snapshots beyond maxKeep', () => {
  const { root, userDataDir } = makeSandbox();
  try {
    const backupRootDir = path.join(userDataDir, 'backups');
    fs.mkdirSync(path.join(userDataDir, 'attachments'), { recursive: true });
    fs.writeFileSync(path.join(userDataDir, 'config.json'), JSON.stringify({ pages: [{ id: 'p1' }] }), 'utf8');
    fs.writeFileSync(path.join(userDataDir, 'attachments', 'pic.png'), 'abc', 'utf8');

    // Create older backup folders
    for (let i = 1; i <= 3; i++) {
      const oldDir = path.join(backupRootDir, `pre-upgrade-0.9.${i}-2026-01-0${i}`);
      fs.mkdirSync(oldDir, { recursive: true });
      fs.writeFileSync(path.join(oldDir, 'config.json'), '{}', 'utf8');
      const past = new Date(Date.now() - (10 - i) * 60000);
      fs.utimesSync(oldDir, past, past);
    }

    const res = installRecovery.backupUserDataSync({
      userDataDir,
      backupRootDir,
      label: 'pre-upgrade-1.0.0',
      version: '1.0.0',
      maxKeep: 2,
    });

    assert.equal(res.ok, true);
    assert.equal(res.attachmentCount, 1);
    const remaining = fs.readdirSync(backupRootDir);
    assert.equal(remaining.length, 2);
    assert.ok(fs.existsSync(path.join(userDataDir, 'config.json.good')));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('prepareStartup detects NSIS upgrade, preserves old data, and triggers rollback after repeated startup crashes', () => {
  const { root, userDataDir, installGuardDir } = makeSandbox();
  try {
    // Seed existing user data & healthy v1.0.0 state
    const existingData = { pages: [{ id: 'n1', title: 'My Note' }] };
    fs.writeFileSync(path.join(userDataDir, 'config.json'), JSON.stringify(existingData), 'utf8');
    installRecovery.markStartupHealthy({ userDataDir, currentVersion: '1.0.0' });

    // Simulate NSIS installer creating previous-app rollback snapshot and install-guard.meta for v1.1.0
    const prevInstDir = path.join(root, 'Programs', 'The Logs');
    const rollbackDir = path.join(installGuardDir, 'previous-app');
    fs.mkdirSync(rollbackDir, { recursive: true });
    fs.writeFileSync(path.join(rollbackDir, 'The Logs.exe'), 'old-exe-binary', 'utf8');

    const guardDataDir = path.join(installGuardDir, 'data-backup', 'the-logs');
    fs.mkdirSync(guardDataDir, { recursive: true });
    fs.writeFileSync(path.join(guardDataDir, 'config.json'), JSON.stringify(existingData), 'utf8');

    fs.writeFileSync(
      path.join(installGuardDir, 'install-guard.meta'),
      [
        'installId=1.1.0-12345',
        'previousVersion=1.0.0',
        'newVersion=1.1.0',
        `previousInstDir=${prevInstDir}`,
        `newInstDir=${prevInstDir}`,
        `rollbackDir=${rollbackDir}`,
        `dataBackupDir=${path.join(installGuardDir, 'data-backup')}`,
      ].join('\n'),
      'utf8'
    );

    // Boot attempt 1 (crashes before markStartupHealthy)
    const boot1 = installRecovery.prepareStartup({
      userDataDir,
      installGuardDir,
      currentVersion: '1.1.0',
    });
    assert.equal(boot1.action, 'continue');
    assert.equal(boot1.canRollbackOnCrash, true);
    assert.equal(boot1.state.bootAttempts, 1);

    // Boot attempt 2 (crashes again before markStartupHealthy)
    const boot2 = installRecovery.prepareStartup({
      userDataDir,
      installGuardDir,
      currentVersion: '1.1.0',
    });
    assert.equal(boot2.action, 'continue');
    assert.equal(boot2.state.bootAttempts, 2);

    // Boot attempt 3 detects crash loop and requires automatic rollback to 1.0.0
    const boot3 = installRecovery.prepareStartup({
      userDataDir,
      installGuardDir,
      currentVersion: '1.1.0',
    });
    assert.equal(boot3.action, 'rollback-required');
    assert.equal(boot3.rollbackInfo.previousVersion, '1.0.0');

    // Simulate damage to active config.json before rollback executes
    fs.writeFileSync(path.join(userDataDir, 'config.json'), 'CORRUPT', 'utf8');

    let spawnedArgs = null;
    const rbRes = installRecovery.executeRollback({
      userDataDir,
      installGuardDir,
      currentVersion: '1.1.0',
      spawnImpl: (cmd, args) => {
        spawnedArgs = { cmd, args };
        return { unref() {} };
      },
    });

    assert.equal(rbRes.ok, true);
    assert.equal(rbRes.previousVersion, '1.0.0');
    assert.ok(spawnedArgs && spawnedArgs.cmd === 'powershell.exe');
    assert.ok(fs.existsSync(rbRes.scriptPath));

    // Verify user's old data was restored immediately during rollback prep
    const restored = JSON.parse(fs.readFileSync(path.join(userDataDir, 'config.json'), 'utf8'));
    assert.deepEqual(restored.pages, existingData.pages);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('markStartupHealthy clears upgradePending and consumeRecoveryNotice surfaces one-time upgrade message', () => {
  const { root, userDataDir, installGuardDir } = makeSandbox();
  try {
    const existingData = { pages: [{ id: 'n1', title: 'Preserved Note' }] };
    fs.writeFileSync(path.join(userDataDir, 'config.json'), JSON.stringify(existingData), 'utf8');
    installRecovery.markStartupHealthy({ userDataDir, currentVersion: '1.0.0' });

    const boot = installRecovery.prepareStartup({
      userDataDir,
      installGuardDir,
      currentVersion: '1.1.0',
    });
    assert.equal(boot.action, 'continue');
    assert.equal(boot.state.upgradePending, true);

    const healthy = installRecovery.markStartupHealthy({ userDataDir, currentVersion: '1.1.0' });
    assert.equal(healthy.upgradePending, false);
    assert.equal(healthy.bootAttempts, 0);
    assert.equal(healthy.lastHealthyVersion, '1.1.0');

    const firstStatus = installRecovery.consumeRecoveryNotice({ userDataDir });
    assert.equal(firstStatus.notice.type, 'upgrade-data-preserved');
    assert.equal(firstStatus.notice.fromVersion, '1.0.0');
    assert.equal(firstStatus.notice.version, '1.1.0');

    const secondStatus = installRecovery.consumeRecoveryNotice({ userDataDir });
    assert.equal(secondStatus.notice, null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
