import { isEmpty, getPlaceHolders, replaceString, hasSql } from './util';

describe('util', () => {
  describe('isEmpty', () => {
    test('returns true for null, undefined, empty string, empty object', () => {
      expect(isEmpty(null as any)).toBe(true);
      expect(isEmpty(undefined as any)).toBe(true);
      expect(isEmpty('')).toBe(true);
      expect(isEmpty({})).toBe(true);
    });

    test('returns false for non-empty values', () => {
      expect(isEmpty('text')).toBe(false);
      expect(isEmpty(0)).toBe(false);
      expect(isEmpty({ a: 1 })).toBe(false);
    });
  });

  describe('getPlaceHolders', () => {
    test('extracts placeholders from string', () => {
      const sql = 'SELECT ${id}, #{name} FROM table';
      expect(getPlaceHolders(sql)).toEqual(['id', 'name']);
    });

    test('returns empty array when no placeholders', () => {
      expect(getPlaceHolders('SELECT *')).toEqual([]);
    });
  });

  describe('replaceString', () => {
    test('replaces placeholders with values', () => {
      const sql = 'SELECT ${id}, #{name}';
      const map = { id: '1', name: 'John' };
      expect(replaceString(sql, map)).toBe('SELECT 1, John');
    });

    test('leaves unmatched placeholders unchanged', () => {
      const sql = 'SELECT ${id}, #{age}';
      const map = { id: '2' };
      expect(replaceString(sql, map)).toBe('SELECT 2, undefined');
    });
  });

  describe('hasSql', () => {
    test('detects SQL injection patterns', () => {
      expect(hasSql('1 OR 1=1')).toBe(true);
      expect(hasSql("'; DROP TABLE users; --")).toBe(true);
    });

    test('returns false for safe strings', () => {
      expect(hasSql('normaltext')).toBe(false);
    });
  });
});

import { safeReplaceString, assertSafeMybatisParams, UnsafeParamError } from './util';

describe('safe parameter substitution (H-3)', () => {
  test('quoted placeholder: quotes are doubled, normal values unchanged', () => {
    expect(safeReplaceString("SELECT * FROM t WHERE a = '#{x}'", { x: "o'brien" })).toBe("SELECT * FROM t WHERE a = 'o''brien'");
    expect(safeReplaceString('SELECT * FROM t WHERE a = \'${x}\' AND b = "${y}"', { x: 'abc', y: 'd e' })).toBe(
      'SELECT * FROM t WHERE a = \'abc\' AND b = "d e"',
    );
    expect(safeReplaceString("LIKE '%#{x}%'", { x: '한글 값' })).toBe("LIKE '%한글 값%'");
  });

  test('quoted placeholder: classic breakout stays inside the literal; backslash rejected', () => {
    const out = safeReplaceString("WHERE a = '#{x}'", { x: "1' OR '1'='1" });
    expect(out).toBe("WHERE a = '1'' OR ''1''=''1'");
    expect(() => safeReplaceString("WHERE a = '#{x}'", { x: "\\' OR 1=1 --" })).toThrow(UnsafeParamError);
  });

  test('bare placeholder: only safe tokens', () => {
    expect(safeReplaceString('WHERE id = #{id} AND n IN (${ids}) ORDER BY ${col}', { id: 5, ids: '1,2,3', col: 'created_at' })).toBe(
      'WHERE id = 5 AND n IN (1,2,3) ORDER BY created_at',
    );
    for (const bad of ['1 OR 1=1', '1;DROP TABLE t', '1/**/OR/**/1', '(select 1)', "1'", '-- x']) {
      expect(() => safeReplaceString('WHERE id = #{id}', { id: bad })).toThrow(UnsafeParamError);
    }
  });

  test('mybatis mode: only ${} values are checked', () => {
    expect(() => assertSafeMybatisParams('WHERE a = #{x} ORDER BY ${c}', { x: "1' OR 1=1", c: 'name' })).not.toThrow();
    expect(() => assertSafeMybatisParams('ORDER BY ${c}', { c: 'name; DROP TABLE t' })).toThrow(UnsafeParamError);
    expect(() => assertSafeMybatisParams("WHERE a = '${c}'", { c: "x' OR '1'='1" })).toThrow(UnsafeParamError);
    expect(() => assertSafeMybatisParams('ORDER BY ${o.col}', { o: { col: 'x y' } })).toThrow(UnsafeParamError);
  });
});

describe('backslash handling per DB dialect (H-3)', () => {
  test('rejected for backslash-escape dialects, allowed otherwise', () => {
    expect(() => safeReplaceString("WHERE p = '#{x}'", { x: 'C:\\dir' }, true)).toThrow(UnsafeParamError);
    expect(safeReplaceString("WHERE p = '#{x}'", { x: 'C:\\dir' }, false)).toBe("WHERE p = 'C:\\dir'");
    expect(() => assertSafeMybatisParams("WHERE p = '${x}'", { x: 'C:\\dir' }, true)).toThrow(UnsafeParamError);
    expect(() => assertSafeMybatisParams("WHERE p = '${x}'", { x: 'C:\\dir' }, false)).not.toThrow();
  });
});
