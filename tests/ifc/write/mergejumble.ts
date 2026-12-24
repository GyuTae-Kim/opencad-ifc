/** 합치기의 무작위 견줌(58차): 뜻이 같은 IFC를 흐트러뜨려 적고, 합친 파일이 두 파일과 같은 말을 하는지 뿌리 개체마다 견준다 */
import { expect } from 'vitest';
import type { MergeBase, MergedFile, MergePart, MergeSeat } from '../../../src/contracts';
import { openIfc } from '../../../src/ifc/parse';
import { placementMatrix } from '../../../src/ifc/geom/placement';
import { Writer } from '../../../src/ifc/write';
import { mergeStep } from '../../../src/ifc/write/merge';
import { file, HOUSE, PER, type Opts, type Part } from '../../app/house';
import { split } from './lengthroster';
import { plain, plainArgs, plainLost, plainMean, plainText, type Plain } from './plainstep';

export const dice = (seed: number): (() => number) => {
  let a = seed * 0x9e3779b1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const NAMES = ["'#12'", "'it''s #7;'", "'\\X2\\BCBD\\X0\\ \\S\\d \\X\\E9'", "'벽 #3 /* 주석 아님 */'", "'C:\\\\a\\\\#5'", "'두\n줄'", "'(a,(b)),$'", "'\"0F\"'", "''", '$', "'''#1'''"];
const NOTES = ['/* #12 */', "/* it's; */", '/* 메모 #3=IFCWALL(); */', '/**/', '/* a\n * b */'];

/** 문장의 차례·번호·빈칸·주석을 흐트러뜨리고 글자 많은 이름과 떠도는 개체를 넣는다 */
export function jumble(text: string, r: () => number, known = false): string {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)]!;
  const [head, tail] = [text.slice(0, text.indexOf('\n#') + 1), text.slice(text.lastIndexOf('\nENDSEC;') + 1)];
  const lines = text.slice(head.length, text.length - tail.length).trim().split('\n').map((l) => l.replace(/^(#\d+=IFC(?:WALL|BUILDINGSTOREY|PROPERTYSINGLEVALUE)\((?:'[^']*',\$,)?)'[^']*'/, (_, a: string) => a + pick(NAMES)));
  const top = Math.max(...lines.map((l) => Number(/^#(\d+)/.exec(l)![1])));
  const point = /#(\d+)=IFCCARTESIANPOINT\(\([^,]*,[^,]*,[^,]*\)\)/.exec(text)![1]!;
  // IFC2X3에는 없는 클래스
  if (!known) lines.push(`#${top + 1}=IFCBSPLINESURFACEWITHKNOTS(1,1,((#${point},#${point}),(#${point},#${point})),.UNSPECIFIED.,.F.,.F.,.U.,(2,2),(2,2),(0.,1.),(0.,1.),.UNSPECIFIED.);`);
  lines.push(`#${top + 2}=IFCPIXELTEXTURE(.T.,.T.,$,$,$,1,1,3,("0FF${pick(['A', '00', '12'])}00"));`);
  // 복합 인스턴스와 없는 번호를 가리키는 참조
  lines.push(`#${top + 3}=(IFCNAMEDUNIT(*,.MASSUNIT.) IFCSIUNIT(.KILO.,.GRAM.));`);
  if (r() < 0.4) lines.push(`#${top + 4}=IFCPOLYLINE((#${point},#${top + 90},#${top + 91}));`);
  for (let i = lines.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [lines[i], lines[j]] = [lines[j]!, lines[i]!];
  }
  // 띄엄띄엄하고 큰 번호
  const step = pick([1, 7, 1000]);
  const from = pick([0, 0, 1e6, 3e9]);
  const id = (n: number): number => from + n * step + (step > 1 ? (n * 5) % step : 0);
  const space = (): string => (r() < 0.06 ? pick([' ', '\n', '\t', '\r\n  ', ' ', pick(NOTES)]) : '');
  const body = lines.map((l) => l.replace(/'(?:[^']|'')*'|"[^"]*"|#(\d+)|[(),=;]/g, (t, n?: string) => (n ? `#${id(Number(n))}` : t) + (t[0] === '#' || /[(),=]/.test(t[0]!) ? space() : '')) + (r() < 0.1 ? pick(NOTES) : ''));
  return head + body.join(pick(['\n', '\r\n', '\n', ''])) + '\n' + tail;
}

/** 실수를 뜻이 같은 다른 꼴로 적는다(지수, 덧붙은 0, 부호) */
export function restyle(text: string, r: () => number): string {
  const at = text.indexOf('DATA;');
  const styled = (t: string): string => {
    const [, sign, whole, part = ''] = /^(-?)(\d+)\.(\d*)$/.exec(t)!;
    const k = Math.floor(r() * 12);
    if (k === 0) return `${sign}${whole}.${part}E0`;
    if (k === 1) return `${sign}${whole}.${part}000`;
    if (k === 2 && !sign) return `+${t}`;
    if (k === 3) return `${sign}0.${whole}${part}E+${whole!.length}`;
    if (k === 4) return `${sign}${whole}${part}.e-${part.length}`;
    return t;
  };
  return text.slice(0, at) + text.slice(at).replace(/'(?:[^']|'')*'|"[^"]*"|\/\*[\s\S]*?\*\/|(?<![\w.])-?\d+\.\d*(?![\dEe])/g, (t) => (/^-?\d/.test(t) ? styled(t) : t));
}

const places = async (bytes: Uint8Array) => {
  const { store } = await openIfc(bytes);
  const refOf = (v: unknown): number => (v && typeof v === 'object' && 'id' in v ? Number(v.id) : 0);
  const times = (a: ArrayLike<number>, b: ArrayLike<number>): number[] => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((n, k) => n + a[k * 4 + (i % 4)]! * b[(i >> 2) * 4 + k]!, 0));
  /** 그 요소의 모형 좌표 행렬(파일 단위) */
  const of = (id: number): number[] | null => {
    let m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    let p = refOf(store.attr(id, 'ObjectPlacement'));
    if (!p) return null;
    for (; p; p = refOf(store.attr(p, 'PlacementRelTo'))) m = times(placementMatrix(store, refOf(store.attr(p, 'RelativePlacement'))), m);
    return m;
  };
  return { store, of, times };
};
const isRoot = (p: Plain): boolean => /^'[^']{22}'$/.test(plainArgs(p)[0]!);
const CONTEXT = 'IFCGEOMETRICREPRESENTATIONCONTEXT';
/** 뿌리 개체 하나가 말하는 모든 것. 다른 뿌리 개체는 차례로, 합치며 바뀌는 자리(프로젝트·문맥·맨 위 배치·GlobalId)는 이름으로 적는다 */
function meanings(list: readonly Plain[], roots: readonly Plain[], loose = false, digits = 0): string[] {
  const by = new Map(list.map((p) => [p.id, p]));
  const order = new Map(roots.map((p, i) => [p.id, i]));
  const memo = new Map<number, string>();
  const say = (id: number): string => {
    const p = by.get(id);
    if (!p) return '<없음>';
    if (p.type === 'IFCPROJECT' || p.type === CONTEXT) return `<${p.type}>`;
    if (order.has(id)) return `<${order.get(id)}>`;
    let s = memo.get(id);
    if (s === undefined) memo.set(id, (s = p.type === 'IFCLOCALPLACEMENT' && plainArgs(p)[0] === '$' ? '<맨 위>' : `(${plainMean(p.text, say, digits)})`));
    return s;
  };
  if (!loose) return roots.map((p) => plainMean(p.text.replace(/^(\w+\()'[^']*'/, '$1'), say, digits));
  const used = new Set(list.flatMap((p) => p.refs));
  return list.filter((p) => !used.has(p.id) && !isRoot(p)).map((p) => plainMean(p.text, say, digits)).sort();
}

export interface Tally {
  roots: number;
  seats: number;
  /** 새로 지은 GlobalId */
  renamed: number;
  lost: number;
  loose: number;
  /** 바꿔 적은 길이 수(단위를 섞을 때만) */
  lengths?: number;
}
const PLAIN = ['mm', 'cm', 'm'] as const;
/**
 * 한 벌: 첫 파일(가끔 고친 채)과 더할 파일 하나둘을 합쳐 모두 견준다. mixed면 더할 파일을 다른 단위로 적고, 처음 연 파일의 단위로 적은 같은 파일과 견준다
 * (떠도는 개체까지 같은 차례로 흐트러뜨리려고 문장 수가 같은 미터법 단위끼리만)
 */
export async function round(seed: number, sum: Tally, mixed = false): Promise<void> {
  const r = dice(seed);
  const big: [number, number, number] = [312345678.25, 4123456789.5, 45678.125];
  const schema = (['IFC2X3', 'IFC4', 'IFC4X3_ADD2'] as const)[Math.floor(r() * 3)]!;
  const unit = r() < 0.5 ? 'mm' : mixed && r() < 0.4 ? 'cm' : 'm';
  const opts = (): Opts => ({ schema, unit, ...(r() < 0.3 ? { move: big } : {}), ...(r() < 0.4 ? { spin: r() * 360 } : {}), ...(r() < 0.3 ? { blocks: [{ g: 40, name: '동', has: [21, 22], move: [9000, 0, 0], spin: 20 }] } : {}) });
  const sizes: Part['sets'] = [['치수', [['길이', 'IFCLENGTHMEASURE(L1234.5)'], ['수', 'IFCREAL(1234.5)'], ['글', "IFCLABEL('300. mm #12')"]]]];
  const some = (k: number): Part[] => HOUSE.slice(k, k + 3).map((p, i) => ({ ...p, ...(mixed && i === 1 ? { sets: sizes, mapped: true } : {}), ...(i ? {} : { props: [['가', "IFCLABEL('#5')"]] as [string, string][], material: "it''s", hole: 500 }) }));
  const known = mixed && schema === 'IFC2X3';
  const texts = [jumble(file(some(0), opts()), r, known)];
  /** 처음 연 파일의 단위로 적은 것 */
  const wants = [''];
  const per = [unit as (typeof PLAIN)[number]];
  const count = 1 + Math.floor(r() * 2);
  for (let i = 0; i < count; i++) {
    const other = (t: string): string => t.replace(/'0{8}(\d{14})'/g, `'1zzzzzz${i}$1'`);
    if (mixed) {
      const [o, at, renew] = [opts(), Math.floor(r() * 1e9), r() < 0.5];
      per.push(PLAIN[Math.floor(r() * 3)]!);
      const make = (u: Opts['unit']): string => ((t) => (renew ? other(t) : t))(jumble(file(some(2 + i), { ...o, unit: u }), dice(at), known));
      texts.push(restyle(make(per[i + 1]), r));
      wants.push(make(unit));
      continue;
    }
    const t = r() < 0.15 ? texts[0]! : jumble(file(some(2 + i), opts()), r);
    texts.push(r() < 0.5 ? t : other(t));
    per.push(unit);
  }
  const files = texts.map((t) => new TextEncoder().encode(t));
  const a = await openIfc(files[0]!);
  const w = new Writer(a.store, files[0]!, { fileName: 'a.ifc' });
  const first = plain(plainText(files[0]!));
  const edited = r() < 0.4 ? first.find((p) => p.type === 'IFCWALL')!.id : 0;
  if (edited) w.apply({ c: 'setAttr', targets: [edited], attr: 'Name', value: "'#1' 고침" });
  let base = mergeStep(a.store, w, { do: 'base' }) as MergeBase;
  const blobs: Blob[] = [];
  const seats: MergeSeat[] = [];
  let renamed = 0;
  for (const f of files.slice(1)) {
    const b = await openIfc(f);
    const t = r() < 0.6 ? r() * 7 : 0;
    const seat: MergeSeat = { c: Math.cos(t), s: Math.sin(t), at: r() < 0.3 ? [0, 0, 0] : [r() * 200 - 100, r() * 200 - 100, r() * 10] };
    const part = mergeStep(b.store, null as never, { do: 'part', base, seat, write: true }) as MergePart;
    expect(part.stops).toEqual([]);
    if (mixed) {
      const said = part.notes.find((n) => n.code === 'length')?.n ?? 0;
      const [mine, same] = [f, new TextEncoder().encode(wants[seats.length + 1])].map((t) => plain(plainText(t)));
      // 옮긴 맨 위 배치의 자리는 새로 적는다
      const at = new Map(mine!.map((p) => [p.id, p]));
      const tops = t || seat.at.some(Boolean) ? mine!.filter((p) => p.type === 'IFCLOCALPLACEMENT' && plainArgs(p)[0] === '$').map((p) => at.get(p.refs[0]!)!.refs[0]!) : [];
      const [x, y] = [mine!, same!].map((l) => split(l.filter((_, i) => !/UNIT|CONTEXT/.test(mine![i]!.type) && !tops.includes(mine![i]!.id)).map((p) => p.text).join('\n')));
      expect(said).toBe(x!.filter((n, i) => i % 2 && Math.abs(Number(n) - Number(y![i])) > 1e-9 * Math.abs(Number(n))).length);
      sum.lengths! += said;
    }
    renamed += part.notes.find((n) => n.code === 'guid')?.n ?? 0;
    seats.push(seat);
    blobs.push(part.blob!);
    base = part.base;
  }
  const made = (await mergeStep(a.store, w, { do: 'file', base, blobs, zip: false })) as MergedFile;
  expect(made.problems).toEqual([]);
  const bytes = new Uint8Array(await made.blob.arrayBuffer());
  const out = plain(plainText(bytes));
  expect(new Set(out.map((p) => p.id)).size).toBe(out.length);
  expect(out.filter((p) => p.type === 'IFCPROJECT').length).toBe(1);
  const guids = out.filter(isRoot).map((p) => plainArgs(p)[0]!);
  expect(new Set(guids).size).toBe(guids.length);

  // 첫 파일은 고친 문장 말고는 글까지 같다
  expect(out.slice(0, first.length).filter((p) => p.id !== edited)).toEqual(first.filter((p) => p.id !== edited));
  const now = await places(bytes);
  const k = 1000 / PER[unit];
  const digits = mixed ? 12 : 0;
  let at = first.length;
  const seen = new Set(first.filter(isRoot).map((p) => plainArgs(p)[0]!));
  const loose: string[] = [...meanings(first, first.filter(isRoot), true, digits)];
  for (const [i, f] of files.slice(1).entries()) {
    const up = seats[i]!.at[2] * k;
    // 위아래로 옮긴 파일에서 프로젝트에 바로 붙은 층은 Elevation도 옮긴 만큼 적힌다(65차)
    const text = plain(mixed ? plainText(new TextEncoder().encode(wants[i + 1])) : plainText(f));
    const free = new Set(up ? text.filter((p) => p.type === 'IFCRELAGGREGATES' && text.some((q) => q.type === 'IFCPROJECT' && plainArgs(p)[4] === `#${q.id}`)).flatMap((p) => p.refs) : []);
    const list = text.map((p) => (free.has(p.id) && p.type === 'IFCBUILDINGSTOREY' ? { ...p, text: p.text.replace(/[^,]+(?=\)$)/, (v) => `${Number((Number(v) + up).toFixed({ mm: 6, cm: 7, m: 9 }[unit]))}`.replace(/^[^.]*$/, '$&.')) } : p));
    const roots = list.filter((p) => isRoot(p) && p.type !== 'IFCPROJECT');
    // 더한 파일의 뿌리 개체는 차례가 그대로다
    const mine: Plain[] = [];
    for (; mine.length < roots.length; at++) if (isRoot(out[at]!)) mine.push(out[at]!);
    expect(meanings(out, mine, false, digits)).toEqual(meanings(list, roots, false, digits));
    for (const [q, p] of roots.entries()) {
      const [g, h] = [plainArgs(p)[0]!, plainArgs(mine[q]!)[0]!];
      expect(g === h).toBe(!seen.has(g));
      if (g !== h) renamed--;
    }
    for (const p of mine) seen.add(plainArgs(p)[0]!);
    const was = await places(f);
    const { c, s, at: to } = seats[i]!;
    const by = PER[per[i + 1]!] / PER[unit];
    for (const [q, p] of roots.entries()) {
      const m = was.of(p.id)?.map((v, j) => (j > 11 && j < 15 ? v * by : v));
      if (!m) continue;
      const want = was.times([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, to[0] * k, to[1] * k, to[2] * k, 1], m);
      now.of(mine[q]!.id)!.forEach((v, j) => expect(Math.abs(v - want[j]!), `시드 ${seed} · #${p.id}의 ${j}째 ${v} · ${want[j]}`).toBeLessThan(j > 11 ? 3e-6 * k : 1e-12));
      sum.seats++;
    }
    sum.roots += roots.length;
    sum.renamed += roots.filter((p, q) => plainArgs(p)[0] !== plainArgs(mine[q]!)[0]).length;
    loose.push(...meanings(list, roots, true, digits));
  }
  expect(renamed).toBe(0);
  // 떨어진 개체와 끊긴 참조는 두 파일의 것 그대로다
  const kept = meanings(out, out.filter((p) => isRoot(p) && p.type !== 'IFCPROJECT'), true, digits);
  expect(kept).toEqual(loose.sort());
  const lost = files.reduce((n, f) => n + plainLost(plain(plainText(f))), 0);
  expect(plainLost(out)).toBe(lost);
  sum.lost += lost;
  sum.loose += kept.length;
}
