'use strict';
// <if test>, <when test>, <bind value>, <foreach collection> 식을 eval 없이 해석하는 작은 해석기.
// 허용: 파라미터 이름/경로, 숫자·문자열·null·true·false 리터럴, 산술·비교·논리 연산자(and/or 포함),
//       length 속성, 문자열 메서드 일부(equalsIgnoreCase 등). 그 외 함수 호출·전역 객체 접근은 모두 거부한다.

var FORBIDDEN = { '__proto__': 1, 'constructor': 1, 'prototype': 1 };
var METHODS = {
  equalsIgnoreCase: function (r, a) { return String(r).toUpperCase() === String(a).toUpperCase(); },
  equals: function (r, a) { return r === a; },
  toUpperCase: function (r) { return r.toUpperCase(); },
  toLowerCase: function (r) { return r.toLowerCase(); },
  trim: function (r) { return r.trim(); },
  indexOf: function (r, a) { return r.indexOf(a); },
  includes: function (r, a) { return r.includes(a); },
  startsWith: function (r, a) { return r.startsWith(a); },
  endsWith: function (r, a) { return r.endsWith(a); }
};

function getMember(obj, name) {
  if (obj === null || obj === undefined) {
    throw new TypeError('Cannot read property of ' + obj);
  }
  if (FORBIDDEN[name]) {
    throw new Error('Forbidden property: ' + name);
  }
  if (name === 'length' && (typeof obj === 'string' || Array.isArray(obj))) {
    return obj.length;
  }
  if (typeof obj !== 'object') {
    return undefined;
  }
  return Object.prototype.hasOwnProperty.call(obj, name) ? obj[name] : undefined;
}

// 'a.b.c' 형태 경로 조회 (<foreach collection>, #{a.b} 용)
function getPath(param, path) {
  var parts = String(path).split('.');
  var cur = param;
  for (var i = 0; i < parts.length; i++) {
    if (!/^[A-Za-z0-9_$]+$/.test(parts[i])) {
      throw new Error('Invalid path: ' + path);
    }
    cur = getMember(cur, parts[i]);
  }
  return cur;
}

function tokenize(src) {
  var tokens = [];
  var i = 0;
  var re;
  while (i < src.length) {
    var c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      re = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;
      var m = re.exec(src.slice(i));
      tokens.push({ t: 'num', v: parseFloat(m[0]) });
      i += m[0].length;
      continue;
    }
    if (c === '"' || c === "'") {
      var j = i + 1, s = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\' && j + 1 < src.length) { j++; s += src[j] === 'n' ? '\n' : src[j] === 't' ? '\t' : src[j]; }
        else { s += src[j]; }
        j++;
      }
      if (j >= src.length) { throw new Error('Unterminated string'); }
      tokens.push({ t: 'str', v: s });
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      re = /^[A-Za-z0-9_$]+/;
      var id = re.exec(src.slice(i))[0];
      tokens.push({ t: 'id', v: id });
      i += id.length;
      continue;
    }
    var ops = ['===', '!==', '==', '!=', '>=', '<=', '&&', '||'];
    var op = null;
    for (var k = 0; k < ops.length; k++) {
      if (src.substr(i, ops[k].length) === ops[k]) { op = ops[k]; break; }
    }
    if (!op) {
      if ('<>!+-*/%().,?:'.indexOf(c) >= 0) { op = c; } else { throw new Error('Unexpected character: ' + c); }
    }
    tokens.push({ t: 'op', v: op });
    i += op.length;
  }
  return tokens;
}

function evaluate(src, param) {
  if (typeof src !== 'string' || src.length > 2000) {
    throw new Error('Invalid expression');
  }
  var tokens = tokenize(src);
  var pos = 0;

  function peek() { return tokens[pos]; }
  function isOp(v) { var t = tokens[pos]; return t && t.t === 'op' && t.v === v; }
  function isWord(w) { var t = tokens[pos]; return t && t.t === 'id' && t.v.toLowerCase() === w; }
  function expect(v) { if (!isOp(v)) { throw new Error('Expected ' + v); } pos++; }

  function parseTernary() {
    var c = parseOr();
    if (isOp('?')) {
      pos++;
      var a = parseTernary();
      expect(':');
      var b = parseTernary();
      return c ? a : b;
    }
    return c;
  }
  // 단락 평가를 위해 값을 먼저 구하고 연산한다(식에는 부작용이 없으므로 안전).
  function parseOr() {
    var l = parseAnd();
    while (isOp('||') || isWord('or')) { pos++; var r = parseAnd(); l = l || r; }
    return l;
  }
  function parseAnd() {
    var l = parseEq();
    while (isOp('&&') || isWord('and')) { pos++; var r = parseEq(); l = l && r; }
    return l;
  }
  function parseEq() {
    var l = parseRel();
    while (isOp('==') || isOp('===') || isOp('!=') || isOp('!==')) {
      var op = tokens[pos++].v;
      var r = parseRel();
      // 기존 동작과 같게 == 는 ===, != 는 !== 로 엄격 비교한다.
      l = (op === '==' || op === '===') ? l === r : l !== r;
    }
    return l;
  }
  function parseRel() {
    var l = parseAdd();
    while (isOp('<') || isOp('>') || isOp('<=') || isOp('>=')) {
      var op = tokens[pos++].v;
      var r = parseAdd();
      l = op === '<' ? l < r : op === '>' ? l > r : op === '<=' ? l <= r : l >= r;
    }
    return l;
  }
  function parseAdd() {
    var l = parseMul();
    while (isOp('+') || isOp('-')) {
      var op = tokens[pos++].v;
      var r = parseMul();
      l = op === '+' ? l + r : l - r;
    }
    return l;
  }
  function parseMul() {
    var l = parseUnary();
    while (isOp('*') || isOp('/') || isOp('%')) {
      var op = tokens[pos++].v;
      var r = parseUnary();
      l = op === '*' ? l * r : op === '/' ? l / r : l % r;
    }
    return l;
  }
  function parseUnary() {
    if (isOp('!') || isWord('not')) { pos++; return !parseUnary(); }
    if (isOp('-')) { pos++; return -parseUnary(); }
    if (isOp('+')) { pos++; return +parseUnary(); }
    return parsePostfix();
  }
  function parsePostfix() {
    var v = parsePrimary();
    while (isOp('.')) {
      pos++;
      var t = tokens[pos++];
      if (!t || t.t !== 'id') { throw new Error('Expected property name'); }
      if (isOp('(')) {
        pos++;
        var args = [];
        if (!isOp(')')) {
          args.push(parseTernary());
          while (isOp(',')) { pos++; args.push(parseTernary()); }
        }
        expect(')');
        if (!Object.prototype.hasOwnProperty.call(METHODS, t.v)) {
          throw new Error('Method not allowed: ' + t.v);
        }
        if (typeof v !== 'string' && !(Array.isArray(v) && (t.v === 'includes' || t.v === 'indexOf'))) {
          throw new TypeError('Invalid receiver for ' + t.v);
        }
        v = METHODS[t.v].apply(null, [v].concat(args));
      } else {
        v = getMember(v, t.v);
      }
    }
    return v;
  }
  function parsePrimary() {
    var t = tokens[pos++];
    if (!t) { throw new Error('Unexpected end'); }
    if (t.t === 'num' || t.t === 'str') { return t.v; }
    if (t.t === 'op' && t.v === '(') { var v = parseTernary(); expect(')'); return v; }
    if (t.t === 'id') {
      if (t.v === 'null') { return null; }
      if (t.v === 'true') { return true; }
      if (t.v === 'false') { return false; }
      if (t.v === 'undefined') { return undefined; }
      if (FORBIDDEN[t.v] || !Object.prototype.hasOwnProperty.call(param, t.v)) {
        // 없는 파라미터는 기존 eval 과 같이 오류(ReferenceError)로 처리된다.
        throw new ReferenceError(t.v + ' is not defined');
      }
      return param[t.v];
    }
    throw new Error('Unexpected token');
  }

  var result = parseTernary();
  if (pos !== tokens.length) { throw new Error('Unexpected token after expression'); }
  return result;
}

module.exports = { evaluate: evaluate, getPath: getPath };
