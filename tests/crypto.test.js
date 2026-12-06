const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const {
  createPasscodeRecord,
  verifyPasscodeRecord,
  sanitizeFilename,
} = require(path.resolve(__dirname, '../main/utils/crypto'));

test('createPasscodeRecord rejects pins shorter than 4 characters', () => {
  assert.throws(() => createPasscodeRecord('123'), /at least 4 characters/);
  assert.throws(() => createPasscodeRecord('   '), /at least 4 characters/);
});

test('createPasscodeRecord & verifyPasscodeRecord validate matching and mismatched passcodes', () => {
  const record = createPasscodeRecord('secret-99');
  assert.equal(record.enabled, true);
  assert.ok(record.salt.length > 0);
  assert.ok(record.hash.length > 0);

  assert.equal(verifyPasscodeRecord('secret-99', record), true);
  assert.equal(verifyPasscodeRecord('wrong-pass', record), false);
  assert.equal(verifyPasscodeRecord('', record), false);
});

test('verifyPasscodeRecord returns true when lock is disabled', () => {
  assert.equal(verifyPasscodeRecord('anything', { enabled: false }), true);
  assert.equal(verifyPasscodeRecord('anything', null), true);
});

test('sanitizeFilename strips invalid path characters and falls back cleanly', () => {
  assert.equal(sanitizeFilename('Work: Q4/Notes?*'), 'Work_ Q4_Notes__');
  assert.equal(sanitizeFilename('   ', 'Fallback'), 'Fallback');
  assert.equal(sanitizeFilename(null, 'Untitled'), 'Untitled');
});
