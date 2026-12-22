/**
 * XSD 정규식(xs:pattern) → 자바스크립트 정규식(40차 — IDS 제한의 패턴). 근거: W3C XML Schema Part 2 부록 「Regular Expressions」의 문법.
 *
 * 자바스크립트와 다른 곳: 글 전체에 맞아야 하고(^·$는 보통 글자), 「.」은 줄바꿈 둘(\n·\r)만 빼며, \d는 모든 문자의 숫자, \w는 문장 부호·빈칸·제어 글자가 아닌 것,
 * \s는 빈칸 네 가지, \i·\c는 XML 이름의 글자, [a-z-[aeiou]]는 빼기, \p{IsBasicLatin}은 유니코드 블록이다. 게으른 수량자·앞뒤 살피기·역참조·(?: )는 없다.
 * 문법에 맞지 않거나 모르는 블록이면 넘겨짚지 않고 null을 준다(쓰는 쪽이 「셈하지 못함」으로 알린다).
 */

const NAME_START = String.raw`:A-Z_a-z\u{C0}-\u{D6}\u{D8}-\u{F6}\u{F8}-\u{2FF}\u{370}-\u{37D}\u{37F}-\u{1FFF}\u{200C}\u{200D}\u{2070}-\u{218F}\u{2C00}-\u{2FEF}\u{3001}-\u{D7FF}\u{F900}-\u{FDCF}\u{FDF0}-\u{FFFD}\u{10000}-\u{EFFFF}`;
/** 여러 글자를 뜻하는 이스케이프(소문자)가 담는 글자들. 대문자는 그 밖의 글자. w만 거꾸로 적는다 */
const SETS: Record<string, string> = {
  s: String.raw` \t\n\r`,
  d: String.raw`\p{Nd}`,
  i: NAME_START,
  c: NAME_START + String.raw`\-.0-9\u{B7}\u{300}-\u{36F}\u{203F}\u{2040}`,
  W: String.raw`\p{P}\p{Z}\p{C}`,
};
/** 자주 쓰는 유니코드 블록(이름에서 빈칸을 뺀 것) */
const BLOCKS: Record<string, string> = {
  BasicLatin: '0-7F', 'Latin-1Supplement': '80-FF', 'LatinExtended-A': '100-17F', 'LatinExtended-B': '180-24F', IPAExtensions: '250-2AF', SpacingModifierLetters: '2B0-2FF',
  CombiningDiacriticalMarks: '300-36F', Greek: '370-3FF', GreekandCoptic: '370-3FF', Cyrillic: '400-4FF', Armenian: '530-58F', Hebrew: '590-5FF', Arabic: '600-6FF',
  Devanagari: '900-97F', Thai: 'E00-E7F', HangulJamo: '1100-11FF', LatinExtendedAdditional: '1E00-1EFF', GreekExtended: '1F00-1FFF', GeneralPunctuation: '2000-206F',
  SuperscriptsandSubscripts: '2070-209F', CurrencySymbols: '20A0-20CF', LetterlikeSymbols: '2100-214F', NumberForms: '2150-218F', Arrows: '2190-21FF', MathematicalOperators: '2200-22FF',
  CJKSymbolsandPunctuation: '3000-303F', Hiragana: '3040-309F', Katakana: '30A0-30FF', HangulCompatibilityJamo: '3130-318F', CJKUnifiedIdeographsExtensionA: '3400-4DBF',
  CJKUnifiedIdeographs: '4E00-9FFF', HangulSyllables: 'AC00-D7A3', CJKCompatibilityIdeographs: 'F900-FAFF', HalfwidthandFullwidthForms: 'FF00-FFEF',
};
const CATEGORY = /^(L[ultmo]?|M[nce]?|N[dlo]?|P[cdseifo]?|Z[slp]?|S[mcko]?|C[cfon]?)$/;
const CONTROL: Record<string, string> = { n: '\n', r: '\r', t: '\t' };

class NotXsd extends Error {}

/** 글자 묶음: 묶음 글자 하나로 적을 수 있는 것(set)과 「…이 아닌 글자」(others — 한 묶음에 섞지 못해 따로 잇는다) */
interface Group {
  set: string;
  others: string[];
}

const literal = (ch: string): string => (/[\^$\\.*+?()[\]{}|/\-]/.test(ch) ? `\\${ch}` : ch);
/** 묶음 밖의 글자 하나(u 정규식은 묶음 밖의 「-」 앞에 \를 둘 수 없다) */
const plain = (ch: string): string => (ch === '-' ? ch : literal(ch));
/** 묶음 → 글자 하나에 맞는 식 */
const one = (g: Group): string => {
  const all = [...(g.set ? [`[${g.set}]`] : []), ...g.others.map((s) => `[^${s}]`)];
  return all.length === 1 ? all[0]! : `(?:${all.join('|')})`;
};

class Reader {
  private at = 0;
  private readonly s: string[];
  constructor(text: string) {
    this.s = [...text];
  }

  all(): string {
    const out = this.choice();
    if (this.at < this.s.length) throw new NotXsd();
    return out;
  }

  private choice(): string {
    let out = '';
    for (;;) {
      const c = this.s[this.at];
      if (c === undefined || c === ')') return out;
      if (c === '|') {
        out += '|';
        this.at++;
      } else out += this.atom() + this.quantity();
    }
  }

  private atom(): string {
    const c = this.s[this.at++]!;
    if (c === '(') {
      const inner = this.choice();
      if (this.s[this.at++] !== ')') throw new NotXsd();
      return `(?:${inner})`;
    }
    if (c === '[') return this.group();
    if (c === '.') return String.raw`[^\n\r]`;
    if (c === '\\') {
      const e = this.escape();
      return typeof e === 'string' ? plain(e) : one(e);
    }
    // 수량자가 앞에 아무것도 없이 오거나(게으른 수량자·(?: ) 포함) 짝이 없는 괄호
    if ('?*+{}]'.includes(c)) throw new NotXsd();
    return plain(c);
  }

  private quantity(): string {
    const c = this.s[this.at];
    if (c === '?' || c === '*' || c === '+') {
      this.at++;
      return c;
    }
    if (c !== '{') return '';
    const end = this.s.indexOf('}', this.at);
    const text = this.s.slice(this.at, end + 1).join('');
    const m = /^\{(\d+)(,(\d*))?\}$/.exec(text);
    if (!m || (m[3] && Number(m[3]) < Number(m[1]))) throw new NotXsd();
    this.at = end + 1;
    return text;
  }

  /** \ 다음: 글자 하나이거나 글자 묶음 */
  private escape(): string | Group {
    const c = this.s[this.at++];
    if (c === undefined) throw new NotXsd();
    if (CONTROL[c]) return CONTROL[c]!;
    if (c === 'p' || c === 'P') return this.property(c === 'P');
    const low = c.toLowerCase();
    if ('sdic'.includes(low)) return c === low ? { set: SETS[low]!, others: [] } : { set: '', others: [SETS[low]!] };
    if (c === 'W') return { set: SETS.W!, others: [] };
    if (c === 'w') return { set: '', others: [SETS.W!] };
    // 문법은 문장 부호 몇 가지만 허락하지만, 뜻이 하나뿐인 다른 문장 부호(\/ · \")도 그 글자로 읽는다
    if (/[\p{L}\p{N}]/u.test(c)) throw new NotXsd();
    return c;
  }

  private property(not: boolean): Group {
    const end = this.s.indexOf('}', this.at);
    if (this.s[this.at] !== '{' || end < 0) throw new NotXsd();
    const name = this.s.slice(this.at + 1, end).join('');
    this.at = end + 1;
    const block = name.startsWith('Is') ? BLOCKS[name.slice(2)] : undefined;
    if (!block && !CATEGORY.test(name)) throw new NotXsd();
    const set = block ? block.split('-').map((x) => `\\u{${x}}`).join('-') : `\\p{${name}}`;
    return not ? { set: '', others: [set] } : { set, others: [] };
  }

  /** [ 다음부터 짝 ]까지 */
  private group(): string {
    const not = this.s[this.at] === '^';
    if (not) this.at++;
    const g: Group = { set: '', others: [] };
    let minus = '';
    const first = this.at;
    for (;;) {
      const c = this.s[this.at++];
      if (c === undefined) throw new NotXsd();
      if (c === ']') break;
      if (c === '-' && this.s[this.at] === '[' && this.at - 1 > first) {
        this.at++;
        minus = this.group();
        if (this.s[this.at++] !== ']') throw new NotXsd();
        break;
      }
      if (c === '[') throw new NotXsd();
      const from = c === '\\' ? this.escape() : c;
      if (typeof from !== 'string') {
        g.set += from.set;
        g.others.push(...from.others);
        continue;
      }
      // 「a-z」. 맨 끝의 「-」와 빼기(-[ )는 범위가 아니다. 「a--[b]」의 앞 「-」는 묶음의 맨 끝 글자이고 뒤 「-」가 빼기다(charClassSub — 41차)
      const next = this.s[this.at + 1];
      if (this.s[this.at] !== '-' || next === ']' || next === '[' || next === undefined || (next === '-' && this.s[this.at + 2] === '[') || (c === '-' && this.at - 1 === first)) {
        g.set += literal(from);
        continue;
      }
      this.at++;
      const d = this.s[this.at++]!;
      const to = d === '\\' ? this.escape() : d;
      if (typeof to !== 'string' || to.codePointAt(0)! < from.codePointAt(0)!) throw new NotXsd();
      g.set += `${literal(from)}-${literal(to)}`;
    }
    if (!g.set && !g.others.length) throw new NotXsd();
    const yes = one(g);
    const base = not ? `(?:(?!${yes})[^])` : yes;
    return minus ? `(?:(?!${minus})${base})` : base;
  }
}

/** 글 전체에 맞는지 보는 정규식. 옮길 수 없으면 null */
export function xsdPattern(text: string): RegExp | null {
  try {
    return new RegExp(`^(?:${new Reader(text).all()})$`, 'u');
  } catch {
    return null;
  }
}
