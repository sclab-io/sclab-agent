import type { DB, IOT } from '../types';

// API 응답에서 비밀값을 가릴 때 쓰는 표시값. 클라이언트가 이 값을 그대로 다시 보내면 저장된 기존 값을 유지한다.
export const SECRET_MASK = '********';

const SECRET_OPTION_KEYS = ['password', 'sshPassword', 'sshPrivateKey', 'sshPassphrase', 'token', 'customAuth'] as const;
const SECRET_SSL_KEYS = ['passphrase', 'pfx'] as const;

// 예전처럼 비밀값을 그대로 응답하려면 EXPOSE_DB_SECRETS=1 (기존 클라이언트 호환용 임시 옵션)
export const exposeSecrets = (): boolean => process.env.EXPOSE_DB_SECRETS === '1';

export function maskDB(db: DB): DB {
  if (exposeSecrets()) {
    return db;
  }
  const options: any = { ...db.options };
  for (const k of SECRET_OPTION_KEYS) {
    if (options[k]) {
      options[k] = SECRET_MASK;
    }
  }
  if (options.ssl && typeof options.ssl === 'object') {
    options.ssl = { ...options.ssl };
    for (const k of SECRET_SSL_KEYS) {
      if (options.ssl[k]) {
        options.ssl[k] = SECRET_MASK;
      }
    }
  }
  return { ...db, options };
}

// 클라이언트가 마스크 값을 되돌려 보낸 항목을 저장된 값으로 되돌린다.
export function restoreDBSecrets(data: DB, stored: DB | undefined): void {
  if (!stored) {
    return;
  }
  const opts: any = data.options;
  const old: any = stored.options;
  if (!opts) {
    return;
  }
  for (const k of SECRET_OPTION_KEYS) {
    if (opts[k] === SECRET_MASK) {
      opts[k] = old[k];
    }
  }
  if (opts.ssl && typeof opts.ssl === 'object' && old.ssl && typeof old.ssl === 'object') {
    for (const k of SECRET_SSL_KEYS) {
      if (opts.ssl[k] === SECRET_MASK) {
        opts.ssl[k] = old.ssl[k];
      }
    }
  }
}

export function maskIOT(iot: IOT): IOT {
  if (exposeSecrets() || !iot.broker || !iot.broker.password) {
    return iot;
  }
  return { ...iot, broker: { ...iot.broker, password: SECRET_MASK } };
}

export function restoreIOTSecrets(data: IOT, stored: IOT | undefined): void {
  if (stored && data.broker && data.broker.password === SECRET_MASK) {
    data.broker.password = stored.broker.password;
  }
}
