const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL, fileURLToPath } = require('url');

function saveAttachment(userDataPath, { dataUrl, name }) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!match) return null;

  let ext = match[1].toLowerCase();
  if (ext === 'jpeg') ext = 'jpg';
  if (ext === 'svg+xml') ext = 'svg';
  const safeExt = ext.replace(/[^a-z0-9]/g, '') || 'png';

  const attachDir = path.join(userDataPath, 'attachments');
  fs.mkdirSync(attachDir, { recursive: true });

  const baseName = (name || 'img').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
  const fileName = `${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}_${baseName}.${safeExt}`;
  const fullPath = path.join(attachDir, fileName);

  const buffer = Buffer.from(match[2], 'base64');
  fs.writeFileSync(fullPath, buffer);
  return pathToFileURL(fullPath).href;
}

function resolveSafeAttachmentPath(userDataPath, src) {
  if (!src || typeof src !== 'string' || !src.startsWith('file://')) return null;
  try {
    const filePath = path.resolve(fileURLToPath(src));
    const attachDir = path.resolve(path.join(userDataPath, 'attachments'));
    const rel = path.relative(attachDir, filePath);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
    if (!fs.existsSync(filePath)) return null;
    return filePath;
  } catch (_) {
    return null;
  }
}

function createNativeImageFromSrc(nativeImage, userDataPath, src) {
  if (!nativeImage || !src || typeof src !== 'string') return null;
  if (src.startsWith('data:image/')) {
    const img = nativeImage.createFromDataURL(src);
    return img && !img.isEmpty() ? img : null;
  }
  const safePath = resolveSafeAttachmentPath(userDataPath, src);
  if (safePath) {
    const img = nativeImage.createFromPath(safePath);
    return img && !img.isEmpty() ? img : null;
  }
  return null;
}

function copyImageToClipboard({ clipboard, nativeImage, userDataPath, src }) {
  const img = createNativeImageFromSrc(nativeImage, userDataPath, src);
  if (!img) return { ok: false, error: 'Image could not be read for clipboard copy.' };
  clipboard.writeImage(img);
  return { ok: true };
}

async function saveImageAs({ dialog, mainWindow, userDataPath, src }) {
  if (!src || typeof src !== 'string') return { ok: false };
  let buffer = null;
  let ext = 'png';

  if (src.startsWith('data:image/')) {
    const match = src.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (!match) return { ok: false };
    ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : (match[1].toLowerCase() === 'svg+xml' ? 'svg' : match[1].toLowerCase().replace(/[^a-z0-9]/g, '') || 'png');
    buffer = Buffer.from(match[2], 'base64');
  } else {
    const safePath = resolveSafeAttachmentPath(userDataPath, src);
    if (!safePath) return { ok: false };
    ext = path.extname(safePath).replace(/^\./, '').toLowerCase() || 'png';
    buffer = fs.readFileSync(safePath);
  }

  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Save Image As',
    defaultPath: `cairn-image-${Date.now()}.${ext}`,
    filters: [{ name: 'Image Files', extensions: [ext, 'png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'] }],
  });
  if (canceled || !filePath) return { ok: false, canceled: true };
  fs.writeFileSync(filePath, buffer);
  return { ok: true, filePath };
}

module.exports = {
  saveAttachment,
  resolveSafeAttachmentPath,
  copyImageToClipboard,
  saveImageAs,
};
