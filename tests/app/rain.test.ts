/**
 * 물매와 고이는 자리(114차 — raingauge.ts · rainjobs.ts · rainsheet.ts · ifc/model/drains.ts): 면에서 물이 가는 데와 고이는 깊이와 부피가 손셈과 같은지, 파일에서 맨 위에 드러난 면과 막는 것과 건물의 안을 가리는지. 무작위 지붕과의 견줌은 README에 적었다. 창은 raindesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { LOSS_PEN } from '../../src/app/losssheet';
import { segsOf } from '../../src/app/planarea';
import { toEnd } from '../../src/app/plancut';
import { rainSetOf, type RainSet } from '../../src/app/rainbook';
import { rainFaces, rainsMade } from '../../src/app/raindlg';
import { gaugeRain, type RainFace, type RainFound, type RainSite } from '../../src/app/raingauge';
import type { RainsFound } from '../../src/app/rainjobs';
import type { RainBoard } from '../../src/app/rainsheet';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import { Visibility } from '../../src/app/visibility';
import { drainFacts } from '../../src/ifc/model/drains';
import { openIfc } from '../../src/ifc/parse';
import { opened, type Opened } from './modelcheck';
import { box, thermIfc, type ThermItem, type ThermOpts } from './thermhouse';

const no = (): boolean => false;
const rect = (x0: number, y0: number, x1: number, y1: number): number[] => segsOf([x0, y0, x1, y0, x1, y1, x0, y1]);
/** z = ax + by + c인 네모 */
const face = (at: [number, number, number, number], [a, b, c]: [number, number, number], more: Partial<RainFace> = {}): RainFace => ({ tag: 'd', plane: [a, b, c], segs: rect(...at), ...more });
/** 10 × 6을 두른 폭 0.2의 파라펫 */
const rim = (h: number): RainFace[] => ([[-0.2, -0.2, 10.2, 0], [-0.2, 6, 10.2, 6.2], [-0.2, 0, 0, 6], [10, 0, 10.2, 6]] as [number, number, number, number][]).map((q) => face(q, [0, 0, h], { block: true }));
const run = (faces: RainFace[], more: Partial<RainSite> = {}): RainFound => toEnd(gaugeRain({ faces, drains: [], indoors: [], gap: 0, ...more }))!;
/** 가는 데마다의 넓이(고였다가 가면 +)와 웅덩이 */
const told = ({ pieces, ponds }: RainFound): string[] => {
  const by = new Map<string, number>();
  for (const p of pieces) ((k) => by.set(k, (by.get(k) ?? 0) + p.area))(`${p.to}${p.pond === undefined ? '' : '+'}`);
  return [...[...by].map(([k, v]) => `${k} ${v.toFixed(2)}`).sort(), ...ponds.map((p) => `깊이 ${p.depth.toFixed(4)} 넓이 ${p.area.toFixed(2)} 부피 ${p.volume.toFixed(4)} → ${p.to}`)];
};
/** y = 3이 낮은 골 */
const VALLEY = [face([0, 0, 10, 3], [0, -0.02, 0.06]), face([0, 3, 10, 6], [0, 0.02, -0.06])];
const well = (x: number, y: number): number[] => rect(x - 0.1, y - 0.1, x + 0.1, y + 0.1);

describe('물이 가는 데', () => {
  it('수평인 골을 따라 가까운 드레인으로 가고, 파라펫의 윗면은 넓이에 넣지 않는다', () => {
    // 드레인 둘의 가운데(x = 4.5)에서 갈린다. 드레인의 자리 0.04씩은 뺀다
    expect(told(run([...VALLEY, ...rim(0.3)], { drains: [well(2, 3), well(7, 3)] }))).toEqual(['0 26.96', '1 32.96']);
    // 파라펫이 없으면 골의 두 끝도 나가는 데다: 0과 1.9의 가운데, 7.1과 10의 가운데에서 갈린다
    expect(told(run(VALLEY, { drains: [well(2, 3), well(7, 3)] }))).toEqual([`0 ${((4.5 - 0.95) * 6 - 0.04).toFixed(2)}`, `1 ${((8.55 - 4.5) * 6 - 0.04).toFixed(2)}`, `edge ${((0.95 + 1.45) * 6).toFixed(2)}`]);
  });
  it('드레인이 골에서 비켜 있으면 그 둘레의 높이까지 고였다가 넘어간다', () => {
    // 골에서 0.2 떨어진 둘레: 깊이 0.004, 폭 0.4 × 10의 세모 단면
    expect(told(run([...VALLEY, ...rim(0.3)], { drains: [well(5, 3.3)] }))).toEqual(['0 0.52', '0+ 59.44', '깊이 0.0040 넓이 4.00 부피 0.0080 → 0']);
  });
  it('드레인의 곁 3 cm에 낮은 점이 있으면 얕게 고인다. 그 사이의 작은 세모를 실 같은 띠로 보아 메우지 않는다', () => {
    // 4 × 4의 뒤집힌 뿔(깊이 0.1). 낮은 점에서 드레인의 둘레까지 0.03: 깊이 0.0015, 넓이 16 × 0.015²
    const sides = ([[0, 0, 4, 0, 0, -0.05, 0.1], [4, 0, 4, 4, 0.05, 0, -0.1], [4, 4, 0, 4, 0, 0.05, -0.1], [0, 4, 0, 0, -0.05, 0, 0.1]] as const).map(([x0, y0, x1, y1, a, b, c]): RainFace => ({ tag: 'd', plane: [a, b, c], segs: segsOf([x0, y0, x1, y1, 2, 2]) }));
    expect(told(run(sides, { drains: [well(2, 2.13)] })).at(-1)).toBe('깊이 0.0015 넓이 0.00 부피 0.0000 → 0');
    // 2.5 cm 곁이고 그 면이 둘로 나뉘어 있으면 사이의 세모가 더 작다. 곁의 면을 따라가게 하면 깊이가 0.0009가 되어 웅덩이를 말하지 않는다(132차)
    const halves = [...sides.slice(0, 2), ...[[4, 4, 1, 4], [1, 4, 0, 4]].map((l): RainFace => ({ ...sides[2]!, segs: segsOf([...l, 2, 2]) })), sides[3]!];
    expect(told(run(halves, { drains: [well(2, 2.125)] })).at(-1)).toBe('깊이 0.0013 넓이 0.00 부피 0.0000 → 0');
  });
  it('나갈 데가 없으면 파라펫의 윗면까지 차고, 낮은 쪽으로 넘친다. 이웃한 웅덩이가 그 전에 만나면 하나다', () => {
    expect(told(run([face([0, 0, 10, 6], [0, 0.02, 0]), ...rim(0.3)]))).toEqual(['edge+ 60.00', '깊이 0.3000 넓이 60.00 부피 14.4000 → edge']);
    // 가운데가 0.06 높은 용마루: 0.05면 두 웅덩이, 0.3이면 하나
    const ridge = [face([0, 0, 10, 3], [0, 0.02, 0]), face([0, 3, 10, 6], [0, -0.02, 0.12])];
    expect([0.05, 0.3].map((h) => run([...ridge, ...rim(h)]).ponds.map((p) => p.volume.toFixed(3)))).toEqual([['0.625', '0.625'], ['16.200']]);
  });
  it('턱에서 떨어지고, 턱을 거슬러 오르지 않으며, 받침을 돌아간다', () => {
    // 위의 판은 0.1 높고 남쪽으로, 아래 판은 북쪽(턱 쪽)으로 기울었다: 모두 턱의 밑에서 서쪽의 드레인으로
    expect(told(run([face([0, 0, 10, 3], [0, -0.02, 0.06]), face([0, 3, 10, 6], [0, 0.02, 0.1]), ...rim(0.6)], { drains: [well(0.1, 2.9)] }))).toEqual(['0 59.96']);
    // 남쪽 벽 밑의 드레인 둘(4와 6). 받침(4.4 ~ 5.2) 위쪽의 물은 받침의 가운데(4.8)에서 갈려 두 귀로 돌아 내려간다
    const holed = { ...face([0, 0, 10, 6], [0, 0.02, 0]), segs: [...rect(0, 0, 10, 6), ...segsOf([4.4, 2, 4.4, 3, 5.2, 3, 5.2, 2])] };
    const got = told(run([holed, face([4.4, 2, 5.2, 3], [0, 0, 1], { block: true }), ...rim(0.3)], { drains: [well(4, 0.1), well(6, 0.1)] }));
    // 4와 6의 가운데는 5: 5.0 ~ 5.2의 위쪽(3 × 0.2)은 동쪽으로, 4.8 ~ 5.0의 위쪽도 동쪽 귀로 돌아간다
    expect(got).toEqual([`0 ${(5 * 6 - 0.6 - 0.04 - 0.6).toFixed(2)}`, `1 ${(5 * 6 - 0.2 - 0.04 + 0.6).toFixed(2)}`]);
  });
  it('평평한 자리는 나가는 데가 하나일 때만 답하고, 여럿이면 지어내지 않는다', () => {
    const flat = face([0, 0, 10, 6], [0, 0, 0]);
    expect(told(run([flat, ...rim(0.3)], { drains: [well(5, 3)] }))).toEqual(['0 59.96']);
    const two = run([flat, ...rim(0.3)], { drains: [well(3, 3), well(7, 3)] });
    expect([told(two), two.pieces[0]!.among]).toEqual([['level 59.92'], [0, 1]]);
  });
  it('판 사이의 틈으로는 물이 빠지고, 넣은 폭까지는 메운 것으로 본다. 실처럼 드러난 밑의 판은 곁의 면으로 본다', () => {
    const slabs = [face([0, 0, 10, 3], [0, 0.02, 0]), face([0, 3.02, 10, 6], [0, 0.02, 0])];
    expect([told(run(slabs)), told(run(slabs, { gap: 0.03 }))]).toEqual([['edge 30.00', 'gap 29.80'], ['edge 59.80']]);
    // 1 mm 안의 틈은 그림의 오차다
    expect(told(run([slabs[0]!, face([0, 3.0009, 10, 6], [0, 0.02, 0])]))).toEqual(['edge 59.99']);
    // 기운 켜의 얇은 끝에서 폭 5 mm로 드러난 평평한 구조판
    expect(told(run([face([0, 0.005, 10, 6], [0, 0.02, 0]), face([0, 0, 10, 0.005], [0, 0, 0.0001]), ...rim(0.3)], { drains: [well(2, 0.1), well(8, 0.1)] }))).toEqual(['0 29.96', '1 29.96']);
  });
  it('수평인 골에서 갈리는 거리는 판의 경계와 메운 틈을 지나도 이어진다. 두 판이 1 mm 안에서 어긋나도 같다(114차 검토)', () => {
    // 벽 밑의 줄(y = 0)에서 드레인의 둘레 3.1과 8.9의 가운데는 6. 둘째 판이 0.5 mm 높다: 맞닿은 것과, 폭 10 mm인 틈을 메운 것
    const at = { drains: [well(3, 0.1), well(9, 0.1)], gap: 0.02 };
    const split = (x: number): string[] => told(run([face([0, 0, 5, 6], [0, 0.02, 0]), face([x, 0, 10, 6], [0, 0.02, 0.0005]), ...rim(0.3)], at));
    expect([split(5), split(5.01)]).toEqual([['0 35.96', '1 23.96'], ['0 35.90', '1 23.96']]);
  });
  it('건물의 안에 닿은 변은 벽이다', () => {
    // 동쪽으로 기울었는데 동쪽이 건물이다: 벽을 따라 남쪽으로 조금 기운 데로 간다
    expect(told(run([face([0, 0, 10, 6], [-0.02, 0.01, 1])], { indoors: rect(8, -1, 12, 7) }))).toEqual(['edge 48.00']);
  });
});

// ───────── 파일에서 ─────────
const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
interface Site {
  o: Opened;
  host: CutHost;
  counted: Counted;
  found: RainsFound;
}
async function siteOf(items: ThermItem[], set: RainSet = {}, opts: ThermOpts = {}): Promise<Site> {
  const o = await opened(thermIfc({ storeys: [{ name: '1층', z: 0 }, { name: '옥상', z: 3000 }], items }, opts));
  all.push(o);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  const counted = new Counted(host);
  counted.rainSet = set;
  return { o, host, counted, found: (await counted.rains(no))! };
}
const boardOf = ({ found, o }: Pick<Site, 'found' | 'o'>): RainBoard => ((m) => { if ('why' in m) throw new Error(m.why); return m.board; })(rainsMade(found, o.index));
const wall = (storey: number, ring: ThermItem['ring'], h: number, z = 0): ThermItem => ({ cls: 'WALL', storey, ring, h, z, layers: [['벽돌', 200]] });
const slab = (storey: number, ring: ThermItem['ring'], z: number): ThermItem => ({ cls: 'SLAB', storey, ring, z, h: 200, layers: [['콘크리트', 200]] });
const around = (storey: number, h: number): ThermItem[] => [box(-200, -200, 10400, 200), box(-200, 6000, 10400, 200), box(-200, 0, 200, 6000), box(10000, 0, 200, 6000)].map((r) => wall(storey, r, h));
const deck = box(-200, -200, 10400, 6400);
const drain = (x: number, y: number, more: Partial<ThermItem> = {}): ThermItem => ({ cls: 'WASTETERMINAL', storey: 1, ring: box(x - 100, y - 100, 200, 200), z: 0, h: 60, type: '루프 드레인', pt: 'ROOFDRAIN', ...more });
/**
 * 안쪽 10 × 6인 1층과, 평평한 구조판 위에 서쪽으로 2% 기운 켜와 높이 400의 파라펫. 파라펫은 「옥상」 층에 든 벽이라 층의 외곽선으로는 옥상이 건물의 안처럼 보인다.
 * 동남쪽에 2 × 2인 옥탑(제 지붕이 있다), 그 앞의 받침 1 × 1, 서쪽 벽 밑의 드레인 하나, 화장실의 트랩 하나
 */
const HOUSE: ThermItem[] = [
  ...around(0, 2800), slab(0, deck, -200), slab(0, deck, 2800), ...around(1, 400),
  { cls: 'COVERING', storey: 1, ring: [], side: { ring: [[0, 0], [10000, 0], [10000, 200], [0, 0]], from: 0, to: 6000 }, pt: 'ROOFING', type: '누름 콘크리트' },
  ...[box(7000, 0, 2000, 100), box(7000, 1900, 2000, 100), box(7000, 100, 100, 1800), box(8900, 100, 100, 1800)].map((r) => wall(1, r, 2600)), slab(1, box(7000, 0, 2000, 2000), 2600),
  { cls: 'COLUMN', storey: 1, ring: box(4000, 3000, 1000, 1000), h: 500 }, drain(100, 3000), { cls: 'WASTETERMINAL', storey: 0, ring: box(500, 500, 100, 100), z: 0, h: 100, type: '트랩', pt: 'WASTETRAP' },
];

describe('파일에서', () => {
  let own: Site;
  beforeAll(async () => {
    own = await siteOf(HOUSE, { least: 2.5, fall: 90 }, { turn: 20, at: [90_000, 40_000, 7000] });
  });
  it('구조판이 아니라 그 위의 기운 켜를 보고, 파라펫으로 둘러싼 옥상을 안으로 보지 않는다. 옥탑의 자리는 빼고 그 지붕은 따로다', () => {
    const { roofs, stray } = own.found;
    // 60 − 옥탑 4 − 받침 1 − 드레인 0.04. 옥탑의 지붕 4는 평평하고 가장자리로 떨어진다
    expect([stray, roofs.map((r) => [r.floor!.name, r.catches.map((c) => `${typeof c.to === 'number' ? r.drains[c.to]!.name : c.to} ${c.area.toFixed(2)} ${(c.gentle * 100).toFixed(2)}`), r.found.ponds.length])]).toEqual([0, [['옥상', ['루프 드레인 54.96 2.00'], 0], ['옥상', ['edge 4.00 0.00'], 0]]]);
  });
  it('표와 평면과 CSV와 3D의 칠이 같은 것을 말한다', () => {
    const board = boardOf(own);
    const [first, slopes, planes] = board.tables();
    // 54.96 m² × 90 mm/h ÷ 3600. 서쪽은 모형의 −X: 20° 돌렸어도 여덟 쪽으로는 왼쪽
    expect([first!.rows.map((r) => r.join(' ')), slopes!.rows.map((r) => r[5]), planes!.rows.map((r) => r.slice(1, 5).join(' '))]).toEqual([['RF1 D1 54.96   2 1.37 루프 드레인', 'RF2  4   0 0.1 가장자리'], ['54.96', '4'], ['2 1:50 왼쪽 54.96', '0 - 평평함 4']]);
    const [page] = toEnd(board.lay(LOSS_PEN, { w: board.width(LOSS_PEN), h: Infinity }))!;
    const texts = page!.signs!.flatMap((s) => s.texts.map((t) => t.text));
    expect(['RF1 · 옥상', 'D1 54.96 m²', '2 %', '평평함', '물이 흐르는 쪽과 물매', '물이 한 데로 가는 자리', '넣은 물매보다 덜 기운 면'].filter((t) => !texts.includes(t))).toEqual([]);
    const csv = board.csv();
    const row = csv.find((r) => r[4] === 'D1')!;
    const at = (name: string): number => row[csv[0]!.indexOf(name)] as number;
    const turn = (20 * Math.PI) / 180;
    expect([csv.every((r) => r.length === csv[0]!.length), Math.round(at('X (mm)')), Math.round(at('Y (mm)')), at('모이는 물 (L/s)')]).toEqual([true, Math.round(90_000 + 100 * Math.cos(turn) - 3000 * Math.sin(turn)), Math.round(40_000 + 100 * Math.sin(turn) + 3000 * Math.cos(turn)), 1.374]);
    // 칠의 넓이도 같다(둘 다 덜 기운 주황)
    const area = rainFaces(board).reduce((s, { P }) => s + Array.from({ length: P.length / 9 }, (_, i) => Math.abs((P[i * 9 + 3]! - P[i * 9]!) * (P[i * 9 + 7]! - P[i * 9 + 1]!) - (P[i * 9 + 4]! - P[i * 9 + 1]!) * (P[i * 9 + 6]! - P[i * 9]!)) / 2).reduce((a, b) => a + b, 0), 0);
    expect(area.toFixed(1)).toBe('59.0');
  });
  it('비의 세기만 바뀌면 다시 재지 않고, 값은 틀에 담긴다. 꼴이 아닌 값은 버린다', async () => {
    own.counted.rainSet = { fall: 180 };
    const next = (await own.counted.rains(no))!;
    expect([next.roofs === own.found.roofs, next.set]).toEqual([true, { fall: 180 }]);
    expect(rainSetOf({ least: -1, gap: 0.03, fall: 'x', rooms: ' 주차장 ' })).toEqual({ gap: 0.03, rooms: '주차장' });
    expect(formOf({ name: '틀', plans: [], sides: [], cuts: [], tables: ['rains'], ticks: [], rain: { least: 1 } })).toMatchObject({ tables: ['rains'], rain: { least: 1 } });
  });
  it('앞 판과 견주면 드레인을 뺀 지붕에서 고이는 깊이와 가는 데가 달라졌다고 적는다', async () => {
    const was = await siteOf(HOUSE.filter((x) => x.pt !== 'ROOFDRAIN'));
    own.counted.rainSet = {};
    const got = (await compareTable('rains', own.host, own.counted, { counted: was.counted, host: was.host, pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision, own.o.index.lengthUnit, no))!;
    // 드레인이 없으면 파라펫의 윗면(0.4)까지 찬다: 55 × 0.4에서 켜의 부피 0.02 × (50 × 6 − 옥탑의 16 × 2 − 받침의 4.5)를 뺀 것
    expect(got.changes[0]!.how.split(' · ').map((s) => s.trim())).toEqual(['옥상', 'RF1: 55 m² → 54.96 m²', '옥상', 'RF1 고이는 자리: 1 (깊이 400, 16.73 m³) → -', '더해진 것: 옥상', 'RF1 D1 루프 드레인 (54.96 m²)', '빠진 것: 옥상', 'RF1 가장자리 (55 m²)']);
  });
});

it('위가 덮인 데는 벽이 없는 층과 이름을 넣은 방에서만 본다. 처마 밑은 물이 지나는 데로 본다', async () => {
  const room: ThermItem = { cls: 'SPACE', storey: 0, name: '주차장', ring: box(0, 0, 10000, 6000), h: 2800 };
  const found = async (items: ThermItem[], set: RainSet = {}): Promise<string[]> => (await siteOf(items, set)).found.roofs.map((r) => r.catches.map((c) => `${c.to} ${c.area.toFixed(2)} ${c.covered.toFixed(2)}`).join());
  const garage = [...around(0, 2800), slab(0, deck, -200), slab(0, deck, 2800), room];
  expect([await found(garage), await found(garage, { rooms: '주차' })]).toEqual([['edge 66.56 0.00'], ['none 60.00 60.00', 'edge 66.56 0.00']]);
  // 2층이 서쪽 절반이고 그 지붕이 테라스 위로 1 m 나와 있다
  const upper = [box(-200, -200, 5400, 200), box(-200, 6000, 5400, 200), box(-200, 0, 200, 6000), box(5000, 0, 200, 6000)].map((r) => wall(1, r, 2800));
  expect(await found([...around(0, 2800), slab(0, deck, -200), slab(0, deck, 2800), ...upper, slab(1, box(-200, -200, 6400, 6400), 2800)])).toEqual(['edge 32.00 6.40', 'edge 40.96 0.00']);
});

it('메운 틈의 양쪽에 드레인이 있는 수평인 골: 돌린 피트 파일을 먼 자리에 놓아도 가운데에서 갈린다(114차 검토)', async () => {
  // 골은 x = 5000, 판 둘의 사이는 y 5200 ~ 5210. 드레인의 둘레 2400과 9300의 가운데는 5850: 전에는 틈에서 다시 세어 7255였다
  const half = (from: number, to: number): ThermItem[] => [{ cls: 'SLAB', storey: 0, ring: box(-200, from, 10200, to - from), z: 2800, h: 200 }, { cls: 'COVERING', storey: 0, ring: [], side: { ring: [[-200, 3000], [10000, 3000], [10000, 3125], [5000, 3050], [-200, 3128]], from, to }, pt: 'ROOFING' }];
  const { found } = await siteOf([...half(-200, 5200), ...half(5210, 10200), drain(5000, 2300, { storey: 0, z: 2990 }), drain(5000, 9400, { storey: 0, z: 2990 })], { gap: 0.035 }, { turn: 17, unit: 'ft', at: [350_000, 120_000, 0] });
  const [roof] = found.roofs;
  // 골의 두 끝(-200, 10200)은 가장자리다: 1000과 9850에서 갈린다. 폭 10.2에서 틈과 드레인을 뺀 것
  expect(roof!.catches.map((c) => `${typeof c.to === 'number' ? Math.round(roof!.drains[c.to]!.at[1]) > 5 : c.to} ${c.area.toFixed(2)}`).sort()).toEqual([`edge ${(1.55 * 10.2).toFixed(2)}`, `false ${(4.84 * 10.2 - 0.04).toFixed(2)}`, `true ${(4 * 10.2 - 0.04).toFixed(2)}`]);
});

it('0.6 mm 벌어지고 0.5 mm 어긋난 두 판의 골도 이어진 것이라, 갈리는 데를 이음에서 재지 않는다(131차)', async () => {
  // 골은 x = 2000, 둘째 판은 y 13300.6부터 0.5 mm 높다. 메운 면이 83 %로 가팔라, 전에는 거기를 나가는 데로 보고 8700과 이음의 가운데인 11000에서 갈랐다
  const z = (x: number): number => 3050 + 0.01 * Math.abs(x - 2000);
  const half = (from: number, to: number, up: number): ThermItem[] => [{ cls: 'SLAB', storey: 0, ring: box(-200, from, 11_100, to - from), z: 2800, h: 200 + up }, { cls: 'COVERING', storey: 0, ring: [], side: { ring: [[-200, 3000 + up], [10_900, 3000 + up], [10_900, z(10_900) + up], [2000, 3050 + up], [-200, z(-200) + up]], from, to }, pt: 'ROOFING' }];
  const { found } = await siteOf([...half(-200, 13_300, 0), ...half(13_300.6, 20_200, 0.5), drain(2000, 8600, { storey: 0, z: 2990 }), drain(2000, 14_000, { storey: 0, z: 2990 })], { gap: 0.035 }, { turn: 33, unit: 'ft', at: [350_000, 120_000, 0] });
  // 가장자리 -200과 20200, 드레인의 둘레 8500 ~ 8700과 13900 ~ 14100: 4150 · 11300 · 17150에서 갈린다. 폭 11.1에서 드레인을 뺀 것
  expect(found.roofs[0]!.catches.map((c) => `${typeof c.to === 'number' ? 'D' : c.to} ${c.area.toFixed(1)}`).sort()).toEqual([`D ${(5.85 * 11.1 - 0.05).toFixed(1)}`, `D ${(7.15 * 11.1 - 0.04).toFixed(1)}`, `edge ${((4.35 + 3.05) * 11.1).toFixed(1)}`]);
});

it('가파르거나 폭이 좁아 높이가 큰 지붕의 켜도 지붕이고, 벽의 단열재는 아니다(114차 검토)', async () => {
  // 물매 50 %인 두께 100의 켜(10 × 6 m, 높이 5.1 m). 켜를 버리면 평평한 구조판만 남아 물매가 0이다. 전에는 단열과 방수로 적은 것과 갈래를 적지 않은 것이 버려졌다
  const steep = (pt: string): ThermItem => ({ cls: 'COVERING', storey: 0, ring: [], side: { ring: [[0, 3000], [10000, 8000], [10000, 8100], [0, 3100]], from: 0, to: 6000 }, pt });
  const lagging: ThermItem = { cls: 'COVERING', storey: 0, ring: box(-300, -200, 100, 6400), z: 0, h: 2700, pt: 'INSULATION' };
  const got: unknown[] = [];
  for (const pt of ['ROOFING', 'INSULATION', 'MEMBRANE', 'FLOORING', 'NOTDEFINED']) {
    const { found } = await siteOf([...around(0, 2800), slab(0, box(-200, -200, 10400, 6400), 2800), ...around(0, 6000).map((w) => ({ ...w, z: 3000 })), steep(pt), lagging, drain(100, 3000, { storey: 0, z: 3100 }), drain(9900, 3000, { storey: 0, z: 8000 })]);
    got.push([pt, ...found.roofs.map((r) => r.catches.filter((c) => c.area > 0).map((c) => `${typeof c.to === 'number' ? Math.round(r.drains[c.to]!.at[0]) : c.to} ${c.area.toFixed(2)} ${c.gentle.toFixed(3)}`).join())]);
  }
  expect(got).toEqual(['ROOFING', 'INSULATION', 'MEMBRANE', 'FLOORING', 'NOTDEFINED'].map((pt) => [pt, '0 59.92 0.500']));
});

it('판에 낸 구멍 속의 드레인은 구멍의 둘레에서 받고, 구멍만 있으면 가장자리다', async () => {
  const roof: ThermItem = { ...slab(0, deck, 2800), holes: [{ cls: 'NONE', ring: box(4850, 2850, 300, 300), z: 2700, h: 600 }] };
  const items = [...around(0, 2800), roof, ...around(1, 400)];
  const say = async (list: ThermItem[]): Promise<string[]> => (await siteOf(list)).found.roofs.map((r) => r.catches.map((c) => `${c.to} ${c.area.toFixed(2)}`).join());
  expect([await say([...items, drain(5000, 3000, { z: -150 })]), await say(items)]).toEqual([['0 59.91'], ['edge 59.91']]);
});

it('물을 받는 것: 루프 드레인과 바닥 배수구는 클래스로, 다른 클래스는 이름으로 알아보고 그렇다고 한다. 기구의 트랩과 관은 아니다', async () => {
  const at = (cls: ThermItem['cls'], type: string, pt?: string): ThermItem => ({ cls, storey: 0, ring: box(0, 0, 100, 100), h: 100, type, name: type, ...(pt ? { pt } : {}) });
  const text = thermIfc({ storeys: [{ name: '1층', z: 0 }], items: [at('WASTETERMINAL', 'RD', 'ROOFDRAIN'), at('WASTETERMINAL', '종류 없음'), at('WASTETERMINAL', '트랩', 'WASTETRAP'), at('BUILDINGELEMENTPROXY', 'Roof Drain 100'), at('BUILDINGELEMENTPROXY', '받침'), at('PIPESEGMENT', '드레인 배관')] });
  const { store } = await openIfc(new TextEncoder().encode(text), {});
  expect(drainFacts(store).map(({ name, guess }) => `${name}${guess ? ' ?' : ''}`)).toEqual(['RD', '종류 없음', 'Roof Drain 100 ?']);
});

it('적힌 물매(PitchAngle)가 판의 윗면과 다르면 말한다: 형식에 적었거나 도로 적은 파일도. 위의 켜와는 견주지 않는다(115차)', async () => {
  const side = (from: number, top: [number, number][]): ThermItem['side'] => ({ ring: [[0, 2700], [6000, 2700], ...top], from, to: from + 4000 });
  const items: ThermItem[] = [
    // 2 %로 그리고 그 각을 도의 첫째 자리까지 적은 것, 평평하게 그리고 2 %로 적은 것(위의 켜만 기울었다), 두 쪽 가운데 하나만 맞는 것, 지붕이 아닌 판의 0
    { cls: 'SLAB', storey: 0, ring: [], side: side(0, [[6000, 3120], [0, 3000]])!, name: '맞음', pt: 'ROOF', pitch: 1.1 },
    { cls: 'SLAB', storey: 0, ring: box(0, 5000, 6000, 4000), z: 2800, h: 200, name: '평평함', pt: 'ROOF', pitch: 1.1458, typed: true }, { cls: 'COVERING', storey: 0, ring: [], side: { ring: [[0, 3000], [6000, 3000], [6000, 3120]], from: 5000, to: 9000 }, pt: 'ROOFING' },
    { cls: 'SLAB', storey: 0, ring: [], side: side(10_000, [[6000, 3000], [4000, 3200], [0, 3000]])!, name: '두 쪽', pt: 'ROOF', pitch: (Math.atan(0.05) * 180) / Math.PI },
    { cls: 'SLAB', storey: 0, ring: [], side: side(15_000, [[6000, 3120], [0, 3000]])!, name: '바닥', pitch: 0 },
  ];
  const own = await siteOf(items, {}, { deg: true, turn: 30 });
  expect([own.found.told, own.found.tilts.map((t) => `${t.name} ${t.off.toFixed(1)}`).sort()]).toEqual([3, ['두 쪽 8.0', '평평함 24.0']]);
  const board = boardOf(own);
  const rows = board.tables().find((t) => t.mark === '적힌 물매와 그린 것이 다른 판')!.rows.map((r) => [r[1], ...r.slice(3)].join('|')).sort();
  expect(rows).toEqual(['두 쪽|5|2.86|5 ~ 10|2.86 ~ 5.71|8', '평평함|2|1.15|0|0|24']);
  expect([board.notes().filter((n) => n.startsWith('물매(PitchAngle)')).length, board.csv().filter((r) => r[0] === '적힌 물매와 그린 것이 다른 판').map((r) => [r[5], r[7], r.length === board.csv()[0]!.length]).sort()]).toEqual([1, [['두 쪽', 8, true], ['평평함', 24, true]]]);
});
