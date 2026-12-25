// 이 파일은 diatom 저장소 src/ai-service/src/utils/safeExpression.ts 를 CommonJS 로 옮긴 것이다(내용 동일).
// 한쪽을 고치면 다른 쪽도 같이 고칠 것. 이 저장소에서는 느슨한(non-strict) 모드로 부른다.
"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.BlockedExpressionError = exports.MAX_NESTING_DEPTH = exports.MAX_EXPRESSION_LENGTH = void 0;
exports.evaluateExpression = evaluateExpression;
/**
 * MyBatis 조건식(`<if test>`, `<when test>`, `<bind value>`, `<foreach collection>`, `#{}`/`${}`)을
 * eval 없이 계산하는 해석기.
 *
 * 식을 acorn 으로 읽어 AST 로 만든 뒤, 허락한 노드만 **실제 JS 연산자**로 계산한다.
 * 그래서 문자열/숫자 비교, null·undefined, NaN, `+` 이어 붙이기가 eval 과 똑같이 동작한다.
 *
 * 막는 것(eval 과 일부러 다르게 한 것 — 서버 값에 닿지 못하게 한다):
 *  - 식별자는 `param`, `undefined`, `NaN`, `Infinity` 뿐. 그 밖의 이름(process, globalThis, Bun, require,
 *    fetch, Function, 함수 안 지역 변수 등)은 JS 에서 정의되지 않은 이름을 쓴 것과 같은 ReferenceError.
 *  - `constructor`, `__proto__`, `prototype` 등 속성 읽기와 함수 값 꺼내기.
 *  - 메서드 호출은 문자열·숫자·배열·Date 의 읽기 전용 메서드 허용 목록만.
 *  - 대입·증감·delete·new·함수/클래스/정규식 리터럴·객체 리터럴·spread·태그드 템플릿·instanceof.
 *  - 식 길이·괄호 깊이·노드 수 한도.
 */
const acorn = __importStar(require("acorn"));
/** 식 최대 길이(글자). 정상 조건식은 수십~수백 자다. */
exports.MAX_EXPRESSION_LENGTH = 10000;
/** 괄호·대괄호·중괄호 최대 중첩 깊이 */
exports.MAX_NESTING_DEPTH = 200;
/** 계산 재귀 최대 깊이 */
const MAX_EVAL_DEPTH = 1000;
/** 계산할 노드 최대 수 */
const MAX_EVAL_NODES = 20000;
/** repeat/padStart/padEnd 가 만들 수 있는 최대 길이 */
const MAX_PAD_LENGTH = 100000;
/** 파싱 결과 캐시 최대 개수(메모리 한도) */
const MAX_CACHE_ENTRIES = 500;
/** 허락하지 않은 구문·속성·메서드를 썼을 때 */
class BlockedExpressionError extends Error {
    constructor(message) {
        super(message);
        this.name = "BlockedExpressionError";
    }
}
exports.BlockedExpressionError = BlockedExpressionError;
const BLOCKED_KEYS = new Set([
    "constructor",
    "__proto__",
    "prototype",
    "__defineGetter__",
    "__defineSetter__",
    "__lookupGetter__",
    "__lookupSetter__",
]);
const STRING_METHODS = new Set([
    "at",
    "charAt",
    "charCodeAt",
    "codePointAt",
    "concat",
    "endsWith",
    "includes",
    "indexOf",
    "lastIndexOf",
    "localeCompare",
    "normalize",
    "padEnd",
    "padStart",
    "repeat",
    "replace",
    "replaceAll",
    "slice",
    "split",
    "startsWith",
    "substr",
    "substring",
    "toLocaleLowerCase",
    "toLocaleUpperCase",
    "toLowerCase",
    "toString",
    "toUpperCase",
    "trim",
    "trimEnd",
    "trimStart",
    "valueOf",
]);
const NUMBER_METHODS = new Set([
    "toExponential",
    "toFixed",
    "toLocaleString",
    "toPrecision",
    "toString",
    "valueOf",
]);
const BOOLEAN_METHODS = new Set(["toString", "valueOf"]);
const BIGINT_METHODS = new Set(["toString", "valueOf"]);
const ARRAY_METHODS = new Set([
    "at",
    "concat",
    "flat",
    "includes",
    "indexOf",
    "join",
    "lastIndexOf",
    "slice",
    "toString",
    "valueOf",
]);
const DATE_METHODS = new Set([
    "getDate",
    "getDay",
    "getFullYear",
    "getHours",
    "getMilliseconds",
    "getMinutes",
    "getMonth",
    "getSeconds",
    "getTime",
    "getTimezoneOffset",
    "getUTCDate",
    "getUTCDay",
    "getUTCFullYear",
    "getUTCHours",
    "getUTCMilliseconds",
    "getUTCMinutes",
    "getUTCMonth",
    "getUTCSeconds",
    "toISOString",
    "toJSON",
    "toString",
    "valueOf",
]);
const OBJECT_METHODS = new Set([
    "hasOwnProperty",
    "toString",
    "valueOf",
]);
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
        // direct eval 은 호출한 쪽(ES 모듈)의 strict 모드를 이어받는다. 같은 규칙으로 읽도록 "use strict" 를 앞에 둔다.
        const program = acorn.parse(`${strict ? '"use strict"' : '"use sloppy"'};${source}`, {
            ecmaVersion: "latest",
            sourceType: "script",
        });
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
            const p = Object.getPrototypeOf(obj);
            if (p === Object.prototype || p === null) {
                return { proto: Object.prototype, allowed: OBJECT_METHODS };
            }
            return null;
        }
        default:
            return null;
    }
}
function callMethod(obj, rawKey, args) {
    if (obj === null || obj === undefined) {
        throw new TypeError(`${describe(obj)} is not an object (evaluating method call)`);
    }
    const key = toKey(rawKey);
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
    // 메모리 폭주를 막는다: 아주 큰 문자열을 만드는 호출은 거부한다.
    if (key === "repeat") {
        const count = Number(args[0]);
        if (!(count * obj.length <= MAX_PAD_LENGTH)) {
            throw new RangeError("Invalid count value");
        }
    }
    else if (key === "padStart" || key === "padEnd") {
        if (!(Number(args[0]) <= MAX_PAD_LENGTH)) {
            throw new RangeError("Invalid string length");
        }
    }
    return Reflect.apply(fn, obj, args);
}
function evalBinary(op, l, r) {
    /* eslint-disable @typescript-eslint/no-explicit-any, eqeqeq */
    const a = l;
    const b = r;
    switch (op) {
        case "+":
            return a + b;
        case "-":
            return a - b;
        case "*":
            return a * b;
        case "/":
            return a / b;
        case "%":
            return a % b;
        case "**":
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
function resolveIdentifier(name, ctx) {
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
            // JS 에서 정의되지 않은 이름을 쓴 것과 같은 오류
            throw new ReferenceError(`${name} is not defined`);
    }
}
function isKnownIdentifier(name) {
    return (name === "param" ||
        name === "undefined" ||
        name === "NaN" ||
        name === "Infinity");
}
function evalNode(node, ctx, depth) {
    if (depth > MAX_EVAL_DEPTH || ++ctx.nodes > MAX_EVAL_NODES) {
        throw new BlockedExpressionError("expression is too complex");
    }
    const d = depth + 1;
    switch (node.type) {
        case "Literal": {
            if (node.regex) {
                throw new BlockedExpressionError("regex literal is not allowed");
            }
            return node.value;
        }
        case "Identifier":
            return resolveIdentifier(node.name, ctx);
        case "ThisExpression":
            // 모듈 안 함수는 strict 라 this 가 undefined 다
            return undefined;
        case "TemplateLiteral": {
            let out = node.quasis[0].value.cooked ?? "";
            for (let i = 0; i < node.expressions.length; i++) {
                out += String(evalNode(node.expressions[i], ctx, d));
                out += node.quasis[i + 1].value.cooked ?? "";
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
                    throw new BlockedExpressionError("spread is not allowed");
                }
                else {
                    arr.push(evalNode(el, ctx, d));
                }
            }
            return arr;
        }
        case "UnaryExpression": {
            if (node.operator === "typeof") {
                // 정의되지 않은 이름에 typeof 를 쓰면 오류 없이 "undefined" 다
                if (node.argument.type === "Identifier" &&
                    !isKnownIdentifier(node.argument.name)) {
                    return "undefined";
                }
                return typeof evalNode(node.argument, ctx, d);
            }
            const v = evalNode(node.argument, ctx, d);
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
            const l = evalNode(node.left, ctx, d);
            const r = evalNode(node.right, ctx, d);
            return evalBinary(node.operator, l, r);
        }
        case "LogicalExpression": {
            const l = evalNode(node.left, ctx, d);
            switch (node.operator) {
                case "&&":
                    return l ? evalNode(node.right, ctx, d) : l;
                case "||":
                    return l ? l : evalNode(node.right, ctx, d);
                default:
                    return l ?? evalNode(node.right, ctx, d);
            }
        }
        case "ConditionalExpression":
            return evalNode(node.test, ctx, d)
                ? evalNode(node.consequent, ctx, d)
                : evalNode(node.alternate, ctx, d);
        case "SequenceExpression": {
            let last;
            for (const e of node.expressions)
                last = evalNode(e, ctx, d);
            return last;
        }
        case "ChainExpression": {
            const v = evalNode(node.expression, ctx, d);
            return v === SHORT_CIRCUIT ? undefined : v;
        }
        case "MemberExpression": {
            if (node.object.type === "Super") {
                throw new BlockedExpressionError("super is not allowed");
            }
            const obj = evalNode(node.object, ctx, d);
            if (obj === SHORT_CIRCUIT)
                return SHORT_CIRCUIT;
            if (node.optional && (obj === null || obj === undefined)) {
                return SHORT_CIRCUIT;
            }
            if (node.property.type === "PrivateIdentifier") {
                throw new BlockedExpressionError("private name is not allowed");
            }
            const key = node.computed
                ? evalNode(node.property, ctx, d)
                : node.property.name;
            return getMember(obj, key);
        }
        case "CallExpression": {
            const callee = node.callee;
            if (callee.type !== "MemberExpression") {
                // 이름으로 함수를 부르는 것(process.exit() 는 member, Function('..')() 는 identifier)은 허락하지 않는다
                if (callee.type === "Identifier") {
                    // 정의되지 않은 이름이면 ReferenceError 와 같게
                    resolveIdentifier(callee.name, ctx);
                }
                throw new BlockedExpressionError("function call is not allowed");
            }
            if (callee.object.type === "Super") {
                throw new BlockedExpressionError("super is not allowed");
            }
            if (callee.property.type === "PrivateIdentifier") {
                throw new BlockedExpressionError("private name is not allowed");
            }
            const obj = evalNode(callee.object, ctx, d);
            if (obj === SHORT_CIRCUIT)
                return SHORT_CIRCUIT;
            if (callee.optional && (obj === null || obj === undefined)) {
                return SHORT_CIRCUIT;
            }
            const key = callee.computed
                ? evalNode(callee.property, ctx, d)
                : callee.property.name;
            const args = [];
            for (const a of node.arguments) {
                if (a.type === "SpreadElement") {
                    throw new BlockedExpressionError("spread is not allowed");
                }
                args.push(evalNode(a, ctx, d));
            }
            return callMethod(obj, key, args);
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
            return evalNode(stmt.expression, ctx, depth + 1);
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
/**
 * @param options.strict 기본 true(ES 모듈 안의 eval 과 같은 strict). 느슨한(CommonJS) 파일에서 부르던 eval 과 맞출 때만 false.
 *
 * ※ 같은 계산기가 sclab-agent(db-agent) 저장소 `packages/mybatis-mapper/lib/safeExpression.js` 에 있다
 *   (이 파일을 CommonJS 로 옮긴 것). 한쪽을 고치면 다른 쪽도 같이 고칠 것.
 */
function evaluateExpression(source, param, options = {}) {
    const program = parseSource(String(source), options.strict !== false);
    const ctx = { param, nodes: 0 };
    let last;
    // 첫 문장은 앞에 붙인 지시문("use strict" 또는 "use sloppy")이다
    for (let i = 1; i < program.body.length; i++) {
        const v = execStatement(program.body[i], ctx, 0);
        if (v !== EMPTY)
            last = v;
    }
    return last;
}
