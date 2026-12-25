/**
 * 저장한 PDF를 다시 읽는 작은 읽개(75차 — 시험 도우미). 앱의 쓰기 코드(src/app/pdf.ts · pdftext.ts)를 쓰지 않는다. 같은 주인의 OpenCAD STEP 앱(tests/pdfread.ts)을 이 앱이 쓰는 만큼으로 줄였다.
 * 자리 표 · 길이 · 글자까지 어긋나면 던진다. 좌표와 길이는 모두 종이의 mm
 */
export type P2 = [number, number];
/** 그은 선이나 채운 꼴 하나. at은 길 위의 점들(곡선은 토막마다 고르게 나눈 것). clip이면 빗금처럼 다른 꼴 안에서만 보인다 */
export interface PdfPath {
  at: P2[][];
  fill: boolean;
  clip: boolean;
  width: number;
  dash: number[];
  gray: number;
  curves: number;
}
/** 글 하나. at은 기준선의 왼쪽, h는 대문자 높이, wide는 너비, turn은 읽는 쪽의 각(도), drawn은 딴 윤곽선으로 적은 글자의 수 */
export interface PdfText {
  text: string;
  at: P2;
  h: number;
  wide: number;
  turn: number;
  drawn: number;
  gray: number;
}
export interface Pdf {
  w: number;
  h: number;
  title: string;
  /** 그린 차례대로 */
  marks: (PdfPath | PdfText)[];
  /** 누르면 다른 쪽으로 가는 자리: 네모(왼쪽 · 아래 · 오른쪽 · 위)와 갈 쪽의 차례(0부터) */
  links: { box: [number, number, number, number]; to: number }[];
}
export const isText = (m: PdfPath | PdfText): m is PdfText => 'text' in m;
/** Type 3 글꼴: 글자 번호 → 유니코드 · 너비(크기 1000) */
type Glyph = { s: string; w: number };
const STEPS = 24;
const MM = 25.4 / 72;
/** 대문자의 높이(Helvetica — 글꼴 크기의 배수) */
const CAP = 0.718;
/** Helvetica의 너비(크기의 배수): 숫자와 흔한 부호는 꼭 맞게, 그 밖은 넉넉히 대문자의 너비 */
const plain = (s: string): number => [...s].reduce((n, c) => n + (/[\d_]/.test(c) ? 0.557 : /[=+±²~]/.test(c) ? 0.585 : c === "'" ? 0.2 : /[., :;/|ilI1"’()-]/.test(c) ? 0.355 : /[a-z]/.test(c) ? 0.6 : 0.78), 0);

/** 쪽이 하나인 파일 */
export function readPdf(text: string): Pdf {
  const { pages, names } = readBook(text);
  if (pages.length !== 1 || names.length) throw new Error(`PDF: 쪽 ${pages.length} · 책갈피 ${names.length}`);
  return pages[0]!;
}
/** 쪽들과 책갈피의 이름들, 책갈피마다 가리키는 쪽의 차례(뒤로 가지 않아야 한다. 책갈피가 없는 쪽이 있어도 된다) */
export function readBook(text: string): { pages: Pdf[]; names: string[]; heads: number[] } {
  const must = (ok: unknown, why: string): void => {
    if (!ok) throw new Error(`PDF: ${why}`);
  };
  must(/^%PDF-1\.4\n/.test(text), '머리');
  must(!/[^\n -~]/.test(text), '아스키가 아닌 글자');
  const [, from] = /startxref\n(\d+)\n%%EOF\n$/.exec(text) ?? [];
  must(from && text.startsWith('xref\n0 ', Number(from)), '자리 표의 자리');
  const table = text.slice(Number(from));
  const count = Number(/^xref\n0 (\d+)\n/.exec(table)![1]);
  const rows = table.slice(table.indexOf('\n', 5) + 1).slice(0, count * 20);
  must(rows.startsWith('0000000000 65535 f \n'), '첫 줄');
  const object = (n: number): string => {
    const row = rows.slice(n * 20, n * 20 + 20);
    must(/^\d{10} 00000 n \n$/.test(row), `자리 표 ${n}`);
    const at = Number(row.slice(0, 10));
    must(text.startsWith(`${n} 0 obj\n`, at), `${n}번의 자리`);
    return text.slice(at + `${n} 0 obj\n`.length, text.indexOf('\nendobj\n', at));
  };
  for (let n = 1; n < count; n++) object(n);
  const stream = (n: number): string => {
    const o = object(n);
    const [head, size] = /^<< \/Length (\d+) >>\nstream\n/.exec(o)!;
    const body = o.slice(head.length, -'\nendstream'.length);
    must(o.endsWith('\nendstream') && body.length === Number(size), '내용의 길이');
    return body;
  };
  const ref = (o: string, key: string): number => Number(new RegExp(`/${key} (\\d+) 0 R`).exec(o)?.[1]);
  /** 글꼴 하나. Helvetica면 null, Type 3면 글자마다 너비 · 그림 · 유니코드가 맞는지 보고 표를 낸다 */
  const font = (n: number): Glyph[] | null => {
    const o = object(n);
    if (o.includes('/BaseFont /Helvetica')) return must(o.includes('/WinAnsiEncoding'), '글꼴'), null;
    must(o.includes('/Subtype /Type3') && o.includes('/FontMatrix [0.001 0 0 0.001 0 0]') && o.includes('/FirstChar 1 '), '딴 글꼴');
    const widths = /\/Widths \[([^\]]*)\]/.exec(o)![1]!.split(' ').map(Number);
    const names = /\/Differences \[1 ([^\]]*)\]/.exec(o)![1]!.split(' ');
    const procs = new Map([.../\/CharProcs << (.*?) >>/.exec(o)![1]!.matchAll(/(\/g\d+) (\d+) 0 R/g)].map((m) => [m[1]!, Number(m[2])]));
    const said = new Map([...stream(ref(o, 'ToUnicode')).matchAll(/^<([\da-f]{2})> <((?:[\da-f]{4})+)>$/gm)].map((m) => [parseInt(m[1]!, 16), m[2]!.match(/.{4}/g)!.map((x) => String.fromCharCode(parseInt(x, 16))).join('')]));
    must(widths.length < 256 && [names.length, procs.size, said.size, Number(/\/LastChar (\d+)/.exec(o)![1])].every((n) => n === widths.length), '딴 글꼴의 글자 수');
    return [{ s: '', w: 0 }, ...widths.map((w, i) => {
      const [first, ...rest] = stream(procs.get(names[i]!)!).split('\n');
      must(first!.startsWith(`${w} 0 `) && first!.endsWith(' d1') && (!rest.length || rest.at(-1) === 'f*'), `글자 ${i + 1}의 그림`);
      return { s: said.get(i + 1)!, w };
    })];
  };
  const trailer = table.slice(table.indexOf('trailer'));
  must(Number(/\/Size (\d+)/.exec(trailer)![1]) === count, '개수');
  const catalog = object(ref(trailer, 'Root'));
  must(catalog.includes('/PrintScaling /None'), '인쇄 배율');
  const [, many, list] = /^<< \/Type \/Pages \/Count (\d+) \/Kids \[([^\]]*)\] >>$/.exec(object(ref(catalog, 'Pages')))!;
  const kids = [...list!.matchAll(/(\d+) 0 R/g)].map((m) => Number(m[1]));
  must(kids.length === Number(many) && new Set(kids).size === kids.length, '쪽의 수');
  const titleIn = (o: string): string => String.fromCharCode(...(/\/Title <feff([0-9a-f]*)>/.exec(o)![1]!.match(/.{4}/g) ?? []).map((x) => parseInt(x, 16)));
  const title = titleIn(object(ref(trailer, 'Info')));
  const names: string[] = [];
  const heads: number[] = [];
  if (catalog.includes('/Outlines')) {
    must(catalog.includes('/PageMode /UseOutlines'), '책갈피를 펴기');
    const root = ref(catalog, 'Outlines');
    const top = object(root);
    let before = NaN;
    for (let n = ref(top, 'First'); n; n = ref(object(n), 'Next')) {
      const o = object(n);
      must(ref(o, 'Parent') === root && Object.is(ref(o, 'Prev'), before), `책갈피 ${names.length + 1}`);
      const to = kids.indexOf(Number(/\/Dest \[(\d+) 0 R \/Fit\]/.exec(o)?.[1]));
      must(to > (heads.at(-1) ?? -1), `책갈피 ${names.length + 1}의 쪽`);
      heads.push(to);
      names.push(titleIn(o));
      before = n;
    }
    must(before === ref(top, 'Last') && Number(/\/Count (\d+)/.exec(top)![1]) === names.length, '책갈피의 수');
  }
  const made = new Map<number, Glyph[] | null>();
  const fontAt = (n: number): Glyph[] | null => (made.has(n) || made.set(n, font(n)), made.get(n)!);
  const pages = kids.map((kid): Pdf => {
    const page = object(kid);
    const [, w, h] = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(page)!;
    const fonts = new Map([...page.matchAll(/\/(F\d+) (\d+) 0 R/g)].map(([, name, at]) => [`/${name}`, fontAt(Number(at))]));
    must(fonts.get('/F1') === null, '기본 글꼴');
    const links = [...(/\/Annots \[([^\]]*)\]/.exec(page)?.[1] ?? '').matchAll(/(\d+) 0 R/g)].map((m) => {
      const [, box, to] = /^<< \/Type \/Annot \/Subtype \/Link \/Rect \[([^\]]*)\] \/Border \[0 0 0\] \/Dest \[(\d+) 0 R \/Fit\] >>$/.exec(object(Number(m[1])))!;
      must(kids.includes(Number(to)), '링크의 쪽');
      return { box: box!.split(' ').map((v) => Number(v) * MM) as Pdf['links'][number]['box'], to: kids.indexOf(Number(to)) };
    });
    return { w: Number(w) * MM, h: Number(h) * MM, title, links, marks: marksOf(stream(ref(page, 'Contents')), fonts) };
  });
  return { pages, names, heads };
}

function marksOf(body: string, fonts: ReadonlyMap<string, Glyph[] | null>): Pdf['marks'] {
  const out: Pdf['marks'] = [];
  let pen = { width: 1, dash: [] as number[], gray: 0, ink: 0, clip: false };
  const kept: (typeof pen)[] = [];
  let k = 0;
  let args: (number | number[] | string)[] = [];
  let at: P2[][] = [];
  let curves = 0;
  let clip = false;
  let word: PdfText = { text: '', at: [0, 0], h: 0, wide: 0, turn: 0, drawn: 0, gray: 0 };
  let font: Glyph[] | null = null;
  const n = (i: number): number => {
    if (typeof args[i] !== 'number' || !Number.isFinite(args[i])) throw new Error(`PDF: 수가 아님 ${args.join(' ')}`);
    return args[i];
  };
  const p = (i: number): P2 => [n(i) * k, n(i + 1) * k];
  const done = (fill: boolean): void => {
    if (!at.length) throw new Error('PDF: 빈 길');
    out.push({ at, fill, clip: pen.clip, curves, width: pen.width, dash: pen.dash, gray: fill ? pen.ink : pen.gray });
    [at, curves] = [[], 0];
  };
  for (const [token] of body.matchAll(/\((?:\\.|[^\\()])*\)|\[[^\]]*\]|<[\da-f]*>|\/?[^\s[\]()<>]+/g)) {
    if (/^[-+\d.]/.test(token)) {
      if (!/^-?\d+(\.\d+)?$/.test(token)) throw new Error(`PDF: 수의 꼴 ${token}`);
      args.push(Number(token));
      continue;
    }
    if (token[0] === '[') args.push(token.slice(1, -1).split(' ').filter(Boolean).map(Number));
    else if (token[0] === '(') args.push(token.slice(1, -1).replace(/\\(\d{3}|.)/g, (_, c: string) => (c.length > 1 ? String.fromCharCode(parseInt(c, 8)) : c)));
    else if (token[0] === '<') args.push(token.slice(1, -1));
    else if (token[0] === '/') args.push(token);
    else {
      if (token === 'cm') {
        if (k || n(3) !== n(0) || [1, 2, 4, 5].some((i) => n(i))) throw new Error('PDF: 늘리기');
        k = n(0) * MM;
      } else if (token === 'q') kept.push({ ...pen });
      else if (token === 'Q') pen = kept.pop()!;
      else if (token === 'W*') clip = true;
      else if (token === 'n') {
        if (!clip || !at.length) throw new Error('PDF: 가릴 꼴');
        [pen.clip, clip, at] = [true, false, []];
      } else if (token === 'w') pen.width = n(0) * k;
      else if (token === 'd') pen.dash = args[0] as number[];
      else if (token === 'G') pen.gray = n(0);
      else if (token === 'g') pen.ink = n(0);
      else if (token === 'm') at.push([p(0)]);
      else if (token === 'l') at[at.length - 1]!.push(p(0));
      else if (token === 'c') {
        const run = at[at.length - 1]!;
        const [a, b, c, d] = [run[run.length - 1]!, p(0), p(2), p(4)];
        for (let i = 1; i <= STEPS; i++) {
          const t = i / STEPS;
          const s = 1 - t;
          run.push([0, 1].map((q) => s * s * s * a[q]! + 3 * s * s * t * b[q]! + 3 * s * t * t * c[q]! + t * t * t * d[q]!) as P2);
        }
        curves++;
      } else if (token === 'h') at[at.length - 1]!.push(at[at.length - 1]![0]!);
      else if (token === 'S') done(false);
      else if (token === 'f*') done(true);
      else if (token === 'BT') word = { text: '', at: [0, 0], h: 0, wide: 0, turn: 0, drawn: 0, gray: pen.ink };
      else if (token === 'Tf') {
        if (!fonts.has(args[0] as string)) throw new Error(`PDF: 없는 글꼴 ${String(args[0])}`);
        font = fonts.get(args[0] as string)!;
        if (word.h && word.h !== n(1) * CAP * k) throw new Error('PDF: 한 글의 크기가 갈림');
        word.h = n(1) * CAP * k;
      } else if (token === 'Tm') {
        if (n(0) !== n(3) || n(1) !== -n(2) || Math.abs(Math.hypot(n(0), n(1)) - 1) > 1e-4) throw new Error('PDF: 글의 방향');
        word.turn = (Math.atan2(n(1), n(0)) * 180) / Math.PI;
        word.at = p(4);
      } else if (token === 'Tj') {
        const s = args[0] as string;
        const size = word.h / CAP;
        if (!font) (word.text += s), (word.wide += plain(s) * size);
        else
          for (const x of s.match(/../g)!) {
            const g = font[parseInt(x, 16)];
            if (!g) throw new Error(`PDF: 없는 글자 ${x}`);
            word.text += g.s;
            word.wide += (g.w / 1000) * size;
            word.drawn++;
          }
      } else if (token === 'ET') out.push(word);
      else if (token !== 'J' && token !== 'j') throw new Error(`PDF: 모르는 명령 ${token}`);
      args = [];
    }
  }
  if (kept.length) throw new Error('PDF: 닫지 않은 갈무리');
  return out;
}
/** 글이 차지하는 네모의 네 귀 */
export function cornersOf({ at: [x, y], h, wide, turn }: PdfText): P2[] {
  const [c, s] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  return ([[0, 0], [wide, 0], [wide, h], [0, h]] as P2[]).map(([u, v]) => [x + u * c - v * s, y + u * s + v * c]);
}
/** 두 네모가 겹치는지(변마다 가르는 축을 본다) */
export function overlap(a: readonly P2[], b: readonly P2[], slack = 0.05): boolean {
  return ![a, b].some((q) =>
    [0, 1].some((i) => {
      const [p, r] = [q[i]!, q[i + 1]!];
      const l = Math.hypot(r[0] - p[0], r[1] - p[1]) || 1;
      const m = [(r[1] - p[1]) / l, (p[0] - r[0]) / l];
      const [x, y] = [a, b].map((s) => s.map((c) => c[0] * m[0]! + c[1] * m[1]!)) as [number[], number[]];
      return Math.max(...x) <= Math.min(...y) + slack || Math.max(...y) <= Math.min(...x) + slack;
    }),
  );
}
