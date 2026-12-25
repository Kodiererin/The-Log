const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { saveAttachment, resolveSafeAttachmentPath, copyImageToClipboard } = require(path.resolve(__dirname, '../main/services/attachmentService'));
const { writeRollingBackup } = require(path.resolve(__dirname, '../main/services/backupService'));

test('saveAttachment writes decoded image into userData/attachments and returns file URL', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thelogs-attach-'));
  try {
    const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const url = saveAttachment(tmpDir, {
      dataUrl: `data:image/png;base64,${pngBase64}`,
      name: 'pixel test',
    });

    assert.ok(url && url.startsWith('file://'));
    const attachDir = path.join(tmpDir, 'attachments');
    const files = fs.readdirSync(attachDir);
    assert.equal(files.length, 1);
    assert.ok(files[0].endsWith('.png'));

    const invalid = saveAttachment(tmpDir, { dataUrl: 'not-a-data-url', name: 'bad' });
    assert.equal(invalid, null);

    // Path safety: valid attachment resolves, traversal outside attachments is rejected
    assert.ok(resolveSafeAttachmentPath(tmpDir, url));
    const outsideFile = path.join(tmpDir, 'secret.txt');
    fs.writeFileSync(outsideFile, 'nope', 'utf8');
    const outsideUrl = require('url').pathToFileURL(outsideFile).href;
    assert.equal(resolveSafeAttachmentPath(tmpDir, outsideUrl), null);

    // Copy image to clipboard using mock clipboard & nativeImage
    let copied = null;
    const mockClipboard = { writeImage: (img) => { copied = img; } };
    const mockNativeImage = {
      createFromPath: (p) => ({ kind: 'path', p, isEmpty: () => false }),
      createFromDataURL: (d) => ({ kind: 'data', d, isEmpty: () => false }),
    };
    const resFile = copyImageToClipboard({ clipboard: mockClipboard, nativeImage: mockNativeImage, userDataPath: tmpDir, src: url });
    assert.equal(resFile.ok, true);
    assert.equal(copied.kind, 'path');

    const resData = copyImageToClipboard({ clipboard: mockClipboard, nativeImage: mockNativeImage, userDataPath: tmpDir, src: `data:image/png;base64,${pngBase64}` });
    assert.equal(resData.ok, true);
    assert.equal(copied.kind, 'data');

    const resBad = copyImageToClipboard({ clipboard: mockClipboard, nativeImage: mockNativeImage, userDataPath: tmpDir, src: outsideUrl });
    assert.equal(resBad.ok, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('writeRollingBackup writes today snapshot and prunes older files beyond maxKeep', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thelogs-backup-'));
  try {
    const oldDates = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'];
    oldDates.forEach(d => {
      fs.writeFileSync(path.join(tmpDir, `The-Logs-AutoBackup-${d}.json`), '{}', 'utf-8');
    });

    const res = writeRollingBackup({ dir: tmpDir, data: { pages: [{ id: 'p1' }] }, maxKeep: 3 });
    assert.equal(res.ok, true);
    assert.ok(fs.existsSync(res.filePath));

    const remaining = fs.readdirSync(tmpDir).filter(f => /^(Cairn|The-Logs)-AutoBackup-/.test(f)).sort();
    assert.equal(remaining.length, 3);
    assert.equal(remaining.includes('The-Logs-AutoBackup-2026-11-01.json'), false);
    assert.equal(remaining.includes('The-Logs-AutoBackup-2026-11-02.json'), false);
    assert.ok(remaining.some(f => f.startsWith('Cairn-AutoBackup-')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
