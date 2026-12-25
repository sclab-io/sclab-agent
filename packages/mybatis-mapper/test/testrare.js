// 드물게 쓰는 식과 실제 SQL 에서 흔한 모양의 식이 예전 eval 과 같은지 견주고,
// 다른 경우는 모두 "막힘 표식"이 붙어 경고 로그가 남는지 확인한다.
// diatom 저장소 src/ai-service/src/utils/mybatis.rare.test.ts 와 같은 내용이다.
var assert = require('assert');
var reference = require('./reference');
var current = require('../');
var safe = require('../lib/safeExpression');
var F = require('./parityFixtures');

var FIXED_NOW = Date.UTC(2026, 11, 25, 1, 2, 3);
var realNow = Date.now;
var seq = 0;

function get(m, sql, params) {
  var id = 'q' + (seq++);
  try {
    m.createMapper(['<?xml version="1.0"?><mapper namespace="api"><select id="' + id + '">' + sql + '</select></mapper>']);
    return m.getStatement('api', id, params === undefined ? undefined : structuredClone(params)).replace(/\s+/g, ' ').trim();
  } catch (e) {
    return '오류:' + e.name;
  }
}
function quote(t) { return t.indexOf('"') >= 0 ? "'" + t.replace(/'/g, '&apos;') + "'" : '"' + t + '"'; }

// 식 하나를 계산기에 직접 넣어 막힘 표식이 붙는지 본다(and/or 와 변수 이름은 mybatis 처럼 바꿔 준다). 계산되면 null.
function blockedFlag(expr, p) {
  var src = expr.replace(/\sand\s/gi, ' && ').replace(/\sor\s/gi, ' || ');
  Object.keys(p).forEach(function (k) {
    src = src.replace(new RegExp('(^|[^a-zA-Z0-9_])(' + k + ')(?=[^a-zA-Z0-9_]|$)', 'g'), '$1param.$2');
  });
  try {
    safe.evaluateExpression(src, structuredClone(p), { strict: false });
    return null;
  } catch (e) {
    return safe.isBlockedError(e);
  }
}

describe('드문 식: 예전 eval 과 같거나, 다르면 막힘 경고가 남는다', function () {
  var origWarn = console.warn;
  before(function () { Date.now = function () { return FIXED_NOW; }; console.warn = function () {}; });
  after(function () { Date.now = realNow; console.warn = origWarn; });

  it('RARE 식 (if/when/bind)', function () {
    var silent = [];
    var differ = 0;
    F.RARE.forEach(function (c) {
      var expr = c[0], p = c[1], q = quote(expr);
      [
        '<if test=' + q + '>참</if>',
        '<choose><when test=' + q + '>참</when><otherwise>거짓</otherwise></choose>',
        '<bind name="zz" value=' + q + '/>${zz}'
      ].forEach(function (t) {
        var a = get(reference, t, p);
        var b = get(current, t, p);
        if (a === b) return;
        differ++;
        if (blockedFlag(expr, p) !== true) silent.push(expr + ' | ' + a + ' | ' + b);
      });
    });
    assert.deepStrictEqual(silent, []);
    assert.ok(differ > 0);
  });

  it('새로 지원하는 식은 예전과 같은 결과', function () {
    [
      ['new Set(ids).size > 1', { ids: [1, 2] }],
      ["[...new Set(ids)].join(',')", { ids: [1, 1, 2] }],
      ["Array.from(new Set(ids)).join(',')", { ids: [1, 1, 2] }],
      ["new Map([['a', 1]]).get('a') == 1", {}],
      ["Array(3).fill('?').join(',')", {}],
      ["new Array(3).fill('?').join(',')", {}],
      ['BigInt(no) > 3n', { no: '12345678901234567890' }],
      ['Object(name) != null', { name: 'a' }],
      ['escape(name)', { name: 'a b' }],
      ['btoa(name)', { name: 'ab' }],
      ['atob(name)', { name: 'YWI=' }],
      ["new String(name) == 'a'", { name: 'a' }],
      ['new Number(price) > 3', { price: '5' }],
      ['Object.is(price, 3)', { price: 3 }],
      ['ids.filter((x = 0) => x > 1).length', { ids: [1, 2] }],
      ['Object.assign({}, param.obj, {b:2}).b == 2', { obj: { a: 1 } }]
    ].forEach(function (c) {
      var t = '<bind name="zz" value="' + c[0] + '"/>${zz}';
      var a = get(reference, t, c[1]);
      assert.ok(a.indexOf('오류') !== 0, c[0] + ' -> ' + a);
      assert.strictEqual(get(current, t, c[1]), a, c[0]);
    });
  });

  it('서버 JS 에 있지만 지원하지 않는 이름은 오류 종류는 그대로 두고 막힘 표식이 붙는다', function () {
    ['Intl', 'URL', 'URLSearchParams', 'performance', 'navigator', 'crypto', 'Error',
      "new Intl.NumberFormat('ko-KR').format(1)", "new URL('http://a').hostname", "new Error('a').message"].forEach(function (e) {
      assert.throws(function () { safe.evaluateExpression(e, {}, { strict: false }); }, function (err) { return safe.isBlockedError(err); }, e);
    });
    assert.throws(function () { safe.evaluateExpression('nothingHere', {}, { strict: false }); }, function (err) {
      return err.name === 'ReferenceError' && !safe.isBlockedError(err);
    });
  });

  it('끝까지 막는 문법도 경고가 남는다', function () {
    ['if (1) { 2 }', 'var z = 3; z > 2', 'let z = 1; z', 'x = 5', 'param.y = 5', '(() => 1)() == 1', '(function(){ return 1 })()',
      'String.raw`a`', 'param.ids.map(x => { const y = x; return y })', 'Array.isArray.call(1)', 'Object.freeze({})', 'BigInt.asIntN(8, 255n)'].forEach(function (e) {
      assert.throws(function () { safe.evaluateExpression(e, { ids: [1] }, { strict: false }); }, function (err) { return safe.isBlockedError(err); }, e);
    });
  });

  it('Object.assign 은 __proto__ 키로 프로토타입을 바꾸지 않는다', function () {
    assert.strictEqual(safe.evaluateExpression("Object.assign({}, {['__proto__']: {a: 1}}).a", {}, { strict: false }), undefined);
    assert.strictEqual({}.a, undefined);
  });

  it('아주 큰 Array·BigInt 는 서버를 멈추지 않고 막힘 표식이 붙는다', function () {
    ['Array(1e9)', 'new Array(2e6)', '10n ** 100000000n', '1n << 100000000n', '[...new Set([1])].concat(Array(5e6))'].forEach(function (e) {
      assert.throws(function () { safe.evaluateExpression(e, {}, { strict: false }); }, function (err) { return safe.isBlockedError(err); }, e);
    });
  });
});

describe('실제 SQL 에서 흔한 모양: 예전과 같은 결과', function () {
  this.timeout(120000);
  var origWarn = console.warn;
  before(function () { Date.now = function () { return FIXED_NOW; }; console.warn = function () {}; });
  after(function () { Date.now = realNow; console.warn = origWarn; });
  var T = 'SELECT * FROM t WHERE 1=1 ';

  it('조건식·bind·foreach·#{}·${} x 값', function () {
    var diff = [];
    var all = 0;
    function cmp(label, sql) {
      F.IDIOM_VALS.forEach(function (v) {
        all++;
        var a = get(reference, sql, v);
        var b = get(current, sql, v);
        if (a !== b) diff.push(label + ' ' + JSON.stringify(v) + ' ' + a + ' / ' + b);
      });
    }
    F.IDIOM_TESTS.forEach(function (t) {
      var q = quote(t);
      cmp('if ' + t, T + '<if test=' + q + '>AND a = 1</if>');
      cmp('when ' + t, T + '<choose><when test=' + q + '>AND a = 1</when><otherwise>AND b = 1</otherwise></choose>');
    });
    F.IDIOM_BINDS.forEach(function (b) {
      var q = quote(b);
      cmp('bind# ' + b, '<bind name="q" value=' + q + '/>' + T + 'AND x = #{q}');
      cmp('bind$ ' + b, '<bind name="q" value=' + q + '/>' + T + 'AND x = ${q}');
    });
    ['ids', 'user.tags', 'param.ids', "ids.split(',')", 'ids.filter(x =&gt; x)', 'missing'].forEach(function (c) {
      cmp('foreach ' + c, T + 'AND id IN <foreach collection="' + c + '" item="i" index="k" open="(" close=")" separator=",">#{i}</foreach>');
    });
    ['name', 'user.name', 'ids[0]', 'user.tags[0]', 'price', '이름', 'missing', 'user.a.b'].forEach(function (e) {
      cmp('#{} ' + e, T + 'AND a = #{' + e + '}');
      cmp('${} ' + e, T + 'AND a = ${' + e + '}');
    });
    assert.ok(all > 2000);
    assert.deepStrictEqual(diff, []);
  });
});
