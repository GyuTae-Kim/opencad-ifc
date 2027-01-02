/**
 * 여러 언어의 글을 PDF에 적는다(75차, 순수 — DOM 없음). 같은 주인의 OpenCAD STEP 앱(src/app/pdftext.ts)에서 필요한 만큼 가져왔고, 돌려 놓은 글과 글의 너비를 더했다. 글꼴 파일을 넣지도 내려받지도 않는다.
 * - 라틴 글자는 뷰어가 늘 가진 Helvetica(WinAnsi)로, 그 밖(한글 · 한자 · 가나 · 기호 …)은 브라우저 글꼴로 한 글자씩 그려 딴 윤곽선(glyphink.ts)을 글자마다 한 번만 담는 글꼴(Type 3)로 적는다
 * - 그 글꼴에 유니코드 표를 달아, 뷰어에서 글로 찾고 베낄 수 있다. 자모를 나눠 적은 이름(macOS)도 모아 쓴 글자로 찾는다
 * - 이어 쓰거나 오른쪽에서 쓰는 글자(아랍 · 히브리 …)가 든 줄은 그 줄을 통째로 그린다: 글자의 차례와 이어진 꼴이 화면과 같다
 */
import { type Inker, letters, plainOf, SHAPED } from './glyphink';
import { CAP, hex16, type MoreFonts, num, type Page, type Scribe, stream } from './pdf';

/** Helvetica의 글자 너비(크기 1000 — 아스키 32 ~ 126 차례) */
const WIDE = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500,
  667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556,
  500, 722, 500, 500, 500, 334, 260, 334, 584,
];
/** WinAnsi 0xA0 ~ 0xFF의 너비(Helvetica, 크기 1000) */
const HIGH = [
  278, 333, 556, 556, 556, 556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 333, 400, 584, 333, 333, 333, 556, 537, 278, 333, 333, 365, 556, 834, 834, 834, 611, 667, 667, 667, 667, 667, 667, 1000, 722, 667, 667, 667, 667, 278,
  278, 278, 278, 722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611, 556, 556, 556, 556, 556, 556, 889, 500, 556, 556, 556, 556, 278, 278, 278, 278, 556, 556, 556, 556, 556, 556, 556, 584, 611, 556, 556,
  556, 556, 500, 556, 500,
];
/** WinAnsi 0x80 ~ 0x9F에 놓인 문장 부호: 번호와 너비 */
const SIGNS = new Map<string, readonly [number, number]>([['€', [0x80, 556]], ['‚', [0x82, 222]], ['„', [0x84, 333]], ['…', [0x85, 1000]], ['‘', [0x91, 222]], ['’', [0x92, 222]], ['“', [0x93, 333]], ['”', [0x94, 333]], ['•', [0x95, 350]], ['–', [0x96, 556]], ['—', [0x97, 1000]], ['™', [0x99, 1000]]]);
/** 글꼴 하나에 담는 글자 수 */
const FULL = 200;
const SPACES = /\s+/g;

interface Unit {
  /** 글로 찾을 글자(NFC) */
  s: string;
  /** 크기 1000에서의 너비 */
  w: number;
  /** 0은 Helvetica, 그 밖은 딴 글자의 차례 + 1 */
  glyph: number;
  /** Helvetica의 글자 번호들 */
  code: string;
}
const EMPTY: Unit = { s: '', w: 0, glyph: 0, code: '' };
const octal = (n: number): string => `\\${n.toString(8).padStart(3, '0')}`;
const plainWide = (s: string): number => [...s].reduce((n, c) => n + (WIDE[c.charCodeAt(0) - 32] ?? 0), 0);

export class Type {
  private readonly units = new Map<string, Unit>();
  private readonly glyphs: { s: string; w: number; lines: readonly (readonly (readonly [number, number])[])[] }[] = [];
  /** 그리지 못해 유니코드 번호로 적은 글자가 있다 */
  coded = false;
  /** 놓는 표의 머리에 더 적을 말(132차 — mend.ts). 사전 열쇠다 */
  told: readonly string[] = [];
  /** pen이 null이면 브라우저 글꼴로 그릴 수 없다 */
  constructor(private readonly pen: Inker | null) {}
  /** 너비만 재 볼 것(124차): 잰 글자가 저장할 파일에 담기지 않는다 */
  get spare(): Type {
    return Object.assign(new Type(this.pen), { told: this.told });
  }

  /** 글마다의 토막들(같은 글의 너비를 축척마다 다시 묻는다) */
  private readonly rows = new Map<string, Unit[]>();
  private row(text: string): Unit[] {
    let row = this.rows.get(text);
    if (!row) {
      const s = text.replace(SPACES, ' ').trim();
      this.rows.set(text, (row = this.pen && SHAPED.test(s) ? [this.unit(s)] : letters(s).map((c) => this.unit(c))));
    }
    return row;
  }
  /** 미리 그려 보는 동안(95차) 더해진 글자를 남기지 않는다: 어느 쪽을 먼저 보았는지에 따라 파일에 담는 글자의 차례가 달라지지 않게 */
  hush<T>(run: () => T): T {
    const { units, rows, glyphs, coded } = this;
    const [n, u, r] = [glyphs.length, units.size, rows.size];
    try {
      return run();
    } finally {
      for (const [map, had] of [[units, u], [rows, r]] as const) for (const key of [...map.keys()].slice(had)) map.delete(key);
      glyphs.length = n;
      this.coded = coded;
    }
  }
  /** 글의 너비(대문자 높이의 배수) */
  wide(text: string): number {
    return this.row(text).reduce((n, u) => n + u.w, 0) / CAP;
  }
  /** 너비 most(대문자 높이의 배수)에 들게 가운데를 줄인 글: 끝의 번호 · 확장자가 남는다 */
  fit(text: string, most: number): string {
    if (this.wide(text) <= most) return text;
    const list = letters(text);
    const tail = list.slice(-8).join('');
    let n = list.length - 8;
    while (n > 0 && this.wide(`${list.slice(0, n).join('')}…${tail}`) > most) n--;
    return `${list.slice(0, Math.max(0, n)).join('')}…${tail}`;
  }

  /** 한 줄을 적는다. at은 기준선의 왼쪽(mid면 글자의 가운데), h는 대문자 높이(mm), turn은 읽는 쪽의 각(도, 반시계) */
  draw(page: Page | Scribe, text: string, at: readonly [number, number], h: number, { mid = false, turn = 0 }: { mid?: boolean; turn?: number } = {}): void {
    const row = this.row(text);
    const size = h / CAP;
    const wide = row.reduce((n, u) => n + u.w, 0) * size;
    if (!wide) return;
    if ('say' in page) return page.say(text.replace(SPACES, ' ').trim(), at, h, wide, { mid, turn });
    const a = (turn * Math.PI) / 180;
    const [cos, sin] = turn === 90 ? [0, 1] : turn ? [Math.cos(a), Math.sin(a)] : [1, 0];
    const [dx, dy] = mid ? [-wide / 2, -h / 2] : [0, 0];
    const out: string[] = [];
    let [font, run] = [-1, ''];
    const end = (): void => {
      if (run) out.push(font ? `<${run}> Tj` : `(${run}) Tj`);
      run = '';
    };
    for (const u of row) {
      if (!u.glyph && !u.code) continue;
      const f = Math.ceil(u.glyph / FULL);
      if (f !== font) {
        end();
        font = f;
        out.push(`/F${f + 1} ${num(size * 1000)} Tf`);
      }
      run += u.glyph ? (((u.glyph - 1) % FULL) + 1).toString(16).padStart(2, '0') : u.code;
    }
    end();
    page.put(`BT ${[cos, sin, -sin, cos].map(num).join(' ')} ${num(at[0] + dx * cos - dy * sin)} ${num(at[1] + dx * sin + dy * cos)} Tm ${out.join(' ')} ET`);
  }

  private unit(c: string): Unit {
    let u = this.units.get(c);
    if (!u) this.units.set(c, (u = this.make(c)));
    return u;
  }
  private make(c: string): Unit {
    const s = plainOf(c);
    if (!s) return EMPTY;
    if (s.length === 1) {
      const n = s.charCodeAt(0);
      if (n >= 32 && n < 127) return { s, w: plainWide(s), glyph: 0, code: '()\\'.includes(s) ? `\\${s}` : s };
      const [code, w] = SIGNS.get(s) ?? [n, n >= 0xa0 && n <= 0xff ? HIGH[n - 0xa0] : undefined];
      if (w !== undefined) return { s, w, glyph: 0, code: octal(code) };
    }
    const ink = this.pen?.ink(c);
    if (ink) {
      const w = Math.round(ink.wide * CAP);
      return ink.lines.length || w ? { s, w, glyph: this.glyphs.push({ s, w, lines: ink.lines }), code: '' } : EMPTY;
    }
    this.coded = true;
    const code = [...s].map((x) => `<${x.codePointAt(0)!.toString(16).toUpperCase()}>`).join('');
    return { s: code, w: plainWide(code), glyph: 0, code };
  }

  /** 딴 글자들의 글꼴 */
  readonly fonts: MoreFonts = (first) => {
    const objects: string[] = [];
    const names: string[] = [];
    for (let i = 0; i < this.glyphs.length; i += FULL) {
      const set = this.glyphs.slice(i, i + FULL);
      const at = first + objects.length;
      const box = [0, 0, 0, 0];
      const drawn = set.map(({ w, lines }) => {
        const b = [Infinity, Infinity, -Infinity, -Infinity];
        const rings = lines.map((l) =>
          l.map(([x, y], k) => {
            const [p, q] = [Math.round(x * CAP), Math.round(y * CAP)];
            [b[0], b[1], b[2], b[3]] = [Math.min(b[0]!, p), Math.min(b[1]!, q), Math.max(b[2]!, p), Math.max(b[3]!, q)];
            return `${p} ${q} ${k ? 'l' : 'm'}`;
          }).join(' '),
        );
        const own = lines.length ? b : [0, 0, 0, 0];
        [box[0], box[1], box[2], box[3]] = [Math.min(box[0]!, own[0]!), Math.min(box[1]!, own[1]!), Math.max(box[2]!, own[2]!), Math.max(box[3]!, own[3]!)];
        return stream(`${w} 0 ${own.join(' ')} d1${rings.length ? `\n${rings.join('\n')}\nf*` : ''}`);
      });
      names.push(`/F${Math.ceil((i + 1) / FULL) + 1} ${at} 0 R`);
      const each = <T>(run: (x: (typeof set)[number], n: number) => T): T[] => set.map((x, k) => run(x, k + 1));
      objects.push(
        `<< /Type /Font /Subtype /Type3 /FontBBox [${box.join(' ')}] /FontMatrix [0.001 0 0 0.001 0 0] /Resources << >> /FirstChar 1 /LastChar ${set.length} /Widths [${set.map((x) => x.w).join(' ')}] /Encoding << /Type /Encoding /Differences [1 ${each((_, n) => `/g${n}`).join(' ')}] >> /CharProcs << ${each((_, n) => `/g${n} ${at + 1 + n} 0 R`).join(' ')} >> /ToUnicode ${at + 1} 0 R >>`,
        stream(unicode(each(({ s }, n) => `<${n.toString(16).padStart(2, '0')}> <${hex16(s)}>`))),
        ...drawn,
      );
    }
    return { names: names.join(' '), objects };
  };
}

/** 글자 번호 → 유니코드 표. 한 묶음에 100줄까지 */
function unicode(rows: readonly string[]): string {
  const parts: string[] = [];
  for (let i = 0; i < rows.length; i += 100) parts.push(`${Math.min(100, rows.length - i)} beginbfchar\n${rows.slice(i, i + 100).join('\n')}\nendbfchar`);
  return `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<00> <ff>\nendcodespacerange\n${parts.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
}
