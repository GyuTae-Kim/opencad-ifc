/**
 * 결로 보기(113차 — dewbook.ts · dewgauge.ts · dewjobs.ts · dewsheet.ts · ifc/model/thermal.ts): 포화 수증기압과 이슬점, 두 켜의 벽의 경계 온도와 맺히는 빠르기가 손셈과 같은지, 한 해에 쌓이고 마르는 것, 파일의 켜를 밖에서 안으로 놓는 것.
 * 무작위 집과의 견줌은 README에 적었다. 창은 dewdesk.test.ts
 */
import { expect, it } from 'vitest';
import type { ThermalFacts } from '../../src/contracts';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { airsIn, climates, dewSetOf, type DewSet } from '../../src/app/dewbook';
import { DELTA, dewPoint, momentOf, satOf, type Skin, spotsOf, yearOf } from '../../src/app/dewgauge';
import { dewParts, dewsOf, placesOf, skinOf } from '../../src/app/dewjobs';
import { DewBoard, dampIn, monthsText, runsOf } from '../../src/app/dewsheet';
import { dewsMade } from '../../src/app/dewdlg';
import { BOARD_PEN } from '../../src/app/joinerysheet';
import { toEnd } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { ISO_FILMS } from '../../src/app/thermbook';
import type { TreeModel } from '../../src/app/tree';
import { Visibility } from '../../src/app/visibility';
import { thermalFacts } from '../../src/ifc/model/thermal';
import { openIfc } from '../../src/ifc/parse';
import { ifc } from '../ifc/geom/fakeStore';
import { opened } from './modelcheck';
import { box, thermIfc, type ThermItem } from './thermhouse';

const no = (): boolean => false;
const winter = { ti: 20, hi: 0.4, te: -10, he: 0.8 };

it('이슬점: 20 °C 50 %는 9.3 °C, 100 %는 그 온도이고, 0 °C 밑은 얼음 위의 값이다', () => {
  // 610.78 · e^(17.27 · 20 ÷ 257.3) = 2338, 610.78 · e^(−21.875 · 10 ÷ 255.5) = 259
  expect([20, 0, -10].map((t) => Math.round(satOf(t)))).toEqual([2338, 611, 259]);
  expect([dewPoint(0.5 * satOf(20)).toFixed(1), dewPoint(satOf(13)).toFixed(6), dewPoint(satOf(-7)).toFixed(6), dewPoint(0)]).toEqual(['9.3', '13.000000', '-7.000000', -Infinity]);
});

it('안쪽에 단열한 벽은 콘크리트와 단열재의 사이에 맺히고, 켜를 뒤집으면 맺히지 않는다. 경계의 온도와 빠르기는 손셈과 같다', () => {
  // 콘크리트 200(λ 2, μ 100), 단열재 100(λ 0.04, μ 1)
  const [c, i] = [{ r: 0.1, sd: 20 }, { r: 2.5, sd: 0.1 }];
  const skin: Skin = { sheets: [c, i], rse: 0.04, rsi: 0.13 };
  const spots = spotsOf(skin);
  const m = momentOf(skin, spots, winter);
  const t = -10 + (30 * 0.14) / 2.77;
  const [pi, pe] = [0.4 * satOf(20), 0.8 * satOf(-10)];
  const at = spots.findIndex((s) => s.sheet === 1 && !s.share);
  const wet = placesOf(spots, m.rate);
  expect([spots.length, m.t[at]!.toFixed(9), m.t.at(-1)!.toFixed(9), m.wet]).toEqual([12, t.toFixed(9), (20 - (30 * 0.13) / 2.77).toFixed(9), false]);
  expect([wet.length, wet[0]!.at, wet[0]!.inside, wet[0]!.value / (DELTA * ((pi - satOf(t)) / 0.1 - (satOf(t) - pe) / 20))].map((v) => (typeof v === 'number' ? Number(v.toFixed(6)) : v))).toEqual([1, 1, false, 1]);
  const back: Skin = { ...skin, sheets: [i, c] };
  expect(momentOf(back, spotsOf(back), winter).rate.every((v) => v === 0)).toBe(true);
  // 표면 열저항이 크면 안쪽 표면이 이슬점보다 차다
  const bare: Skin = { sheets: [c], rse: 0.04, rsi: 0.13 };
  expect([momentOf(bare, spotsOf(bare), winter).wet, momentOf(bare, spotsOf(bare), { ...winter, te: 15 }).wet]).toEqual([true, false]);
});

it('고른 재료 하나의 두꺼운 켜도 속에서 넘는 데를 찾는다: 두 끝만 보면 놓친다', () => {
  // 두 끝은 포화보다 낮지만, 포화의 선은 켜 속에서 아래로 굽는다
  const skin: Skin = { sheets: [{ r: 4, sd: 1 }], rse: 0.04, rsi: 0.13 };
  const m = momentOf(skin, spotsOf(skin), { ti: 22, hi: 0.8, te: -10, he: 0.95 });
  const [wet] = placesOf(spotsOf(skin), m.rate);
  expect([m.p[0]! < m.sat[0]!, m.p.at(-1)! < m.sat.at(-1)!, wet?.at, wet?.inside]).toEqual([true, true, 0, true]);
  expect(m.p.every((p, i) => p <= m.sat[i]! + 1e-9)).toBe(true);
});

it('한 해: 겨울에 맺힌 것이 여름에 마르고, 밖을 방습지로 막으면 해마다 남는다. 셈은 맺히기 시작하는 달부터다', () => {
  const outT = [-3, -1, 5, 12, 18, 22, 25, 25, 20, 14, 7, 0];
  const airs = outT.map((te) => ({ ti: 20, hi: 0.5, te, he: 0.7 }));
  const open: Skin = { sheets: [{ r: 0.1, sd: 5 }, { r: 2.5, sd: 0.1 }], rse: 0.04, rsi: 0.13 };
  const y = yearOf(open, spotsOf(open), airs);
  expect([y.from, y.peak.month >= 1 && y.peak.month <= 3, y.left, y.months[7]!.held.every((v) => v === 0)]).toEqual([y.months.findIndex((m, i) => m.gain > 1e-6 && !(y.months[(i + 11) % 12]!.gain > 1e-6)), true, 0, true]);
  expect(y.from).toBeGreaterThan(8);
  // 물은 저절로 생기지 않는다: 달의 끝의 양은 앞 달의 끝에 늘어난 양을 더한 것보다 많지 않다
  const total = (k: number): number => y.months[k]!.held.reduce((a, b) => a + b, 0);
  expect(y.months.every((m, k) => k === y.from || total(k) <= total((k + 11) % 12) + m.gain + 1e-9)).toBe(true);
  const shut: Skin = { ...open, sheets: [{ r: 0, sd: 100 }, { r: 2.5, sd: 0.1 }, { r: 0.05, sd: 3 }] };
  const kept = yearOf(shut, spotsOf(shut), airs.map((a) => ({ ...a, te: a.te - 12 })));
  expect([kept.left > 0.05, kept.peak.sum >= kept.left]).toEqual([true, true]);
  expect([monthsText([0, 1, 11]), monthsText([2, 5, 6]), monthsText([...Array(12).keys()])]).toEqual(['12월 ~ 2월', '3월 · 6월 ~ 7월', '열두 달']);
});

it('넣는 글: 수 하나나 열두 수를 여러 꼴로 읽고, 개수와 범위가 틀리면 말한다', () => {
  const twelve = '-2.4\t0,4\t5.7\t12.5\t17.8\t22.2\t24.9\t25.7\t21.2\t14.8\t7.2\t0.4';
  expect([airsIn('outT', '−10 °C'), airsIn('inH', '50%'), airsIn('outT', twelve), airsIn('outT', '1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12')]).toEqual([[-10], [50], [-2.4, 0.4, 5.7, 12.5, 17.8, 22.2, 24.9, 25.7, 21.2, 14.8, 7.2, 0.4], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]]);
  expect([airsIn('outT', '1 2 3'), airsIn('inH', '120'), airsIn('inT', '스물')]).toEqual([{ why: 'count', count: 3 }, { why: 'range', count: 1 }, { why: 'number', count: 1 }]);
  expect(dewSetOf({ inT: [20], inH: [50, 60], outT: ['x'], outH: [80], mu: { a: 10, b: 0 }, sd: 3, gap: -1 })).toEqual({ inT: [20], outH: [80], mu: { a: 10 } });
  expect([climates({ inT: [20], inH: [50], outT: [1] }), climates({ inT: [20], inH: [50], outT: [-10], outH: [80] })]).toEqual([null, { monthly: false, list: [{ ti: 20, hi: 0.5, te: -10, he: 0.8 }] }]);
});

it('파일의 습기 저항: 두 습도의 값과, 투과율만 적힌 것과, IFC2X3의 개체를 읽는다', async () => {
  const store = async (text: string): Promise<Parameters<typeof thermalFacts>[0]> => (await openIfc(new TextEncoder().encode(text), {})).store;
  const props = (list: string): string => `#1=IFCMATERIAL('벽돌',$,$);\n#2=IFCMATERIAL('막',$,$);\n${list}`;
  const four = await store(ifc('IFC4', props("#3=IFCPROPERTYSINGLEVALUE('LowerVaporResistanceFactor',$,IFCPOSITIVERATIOMEASURE(16.),$);\n#4=IFCPROPERTYSINGLEVALUE('UpperVaporResistanceFactor',$,IFCPOSITIVERATIOMEASURE(10.),$);\n#5=IFCMATERIALPROPERTIES('Pset_MaterialHygroscopic',$,(#3,#4),#1);\n#6=IFCPROPERTYSINGLEVALUE('VaporPermeability',$,IFCVAPORPERMEABILITYMEASURE(4.E-13),$);\n#7=IFCMATERIALPROPERTIES('Pset_MaterialHygroscopic',$,(#6),#2);")));
  expect(thermalFacts(four).vapour.map((v) => ({ ...v, dry: Math.round(v.dry!), wet: Math.round(v.wet!) }))).toEqual([{ name: '벽돌', dry: 16, wet: 10 }, { name: '막', dry: 500, wet: 500 }]);
  const two = await store(ifc('IFC2X3', "#1=IFCMATERIAL('벽돌');\n#3=IFCHYGROSCOPICMATERIALPROPERTIES(#1,10.,16.,$,$,$);"));
  expect(thermalFacts(two).vapour).toEqual([{ name: '벽돌', dry: 16, wet: 10 }]);
});

it('굽은 벽은 방향을 본 자리의 바깥 면과 한 번 견준 것으로 온 벽의 켜를 놓는다', () => {
  // ㄷ자로 꺾인 벽 하나의 바깥 면 셋: 아래(−y), 왼쪽(−x), 위(+y). 방향은 아래쪽에서 봤다
  const quad = (a: number[], b: number[], n: number[]): number[] => ((l) => ((ux, uy) => (ux * n[1]! - uy * n[0]! < 0 ? l : [...l.slice(6, 9), ...l.slice(3, 6), ...l.slice(0, 3)]))(b[0]! - a[0]!, b[1]! - a[1]!))([...a, 0, ...b, 0, ...b, 3]);
  const faces = [[[0, 0], [4, 0], [0, -1]], [[0, 0], [0, 4], [-1, 0]], [[0, 4], [4, 4], [0, 1]]].map(([a, b, n]) => ({ part: 'wall', cold: 'air', level: 0, way: 0, area: 12, body: 0, stack: [0], P: quad(a!, b!, n!) }));
  const layers = [{ name: 'A', thick: 0.1 }, { name: 'B', thick: 0.2 }];
  const made = (way: number[]): string[] => dewParts({ tree: { nodeOf: () => -1 } as unknown as TreeModel } as CutHost, { found: { faces }, parts: { pieces: [{ id: 1, mark: 'WT1', layers, way, spot: [2, 0.15, 1.5] }] } } as never).parts.map((p) => `${p.layers!.map((l) => l.name).join('')} ${p.area} ${p.lacks.length}`);
  expect([made([0, 1, 0]), made([0, -1, 0])]).toEqual([['AB 36 0'], ['BA 36 0']]);
});

it('쌓는 쪽이 적히지 않은 벽에서 두께가 있는 켜가 앞뒤로 같아도, 막이 한쪽에만 붙었으면 안팎을 모른다고 한다(121차)', async () => {
  const made = async (layers: ThermItem['layers'], way?: 1): Promise<string[]> => {
    const wall = (ring: ThermItem['ring'], axis: 'x' | 'y', out: 1 | -1): ThermItem => ({ cls: 'WALL', storey: 0, ring, h: 3000, layers: layers!, ...(way ? { way: [axis, out] } : {}) });
    const o = await opened(thermIfc({ storeys: [{ name: '1층', z: 0 }], items: [wall(box(0, 0, 5000, 80), 'y', -1), wall(box(0, 3920, 5000, 80), 'y', 1), wall(box(0, 80, 80, 3840), 'x', -1), wall(box(4920, 80, 80, 3840), 'x', 1)] }));
    const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
    const { parts } = dewParts(host, (await new Counted(host).therms(no))!);
    o.c.dispose();
    return parts.filter((p) => p.part === 'wall').map((p) => `${p.layers!.map((l) => l.name).join()} ${p.lacks.map((l) => l.why).join()}`);
  };
  const [board, film] = [['석고보드', 40] as const, ['방습지', 0] as const];
  expect(await Promise.all([made([film, board, board]), made([film, board, board, film]), made([film, board, board], 1)])).toEqual([['방습지,석고보드,석고보드 side'], ['방습지,석고보드,석고보드,방습지 '], ['석고보드,석고보드,방습지 ']]);
});

const [W, D, T] = [8000, 6000, 300];
const OUT = [['외장', 90], ['단열재', 100], ['공기층', 10], ['콘크리트', 100]] as const;
/** 앞뒤 벽은 밖부터, 양옆의 벽은 안부터 적었다. 오른쪽 벽은 거꾸로 그려 단열재가 안쪽이다. 지붕은 방습지가 위 */
const walls: ThermItem[] = [
  { cls: 'WALL', storey: 0, ring: box(0, 0, W, T), layers: OUT, way: ['y', 1] },
  { cls: 'WALL', storey: 0, ring: box(0, D - T, W, T), layers: OUT, way: ['y', -1] },
  { cls: 'WALL', storey: 0, ring: box(0, T, T, D - 2 * T), layers: [...OUT].reverse(), way: ['x', -1] },
  { cls: 'WALL', storey: 0, ring: box(W - T, T, T, D - 2 * T), layers: OUT, way: ['x', 1] },
];
const roof: ThermItem = { cls: 'ROOF', storey: 0, ring: box(0, 0, W, D), z: 3000, h: 200, layers: [['콘크리트', 200], ['방습지', 0]], way: ['z', 1] };
const floor = (layers: ThermItem['layers'], way?: ThermItem['way']): ThermItem => ({ cls: 'SLAB', storey: 0, ring: box(0, 0, W, D), z: -200, h: 200, layers: layers!, ...(way ? { way } : {}) });
const file = (more: ThermItem[]): string => thermIfc({ storeys: [{ name: '1층', z: 6000 }], items: [...walls.map((w) => ({ ...w, h: 3000 })), roof, ...more], stuffs: [{ name: '콘크리트', lambda: 2.3, dry: 130, wet: 80 }, { name: '단열재', lambda: 0.035, dry: 60 }] });
const SET: DewSet = { inT: [20], inH: [50], outT: [-10], outH: [80], mu: { 외장: 10, 콘크리트: 100 }, sd: { 방습지: 50 }, gap: 0.01 };

it('파일의 켜를 면마다 밖에서 안으로 놓는다: 거꾸로 그린 벽은 다른 부위이고, 벽의 끝은 제 벽에 든다. 쌓는 쪽을 모르거나 바람이 지나거나 샛기둥이 들면 까닭을 말하고 셈하지 않는다', async () => {
  const o = await opened(file([floor([['마루', 50], ['콘크리트', 150]])]));
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  const counted = new Counted(host);
  (counted.thermSet = { lambda: { 외장: 0.8, 마루: 0.14 }, film: ISO_FILMS, gap: 0.15 }), (counted.dewSet = SET);
  const facts = await o.c.query<ThermalFacts>({ q: 'thermal' });
  expect(facts.vapour).toEqual([{ name: '콘크리트', dry: 130, wet: 80 }, { name: '단열재', dry: 60 }]);
  const found = (await counted.dews(no))!;
  const line = (p: (typeof found.parts)[number]): unknown[] => [p.part, p.layers!.map((l) => l.name).join(), Math.round(p.area), p.solved ? dampIn(p) : p.lacks.map((l) => l.why).join()];
  expect(found.parts.map(line)).toEqual([
    // 적은 차례가 다른 왼쪽 벽은 번호가 달라 따로 센다
    ['wall', '외장,단열재,공기층,콘크리트', 52, 'dry'],
    ['roof', '방습지,콘크리트', 48, 'both'],
    ['floor', '마루,콘크리트', 48, 'side'],
    ['wall', '외장,단열재,공기층,콘크리트', 16, 'dry'],
    ['wall', '콘크리트,공기층,단열재,외장', 16, 'inner'],
  ]);
  // 거꾸로 그린 벽의 공기층과 단열재의 경계: R = 0.04 + 0.1/2.3 + 0.15
  const inner = found.parts.find((p) => p.solved && dampIn(p) === 'inner')!;
  const all = 0.04 + 0.1 / 2.3 + 0.15 + 0.1 / 0.035 + 0.09 / 0.8 + 0.13;
  const at = inner.solved!.spots.findIndex((s) => s.sheet === 2 && !s.share);
  expect(inner.solved!.moments[0]!.t[at]).toBeCloseTo(-10 + (30 * (0.19 + 0.1 / 2.3)) / all, 6);
  // 같은 집에서 값이 비면 무엇이 비었는지: 두 습도의 μ가 다르면 고르게 한다
  const lacks = (set: DewSet): string[] => dewsOf(host, found.therms, set).parts.find((p) => p.layers?.[0]?.name === '외장')!.lacks.map((l) => `${l.why} ${l.names.join()}`);
  expect([lacks({ ...SET, mu: { 외장: 10 } }), lacks({ inT: [20] })]).toEqual([['both 콘크리트'], ['damp 외장', 'gap ', 'both 콘크리트', 'air ']]);
  // 바람이 지난다고 적힌 공기층과 샛기둥
  const flow = { ...found.therms, parts: { ...found.therms.parts, pieces: found.therms.parts.pieces.map((p) => ({ ...p, layers: p.layers && p.layers.map((l) => (l.air ? { ...l, flow: true as const } : l)) })) } };
  expect(dewParts(host, flow).parts.filter((p) => p.part === 'wall').map((p) => p.lacks.map((l) => l.why))).toEqual([['flow'], ['flow'], ['flow']]);
  const tree = { nodeOf: (id: number) => id, subtreeIds: (n: number) => [n, 999_999], className: (n: number) => (n === 999_999 ? 'IfcMember' : 'IfcWall') } as unknown as TreeModel;
  expect(dewParts({ ...host, tree }, found.therms).parts.every((p) => p.lacks.some((l) => l.why === 'stud'))).toBe(true);
  // 표면 열저항이 없으면 0으로 보지 않고 셈하지 않는다
  expect(skinOf(inner, SET, { lambda: counted.thermSet.lambda!, gap: 0.15 }, found.therms.parts.known, found.therms.parts.damp).lacks.map((l) => l.why)).toEqual(['film']);

  // 표와 그림
  const made = dewsMade(found, o.index.lengthUnit);
  if ('why' in made) throw new Error(made.why);
  expect([made.count, made.notes]).toEqual(['부위 5가지 가운데 2가지에 맺힙니다. 셈하지 못한 부위가 1가지 있습니다.', [expect.stringMatching(/^F1: 켜를 쌓는 쪽이 적혀 있지 않아/)]]);
  const board = new DewBoard(found, o.index.lengthUnit);
  const csv = board.csv();
  expect([csv.every((r) => r.length === csv[0]!.length), csv.filter((r) => r[0] === '부위').length, csv.find((r) => r[0] === '부위' && r[11] === '모름')!.at(-1)]).toEqual([true, 5, expect.stringContaining('마루 50 | 콘크리트 150')]);
  const pages = toEnd(board.lay({ ...BOARD_PEN, size: 2 }, { w: 200, h: 140 }))!;
  const words = pages.flatMap((p) => p.signs!.flatMap((s) => s.texts.map((t) => t.text)));
  expect(words).toEqual(expect.arrayContaining(['부위마다의 결로', '1층 결로 평면', '켜 사이에 맺힘', '맺히지 않음', '밖', '안', '셈한 조건']));
  // 무늬마다 그 뜻이 같은 쪽에 적힌다
  for (const p of pages) for (const f of p.fills ?? []) expect(p.signs!.some((s) => s.texts.some((t) => t.text === f.mat || f.mat === '맺히는 자리'))).toBe(true);
  expect(board.notes().some((n) => n.startsWith('공기층은 바람이 지나지 않는'))).toBe(true);
  expect(runsOf(found.parts[0]!.faces[0]!.P).map((r) => Math.round(Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]) * 10) / 10).sort((a, b) => a - b).slice(-3)).toEqual([0.3, 8, 8]);

  // 앞 판: 바닥이 없던 때
  const old = await opened(file([]));
  const past: CutHost = { index: old.index, tree: old.tree, builder: old.b, vis: new Visibility(old.tree), client: old.c };
  const got = (await compareTable('dews', host, counted, { host: past, counted: new Counted(past), pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision, o.index.lengthUnit, no))!;
  expect(got.changes.map((c) => c.how)).toEqual([expect.stringMatching(/^더해진 것: 바닥 F1 \(셈하지 못한 부위\)$/)]);
  old.c.dispose();
  o.c.dispose();
});
