var assert = require('assert');
var mybatisMapper = require('../');
var safeExpr = require('../lib/safeExpr');

describe('Safe expression evaluator (no eval)', function () {
  it('supports normal test expressions', function () {
    var p = { name: 'Fuji', price: 500, category: 'x', empty: '' };
    assert.strictEqual(safeExpr.evaluate("name == 'Jonathan' or name == 'Fuji'", p), true);
    assert.strictEqual(safeExpr.evaluate("price >= 400 and category != null and category !=''", p), true);
    assert.strictEqual(safeExpr.evaluate("empty != ''", p), false);
    assert.strictEqual(safeExpr.evaluate("'%' + name + '%'", p), '%Fuji%');
    assert.strictEqual(safeExpr.evaluate('name.length > 2', p), true);
    assert.strictEqual(safeExpr.evaluate('"fuji".equalsIgnoreCase( name )', p), true);
  });
  it('missing parameter throws like before', function () {
    assert.throws(function () { safeExpr.evaluate('missing == 1', {}); }, ReferenceError);
  });
  it('rejects code execution attempts', function () {
    var bad = [
      "process.mainModule.require('child_process').execSync('id')",
      "this.constructor.constructor('return process')()",
      "name.constructor.constructor('return process')()",
      "name.toString()",
      "(function(){})()",
      "name['constructor']",
      "a = 1",
      "require('fs')"
    ];
    bad.forEach(function (e) {
      assert.throws(function () { safeExpr.evaluate(e, { name: 'x' }); }, undefined, e);
    });
  });
  it('malicious <if test> is not executed and treated as false', function () {
    global.__pwned = false;
    var xml = '<?xml version="1.0"?><mapper namespace="s"><select id="q">SELECT 1<if test="global.__pwned = true">, 2</if><if test="(global.__pwned = true) || 1">, 3</if></select></mapper>';
    mybatisMapper.createMapper([xml]);
    var sql = mybatisMapper.getStatement('s', 'q', {});
    assert.strictEqual(global.__pwned, false);
    assert.ok(!/2|3/.test(sql.replace('SELECT 1', '')));
  });
});
