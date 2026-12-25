// 이 파일은 diatom 저장소 src/ai-service/src/utils/safeExpression.ts 를 CommonJS 로 옮긴 것이다(내용 동일).
// 한쪽을 고치면 다른 쪽도 같이 고칠 것. 이 저장소에서는 느슨한(non-strict) 모드로 부른다.
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BlockedExpressionError = exports.MAX_NESTING_DEPTH = exports.MAX_EXPRESSION_LENGTH = void 0;
exports.isBlockedError = isBlockedError;
exports.evaluateExpression = evaluateExpression;
exports.createBlockedWarner = createBlockedWarner;
/**
 * MyBatis 조건식(`<if test>`, `<when test>`, `<bind value>`, `<foreach collection>`, `#{}`/`${}`)을
 * eval 없이 계산하는 해석기.
 *
 * ※ 같은 계산기가 sclab-agent(db-agent) 저장소 `packages/mybatis-mapper/lib/safeExpression.js` 에 있다
 *   (이 파일을 CommonJS 로 옮긴 것). 한쪽을 고치면 다른 쪽도 같이 고칠 것.
 *
 * 식을 acorn 으로 읽어 AST 로 만든 뒤, 허락한 노드만 **실제 JS 연산자·내장 메서드**로 계산한다.
 * 그래서 문자열/숫자 비교, null·undefined, NaN, `+` 이어 붙이기, Number()·Math·Date·정규식·배열 메서드가 eval 과 똑같이 동작한다.
 *
 * 막는 것(eval 과 일부러 다르게 한 것 — 서버 값에 닿거나 서버 상태를 바꾸는 것):
 *  - 서버 값에 닿는 이름: process, global, globalThis, Bun, require, module, exports, fetch, Function, eval, import,
 *    arguments, console, Buffer, 함수 안 지역 변수(children, namespace, myBatisMapper, evalString) 등 → ReferenceError 와 같은 오류.
 *    그 밖의 모르는 이름도 JS 에서 정의되지 않은 이름과 같은 ReferenceError 다.
 *  - `constructor`, `__proto__`, `prototype` 등 속성 읽기, 함수 값이 밖으로 나오는 것.
 *  - 대입, `++`·`--`, delete, new(Date·RegExp 만 허용), 문장(반복문·var·함수 선언), 태그드 템플릿, 클래스, async/generator.
 *  - 메서드 호출은 내장 값(문자열·숫자·배열·Date·RegExp·평범한 객체)의 표에 있는 이름만, 전역 함수와 Math·Number·Date·JSON·Object·Array·String
 *    묶음은 고정된 표의 이름만.
 *  - 아주 긴 식, 깊은 괄호, 계산 횟수(200만 노드), 아주 긴 글자·배열을 만드는 식.
 *
 * 함수 값은 바깥으로 나오지 않는다. 화살표 함수·함수 식은 표에 있는 메서드(map·filter·replace 등)의 인자로만 쓸 수 있다.
 */
const acorn = require("acorn");
/** 식 최대 길이(글자). 정상 조건식은 수십~수백 자다. */
exports.MAX_EXPRESSION_LENGTH = 10000;
/** 괄호·대괄호·중괄호 최대 중첩 깊이 */
exports.MAX_NESTING_DEPTH = 200;
/** 계산 재귀 최대 깊이 */
const MAX_EVAL_DEPTH = 1000;
/** 한 번의 계산에서 실행할 노드 최대 수(반복 콜백 포함). 값이 수천 개인 배열의 some/map 도 통과하는 크기 */
const MAX_EVAL_NODES = 2000000;
/** 연산 결과 글자 최대 길이 */
const MAX_STRING_LENGTH = 10000000;
/** 연산 결과 배열 최대 길이 */
const MAX_ARRAY_LENGTH = 1000000;
/** repeat/padStart/padEnd 가 만들 수 있는 최대 길이 */
const MAX_PAD_LENGTH = 1000000;
/** BigInt 연산 결과의 최대 비트 수 */
const BIGINT_MAX_BITS = 1000000n;
/** 파싱 결과 캐시 최대 개수(메모리 한도) */
const MAX_CACHE_ENTRIES = 500;
/** 허락하지 않은 구문·속성·메서드를 썼을 때 */
class BlockedExpressionError extends Error {
    constructor(message) {
        super(message);
        this.blocked = true;
        this.name = "BlockedExpressionError";
    }
}
exports.BlockedExpressionError = BlockedExpressionError;
/** 서버 값에 닿는 이름을 썼을 때. JS 에서 정의되지 않은 이름을 쓴 것과 같은 ReferenceError 다(blocked 표식만 더한다). */
class BlockedReferenceError extends ReferenceError {
    constructor() {
        super(...arguments);
        this.blocked = true;
    }
}
/** 크기 한도를 넘었을 때. RangeError 와 같은 종류에 blocked 표식을 더한다. */
class BlockedRangeError extends RangeError {
    constructor() {
        super(...arguments);
        this.blocked = true;
    }
}
/** 막힌 식(차단) 오류인지 */
function isBlockedError(err) {
    return (typeof err === "object" &&
        err !== null &&
        err.blocked === true);
}
/** 서버 값에 닿는 이름. 쓰면 ReferenceError 와 같게 막는다. */
const BLOCKED_NAMES = new Set([
    "process",
    "global",
    "globalThis",
    "Bun",
    "require",
    "module",
    "exports",
    "fetch",
    "Function",
    "eval",
    "import",
    "arguments",
    "console",
    "Buffer",
    "window",
    "self",
    "document",
    "setTimeout",
    "setInterval",
    "setImmediate",
    "queueMicrotask",
    "structuredClone",
    "Reflect",
    "Proxy",
    "Symbol",
    "WebAssembly",
    "Atomics",
    "SharedArrayBuffer",
    "__dirname",
    "__filename",
    // mybatis.ts 함수 안 지역 변수
    "children",
    "namespace",
    "myBatisMapper",
    "evalString",
]);
const BLOCKED_KEYS = new Set([
    "constructor",
    "__proto__",
    "prototype",
    "__defineGetter__",
    "__defineSetter__",
    "__lookupGetter__",
    "__lookupSetter__",
]);
function names(text) {
    return new Set(text.split(/\s+/).filter(Boolean));
}
const STRING_METHODS = names(`
  at charAt charCodeAt codePointAt concat endsWith includes indexOf isWellFormed lastIndexOf localeCompare match matchAll
  normalize padEnd padStart repeat replace replaceAll search slice split startsWith substr substring toLocaleLowerCase
  toLocaleUpperCase toLowerCase toString toUpperCase toWellFormed trim trimEnd trimLeft trimRight trimStart valueOf
`);
const NUMBER_METHODS = names("toExponential toFixed toLocaleString toPrecision toString valueOf");
const BOOLEAN_METHODS = names("toString valueOf");
const BIGINT_METHODS = names("toString valueOf toLocaleString");
const ARRAY_METHODS = names(`
  at concat copyWithin every fill filter find findIndex findLast findLastIndex flat flatMap forEach includes indexOf join
  lastIndexOf map pop push reduce reduceRight reverse shift slice some sort splice toLocaleString toReversed toSorted
  toSpliced toString unshift with valueOf keys values entries
`);
const SET_METHODS = names(`
  add clear delete entries forEach has keys values toString valueOf toLocaleString union intersection difference
  symmetricDifference isSubsetOf isSupersetOf isDisjointFrom
`);
const MAP_METHODS = names(`
  clear delete entries forEach get has keys set values toString valueOf toLocaleString
`);
const DATE_METHODS = names(`
  getDate getDay getFullYear getHours getMilliseconds getMinutes getMonth getSeconds getTime getTimezoneOffset getUTCDate
  getUTCDay getUTCFullYear getUTCHours getUTCMilliseconds getUTCMinutes getUTCMonth getUTCSeconds getYear setDate
  setFullYear setHours setMilliseconds setMinutes setMonth setSeconds setTime setUTCDate setUTCFullYear setUTCHours
  setUTCMilliseconds setUTCMinutes setUTCMonth setUTCSeconds setYear toDateString toISOString toJSON toLocaleDateString
  toLocaleString toLocaleTimeString toString toTimeString toUTCString valueOf
`);
const REGEXP_METHODS = names("exec test toString");
const OBJECT_METHODS = names("hasOwnProperty toString valueOf toLocaleString");
/** 전역 함수. 표에 있는 이름만 부를 수 있고, 식이 준 이름으로 전역을 뒤지지 않는다. */
const GLOBAL_FUNCTIONS = {
    Number: (...a) => Number(...a),
    String: (...a) => String(...a),
    Boolean: (...a) => Boolean(...a),
    parseInt: (...a) => parseInt(...a),
    parseFloat: (...a) => parseFloat(...a),
    isNaN: (...a) => isNaN(...a),
    isFinite: (...a) => isFinite(...a),
    encodeURIComponent: (...a) => encodeURIComponent(...a),
    decodeURIComponent: (...a) => decodeURIComponent(...a),
    encodeURI: (...a) => encodeURI(...a),
    decodeURI: (...a) => decodeURI(...a),
    escape: (...a) => escape(...a),
    unescape: (...a) => unescape(...a),
    btoa: (...a) => btoa(...a),
    atob: (...a) => atob(...a),
    BigInt: (...a) => BigInt(...a),
    Object: (...a) => Object(a[0]),
    Array: (...a) => {
        if (a.length === 1 && typeof a[0] === "number" && a[0] > MAX_ARRAY_LENGTH) {
            throw new BlockedRangeError("Invalid array length");
        }
        return Array(...a);
    },
    // 생성자 이름으로 그냥 부르는 경우(new 없이)
    Date: (...a) => Date(...a),
    RegExp: (...a) => RegExp(...a),
};
/** 정해 둔 묶음의 함수와 상수 */
const NAMESPACE_FUNCTIONS = {
    Math: names(`
    abs acos acosh asin asinh atan atan2 atanh cbrt ceil clz32 cos cosh exp expm1 floor fround hypot imul log log10
    log1p log2 max min pow random round sign sin sinh sqrt tan tanh trunc
  `),
    Number: names("isInteger isSafeInteger isNaN isFinite parseInt parseFloat"),
    Date: names("now parse UTC"),
    JSON: names("parse stringify"),
    Object: names("keys values entries hasOwn fromEntries is assign"),
    Array: names("isArray from of"),
    String: names("fromCharCode fromCodePoint"),
};
const NAMESPACE_CONSTANTS = {
    Math: names("E LN10 LN2 LOG10E LOG2E PI SQRT1_2 SQRT2"),
    Number: names(`
    EPSILON MAX_SAFE_INTEGER MAX_VALUE MIN_SAFE_INTEGER MIN_VALUE NaN NEGATIVE_INFINITY POSITIVE_INFINITY
  `),
};
function namespaceObject(name) {
    switch (name) {
        case "Math":
            return Math;
        case "Number":
            return Number;
        case "Date":
            return Date;
        case "JSON":
            return JSON;
        case "Object":
            return Object;
        case "Array":
            return Array;
        default:
            return String;
    }
}
/** typeof 이름 */
const GLOBAL_TYPEOF = {
    Math: "object",
    JSON: "object",
    Number: "function",
    String: "function",
    Boolean: "function",
    Date: "function",
    RegExp: "function",
    Object: "function",
    Array: "function",
    parseInt: "function",
    parseFloat: "function",
    isNaN: "function",
    isFinite: "function",
    encodeURIComponent: "function",
    decodeURIComponent: "function",
    encodeURI: "function",
    decodeURI: "function",
    escape: "function",
    unescape: "function",
    btoa: "function",
    atob: "function",
    BigInt: "function",
    Set: "function",
    Map: "function",
};
const INSTANCEOF_NAMES = names("Array Date RegExp Object String Number Boolean Set Map");
function isInstanceOf(value, ctor) {
    switch (ctor) {
        case "Array":
            return value instanceof Array;
        case "Date":
            return value instanceof Date;
        case "RegExp":
            return value instanceof RegExp;
        case "Object":
            return value instanceof Object;
        case "String":
            return value instanceof String;
        case "Number":
            return value instanceof Number;
        case "Boolean":
            return value instanceof Boolean;
        case "Set":
            return value instanceof Set;
        case "Map":
            return value instanceof Map;
        default:
            throw new TypeError("Right hand side of instanceof is not callable");
    }
}
const parseCache = new Map();
function checkNesting(source) {
    let depth = 0;
    for (let i = 0; i < source.length; i++) {
        const c = source.charCodeAt(i);
        // ( [ {
        if (c === 40 || c === 91 || c === 123) {
            depth++;
            if (depth > exports.MAX_NESTING_DEPTH) {
                throw new BlockedExpressionError("expression nesting is too deep");
            }
            // ) ] }
        }
        else if ((c === 41 || c === 93 || c === 125) && depth > 0) {
            depth--;
        }
    }
}
function parseSource(source, strict) {
    const cacheKey = (strict ? "S:" : "L:") + source;
    const cached = parseCache.get(cacheKey);
    if (cached) {
        if ("error" in cached)
            throw new SyntaxError(cached.error);
        return cached.program;
    }
    if (source.length > exports.MAX_EXPRESSION_LENGTH) {
        throw new BlockedExpressionError("expression is too long");
    }
    checkNesting(source);
    let entry;
    try {
        // direct eval 은 호출한 쪽의 strict 모드를 이어받는다. 같은 규칙으로 읽도록 지시문을 앞에 둔다.
        const program = acorn.parse(`${strict ? '"use strict"' : '"use sloppy"'};${source}`, { ecmaVersion: "latest", sourceType: "script" });
        entry = { program };
    }
    catch (err) {
        entry = { error: err instanceof Error ? err.message : String(err) };
    }
    if (parseCache.size >= MAX_CACHE_ENTRIES) {
        const oldest = parseCache.keys().next();
        if (!oldest.done)
            parseCache.delete(oldest.value);
    }
    parseCache.set(cacheKey, entry);
    if ("error" in entry)
        throw new SyntaxError(entry.error);
    return entry.program;
}
// 선택적 체이닝(`a?.b`)이 중간에서 끊겼을 때의 표식
const SHORT_CIRCUIT = Symbol("short-circuit");
function lookupScope(scope, name) {
    for (let s = scope; s; s = s.parent) {
        if (s.vars.has(name))
            return { found: true, value: s.vars.get(name) };
    }
    return { found: false };
}
function toKey(key) {
    if (typeof key === "number" || typeof key === "string")
        return key;
    if (typeof key === "symbol") {
        throw new BlockedExpressionError("symbol keys are not allowed");
    }
    return String(key);
}
function describe(value) {
    return value === null ? "null" : "undefined";
}
// 결과 크기 한도(메모리 폭주 방지)
function checkSize(value) {
    if (typeof value === "string") {
        if (value.length > MAX_STRING_LENGTH) {
            throw new BlockedRangeError("Invalid string length");
        }
    }
    else if (Array.isArray(value) && value.length > MAX_ARRAY_LENGTH) {
        throw new BlockedRangeError("Invalid array length");
    }
    else if ((value instanceof Set || value instanceof Map) &&
        value.size > MAX_ARRAY_LENGTH) {
        throw new BlockedRangeError("Invalid array length");
    }
    return value;
}
function getMember(obj, rawKey) {
    if (obj === null || obj === undefined) {
        throw new TypeError(`${describe(obj)} is not an object (evaluating member access)`);
    }
    const key = toKey(rawKey);
    if (typeof key === "string" && BLOCKED_KEYS.has(key)) {
        throw new BlockedExpressionError(`property "${key}" is not allowed`);
    }
    const value = obj[key];
    if (typeof value === "function") {
        throw new BlockedExpressionError(`function value "${String(key)}" is not allowed`);
    }
    return value;
}
function methodTable(obj) {
    switch (typeof obj) {
        case "string":
            return { proto: String.prototype, allowed: STRING_METHODS };
        case "number":
            return { proto: Number.prototype, allowed: NUMBER_METHODS };
        case "boolean":
            return { proto: Boolean.prototype, allowed: BOOLEAN_METHODS };
        case "bigint":
            return { proto: BigInt.prototype, allowed: BIGINT_METHODS };
        case "object": {
            if (obj === null)
                return null;
            if (Array.isArray(obj)) {
                return { proto: Array.prototype, allowed: ARRAY_METHODS };
            }
            if (obj instanceof Date) {
                return { proto: Date.prototype, allowed: DATE_METHODS };
            }
            if (obj instanceof RegExp) {
                return { proto: RegExp.prototype, allowed: REGEXP_METHODS };
            }
            const p = Object.getPrototypeOf(obj);
            if (p === Set.prototype) {
                return { proto: Set.prototype, allowed: SET_METHODS };
            }
            if (p === Map.prototype) {
                return { proto: Map.prototype, allowed: MAP_METHODS };
            }
            if (p === String.prototype) {
                return { proto: String.prototype, allowed: STRING_METHODS };
            }
            if (p === Number.prototype) {
                return { proto: Number.prototype, allowed: NUMBER_METHODS };
            }
            if (p === Boolean.prototype) {
                return { proto: Boolean.prototype, allowed: BOOLEAN_METHODS };
            }
            if (p === Object.prototype || p === null) {
                return { proto: Object.prototype, allowed: OBJECT_METHODS };
            }
            return null;
        }
        default:
            return null;
    }
}
// 문자열을 아주 크게 만드는 호출은 하기 전에 거절한다.
function checkCallSize(obj, key, args) {
    if (typeof obj === "string") {
        if (key === "repeat") {
            const count = Number(args[0]);
            if (count * obj.length > MAX_PAD_LENGTH) {
                throw new BlockedRangeError("Invalid count value");
            }
        }
        else if (key === "padStart" || key === "padEnd") {
            if (Number(args[0]) > MAX_PAD_LENGTH) {
                throw new BlockedRangeError("Invalid string length");
            }
        }
        else if ((key === "replace" || key === "replaceAll") &&
            typeof args[1] === "string") {
            // 바꿀 글자가 길면 결과가 (글자 수 + 1) x 바꿀 글자 길이까지 커질 수 있다
            if (obj.length + (obj.length + 1) * args[1].length > MAX_STRING_LENGTH) {
                throw new BlockedRangeError("Invalid string length");
            }
        }
    }
    else if (Array.isArray(obj) && key === "join") {
        const sep = args[0] === undefined ? 1 : String(args[0]).length;
        let total = sep * Math.max(obj.length - 1, 0);
        for (const item of obj) {
            if (typeof item === "string")
                total += item.length;
            if (total > MAX_STRING_LENGTH) {
                throw new BlockedRangeError("Invalid string length");
            }
        }
    }
}
function callMethod(obj, rawKey, args) {
    if (obj === null || obj === undefined) {
        throw new TypeError(`${describe(obj)} is not an object (evaluating method call)`);
    }
    const key = toKey(rawKey);
    const info = typeof obj === "object" ? globalRefInfo.get(obj) : undefined;
    if (info && (key === "toString" || key === "valueOf")) {
        return key === "toString" ? info.text : obj;
    }
    if (info) {
        // BigInt.asIntN 처럼 실제 전역에 있지만 표에 없는 메서드는 막고 로그를 남긴다
        const real = info.name
            .split(".")
            .reduce((o, k) => (o === undefined || o === null ? o : o[k]), globalThis);
        if (typeof key === "string" &&
            (BLOCKED_KEYS.has(key) || (real != null && key in Object(real)))) {
            throw new BlockedExpressionError(`method "${info.name}.${key}" is not allowed`);
        }
        throw new TypeError(`${String(key)} is not a function`);
    }
    const table = methodTable(obj);
    if (!table || typeof key !== "string" || !table.allowed.has(key)) {
        // 원래 없는 메서드면 JS 와 같이 TypeError, 있어도 허락 목록 밖이면 막는다
        const exists = typeof key === "string" &&
            !BLOCKED_KEYS.has(key) &&
            typeof obj[key] === "function";
        if (!exists) {
            throw new TypeError(`${String(key)} is not a function`);
        }
        throw new BlockedExpressionError(`method "${String(key)}" is not allowed`);
    }
    const fn = table.proto[key];
    if (typeof fn !== "function") {
        throw new BlockedExpressionError(`method "${key}" is not allowed`);
    }
    checkCallSize(obj, key, args);
    return checkSize(Reflect.apply(fn, obj, args));
}
function callNamespace(ns, rawKey, args) {
    const key = toKey(rawKey);
    const fns = NAMESPACE_FUNCTIONS[ns];
    if (key === "toString" || key === "valueOf") {
        const ref = globalRef(ns);
        return callMethod(ref, key, args);
    }
    if (typeof key === "string" && fns && fns.has(key)) {
        // Array.from({length: 1e9}) 같은 호출이 메모리를 쓸어 담지 않게 한다
        if (ns === "Array" && key === "from") {
            const src = args[0];
            if (src !== null &&
                typeof src === "object" &&
                Number(src.length) > MAX_ARRAY_LENGTH) {
                throw new BlockedRangeError("Invalid array length");
            }
        }
        if (ns === "Object" && key === "assign") {
            return checkSize(objectAssign(args));
        }
        const target = namespaceObject(ns);
        return checkSize(Reflect.apply(target[key], target, args));
    }
    if (typeof key === "string" && NAMESPACE_CONSTANTS[ns]?.has(key)) {
        throw new TypeError(`${ns}.${key} is not a function`);
    }
    if (typeof key === "string" && BLOCKED_KEYS.has(key)) {
        throw new BlockedExpressionError(`property "${key}" is not allowed`);
    }
    if (typeof key === "string" && key in namespaceObject(ns)) {
        throw new BlockedExpressionError(`method "${ns}.${key}" is not allowed`);
    }
    throw new TypeError(`${ns}.${String(key)} is not a function`);
}
/** Object.assign. `__proto__` 같은 키가 대상의 프로토타입을 바꾸지 않게 속성 정의로 넣는다. */
function objectAssign(args) {
    if (args[0] === null || args[0] === undefined) {
        throw new TypeError("Cannot convert undefined or null to object");
    }
    const target = Object(args[0]);
    for (let i = 1; i < args.length; i++) {
        const src = args[i];
        if (src === null || src === undefined)
            continue;
        const from = Object(src);
        for (const k of Object.keys(from)) {
            defineData(target, k, from[k]);
        }
    }
    return target;
}
function isNamespaceName(name) {
    return Object.prototype.hasOwnProperty.call(NAMESPACE_FUNCTIONS, name);
}
function evalBinary(op, l, r) {
    /* eslint-disable @typescript-eslint/no-explicit-any, eqeqeq */
    const a = l;
    const b = r;
    switch (op) {
        case "+":
            return checkSize(a + b);
        case "-":
            return a - b;
        case "*":
            return a * b;
        case "/":
            return a / b;
        case "%":
            return a % b;
        case "**":
            if (typeof a === "bigint" && typeof b === "bigint") {
                // 아주 큰 BigInt 거듭제곱이 메모리를 쓸어 담지 않게 한다
                if (b > 0n && BigInt(a.toString(2).length) * b > BIGINT_MAX_BITS) {
                    throw new BlockedRangeError("Maximum BigInt size exceeded");
                }
            }
            return a ** b;
        case "==":
            return a == b;
        case "!=":
            return a != b;
        case "===":
            return a === b;
        case "!==":
            return a !== b;
        case "<":
            return a < b;
        case "<=":
            return a <= b;
        case ">":
            return a > b;
        case ">=":
            return a >= b;
        case "&":
            return a & b;
        case "|":
            return a | b;
        case "^":
            return a ^ b;
        case "<<":
            if (typeof a === "bigint" &&
                typeof b === "bigint" &&
                b > BIGINT_MAX_BITS) {
                throw new BlockedRangeError("Maximum BigInt size exceeded");
            }
            return a << b;
        case ">>":
            return a >> b;
        case ">>>":
            return a >>> b;
        case "in":
            return a in b;
        default:
            throw new BlockedExpressionError(`operator "${op}" is not allowed`);
    }
    /* eslint-enable @typescript-eslint/no-explicit-any, eqeqeq */
}
// 전역 함수·묶음 이름(Array, Math.max 등)을 값으로 쓸 때의 표식. 부를 수도, 속성을 꺼낼 수도 없고 글자로 바꾸면 JS 와 같은 글자가 된다.
const globalRefs = new Map();
const globalRefInfo = new WeakMap();
function globalRef(name) {
    let ref = globalRefs.get(name);
    if (!ref) {
        const text = name === "Math" || name === "JSON"
            ? `[object ${name}]`
            : `function ${name.slice(name.lastIndexOf(".") + 1)}() { [native code] }`;
        ref = Object.freeze({ [Symbol.toPrimitive]: () => text });
        globalRefs.set(name, ref);
        globalRefInfo.set(ref, { name, text });
    }
    return ref;
}
function resolveIdentifier(name, ctx, scope) {
    const local = lookupScope(scope, name);
    if (local.found)
        return local.value;
    switch (name) {
        case "param":
            return ctx.param;
        case "undefined":
            return undefined;
        case "NaN":
            return NaN;
        case "Infinity":
            return Infinity;
        default:
            if (BLOCKED_NAMES.has(name)) {
                throw new BlockedReferenceError(`${name} is not defined`);
            }
            // 전역 함수·묶음 이름은 호출·인자·멤버 호출 자리에서만 쓸 수 있다
            if (Object.prototype.hasOwnProperty.call(GLOBAL_FUNCTIONS, name) ||
                isNamespaceName(name) ||
                name === "Boolean" ||
                name === "RegExp" ||
                name === "Set" ||
                name === "Map") {
                return globalRef(name);
            }
            // 서버의 JS 에 실제로 있는 이름이지만 지원 표에 없는 것(Intl, URL, performance 등)은 막고 로그를 남긴다
            if (name in globalThis) {
                throw new BlockedReferenceError(`${name} is not defined`);
            }
            // JS 에서 정의되지 않은 이름을 쓴 것과 같은 오류
            throw new ReferenceError(`${name} is not defined`);
    }
}
function isKnownIdentifier(name, scope) {
    return (lookupScope(scope, name).found ||
        name === "param" ||
        name === "undefined" ||
        name === "NaN" ||
        name === "Infinity");
}
// 매개변수로 허락하는 모양: 이름, 기본값(`x = 0`), 단순한 배열·객체 구조 분해
function checkPattern(p) {
    switch (p.type) {
        case "Identifier":
            return;
        case "AssignmentPattern":
            checkPattern(p.left);
            return;
        case "ArrayPattern":
            for (const el of p.elements)
                if (el)
                    checkPattern(el);
            return;
        case "ObjectPattern":
            for (const prop of p.properties) {
                if (prop.type !== "Property" || prop.computed) {
                    throw new BlockedExpressionError("function parameter pattern is not allowed");
                }
                checkPattern(prop.value);
            }
            return;
        default:
            throw new BlockedExpressionError("function parameter pattern is not allowed");
    }
}
function bindPattern(p, value, ctx, scope, depth) {
    switch (p.type) {
        case "Identifier":
            scope.vars.set(p.name, value);
            return;
        case "AssignmentPattern":
            bindPattern(p.left, value === undefined ? evalNode(p.right, ctx, scope, depth + 1) : value, ctx, scope, depth + 1);
            return;
        case "ArrayPattern": {
            const items = iterableToArray(value);
            p.elements.forEach((el, i) => {
                if (el)
                    bindPattern(el, items[i], ctx, scope, depth + 1);
            });
            return;
        }
        case "ObjectPattern":
            if (value === null || value === undefined) {
                throw new TypeError(`Cannot destructure '${String(value)}'`);
            }
            for (const prop of p.properties) {
                const key = prop.key.type === "Identifier"
                    ? prop.key.name
                    : prop.key.value;
                bindPattern(prop.value, getMember(value, key), ctx, scope, depth + 1);
            }
            return;
        default:
            throw new BlockedExpressionError("function parameter pattern is not allowed");
    }
}
// 화살표 함수·함수 식을 계산기가 만든 함수로 감싼다. 표에 있는 메서드의 인자로만 건넨다.
function makeClosure(node, ctx, scope, depth) {
    if (node.async || node.generator) {
        throw new BlockedExpressionError("async/generator function is not allowed");
    }
    for (const p of node.params)
        checkPattern(p);
    let bodyExpr = null;
    if (node.body.type === "BlockStatement") {
        const stmts = node.body.body;
        if (stmts.length === 1 && stmts[0].type === "ReturnStatement") {
            bodyExpr = stmts[0].argument ?? null;
        }
        else if (stmts.length !== 0) {
            throw new BlockedExpressionError("function body must be a single return statement");
        }
    }
    else {
        bodyExpr = node.body;
    }
    return (...args) => {
        const vars = new Map();
        const inner = { vars, parent: scope };
        node.params.forEach((p, i) => bindPattern(p, args[i], ctx, inner, depth + 1));
        if (!bodyExpr)
            return undefined;
        return evalNode(bodyExpr, ctx, inner, depth + 1);
    };
}
// 메서드·전역 함수의 인자: 함수 식, 전역 함수 이름, 묶음의 함수(Math.abs 등)를 함수 값으로 건넬 수 있다.
function evalArg(node, ctx, scope, depth) {
    if (node.type === "ArrowFunctionExpression" ||
        node.type === "FunctionExpression") {
        return makeClosure(node, ctx, scope, depth);
    }
    if (node.type === "Identifier" &&
        !lookupScope(scope, node.name).found &&
        Object.prototype.hasOwnProperty.call(GLOBAL_FUNCTIONS, node.name) &&
        node.name !== "Date" &&
        node.name !== "RegExp") {
        return GLOBAL_FUNCTIONS[node.name];
    }
    if (node.type === "MemberExpression" &&
        node.object.type === "Identifier" &&
        !lookupScope(scope, node.object.name).found &&
        isNamespaceName(node.object.name) &&
        !node.optional) {
        const key = node.computed
            ? toKey(evalNode(node.property, ctx, scope, depth + 1))
            : node.property.name;
        const ns = node.object.name;
        if (typeof key === "string" && NAMESPACE_FUNCTIONS[ns]?.has(key)) {
            return (...a) => callNamespace(ns, key, a);
        }
    }
    return evalNode(node, ctx, scope, depth + 1);
}
function notCallable(value, label) {
    if (typeof value === "function") {
        throw new BlockedExpressionError("function call is not allowed");
    }
    throw new TypeError(`${label} is not a function`);
}
/** `new Set()`·`new Map()` 의 인자: 없거나 null 이면 빈 목록 */
function iterableOrEmpty(value) {
    return value === undefined || value === null ? [] : iterableToArray(value);
}
const NEW_ALLOWED = names("Date RegExp Set Map Array String Number Boolean");
function iterableToArray(value) {
    if (Array.isArray(value))
        return value;
    if (typeof value === "string")
        return Array.from(value);
    if (value instanceof Set || value instanceof Map) {
        return Array.from(value);
    }
    if (typeof value === "object" &&
        value !== null &&
        /^\[object (Array|String|RegExp String|Map|Set) Iterator\]$/.test(Object.prototype.toString.call(value))) {
        return Array.from(value);
    }
    throw new TypeError("value is not iterable");
}
function evalArgs(list, ctx, scope, depth) {
    const args = [];
    for (const a of list) {
        if (a.type === "SpreadElement") {
            for (const v of iterableToArray(evalNode(a.argument, ctx, scope, depth + 1))) {
                args.push(v);
            }
            if (args.length > MAX_ARRAY_LENGTH) {
                throw new BlockedRangeError("Invalid array length");
            }
        }
        else {
            args.push(evalArg(a, ctx, scope, depth));
        }
    }
    return args;
}
function defineData(obj, key, value) {
    // `obj[key] = v` 는 key 가 __proto__ 이면 프로토타입을 바꾸므로 속성 정의로 넣는다
    Object.defineProperty(obj, key, {
        value,
        writable: true,
        enumerable: true,
        configurable: true,
    });
}
function evalNode(node, ctx, scope, depth) {
    if (depth > MAX_EVAL_DEPTH || ++ctx.nodes > MAX_EVAL_NODES) {
        throw new BlockedExpressionError("expression is too complex");
    }
    const d = depth + 1;
    switch (node.type) {
        case "Literal": {
            const lit = node;
            if (lit.regex) {
                // 평가할 때마다 새 RegExp 를 만든다(g 플래그의 lastIndex 가 평가 사이에 남지 않게)
                return new RegExp(lit.regex.pattern, lit.regex.flags);
            }
            return lit.value;
        }
        case "Identifier":
            return resolveIdentifier(node.name, ctx, scope);
        case "ThisExpression":
            // 모듈 안 함수는 strict 라 this 가 undefined 다
            return undefined;
        case "TemplateLiteral": {
            let out = node.quasis[0].value.cooked ?? "";
            for (let i = 0; i < node.expressions.length; i++) {
                out += String(evalNode(node.expressions[i], ctx, scope, d));
                out += node.quasis[i + 1].value.cooked ?? "";
                checkSize(out);
            }
            return out;
        }
        case "ArrayExpression": {
            const arr = [];
            for (const el of node.elements) {
                if (el === null) {
                    arr.push(undefined);
                }
                else if (el.type === "SpreadElement") {
                    for (const v of iterableToArray(evalNode(el.argument, ctx, scope, d))) {
                        arr.push(v);
                    }
                }
                else {
                    arr.push(evalNode(el, ctx, scope, d));
                }
                if (arr.length > MAX_ARRAY_LENGTH) {
                    throw new BlockedRangeError("Invalid array length");
                }
            }
            return arr;
        }
        case "ObjectExpression": {
            const obj = {};
            for (const prop of node.properties) {
                if (prop.type === "SpreadElement") {
                    const src = evalNode(prop.argument, ctx, scope, d);
                    if (src !== null && src !== undefined) {
                        const source = Object(src);
                        for (const k of Object.keys(source))
                            defineData(obj, k, source[k]);
                    }
                    continue;
                }
                if (prop.kind !== "init" || prop.method) {
                    throw new BlockedExpressionError("object accessor/method is not allowed");
                }
                let key;
                if (prop.computed) {
                    const k = toKey(evalNode(prop.key, ctx, scope, d));
                    key = String(k);
                }
                else if (prop.key.type === "Identifier") {
                    key = prop.key.name;
                }
                else {
                    key = String(prop.key.value);
                }
                // `{__proto__: x}` 는 프로토타입을 바꾸는 문법이다
                if (!prop.computed && key === "__proto__" && !prop.shorthand) {
                    throw new BlockedExpressionError('property "__proto__" is not allowed');
                }
                defineData(obj, key, evalNode(prop.value, ctx, scope, d));
            }
            return obj;
        }
        case "UnaryExpression": {
            if (node.operator === "typeof") {
                // 정의되지 않은 이름에 typeof 를 쓰면 오류 없이 "undefined" 다
                if (node.argument.type === "Identifier") {
                    const name = node.argument.name;
                    if (!isKnownIdentifier(name, scope)) {
                        if (Object.prototype.hasOwnProperty.call(GLOBAL_TYPEOF, name) &&
                            !BLOCKED_NAMES.has(name)) {
                            return GLOBAL_TYPEOF[name];
                        }
                        return "undefined";
                    }
                }
                return typeof evalNode(node.argument, ctx, scope, d);
            }
            const v = evalNode(node.argument, ctx, scope, d);
            switch (node.operator) {
                case "!":
                    return !v;
                case "-":
                    return -v;
                case "+":
                    return +v;
                case "~":
                    return ~v;
                case "void":
                    return undefined;
                default:
                    throw new BlockedExpressionError(`operator "${node.operator}" is not allowed`);
            }
        }
        case "BinaryExpression": {
            if (node.left.type === "PrivateIdentifier") {
                throw new BlockedExpressionError("private name is not allowed");
            }
            if (node.operator === "instanceof") {
                const l = evalNode(node.left, ctx, scope, d);
                if (node.right.type === "Identifier" &&
                    !lookupScope(scope, node.right.name).found &&
                    INSTANCEOF_NAMES.has(node.right.name)) {
                    return isInstanceOf(l, node.right.name);
                }
                // 오른쪽을 계산해 이름 오류 등을 JS 와 같게 낸다
                const right = evalNode(node.right, ctx, scope, d);
                const info = typeof right === "object" && right !== null
                    ? globalRefInfo.get(right)
                    : undefined;
                if (info && INSTANCEOF_NAMES.has(info.name)) {
                    return isInstanceOf(l, info.name);
                }
                throw new TypeError("Right hand side of instanceof is not callable");
            }
            const l = evalNode(node.left, ctx, scope, d);
            const r = evalNode(node.right, ctx, scope, d);
            return evalBinary(node.operator, l, r);
        }
        case "LogicalExpression": {
            const l = evalNode(node.left, ctx, scope, d);
            switch (node.operator) {
                case "&&":
                    return l ? evalNode(node.right, ctx, scope, d) : l;
                case "||":
                    return l ? l : evalNode(node.right, ctx, scope, d);
                default:
                    return l ?? evalNode(node.right, ctx, scope, d);
            }
        }
        case "ConditionalExpression":
            return evalNode(node.test, ctx, scope, d)
                ? evalNode(node.consequent, ctx, scope, d)
                : evalNode(node.alternate, ctx, scope, d);
        case "SequenceExpression": {
            let last;
            for (const e of node.expressions)
                last = evalNode(e, ctx, scope, d);
            return last;
        }
        case "ChainExpression": {
            const v = evalNode(node.expression, ctx, scope, d);
            return v === SHORT_CIRCUIT ? undefined : v;
        }
        case "MemberExpression": {
            if (node.object.type === "Super") {
                throw new BlockedExpressionError("super is not allowed");
            }
            if (node.property.type === "PrivateIdentifier") {
                throw new BlockedExpressionError("private name is not allowed");
            }
            // Math.PI, Number.MAX_SAFE_INTEGER 같은 상수
            if (node.object.type === "Identifier" &&
                !lookupScope(scope, node.object.name).found &&
                isNamespaceName(node.object.name)) {
                const ns = node.object.name;
                const key = node.computed
                    ? toKey(evalNode(node.property, ctx, scope, d))
                    : node.property.name;
                if (typeof key === "string" && NAMESPACE_CONSTANTS[ns]?.has(key)) {
                    return namespaceObject(ns)[key];
                }
                if (typeof key === "string" && NAMESPACE_FUNCTIONS[ns]?.has(key)) {
                    // 함수 값은 내보내지 않고, 부를 수 없는 표식을 준다(속성을 읽으면 undefined, 부르면 TypeError 로 JS 와 같다)
                    return globalRef(`${ns}.${key}`);
                }
                if (typeof key === "string" && BLOCKED_KEYS.has(key)) {
                    throw new BlockedExpressionError(`property "${key}" is not allowed`);
                }
                if (typeof key === "string" && key in namespaceObject(ns)) {
                    throw new BlockedExpressionError(`"${ns}.${key}" is not allowed`);
                }
                return undefined;
            }
            const obj = evalNode(node.object, ctx, scope, d);
            if (obj === SHORT_CIRCUIT)
                return SHORT_CIRCUIT;
            if (node.optional && (obj === null || obj === undefined)) {
                return SHORT_CIRCUIT;
            }
            const key = node.computed
                ? evalNode(node.property, ctx, scope, d)
                : node.property.name;
            return getMember(obj, key);
        }
        case "CallExpression": {
            const callee = node.callee;
            if (callee.type === "Identifier") {
                // 전역 함수(표에 있는 것). 지역 변수는 함수 값이 될 수 없으므로 부르지 않는다.
                if (!lookupScope(scope, callee.name).found &&
                    Object.prototype.hasOwnProperty.call(GLOBAL_FUNCTIONS, callee.name)) {
                    const args = evalArgs(node.arguments, ctx, scope, d);
                    return checkSize(GLOBAL_FUNCTIONS[callee.name](...args));
                }
                // 정의되지 않은 이름이면 ReferenceError 와 같게
                return notCallable(resolveIdentifier(callee.name, ctx, scope), callee.name);
            }
            if (callee.type !== "MemberExpression") {
                // 부를 수 있는 함수 값은 만들 수 없으므로 JS 와 같이 "함수가 아니다" 오류가 된다
                if (callee.type === "Super") {
                    throw new BlockedExpressionError("super is not allowed");
                }
                return notCallable(evalNode(callee, ctx, scope, d), "expression");
            }
            if (callee.object.type === "Super") {
                throw new BlockedExpressionError("super is not allowed");
            }
            if (callee.property.type === "PrivateIdentifier") {
                throw new BlockedExpressionError("private name is not allowed");
            }
            // Math.max(...) 같은 묶음의 함수
            if (callee.object.type === "Identifier" &&
                !lookupScope(scope, callee.object.name).found &&
                isNamespaceName(callee.object.name)) {
                const key = callee.computed
                    ? evalNode(callee.property, ctx, scope, d)
                    : callee.property.name;
                return callNamespace(callee.object.name, key, evalArgs(node.arguments, ctx, scope, d));
            }
            const obj = evalNode(callee.object, ctx, scope, d);
            if (obj === SHORT_CIRCUIT)
                return SHORT_CIRCUIT;
            if (callee.optional && (obj === null || obj === undefined)) {
                return SHORT_CIRCUIT;
            }
            const key = callee.computed
                ? evalNode(callee.property, ctx, scope, d)
                : callee.property.name;
            // JS 는 메서드를 읽는 자리에서 먼저 null/undefined 를 검사하고, 그다음 인자를 계산한다
            if (obj === null || obj === undefined) {
                throw new TypeError(`${describe(obj)} is not an object (evaluating method call)`);
            }
            return callMethod(obj, key, evalArgs(node.arguments, ctx, scope, d));
        }
        case "NewExpression": {
            const callee = node.callee;
            if (callee.type !== "Identifier" ||
                lookupScope(scope, callee.name).found ||
                !NEW_ALLOWED.has(callee.name)) {
                // 정의되지 않은 이름이면 ReferenceError 와 같게
                if (callee.type === "Identifier") {
                    resolveIdentifier(callee.name, ctx, scope);
                }
                throw new BlockedExpressionError("new is only allowed for Date, RegExp, Set, Map, Array, String, Number and Boolean");
            }
            const args = evalArgs(node.arguments, ctx, scope, d);
            switch (callee.name) {
                case "Date":
                    return new Date(...args);
                case "RegExp":
                    return new RegExp(...args);
                case "Set":
                    return checkSize(new Set(iterableOrEmpty(args[0])));
                case "Map":
                    return checkSize(new Map(iterableOrEmpty(args[0])));
                case "Array":
                    return checkSize(GLOBAL_FUNCTIONS.Array(...args));
                case "String":
                    return new String(...args);
                case "Number":
                    return new Number(...args);
                default:
                    return new Boolean(...args);
            }
        }
        default:
            throw new BlockedExpressionError(`syntax "${node.type}" is not allowed`);
    }
}
// 값이 없는 문장(빈 문장·빈 블록)의 표식. eval 은 이때 앞 문장의 값을 그대로 돌려준다.
const EMPTY = Symbol("empty-completion");
/** eval 의 완료 값 규칙에 맞춰 문장 하나를 실행한다. 식 문장·레이블·블록만 허락한다. */
function execStatement(stmt, ctx, depth) {
    if (depth > MAX_EVAL_DEPTH) {
        throw new BlockedExpressionError("expression is too complex");
    }
    switch (stmt.type) {
        case "ExpressionStatement":
            return evalNode(stmt.expression, ctx, null, depth + 1);
        case "EmptyStatement":
            return EMPTY;
        case "LabeledStatement":
            return execStatement(stmt.body, ctx, depth + 1);
        case "BlockStatement": {
            let last = EMPTY;
            for (const inner of stmt.body) {
                const v = execStatement(inner, ctx, depth + 1);
                if (v !== EMPTY)
                    last = v;
            }
            return last;
        }
        default:
            throw new BlockedExpressionError(`statement "${stmt.type}" is not allowed`);
    }
}
/**
 * 조건식 한 개를 계산한다. 반환값은 eval 이 돌려줬을 값(마지막 식 문장의 값)과 같다.
 * 문법 오류·허락하지 않은 구문·정의되지 않은 이름은 예외로 알린다.
 */
function evaluateExpression(source, param, options = {}) {
    try {
        const program = parseSource(String(source), options.strict !== false);
        const ctx = { param, nodes: 0 };
        let last;
        // 첫 문장은 앞에 붙인 지시문("use strict" 또는 "use sloppy")이다
        for (let i = 1; i < program.body.length; i++) {
            const v = execStatement(program.body[i], ctx, 0);
            if (v !== EMPTY)
                last = v;
        }
        // 함수 값은 바깥으로 내보내지 않는다
        if (typeof last === "function") {
            throw new BlockedExpressionError("function value is not allowed");
        }
        return last;
    }
    catch (err) {
        if (options.onBlocked && isBlockedError(err)) {
            options.onBlocked(err.message);
        }
        throw err;
    }
}
/**
 * 막힌 식 경고를 같은 까닭이면 1분에 한 번만 남기는 알림 함수를 만든다(로그 폭주 방지, 까닭 수 상한).
 */
function createBlockedWarner(log) {
    const last = new Map();
    return (reason) => {
        const now = Date.now();
        const prev = last.get(reason);
        if (prev !== undefined && now - prev < 60000)
            return;
        if (last.size >= 200) {
            const oldest = last.keys().next();
            if (!oldest.done)
                last.delete(oldest.value);
        }
        last.set(reason, now);
        log(`[mybatis] blocked expression: ${reason}`);
    };
}
