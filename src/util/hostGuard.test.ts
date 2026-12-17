import { assertHostAllowed } from './hostGuard';

describe('hostGuard (M-2)', () => {
  afterEach(() => {
    delete process.env.HOST_ALLOWLIST;
    delete process.env.ALLOW_METADATA_HOSTS;
    delete process.env.BLOCK_PRIVATE_HOSTS;
  });

  test('normal hosts (incl. private/loopback and urls) stay allowed by default', () => {
    for (const h of [
      'db.example.com',
      '10.0.0.5',
      '127.0.0.1',
      '192.168.1.2:3306',
      'mqtt://broker.local:1883',
      'wss://u:p@mq.example.com:8084/mqtt',
      '[::1]:5432',
      undefined,
    ]) {
      expect(() => assertHostAllowed(h, 'host')).not.toThrow();
    }
  });

  test('metadata/link-local addresses are blocked, including alternate notations', () => {
    for (const h of [
      '169.254.169.254',
      'http://169.254.169.254/latest',
      '2852039166',
      '0xa9fea9fe',
      '[::ffff:169.254.169.254]',
      '[::ffff:a9fe:a9fe]',
      'metadata.google.internal',
      '169.254.0.1:80',
    ]) {
      expect(() => assertHostAllowed(h, 'host')).toThrow();
    }
  });

  test('ALLOW_METADATA_HOSTS=1 restores legacy behavior', () => {
    process.env.ALLOW_METADATA_HOSTS = '1';
    expect(() => assertHostAllowed('169.254.169.254', 'host')).not.toThrow();
  });

  test('BLOCK_PRIVATE_HOSTS=1 blocks private ranges', () => {
    process.env.BLOCK_PRIVATE_HOSTS = '1';
    for (const h of ['10.1.2.3', '127.0.0.1', '172.20.0.1', '192.168.0.9']) {
      expect(() => assertHostAllowed(h, 'host')).toThrow();
    }
    expect(() => assertHostAllowed('172.32.0.1', 'host')).not.toThrow();
  });

  test('HOST_ALLOWLIST allows only listed hosts', () => {
    process.env.HOST_ALLOWLIST = 'db.example.com, corp.local';
    expect(() => assertHostAllowed('db.example.com:3306', 'host')).not.toThrow();
    expect(() => assertHostAllowed('evil.example.com', 'host')).toThrow();
    process.env.HOST_ALLOWLIST = '10.0.*';
    expect(() => assertHostAllowed('10.0.4.4', 'host')).not.toThrow();
    expect(() => assertHostAllowed('10.1.4.4', 'host')).toThrow();
  });
});
