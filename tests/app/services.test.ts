/**
 * 설비 물량표(94차 — servicejobs.ts · servicesheet.ts · rungauge.ts · bill.ts · src/ifc/model/services.ts). IFC는 두 점을 이은 관들의 표(plant.ts, mm)에서 짓고 형상은 진짜 모델 워커가 잰다.
 * 답은 그 표에서 손으로 셈한 것이다: 길이는 두 점의 거리(또는 꺾인 선의 합), 겉넓이는 바깥 둘레 × 길이
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { billDiff } from '../../src/app/tablediff';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { DrawFiles, type Draft } from '../../src/app/drawfiles';
import { BOARD_PEN } from '../../src/app/joinerysheet';
import { toEnd } from '../../src/app/plancut';
import { faceOf } from '../../src/app/rungauge';
import type { ServicesFound } from '../../src/app/servicejobs';
import { servicesMade } from '../../src/app/servicedlg';
import type { ServiceBoard } from '../../src/app/servicesheet';
import { Visibility } from '../../src/app/visibility';
import { opened, type Opened } from './modelcheck';
import { plantIfc, type Item, type P3, type PlantOpts } from './plant';

/** y의 자리에서 x를 따라 a에서 b까지 */
const at = (y: number, a: number, b: number): { path: P3[] } => ({ path: [[a, y, 2500], [b, y, 2500]] });
const DUCT = 'DUCTSEGMENT';
const FIT = 'PIPEFITTING';
const PLANT: Item[] = [
  // 티 하나로 갈라지는 급수관: 앞은 포트로, 가지는 닿아서 안다. 호칭 100인데 바깥은 114.3이다
  { ...at(0, 0, 3000), sec: { d: 114.3 }, stuff: '강관', systems: ['급수'], ports: ['', 'a'], props: { NominalDiameter: 100 }, quantities: { Length: 3000 } },
  { cls: FIT, pre: 'JUNCTION', stuff: '강관', systems: ['급수'], ports: ['a', 'b', ''], pieces: [[[3000, 0, 2500], [3200, 0, 2500], { d: 114.3 }], [[3100, 0, 2500], [3100, 120, 2500], { d: 60.3 }]] },
  { ...at(0, 3200, 5200), sec: { d: 114.3 }, stuff: '강관', systems: ['급수', '온수'], ports: ['b', ''], props: { NominalDiameter: 100 }, quantities: { Length: 2600 } },
  { path: [[3100, 120, 2500], [3100, 1120, 2500]], sec: { d: 60.3, t: 3 }, stuff: '강관', systems: [''], ports: ['', ''] },
  // 가지에 관이 없는 티, 게이트 밸브
  { cls: FIT, pre: 'JUNCTION', stuff: '강관', systems: ['급수'], pieces: [[[5200, 0, 2500], [5400, 0, 2500], { d: 114.3 }], [[5300, 0, 2500], [5300, 120, 2500], { d: 60.3 }]] },
  { cls: 'VALVE', pre: 'GATE', type: '게이트', box: [[-150, -60, 2440], [150, 120, 120]] },
  // 속이 빈 보온과 속이 찬 보온. 이음쇠의 크기가 되지 않는다
  { cls: 'COVERING', pre: 'INSULATION', covers: 0, ...at(0, 0, 3000), sec: { d: 164.3, t: 25 }, stuff: '유리솜' },
  { cls: 'COVERING', pre: 'INSULATION', covers: 2, ...at(0, 3200, 5200), sec: { d: 164.3 }, stuff: '유리솜' },
  // 이음쇠 사이의 50 mm 토막, 600×250과 500×300 사이의 리듀서 둘(닿은 관의 차례가 다르다)
  { cls: DUCT, ...at(5000, 0, 50), sec: { w: 600, h: 250 }, stuff: '강판', systems: ['SA'] },
  { cls: 'DUCTFITTING', pre: 'TRANSITION', systems: ['SA'], pieces: [[[50, 5000, 2500], [250, 5000, 2500], { w: 600, h: 250 }], [[250, 5000, 2500], [450, 5000, 2500], { w: 500, h: 300 }]] },
  { cls: DUCT, ...at(5000, 450, 3000), sec: { w: 500, h: 300 }, by: 'faces', stuff: '강판', systems: ['SA'] },
  { cls: 'DUCTFITTING', pre: 'TRANSITION', systems: ['SA'], pieces: [[[3000, 5000, 2500], [3200, 5000, 2500], { w: 500, h: 300 }], [[3200, 5000, 2500], [3400, 5000, 2500], { w: 600, h: 250 }]] },
  { cls: DUCT, ...at(5000, 3400, 6400), sec: { w: 600, h: 250 }, by: 'faces', skew: [1, 0], stuff: '강판', systems: ['SA'] },
  // 굽은 플렉시블 · 가늘어지는 것 · 굽은 네모 · 타원 · 두께가 없는 면(뚜껑 없음) · 여덟 각
  { cls: DUCT, pre: 'FLEXIBLESEGMENT', ...at(8000, 0, 1000), sec: { d: 200 }, bend: [1000, 90], stuff: '알루미늄' },
  { cls: DUCT, ...at(11000, 0, 2000), sec: { w: 600, h: 300 }, to: { w: 400, h: 300 }, by: 'faces', stuff: '얇아짐' },
  { cls: DUCT, ...at(13000, 0, 1000), sec: { w: 400, h: 200 }, bend: [1500, 45], stuff: '굽음' },
  { cls: DUCT, ...at(17000, 0, 3000), sec: { w: 600, h: 200, oval: true }, by: 'sheet', sides: 32, stuff: '타원' },
  { ...at(18000, 0, 2000), sec: { d: 100 }, by: 'faces', sides: 8, skew: [1, -1], type: 'PVC형' },
  // 되돌아오는 전선관, 트레이, 어느 쪽이 길이인지 모르는 상자
  { cls: 'CABLECARRIERSEGMENT', pre: 'CONDUITSEGMENT', path: [[0, 19000, 0], [2000, 19000, 0], [2000, 19300, 0], [0, 19300, 0], [0, 19300, 1500]], sec: { d: 25 }, by: 'disk', stuff: 'PVC' },
  { cls: 'CABLECARRIERSEGMENT', pre: 'CABLETRAYSEGMENT', ...at(20000, 0, 3000), sec: { w: 300, h: 100, t: 2, tray: true }, stuff: '강판' },
  { cls: DUCT, ...at(21000, 0, 600), sec: { w: 500, h: 400 }, by: 'faces', stuff: '상자' },
  // 두 번 적은 관(거꾸로), 상자가 같은 X자의 두 관, 층을 지나는 입상관
  { ...at(22000, 0, 1000), sec: { d: 50 }, stuff: '동관' },
  { ...at(22000, 1000, 0), sec: { d: 50 }, stuff: '동관' },
  { path: [[0, 23000, 0], [3000, 27000, 0]], sec: { d: 50 }, stuff: '동관', storey: 1 },
  { path: [[0, 27000, 0], [3000, 23000, 0]], sec: { d: 50 }, stuff: '동관', storey: 1 },
  { path: [[0, 28000, 0], [0, 28000, 9000]], sec: { d: 50 }, stuff: '동관' },
  // 공조기 속의 팬은 세지 않고, 묶음 아래의 관은 센다. 형상이 없는 관과 밸브
  { cls: 'UNITARYEQUIPMENT', pre: 'AIRHANDLER', box: [[9000, 0, 0], [2000, 1000, 1000]] },
  { cls: 'FAN', within: 26, box: [[9100, 100, 100], [500, 500, 500]] },
  { cls: 'ELEMENTASSEMBLY', systems: ['배수'] },
  { ...at(29000, 0, 1000), sec: { d: 50 }, stuff: '동관', within: 28 },
  { stuff: '축만' },
];
const STOREYS = [{ name: '1층', z: 0 }, { name: '2층', z: 3000 }];
/** 품목마다 [이름, 양…, | 비고] */
const WANT = [
  'PVC형 · Ø100 길이 2 겉넓이 0.62832',
  '강관 · Ø60.3 길이 1 겉넓이 0.18944',
  '강관 · Ø114.3, 호칭 100 길이 5 겉넓이 1.79547 | 파일의 값이 형상과 다른 것 1개 · 파일에 적힌 길이의 합 5.6 m(2개)',
  '동관 · Ø50 길이 21 겉넓이 3.29868',
  '축만 | 길이: 재지 못한 것 1개(계통 없음) · 겉넓이: 재지 못한 것 1개(계통 없음) · 까닭: 형상이 없음',
  '강판 · 500×300 길이 2.55 겉넓이 4.08',
  '강판 · 600×250 길이 3.05 겉넓이 5.185',
  // 1.5 m × 45° = 1.1781을 원호를 나눈 만큼(0.04%까지) 짧게
  '굽음 · 400×200 길이 1.1776 겉넓이 1.4131',
  '상자 | 길이: 재지 못한 것 1개(계통 없음) · 겉넓이: 재지 못한 것 1개(계통 없음) · 까닭: 어느 쪽이 길이인지 알 수 없음',
  // 1 m × 90° = 1.5708
  '알루미늄 · 플렉시블 · Ø200 길이 1.5702 겉넓이 0.98657',
  '얇아짐 · 600×300 → 400×300 길이 2 | 겉넓이: 재지 못한 것 1개(계통 없음) · 까닭: 단면이 길이를 따라 달라짐',
  // 둘레 2 × 0.4 + π × 0.2 = 1.4283을 반원마다 열여섯으로 나눈 것
  '타원 · 600×200 타원형 길이 3 겉넓이 4.2819',
  'PVC · 전선관 · Ø25 길이 5.8 겉넓이 0.45553',
  '강판 · 케이블 트레이 · 300×100 길이 3',
  '유리솜 · 두께 25 · Ø114.3 길이 5 겉넓이 2.5808',
  '덕트 · 리듀서 · 600×250 × 500×300 개수 2',
  '배관 · 티(갈래) · Ø114.3 · 강관 개수 1 | 크기를 모르는 입구가 있는 것 1개',
  '배관 · 티(갈래) · Ø114.3 × Ø60.3 · 강관 개수 1',
  'IfcUnitaryEquipment · AIRHANDLER 개수 1',
  'IfcValve · GATE · 게이트 · Ø114.3 개수 1',
];
const say = (board: ServiceBoard): string[] => board.rows.map((r) => ((l) => ((n) => `${[board.nameOf(r), ...l].join(' ')}${n ? ` | ${n}` : ''}`)(board.csv().find((c) => c[1] === board.nameOf(r) && c[12])?.[12] ?? ''))(r.lines.map((l) => `${board.kindOf(l.measure).replace(/ \(.*/, '')} ${l.total}`)));
const hostOf = (o: Opened): CutHost => ({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c });
const book = (prices: [string, { by: 'length' | 'count'; price: number; waste: number }][] = [], floors = false) => ({ prices: new Map(prices), floors });
const boardOf = (found: ServicesFound, o: Opened, more = book()): ServiceBoard => (servicesMade(found, o.index.lengthUnit, undefined, more) as { board: ServiceBoard }).board;
const all: Opened[] = [];
const open = async (items: readonly Item[], opts: PlantOpts = {}): Promise<Opened> => ((o) => (all.push(o), o))(await opened(plantIfc(items, { storeys: STOREYS, ...opts })));
let o: Opened;
let found: ServicesFound;
beforeAll(async () => {
  o = await open(PLANT);
  found = (await new Counted(hostOf(o)).services(() => false))!;
});
afterAll(() => all.forEach((x) => x.c.dispose()));

it('크기마다의 길이와 겉넓이와 수가 손셈과 같다. 재지 못한 것은 까닭 없이 비우지 않고, 짐작하지 않는다', () => {
  expect(say(boardOf(found, o))).toEqual(WANT);
  // 두 번 적은 관 하나, 포트가 적힌 관 셋 가운데 어디에도 이어지지 않은 것 하나, 면으로 적은 상자는 긴 쪽을 봤다
  expect([found.twins, found.ported, found.lone, found.guessed]).toEqual([1, 4, 1, 1]);
  const made = servicesMade(found, o.index.lengthUnit, undefined, book()) as { count: string; notes: readonly string[] };
  expect([made.count, made.notes]).toEqual(['설비 28개를 품목 20가지로 적습니다.', [
    '계통이 적히지 않은 것은 15개입니다. 「계통 없음」으로 적었습니다.',
    '포트가 적혀 있는데 아무것과도 이어지지 않은 것은 1개입니다.',
    '1개는 파일에 적힌 길이나 치수가 형상과 다릅니다. 이 표는 형상에서 잰 값입니다. 비고에 적었습니다.',
    '품목 3가지에는 길이나 겉넓이를 재지 못한 것이 있습니다. 비고에 계통과 수를 적었습니다.',
    '이음쇠 1개는 닿은 관이 없는 입구가 있어 크기를 다 적지 못했습니다.',
    '다른 것과 같은 자리에 두 번 적힌 요소 1개는 한 번만 셌습니다.',
  ]]);
});

it('계통과 층으로 나눈 것을 더하면 품목의 양이다. 계통 둘에 든 관은 그 둘의 이름으로 한 번만 센다', () => {
  const rows = boardOf(found, o).csv();
  const [head] = rows;
  const of = (kind: string, name: string, ...cols: string[]): unknown[][] => rows.filter((r) => r[0] === kind && r[1] === name && r[2] === '길이').map((r) => cols.map((c) => r[head!.indexOf(c)]));
  expect([of('배관', '강관 · Ø114.3, 호칭 100', '계통마다'), of('배관', '강관 · Ø60.3', '계통마다')]).toEqual([[['급수: 3 + 급수 / 온수: 2']], [['이름 없는 계통: 1']]]);
  expect([of('층마다', '동관 · Ø50', '층', '양'), of('계통마다', '동관 · Ø50', '계통', '층', '양')]).toEqual([[['1층', 11], ['2층', 10]], [['계통 없음', '1층', 10], ['계통 없음', '2층', 10], ['배수', '1층', 1]]]);
  expect(rows.find((r) => r[1] === '유리솜 · 두께 25 · Ø114.3')!.slice(-6)).toEqual(['유리솜', 'Ø164.3', '', '25', 'IfcCovering', '']);
});

it('이음쇠끼리 맞댄 입구는 형상에서 재되 소켓의 바깥을 관의 크기로 적지 않고, 호칭이 일부에만 적힌 같은 관은 한 줄이다(95차)', async () => {
  const pipe = (y: number, a: number, b: number, d: number, more: Partial<Item> = {}): Item => ({ ...at(y, a, b), sec: { d }, stuff: 'S', systems: ['급수'], ...more });
  /** x를 따라 놓은 이음쇠: [처음, 가운데, 끝]과 앞뒤의 지름 */
  const fit = (pre: string, y: number, [a, m, b]: P3, d: number, e = d): Item => ({ cls: FIT, pre, stuff: 'S', systems: ['급수'], pieces: [[[a, y, 2500], [m, y, 2500], { d }], [[m, y, 2500], [b, y, 2500], { d: e }]] });
  const nominal = { props: { NominalDiameter: 50 } };
  const joined = await open([
    // 114.3에서 60.3으로 줄였다가 엘보 둘을 지나 다시 늘림: 60.3의 관은 없다
    pipe(0, 0, 1000, 114.3), fit('TRANSITION', 0, [1000, 1100, 1200], 114.3, 60.3), fit('BEND', 0, [1200, 1300, 1400], 60.3), fit('BEND', 0, [1400, 1500, 1600], 60.3), fit('TRANSITION', 0, [1600, 1700, 1800], 60.3, 114.3), pipe(0, 1800, 3000, 114.3),
    // 소켓(바깥 58)인 엘보 둘은 관(48.3)의 크기로, 작은 쪽의 관이 없는 소켓 리듀서는 모르는 것으로
    pipe(1000, 0, 1000, 48.3), fit('BEND', 1000, [980, 1100, 1200], 58), fit('BEND', 1000, [1200, 1300, 1420], 58), pipe(1000, 1400, 2000, 48.3),
    pipe(2000, 0, 1000, 48.3), fit('TRANSITION', 2000, [980, 1100, 1200], 58, 32), fit('BEND', 2000, [1200, 1300, 1400], 32),
    // 같은 계통의 하나는 호칭이 없고, 다른 계통의 것과 호칭이 둘로 갈린 것은 따로 둔다
    pipe(3000, 0, 1000, 60.5, nominal), pipe(3500, 0, 1000, 60.5), pipe(4000, 0, 1000, 60.5, { systems: ['배수'] }),
    pipe(5000, 0, 1000, 76.3, nominal), pipe(5500, 0, 1000, 76.3, { props: { NominalDiameter: 65 } }), pipe(6000, 0, 1000, 76.3),
  ]);
  const got = (await new Counted(hostOf(joined)).services(() => false))!;
  expect([got.faced, say(boardOf(got, joined)).filter((s) => !/Ø(114.3|48.3) 길이/.test(s)).map((s) => s.replace(/ 겉넓이.*/, ''))]).toEqual([8, [
    'S · Ø60.5 길이 1', 'S · Ø60.5, 호칭 50(일부에만 적힘) 길이 2', 'S · Ø76.3 길이 1', 'S · Ø76.3, 호칭 50 길이 1', 'S · Ø76.3, 호칭 65 길이 1',
    '배관 · 엘보 · S 개수 1 | 크기를 모르는 입구가 있는 것 1개', '배관 · 엘보 · Ø48.3 · S 개수 2', '배관 · 엘보 · Ø60.3 · S 개수 2',
    '배관 · 리듀서 · Ø48.3 · S 개수 1 | 크기를 모르는 입구가 있는 것 1개', '배관 · 리듀서 · Ø114.3 × Ø60.3 · S 개수 2',
  ]]);
});

it('비스듬히 놓은 넓은 덕트의 끝은 짧은 이음쇠 너머에 닿지 않고, 보온은 이웃을 보고 길이를 안 덕트를 따르고, 먼 데의 가는 관도 둥글다(97차)', async () => {
  const duct = (cls: string, a: number, b: number, w: number, h: number, more: Partial<Item> = {}): Item => ({ cls, path: [[a, 0, 2500], [b, 0, 2500]], sec: { w, h }, stuff: 'S', systems: ['SA'], ...more });
  const fit = (pre: string, a: number, b: number, from: { w: number; h: number } | { d: number }, to = from, y = 0): Item => ({ cls: 'd' in from ? FIT : 'DUCTFITTING', pre, stuff: 'S', systems: ['SA'], pieces: [[[a, y, 2500], [(a + b) / 2, y, 2500], from], [[(a + b) / 2, y, 2500], [b, y, 2500], to]] });
  const [small, big] = [{ w: 600, h: 250 }, { w: 1000, h: 200 }];
  const turned = await open([
    duct('DUCTSEGMENT', 0, 3000, 600, 250), fit('BEND', 3000, 3300, small), fit('TRANSITION', 3300, 3600, small, big), duct('DUCTSEGMENT', 3600, 6600, 1000, 200),
    // 속이 찬 면으로만 적은 덕트와 그 보온: 덕트의 길이는 짐작한 것이라 이웃까지 보고 정한다
    { ...duct('DUCTSEGMENT', 0, 5870, 800, 400, { by: 'faces' }), path: [[0, 5000, 2500], [5870, 5000, 2500]] }, { ...duct('COVERING', 0, 5870, 850, 450, { by: 'faces', pre: 'INSULATION', covers: 4, systems: [] }), path: [[0, 5000, 2500], [5870, 5000, 2500]] },
  ], { turn: 45 });
  const got = say(boardOf((await new Counted(hostOf(turned)).services(() => false))!, turned)).map((s) => s.replace(/ 겉넓이.*/, ''));
  expect(got).toEqual(['S · 600×250 길이 3', 'S · 800×400 길이 5.87', 'S · 1000×200 길이 3', 'S · 두께 25 · 800×400 길이 5.87', '덕트 · 엘보 · 600×250 · S 개수 1', '덕트 · 리듀서 · 1000×200 × 600×250 · S 개수 1']);
  // 원점의 관 하나가 장면의 원점을 붙들고, 나머지는 700 m 밖이다
  const far = 700_000;
  const thin = { d: 26.9 };
  const away = await open([{ ...at(0, 0, 500), sec: { d: 10 }, stuff: 'Z' }, ...[0, 1, 2].flatMap((k): Item[] => ((y) => [{ ...at(y, 0, 1000), sec: thin, stuff: 'S' }, fit('BEND', 1000, 1300, thin, thin, y), fit('BEND', 1300, 1600, thin, thin, y)])(far + k * 777))], { turn: 30 });
  expect((await new Counted(hostOf(away)).services(() => false))!.parts.filter((p) => p.group === 'fitting').map((p) => p.svc!.sizes.map((s) => `${s.form} ${Math.round(s.w * 1e4) / 10}`).join())).toEqual(Array(6).fill('round 26.9'));
});

it('단위와 돌린 자리와 옛 판본이 달라도, 두 파일로 나눠 겹쳐도 같다', async () => {
  const feet = await open(PLANT.map(({ typed: _, ...x }) => x), { unit: 'ft', turn: 30, at: [2e8, 5e8, 4e4] });
  const got = (await new Counted(hostOf(feet)).services(() => false))!;
  const amounts = (f: ServicesFound): (number | undefined)[][] => f.parts.map((p) => [p.amounts.length, p.amounts.area, p.amounts.count]);
  expect(amounts(got).flatMap((l, i) => l.flatMap((v, k) => ((w) => (v === w || Math.abs(v! - w!) <= 2e-4 * w! ? [] : [[i, k, v, w]]))(amounts(found)[i]![k])))).toEqual([]);
  // 옛 판본은 갈래를 타입에만 적는다. 두 파일에 다 있는 관은 하나다
  const line = PLANT.slice(0, 1).map((x) => ({ ...x, ports: undefined as never }));
  const first = await open([{ ...line[0]!, cls: 'FLOWSEGMENT', typed: 'PIPESEGMENTTYPE', type: '관' }], { old: true });
  const second = await open([...line, { cls: FIT, pre: 'BEND', pieces: [[[3000, 0, 2500], [3150, 0, 2500], { d: 114.3 }]] }]);
  const t = [0, 1, 2].map((k) => second.index.shift[k]! - first.index.shift[k]!);
  const meshes = second.b.meshes.map((m) => ({ ...m, id: `o1/${m.id}`, origin: [0, 1, 2].map((k) => (m.origin?.[k] ?? 0) + t[k]!) }));
  const parts = new Map([...second.b.products].map(([id, p]) => [id, { meshes: p.meshes.map((m) => `o1/${m}`), box: Array.from(p.bbox, (v, k) => v + t[k % 3]!) }]));
  const draft = { name: '설비.ifc', tree: second.tree, client: second.c, index: second.index, raw: { meshes, boxes: parts }, at: { c: 1, s: 0, t, at: t }, rise: 0, meshes, parts, rooms: false, grids: false, gone: () => false } as unknown as Draft;
  const over = new DrawFiles(first.index, { files: [draft], far: [], storey: null, xray: false });
  const two = (await new Counted({ ...hostOf(first), over }).services(() => false))!;
  expect([two.twins, say(boardOf(two, first)).map((s) => s.replace(/ \|.*/, ''))]).toEqual([1, ['강관 · Ø114.3, 호칭 100 길이 3 겉넓이 1.0773', '배관 · 엘보 · Ø114.3 개수 1']]);
});

it('두 번 적어 세지 않는 관을 감싼 보온과, 그 관에 포트로 이어진 이음쇠도 센 관의 크기를 따른다(113차)', async () => {
  const pipe: Item = { ...at(0, 0, 3000), sec: { d: 114.3 }, stuff: '강관' };
  // 보온과 이음쇠는 나중에 적힌 관(세지 않는 것)을 가리킨다. 이음쇠는 관에서 100 mm 떨어져 있어 포트로만 안다
  const twice = await open([pipe, { ...pipe, ...at(0, 3000, 0), ports: ['', 'a'] }, { cls: 'COVERING', pre: 'INSULATION', covers: 1, ...at(0, 0, 3000), sec: { d: 164.3 }, stuff: '유리솜' }, { cls: FIT, pre: 'BEND', ports: ['a', ''], pieces: [[[3100, 0, 2500], [3200, 0, 2500], { d: 114.3 }]] }]);
  const got = (await new Counted(hostOf(twice)).services(() => false))!;
  expect([got.twins, say(boardOf(got, twice)).map((s) => s.replace(/ (겉넓이|\|).*/, ''))]).toEqual([1, ['강관 · Ø114.3 길이 3', '유리솜 · 두께 25 · Ø114.3 길이 3', '배관 · 엘보 · Ø114.3 개수 1']]);
});

it('두 번 적은 납작한 덕트에서 하나만 포트로 길이를 알아도 한 번만 세고, 상자만 같은 X자의 둘은 저마다 센다(124차)', async () => {
  // 1000 × 125에 길이 210: 포트가 없으면 긴 쪽인 1000을 길이로 짐작한다
  const flat = (path: P3[], more: Partial<Item> = {}): Item => ({ cls: DUCT, path, sec: { w: 1000, h: 125 }, by: 'faces', stuff: '강판', ...more });
  const line: P3[] = [[0, 0, 2500], [210, 0, 2500]];
  // 가운데가 같고 45°와 −45°로 놓인 둘은 놓인 상자가 같다
  const slant = (k: number): P3[] => [[-75, 9000 - 75 * k, 2500], [75, 9000 + 75 * k, 2500]];
  const o2 = await open([flat(line), flat(line, { ports: ['', ''] }), flat(slant(1), { ports: ['', ''] }), flat(slant(-1))]);
  const got = (await new Counted(hostOf(o2)).services(() => false))!;
  expect([got.twins, got.parts.map((p) => Math.round(p.amounts.length! * 1e3)).sort((a, b) => a - b)]).toEqual([1, [210, 212, 1000]]);
});

it('배치의 축에서 조금 비켜 놓인 가는 전선도 끝을 비스듬히 자른 만큼 길게 적지 않는다(100차)', async () => {
  // 1350 mm에 20 mm 비켜 놓인 Ø10. 두 끝을 기울기 0.5와 0.7로 잘라 가장 먼 데까지는 1356이다
  const one = await open([{ cls: 'CABLESEGMENT', path: [[0, 0, 2500], [1350, 20, 2500]], sec: { d: 10 }, by: 'sheet', sides: 12, skew: [0.5, 0.7], stuff: '동' }]);
  const got = (await new Counted(hostOf(one)).services(() => false))!;
  expect(got.parts.map((p) => Math.round(p.amounts.length! * 1e5) / 100)).toEqual([1350.15]);
});

it('단가를 넣으면 금액이 있고, 쪽마다 칸의 이름을 다시 적고, 앞 판과는 품목마다 늘고 준 것을 말한다', () => {
  const key = boardOf(found, o).rows.find((r) => r.svc!.nominal)!.key;
  const board = boardOf(found, o, book([[key, { by: 'length', price: 1000, waste: 10 }]], true));
  expect([board.counts.sum, board.counts.priced, board.counts.bare]).toEqual([5500, 1, 19]);
  const [page, ...more] = toEnd(board.lay(BOARD_PEN, { w: board.width(BOARD_PEN), h: Infinity }))!;
  const texts = page!.signs!.flatMap((s) => s.texts);
  expect([more.length, texts.map((t) => t.text)]).toEqual([0, expect.arrayContaining(['품목', '계통마다', '배관', '보온과 피복', '밸브, 기구, 장비', '겉넓이 (m²)', '5,500', '· 1층', '이음쇠와 밸브의 크기는 거기 닿은 관의 크기입니다.', '속이 찬 상자로만 그려진 1개는 훨씬 긴 쪽을 길이로 봤습니다.', '단면보다 짧은 토막 1개는 파일이 단면을 민 쪽을 길이로 봤습니다.'])]);
  expect(texts.filter((t, i) => texts.some((u, j) => j > i && Math.abs(t.x - u.x) < (t.width + u.width) / 2 - 1 && Math.abs(t.y - u.y) < (t.height + u.height) / 2 - 1)).map((t) => t.text)).toEqual([]);
  const pages = toEnd(board.lay(BOARD_PEN, { w: board.width(BOARD_PEN), h: (page!.bounds![3] - page!.bounds![1]) * 1e-3 * 0.4 }))!;
  expect([pages.length > 2, pages.every((p) => p.signs![0]!.texts.some((t) => t.text === '계통마다'))]).toEqual([true, true]);
  // 급수관을 1 m 늘이고 밸브를 뺀 판과
  const old = { ...found, parts: found.parts.flatMap((p) => (p.svc!.cls === 'IfcValve' ? [] : [p.id === found.parts[0]!.id ? { ...p, amounts: { ...p.amounts, length: p.amounts.length! - 1 } } : p])) };
  const rows = (b: ServiceBoard) => b.rows.map((r) => ({ key: r.key, name: b.nameOf(r), amounts: r.lines.map((l): [string, number] => [b.kindOf(l.measure), l.total]) }));
  expect(billDiff(rows(board), rows(boardOf(old, o))).changes.map((c) => [c.what, c.how])).toEqual([[board.nameOf(board.rows.find((r) => r.ids.has(found.parts[0]!.id))!), '길이 (m): 4 → 5 (+1)'], ['IfcValve · GATE · 게이트 · Ø114.3', '더해진 것']]);
});

it('단면의 꼴: 관 속의 보온까지 바깥으로 재고, 두께가 고르지 않으면 말하지 않고, 트인 것에는 둘레가 없다', () => {
  const ring = (d: number, n = 32, sign = 1): number[] => Array.from({ length: n }, (_, i) => ((a) => [(d / 2) * Math.cos(a) + 1, (d / 2) * Math.sin(a) + 1])((sign * 2 * Math.PI * i) / n)).flat();
  const box = (w: number, h: number, x = 0, y = 0): number[] => [x, y, x + w, y, x + w, y + h, x, y + h];
  const back = (l: number[]): number[] => l.flatMap((_, i) => (i % 2 ? [] : [l[l.length - 2 - i]!, l[l.length - 1 - i]!]));
  const face = (...loops: number[][]) => ((f) => [f.form, Number(f.w.toFixed(4)), Number(f.h.toFixed(4)), f.rim && Number(f.rim.toFixed(4)), f.wall && Number(f.wall.toFixed(4))])(faceOf({ loops, w: 9, h: 9 }));
  expect([face(ring(1)), face(ring(1), ring(0.8, 32, -1), ring(0.8), ring(0.7, 32, -1)), face(box(0.5, 0.3), back(box(0.48, 0.28, 0.01, 0.01))), face(box(0.5, 0.3), back(box(0.4, 0.28, 0.01, 0.01)))]).toEqual([['round', 1, 1, 3.1416, undefined], ['round', 1, 1, 3.1416, 0.1], ['rect', 0.5, 0.3, 1.6, 0.01], ['rect', 0.5, 0.3, 1.6, undefined]]);
  // 레일이 둘인 트레이는 단면을 두른 크기를, 여섯 각은 원이 아니다
  expect([face(box(0.02, 0.1), box(0.02, 0.1, 0.4)), face(ring(1, 6))[0]]).toEqual([['open', 9, 9, undefined, undefined], '']);
});
