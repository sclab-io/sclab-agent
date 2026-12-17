// 사용자(관리자)가 입력한 접속 주소를 서버가 호출하기 전에 검사한다.
// 기본: 링크로컬(169.254.0.0/16, 클라우드 메타데이터)과 메타데이터 호스트 이름 차단. ALLOW_METADATA_HOSTS=1 이면 예전처럼 허용.
// BLOCK_PRIVATE_HOSTS=1 이면 사설망·루프백도 차단(선택).
// HOST_ALLOWLIST(쉼표 구분, 끝에 * 는 접두사)가 있으면 목록에 있는 호스트만 허용.

const METADATA_NAMES = ['metadata', 'metadata.google.internal', 'instance-data', 'instance-data.ec2.internal'];

function extractHost(value: string): string {
  let v = value.trim();
  v = v.replace(/^[a-z][a-z0-9+.-]*:\/\//i, ''); // scheme
  v = v.replace(/^[^@/]*@/, ''); // user:pass@
  v = v.split('/')[0];
  if (v.startsWith('[')) {
    return v.slice(1, v.indexOf(']')).toLowerCase();
  }
  return v.replace(/:\d+$/, '').toLowerCase();
}

function toIPv4(host: string): number[] | null {
  // 10진/16진/축약 표기는 URL 파서가 점 표기로 바꿔 준다.
  let h = host;
  try {
    h = new URL(`http://${host.includes(':') ? `[${host}]` : host}`).hostname;
  } catch (e) {
    return null;
  }
  h = h.replace(/^\[|\]$/g, '');
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(h);
  if (mapped) {
    const hi = parseInt(mapped[1], 16);
    const lo = parseInt(mapped[2], 16);
    return [hi >> 8, hi & 255, lo >> 8, lo & 255];
  }
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  return m ? m.slice(1).map(Number) : null;
}

function matches(list: string, host: string): boolean {
  return list
    .split(',')
    .map(v => v.trim().toLowerCase())
    .filter(Boolean)
    .some(v => (v.endsWith('*') ? host.startsWith(v.slice(0, -1)) : host === v));
}

export class HostNotAllowedError extends Error {}

export function assertHostAllowed(value: string | undefined, label: string): void {
  if (!value) {
    return;
  }
  const host = extractHost(value);
  const allow = process.env.HOST_ALLOWLIST;
  if (allow && allow.trim()) {
    if (!matches(allow, host)) {
      throw new HostNotAllowedError(`${label} is not in HOST_ALLOWLIST`);
    }
    return;
  }
  if (process.env.ALLOW_METADATA_HOSTS === '1') {
    return;
  }
  const ip = toIPv4(host);
  if (METADATA_NAMES.includes(host) || (ip && ip[0] === 169 && ip[1] === 254) || host === 'fd00:ec2::254') {
    throw new HostNotAllowedError(`${label} points to a blocked address`);
  }
  if (process.env.BLOCK_PRIVATE_HOSTS === '1' && ip) {
    const [a, b] = ip;
    if (a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) {
      throw new HostNotAllowedError(`${label} points to a private address`);
    }
  }
}
