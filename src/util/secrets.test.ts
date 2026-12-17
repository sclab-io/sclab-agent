import { maskDB, maskIOT, restoreDBSecrets, restoreIOTSecrets, SECRET_MASK } from './secrets';
import type { DB, IOT } from '../types';

const db = (): DB => ({
  name: 'a',
  type: 'mysql',
  options: { host: 'h', user: 'u', password: 'pw', sshPassword: 'sp', sshPrivateKey: 'KEY', token: 't', ssl: { ca: 'CA', passphrase: 'pp' } },
});

describe('secrets masking', () => {
  afterEach(() => delete process.env.EXPOSE_DB_SECRETS);

  test('masks secret fields but keeps others and does not mutate the original', () => {
    const src = db();
    const m = maskDB(src) as any;
    expect(m.options.password).toBe(SECRET_MASK);
    expect(m.options.sshPassword).toBe(SECRET_MASK);
    expect(m.options.sshPrivateKey).toBe(SECRET_MASK);
    expect(m.options.token).toBe(SECRET_MASK);
    expect(m.options.ssl.passphrase).toBe(SECRET_MASK);
    expect(m.options.host).toBe('h');
    expect(m.options.user).toBe('u');
    expect(m.options.ssl.ca).toBe('CA');
    expect(src.options.password).toBe('pw');
  });

  test('empty secret stays empty so clients can tell it is unset', () => {
    const d = db();
    d.options.password = '';
    expect(maskDB(d).options.password).toBe('');
  });

  test('EXPOSE_DB_SECRETS=1 returns legacy plaintext', () => {
    process.env.EXPOSE_DB_SECRETS = '1';
    expect(maskDB(db()).options.password).toBe('pw');
  });

  test('masked values sent back are restored from stored values; new values win', () => {
    const sent = maskDB(db());
    sent.options.sshPassword = 'new';
    restoreDBSecrets(sent, db());
    expect(sent.options.password).toBe('pw');
    expect(sent.options.sshPrivateKey).toBe('KEY');
    expect(sent.options.sshPassword).toBe('new');
    expect((sent.options.ssl as any).passphrase).toBe('pp');
  });

  test('iot broker password', () => {
    const iot: IOT = { topic: 't', name: 'n', SQL: 's', interval: 1, broker: { host: 'h', clientId: 'c', id: 'i', password: 'secret' } };
    const m = maskIOT(iot);
    expect(m.broker.password).toBe(SECRET_MASK);
    restoreIOTSecrets(m, iot);
    expect(m.broker.password).toBe('secret');
  });
});
