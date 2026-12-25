var assert = require('assert');
var mybatisMapper = require('../');
var safeExpression = require('../lib/safeExpression');

var seq = 0;
function sql(inner, params) {
  var ns = 'safe' + (seq++);
  mybatisMapper.createMapper(['<?xml version="1.0"?><mapper namespace="' + ns + '"><select id="q">' + inner + '</select></mapper>']);
  return mybatisMapper.getStatement(ns, 'q', params);
}

describe('Safe expression evaluator (no eval)', function () {
  it('supports normal test expressions', function () {
    var p = { name: 'Fuji', price: 500, category: 'x', empty: '' };
    assert.strictEqual(sql("A<if test=\"name == 'Jonathan' or name == 'Fuji'\">1</if>", p), 'A1');
    assert.strictEqual(sql("A<if test=\"price >= 400 and category != null and category !=''\">1</if>", p), 'A1');
    assert.strictEqual(sql("A<if test=\"empty != ''\">1</if>", p), 'A');
    assert.strictEqual(sql("A<if test=\"name.length > 2\">1</if>", p), 'A1');
    assert.strictEqual(sql("<bind name=\"x\" value=\"'%' + name + '%'\"/>A#{x}", p), "A'\\%Fuji\\%'");
  });
  it('missing parameter throws like before', function () {
    assert.throws(function () { safeExpression.evaluateExpression('missing == 1', {}, { strict: false }); }, ReferenceError);
  });
  it('rejects code execution attempts', function () {
    var bad = [
      "process.mainModule.require('child_process').execSync('id')",
      "this.constructor.constructor('return process')()",
      "name.constructor.constructor('return process')()",
      '(function(){})()',
      "name['constructor']",
      'a = 1',
      "require('fs')"
    ];
    bad.forEach(function (e) {
      assert.throws(function () { safeExpression.evaluateExpression(e, { name: 'x' }, { strict: false }); }, undefined, e);
    });
  });
  it('malicious <if test> is not executed and treated as false', function () {
    global.__pwned = false;
    var out = sql('SELECT 1<if test="global.__pwned = true">, 2</if><if test="(global.__pwned = true) || 1">, 3</if>', {});
    assert.strictEqual(global.__pwned, false);
    assert.ok(!/2|3/.test(out.replace('SELECT 1', '')));
  });
});
