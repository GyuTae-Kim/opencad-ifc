/**
 * 시험 환경(jsdom)의 querySelector · querySelectorAll · matches · closest를 빠른 것으로 바꾼다(시간만 — 답은 같다). 시험 도우미이고 앱에는 들지 않는다.
 *
 * - 까닭: 화면 시험 시간의 10~25%가 nwsapi의 요소 찾기였다(2026-12-25 프로파일). nwsapi는 요소의 속성을 하나 읽을 때마다 바깥 껍데기(wrapper)의 검사를 거치고,
 *   찾을 때마다 문서 전체의 배열을 새로 만든다. 여기서는 jsdom 안쪽의 나무와 속성 표를 바로 읽는다.
 * - 바꾸는 자리: jsdom은 요소 찾기를 문서마다 하나인 matcher(_nwsapi, 스타일 규칙은 _nwsapiDontThrow)에 맡긴다. 그 함수 넷만 갈아 끼운다.
 * - 풀 수 있는 선택자만 여기서 답한다(아래 compile). 그 밖의 것 · 틀린 선택자 · 다른 문서는 본디 matcher가 답한다.
 * - MODE를 'check'로 바꾸면 부를 때마다 본디 답과 견주어 다르면 던진다. 이 파일이나 jsdom을 고친 뒤 온 시험을 한 번 이렇게 돌린다(2026-12-25에 다섯 저장소의 온 시험에서 다른 답 0).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
type Impl = any;
type Test = (el: Impl, scope: Impl) => boolean;
/** 결합자로 이은 것: 맨 오른쪽 하나와, 그 왼쪽 */
interface Chain {
  tests: Test[];
  /** 맨 오른쪽 것의 id(있으면 문서의 id 표에서 바로 찾는다) */
  id?: string;
  left?: { how: ' ' | '>' | '+' | '~'; of: Chain };
}

/** 'check'로 바꾸면 부를 때마다 본디 답과 견주어 다르면 던진다 */
const MODE: 'on' | 'check' = 'on';
/** 값의 대소문자를 가리지 않는 HTML 속성(HTML 명세 「Case-sensitivity of selectors」) */
const LOOSE = new Set('accept accept-charset align alink axis bgcolor charset checked clear codetype color compact declare defer dir direction disabled enctype face frame hreflang http-equiv lang language link media method multiple nohref noresize noshade nowrap readonly rel rev rules scope scrolling selected shape target text type valign valuetype vlink'.split(' '));
const NAME = /-?[_a-zA-Z\u0080-\uffff][-\w\u0080-\uffff]*/y;
const ATTR = /\[\s*([_a-zA-Z][-\w]*)\s*(?:([~|^$*]?=)\s*(?:"([^"\\]*)"|'([^'\\]*)'|(-?[_a-zA-Z\u0080-\uffff][-\w\u0080-\uffff]*))\s*)?\]/y;

function symbols(doc: Document): { impl: symbol; wrapper: symbol; tree: symbol } | null {
  const find = (o: object, name: string): symbol | undefined => Object.getOwnPropertySymbols(o).find((s) => s.description === name);
  const impl = find(doc, 'impl');
  const d = impl && (doc as Impl)[impl];
  const [wrapper, tree] = d ? [find(d, 'wrapper'), find(d, 'DOM SymbolTree')] : [];
  return impl && wrapper && tree ? { impl, wrapper, tree } : null;
}

function fastDom(doc: Document): void {
  const names = symbols(doc);
  // jsdom의 판이 바뀌어 안쪽 구조가 다르면 알린다: 말없이 느린 것으로 돌아가지 않게
  if (!names || doc.compatMode !== 'CSS1Compat') throw new Error('fast-dom: jsdom의 안쪽 구조가 바뀌었거나 옛 문서 방식입니다');
  const { impl: IMPL, wrapper: WRAP, tree: TREE } = names;
  const root: Impl = (doc as Impl)[IMPL];
  const HTML = doc.documentElement.namespaceURI;
  const cache = new Map<string, Chain[] | null>();

  const attr = (el: Impl, name: string): string | undefined => el._attributesByNameMap.get(name)?.[0]._value;
  const isEl = (n: Impl): boolean => n._attributesByNameMap !== undefined;
  const parent = (el: Impl): Impl => {
    const p = el[TREE]?.parent;
    return p && isEl(p) ? p : null;
  };
  const before = (el: Impl): Impl => {
    let p = el[TREE]?.previousSibling;
    while (p && !isEl(p)) p = p[TREE].previousSibling;
    return p ?? null;
  };
  const after = (el: Impl): Impl => {
    let p = el[TREE]?.nextSibling;
    while (p && !isEl(p)) p = p[TREE].nextSibling;
    return p ?? null;
  };

  const hits = (c: Chain, el: Impl, scope: Impl): boolean => {
    for (const t of c.tests) if (!t(el, scope)) return false;
    const { left } = c;
    if (!left) return true;
    if (left.how === '>') return !!(el = parent(el)) && hits(left.of, el, scope);
    if (left.how === '+') return !!(el = before(el)) && hits(left.of, el, scope);
    const next = left.how === ' ' ? parent : before;
    for (el = next(el); el; el = next(el)) if (hits(left.of, el, scope)) return true;
    return false;
  };
  const any = (l: readonly Chain[], el: Impl, scope: Impl): boolean => {
    for (const c of l) if (hits(c, el, scope)) return true;
    return false;
  };

  /** 선택자 목록을 푼다. 모르는 것이 하나라도 있으면 null */
  function compile(text: string): Chain[] | null {
    if (text.includes('\\')) return null;
    let i = 0;
    const eat = (re: RegExp): RegExpExecArray | null => {
      re.lastIndex = i;
      const m = re.exec(text);
      if (m) i = re.lastIndex;
      return m;
    };
    const space = /\s*/y;
    const list: Chain[] = [];
    for (;;) {
      eat(space);
      let chain: Chain | null = null;
      let how: ' ' | '>' | '+' | '~' = ' ';
      for (;;) {
        const one: Chain = { tests: [] };
        const from = i;
        const tag = text[i] === '*' ? (i++, null) : eat(NAME)?.[0];
        for (;;) {
          const c = text[i];
          if (c === '#' || c === '.') {
            i++;
            const n = eat(NAME)?.[0];
            if (!n) return null;
            if (c === '#') {
              one.id = n;
              one.tests.push((el) => attr(el, 'id') === n);
            } else {
              const word = ` ${n} `;
              one.tests.push((el) => {
                const v = attr(el, 'class');
                return v !== undefined && (v === n || (v.length > n.length && ` ${/[\t\n\f\r]/.test(v) ? v.replace(/[\t\n\f\r]/g, ' ') : v} `.includes(word)));
              });
            }
          } else if (c === '[') {
            const m = eat(ATTR);
            if (!m) return null;
            const [name, op, v] = [m[1]!, m[2], m[3] ?? m[4] ?? m[5] ?? ''];
            const low = name.toLowerCase();
            const get = (el: Impl): string | undefined => attr(el, el._namespaceURI === HTML ? low : name);
            if (!op) one.tests.push((el) => get(el) !== undefined);
            else {
              if (!v && op !== '=') return null;
              const ok = { '=': (x: string, y: string) => x === y, '~=': (x: string, y: string) => !/\s/.test(y) && x.split(/\s+/).includes(y), '|=': (x: string, y: string) => x === y || x.startsWith(`${y}-`), '^=': (x: string, y: string) => x.startsWith(y), '$=': (x: string, y: string) => x.endsWith(y), '*=': (x: string, y: string) => x.includes(y) }[op]!;
              const loose = LOOSE.has(low) ? v.toLowerCase() : null;
              one.tests.push((el) => {
                const x = get(el);
                return x !== undefined && (ok(x, v) || (loose !== null && el._namespaceURI === HTML && ok(x.toLowerCase(), loose)));
              });
            }
          } else if (c === ':') {
            const m = /:([-a-z]+)(\()?/y;
            const p = eat(m);
            if (!p) return null;
            if (p[2]) {
              if (!/^(?:not|is|where)$/.test(p[1]!)) return null;
              // 짝이 맞는 닫는 괄호까지(따옴표 안은 세지 않는다)
              let [depth, quote] = [1, ''];
              const start = i;
              for (; i < text.length && depth; i++) {
                const q = text[i]!;
                if (quote) quote = q === quote ? '' : quote;
                else if (q === '"' || q === "'") quote = q;
                else depth += q === '(' ? 1 : q === ')' ? -1 : 0;
              }
              const inner = depth ? null : compile(text.slice(start, i - 1));
              if (!inner) return null;
              one.tests.push(p[1] === 'not' ? (el, s) => !any(inner, el, s) : (el, s) => any(inner, el, s));
            } else if (p[1] === 'first-child') one.tests.push((el) => !!el[TREE]?.parent && !before(el));
            else if (p[1] === 'last-child') one.tests.push((el) => !!el[TREE]?.parent && !after(el));
            else if (p[1] === 'scope') one.tests.push((el, s) => el === s);
            else return null;
          } else break;
        }
        if (i === from) return null;
        if (tag) {
          const low = tag.toLowerCase();
          one.tests.unshift((el) => el._localName === (el._namespaceURI === HTML ? low : tag));
        }
        if (chain) one.left = { how, of: chain };
        chain = one;
        const gap = /\s*([>+~])\s*|\s+/y;
        const at = i;
        const g = eat(gap);
        if (!g) break;
        if (!g[1] && (i >= text.length || text[i] === ',')) {
          i = at;
          break;
        }
        how = (g[1] as typeof how) ?? ' ';
      }
      list.push(chain);
      eat(space);
      if (i >= text.length) return list;
      if (text[i++] !== ',') return null;
    }
  }
  const of = (text: string): Chain[] | null => {
    let c = cache.get(text);
    if (c === undefined) cache.set(text, (c = compile(text)));
    return c;
  };

  /** ctx 아래의 맞는 요소들을 문서의 차례로. one이면 첫 것만 */
  const find = (l: readonly Chain[], ctx: Impl, one: boolean): Impl[] => {
    const out: Impl[] = [];
    const scope = isEl(ctx) ? ctx : (ctx.documentElement ?? null);
    const { id } = l[0]!;
    if (l.length === 1 && id !== undefined && (ctx === root || ctx._attached)) {
      const own: Impl[] = root._ids?.[id] ?? [];
      // 같은 id가 여럿이면 차례를 알 수 없어 나무를 걷는다
      if (own.length < 2) {
        for (const el of own) {
          let p = el[TREE]?.parent;
          while (p && p !== ctx) p = p[TREE].parent;
          if (p && hits(l[0]!, el, scope)) out.push(el);
        }
        return out;
      }
    }
    let n = ctx[TREE]?.firstChild;
    while (n) {
      if (isEl(n) && any(l, n, scope)) {
        out.push(n);
        if (one) return out;
      }
      let next = n[TREE].firstChild;
      while (!next && n && n !== ctx) {
        next = n[TREE].nextSibling;
        if (!next) n = n[TREE].parent;
      }
      n = n === ctx ? null : next;
    }
    return out;
  };

  const swap = (m: Impl): Impl => {
    if (!m || m.fast) return m;
    const old = { select: m.select, first: m.first, match: m.match, closest: m.closest };
    const wraps = (l: Impl[]): Impl[] => l.map((x) => x[WRAP]);
    const mine: Record<string, (c: Chain[], el: Impl) => unknown> = {
      select: (c, el) => wraps(find(c, el, false)),
      first: (c, el) => find(c, el, true)[0]?.[WRAP] ?? null,
      match: (c, el) => any(c, el, el),
      closest: (c, el) => {
        const self = el;
        for (; el; el = parent(el)) if (any(c, el, self)) return el[WRAP];
        return null;
      },
    };
    const own = { ...m, fast: true };
    for (const k of ['select', 'first', 'match', 'closest'] as const)
      own[k] = (text: string, el: Impl, ...rest: unknown[]): unknown => {
        const [c, node] = [typeof text === 'string' && !rest.length ? of(text) : null, el?.[IMPL]];
        if (!c || !node) return old[k].call(m, text, el, ...rest);
        const got = mine[k]!(c, node);
        if (MODE === 'check') {
          const want = old[k].call(m, text, el);
          const same = k === 'select' ? (got as unknown[]).length === (want as unknown[]).length && (got as unknown[]).every((x, i) => x === (want as unknown[])[i]) : k === 'match' ? got === !!want : got === (want ?? null);
          if (!same) throw new Error(`fast-dom: ${k}(${JSON.stringify(text)}) 답이 다름 — ${Array.isArray(got) ? got.length : String(got)} ≠ ${Array.isArray(want) ? want.length : String(want)}`);
        }
        return got;
      };
    return own;
  };
  for (const key of ['_nwsapi', '_nwsapiDontThrow']) {
    let now = swap(root[key]);
    Object.defineProperty(root, key, { configurable: true, enumerable: true, get: () => now, set: (v) => void (now = swap(v)) });
  }
}

if (typeof document !== 'undefined') fastDom(document);
