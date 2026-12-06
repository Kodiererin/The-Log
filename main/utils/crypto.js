const crypto = require('crypto');

function hashPasscode(pin, salt) {
  return crypto.scryptSync(String(pin), salt, 32).toString('hex');
}

function createPasscodeRecord(pin) {
  const cleanPin = String(pin || '').trim();
  if (cleanPin.length < 4) {
    throw new Error('Passcode must be at least 4 characters.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPasscode(cleanPin, salt);
  return { enabled: true, salt, hash };
}

function verifyPasscodeRecord(pin, record) {
  if (!record || !record.enabled || !record.hash || !record.salt) return true;
  const candidate = hashPasscode(String(pin || '').trim(), record.salt);
  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(record.hash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sanitizeFilename(name, fallback = 'Untitled') {
  return String(name || fallback).replace(/[<>:"/\\|?*]/g, '_').trim() || fallback;
}

module.exports = {
  hashPasscode,
  createPasscodeRecord,
  verifyPasscodeRecord,
  sanitizeFilename,
};
