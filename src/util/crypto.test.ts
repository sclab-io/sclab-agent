import { sealField, openField, isEncrypted } from './crypto';

describe('crypto helpers (H-5)', () => {
  afterEach(() => delete process.env.AGENT_DB_ENCRYPTION_KEY);

  test('without a key values stay plaintext (legacy behavior)', () => {
    expect(sealField('{"a":1}')).toBe('{"a":1}');
    expect(openField('{"a":1}')).toBe('{"a":1}');
  });

  test('with a key values are encrypted, random per call, and round trip', () => {
    process.env.AGENT_DB_ENCRYPTION_KEY = 'unit-test-key';
    const a = sealField('{"password":"p"}');
    const b = sealField('{"password":"p"}');
    expect(isEncrypted(a)).toBe(true);
    expect(a).not.toContain('password');
    expect(a).not.toBe(b);
    expect(openField(a)).toBe('{"password":"p"}');
  });

  test('encrypted data cannot be read without or with a wrong key', () => {
    process.env.AGENT_DB_ENCRYPTION_KEY = 'k1';
    const enc = sealField('secret');
    delete process.env.AGENT_DB_ENCRYPTION_KEY;
    expect(() => openField(enc)).toThrow('AGENT_DB_ENCRYPTION_KEY');
    process.env.AGENT_DB_ENCRYPTION_KEY = 'k2';
    expect(() => openField(enc)).toThrow();
  });
});
