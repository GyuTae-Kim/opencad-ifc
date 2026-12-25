/**
 * 바닥 · 지붕 · 천장 종류표와 평면의 번호(88차 — deckgauge.ts · decktypes.ts · deckjobs.ts · decksheet.ts · deckmarks.ts · src/ifc/model/decks.ts). IFC는 판의 표(deckhouse.ts, mm)에서 짓고 형상은 진짜 모델 워커가 읽는다. 답은 그 표에서 손으로 셈했다.
 * 화면에서 저장하는 길은 planmore.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sheetPicks, type CutHost } from '../../src/app/cutjobs';
import { decksText } from '../../src/app/deckdlg';
import { decksIn, type DecksFound } from '../../src/app/deckjobs';
import { DECK_PEN, DeckBoard } from '../../src/app/decksheet';
import { DrawFiles, type Draft } from '../../src/app/drawfiles';
import { decksText as marksSaid, planDxf } from '../../src/app/dxf';
import { toEnd } from '../../src/app/plancut';
import { Visibility } from '../../src/app/visibility';
import { deckIfc, type DeckHouse, type DeckOpts, type DeckRow, type Tool } from './deckhouse';
import { client, utf8 } from './house';
import { opened, type Opened } from './modelcheck';

type P2 = [number, number];
type V3 = [number, number, number];
const box = (x: number, y: number, w: number, d: number): P2[] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
/** 앞에서 본 꼴(x, z)을 y로 4 m 민 것 */
const side = ({ add, L }: Tool, p: P2[]): string => add(`IFCEXTRUDEDAREASOLID(${add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${add(`IFCPOLYLINE((${[...p, p[0]!].map((q) => add(`IFCCARTESIANPOINT((${q.map(L)}))`))}))`)})`)},${add(`IFCAXIS2PLACEMENT3D(${add(`IFCCARTESIANPOINT((${[0, 4000, 0].map(L)}))`)},${add('IFCDIRECTION((0.,-1.,0.))')},${add('IFCDIRECTION((1.,0.,0.))')})`)},${add('IFCDIRECTION((0.,0.,1.))')},${L(4000)})`);
const RISE = Math.tan(Math.PI / 6);
const C30 = Math.cos(Math.PI / 6);

describe('형상에서 잰 두께와 넓이', () => {
  interface Want { gross: number; net?: number; plan?: number; volume?: number; thick?: number; range?: P2; slope?: number; more?: 'bent' | 'hollow' }
  /** 6 × 4 m 두께 200이 바탕이다 */
  const rows: [string, Partial<DeckRow>, Want][] = [
    ['개구부와 처음부터 있던 구멍', { voids: [box(500, 500, 1000, 1000)], holes: [[box(3000, 1000, 1000, 2000)]] }, { gross: 23, net: 21, volume: 4.2, thick: 200 }],
    ['두께의 가운데에 닿지 않는 홈과 넘는 홈', { holes: [[box(500, 1000, 1000, 2000), 50], [box(3000, 1000, 1000, 2000), 150]] }, { gross: 24, net: 22, volume: 4.4, thick: 200 }],
    ['넓이보다 두꺼운 기초판', { ring: box(0, 0, 1000, 1000), thick: 1500 }, { gross: 1, volume: 1.5, thick: 1500 }],
    ['끝을 세로로 자른 30°', { tilt: [0, RISE] }, { gross: 24 / C30, plan: 24, volume: 4.8 / C30, thick: 200, slope: 30 }],
    ['끝을 면에 똑바로 자른 30°와 천창', { tilt: [90, RISE], how: 'square', holes: [[box(2000, 1000, 1000, 1000)]] }, { gross: 24 / C30, net: 23 / C30, plan: 24, volume: 4.6 / C30, thick: 200, slope: 30 }],
    // 폭이 두께보다 좁은 기운 판은 켜의 합이 말해 준다
    ['좁은 기운 판', { ring: box(0, 0, 5000, 150), tilt: [90, RISE], how: 'square', layers: [['가', 200]] }, { gross: 0.75 / C30, plan: 0.75, volume: 0.15 / C30, thick: 200, slope: 30 }],
    ['물매를 준 바닥', { raw: (t) => side(t, [[0, 0], [6000, 0], [6000, 160], [0, 100]]) }, { gross: 24 * Math.hypot(1, 0.01), plan: 24, volume: 24 * 0.13, range: [100, 160], slope: 0.6 }],
    ['한 덩어리 박공', { raw: (t) => ((v) => side(t, [[0, 0], [3000, 3000 * RISE], [6000, 0], [6000, v], [3000, 3000 * RISE + v], [0, v]]))(200 / C30) }, { gross: 24 / C30, plan: 24, volume: 4.8 / C30, thick: 200, slope: 30, more: 'bent' }],
    ['세모 덩어리 지붕', { raw: (t) => side(t, [[0, 0], [6000, 0], [3000, 3000 * RISE]]) }, { gross: 24 / C30, plan: 24, volume: 36 * RISE, range: [0, 3000 * RISE], slope: 30 }],
    // 골의 옆면들이 두께의 배수로 떨어져 서 있다
    ['골이 진 판', { raw: (t) => side(t, [...Array.from({ length: 20 }, (_, i): P2[] => [[i * 300, 0], [i * 300 + 150, 0], [i * 300 + 150, 50], [i * 300 + 300, 50]]).flat(), [6000, 450], [0, 450]]) }, { gross: 24, volume: 12 * 0.45 + 12 * 0.4, range: [400, 450] }],
    ['켜마다 입체로', { raw: (t) => [t.prism(box(0, 0, 6000, 4000), 0, 150), t.prism(box(0, 0, 6000, 4000), 150, 50)] }, { gross: 24, volume: 4.8, thick: 200 }],
    ['사이가 빈 두 판', { raw: (t) => [t.prism(box(0, 0, 6000, 4000), 0, 30), t.prism(box(0, 0, 6000, 4000), 270, 30)] }, { gross: 24, volume: 1.44, thick: 300, more: 'hollow' }],
    ['높이가 다른 천장', { cls: 'COVERING', pt: 'CEILING', raw: (t) => [t.prism(box(0, 0, 6000, 4000), 0, 12.5, [box(2000, 1000, 2000, 2000)]), t.prism(box(2000, 1000, 2000, 2000), 300, 12.5)] }, { gross: 24, volume: 0.3, thick: 12.5 }],
    ['입체끼리 겹친 판', { raw: (t) => [t.prism(box(0, 0, 4000, 4000), 0, 200), t.prism(box(3000, 0, 3000, 4000), 0, 200)] }, { gross: 24 }],
  ];
  it('손셈과 같다. 돌린 집과 측량 좌표의 피트 파일도 같다', async () => {
    const near = (a: number | undefined, b: number | undefined, tol: number): boolean => (b === undefined ? a === undefined : a !== undefined && Math.abs(a - b) <= tol);
    for (const opts of [{}, { unit: 'ft', turn: 17.3, at: [2e8, 5e8, 40_000] }] as DeckOpts[]) {
      const c = client();
      await c.open(1, 'a.ifc', utf8(deckIfc({ storeys: [{ name: '1층', z: 0 }], decks: rows.map(([type, d]): DeckRow => ({ storey: 0, ring: box(0, 0, 6000, 4000), top: 0, thick: 200, type, ...d })) }, opts)), { geometry: false }).done;
      const { decks } = await c.decks();
      c.dispose();
      const off = rows.flatMap(([type, , w]) => {
        const { shape: g } = decks.find((d) => d.type === type)!;
        const same = near(g.gross, w.gross, 5e-4) && near(g.net, w.net ?? w.gross, 5e-4) && near(g.plan, w.plan ?? w.gross, 5e-4) && near(g.volume, w.volume, 1e-4) && near(g.thick, w.thick && w.thick / 1e3, 3e-4) && near(g.range?.[0], w.range && w.range[0] / 1e3, 1.5e-3) && near(g.range?.[1], w.range && w.range[1] / 1e3, 5e-4) && near(g.slope?.[1], w.slope, 0.05);
        return same && !!g.bent === (w.more === 'bent') && !!g.hollow === (w.more === 'hollow') ? [] : [`${opts.unit ?? 'mm'} ${type}: ${JSON.stringify({ ...g, solids: undefined })}`];
      });
      expect(off).toEqual([]);
    }
  });
});

const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
const hostOf = (o: Opened, over?: DrawFiles): CutHost => ({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c, ...(over ? { over } : {}) });
async function find(house: DeckHouse, opts?: DeckOpts): Promise<{ o: Opened; found: DecksFound }> {
  const o = await opened(deckIfc(house, opts));
  all.push(o);
  return { o, found: (await decksIn(hostOf(o), () => false))! };
}

describe('종류와 층마다의 물량', () => {
  const RC: Pick<DeckRow, 'thick' | 'type' | 'layers' | 'sense'> = { thick: 200, type: '슬래브', layers: [['콘크리트', 150], ['몰탈', 50]], sense: 1 };
  const TILE: Pick<DeckRow, 'thick' | 'layers' | 'sense' | 'roof'> = { thick: 180, layers: [['기와', 30], ['방수', 0], ['단열재', 150]], sense: -1, roof: 0 };
  /** 8 × 6 m 두 층과 박공지붕 */
  const HOUSE: DeckHouse = {
    storeys: [{ name: '1층', z: 0 }, { name: '2층', z: 3000 }],
    decks: [
      { ...RC, storey: 0, ring: box(0, 0, 8000, 6000), top: 0, said: { GrossArea: 48, NetArea: 48, NetVolume: 9.6, Width: 200 } },
      { storey: 0, cls: 'COVERING', pt: 'FLOORING', ring: box(200, 200, 3700, 5600), top: 12, thick: 12, type: '마루', material: '목재' },
      ...[200, 4100].map((x): DeckRow => ({ storey: 0, cls: 'COVERING', pt: 'CEILING', ring: box(x, 200, 3700, 5600), top: 2612.5, thick: 12.5, type: '석고 천장' })),
      { storey: 0, cls: 'COVERING', pt: 'CLADDING', ring: box(0, -20, 8000, 20), top: 2500, thick: 2500 },
      { storey: 0, stair: true, ring: box(9000, 0, 1000, 1000), top: 1500, thick: 150 },
      // 켜를 거꾸로 쌓은 것. 계단 구멍을 뺀 넓이를 적지 않았다
      { ...RC, sense: -1, storey: 1, ring: box(0, 0, 8000, 6000), top: 3000, holes: [[box(6000, 3000, 1000, 2500)]], said: { GrossArea: 48, NetArea: 48 } },
      { ...RC, storey: 1, ring: box(9000, 0, 2000, 2000), top: 3000 },
      { ...RC, storey: 1, ring: box(9000, 0, 2000, 2000), top: 3000 },
      { ...RC, storey: 1, ring: box(0, 0, 1, 1), top: 3000, bare: true },
      // 지붕판 둘: 위에서 본 넓이가 저마다 8 × 3.4 m
      { ...TILE, storey: 1, ring: box(0, -400, 8000, 3400), top: 6000, tilt: [90, RISE] },
      { ...TILE, storey: 1, ring: [[8000, 6400], [0, 6400], [0, 3000], [8000, 3000]], top: 6000, tilt: [270, RISE] },
    ],
    roofs: [{ type: '박공지붕', said: { GrossArea: 60, ProjectedArea: 54.4 } }],
    walls: [{ storey: 0, p: [3900, 200], turn: 90, long: 5600, thick: 200, high: 2600 }, { storey: 1, p: [3000, 2000], long: 3000, thick: 200, high: 2600 }],
  };
  let o: Opened;
  let found: DecksFound;
  let board: DeckBoard;
  beforeAll(async () => {
    ({ o, found } = await find(HOUSE));
    board = new DeckBoard(found, o.index.lengthUnit);
  });

  it('갈래와 종류마다 층의 줄과 합을 적는다. 기운 지붕은 넓이가 둘이고, 켜는 위에서 아래로 적는다', () => {
    const rows = board.csv();
    const pick = (kinds: string[], names: string[]): unknown[][] => rows.slice(1).filter((r) => kinds.includes(String(r[0]))).map((r) => names.map((n) => r[rows[0]!.indexOf(n)]));
    expect(pick(['층', '합계'], ['번호', '타입의 이름', '층', '개수', '넓이 (m²)', '개구부를 뺀 넓이 (m²)', '위에서 본 넓이 (m²)', '부피 (m³)', '비고'])).toEqual([
      ['F1', '슬래브', '1층', 1, 48, 48, 48, 9.6, ''],
      ['F1', '슬래브', '2층', 3, 52, 49.5, 52, 9.9, ''],
      ['F1', '슬래브', '', 4, 100, 97.5, 100, 19.5, '파일의 수량과 다른 것 1개: NetArea · 형상이 없어 더하지 않은 것 1개'],
      ['F2', '마루', '1층', 1, 20.72, 20.72, 20.72, 0.24864, ''],
      ['F2', '마루', '', 1, 20.72, 20.72, 20.72, 0.24864, ''],
      // 54.4 ÷ cos 30° = 62.8157
      ['R1', '박공지붕', '2층', 2, 62.816, 62.816, 54.4, 11.307, ''],
      ['R1', '박공지붕', '', 2, 62.816, 62.816, 54.4, 11.307, ''],
      ['CL1', '석고 천장', '1층', 2, 41.44, 41.44, 41.44, 0.518, ''],
      ['CL1', '석고 천장', '', 2, 41.44, 41.44, 41.44, 0.518, ''],
    ]);
    expect(pick(['켜'], ['번호', '기울기 (°)', '켜의 재질', '켜의 두께 (mm)', '비고'])).toEqual([['F1', null, '몰탈', 50, '위에서 아래로'], ['F1', null, '콘크리트', 150, ''], ['F2', null, '목재', null, ''], ['R1', 30, '기와', 30, '위에서 아래로'], ['R1', 30, '방수', 0, ''], ['R1', 30, '단열재', 150, '']]);
    expect([found.twins, found.survey.kinds[0]!.turned, found.roofs, found.stairs, found.others]).toEqual([1, 1, 1, 1, 1]);
    // 용마루에서 두 지붕판은 세로로 맞닿는다
    expect(decksText(board.counts, found).map((t) => t.split('.')[0])).toEqual(['바닥·지붕·천장 1개는 파일에 적힌 수량이 형상과 다릅니다', '지붕(IfcRoof) 1개는 파일에 적힌 넓이가 그것을 이루는 지붕판들을 형상에서 재어 더한 것과 다릅니다', '기운 것 2개는 면을 따라 잰 넓이와 위에서 본 넓이를 둘 다 적었습니다', '바닥·지붕·천장 1개는 형상이 없어 개수에만 넣었습니다', '다른 바닥이나 지붕이나 천장과 같은 자리에 적힌 것 1개는 세지 않았습니다', '계단이나 경사로를 이루는 바닥판 1개는 넣지 않았습니다', '바닥·지붕·천장이 아닌 마감(IfcCovering) 1개는 넣지 않았습니다']);
  });

  it('칸에는 켜를 쌓은 그림과 위아래가 있고, 글은 서로 겹치지 않는다. DXF로도 적는다', () => {
    const [page] = toEnd(board.lay(DECK_PEN, { w: board.width(DECK_PEN), h: Infinity }))!;
    const texts = [...page!.signs!, ...page!.tags!].flatMap((s) => s.texts);
    const said = texts.map((t) => t.text);
    expect(said).toEqual(expect.arrayContaining(['F1', '두께 200', '몰탈 50', '콘크리트 150', '방수 (막)', '위', '아래', '기울기 30°', '비탈을', '62.816', '바닥 2종류 5개, 지붕 1종류 2개, 천장 1종류 2개', '켜가 그림과 반대로 놓인 것 1개']));
    const at = (t: string): number => texts.find((x) => x.text === t)!.y;
    expect([at('몰탈 50') > at('콘크리트 150'), at('기와 30') > at('단열재 150'), page!.elements.map((e) => Math.round(e.lines[0]!.points[5]! - e.lines[0]!.points[1]!))]).toEqual([true, true, [200, 12, 180, 13]]);
    expect(texts.filter((t, i) => texts.some((u, j) => j > i && !t.turn && !u.turn && Math.abs(t.x - u.x) < (t.width + u.width) / 2 - 1 && Math.abs(t.y - u.y) < (t.height + u.height) / 2 - 1)).map((t) => t.text)).toEqual([]);
    expect(['IfcSlab-IDEN', 'IfcCovering-IDEN'].map((l) => planDxf(page!, 1e-3).includes(l))).toEqual([true, true]);
  });

  it('평면의 번호는 제 판의 속, 벽이 없는 데에 놓인다. 켜지 않은 도면은 그대로다', async () => {
    const { picks } = sheetPicks(hostOf(o), { planned: null, narrow: false, turn: 0, grids: () => [] }, null, false);
    const look = async (i: number, on?: boolean) => (await picks[i]!.draw(false, () => false, false, false, false, false, on))!.dress(true);
    const [plain, off, one, two] = [await look(0), await look(0, false), await look(0, true), await look(1, true)];
    expect([JSON.stringify(off.plan) === JSON.stringify(plain.plan), plain.plan.signs, plain.counts.decks]).toEqual([true, undefined, undefined]);
    /** 번호마다 글의 네 귀가 든 방(벽의 왼쪽 · 오른쪽)이나 지붕판(앞 · 뒤). 걸치면 「걸침」 */
    const at = (p: typeof one.plan, k: 'x' | 'y', lo: number, hi: number): string[] => p.signs!.map((s) => ((t) => ((a, b) => `${t.text} ${b < lo ? '앞' : a > hi ? '뒤' : '걸침'}`)(t[k] - (k === 'x' ? t.width : t.height) / 2, t[k] + (k === 'x' ? t.width : t.height) / 2))(s.texts[0]!)).sort();
    expect([at(one.plan, 'x', 3700, 3900).filter((t) => /걸침|CL|F2/.test(t)), one.counts.decks]).toEqual([['CL1 뒤', 'CL1 앞', 'F2 앞'], { said: 4, tight: 0, unseen: 0 }]);
    // 2층: 두 번 적은 것은 하나만, 형상이 없는 것은 센다
    expect([at(two.plan, 'y', 3000, 3000).filter((t) => t.startsWith('R')), two.counts.decks]).toEqual([['R1 뒤', 'R1 앞'], { said: 4, tight: 0, unseen: 1 }]);
    expect(marksSaid(two.counts.decks!).map(([, t]) => t.split('.')[0])).toEqual(['바닥·지붕·천장 4개에 바닥·지붕·천장 종류표와 같은 번호를 적었습니다', '이 층의 바닥·지붕·천장 1개는 절단 높이보다 위에 있는 바닥판이거나 형상이 없어 번호를 적지 않았습니다']);
  });
});

it('지붕(IfcRoof)은 그것을 이루는 바닥판을 세고, 바닥판이 없으면 제 형상이나 부품들을 하나로 잰다', async () => {
  const at = (x: number): Pick<DeckRow, 'storey' | 'ring' | 'top'> => ({ storey: 0, ring: box(x, 0, 3000, 4000), top: 3000 });
  const { found } = await find({
    storeys: [{ name: '1층', z: 0 }],
    // 부품인 지붕 마감은 지붕의 것이라 따로 세지 않고, 바닥판 위에 얹은 것은 센다
    decks: [{ ...at(0), cls: 'ROOF', thick: 150, type: '제 형상' }, ...['CLADDING', 'ROOFING'].map((pt, i): DeckRow => ({ ...at(8000 + 3000 * i), cls: 'COVERING', pt, roof: 0, thick: 100 })), { ...at(16_000), roof: 1, thick: 120 }, { ...at(16_000), top: 3030, cls: 'COVERING', pt: 'ROOFING', roof: 1, thick: 30, type: '기와' }],
    roofs: [{ type: '부품 지붕' }, { type: '판 지붕', said: { GrossArea: 12, NetArea: 10 } }],
  });
  expect(found.survey.kinds.map((k) => [k.mark, k.type, k.items.map((i) => [i.fact.cls, Number(i.shape.gross!.toFixed(3)), Number(i.shape.volume!.toFixed(3))])])).toEqual([['R1', '제 형상', [['IfcRoof', 12, 1.8]]], ['R2', '판 지붕', [['IfcSlab', 12, 1.44]]], ['R3', '부품 지붕', [['IfcRoof', 24, 2.4]]], ['R4', '기와', [['IfcCovering', 12, 0.36]]]]);
  expect([found.roofs, found.others]).toEqual([1, 0]);
});

it('두께가 고르지 않은 바닥은 그림 대신 재질과 두 두께와 기울기를 적는다', async () => {
  const { o, found } = await find({ storeys: [{ name: '1층', z: 0 }], decks: [{ storey: 0, ring: box(0, 0, 6000, 4000), top: 0, thick: 0, type: '욕실', material: '방수 몰탈', raw: (t) => side(t, [[0, 0], [6000, 0], [6000, 160], [0, 100]]) }] });
  const [page] = toEnd(new DeckBoard(found, o.index.lengthUnit).lay(DECK_PEN, { w: 6, h: Infinity }))!;
  expect([page!.elements, page!.signs!.flatMap((s) => s.texts.map((t) => t.text))]).toEqual([[], expect.arrayContaining(['두께 100 ~ 160(고르지 않음)', '기울기 0.6°', '방수 몰탈', '24.001', '24', '3.12'])]);
});

it('종류마다 하나인 짧은 Reference가 있으면 그것이 번호다. 겹친 파일의 같은 바닥은 하나만 센다', async () => {
  const slab = (x: number, thick: number, reference?: string): DeckRow => ({ storey: 0, ring: box(x, 0, 3000, 3000), top: 0, thick, ...(reference ? { reference } : {}) });
  const house = (decks: DeckRow[]): DeckHouse => ({ storeys: [{ name: '1층', z: 0 }], decks });
  // 지붕의 Reference는 바닥과 같아 번호가 되지 못한다
  const a = await find(house([slab(0, 200, 'S-10'), slab(4000, 150, 'S-2'), { ...slab(8000, 180, 'S-2'), pt: 'ROOF' }]));
  expect([a.found.survey.tagged, a.found.survey.kinds.map((k) => k.mark)]).toEqual([{ floor: true, roof: false, ceiling: null }, ['S-2', 'S-10', 'R1']]);
  const b = await opened(deckIfc(house([slab(0, 200, 'S-10'), slab(0, 200, 'S-10'), slab(12_000, 200, 'S-10')].slice(1))));
  all.push(b);
  const at = { c: 1, s: 0, at: [0, 0, 0] as V3 } as unknown as Draft['at'];
  const draft = { name: '구조.ifc', tree: b.tree, client: b.c, index: b.index, raw: { meshes: [], boxes: new Map() }, at, rise: 0, meshes: [], parts: new Map(), rooms: false, grids: false, gone: () => false } as Draft;
  const both = (await decksIn(hostOf(a.o, new DrawFiles(a.o.index, { files: [draft], far: [], storey: null, xray: false })), () => false))!;
  expect([both.twins, both.survey.kinds.map((k) => [k.mark, k.items.length, k.items.at(-1)!.floor!.name])]).toEqual([1, [['S-2', 1, '1층'], ['S-10', 2, '1층'], ['R1', 1, '1층']]]);
});
