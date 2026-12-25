/**
 * 배치(Layout)가 든 DXF를 다시 읽는 작은 읽개(87차 — 시험 도우미). 앱의 쓰기 코드를 쓰지 않는다. 짜임이 어긋나면 던진다: 줄의 짝, 절의 차례, 핸들의 겹침, 끊긴 이음, 배치 · 블록 · 뷰포트의 이음(src/app/dxfset.ts 맨 위의 표).
 * 배치마다 종이에 보이는 것을 낸다: 배치의 도형은 그대로, 모형의 도형은 뷰포트로 본 자리(종이의 mm)로 옮겨 뷰포트의 네모에 걸치는 것만
 */
import { isText, type P2, type Pdf, type PdfText } from './pdfread';

interface Item {
  type: string;
  codes: [number, string][];
}
/** 종이에 보이는 선(닫혔으면 처음 점을 되풀이) · 호 · 채움 · 글 */
export interface Seen {
  layer: string;
  /** 선의 점들, 채움이면 바깥 고리와 구멍들 */
  at: P2[][];
  fill?: true;
  arc?: { c: P2; r: number; from: number; to: number };
  /** 글은 가운데(left면 왼쪽 끝의 가운데 높이)의 자리 */
  text?: { text: string; p: P2; h: number; turn: number; left: boolean };
  color?: number;
  weight?: number;
}
export interface Layout {
  name: string;
  w: number;
  h: number;
  media: string;
  /** 배치에 적은 것과, 뷰포트로 본 모형의 것 */
  own: Seen[];
  model: Seen[];
  /** 도면을 보는 뷰포트: 종이의 네모와, 종이의 1 mm가 모형의 몇 단위인지 */
  view?: { box: [number, number, number, number]; per: number; locked: boolean; layer: string };
}
const all = (o: Item, code: number): string[] => o.codes.filter(([c]) => c === code).map(([, v]) => v);
const must = (ok: unknown, why: string): void => {
  if (!ok) throw new Error(`DXF: ${why}`);
};
const one = (o: Item, code: number): string => {
  const v = all(o, code);
  must(v.length === 1, `${o.type}의 ${code}이 ${v.length}개`);
  return v[0]!;
};
const num = (o: Item, code: number): number => Number(one(o, code));
/** 하위 표지 marker 뒤에서 다음 표지 앞까지 */
const part = (o: Item, marker: string): Item => {
  const at = o.codes.findIndex(([c, v]) => c === 100 && v === marker);
  must(at >= 0, `${o.type}에 ${marker}가 없음`);
  const end = o.codes.findIndex(([c], i) => i > at && c === 100);
  return { type: `${o.type}/${marker}`, codes: o.codes.slice(at + 1, end < 0 ? undefined : end) };
};
/** 반응자 묶음 밖의 첫 330 */
const ownerOf = (o: Item): string => {
  let inside = false;
  for (const [c, v] of o.codes) {
    if (c === 102) inside = v.startsWith('{');
    else if (c === 330 && !inside) return v;
  }
  throw new Error(`DXF: ${o.type} 주인 없음`);
};
const said = (s: string): string => s.replace(/\\U\+([0-9A-F]{4})/g, (_, x: string) => String.fromCharCode(parseInt(x, 16)));

/** 파일의 짜임을 보고 배치들을 탭의 차례로 */
export function readLayouts(text: string): { layouts: Layout[]; layers: Map<string, Item>; header: Map<string, string>; all: Seen[]; handles: number } {
  must(/^[\x20-\x7e\r\n]*$/.test(text) && text.endsWith('  0\r\nEOF\r\n'), '글자나 끝');
  const lines = text.slice(0, -2).split('\r\n');
  must(lines.length % 2 === 0, '줄의 짝');
  const sections = new Map<string, Item[]>();
  let now: Item[] | null = null;
  const head: [number, string][] = [];
  for (let i = 0; i < lines.length; i += 2) {
    const [code, v] = [Number(lines[i]), lines[i + 1]!];
    must(/^ *\d+$/.test(lines[i]!), `줄 ${i + 1}: ${lines[i]}`);
    if (((code >= 10 && code < 60) || (code >= 110 && code < 150) || (code >= 210 && code < 240)) && !/^-?\d+\.\d+$/.test(v)) throw new Error(`DXF: 실수 ${code} ${v}`);
    if (code === 0 && v === 'SECTION') {
      must(!now, 'SECTION 안의 SECTION');
      sections.set(lines[(i += 2) + 1]!, (now = []));
    } else if (code === 0 && v === 'ENDSEC') now = null;
    else if (code === 0) now ? now.push({ type: v, codes: [] }) : must(v === 'EOF', `절 밖 ${v}`);
    else if (sections.size === 1) head.push([code, v]);
    else now!.at(-1)!.codes.push([code, v]);
  }
  must([...sections.keys()].join() === 'HEADER,CLASSES,TABLES,BLOCKS,ENTITIES,OBJECTS', `절 ${[...sections.keys()]}`);
  const header = new Map<string, string>();
  head.forEach(([c, v], i) => c === 9 && header.set(v, head[i + 1]![1]));
  must(header.get('$ACADVER') === 'AC1015', '판');
  const [tables, blocks, entities, objects] = ['TABLES', 'BLOCKS', 'ENTITIES', 'OBJECTS'].map((n) => sections.get(n)!) as [Item[], Item[], Item[], Item[]];

  // 핸들: 겹치지 않고 $HANDSEED보다 작고, 가리키는 것이 모두 있다
  const by = new Map<string, Item>();
  for (const o of [...tables, ...blocks, ...entities, ...objects]) {
    if (o.type === 'ENDTAB') continue;
    const h = one(o, o.type === 'DIMSTYLE' && all(o, 105).length ? 105 : 5);
    must(!by.has(h), `핸들 ${h}이 겹침`);
    must(parseInt(h, 16) < parseInt(header.get('$HANDSEED')!, 16), `핸들 ${h}이 $HANDSEED보다 큼`);
    by.set(h, o);
  }
  for (const o of by.values()) for (const [c, v] of o.codes) if ([330, 331, 340, 350, 390].includes(c) && v !== '0') must(by.has(v), `${o.type}의 ${c}이 없는 핸들 ${v}`);
  const table = (name: string): Map<string, Item> => new Map(tables.filter((o) => o.type === name && all(o, 100).length === 2).map((o) => [one(o, 2), o]));
  const [layers, styles, records] = [table('LAYER'), table('STYLE'), table('BLOCK_RECORD')];
  for (const [i, o] of tables.entries()) if (o.type === 'TABLE') must(tables.slice(i + 1).findIndex((x) => x.type === 'ENDTAB') === num(o, 70), `표 ${one(o, 2)}의 항목 수`);
  must([...records.keys()][0] === '*Model_Space' && [...records.keys()].slice(1).every((n, i) => n === `*Paper_Space${i ? i - 1 : ''}`), `공간의 이름 ${[...records.keys()]}`);

  // 블록: 공간마다 BLOCK · ENDBLK 한 짝. 모형과 첫 배치는 비었다
  const inBlock = new Map<string, Item[]>();
  let open: string | null = null;
  for (const o of blocks) {
    if (o.type === 'BLOCK') {
      must(open === null, 'BLOCK 안의 BLOCK');
      open = one(o, 2);
      must(one(o, 330) === one(records.get(open)!, 5) && all(o, 67).join() === (open === '*Model_Space' ? '' : '1'), `BLOCK ${open}`);
      inBlock.set(open, []);
    } else if (o.type === 'ENDBLK') {
      must(open !== null && one(o, 330) === one(records.get(open)!, 5), `ENDBLK ${open}`);
      open = null;
    } else inBlock.get(open!)!.push(o);
  }
  must([...inBlock.keys()].join() === [...records.keys()].join(), '블록과 기록');
  must(!inBlock.get('*Model_Space')!.length && !inBlock.get('*Paper_Space')!.length, 'ENTITIES에 있어야 할 도형이 BLOCKS에 있음');

  // 배치: 사전 ↔ LAYOUT ↔ BLOCK_RECORD
  const root = objects[0]!;
  must(root.type === 'DICTIONARY' && one(root, 330) === '0', '루트 사전');
  const dict = by.get(all(root, 350)[all(root, 3).indexOf('ACAD_LAYOUT')]!)!;
  const [names, refs] = [all(dict, 3), all(dict, 350)];
  must(names.length === refs.length && names.length === records.size && new Set(names.map((n) => n.toUpperCase())).size === names.length, '배치의 이름');
  must(names.every((n) => !/[<>/\\":;?*|,=`]/.test(said(n)) && n.length < 256), `배치 이름의 글자 ${names}`);
  const spaceOf = new Map<string, number>();
  const pages = refs.map((ref, i) => {
    const o = by.get(ref)!;
    must(o.type === 'LAYOUT' && ownerOf(o) === one(dict, 5), `배치 ${i}`);
    const [plot, own] = [part(o, 'AcDbPlotSettings'), part(o, 'AcDbLayout')];
    const record = by.get(one(own, 330))!;
    must(one(own, 1) === names[i] && num(own, 71) === i, `배치 ${i}의 이름과 차례`);
    must(record === [...records.values()][i] && one(record, 340) === ref, `배치 ${i}의 공간`);
    spaceOf.set(one(record, 5), i);
    return { o, plot, own };
  });

  // 도형: 주인의 공간과 67 · 410 · 절이 맞고, 도면층과 글자 모양이 표에 있다
  const spaces: Item[][] = pages.map(() => []);
  const place = (o: Item, block?: string): void => {
    const i = spaceOf.get(one(o, 330));
    must(i !== undefined, `${o.type}의 주인`);
    must(block ? block === [...records.keys()][i!] : i! < 2, `${o.type}이 놓인 절`);
    must(all(o, 67).join() === (i ? '1' : '') && all(o, 410).join() === (i ? names[i!] : ''), `${o.type}의 67 · 410`);
    must(layers.has(one(part(o, 'AcDbEntity'), 8)), `없는 도면층 ${all(o, 8)}`);
    if (o.type === 'TEXT') must(styles.has(one(o, 7)), '글자 모양');
    spaces[i!]!.push(o);
  };
  entities.forEach((o) => place(o));
  for (const [name, list] of inBlock) list.forEach((o) => place(o, name));

  /** 도형 하나를 그 공간의 좌표로 */
  const seen = (o: Item): Seen => {
    const to = (x: number, y: number): P2 => [x, y];
    const base = { layer: said(one(o, 8)), ...(all(o, 62).length ? { color: num(o, 62) } : {}), ...(all(o, 370).length ? { weight: num(o, 370) } : {}) };
    const run = (c: Item): P2[] => {
      const [x, y] = [all(c, 10), all(c, 20)];
      return x.map((v, i) => to(Number(v), Number(y[i])));
    };
    if (o.type === 'LINE') return { ...base, at: [[to(num(o, 10), num(o, 20)), to(num(o, 11), num(o, 21))]] };
    if (o.type === 'LWPOLYLINE') {
      const p = run(o);
      must(p.length === num(o, 90), '꺾은선의 점의 수');
      return { ...base, at: [num(o, 70) & 1 ? [...p, p[0]!] : p] };
    }
    if (o.type === 'ARC') {
      const c = to(num(o, 10), num(o, 20));
      return { ...base, at: [], arc: { c, r: num(o, 40), from: num(o, 50), to: num(o, 51) } };
    }
    if (o.type === 'HATCH') {
      const rings: P2[][] = [];
      let left = 0;
      const own = part(o, 'AcDbHatch');
      own.codes.forEach(([c, v], i) => {
        if (c === 93) rings.push([]), (left = Number(v));
        else if (c === 10 && left) left--, rings.at(-1)!.push(to(Number(v), Number(own.codes[i + 1]![1])));
      });
      must(rings.length === num(o, 91) && !left && one(o, 2) === 'SOLID', '채움의 고리');
      return { ...base, at: rings, fill: true };
    }
    must(o.type === 'TEXT', `종류 ${o.type}`);
    const left = one(o, 72) === '0';
    must(one(o, 73) === '2', '글의 맞춤');
    return { ...base, at: [], text: { text: said(one(o, 1)).replace(/%%%/g, '%').replace(/\^ /g, '^'), p: to(num(o, 11), num(o, 21)), h: num(o, 40), turn: Number(all(o, 50)[0] ?? 0), left } };
  };
  const model = spaces[0]!.map(seen).map((s) => {
    const p = s.text ? [s.text.p] : s.arc ? [s.arc.c] : s.at.flat();
    const r = s.arc?.r ?? 0;
    const span = (c: 0 | 1): P2 => p.reduce<P2>(([a, b], q) => [Math.min(a, q[c] - r), Math.max(b, q[c] + r)], [Infinity, -Infinity]);
    return { s, x: span(0), y: span(1) };
  });
  const layouts = pages.slice(1).map(({ plot, own }, i): Layout => {
    const [w, h] = [num(plot, 44), num(plot, 45)];
    const list = spaces[i + 1]!;
    const views = list.filter((o) => o.type === 'VIEWPORT');
    const main = views.find((o) => one(o, 69) === '1');
    must(main && one(own, 331) === one(main, 5) && one(main, 68) === '1' && views.length < 3 && new Set(views.map((o) => one(o, 69))).size === views.length, `배치 ${i + 1}의 뷰포트`);
    must(one(plot, 72) === '1' && num(plot, 142) === 1 && num(plot, 143) === 1 && num(own, 11) === w && num(own, 21) === h && num(main!, 40) === w && num(main!, 41) === h, `배치 ${i + 1}의 용지`);
    const out: Layout = { name: said(names[i + 1]!), w, h, media: one(plot, 4), own: list.filter((o) => o.type !== 'VIEWPORT').map(seen), model: [] };
    const eye = views.find((o) => o !== main);
    if (!eye) return out;
    must([16, 26, 36, 17, 27, 51].map((c) => num(eye, c)).join() === '0,0,1,0,0,0', '위에서 똑바로 보는 뷰포트');
    const [x, y, vw, vh, u, v, high] = [10, 20, 40, 41, 12, 22, 45].map((c) => num(eye, c)) as [number, number, number, number, number, number, number];
    const k = vh / high;
    out.view = { box: [x - vw / 2, y - vh / 2, x + vw / 2, y + vh / 2], per: 1 / k, locked: !!(num(eye, 90) & 16384), layer: one(eye, 8) };
    const go = ([p, q]: P2): P2 => [x + (p - u) * k, y + (q - v) * k];
    const [p0, p1, q0, q1] = [u - vw / 2 / k, u + vw / 2 / k, v - high / 2, v + high / 2];
    out.model = model.flatMap(({ s, x: [a, b], y: [c, d] }) => (a < p1 && b > p0 && c < q1 && d > q0 ? [{ ...s, at: s.at.map((l) => l.map(go)), ...(s.arc ? { arc: { ...s.arc, c: go(s.arc.c), r: s.arc.r * k } } : {}), ...(s.text ? { text: { ...s.text, p: go(s.text.p), h: s.text.h * k } } : {}) }] : []));
    return out;
  });
  return { layouts, layers, header, all: model.map((m) => m.s), handles: by.size };
}

/** PDF의 기본 글꼴(WinAnsi)에서 제어 문자의 자리에 놓인 부호들 */
const SIGNS: Readonly<Record<number, string>> = { 0x80: '€', 0x85: '…', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x99: '™' };
/** 점의 자리를 tol의 칸으로 나눠, 가까운 것이 있는지 */
class Near<T> {
  private readonly cells = new Map<string, { p: P2; v: T }[]>();
  constructor(private readonly tol: number) {}
  add(p: P2, v: T): void {
    const key = p.map((c) => Math.floor(c / this.tol)).join();
    this.cells.get(key)?.push({ p, v }) ?? this.cells.set(key, [{ p, v }]);
  }
  find(p: P2): T[] {
    const [x, y] = p.map((c) => Math.floor(c / this.tol)) as P2;
    return [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => this.cells.get([x + i, y + j].join()) ?? [])).filter((e) => Math.hypot(e.p[0] - p[0], e.p[1] - p[1]) <= this.tol).map((e) => e.v);
  }
}
/** 배치 하나와 PDF의 같은 쪽의 다른 것들(종이에서 tol mm까지 같은 것으로 본다)과, 견준 수. wideOf는 글의 너비(대문자 높이의 배수): PDF의 글은 왼쪽 끝의 자리만 알 수 있다 */
export function unlike(page: Pdf, sheet: Layout, wideOf: (text: string) => number, tol = 0.05): { bad: string[]; count: Record<string, number> } {
  const bad: string[] = [];
  const count: Record<string, number> = {};
  const add = (k: string, n = 1): void => void (count[k] = (count[k] ?? 0) + n);
  const list = [...sheet.own, ...sheet.model];
  if (Math.abs(page.w - sheet.w) > 0.01 || Math.abs(page.h - sheet.h) > 0.01) bad.push(`용지 ${page.w}×${page.h} ≠ ${sheet.w}×${sheet.h}`);
  const show = (p: readonly P2[]): string => p.slice(0, 3).map((q) => q.map((v) => v.toFixed(2)).join()).join(' ');
  // 선: 토막마다. 같은 토막을 여러 번 그었으면 한 번으로. 아주 짧은 토막은 찾지 않는다(두 끝이 서로의 자리에서 tol 안이다)
  type Line = { a: P2; b: P2 };
  const cut = (runs: readonly (readonly P2[])[]): Line[] => runs.flatMap((r) => r.slice(1).map((b, i) => ({ a: r[i]!, b })));
  const paths = page.marks.flatMap((m) => (isText(m) ? [] : [m]));
  const [strokes, drawn] = [cut(paths.filter((m) => !m.fill && !m.clip && !m.curves).flatMap((m) => m.at)), cut(list.filter((s) => !s.fill).flatMap((s) => s.at))];
  const missing = (from: readonly Line[], to: readonly Line[]): Line[] => {
    const at = new Near<Line>(tol);
    for (const l of to) at.add(l.a, l), at.add(l.b, l);
    return from.filter(({ a, b }) => Math.hypot(a[0] - b[0], a[1] - b[1]) > 1.5 * tol && !at.find(a).some((l) => [l.a, l.b].some((q) => Math.hypot(q[0] - b[0], q[1] - b[1]) <= tol)));
  };
  add('선', strokes.length);
  for (const [who, l] of [['DXF에 없는 선', missing(strokes, drawn)], ['PDF에 없는 선', missing(drawn, strokes)]] as const) if (l.length) bad.push(`${who} ${l.length}: ${show([l[0]!.a, l[0]!.b])}`);
  // 호: PDF의 곡선의 점이 모두 그 호에 있고 두 끝이 같다
  const arcs = list.flatMap((s) => (s.arc ? [s.arc] : []));
  const curves = paths.filter((m) => m.curves);
  add('호', curves.length);
  if (arcs.length !== curves.length) bad.push(`호 ${curves.length} ≠ ${arcs.length}`);
  for (const m of curves) {
    const p = m.at[0]!;
    const end = ({ c, r }: (typeof arcs)[number], deg: number): P2 => [c[0] + r * Math.cos((deg * Math.PI) / 180), c[1] + r * Math.sin((deg * Math.PI) / 180)];
    const far = (a: P2, b: P2): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (!arcs.some((a) => p.every((q) => Math.abs(far(q, a.c) - a.r) <= tol) && far(end(a, a.from), p[0]!) <= tol && far(end(a, a.to), p.at(-1)!) <= tol)) bad.push(`DXF에 없는 호 ${show(p)}`);
  }
  // 채움: 흰 바탕(글의 자리를 비운 것)을 빼고 고리마다. 칸은 0.02 mm
  const rings = (l: readonly (readonly P2[])[]): string[] => l.map((r) => ((q) => (q.length > 1 && Math.hypot(q[0]![0] - q.at(-1)![0], q[0]![1] - q.at(-1)![1]) < 1e-9 ? q.slice(0, -1) : q))([...r]).map((p) => p.map((v) => Math.round(v / 0.02)).join()).join(' '));
  const df = list.filter((s) => s.fill);
  const alike = (a: string, b: string): boolean => {
    const [p, q] = [a, b].map((s) => s.split(' ').map((c) => c.split(',').map(Number))) as [number[][], number[][]];
    return p.length === q.length && p.every((c, i) => Math.abs(c[0]! - q[i]![0]!) <= 2 && Math.abs(c[1]! - q[i]![1]!) <= 2);
  };
  /** from의 고리 가운데 to에 없는 것 */
  const lone = (from: readonly string[], to: readonly string[]): string[] => {
    const first = (s: string): P2 => s.split(' ')[0]!.split(',').map((v) => Math.round(Number(v) / 4)) as P2;
    const by = new Map<string, string[]>();
    for (const s of to) ((key) => by.get(key)?.push(s) ?? by.set(key, [s]))(first(s).join());
    return from.filter((s) => ![-1, 0, 1].some((i) => [-1, 0, 1].some((j) => by.get([first(s)[0] + i, first(s)[1] + j].join())?.some((t) => alike(s, t)))));
  };
  const pr = rings(paths.filter((m) => m.fill && !m.clip && m.gray < 1).flatMap((m) => m.at));
  add('채움의 고리', pr.length);
  // 겹친 파일의 채움과 그 견본은 PDF에서는 빗금이고 DXF에서는 그 파일의 색이다: 빼고 센다
  const over = (s: Seen): boolean => s.layer.includes('$0$') || (s.color ?? 0) > 10;
  const [lost, more] = [lone(pr, rings(df.flatMap((s) => s.at))), df.filter((s) => lone(rings(s.at), pr).length)];
  if (more.some(over)) add('겹친 파일의 채움(뺌)', more.filter(over).length);
  if (lost.length || more.some((s) => !over(s))) bad.push(`DXF에 없는 채움 ${lost.length} · PDF에 없는 채움 ${more.filter((s) => !over(s)).length}: ${lost[0]?.slice(0, 80) ?? ''}`);
  // 글: 같은 글이 같은 자리에 같은 크기와 방향으로
  const words = page.marks.filter(isText).map((w) => ({ ...w, text: w.text.replace(/[\x80-\x9f]/g, (c) => SIGNS[c.charCodeAt(0)] ?? c) }));
  const texts = list.flatMap((s) => (s.text ? [s.text] : []));
  add('글', words.length);
  const at = new Near<(typeof texts)[number]>(tol);
  for (const t of texts) at.add(t.p, t);
  const spot = ({ at: [x, y], h, text, turn }: PdfText, left: boolean): P2 => {
    const [c, s, u] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180), left ? 0 : (wideOf(text) * h) / 2];
    return [x + u * c - (h / 2) * s, y + u * s + (h / 2) * c];
  };
  const none = words.filter((w) => ![true, false].some((left) => at.find(spot(w, left)).some((t) => t.left === left && t.text.replace(/\s+/g, ' ').trim() === w.text && Math.abs(t.h - w.h) <= tol && Math.abs(Math.sin(((t.turn - w.turn) * Math.PI) / 360)) < 1e-3)));
  if (none.length || words.length !== texts.length) bad.push(`글 ${words.length} · ${texts.length}, DXF에 없는 글 ${none.length}: ${none.slice(0, 3).map((w) => `「${w.text}」 ${show([w.at])}`).join(' ')}`);
  // 뷰포트의 테두리에 걸려 잘리는 것이 없다
  if (sheet.view) {
    const [x0, y0, x1, y1] = sheet.view.box;
    const outside = sheet.model.flatMap((s) => s.at.flat()).filter(([x, y]) => x < x0 + 0.5 || x > x1 - 0.5 || y < y0 + 0.5 || y > y1 - 0.5);
    if (outside.length) bad.push(`뷰포트에 걸치는 점 ${outside.length}: ${show(outside)}`);
  }
  return { bad, count };
}
