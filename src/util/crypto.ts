import crypto from 'crypto';

const PREFIX = 'enc:v1:';
let cachedKey: { pass: string; key: Buffer } | undefined;

// AGENT_DB_ENCRYPTION_KEY 가 설정돼 있으면 agent.db 에 저장하는 접속정보(비밀번호·SSH 키 등)를 AES-256-GCM 으로 암호화한다.
// 설정이 없으면 예전과 같이 평문으로 저장하고, 이미 암호화된 값은 키가 있어야 읽을 수 있다.
function getKey(): Buffer | undefined {
  const pass = process.env.AGENT_DB_ENCRYPTION_KEY;
  if (!pass) {
    return undefined;
  }
  if (!cachedKey || cachedKey.pass !== pass) {
    cachedKey = { pass, key: crypto.scryptSync(pass, 'sclab-agent-db-v1', 32) };
  }
  return cachedKey.key;
}

export const isEncrypted = (text: string): boolean => typeof text === 'string' && text.startsWith(PREFIX);

export function sealField(plain: string): string {
  const key = getKey();
  if (!key || isEncrypted(plain)) {
    return plain;
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return PREFIX + [iv, tag, enc].map(b => b.toString('base64')).join(':');
}

export function openField(stored: string): string {
  if (!isEncrypted(stored)) {
    return stored;
  }
  const key = getKey();
  if (!key) {
    throw new Error('Stored data is encrypted but AGENT_DB_ENCRYPTION_KEY is not set.');
  }
  const [iv, tag, enc] = stored
    .slice(PREFIX.length)
    .split(':')
    .map(v => Buffer.from(v, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
}
