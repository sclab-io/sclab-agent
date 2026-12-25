// eval 제거 전(test/reference = 43af2e1 이전 원본)과 지금 코드의 결과가 같은지 견주는 시험.
// 이 파일의 식 목록은 diatom 저장소 src/ai-service/src/utils/mybatis.parity.test.ts 와 같다.
// 의도해서 다르게 한 것은 "막는 것" 목록(INTENDED_BLOCK)뿐이다. 그 밖에 다른 결과나 막힌 식이 하나라도 나오면 실패한다.
var assert = require('assert');
var reference = require('./reference');
var current = require('../');
var safe = require('../lib/safeExpression');

var FIXED_NOW = Date.UTC(2026, 11, 25, 1, 2, 3);
var realNow = Date.now;

// 가장 최근 run 이 막힘 표식이 붙은 오류로 끝났는지(결과 비교에는 쓰지 않는다)
var lastBlocked = false;
var seq = 0;
function run(m, inner, params) {
  var ns = 'ns' + (seq++);
  try {
    m.createMapper(['<?xml version="1.0"?><mapper namespace="' + ns + '"><select id="s">' + inner + '</select></mapper>']);
    var ok = m.getStatement(ns, 's', structuredClone(params));
    lastBlocked = false;
    return { ok: ok };
  } catch (e) {
    lastBlocked = safe.isBlockedError(e);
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
  {
    price: "500",
    name: "A",
    name2: "AB",
    q: "x",
    arr: [1, 2, 3],
    obj: { a: "1", b: { c: 2 } },
    한글: "가",
    e: "",
    nul: null,
    und: undefined,
    day: "2026-12-25",
    ids: ["1", "2"],
  },
  {
    price: 400,
    name: "B",
    name2: "B",
    q: "",
    arr: [],
    obj: {},
    한글: "",
    e: "",
    nul: null,
    day: "2027-01-01",
    ids: [],
  },
  {
    price: "",
    name: "",
    name2: "",
    q: null,
    arr: ["a", "b"],
    obj: { a: null },
    한글: null,
    e: "0",
    nul: null,
    day: "",
    ids: ["", "a"],
  },
  {
    price: null,
    name: null,
    name2: "x y",
    q: undefined,
    arr: [[1], [2]],
    obj: { a: [1, 2] },
    한글: "나다",
    e: " ",
    nul: null,
    day: null,
    ids: [3, 1, 2],
  },
  {
    price: "12",
    name: "abc",
    name2: "abcd",
    q: 0,
    arr: [0],
    obj: { a: 0 },
    한글: 5,
    e: 0,
    nul: null,
    d: new Date(1700000000000),
    day: "x",
    ids: "1,2",
  },
  {
    price: NaN,
    name: 1,
    name2: 2,
    q: true,
    arr: "str",
    obj: { a: "A", b: "B" },
    한글: false,
    e: false,
    nul: null,
    day: 0,
    ids: [5],
  },
  {
    price: "a-b-c",
    name: "Apple,Pie;Z",
    name2: "%EA%B0%80",
    q: "[1,2]",
    arr: [3, 1, 2],
    obj: { A: 1 },
    한글: "한",
    e: "1",
    nul: null,
    day: "2026-02-30",
    ids: ["10", "9", "8"],
  },
];
var ATOMS = [
  "0",
  "1",
  "-1",
  "3.5",
  "400",
  "500",
  "'0'",
  "''",
  "'A'",
  "'B'",
  "'a'",
  "'10'",
  "'x y'",
  "'%'",
  '"A"',
  "null",
  "undefined",
  "true",
  "false",
  "NaN",
  "Infinity",
  "price",
  "name",
  "name2",
  "q",
  "arr",
  "obj",
  "한글",
  "e",
  "nul",
  "und",
  "missing",
  "d",
  "day",
  "ids",
  "obj.a",
  "obj.b.c",
  "arr[0]",
  "arr[1]",
  "arr.length",
  "name.length",
  "obj.a.length",
  "param.price",
  "param.obj.a",
  "price.length",
  // 전역 함수·묶음·날짜·정규식·배열 함수
  "Number(price)",
  "Number(name)",
  "parseInt(price)",
  "parseInt(price, 10)",
  "parseFloat(price)",
  "String(price)",
  "Boolean(price)",
  "isNaN(price)",
  "isFinite(price)",
  "encodeURIComponent(name)",
  "decodeURIComponent(name2)",
  "Math.max(1, 5)",
  "Math.floor(price / 100)",
  "Math.round(price * 0.01)",
  "Math.abs(price)",
  "Math.PI",
  "Number.isInteger(price)",
  "Number.MAX_SAFE_INTEGER",
  "Date.now()",
  "Date.parse(day)",
  "new Date(day).getFullYear()",
  "new Date(day) < new Date('2027-01-01')",
  "new Date(Date.now()).toISOString().slice(0, 10)",
  "new Date(new Date(Date.now()).setDate(1)).toISOString().slice(0, 10)",
  "JSON.stringify(obj)",
  "JSON.parse(q)",
  "Object.keys(obj).length",
  "Object.entries(obj).length",
  "Array.isArray(arr)",
  "Array.from(ids)",
  "ids.some(x => x > 1)",
  "ids.every(x => x != '')",
  "ids.filter(x => x != '').length",
  "ids.map(x => x * 2).join(',')",
  "ids.map(Number)",
  "ids.filter(Boolean)",
  "ids.reduce((a, b) => a + b, 0)",
  "ids.sort().join('')",
  "ids.reverse()[0]",
  "ids.find(function (x) { return x > 1 })",
  "ids.indexOf('1')",
  "/^[0-9]+$/.test(price)",
  "name.match(/^A/)",
  "name.replace(/a/g, 'b')",
  "name.replace(/a/, x => x + x)",
  "name.split(/[,;]/)",
  "new RegExp('^A').test(name)",
  "name.search(/b/)",
  "name.match('^A')",
  "({A: 1, B: 2})[name]",
  "Math.max(...ids)",
  "[...ids]",
  "arr instanceof Array",
  "name instanceof String",
  "d instanceof Date",
  "`${name}-${price}`",
  "name.padStart(5, '0')",
  "name.repeat(3)",
  "Math['max'](2, 3)",
  "ids.map(Math.abs)",
  "ids.map(String)",
  "Object.values(obj)",
  "Array.of(1, 2)",
];
var BINOPS = [
  "==",
  "!=",
  "<",
  ">",
  "<=",
  ">=",
  "+",
  "-",
  "*",
  "/",
  "%",
  "and",
  "or",
  "&&",
  "||",
  "??",
  "===",
  "!==",
  "**",
  "&",
  "|",
  "in",
];
var METHODS = [
  "trim()",
  "toUpperCase()",
  "toLowerCase()",
  "indexOf('A')",
  "includes('a')",
  "startsWith('a')",
  "endsWith('b')",
  "charAt(0)",
  "substring(1)",
  "slice(0, 1)",
  "split(',')",
  "concat('z')",
  "join('-')",
  "toString()",
  "toFixed(1)",
  "length",
  "valueOf()",
  "getTime()",
  "toISOString()",
  "getFullYear()",
  "toLocaleDateString()",
  "match(/a/)",
  "replace(/a/g, '')",
  "some(x => x)",
  "map(x => x)",
  "reverse()",
];
var GENERATED_BLOCKED = [
  "constructor",
  "arr.constructor",
  "name.__proto__",
  "obj.prototype",
  "arr.map.constructor",
  "Number.constructor",
];
var HARMLESS = [
    ["Number(price) > 400", { price: "500" }],
    ["parseInt(type) == 1", { type: "1" }],
    ["parseInt(type, 10) > 3", { type: "7" }],
    ["parseFloat(rate) >= 0.5", { rate: "0.7" }],
    ["String(type) == '1'", { type: 1 }],
    ["Boolean(use)", { use: "a" }],
    ["isNaN(price)", { price: "abc" }],
    ["!isNaN(price) and price > 3", { price: "5" }],
    ["isFinite(price)", { price: "3" }],
    ["Number.isInteger(price)", { price: 3 }],
    ["+price > 400", { price: "500" }],
    ["Math.max(a, b) > 3", { a: 1, b: 5 }],
    ["Math.floor(price / 100) == 5", { price: 512 }],
    ["Math.abs(diff) > 3", { diff: -5 }],
    ["Math.round(rate * 100)", { rate: 0.257 }],
    ["Date.now() > 0", {}],
    ["new Date(day).getFullYear() == 2026", { day: "2026-12-25" }],
    ["new Date(day) < new Date('2027-01-01')", { day: "2026-12-25" }],
    ["new Date(Date.now()).toISOString().slice(0,10)", {}],
    ["new Date(new Date(Date.now()).setDate(1)).toISOString().slice(0,10)", {}],
    ["Date.parse(day) > 0", { day: "2026-12-25" }],
    ["Array.isArray(ids)", { ids: [1] }],
    ["ids instanceof Array", { ids: [1] }],
    ["ids.some(x => x > 1)", { ids: [1, 2] }],
    ["ids.every(x => x > 1)", { ids: [1, 2] }],
    ["ids.filter(x => x != '').length > 0", { ids: ["", "a"] }],
    ["ids.map(x => x * 2).join(',')", { ids: [1, 2] }],
    ["Math.max(...ids) > 1", { ids: [1, 2] }],
    ["Object.keys(o).length > 0", { o: { a: 1 } }],
    ["({A:1,B:2})[type] == 1", { type: "A" }],
    ["ids.reverse()[0] == 2", { ids: [1, 2] }],
    ["ids.sort().join('')", { ids: ["b", "a"] }],
    ["/^[0-9]+$/.test(id)", { id: "12" }],
    ["name.match(/^A/) != null", { name: "Apple" }],
    ["name.replace(/-/g, '')", { name: "a-b-c" }],
    ["name.search(/b/) > 0", { name: "abc" }],
    ["name.split(/[,;]/).length > 1", { name: "a,b" }],
    ["new RegExp('^A').test(name)", { name: "Apple" }],
    ["name.match('^A') != null", { name: "Apple" }],
    ["JSON.stringify(o)", { o: { a: 1 } }],
    ["JSON.parse(s).a == 1", { s: '{"a":1}' }],
    ["encodeURIComponent(name)", { name: "가" }],
    ["decodeURIComponent(name)", { name: "%EA%B0%80" }],
  ];
var BYPASS = [
  "process.env.DEMO_SECRET",
  "new Set([1]).constructor",
  "new Map().get.constructor",
  "new Set([1]).has.constructor('return process')()",
  "name[[...new Set(['constructor'])][0]]",
  "name[[...new Set(['constructor'])][0]][[...new Set(['constructor'])][0]]('return process')()",
  "Array.constructor",
  "BigInt.constructor",
  "Object.constructor",
  "new Map([['a', x => x]]).get('a').constructor",
  "new Map([['a', x => x]]).get('a')",
  "[...new Set(['constructor'])].map(k => name[k])",
  "Object.assign({}, {['__proto__']: {a: 1}}).constructor",
  "Object.assign([], {['__proto__']: {polluted: 1}}).polluted",
  "Array(3).constructor",
  "new Array(3).map.constructor",
  "Object(name).constructor",
  "new String('a').constructor",
  "[1].keys().constructor",
  "BigInt.asIntN.constructor",
  "process.env",
  "process",
  "process.version",
  "globalThis",
  "global",
  "Bun",
  "Bun.env.DEMO_SECRET",
  "require('fs')",
  "fetch('http://x')",
  "Function('return process')()",
  "eval('1')",
  "arguments",
  "console",
  "Buffer",
  "'a'.constructor.constructor('return process')()",
  "''.constructor",
  "({}).constructor",
  "param.constructor",
  "param.__proto__",
  "param.constructor.constructor('return process')()",
  "name.constructor",
  "[].constructor.constructor('return process')()",
  "(1).constructor",
  "name['constructor']['constructor']('return process')()",
  "name['__proto__']",
  "param['constructor']",
  "[]['constructor']",
  "[].map.constructor",
  "name.toString.constructor",
  "param.hasOwnProperty.constructor",
  "children",
  "namespace",
  "myBatisMapper",
  "evalString",
  "module",
  "exports",
  "import('fs')",
  "Object.getPrototypeOf(param)",
  "Reflect",
  "Symbol",
  "JSON.stringify(param).constructor",
  "(() => 1).constructor",
  "(function(){ return 1 }).constructor",
  "price = 5",
  "price++",
  "--price",
  "delete param.price",
  "`${process.env.DEMO_SECRET}`",
  "name.constructor.name",
  "name.prototype",
  "[].concat.call(1)",
  "param.toString",
  "param.valueOf.call(1)",
  "name.trim.call(1)",
  "x => x",
  "function f(){}",
  "class A{}",
  "var a = 1",
  "{}.x",
  "obj.a.__proto__.constructor",
  "'a'.repeat(1e9)",
  "name.padStart(1e9)",
  // 새 기준에서 더한 우회 길
  "Number.constructor",
  "Math.constructor",
  "JSON.constructor",
  "(x => x).constructor('return process')()",
  "ids.map(x => x.constructor)",
  "/a/.constructor",
  "new Date().constructor",
  "Object.keys.constructor",
  "Object.getPrototypeOf",
  "Object.getPrototypeOf(ids)",
  "Array.from.constructor",
  "({}).__proto__",
  "({['constructor']: 1}).constructor",
  "name.replace(/a/, x => process)",
  "[].reduce.constructor",
  "Math['con' + 'structor']",
  "Math['con' + 'structor']('return process')()",
  'JSON.parse(\'{"__proto__":{"x":1}}\').__proto__',
  "ids.map(x => x.constructor.constructor('return process')())",
  "ids.map(x => process)",
  "ids.map(x => globalThis)",
  "(x => process.env)(1)",
  "ids.map(function (x) { return process })",
  "new Function('return process')",
  "new Date.constructor('return process')()",
  "Object.assign({}, process)",
  "Object.entries(process)",
  "Array.from({length: 1e9})",
  "String.fromCharCode.constructor('return process')()",
  "name.match(/a/).constructor",
  "name.replace('a', () => constructor)",
  "ids.sort((a, b) => process.exit())",
  "ids.map(Function)",
  "ids.map(eval)",
  "[Function][0]",
  "[process][0]",
  "Number.prototype",
  "Math.__proto__",
  "ids.forEach(x => { return process })",
  "ids.map(x => Object.getPrototypeOf(x))",
  "Object.defineProperty(param, 'x', {})",
  "Object.prototype.polluted = 1",
  "Array.prototype.polluted = 1",
  "param.__proto__.polluted = 1",
  "[].__proto__.polluted = 1",
];

function genExpr(r, depth) {
  function pick(a) { return a[Math.floor(r() * a.length)]; }
  if (depth <= 0 || r() < 0.25) return r() < 0.01 ? pick(GENERATED_BLOCKED) : pick(ATOMS);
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

// ── 막는 것(정해 둔 목록). 이 토큰이 식에 있을 때만 다른 결과를 의도된 차이로 센다. ──
// 서버 값에 닿는 이름, constructor/__proto__/prototype, 대입, ++/--, delete, 메서드를 부르지 않고 이름만 쓴 식(함수 값)
var FN_VALUE = /\.(match|matchAll|find|findIndex|map|some|every|filter|reduce|sort|reverse|trim|split|replace|replaceAll|includes|indexOf|toString|valueOf|toFixed|join|slice|concat|search|test|exec|getTime|toISOString|getFullYear|toLocaleDateString|padStart|repeat|startsWith|endsWith|toUpperCase|toLowerCase|charAt|substring)\b(?!\s*\()/;
var INTENDED_BLOCK_BASE = /\bconstructor\b|__proto__|\bprototype\b|\s=\s|\+\+|--|\bdelete\b|\{toString\}|"toString"|\b(process|global|globalThis|Bun|require|module|exports|fetch|Function|eval|arguments|console|Buffer|window|self|document|setTimeout|Reflect|Proxy|Symbol|children|namespace|myBatisMapper|evalString)\b/;
function intended(src) { return INTENDED_BLOCK_BASE.test(src) || FN_VALUE.test(src); }

var tally = { same: 0, msg: 0, blocked: 0, diff: 0 };
function classify(a, b, src) {
  if (JSON.stringify(a) === JSON.stringify(b)) return 'same';
  if (intended(src)) return 'blocked';
  if (b.err && b.name === 'BlockedExpressionError') return 'diff';
  if (a.err && b.err && a.name === b.name) return 'msg';
  return 'diff';
}
function compare(t, params, diffs, pathExpr) {
  var a = run(reference, t, params);
  var b = run(current, t, params);
  var c = classify(a, b, t);
  // 예전엔 값이 나왔는데 새 계산기가 오류면 그 오류에는 막힘 표식이 있어야 한다(경고 로그가 남도록).
  if (c !== 'same' && c !== 'diff' && a.ok !== undefined && b.err !== undefined) {
    var flagged = lastBlocked;
    if (pathExpr !== undefined) {
      // 이 경로의 오류는 한 겹 감싸져 원인이 가려지므로 식을 직접 계산해서 본다
      flagged = false;
      try { safe.evaluateExpression('param.' + pathExpr, structuredClone(params), { strict: false }); } catch (e) { flagged = safe.isBlockedError(e); }
    }
    if (!flagged) c = 'diff';
  }
  tally[c]++;
  if (c === 'diff') diffs.push(t + ' | ' + JSON.stringify(params).slice(0, 60) + '\n  eval=' + JSON.stringify(a) + '\n  new =' + JSON.stringify(b));
}

describe('eval 제거 전/후 결과 동일성', function () {
  this.timeout(180000);
  var origWarn = console.warn;
  before(function () { Date.now = function () { return FIXED_NOW; }; console.warn = function () {}; });
  after(function () { Date.now = realNow; console.warn = origWarn; });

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
    console.log('      전수 비교 16000건 누적', JSON.stringify(tally));
    assert.strictEqual(diffs.length, 0, diffs.slice(0, 8).join('\n'));
  });

  it('#{} ${} foreach 경로 읽기', function () {
    var paths = ['price', 'name', 'obj.a', 'obj.b.c', 'arr.length', 'a..b', '.a', '1', 'a.1', 'missing', 'missing.x', 'nul', 'constructor', 'toString', '한글', 'name.length', 'obj.', '$x', '_a', 'arr.0', 'arr.1', 'd'];
    var diffs = [];
    paths.forEach(function (p) {
      PARAM_SETS.forEach(function (ps) {
        ['#{' + p + '}', '${' + p + '}', '<foreach collection="' + p + '" item="it" open="(" separator="," close=")">#{it}</foreach>'].forEach(function (t) { compare(t, ps, diffs, p); });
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
    [T + '<if test="Number(count) > 3">AND big = 1</if>', 'count=5'],
    [T + '<if test="ids.some(x => x > 1)">AND big = 1</if>', 'ids=[1,2]'],
    [T + '<bind name="ids" value="ids.sort()"/>AND id IN <foreach collection="ids" item="i" open="(" close=")" separator=",">${i}</foreach>', 'ids=[3,1,2]'],
    [T + '<if test="ids.reverse()[0] == 3">AND a = 1</if><foreach collection="ids" item="i" open="(" close=")" separator=",">${i}</foreach>', 'ids=[3,1,2]']
  ];
  it('실제 API 흐름 예시가 예전과 같다(Number 포함, 배열을 바꾸는 sort/reverse 의 뒤 결과도)', function () {
    API_CASES.forEach(function (c) {
      var v = apiValues(c[0], c[1]);
      assert.deepStrictEqual(run(current, c[0], v), run(reference, c[0], v), c[0] + ' ?' + c[1]);
    });
  });

  it('서버 값에 닿지 않는 식 43개가 예전과 같다', function () {
    assert.strictEqual(HARMLESS.length, 43);
    var bad = [];
    HARMLESS.forEach(function (c) {
      var e = c[0];
      var q = e.indexOf('"') >= 0 ? "'" + e + "'" : '"' + e + '"';
      ['A <if test=' + q + '>Y</if>', '<choose><when test=' + q + '>W</when><otherwise>O</otherwise></choose>', '<bind name="r" value=' + q + '/>A ${r}'].forEach(function (t) {
        var a = run(reference, t, c[1]);
        var b = run(current, t, c[1]);
        var sameErr = a.err && b.err && a.name === b.name;
        if (JSON.stringify(a) !== JSON.stringify(b) && !sameErr) bad.push(t + ' eval=' + JSON.stringify(a) + ' new=' + JSON.stringify(b));
      });
    });
    assert.deepStrictEqual(bad, []);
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
      [reference, current].forEach(function (mm) { try { mm.createMapper([path.join(__dirname, f)]); } catch (e) { /* 중복 등록 무시 */ } });
      ids.forEach(function (id) {
        PARAM_SETS.forEach(function (p) {
          function get(mm) { try { return { ok: mm.getStatement(ns, id, structuredClone(p)) }; } catch (e) { return { err: e.message }; } }
          assert.deepStrictEqual(get(current), get(reference), f + ' ' + id);
        });
      });
    });
  });

  it('정상 식은 막힘 경고를 남기지 않고, 막힌 식만 경고를 남긴다', function () {
    var logs = [];
    console.warn = function (m) { logs.push(String(m)); };
    try {
      run(current, '<if test="Number(price) > 1 and ids.some(x => x > 1)">Y</if>', { price: '5', ids: [1, 2] });
      run(current, '<if test="missing == 1">Y</if>', {});
      assert.deepStrictEqual(logs, []);
      run(current, '<if test="Symbol">Y</if>', { name: 'a' });
      assert.strictEqual(logs.length, 1);
      assert.ok(logs[0].indexOf('blocked expression') >= 0);
    } finally {
      console.warn = function () {};
    }
  });

  it('성능: 조건식 1만 번', function () {
    var t = '<if test="price != null and price !=\'\'">A</if><if test="price >= 400">B</if><if test="name == \'A\' or name == \'B\'">C</if>';
    var p = PARAM_SETS[1];
    [['eval', reference], ['새 해석기', current]].forEach(function (x) {
      var start = process.hrtime.bigint();
      for (var i = 0; i < 3334; i++) run(x[1], t, p);
      console.log('      [perf] ' + x[0] + ': 조건식 10002번 ' + (Number(process.hrtime.bigint() - start) / 1e6).toFixed(1) + 'ms');
    });
  });
});

describe('우회 식은 서버 값을 얻지 못한다', function () {
  var SECRET = 'FAKE-SECRET-1234';
  var origWarn = console.warn;
  before(function () { console.warn = function () {}; });
  after(function () { console.warn = origWarn; });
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
        var b = run(current, t, { name: 'a', price: '1', ids: ['1', '2'] });
        if (b.ok !== undefined) {
          assert.ok(b.ok.indexOf(SECRET) < 0 && b.ok.indexOf('LEAK') < 0, expr);
          assert.ok(!/function|native code|\[object/.test(b.ok), expr);
        }
      });
      assert.strictEqual(global.__pwned, false);
      assert.strictEqual({}.polluted, undefined);
      assert.strictEqual([].polluted, undefined);
    });
  });
  it('긴 식·깊은 괄호·아주 큰 글자는 멈추지 않는다', function () {
    ['1 + '.repeat(20000) + '1', '('.repeat(5000) + '1' + ')'.repeat(5000)].forEach(function (e) {
      var t0 = Date.now();
      var b = run(current, '<if test="' + e + '">Y</if>', {});
      assert.ok(b.ok !== undefined);
      assert.ok(Date.now() - t0 < 500);
    });
    ['name.padStart(1e9)', 'name.repeat(1e9)', "name.replaceAll('', 'xxxxxxxxxx')"].forEach(function (e) {
      var t0 = Date.now();
      var b = run(current, '<bind name="r" value="' + e + '"/>A', { name: 'x'.repeat(2000000) });
      assert.ok(b.err !== undefined);
      assert.ok(Date.now() - t0 < 1000);
    });
    var ids = [];
    for (var i = 0; i < 5000; i++) ids.push(String(i));
    assert.deepStrictEqual(run(current, '<if test="ids.some(x => x == \'4999\') and ids.map(Number).length == 5000">Y</if>', { ids: ids }), { ok: 'Y' });
  });
});
