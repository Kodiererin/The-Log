const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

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

module.exports = { saveAttachment };
