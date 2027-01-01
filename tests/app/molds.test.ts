/**
 * 거푸집 넓이표(101차 — moldgauge.ts · moldjobs.ts · moldsheet.ts · moldbook.ts · moldname.ts). 골조는 표(mm)에서 짓고 형상은 진짜 모델 워커가 읽는다. 답은 그 표에서 손으로 셈한 것이다. 창은 planmore.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { costIn } from '../../src/app/bill';
import { billMade } from '../../src/app/billdlg';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { DrawFiles, type Draft } from '../../src/app/drawfiles';
import { moldsMade } from '../../src/app/molddlg';
import { moldSetOf, useBy, type MoldSet } from '../../src/app/moldbook';
import { areaOf, gaugeMolds, lumpOf } from '../../src/app/moldgauge';
import { moldPaint, type MoldsFound } from '../../src/app/moldjobs';
import { moldName } from '../../src/app/moldname';
import { toEnd } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import { openRevision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import { Visibility } from '../../src/app/visibility';
import { client, file, utf8, type Part } from './house';
import { opened, type Opened } from './modelcheck';

const C = '콘크리트 C24';
const box = (g: number, cls: string, at: [number, number, number], size: [number, number, number], more: Partial<Part> = {}): Part => ({ g, cls, name: `부재 ${g}`, at, size, material: C, ...more });
/** 기둥 둘(0.4 × 0.4 × 3), 축에서 축까지 바닥판 위까지 그린 보(0.3 × 0.6), 개구부 둘이 뚫린 바닥판(0.2), 기초, 벽 하나와 강구조 보 */
const FRAME: Part[] = [
  box(1, 'IFCCOLUMN', [-200, -200, 0], [400, 400, 3000]), box(2, 'IFCCOLUMN', [5800, -200, 0], [400, 400, 3000]),
  box(3, 'IFCBEAM', [0, -150, 2400], [6000, 300, 600]),
  box(4, 'IFCSLAB', [-200, -200, 2800], [6400, 4000, 200], { cuts: [{ g: 504, at: [1000, 1000, -10], size: [1500, 1000, 220] }, { g: 505, at: [4000, 2000, -10], size: [400, 500, 220] }] }),
  box(5, 'IFCFOOTING', [-600, -600, -400], [1200, 1200, 400]),
  box(6, 'IFCWALL', [1000, 3500, 0], [3000, 200, 2799], { cuts: [{ g: 506, at: [500, -10, 900], size: [1000, 220, 1200] }] }),
  box(7, 'IFCBEAM', [0, 2000, 2600], [6000, 100, 200], { material: 'SS275' }),
];
const no = (): boolean => false;
/** 손셈한 식의 끝자리를 고른다 */
const r3 = (v: number): number => Number(v.toFixed(3));
const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
async function load(parts: readonly Part[], opts = {}): Promise<{ o: Opened; host: CutHost; counted: Counted }> {
  const o = await opened(file(parts, opts));
  all.push(o);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  return { o, host, counted: new Counted(host) };
}
/** 갈래마다의 넓이(m²) */
const said = ({ parts }: MoldsFound): Record<string, number> => {
  const out = new Map<string, number>();
  for (const p of parts) if (p.amounts.area !== undefined) out.set(moldName(p.stuff), (out.get(moldName(p.stuff)) ?? 0) + p.amounts.area);
  return Object.fromEntries([...out].map(([k, v]) => [k, r3(v)]));
};
const by = async (c: Counted, set: MoldSet): Promise<MoldsFound> => ((c.moldSet = set), (await c.molds(no))!);
/** 바닥판의 밑면: 온 넓이 25.6에서 기둥 둘 0.32, 보 5.6 × 0.3, 벽의 위 3 × 0.2(틈 1 mm)를 뺀 것 */
const UNDER = 25.6 - 0.32 - 1.68 - 0.6;

describe('골조 하나', () => {
  let host: CutHost, counted: Counted, o: Opened;
  beforeAll(async () => {
    ({ o, host, counted } = await load(FRAME));
  });

  it('닿거나 파고든 데를 빼고, 겹쳐 그린 면은 한 번만 세고, 강구조에 닿은 데는 빼지 않는다. 부재마다 겉넓이가 남김없이 나뉜다', async () => {
    const f = await by(counted, {});
    expect(said(f)).toEqual({
      '기초: 옆면': 1.92,
      // 0.4 × 4 × 3에서 보 0.3 × 0.4와 바닥판 두께 0.2 × 네 면
      '기둥: 옆면': r3(2 * (4.8 - 0.12 - 0.32)),
      '보: 옆면': r3(2 * 5.6 * 0.4),
      '보: 밑면': 1.68,
      '바닥판: 옆면': r3(20.8 * 0.2),
      '바닥판: 밑면': r3(UNDER - 1.5 - 0.2),
      '바닥판: 개구부의 옆면': r3(5 * 0.2 + 1.8 * 0.2),
      '벽: 옆면': r3(2 * (3 + 0.2) * 2.799 - 2.4),
      '벽: 개구부의 옆면': r3(4.4 * 0.2),
    });
    const off = f.gauges.flatMap((g) => (g ? [g.skin - g.top - g.shared - g.inner - g.faces.reduce((s, x) => s + x.area, 0) - [...g.touch.values()].reduce((s, v) => s + v, 0)] : []));
    expect(off.filter((v) => Math.abs(v) > 1e-9)).toEqual([]);
    // 칠하는 조각을 모두 더하면 센 넓이다. 하나만 칠해도 그 부재의 것 그대로다
    let sum = 0;
    await moldPaint(f, no, (_, __, P) => void (sum += areaOf(P)));
    expect(sum).toBeCloseTo(f.sums.faces, 5);
    const beam = f.site.ids[f.site.members.indexOf('beam')]!;
    let one = 0;
    await moldPaint(f, no, (id, _, P) => void (id === beam ? (one += areaOf(P)) : (one = NaN)), new Set([beam]));
    expect(one).toBeCloseTo(4.48 + 1.68, 5);
  });

  it('땅에 닿은 밑면은 고르기 전에는 넓이만 말한다. 작은 구멍을 메우고, 높은 곳을 가른다. 재료를 바꾸면 그 재료만 더 센다', async () => {
    const first = await by(counted, {});
    // 기초 1.44, 기둥 하나는 기초 위에 있다. 벽의 밑 0.6
    expect([r3(first.sums.ground), said(first)['기초: 땅에 닿은 밑면']]).toEqual([2.2, undefined]);
    const board = moldsMade(first, o.index.lengthUnit, undefined, { prices: new Map(), floors: false });
    expect('why' in board ? [] : board.notes).toContain('땅에 닿은 밑면 2.2 m²는 넣지 않았습니다. 넣을지 아래에서 골라 주세요.');
    const next = await by(counted, { soil: 'in', hole: 0.5, high: 2.7 });
    const now = said(next);
    // 바닥판은 바닥에서도 기초의 윗면에서도 2.8이라 모두 높은 곳이고, 0.2인 구멍은 메운다. 벽의 창과 큰 개구부는 그대로다
    expect([now['기초: 땅에 닿은 밑면'], now['벽: 땅에 닿은 밑면'], now['바닥판: 밑면 (높은 곳)'], now['바닥판: 밑면'], now['보: 밑면'], now['바닥판: 개구부의 옆면'], next.sums.holes]).toEqual([1.44, 0.6, r3(UNDER - 1.5), undefined, 1.68, 1, 1]);
    // 넣은 넓이와 꼭 같은 구멍(0.4 × 0.5)은 작은 것이 아니다. 끝자리가 모자란 좌표에서도
    const far = await load(FRAME, { spin: 17, move: [231_456_789, 451_234_567, 38_250] });
    expect((await by(far.counted, { hole: 0.2 })).sums.holes).toBe(0);
    expect(first.site.bodies).toBe(next.site.bodies);
    const steel = said(await by(counted, { uses: { SS275: 'form' } }));
    // 작은 개구부에 걸친 0.4 × 0.1은 바닥판의 밑면이 아니다
    expect([steel['보: 밑면'], steel['바닥판: 밑면']]).toEqual([2.28, r3(UNDER - 1.7 - 0.6 + 0.04)]);
  });

  it('작은 접합부는 넓은 쪽의 면에서 빼지 않는다: 보의 끝이 닿은 기둥, 기둥이 닿은 바닥판의 밑. 보의 묻힌 끝과 넓은 접합부는 그대로다(102차)', async () => {
    const [was, f] = [said(await by(counted, {})), await by(counted, { joint: 0.5 })];
    const now = said(f);
    // 기둥마다: 보 0.3 × 0.4. 바닥판의 두께에 묻힌 네 면은 바닥판이 앞서므로 그대로 뺀다. 바닥판의 밑: 기둥 둘. 보 1.68과 벽의 위 0.6은 넓다. 벽의 밑은 고르지 않은 땅이다
    expect(Object.keys(now).filter((k) => now[k] !== was[k]).sort().map((k) => [k, r3(now[k]! - was[k]!)])).toEqual([['기둥: 옆면', 0.24], ['바닥판: 밑면', 0.32]]);
    expect([f.sums.joints, r3(f.sums.joined)]).toEqual([4, 0.56]);
    const made = moldsMade(f, o.index.lengthUnit, undefined, { prices: new Map(), floors: false });
    expect('why' in made ? [] : made.notes).toContain('작은 접합부 4곳은 빼지 않았습니다.');
    // 겉넓이는 남김없이 나뉘고, 칠한 것은 센 것이다
    expect(f.gauges.flatMap((g) => (g ? [g.skin - g.top - g.shared - g.inner - g.faces.reduce((s, x) => s + x.area, 0) - [...g.touch.values()].reduce((s, v) => s + v, 0)] : [])).filter((v) => Math.abs(v) > 1e-9)).toEqual([]);
    let sum = 0;
    await moldPaint(f, no, (_, __, P) => void (sum += areaOf(P)));
    expect(sum).toBeCloseTo(f.sums.faces, 5);
    // 꼭 그 넓이인 것은 작은 것이 아니다
    expect((await by(counted, { joint: 0.12 })).sums.joints).toBe(0);
  });

  it('단가를 넣으면 물량 내역서의 줄이 되고, 앞 판과는 갈래마다 견준다', async () => {
    const price = { prices: new Map([['["mold","2.0.0.0"]', { by: 'area' as const, price: 1000, waste: 0 }]]), floors: false };
    await by(counted, { bill: true });
    const bill = billMade((await counted.billed(no))!, o.index.lengthUnit, undefined, price);
    if ('why' in bill) throw new Error(bill.why);
    const rows = bill.board.rows.filter((r) => r.group === 'mold');
    expect([rows.length, bill.board.counts.stuffs, rows.flatMap((r) => costIn(r)?.amount ?? []), bill.board.csv().some((r) => r[0] === '거푸집' && r[1] === '보: 옆면' && r[4] === 4.48)]).toEqual([9, 2, [4480], true]);
    counted.moldSet = {};
    expect((await counted.billed(no))!.parts.some((p) => p.group === 'mold')).toBe(false);
    // 앞 판의 보는 바닥판 밑으로 100 더 낮았다
    const rev = (await openRevision({ ...host, client: o.c }, { name: '앞.ifc', bytes: async () => utf8(file(FRAME.map((p) => (p.g === 3 ? { ...p, at: [0, -150, 2300], size: [6000, 300, 700] } : p)), { from: 5000 })), client }, false, () => undefined, no))!;
    const { changes } = (await compareTable('molds', host, counted, rev, o.index.lengthUnit, no))!;
    rev.dispose();
    expect(changes.map((c) => c.what).sort()).toEqual(['기둥: 옆면', '보: 옆면']);
    expect(changes.find((c) => c.what === '보: 옆면')!.how).toMatch(/5\.6.*4\.48/);
  });
});

it('켜로 나뉘지 않는 두 파일의 콘크리트도 서로 닿은 데를 뺀다. 둥근 기둥은 원호의 넓이이고 기운 판은 면을 따라 잰다', async () => {
  const a = 0.35;
  const [one, two] = [await load([box(1, 'IFCCOLUMN', [0, 0, 0], [3000, 0, 0], { round: 250, axes: [[0, 0, 1], [1, 0, 0]] })]), await load([box(2, 'IFCSLAB', [-1000, -1000, 3000], [2000, 2000, 200]), box(3, 'IFCSLAB', [9000, 0, 1000], [4000, 2000, 200], { axes: [[Math.cos(a), 0, Math.sin(a)], [0 - Math.sin(a), 0, Math.cos(a)]] })], { from: 3 })];
  const [first, second] = [one.o, two.o];
  const t = [0, 1, 2].map((k) => second.index.shift[k]! - first.index.shift[k]!);
  const meshes = second.b.meshes.map((m) => ({ ...m, id: `o1/${m.id}`, origin: [0, 1, 2].map((k) => (m.origin?.[k] ?? 0) + t[k]!) }));
  const parts = new Map([...second.b.products].map(([id, p]) => [id, { meshes: p.meshes.map((m) => `o1/${m}`), box: Array.from(p.bbox, (v, k) => v + t[k % 3]!) }]));
  const draft = { name: '판.ifc', tree: second.tree, client: second.c, index: second.index, raw: { meshes, boxes: parts }, at: { c: 1, s: 0, at: t }, rise: 0, meshes, parts, rooms: false, grids: false, gone: no } as unknown as Draft;
  const host = { ...one.host, over: new DrawFiles(first.index, { files: [draft], far: [], storey: null, xray: false }) };
  const f = await by(new Counted(host), {});
  const now = said(f);
  expect(now['기둥: 옆면 (굽은 면)']).toBeCloseTo(2 * Math.PI * 0.25 * 3, 3);
  // 기둥의 위는 다각형이라 원보다 조금 좁다
  expect(Math.abs(now['바닥판: 밑면']! - (4 - Math.PI * 0.0625))).toBeLessThan(1.5e-3);
  expect([now['바닥판: 밑면 (기운 면)'], now['바닥판: 옆면 (기운 면)'], Number(f.sums.tilted.toFixed(3))]).toEqual([8, 0.8, 8]);
  expect(said(await by(new Counted(host), { steep: 15 }))['바닥판: 기운 윗면']).toBe(8);
});

it('바닥판과 그것을 뚫고 선 기둥이 한 입체여도 기둥의 옆면을 구멍으로 보지 않는다', () => {
  type V = [number, number, number];
  const P: number[] = [];
  const quad = (a: V, b: V, c: V, d: V): void => void P.push(...a, ...b, ...c, ...a, ...c, ...d);
  /** 네모의 네 귀 */
  const four = ([a, b]: readonly [number, number], z: number): V[] => [[a, a, z], [b, a, z], [b, b, z], [a, b, z]];
  const [slab, post] = [[0, 4], [1.8, 2.2]] as const;
  const next = (i: number): number => (i + 1) % 4;
  const sides = (of: readonly [number, number], z0: number, z1: number): void => ((p, q) => p.forEach((v, i) => quad(v, p[next(i)]!, q[next(i)]!, q[i]!)))(four(of, z0), four(of, z1));
  sides(slab, 2.8, 3);
  sides(post, 0, 2.8);
  sides(post, 3, 4);
  const [top, hole, low, under] = [four(slab, 3), four(post, 3), four(slab, 2.8), four(post, 2.8)];
  for (let i = 0; i < 4; i++) quad(top[i]!, top[next(i)]!, hole[next(i)]!, hole[i]!), quad(under[i]!, under[next(i)]!, low[next(i)]!, low[i]!);
  quad(...(four(post, 4) as [V, V, V, V]));
  quad(...(four(post, 0).reverse() as [V, V, V, V]));
  for (const hole of [undefined, 1]) {
    const [g] = toEnd(gaugeMolds([{ solids: [lumpOf(Float64Array.from(P))], rank: 1, own: true }], { ground: 0, floor: 0, ...(hole ? { hole } : {}) }));
    expect(Object.fromEntries(g!.faces.map((f) => [f.face, r3(f.area)]))).toEqual({ side: r3(16 * 0.2 + 1.6 * 3.8), soffit: 15.84, ground: 0.16 });
  }
});

it('공장이나 현장 밖에서 만든다고 적힌 부재는 닿은 데만 뺀다. 형식에 적힌 것도 읽고, 창에서 끌 수 있다(102차)', async () => {
  const place = (v: string): string => `IFCPROPERTYENUMERATEDVALUE('AssemblyPlace',$,(IFCLABEL('${v}')),$)`;
  const parts = ['FACTORY', 'OFFSITE', 'SITE', 'NOTKNOWN'].map((_, i) => box(i + 1, 'IFCWALL', [i * 5000, 0, 0], [2000, 200, 1000]));
  // 속성은 부재 셋에 바로, 하나는 형식에 적는다
  const bare = file(parts);
  const at = (g: number): string => `#${new RegExp(`#(\\d+)=IFCWALL\\('${String(g).padStart(22, '0')}'`).exec(bare)![1]}`;
  const text = bare.replace(/ENDSEC;\s*END-ISO/, (m) => {
    const sets = ['FACTORY', 'OFFSITE', 'SITE', 'NOTKNOWN'].flatMap((v, i) => [`#${8000 + i * 10}=${place(v)};`, `#${8001 + i * 10}=IFCPROPERTYSET('s${i}',$,'Pset_ConcreteElementGeneral',$,(#${8000 + i * 10}));`, i === 1 ? `#8012=IFCWALLTYPE('t',$,'PC',$,$,(#8011),$,$,$,.STANDARD.);\n#8013=IFCRELDEFINESBYTYPE('r1',$,$,$,(${at(2)}),#8012);` : `#${8002 + i * 10}=IFCRELDEFINESBYPROPERTIES('r${i}',$,$,$,(${at(i + 1)}),#${8001 + i * 10});`]);
    return `${sets.join('\n')}\n${m}`;
  });
  const o = await opened(text);
  all.push(o);
  const counted = new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c });
  const [on, off] = [await by(counted, {}), await by(counted, { place: false })];
  expect([on.site.made, said(on), off.site.made, said(off)]).toEqual([2, { '벽: 옆면': 8.8 }, 2, { '벽: 옆면': 17.6 }]);
  const made = moldsMade(await by(counted, {}), o.index.lengthUnit);
  expect('why' in made ? [] : made.notes).toContain('공장이나 현장 밖에서 만든다고 파일에 적힌 부재 2개는 닿은 데만 뺐습니다.');
});

it('공장에서 만든 바닥판의 작은 구멍 위도 그 판에서 높이를 잰다: 접합부의 규칙을 넣었는지에 따라 갈리지 않는다(127차)', () => {
  type V = [number, number, number];
  /** 0.6 × 0.3 구멍이 뚫린 4 × 4 바닥판 */
  const plate = (z: number, hole: boolean): Float64Array => {
    const P: number[] = [];
    const quad = (a: V, b: V, c: V, d: V): void => void P.push(...a, ...b, ...c, ...a, ...c, ...d);
    const four = ([x, y, w, d]: readonly number[], at: number): V[] => [[x!, y!, at], [x! + w!, y!, at], [x! + w!, y! + d!, at], [x!, y! + d!, at]];
    const [lo, hi] = [z, z + 0.2];
    const [out, cut] = [[0, 0, 4, 4], [1, 1, 0.6, 0.3]];
    const at = (i: number): number => (i + 1) % 4;
    for (let i = 0; i < 4; i++) {
      quad(four(out, lo)[i]!, four(out, lo)[at(i)]!, four(out, hi)[at(i)]!, four(out, hi)[i]!);
      if (!hole) continue;
      quad(four(cut, hi)[i]!, four(cut, hi)[at(i)]!, four(cut, lo)[at(i)]!, four(cut, lo)[i]!);
      quad(four(out, hi)[i]!, four(out, hi)[at(i)]!, four(cut, hi)[at(i)]!, four(cut, hi)[i]!);
      quad(four(cut, lo)[i]!, four(cut, lo)[at(i)]!, four(out, lo)[at(i)]!, four(out, lo)[i]!);
    }
    if (!hole) quad(...(four(out, hi) as [V, V, V, V])), quad(...(four(out, lo).reverse() as [V, V, V, V]));
    return Float64Array.from(P);
  };
  const solids = (z: number, hole: boolean): ReturnType<typeof lumpOf>[] => [lumpOf(plate(z, hole))];
  const high = (joint?: number): number[] => ((g) => [true, false].map((h) => r3(g.faces.filter((f) => f.face === 'soffit' && f.high === h).reduce((s, f) => s + f.area, 0))))(toEnd(gaugeMolds([{ solids: solids(2.8, true), rank: 1, own: false }, { solids: solids(5.8, false), rank: 1, own: true }], { ground: 0, floor: 0, hole: 0.25, high: 2.9, ...(joint ? { joint } : {}) }))[1]!);
  // 위 판의 밑면 5.8에서 아래 판의 윗면 3.0까지 2.8
  expect([high(), high(0.1)]).toEqual([[0, 16], [0, 16]]);
});

it('콘크리트로 보이는 재료가 없으면 표를 놓지 않고 그렇다고 말한다. 재료를 고르면 놓는다', async () => {
  const { o, counted } = await load([box(1, 'IFCWALL', [0, 0, 0], [3000, 200, 2500], { material: '석고보드' })]);
  const made = async (set: MoldSet): Promise<string | undefined> => ((m) => ('why' in m ? m.why : m.empty))(moldsMade(await by(counted, set), o.index.lengthUnit));
  expect([await made({}), await made({ uses: { 석고보드: 'form' } })]).toEqual(['거푸집 넓이표에 적을 콘크리트 부재가 없습니다.', undefined]);
});

it('콘크리트인지는 이름으로 알아보고, 넣은 값은 꼴이 맞는 것만 읽는다', () => {
  expect(['콘크리트 C24', 'Stahlbeton C25/30', 'RC 벽', 'C30/37', '混凝土', 'Concrete block', '경량기포콘크리트', '프리캐스트 콘크리트', 'PC 거더', 'SS275', '석고보드', 'Arc steel', ''].map(useBy)).toEqual(['form', 'form', 'form', 'form', 'form', 'none', 'none', 'touch', 'touch', 'none', 'none', 'none', 'none']);
  expect([moldSetOf({ uses: { a: 'form', b: '?' }, steep: 95, high: 0, hole: 0.5, joint: 1, place: true, soil: 'x', ground: -1.5, bill: 1 }), moldSetOf({ joint: 0, place: false })]).toEqual([{ uses: { a: 'form' }, hole: 0.5, joint: 1, ground: -1.5 }, { place: false }]);
  const form = { name: '가', plans: 'all', sides: [], cuts: [], tables: ['molds'], ticks: [] };
  expect([formOf({ ...form, molds: { soil: 'in' } })!.molds, formOf(form)!.molds, formOf(form)!.tables]).toEqual([{ soil: 'in' }, undefined, ['molds']]);
});
