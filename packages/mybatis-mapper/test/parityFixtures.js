// mybatis 조건식 호환 검사용 자료. diatom 저장소 src/ai-service/src/utils/mybatis.parity.fixtures.ts 와 같은 내용이다.
/* eslint-disable */
const RARE = [
  ['new Set(ids).size > 1', { ids: [1, 2] }], ["[...new Set(ids)].join(',')", { ids: [1, 1, 2] }], ["Array.from(new Set(ids)).join(',')", { ids: [1, 1, 2] }],
  ['new Set(ids).has(3)', { ids: [1, 3] }], ['new Map([[1,2]]).size == 1', {}],
  ["new Array(3).fill('?').join(',')", {}], ["Array(3).fill('?').join(',')", {}], ["Array(ids.length).fill('?').join(',')", { ids: [1, 2] }],
  ['BigInt(no) > 3n', { no: '12345678901234567890' }], ['Object(name) != null', { name: 'a' }],
  ['escape(name)', { name: 'a b' }], ['unescape(name)', { name: 'a%20b' }], ['btoa(name)', { name: 'ab' }], ['atob(name)', { name: 'YWI=' }],
  ["new Intl.NumberFormat('ko-KR').format(price)", { price: 12345 }], ['price.toLocaleString()', { price: 12345 }],
  ['Object.entries(o).filter(([k, v]) => v > 1).length > 0', { o: { a: 1, b: 2 } }], ['ids.filter((x = 0) => x > 1).length', { ids: [1, 2] }],
  ['ids.map(function(x){ var y = x * 2; return y }).join()', { ids: [1, 2] }], ['ids.map(x => { return x * 2 }).join()', { ids: [1, 2] }],
  ['ids.map(x => { const y = x * 2; return y }).join()', { ids: [1, 2] }], ['(function(){ return 1 })() == 1', {}], ['(() => 1)() == 1', {}], ['(x => x > 1)(price)', { price: 5 }],
  ['Object.assign({}, o, {b:2}).b == 2', { o: { a: 1 } }], ['[...ids.keys()].join()', { ids: [5, 6] }], ['[...ids.entries()].length', { ids: [5, 6] }], ['Object.values(o).includes(1)', { o: { a: 1 } }],
  ['Number.parseFloat(price).toFixed(2)', { price: '1.234' }], ["new String(name) == 'a'", { name: 'a' }], ['new Number(price) > 3', { price: '5' }], ['new Boolean(use) == true', { use: 1 }],
  ["name.split('').reverse().join('')", { name: 'abc' }], ["[a, b].filter(Boolean).join(' AND ')", { a: 'x', b: '' }], ["name.replace(/(\\w)(\\w)/, '$2$1')", { name: 'ab' }], ["name.replace(/a/g, m => m.toUpperCase())", { name: 'aba' }],
  ["name.normalize('NFC')", { name: '가' }], ["'abc'.localeCompare(name) == 0", { name: 'abc' }], ["String.raw`a${name}`", { name: 'b' }], ["Object.is(price, 3)", { price: 3 }],
  ['Object.freeze(o).a == 1', { o: { a: 1 } }], ['Object.getOwnPropertyNames(o).length == 1', { o: { a: 1 } }], ['Math.sumPrecise ? 1 : 2', {}], ['new Date().getTimezoneOffset() <= 0', {}], ["new Date(day).toLocaleDateString('ko-KR')", { day: '2026-12-25' }],
  ['new Error(name).message', { name: 'a' }], ['new URLSearchParams(q).get("a")', { q: 'a=1' }], ["new URL(u).hostname", { u: 'http://a.b/c' }],
  ['new Function("return 1")() == 1', {}], ['performance != null', {}], ['navigator != null', {}], ['crypto != null', {}],
  ['if (price > 3) { 1 } else { 0 }', { price: 5 }], ['var z = 3; z > 2', {}], ['let z = price; z > 2', { price: 5 }], ['x = 5', {}], ['param.y = 5', {}], ['param.price++ > 3', { price: 5 }], ['delete param.price', { price: 5 }],
];
const IDIOM_TESTS = [
  `name != null and name != ''`, `name != null and name != &quot;&quot;`, `name != null &amp;&amp; name != ''`, `name == null or name == ''`, `name != null and name.trim() != ''`,
  `name != null and name.length > 0`, `name.length() > 0`, `!name.isEmpty()`, `name eq 'A'`, `name neq null`, `price gt 3`, `price &gt; 3`, `price &gt;= 3 and price &lt; 10`, `price lt 10`,
  `type == 'Y'.toString()`, `'Y'.equals(type)`, `type.equals('Y')`, `type.equalsIgnoreCase('y')`, `type == "Y"`, `type === 'Y'`, `type !== 'Y'`, `!(type == 'Y')`, `not type`, `type in ('A','B')`,
  `ids != null and ids.length > 0`, `ids != null and ids.size() > 0`, `ids.size > 0`, `ids`, `!ids`, `ids.length`, `ids.includes('1')`, `ids.indexOf(1) &gt; -1`, `ids.contains(1)`, `_parameter != null`, `param.name`,
  `flag`, `!flag`, `flag == true`, `flag == 'true'`, `flag != false`, `flag == 1`, `flag == '1'`,
  `price + 1 > 3`, `price * 2 == 10`, `price % 2 == 0`, `(price > 1 and price < 10) or name == 'A'`, `price > 1 AND price < 10`, `price > 1 OR name == 'A'`, `price > 1 or name == 'A' and type == 'Y'`,
  `start != null and end != null`, `start &lt; end`, `start.substring(0, 4) == '2026'`, `start.replace('-', '') > '20260101'`, `start.split('-')[0] == '2026'`, `new Date(start) &lt; new Date(end)`,
  `user.name == 'A'`, `user != null and user.name != null`, `user.tags.length > 0`, `user['name'] == 'A'`, `user?.name == 'A'`, `(name ?? '') != ''`, `name ? true : false`,
  `typeof name != 'undefined'`, `typeof name == 'string'`, `name === undefined`, `name == undefined`, `price != null and price != '' and Number(price) > 3`, `isNaN(price)`, `parseInt(price) == 5`,
  `type == 'name'`, `name == 'type'`, `name1 != null`, `name_1 != null`, `이름 != null`, `이름 == '가'`, `type == '이름'`, `$x != null`, `_x != null`, ``, ` `, `1 == 1`, `true`, `false`, `null`,
];
const IDIOM_BINDS = [`'%' + name + '%'`, `name + '%'`, `name == null ? '' : name`, `name.toUpperCase()`, `(page - 1) * size`, `price * 1.1`, `"'" + name + "'"`, `ids.join(',')`, `ids.map(i =&gt; "'" + i + "'").join(',')`, `name.split(',').map(s =&gt; s.trim()).join('|')`, `new Date(start).getTime()`, `start.replace(/-/g, '')`, `name || '없음'`, `이름 + '%'`];
const IDIOM_VALS = [
  undefined, {}, { name: 'A', type: 'Y', price: 5, flag: true, ids: [1, 2], start: '2026-01-01', end: '2026-12-31', user: { name: 'A', tags: ['a'] }, page: 2, size: 10, 이름: '가', name1: 'x', name_1: 'y', $x: 1, _x: 1 },
  { name: '', type: '', price: '', flag: '', ids: '', start: '', end: '', user: '', page: '', size: '', 이름: '' }, { name: null, type: null, price: null, flag: null, ids: null, start: null, end: null, user: null, page: null, size: null, 이름: null },
  { name: 'type', type: 'name', price: '5', flag: 'true', ids: ['1', '2'], start: '20260101', end: '20261231', user: { name: 'B', tags: [] }, page: '3', size: '20', 이름: "가'나" }, { name: 'a b,c', type: 'y', price: '05', flag: 1, ids: [], start: 0, end: 1, user: {}, page: 0, size: 0 },
  { name: 5, type: 1, price: 0, flag: false, ids: '1,2', start: '2026', end: '2025', user: 'A' }, { name: 'A' }, { type: 'A', price: 3.5, flag: '1' }, { name: ['A'], type: ['Y'], price: [5], flag: [], ids: [[1]], user: [{ name: 'A' }] }, { name: "O'Reilly", type: '가', price: -1, flag: '0', ids: [null, ''] },
];
module.exports = { RARE, IDIOM_TESTS, IDIOM_BINDS, IDIOM_VALS };
