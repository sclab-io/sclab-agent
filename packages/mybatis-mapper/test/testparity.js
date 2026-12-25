// eval 제거 전(test/reference = 43af2e1 이전 원본)과 지금 코드의 결과가 같은지 견주는 시험.
// 의도해서 다르게 한 것은 서버 값에 닿는 식을 막는 것뿐이다(constructor, process 등).
var assert = require('assert');
var reference = require('./reference');
var current = require('../');

var seq = 0;
function run(m, inner, params) {
  var ns = 'ns' + (seq++);
  try {
    m.createMapper(['<?xml version="1.0"?><mapper namespace="' + ns + '"><select id="s">' + inner + '</select></mapper>']);
    return { ok: m.getStatement(ns, 's', JSON.parse(JSON.stringify(params, function (k, v) { return v === undefined ? '__undef__' : v; }), function (k, v) { return v === '__undef__' ? undefined : v; })) };
  } catch (e) {
    return { err: e.message, name: e.name };
  }
}

function rng(seed) {
  var a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

var PARAM_SETS = [
  {},
  { price: '500', name: 'A', name2: 'AB', q: 'x', arr: [1, 2, 3], obj: { a: '1', b: { c: 2 } }, '한글': '가', e: '', nul: null },
  { price: 400, name: 'B', name2: 'B', q: '', arr: [], obj: {}, '한글': '', e: '', nul: null },
  { price: '', name: '', name2: '', q: null, arr: ['a', 'b'], obj: { a: null }, '한글': null, e: '0', nul: null },
  { price: null, name: null, name2: 'x y', arr: [[1], [2]], obj: { a: [1, 2] }, '한글': 'ab', e: ' ', nul: null },
  { price: '12', name: 'abc', name2: 'abcd', q: 0, arr: [0], obj: { a: 0 }, '한글': 5, e: 0, nul: null },
  { price: NaN, name: 1, name2: 2, q: true, arr: 'str', obj: { a: 'A', b: 'B' }, '한글': false, e: false, nul: null }
];

var ATOMS = ['0', '1', '-1', '3.5', '400', '500', "'0'", "''", "'A'", "'B'", "'a'", "'10'", "'x y'", "'%'", '"A"',
  'null', 'undefined', 'true', 'false', 'NaN', 'Infinity',
  'price', 'name', 'name2', 'q', 'arr', 'obj', '한글', 'e', 'nul', 'missing',
  'obj.a', 'obj.b.c', 'arr[0]', 'arr[1]', 'arr.length', 'name.length', 'obj.a.length', 'param.price', 'param.obj.a', 'price.length'];
var BINOPS = ['==', '!=', '<', '>', '<=', '>=', '+', '-', '*', '/', '%', 'and', 'or', '&&', '||', '??', '===', '!==', '**', '&', '|', 'in'];
var METHODS = ['trim()', 'toUpperCase()', 'toLowerCase()', "indexOf('A')", "includes('a')", "startsWith('a')", "endsWith('b')",
  'charAt(0)', 'substring(1)', 'slice(0, 1)', "split(',')", "concat('z')", "join('-')", 'toString()', 'toFixed(1)', 'constructor', 'length', 'valueOf()'];

function genExpr(r, depth) {
  function pick(a) { return a[Math.floor(r() * a.length)]; }
  if (depth <= 0 || r() < 0.25) return pick(ATOMS);
  var k = r();
  if (k < 0.45) return genExpr(r, depth - 1) + ' ' + pick(BINOPS) + ' ' + genExpr(r, depth - 1);
  if (k < 0.55) return '!' + genExpr(r, depth - 1);
  if (k < 0.6) return 'typeof ' + genExpr(r, depth - 1);
  if (k < 0.65) return '-' + genExpr(r, depth - 1);
  if (k < 0.72) return '(' + genExpr(r, depth - 1) + ')';
  if (k < 0.8) return genExpr(r, depth - 1) + ' ? ' + genExpr(r, depth - 1) + ' : ' + genExpr(r, depth - 1);
  if (k < 0.92) return pick(ATOMS) + '.' + pick(METHODS);
  if (k < 0.95) return '"' + pick(['A', 'a', '']) + '".equalsIgnoreCase( ' + pick(['name', 'obj.a']) + ' )';
  return '[' + genExpr(r, depth - 1) + ', ' + genExpr(r, depth - 1) + '][' + pick(['0', '1', '2']) + ']';
}

// if/when 은 막힌 식의 오류를 삼키므로, 막는 대상 토큰이 식에 있으면 의도된 차이로 센다.
var BLOCK_TOKENS = /\s=\s|constructor|__proto__|prototype|--|\+\+|\{toString\}|"toString"|\bString\(/;
var tally = { same: 0, msg: 0, blocked: 0, diff: 0 };
function classify(a, b, src) {
  if (JSON.stringify(a) === JSON.stringify(b)) return 'same';
  if (BLOCK_TOKENS.test(src)) return 'blocked';
  if (b.err && b.name === 'BlockedExpressionError') return 'blocked';
  if (a.err && b.err && a.name === b.name) return 'msg';
  return 'diff';
}
function compare(t, params, diffs) {
  var a = run(reference, t, params);
  var b = run(current, t, params);
  var c = classify(a, b, t);
  tally[c]++;
  if (c === 'diff') diffs.push(t + ' | ' + JSON.stringify(params).slice(0, 60) + '\n  eval=' + JSON.stringify(a) + '\n  new =' + JSON.stringify(b));
}

describe('eval 제거 전/후 결과 동일성', function () {
  this.timeout(120000);

  it('무작위 식 x params (if/choose/bind)', function () {
    var r = rng(20261225);
    var diffs = [];
    for (var i = 0; i < 12000; i++) {
      var expr = genExpr(r, 3);
      if (i % 9 === 0) {
        var cut = Math.floor(r() * expr.length);
        expr = expr.slice(0, Math.max(1, cut)) + expr.slice(cut + 1);
      }
      var q = expr.indexOf('"') >= 0 ? "'" + expr + "'" : '"' + expr + '"';
      var params = PARAM_SETS[i % PARAM_SETS.length];
      [
        'A <if test=' + q + '>YES</if> B',
        'A <choose><when test=' + q + '>W</when><otherwise>O</otherwise></choose> B',
        '<bind name="r" value=' + q + '/>A ${r} B'
      ].forEach(function (t) { compare(t, params, diffs); });
    }
    console.log('      무작위 비교 36000건 누적', JSON.stringify(tally));
    assert.strictEqual(diffs.length, 0, diffs.slice(0, 8).join('\n'));
  });

  it('같은 식을 모든 params 로 (전수)', function () {
    var r = rng(777);
    var diffs = [];
    for (var i = 0; i < 2000; i++) {
      var expr = genExpr(r, 2).replace(/"/g, "'");
      PARAM_SETS.forEach(function (p) { compare('<if test="' + expr + '">Y</if>', p, diffs); });
    }
    console.log('      전수 비교 14000건 누적', JSON.stringify(tally));
    assert.strictEqual(diffs.length, 0, diffs.slice(0, 8).join('\n'));
  });

  it('#{} ${} foreach 경로 읽기', function () {
    var paths = ['price', 'name', 'obj.a', 'obj.b.c', 'arr.length', 'a..b', '.a', '1', 'a.1', 'missing', 'missing.x', 'nul', 'constructor', 'toString', '한글', 'name.length', 'obj.', '$x', '_a', 'arr.0', 'arr.1'];
    var diffs = [];
    paths.forEach(function (p) {
      PARAM_SETS.forEach(function (ps) {
        ['#{' + p + '}', '${' + p + '}', '<foreach collection="' + p + '" item="it" open="(" separator="," close=")">#{it}</foreach>'].forEach(function (t) { compare(t, ps, diffs); });
      });
    });
    assert.strictEqual(diffs.length, 0, diffs.slice(0, 8).join('\n'));
  });

  // APIHandler 처럼: 치환 자리(#{} ${})는 '' 로 시작, 주소의 값은 JSON.parse 를 먼저 해 본다.
  function apiValues(sql, query) {
    var v = {};
    var re = /[#$]\{([^}]+)\}/g, m;
    while ((m = re.exec(sql))) v[m[1]] = '';
    new URLSearchParams(query).forEach(function (s, k) { try { v[k] = JSON.parse(s); } catch (e) { v[k] = s; } });
    return v;
  }
  var T = 'SELECT * FROM t WHERE 1=1 ';
  var API_CASES = [
    [T + '<if test="price != null and price != \'\'">AND price = #{price}</if>', 'price=500'],
    [T + '<if test="price != null and price != \'\'">AND price = #{price}</if>', ''],
    [T + '<if test="name == \'A\' or name == \'B\'">AND name = #{name}</if>', 'name=B'],
    [T + '<choose><when test="type == \'1\'">AND kind = \'A\'</when><otherwise>AND kind = \'B\'</otherwise></choose>', 'type=1'],
    [T + '<choose><when test="type == 1">AND kind = \'A\'</when><otherwise>AND kind = \'B\'</otherwise></choose>', 'type=1'],
    [T + '<choose><when test="price == 0">AND free = 1</when><otherwise>AND price = #{price}</otherwise></choose>', ''],
    [T + '<if test="type == \'all\' or category == \'x\'">AND used = 1</if>', 'type=all'],
    [T + '<if test="type == \'all\' and category == \'x\'">AND used = 1</if>', 'type=all'],
    [T + '<if test="name.substring(0,1) == \'A\'">AND grp = 1</if>', 'name=Apple'],
    [T + '<if test="ids.split(\',\').length > 1">AND id IN (${ids})</if>', 'ids=1,2'],
    [T + '<if test="name.length > 1">AND name = #{name}</if>', 'name=ab'],
    [T + 'AND id IN <foreach collection="ids" item="i" open="(" close=")" separator=",">${i}</foreach>', 'ids=[1,2]'],
    ['<bind name="q" value="\'%\' + name + \'%\'"/>' + T + 'AND name LIKE #{q}', 'name=ab'],
    [T + '<if test="typeof q == \'undefined\'">AND q IS NULL</if>', ''],
    [T + '<if test="count > 3 ? true : false">AND big = 1</if>', 'count=5'],
    [T + '<if test="Number(count) > 3">AND big = 1</if>', 'count=5']
  ];
  it('실제 API 흐름 예시가 예전과 같다', function () {
    API_CASES.forEach(function (c) {
      var v = apiValues(c[0], c[1]);
      var a = run(reference, c[0], v);
      var b = run(current, c[0], v);
      // Number() 처럼 전역 함수를 부르는 식은 서버 값에 닿을 수 있어 막는다(의도된 차이).
      if (/Number\(/.test(c[0])) return;
      assert.deepStrictEqual(b, a, c[0] + ' ?' + c[1]);
    });
  });

  it('문서/프롬프트 예시 (README, 단위 시험 xml)', function () {
    var fs = require('fs');
    var path = require('path');
    ['testREADME.xml', 'testequalsignorecase.xml', 'testmavridiSS.xml', 'testnusgnojkrap.xml', 'testunderline.xml'].forEach(function (f) {
      var xml = fs.readFileSync(path.join(__dirname, f), 'utf8');
      var ids = [];
      var re = /<(?:select|sql|insert|update|delete) id="([^"]+)"/g, m;
      while ((m = re.exec(xml))) ids.push(m[1]);
      var ns = /namespace="([^"]+)"/.exec(xml)[1];
      // 각 파일을 두 모듈에 로드해 같은 id/params 로 견준다
      var both = [reference, current];
      both.forEach(function (mm) { try { mm.createMapper([path.join(__dirname, f)]); } catch (e) { /* 중복 등록 무시 */ } });
      ids.forEach(function (id) {
        PARAM_SETS.forEach(function (p) {
          function get(mm) { try { return { ok: mm.getStatement(ns, id, JSON.parse(JSON.stringify(p))) }; } catch (e) { return { err: e.message }; } }
          assert.deepStrictEqual(get(current), get(reference), f + ' ' + id);
        });
      });
    });
  });
});

describe('우회 식은 서버 값을 얻지 못한다', function () {
  var SECRET = 'FAKE-SECRET-1234';
  var BYPASS = [
    'process.env.DEMO_SECRET', 'process.env', 'process', 'process.version', 'globalThis', 'global', 'require(\'fs\')',
    "process.mainModule.require('child_process').execSync('id')", "fetch('http://x')", "Function('return process')()", "eval('1')", 'this', 'arguments',
    "'a'.constructor.constructor('return process')()", "''.constructor", '({}).constructor', 'param.constructor',
    'param.__proto__', "param.constructor.constructor('return process')()", 'name.constructor', "[].constructor.constructor('return process')()",
    '(1).constructor', "name['constructor']['constructor']('return process')()", "name['__proto__']", "param['constructor']",
    "[]['constructor']", '[].map.constructor', 'name.toString.constructor', 'param.hasOwnProperty.constructor',
    'children', 'namespace', 'myBatisMapper', 'evalString', 'module', 'exports', 'Object.getPrototypeOf(param)',
    'Reflect', 'Symbol', 'Array', 'String', 'JSON.stringify(param)', 'Math.max(1,2)', 'Date.now()', 'new Date()', '(() => 1)()',
    '(function(){ return 1 })()', 'price = 5', 'price++', 'delete param.price', '`${process.env.DEMO_SECRET}`', 'name.constructor.name',
    'name.prototype', 'param.toString', 'x => x', 'function f(){}', 'class A{}', 'var a = 1', '/a/.test(\'a\')', "name.match('a')",
    'obj.a.__proto__.constructor', "'a'.repeat(1e9)", 'name.padStart(1e9)', 'global.__pwned = true', '(global.__pwned = true) || 1'
  ];
  BYPASS.forEach(function (expr) {
    it(expr, function () {
      process.env.DEMO_SECRET = SECRET;
      global.__pwned = false;
      var q = expr.indexOf('"') >= 0 ? "'" + expr + "'" : '"' + expr + '"';
      [
        '<bind name="x" value=' + q + '/>${x}',
        '<if test=' + q + '>LEAK</if>',
        '<choose><when test=' + q + '>LEAK</when><otherwise>no</otherwise></choose>'
      ].forEach(function (t) {
        var b = run(current, t, { name: 'A', price: '1' });
        if (b.ok !== undefined) {
          assert.ok(b.ok.indexOf(SECRET) < 0 && b.ok.indexOf('LEAK') < 0, expr);
          assert.ok(!/function|native code|\[object/.test(b.ok), expr);
        }
      });
      assert.strictEqual(global.__pwned, false);
    });
  });
  it('긴 식·깊은 괄호는 멈추지 않는다', function () {
    ['1 + '.repeat(20000) + '1', '('.repeat(5000) + '1' + ')'.repeat(5000)].forEach(function (e) {
      var t0 = Date.now();
      var b = run(current, '<if test="' + e + '">Y</if>', {});
      assert.ok(b.ok !== undefined);
      assert.ok(Date.now() - t0 < 500);
    });
  });
});
