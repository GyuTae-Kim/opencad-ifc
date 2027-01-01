/** 열관류율 표(104차 — thermbook.ts · thermgauge.ts · thermjobs.ts · thermsheet.ts): 표(mm)에서 지은 집에서 밖에 닿는 넓이와 방위와 부위와 이음의 길이를 손으로 낸 답과 견준다. 형상은 진짜 모델 워커가 만든다. 무작위로 견준 것은 README에 있다 */
import { expect, it } from 'vitest';
import { registerCatalog } from '../../site/i18n-core.mjs';
import type { ThermalFacts } from '../../src/contracts';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { toEnd } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { setScreenLanguage } from '../../src/app/screen';
import { ISO_FILMS, solve, thermSetOf, type Layer, type ThermSet } from '../../src/app/thermbook';
import { painted, thermsMade } from '../../src/app/thermdlg';
import { layersOf, type ThermsFound } from '../../src/app/thermjobs';
import { ThermBoard } from '../../src/app/thermsheet';
import { Visibility } from '../../src/app/visibility';
import { opened, type Opened } from './modelcheck';
import { box, thermIfc, type ThermHouse, type ThermItem, type ThermOpts } from './thermhouse';

const no = (): boolean => false;
const hostOf = (o: Opened): CutHost => ({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c });
async function measured(house: ThermHouse, set: ThermSet = {}, opts: ThermOpts = {}): Promise<{ o: Opened; host: CutHost; counted: Counted; found: ThermsFound }> {
  const o = await opened(thermIfc(house, opts));
  const host = hostOf(o);
  const counted = new Counted(host);
  counted.thermSet = set;
  return { o, host, counted, found: (await counted.therms(no))! };
}
/** 층(1부터) · 부위 · 닿는 데 · 방위(북쪽부터 여덟) · 번호마다의 넓이, 층마다의 이음의 길이 */
const flat = (t: ThermsFound): Record<string, number> => {
  const out: Record<string, number> = {};
  const put = (k: string, v: number): void => void (out[k] = Number(((out[k] ?? 0) + v).toFixed(2)));
  for (const r of t.rows) put(`${r.level + 1} ${r.kind.part} ${r.kind.cold}${r.way < 0 ? '' : ` ${r.way}`} ${r.kind.name}`, r.area);
  for (const s of t.seams) put(`${s.level + 1} ${s.seam}`, s.long);
  return out;
};
const T = 390;
const LAYERS = [['벽돌', 90], ['단열재', 100], ['콘크리트', 200]] as const;
/** 바깥 치수 w × d인 네 벽: 앞뒤 벽이 귀를 갖는다 */
const four = (storey: number, w: number, d: number, more: Partial<ThermItem> = {}, x = 0): ThermItem[] => [box(x, 0, w, T), box(x, d - T, w, T), box(x, T, T, d - 2 * T), box(x + w - T, T, T, d - 2 * T)].map((ring) => ({ cls: 'WALL', storey, ring, h: 3000, layers: LAYERS, type: '외벽', ...more }));
const deck = (cls: 'SLAB' | 'ROOF', storey: number, ring: ThermItem['ring'], z: number): ThermItem => ({ cls, storey, ring, z, h: 200, material: '콘크리트' });
const STUFFS = [{ name: '콘크리트', lambda: 2.3 }, { name: '단열재', lambda: 0.034 }, { name: '벽돌' }];

it('열관류율은 1 ÷ 열저항의 합이고, 모르는 재료와 공기층이 있으면 내지 않고 말한다. 넣은 값, 켜, 파일의 차례로 쓴다', () => {
  const layers: Layer[] = [{ name: '콘크리트', thick: 0.2 }, { name: ' 단열재 ', thick: 0.1 }, { name: '', thick: 0.04, air: true }, { name: '방습지', thick: 0 }];
  const known = new Map([['콘크리트', 2.3]]);
  const at = { key: 'WT1', part: 'wall', cold: 'air' } as const;
  expect(solve(layers, at, {}, known, 0.4)).toEqual({ u: 0.4, by: 'file', lacks: ['단열재'], gap: true });
  const set: ThermSet = { lambda: { 단열재: 0.034 }, gap: 0.18, film: ISO_FILMS };
  // 0.13 + 0.2/2.3 + 0.1/0.034 + 0.18 + 0.04 = 3.378133
  const made = solve(layers, at, set, known, 0.4);
  expect([made.u!.toFixed(6), made.by, made.lacks]).toEqual([(1 / (0.35 + 0.2 / 2.3 + 0.1 / 0.034)).toFixed(6), 'layers', []]);
  expect(solve(layers, at, { ...set, given: { WT1: 0.21 } }, known)).toMatchObject({ u: 0.21, by: 'given', made: made.made });
  // 지붕은 안쪽 0.10, 땅 쪽은 넣지 않아 0이다
  expect(solve([{ name: '콘크리트', thick: 0.23 }], { key: 'R1', part: 'roof', cold: 'ground' }, set, known).u).toBeCloseTo(5, 9);
  expect([solve(null, at, set, known), solve([{ name: '', thick: 0.1, bare: true }], at, set, known).lacks]).toEqual([{ lacks: [] }, ['']]);
  expect(thermSetOf({ lambda: { a: 0.1, b: 0, c: 'x' }, film: { wall: 0.13, odd: 1 }, gap: -1, psi: { slab: -0.05 }, limit: { wall: 0.24 }, cool: ' 차고 ', ground: 1 })).toEqual({ lambda: { a: 0.1 }, film: { wall: 0.13 }, psi: { slab: -0.05 }, limit: { wall: 0.24 }, cool: '차고', ground: 1 });
  expect([layersOf({ layers: [{ name: 'Air gap', thick: 0.05 }, { name: 'Airtight board', thick: 0.01 }], materials: [] }, 0.06), layersOf({ materials: ['a', 'b'] }, 0.1), layersOf({ materials: ['a'] }, 0.1)]).toEqual([[{ name: 'Air gap', thick: 0.05, air: true }, { name: 'Airtight board', thick: 0.01 }], null, [{ name: 'a', thick: 0.1 }]]);
});

const south = (more: Partial<ThermItem> = {}): ThermItem => ({ ...four(0, 8000, 6000)[0]!, holes: [{ cls: 'WINDOW', ring: box(1000, 0, 2000, T), z: 900, h: 1500, u: 1.2, outer: true }, { cls: 'DOOR', ring: box(5000, 0, 1000, T), z: 0, h: 2100, outer: false }], u: 0.5, ...more });
/** 2층이 서쪽으로 2 m 내밀고(필로티) 동쪽에 4 m 테라스가 남는다. 1층에 창과 문, 2층 북쪽에 발코니 */
const STEPPED: ThermHouse = {
  storeys: [{ name: '1층', z: 0 }, { name: '2층', z: 3200 }], stuffs: STUFFS,
  items: [south(), ...four(0, 8000, 6000).slice(1), ...four(1, 6000, 6000, {}, -2000), deck('SLAB', 0, box(0, 0, 8000, 6000), -200), deck('SLAB', 1, [[-2000, 0], [8000, 0], [8000, 6000], [3000, 6000], [3000, 7200], [1000, 7200], [1000, 6000], [-2000, 6000]], -200), deck('ROOF', 1, box(-2000, 0, 6000, 6000), 3000)],
};

it('층마다 밖에 닿는 벽과 테라스와 필로티와 드러난 바닥판과 발코니를 방위마다 잰다. 진북을 돌리면 방위만 바뀌고, 열전도율은 파일에서 읽는다', async () => {
  const { o, host, counted, found } = await measured(STEPPED, {}, { north: [1, 0], turn: 0 });
  // 북쪽이 +X다: 모형의 앞(−Y)은 동, 오른쪽(+X)은 북
  const [front, right, back, left] = [2, 0, 6, 4];
  expect(flat(found)).toEqual({
    [`1 wall air ${front} WT1`]: 24 - 3 - 2.1, [`1 wall air ${back} WT1`]: 24, [`1 wall air ${right} WT1`]: 18, [`1 wall air ${left} WT1`]: 18,
    [`2 wall air ${front} WT1`]: 18, [`2 wall air ${back} WT1`]: 18, [`2 wall air ${right} WT1`]: 18, [`2 wall air ${left} WT1`]: 18,
    [`1 window air ${front} W1`]: 3, [`1 door air ${front} D1`]: 2.1, '1 frame': 13.2,
    [`1 edge ground ${front} F1`]: 1.6, [`1 edge ground ${back} F1`]: 1.6, [`1 edge ground ${right} F1`]: 1.2, [`1 edge ground ${left} F1`]: 1.2,
    // 바닥판의 옆면 0.2 m: 2층 밑의 것은 2층, 테라스의 것은 1층이다. 발코니 2 m는 옆면이 아니다
    [`1 edge air ${front} F1`]: 0.8, [`1 edge air ${back} F1`]: 0.8, [`1 edge air ${right} F1`]: 1.2, '1 slab': 14,
    [`2 edge air ${front} F1`]: 1.2, [`2 edge air ${back} F1`]: 0.8, [`2 edge air ${left} F1`]: 1.2,
    [`2 edge air ${front} R1`]: 1.2, [`2 edge air ${back} R1`]: 1.2, [`2 edge air ${right} R1`]: 1.2, [`2 edge air ${left} R1`]: 1.2, '2 slab': 6 + 4 + 6 + 24, '2 balcony': 2,
    '1 roof air F1': 24, '2 roof air R1': 36, '1 floor ground F1': 48, '2 floor air F1': 12,
  });
  const facts = await o.c.query<ThermalFacts>({ q: 'thermal' });
  expect([facts.conductivity, facts.said.map((s) => [s.u, s.outer])]).toEqual([[{ name: '콘크리트', value: 2.3 }, { name: '단열재', value: 0.034 }], [[0.5, undefined], [1.2, true], [undefined, false]]]);
  const made = thermsMade(found, o.index.lengthUnit);
  if ('why' in made) throw new Error(made.why);
  // 벽(파일에 0.5라고 적힌 것이 있어 그 값)과 창은 알고, 문은 모른다. 바닥판의 옆면은 온 길이가 두께라 켜로 셈하지 않는다
  expect(made.notes).toEqual([expect.stringMatching(/^열관류율을 모르는 면이 [\d.]+ m² 있습니다\.$/), '밖에 쓰는 것인지가 속성과 형상에서 다른 부재가 1개 있습니다.', '표면 열저항을 넣지 않아 켜만으로 셈했습니다.']);
  // 값만 넣으면 다시 재지 않는다. 벽돌 0.6: R = 0.17 + 0.09/0.6 + 0.1/0.034 + 0.2/2.3
  counted.thermSet = { lambda: { 벽돌: 0.6 }, film: ISO_FILMS, limit: { wall: 0.3, window: 1 }, psi: { balcony: 0.5 }, given: { D1: 1.4 } };
  const next = (await counted.therms(no))!;
  expect(next.found).toBe(found.found);
  const board = new ThermBoard(next, o.index.lengthUnit.toMetre);
  const uw = 1 / (0.17 + 0.09 / 0.6 + 0.1 / 0.034 + 0.2 / 2.3);
  const wall = next.kinds.find((k) => k.part === 'wall')!;
  expect([wall.solved.u!.toFixed(6), wall.told, board.differs.map((k) => k.name), board.over.map((k) => k.name)]).toEqual([uw.toFixed(6), [0.5], ['WT1'], ['WT1', 'W1'].slice(uw > 0.3 ? 0 : 1)]);
  const [head, ...rows] = board.csv();
  const at = (name: string): number => head!.indexOf(name);
  const kw = rows.reduce((s, r) => s + Number(r[at('W/K')] ?? 0), 0);
  // 평균: 바닥판의 옆면도 콘크리트의 켜로 셈하지 않는다(온 길이가 두께다). 이음은 발코니 2 m × 0.5만
  expect([Math.abs(kw - board.sums.ua - 1) < 0.01, board.sums.seams, rows.filter((r) => r[0] === '이음').length, rows.find((r) => r[5] === 'W1')!.slice(1, 5)]).toEqual([true, 1, 4, ['1층', '창', '밖의 공기', '동']]);
  const pages = toEnd(board.lay({ size: 2, wide: (s) => s.length }, { w: 120, h: Infinity }))!;
  const words = pages.flatMap((p) => p.signs!.flatMap((s) => s.texts.map((t) => t.text)));
  // 종이에 놓을 때는 파일의 단위(mm)다: 한 줄의 글이 한 점에 모이지 않는다
  const xs = pages[0]!.signs!.flatMap((s) => s.texts.map((t) => t.x));
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(10_000);
  expect(words).toEqual(expect.arrayContaining(['부위마다의 열관류율', '층과 방위마다의 넓이', '열이 새는 이음', '합계와 평균', '벽돌 90 + 단열재 100 + 콘크리트 200', '밖인지가 속성과 형상에서 다른 부재']));
  // 모형에 칠할 면: 벽의 색은 0.5까지의 청록이다
  const faces = painted(next, host)!.faces!;
  expect([faces.length, faces[0]!.color]).toEqual([next.rows.filter((r) => r.P.length).length, [0.2, 0.65, 0.6, 1]]);

  // 앞 판: 창이 없고 벽이 얇던 때
  const past = await measured({ ...STEPPED, items: STEPPED.items.map((x) => (x.holes ? { ...x, holes: x.holes.slice(1) } : x)) }, {}, { north: [1, 0] });
  const rev = { host: past.host, counted: past.counted, pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision;
  const got = (await compareTable('therm', host, counted, rev, o.index.lengthUnit, no))!;
  expect(got.changes.map((c) => [c.key, c.how.split(' · ').sort()])).toEqual([['부위마다의 열관류율', ['WT1 벽(밖의 공기): 153.9 m² → 150.9 m²', '더해진 것: W1 창(밖의 공기) 3 m²']]]);
  past.o.c.dispose();
  o.c.dispose();
});

it('외장벽과 구조벽을 따로 그려도 한 부위이고 사이는 공기층이다. 난방하지 않는 방과 가르는 벽은 그 방의 면에서 재고, 그 방의 바깥면은 뺀다. 담은 들지 않는다', async () => {
  const twin = (d0: number, d1: number, more: Partial<ThermItem>): ThermItem[] => [box(d0, d0, 8000 - 2 * d0, d1 - d0), box(d0, 6000 - d1, 8000 - 2 * d0, d1 - d0), box(d0, d1, d1 - d0, 6000 - 2 * d1), box(8000 - d1, d1, d1 - d0, 6000 - 2 * d1)].map((ring) => ({ cls: 'WALL', storey: 0, ring, h: 3000, ...more }));
  const items: ThermItem[] = [
    ...twin(0, 90, { material: '벽돌', type: '외장', outer: true }), ...twin(140, 340, { material: '콘크리트', type: '구조' }),
    { cls: 'WALL', storey: 0, ring: box(3340, 340, 160, 5320), h: 3000, material: '블록', type: '칸막이' }, { cls: 'WALL', storey: 0, ring: box(12000, 0, 150, 6000), h: 2000, material: '벽돌', type: '담' },
    deck('SLAB', 0, box(0, 0, 8000, 6000), -200), deck('ROOF', 0, box(0, 0, 8000, 6000), 3000),
    { cls: 'SPACE', storey: 0, ring: box(340, 340, 3000, 5320), h: 3000, name: '차고' }, { cls: 'SPACE', storey: 0, ring: box(3500, 340, 4160, 5320), h: 3000, name: '거실' },
  ];
  const { o, found, counted } = await measured({ storeys: [{ name: '1층', z: 0 }], items }, { gap: 0.18, lambda: { 벽돌: 0.6, 콘크리트: 2.3 } });
  const outer = found.kinds.find((k) => k.part === 'wall' && k.cold === 'air')!;
  expect([outer.name, outer.area.toFixed(2), outer.solved.u!.toFixed(6), found.kinds.filter((k) => k.part === 'wall').length]).toEqual([expect.stringMatching(/^WT\d \+ 공기층 50 \+ WT\d$/), '84.00', (1 / (0.09 / 0.6 + 0.18 + 0.2 / 2.3)).toFixed(6), 1]);
  counted.thermSet = { cool: '차고, garage' };
  const cool = (await counted.therms(no))!;
  // 차고는 3 × 5.32 m, 칸막이의 두께는 난방하는 쪽의 것이다: 앞뒤 벽은 8 − 3.34 m, 지붕과 바닥은 거기에 6 m
  const sum = (part: string, cold: string): number => Number(cool.kinds.filter((k) => k.part === part && k.cold === cold).reduce((s, k) => s + k.area, 0).toFixed(2));
  expect([sum('wall', 'cool'), sum('wall', 'air'), sum('roof', 'air'), sum('floor', 'ground'), cool.cooled]).toEqual([15.96, Number(((2 * 4.66 + 6) * 3).toFixed(2)), 27.96, 27.96, ['차고']]);
  // 차고의 바깥벽도 밖에 있는 벽이다: 속성이 밖이라고 해도 갈린 것이 아니다
  expect(cool.split).toEqual([]);
  // 화면 언어를 바꿔도 부위의 이름과 넣은 값의 열쇠는 같고, 보일 때만 옮긴다(125차). 앞 판들이 그 언어로 담은 열쇠도 읽는다
  registerCatalog('de', { 공기층: 'Luftschicht' });
  setScreenLanguage('de');
  try {
    const said = outer.name.replace('공기층', 'Luftschicht');
    const us = [];
    for (const key of [outer.key, said]) {
      counted.thermSet = { given: { [key]: 0.3 } };
      const now = (await counted.therms(no))!;
      us.push(now.kinds.find((k) => k.name === outer.name)?.solved.u, new ThermBoard(now, o.index.lengthUnit.toMetre).tables()[0]!.rows.some((r) => r[0] === said));
    }
    expect(us).toEqual([0.3, true, 0.3, true]);
  } finally {
    setScreenLanguage('ko');
  }
  o.c.dispose();
});

it('밖에 붙인 단열재를 따로 그린 것과 박공지붕과 지하층: 지붕의 넓이는 기울기로 나누고, 땅의 높이보다 낮은 벽은 땅에 닿는 것이다', async () => {
  const gable = (from: number): ThermItem => ({ cls: 'WALL', storey: 1, ring: [], side: { ring: [[0, 0], [8000, 0], [8000, 3000], [4000, 6000], [0, 3000]], from, to: from + T }, layers: LAYERS, type: '외벽' });
  const pitch = (eave: number, ridge: number): ThermItem => ({ cls: 'SLAB', pt: 'ROOF', storey: 1, ring: [], side: { ring: eave < ridge ? [[-400, 2700], [4000, 6000], [4000, 6250], [-400, 2950]] : [[4000, 6000], [8400, 2700], [8400, 2950], [4000, 6250]], from: -500, to: 6500 }, material: '콘크리트' });
  const items: ThermItem[] = [
    ...four(0, 8000, 6000), gable(0), gable(6000 - T), ...four(1, 8000, 6000).slice(2), pitch(0, 1), pitch(1, 0), deck('SLAB', 0, box(0, 0, 8000, 6000), -200), deck('SLAB', 1, box(0, 0, 8000, 6000), -200),
    { cls: 'COVERING', pt: 'CLADDING', storey: 0, ring: box(-100, -100, 8200, 100), h: 3000, material: '단열재' },
  ];
  const { o, found } = await measured({ storeys: [{ name: '지하', z: -3200 }, { name: '1층', z: 0 }], items }, { ground: -1.7 });
  const got = flat(found);
  const sum = (re: RegExp): number => Number(Object.entries(got).filter(([k]) => re.test(k)).reduce((s, [, v]) => s + v, 0).toFixed(2));
  // 지하의 벽 3 m 가운데 땅 밑은 1.5 m(−3.2 ~ −1.7). 앞쪽의 단열재 가운데 모서리 밖으로 나간 100 mm 둘은 뒤에 벽이 없어 두르는 면이 아니다
  expect([sum(/^1 wall ground 4 IfcCovering \+ WT1$/), sum(/^1 wall ground 0 WT1$/), sum(/^1 wall air 4 /), sum(/^2 wall air 4 WT1$/), sum(/^2 roof air /), sum(/^1 floor ground /), found.found.lost.length]).toEqual([12, 12, 12, 36, 60, 48, 0]);
  o.c.dispose();
});

it('45°보다 가파른 박공지붕: 처마가 벽 밖으로 나온 지붕의 윗면을 드러난 판의 옆면으로 또 세지 않는다(118차)', async () => {
  // 폭 4 m에 3.5 m를 오른다(60°). 처마 0.5 m
  const gable = (from: number): ThermItem => ({ cls: 'WALL', storey: 0, ring: [], side: { ring: [[0, 0], [4000, 0], [4000, 3000], [2000, 6500], [0, 3000]], from, to: from + T }, layers: LAYERS, type: '외벽' });
  const pitch = (way: 1 | -1, eave: number): ThermItem => ({ cls: 'SLAB', pt: 'ROOF', storey: 0, ring: [], side: { ring: ((l) => (way > 0 ? l : l.map(([x, z]) => [4000 - x, z] as const).reverse()))([[-eave, 3000 - eave * 1.75], [2000, 6500], [2000, 6900], [-eave, 3400 - eave * 1.75]] as const).map(([x, z]) => [x, z]), from: -500, to: 5500 }, material: '콘크리트' });
  const house = (eave: number): ThermHouse => ({ storeys: [{ name: '1층', z: 0 }], items: [gable(0), gable(5000 - T), ...four(0, 4000, 5000).slice(2), pitch(1, eave), pitch(-1, eave), deck('SLAB', 0, box(0, 0, 4000, 5000), -200)] });
  const { o, found } = await measured(house(500), {}, { turn: 45 });
  const roof = (t: ThermsFound): string => t.rows.reduce((s, r) => s + (r.kind.part === 'roof' ? r.area : 0), 0).toFixed(1);
  const edges = (t: ThermsFound): string => t.rows.reduce((s, r) => s + (r.kind.part === 'edge' && r.kind.cold === 'air' ? r.area : 0), 0).toFixed(2);
  expect([edges(found), found.seams, roof(found)]).toEqual(['0.00', [], (20 * Math.hypot(1, 1.75)).toFixed(1)]);
  o.c.dispose();
  // 처마가 없으면 곧게 자른 지붕의 끝(높이 0.4 m)은 정말 드러난 옆면이다
  const flush = await measured(house(0), {}, { turn: 45 });
  expect([edges(flush.found), flush.found.seams.map((s) => [s.seam, s.long.toFixed(1)]), roof(flush.found)]).toEqual([(2 * 5 * 0.4).toFixed(2), [['slab', '10.0']], (20 * Math.hypot(1, 1.75)).toFixed(1)]);
  flush.o.c.dispose();
});

it('끝만 밖에 드러난 안벽이 있어도, 같은 종류의 바깥벽의 켜를 안다(107차 — 벽의 끝을 먼저 보아 온 부위의 켜를 모른다고 했다)', async () => {
  const wall = (ring: ThermItem['ring'], more: Partial<ThermItem> = {}): ThermItem => ({ cls: 'WALL', storey: 0, ring, h: 2800, layers: [['콘크리트', 200]], type: '외벽', ...more });
  // 앞줄은 길이 7000, 뒷줄은 4000: 사이의 벽(단열재 100)은 오른쪽 3000이 바깥벽이다. 같은 종류의 칸막이는 남쪽 벽을 뚫고 나와 끝만 드러난다
  const items = [wall(box(2000, -200, 100, 3200), { layers: [['단열재', 100]], type: '사이벽' }), wall(box(-200, -200, 2200, 200)), wall(box(2100, -200, 5100, 200)), wall(box(-200, 0, 200, 6300)), wall(box(7000, 0, 200, 3000)), wall(box(0, 3000, 7200, 100), { layers: [['단열재', 100]], type: '사이벽' }), wall(box(4000, 3100, 200, 3200)), wall(box(-200, 6300, 4400, 200)), deck('SLAB', 0, box(-200, -200, 7400, 3300), -200)];
  const { found } = await measured({ storeys: [{ name: '1층', z: 0 }], stuffs: STUFFS, items });
  const own = found.kinds.find((k) => k.part === 'wall' && k.area < 10)!;
  // 바깥 면 3000과 두 벽의 끝 100씩
  expect([own.area.toFixed(2), own.solved.u?.toFixed(2)]).toEqual([(3.2 * 2.8).toFixed(2), '0.34']);
});
