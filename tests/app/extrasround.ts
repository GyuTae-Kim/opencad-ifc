/**
 * GLB에 담은 속성(61차)의 견줌 한 벌. 저장한 GLB의 JSON을 앱 코드 없이 읽어(modelread.ts) IFC를 지을 때 적어 둔 답(extrasmake.ts)과 견주고,
 * 속성 패널의 자료(elementInfo)와도 견준다
 */
import type { ElementInfo, PropValue } from '../../src/contracts';
import { finish } from '../../src/app/clashgeom';
import { glbOf, type ModelFile, nodesOf } from '../../src/app/glb';
import { ExtrasBook } from '../../src/app/glbextras';
import { adorn, type Answer, canon, type Facts } from './extrasmake';
import { opened, together, whole } from './modelcheck';
import { dice, mixed, modelIfc, type V3 } from './modelifc';
import { type GlbNode, readGlb } from './modelread';

type Row = Record<string, unknown>;
interface Table { types?: (Row & Partial<Refs>)[]; materials?: unknown[]; classifications?: unknown[] }
interface Refs { psets: Row; quantities: Row; type: number; materials: number[]; classifications: number[] }

const bytesOf = (files: readonly ModelFile[], shift: V3): Uint8Array => together(finish(glbOf(files, shift)).parts);
/** JSON 덩이를 뺀 나머지 */
const binOf = (b: Uint8Array): string => Buffer.from(b.subarray(20 + new DataView(b.buffer, b.byteOffset).getUint32(12, true))).toString('base64');
/** 마디의 글에서 더한 것을 뺀 것 */
const ADDED = ['psets', 'quantities', 'type', 'materials', 'classifications', 'types'];
const without = (json: { nodes: { extras?: Row }[] }): string =>
  JSON.stringify({ ...json, nodes: json.nodes.map(({ extras, ...n }) => ((left) => ({ ...n, ...(left.length ? { extras: Object.fromEntries(left) } : {}) }))(Object.entries(extras ?? {}).filter(([k]) => !ADDED.includes(k)))) });
const rootOf = (nodes: readonly GlbNode[], i: number): GlbNode => ((n) => (n.parent < 0 ? n : rootOf(nodes, n.parent)))(nodes[i]!);

/** 번호를 푼 기록 */
const solve = (x: Partial<Refs>, t: Table): Facts => ({
  psets: (x.psets ?? {}) as unknown as Facts['psets'],
  quantities: (x.quantities ?? {}) as unknown as Facts['quantities'],
  materials: (x.materials ?? []).map((k) => t.materials![k]) as Facts['materials'],
  classifications: (x.classifications ?? []).map((k) => t.classifications![k]) as Facts['classifications'],
});
const factsText = (f: Facts): string => canon({ psets: f.psets, quantities: f.quantities, materials: f.materials, classifications: f.classifications.map(canon).sort() });

/** 패널의 값을 README의 표대로 옮긴 것 */
const plain = (v: PropValue): unknown => {
  const u = (x: number, unit?: string): unknown => (unit ? { value: x, unit } : x);
  if (v.k === 'num') return u(v.v, v.unit);
  if (v.k === 'bool') return v.v ?? 'UNKNOWN';
  if (v.k === 'list') return v.v.map(plain);
  if (v.k === 'range') return { ...(v.lower === undefined ? {} : { lower: v.lower }), ...(v.upper === undefined ? {} : { upper: v.upper }), ...(v.unit ? { unit: v.unit } : {}) };
  return v.k === 'ref' ? v.label : v.k === 'none' ? null : v.v;
};
const base = (name: string): string => name.replace(/ \(\d+\)$/, '').replace(/\ud800/g, '\ufffd');
/** 패널에 보이는 줄들: 세트의 속성은 형식의 것까지, 재질·분류는 줄의 차례대로 */
const panel = (e: ElementInfo): string[] =>
  e.sets
    .flatMap((s) => {
      if (s.kind === 'pset' || s.kind === 'qto') return s.props.map((p) => canon([s.kind, s.name, base(p.name), p.values ? p.values.map(plain) : plain(p.value)]));
      return s.kind === 'material' || s.kind === 'classification' ? [canon([s.kind, s.name, s.props.map((p) => [p.entity, p.name, plain(p.value), p.description ?? ''])])] : [];
    })
    .map((t) => t.replace(/\\ud800/g, '\ufffd'))
    .sort();
/** GLB만 보고 짠 같은 줄들: 요소에 같은 이름의 세트와 속성이 있으면 형식의 것을 뺀다(대소문자를 가리지 않는다). 재질은 요소에 없을 때만, 분류는 겹치지 않는 것만 형식에서 온다 */
const merged = (own: Facts, type: Facts | undefined): string[] => {
  const rows = (kind: string, sets: object, not: (set: string, prop: string) => boolean): string[] => Object.entries(sets).flatMap(([s, props]) => Object.entries(props as Row).filter(([p]) => !not(base(s).toLowerCase(), base(p).toLowerCase())).map(([p, v]) => canon([kind, base(s), base(p), v])));
  const taken = (sets: object): Set<string> => new Set(Object.entries(sets).flatMap(([s, props]) => Object.keys(props as Row).map((p) => `${base(s).toLowerCase()}\n${base(p).toLowerCase()}`)));
  const mine = taken({ ...own.psets });
  const counted = taken({ ...own.quantities });
  const list = (kind: string, all: readonly unknown[]): string[] => (all as { name: string; items: { class: string; name: string; value: unknown; description?: string }[] }[]).map((m) => canon([kind, m.name, m.items.map((x) => [x.class, x.name, x.value, x.description ?? ''])]));
  return [
    ...rows('pset', own.psets, () => false),
    ...rows('qto', own.quantities, () => false),
    ...(type ? rows('pset', type.psets, (s, p) => mine.has(`${s}\n${p}`)) : []),
    ...(type ? rows('qto', type.quantities, (s, p) => counted.has(`${s}\n${p}`)) : []),
    ...list('material', own.materials.length || !type ? own.materials : type.materials),
    ...new Set(list('classification', [...own.classifications, ...(type?.classifications ?? [])])),
  ].sort();
};

export async function round(seed: number, n: number): Promise<{ nodes: number; skipped: number; types: number; values: number; grown: number; seen: Record<string, number>; bad: string[] }> {
  const r = dice(seed * 6133);
  const bad: string[] = [];
  const total: Record<string, number> = {};
  const files: ModelFile[] = [];
  const truths: Map<string, Answer>[] = [];
  const books: { book: ExtrasBook; ids: Uint32Array; close: () => void; info: (id: number) => Promise<ElementInfo> }[] = [];
  const move: V3 = seed % 2 ? [200345678.5, 450123456.25, 45000] : [0, 0, 0];
  let shift: V3 = [0, 0, 0];
  for (const k of [0, 1].slice(0, 1 + (seed % 3 ? 1 : 0))) {
    const things = mixed(r, k ? Math.ceil(n / 2) : n);
    const unit = r() < 0.5 ? 'm' : 'mm';
    const { text, truth, seen } = adorn(modelIfc(things, { move, unit }).text, things.map((t) => t.g), r, unit);
    for (const [key, c] of Object.entries(seen)) total[key] = (total[key] ?? 0) + c;
    const o = await opened(text);
    if (!k) shift = o.index.shift as V3;
    const f = await whole(o, `파일 ${k}`);
    files.push(f);
    truths.push(truth);
    books.push({ book: new ExtrasBook((x) => o.c.extras(x)), ids: Uint32Array.from(nodesOf(f.tree, f.items), (m) => f.tree.t.ids[m]!), close: () => o.c.dispose(), info: (id) => o.c.element(id) });
  }
  const before = bytesOf(files, shift);
  let grown = 0;
  for (const [k, b] of books.entries()) {
    // 두 번에 나눠 읽어도 같다
    await b.book.read(b.ids.slice(0, 5), () => undefined, () => false);
    await b.book.read(b.ids, () => undefined, () => false);
    files[k]!.extras = b.book.write(b.ids);
    const x = files[k]!.extras!;
    grown += x.bytes + (x.tables ? (shift.some(Boolean) ? 1 : 12) : 0);
  }
  const after = bytesOf(files, shift);
  const [was, now] = [readGlb(before), readGlb(after)];
  if (Math.abs(after.length - before.length - grown) > 3) bad.push(`느는 크기 ${grown} ≠ ${after.length - before.length}`);
  if (binOf(before) !== binOf(after)) bad.push('형상이 달라졌다');
  if (without(now.json) !== without(was.json)) bad.push('더한 것 말고도 달라졌다');
  let [count, skipped, types, values] = [0, 0, 0, 0];
  for (const [i, node] of now.nodes.entries()) {
    const g = node.extras.GlobalId as string | undefined;
    if (!g) continue;
    const root = rootOf(now.nodes, i);
    const k = now.roots.indexOf(now.nodes.indexOf(root));
    const table = root.extras as Table;
    const want = truths[k]!.get(g);
    if (!want) {
      skipped++;
      continue;
    }
    count++;
    const x = node.extras as unknown as Partial<Refs>;
    const own = solve(x, table);
    if (factsText(own) !== factsText(want)) bad.push(`${g}\n  ${factsText(own)}\n  ${factsText(want)}`);
    const t = x.type === undefined ? undefined : table.types![x.type]!;
    if (!t !== !want.type) bad.push(`${g}: 형식`);
    if (t && want.type) {
      types++;
      if ([t.GlobalId, t.class, t.name].join('|') !== [want.type.guid, want.type.cls, want.type.name].join('|')) bad.push(`${g}: 형식 ${[t.GlobalId, t.class, t.name].join('|')}`);
      if (factsText(solve(t, table)) !== factsText(want.type)) bad.push(`${g} 형식\n  ${factsText(solve(t, table))}\n  ${factsText(want.type)}`);
    }
    const id = [...files[k]!.guids].find(([, v]) => v === g)![0];
    const [a, b] = [merged(own, t && solve(t, table)), panel(await books[k]!.info(id))];
    values += b.length;
    if (a.join('\n') !== b.join('\n')) bad.push(`${g} 패널\n  ${a.filter((v) => !b.includes(v)).join('\n  ')}\n  ---\n  ${b.filter((v) => !a.includes(v)).join('\n  ')}`);
  }
  // 목록에 쓰이지 않거나 겹친 것이 없다
  for (const r0 of now.roots) {
    const t = now.nodes[r0]!.extras as Table;
    const mine = now.nodes.filter((_, i) => rootOf(now.nodes, i) === now.nodes[r0] && i !== r0).map((x) => x.extras as unknown as Partial<Refs>);
    const used = (key: 'materials' | 'classifications'): number => new Set([...mine, ...(t.types ?? [])].flatMap((x) => x[key] ?? [])).size;
    for (const key of ['materials', 'classifications'] as const) if (used(key) !== (t[key]?.length ?? 0) || new Set(t[key]?.map(canon)).size !== used(key)) bad.push(`목록 ${key}`);
    if (new Set(mine.flatMap((x) => (x.type === undefined ? [] : [x.type]))).size !== (t.types?.length ?? 0)) bad.push('목록 types');
  }
  for (const b of books) b.close();
  return { nodes: count, skipped, types, values, grown, seen: total, bad };
}
