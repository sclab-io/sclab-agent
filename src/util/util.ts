/**
 * @method isEmpty
 * @param {String | Number | Object} value
 * @returns {Boolean} true & false
 * @description this value is Empty Check
 */
export const isEmpty = (value: string | number | object): boolean => {
  if (value === null) {
    return true;
  } else if (typeof value !== 'number' && value === '') {
    return true;
  } else if (typeof value === 'undefined' || value === undefined) {
    return true;
  } else if (value !== null && typeof value === 'object' && !Object.keys(value).length) {
    return true;
  } else {
    return false;
  }
};

export const getPlaceHolders = (sql: string): string[] => {
  const regex = /[#$]{(\w+)}/g;
  const placeholders = [];

  let match;
  while ((match = regex.exec(sql)) !== null) {
    placeholders.push(match[1]);
  }

  return placeholders;
};

export const replaceString = (sql: string, map: { [key: string]: string }): string => {
  const regex = /[#$]{(\w+)}/g;

  return sql.replace(regex, (match, key) => map[key]);
};

/**
 * 문자열 위치 idx 가 SQL 의 따옴표(' " `) 안인지 확인한다. 안이면 그 따옴표 문자, 아니면 null.
 * 같은 따옴표를 두 번 쓰는 이스케이프('')는 닫고 바로 여는 것으로 처리되어 결과가 같다.
 */
const quoteContextAt = (sql: string, idx: number): string | null => {
  let q: string | null = null;
  for (let i = 0; i < idx; i++) {
    const c = sql[i];
    if (q === null) {
      if (c === "'" || c === '"' || c === '`') {
        q = c;
      }
    } else if (c === q) {
      q = null;
    }
  }
  return q;
};

// 따옴표 밖(숫자·식별자 자리)에 넣을 수 있는 값: 글자, 숫자, _ . , : + - 만 허용(공백·괄호·연산자·주석 기호 불가)
const BARE_SAFE = /^[\p{L}\p{N}_.,:+-]*$/u;

export class UnsafeParamError extends Error {
  constructor(public key: string) {
    super(`Invalid parameter value for: ${key}`);
  }
}

export const isStrictParams = (): boolean => process.env.API_PARAM_STRICT !== '0';

/**
 * 파라미터 값을 SQL 의 자리(따옴표 안/밖)에 맞게 검사한다. 안전하면 SQL 에 넣을 문자열을, 아니면 UnsafeParamError 를 던진다.
 * - 따옴표 안: 같은 따옴표는 두 번 써서 이스케이프(escapeQuote=false 이면 거부), 역슬래시가 있으면 거부
 * - 따옴표 밖: 안전한 문자만 허용, 아니면 거부
 */
const checkPlaceholder = (sql: string, offset: number, key: string, raw: any, escapeQuote: boolean, backslashEscapes: boolean): string => {
  const value = String(raw);
  const q = quoteContextAt(sql, offset);
  if (q === null) {
    if (!BARE_SAFE.test(value)) {
      throw new UnsafeParamError(key);
    }
    return value;
  }
  if ((backslashEscapes && value.includes('\\')) || (!escapeQuote && value.includes(q))) {
    throw new UnsafeParamError(key);
  }
  return value.split(q).join(q + q);
};

// backslashEscapes: 해당 DB 가 문자열 안의 역슬래시를 이스케이프 문자로 쓰면 true(MySQL 등). 아니면 역슬래시는 일반 문자.
// mybatis 를 쓰지 않을 때: `#{}`, `${}` 모두 문자열로 치환하므로 자리에 맞게 검사·이스케이프해서 치환한다.
export const safeReplaceString = (sql: string, map: { [key: string]: any }, backslashEscapes = true): string => {
  return sql.replace(/[#$]{(\w+)}/g, (_match: string, key: string, offset: number) =>
    checkPlaceholder(sql, offset, key, map[key], true, backslashEscapes),
  );
};

// mybatis 를 쓸 때: `#{}` 는 mybatis 가 이스케이프하고 `${}` 는 원문 치환이므로 `${}` 값만 검사한다(값은 바꾸지 않는다).
export const assertSafeMybatisParams = (sql: string, map: { [key: string]: any }, backslashEscapes = true): void => {
  const regex = /\${([\w.]+)}/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(sql)) !== null) {
    let v: any = map;
    for (const part of m[1].split('.')) {
      v = v !== null && typeof v === 'object' && Object.prototype.hasOwnProperty.call(v, part) ? v[part] : undefined;
    }
    if (v === undefined || v === null) {
      continue;
    }
    checkPlaceholder(sql, m.index, m[1], v, false, backslashEscapes);
  }
};

export const hasSql = (value: string): boolean => {
  if (value === null || value === undefined) {
    return false;
  }

  const patterns: RegExp[] = [
    /(%27)|(')|(--)|(%23)|(#)/i,
    /((%3D)|(=))[^\n]*((%27)|(')|(--)|(%3B)|(;))/i,
    /\w*((%27)|('))((%6F)|o|(%4F))((%72)|r|(%52))/i,
    /((%27)|('))union/i,
    /\b(or|and)\b\s+[^'"\s]+\s*=\s*[^'"\s]+\b/i,
  ];

  if (process.env.REMOVE_KEYWORD_INJECTION_CHECK !== '1') {
    patterns.push(/\b(select|update|delete|insert|drop|create|alter|truncate|exec|execute)\b/i);
  }

  return patterns.some(pattern => pattern.test(value));
};
