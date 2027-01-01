/**
 * 물량 내역서(93차 — billjobs.ts · bill.ts · billsheet.ts · tablediff.ts billDiff · src/ifc/model/density.ts). IFC는 네모들의 표(billhouse.ts, mm)에서 짓고 형상은 진짜 모델 워커가 읽는다.
 * 답은 그 표에서 손으로 셈한 것과, 공간을 칸으로 나눠 센 것(truthOf)이다. 화면에서 저장하는 길은 planmore.test.ts, 겹친 부피를 하나에게만 주는 셈은 lapvolume.test.ts
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { billRows, costOf, type BillRow, unitsOf } from '../../src/app/bill';
import { billMade, differsIn } from '../../src/app/billdlg';
import { handOver, railLong, sharesOf, type BillFound } from '../../src/app/billjobs';
import { BillBoard } from '../../src/app/billsheet';
import { soup } from '../../src/app/clashgeom';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { DrawFiles, type Draft } from '../../src/app/drawfiles';
import { BOARD_PEN } from '../../src/app/joinerysheet';
import { toEnd } from '../../src/app/plancut';
import { billDiff } from '../../src/app/tablediff';
import { Visibility } from '../../src/app/visibility';
import { billIfc, SAMPLE, truthOf, type BillHouse, type BillItem, type BillOpts } from './billhouse';
import { client, utf8 } from './house';
import { opened, type Opened } from './modelcheck';

const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
async function find(house: BillHouse, opts?: BillOpts, second?: BillHouse): Promise<{ o: Opened; found: BillFound }> {
  const [o, two] = [await opened(billIfc(house, opts)), second && (await opened(billIfc(second, opts)))];
  all.push(o, ...(two ? [two] : []));
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  if (two) {
    const at = [0, 1, 2].map((k) => two.index.shift[k]! - o.index.shift[k]!);
    const raw = { meshes: two.b.meshes, boxes: new Map([...two.b.products].map(([id, p]) => [id, { meshes: p.meshes, box: p.bbox }])) };
    host.over = new DrawFiles(o.index, { files: [{ name: '구조.ifc', tree: two.tree, client: two.c, index: two.index, raw, at: { c: 1, s: 0, t: at, at }, rise: 0, meshes: [], parts: new Map(), rooms: false, grids: false, gone: () => false }] as unknown as Draft[], far: [], storey: null, xray: false });
  }
  return { o, found: (await new Counted(host).bill(() => false))! };
}
/** 재료마다 「재는 것 양 = 번호 양 + …」(m³ · m² · m) */
const say = (rows: readonly BillRow[]): Record<string, string[]> => Object.fromEntries(rows.map((r) => [r.group === 'joinery' ? `${r.mark} ${r.stuff}` : r.stuff, r.lines.map((l) => `${l.measure} ${l.total} = ${l.from.map((f) => `${f.mark} ${f.value}`).join(' + ')}`)]));
const metric = unitsOf({ area: { symbol: 'm²', toSI: 1 }, volume: { symbol: 'm³', toSI: 1 } }, 1e-3);

let o: Opened;
let found: BillFound;
beforeAll(async () => void ({ o, found } = await find(SAMPLE)));

/** 손셈: 위층 바닥판 0.2 m를 기둥(0.4 × 0.4)과 보(0.3 × 0.6)에서 빼고, 보에서 기둥 속을, 바깥벽에서 기둥 둘(폭 0.4 × 높이 2.4)을 뺀다 */
const WANT: Record<string, string[]> = {
  강재: ['volume 0.2 = IfcRailing 0.2', 'length 4 = IfcRailing 4', 'weight 1570 = IfcRailing 1570'],
  단열재: ['volume 1.528 = WT1 1.528', 'area 15.28 = WT1 15.28'],
  마루: ['volume 0.255 = F3 0.255', 'area 17 = F3 17'],
  // 두께가 0인 막은 넓이만
  방수: ['area 46 = F2 46'],
  벽돌: ['volume 1.3752 = WT1 1.3752', 'area 15.28 = WT1 15.28'],
  // 칸막이의 두 켜: (3 × 2.4 − 1 × 2) × 2
  석고보드: ['volume 0.2828 = WT1 0.1528 + WT3 0.13', 'area 25.68 = WT1 15.28 + WT3 10.4'],
  콘크리트: ['volume 25.224 = B1 1.728 + C1 1.792 + F1 9.6 + F2 9.2 + IfcFooting 2.304 + ST1 0.6', 'area 94 = F1 48 + F2 46'],
  '재료 모름': ['volume 0.1 = WT2 0.1', 'area 1 = WT2 1'],
  'MDF 걸레받이': ['length 5.3 = 101 5.3'],
  페인트: ['area 11.141 = 101 11.141'],
  'D1 여닫이': ['count 1 = D1 1'],
  'W1 고정창': ['count 1 = W1 1'],
};

it('재료마다의 양이 손셈과 같고 어느 번호에서 왔는지 적는다. 돌리고 옮긴 피트 파일도, 구조를 다른 파일로 나눠 겹친 것도 같다', async () => {
  expect(say(billRows(found, metric))).toEqual(WANT);
  const near = (rows: readonly BillRow[], k: Record<string, number>): string[] => rows.flatMap((r) => r.lines.flatMap((l) => ((w) => (w && Math.abs(l.total * k[l.measure]! - Number(w.split(' ')[1])) <= 2e-4 * Number(w.split(' ')[1]) ? [] : [`${r.stuff} ${l.measure} ${l.total}`]))(WANT[r.group === 'joinery' ? `${r.mark} ${r.stuff}` : r.stuff]?.find((x) => x.startsWith(l.measure)))));
  const feet = await find(SAMPLE, { unit: 'ft', turn: 17.3, at: [2e8, 5e8, 40_000] });
  const units = unitsOf(feet.found, feet.o.index.lengthUnit.toMetre);
  const got = billRows(feet.found, units);
  expect([units.length.symbol, got.length, near(got, { volume: 1, area: 1, length: 0.3048, weight: 1, count: 1 })]).toEqual(['ft', Object.keys(WANT).length, []]);
  // 기둥 하나는 두 파일에 다 있다
  const frame = (e: BillItem): boolean => /COLUMN|BEAM|FOOTING/.test(e.cls);
  const two = await find({ ...SAMPLE, items: SAMPLE.items.filter((e) => !frame(e) || e === SAMPLE.items[2]) }, {}, { storeys: SAMPLE.storeys, items: SAMPLE.items.filter(frame).slice(0, 4).concat(SAMPLE.items.filter((e) => /BEAM|FOOTING/.test(e.cls))) });
  expect([near(billRows(two.found, metric), { volume: 1, area: 1, length: 1, weight: 1, count: 1 }), two.found.twins]).toEqual([[], 1]);
});

it('겹친 자리는 한 번만 센다: 넘겨준 것과 공기층을 뺀 부피가 모든 입체를 합친 부피다. 재지 못한 것과 넣지 않은 것을 말한다', () => {
  // 앱의 차례와 같은 차례를 시험이 적는다. 두 번 적은 기둥은 뺀다
  const items = SAMPLE.items.filter((_, i) => i !== 6);
  const rank: Record<string, number> = { RAILING: 0, FOOTING: 1, SLAB: 2, COLUMN: 3, BEAM: 4, WALL: 5, STAIRFLIGHT: 6, COVERING: 8 };
  const cells = truthOf({ ...SAMPLE, items }, items.map((e) => ({ rank: rank[e.cls] ?? 99, ...(e.cls === 'WALL' ? { yields: [] } : {}) })));
  const union = cells.reduce((s, layers, i) => (items[i]!.cls === 'FURNITURE' ? s : s + layers.reduce((t, c) => t + c.left, 0)), 0);
  const volume = billRows(found, metric).reduce((s, r) => s + (r.lines.find((l) => l.measure === 'volume')?.total ?? 0), 0);
  const given = found.given.reduce((s, g) => s + g.volume, 0);
  expect([volume + found.air, found.whole - given, found.air]).toEqual([expect.closeTo(union, 3), expect.closeTo(union, 3), expect.closeTo(5.2 * 0.075, 6)]);
  expect(found.given.map((g) => `${g.from} > ${g.to} ${Number(g.volume.toFixed(5))}`).sort()).toEqual(['B1 > C1 0.192', 'B1 > F2 0.96', 'C1 > F2 0.128', 'WT1 > C1 0.384']);
  // 방에 적힌 「원목」은 그 방에 그린 마루가 있고, 「석고보드」는 벽의 켜에 있다
  expect([found.twins, found.out, found.again, billRows(found, metric).find((r) => r.stuff === '콘크리트')!.miss, differsIn(found, o.index.lengthUnit)]).toEqual([1, [['IfcFurniture', 1]], [['원목', 1], ['석고보드', 1]], [{ measure: 'volume', marks: [['IfcFooting', 1]] }], 1]);
});

it('단가를 넣은 재료만 금액이 있고, 합은 적은 금액을 더한 것이다. 층마다 나눌 수 있고, 표와 CSV의 수가 같다', () => {
  const prices = new Map([['["stuff","콘크리트"]', { by: 'volume', price: 95_000, waste: 1 }], ['["stuff","석고보드"]', { by: 'area', price: 4200, waste: 5 }], ['["stuff","없는 재료"]', { by: 'area', price: 1, waste: 0 }]] as const);
  const { board } = billMade(found, o.index.lengthUnit, undefined, { prices: new Map(prices), floors: true }) as { board: BillBoard };
  // 층마다 16.024 × 1.01 = 16.184, 9.2 × 1.01 = 9.292: 적은 양에 단가를 곱한다
  expect([costOf(board.rows), board.counts.priced]).toEqual([{ sum: 2_533_468.8, bare: 10, priced: 2 }, 2]);
  const rows = board.csv();
  const at = (row: unknown[], ...names: string[]): unknown[] => names.map((n) => row[rows[0]!.indexOf(n)]);
  expect(rows.filter((r) => r[0] === '재료' && r[11] !== null).map((r) => at(r, '재료', '양', '할증 (%)', '할증한 양', '단가', '금액')).filter((r) => r[4] !== null)).toEqual([['석고보드', 25.68, 5, 26.964, 4200, 113_248.8], ['콘크리트', 25.224, 1, 25.476, 95_000, 2_420_220]]);
  const concrete = rows.filter((r) => r[1] === '콘크리트' && r[2] === '부피');
  expect([concrete.filter((r) => r[0] === '층마다').map((r) => at(r, '층', '양')), concrete.filter((r) => r[0] === '번호마다').reduce((s, r) => s + Number(r[4]), 0)]).toEqual([[['1층', 16.024], ['2층', 9.2]], expect.closeTo(25.224, 9)]);
  expect(at(rows.at(-1)!, '구분', '금액', '비고')).toEqual(['금액 합계', 2_533_468.8, '값 없음 10가지는 넣지 않음']);
  const [page, ...more] = toEnd(board.lay(BOARD_PEN, { w: board.width(BOARD_PEN), h: Infinity }))!;
  const texts = page!.signs!.flatMap((s) => s.texts);
  expect([more.length, texts.map((t) => t.text)]).toEqual([0, expect.arrayContaining(['B1 1.728 + C1 1.792 + F1 9.6 + F2 9.2 +', '2,420,220', '1,537,480', '값 없음', '-0.96', 'F2에 있는 자리', '창: 고정창 2000 × 1000', '금액 합계', '2,533,468.8', '밀도 7850 kg/m³'])]);
  expect(texts.filter((t, i) => texts.some((u, j) => j > i && Math.abs(t.x - u.x) < (t.width + u.width) / 2 - 1 && Math.abs(t.y - u.y) < (t.height + u.height) / 2 - 1)).map((t) => t.text)).toEqual([]);
  // 낮은 종이에서는 쪽마다 칸의 이름과 묶음의 이름을 다시 적고, 재료의 가운데에서 갈리면 이름도 다시 적는다
  const pages = toEnd(board.lay(BOARD_PEN, { w: board.width(BOARD_PEN), h: (page!.bounds![3] - page!.bounds![1]) * 1e-3 * 0.4 }))!;
  const heads = pages.map((p) => p.signs![0]!.texts.map((t) => t.text));
  expect([pages.length > 2, heads.every((l) => l.includes('어디서 온 것')), heads.slice(1).every((l) => l.some((t) => /\(이어서\)$|^문과 창$|^방에 적힌 마감$|^서로 겹쳐/.test(t)))]).toEqual([true, true, true]);
  // 단가가 없으면 그 칸들도 없다
  const bare = billMade(found, o.index.lengthUnit, undefined, { prices: new Map(), floors: false }) as { board: BillBoard };
  expect(toEnd(bare.board.lay(BOARD_PEN, { w: 100, h: Infinity }))![0]!.signs![0]!.texts.filter((t) => /단가$|^금액|^값 없음/.test(t.text))).toEqual([]);
});

it('두 판의 양이 얼마나 늘고 줄었는지 재료마다 말한다. 번호만 밀린 것은 달라진 것이 아니다', () => {
  const row = (name: string, ...amounts: [string, number][]) => ({ key: name, name, amounts });
  expect(billDiff([row('가', ['부피 (m³)', 12], ['넓이 (m²)', 40.001]), row('나', ['넓이 (m²)', 5]), row('라', ['길이 (m)', 3])], [row('가', ['부피 (m³)', 10.5], ['넓이 (m²)', 40]), row('나', ['넓이 (m²)', 5]), row('다', ['개수', 2])])).toEqual({ changes: [{ key: '가', what: '가', how: '부피 (m³): 10.5 → 12 (+1.5)' }, { key: '라', what: '라', how: '더해진 것' }, { what: '다', how: '빠진 것' }], renamed: [] });
});

it('두께가 같은 두 벽의 귀와 겹친 두 판의 양은, 파일을 다시 내보내 줄의 번호가 거꾸로 되어도 그대로다(103차)', async () => {
  const house: BillHouse = {
    storeys: [{ name: '1층', z: 0 }],
    items: [
      { cls: 'WALL', storey: 0, type: '가', boxes: [[0, 0, 0, 3000, 200, 2500]], axis: 1, material: '벽돌' },
      { cls: 'WALL', storey: 0, type: '나', boxes: [[0, 0, 0, 200, 3000, 2500]], axis: 0, material: '몰탈' },
      { cls: 'SLAB', storey: 0, type: '판', boxes: [[0, 0, -200, 3000, 3000, 200]], axis: 2, material: '콘크리트' },
      { cls: 'SLAB', storey: 0, type: '덧판', boxes: [[0, 0, -150, 1000, 1000, 150]], axis: 2, material: '버림' },
    ],
  };
  const text = billIfc(house);
  const n = [...text.matchAll(/^#\d+=/gm)].length;
  const turned = text.replace(/#(\d+)/g, (_, i: string) => `#${n + 1 - Number(i)}`);
  const volumes: Record<string, number>[] = [];
  const of = async (t: string): Promise<BillFound> => {
    const x = await opened(t);
    all.push(x);
    return (await new Counted({ index: x.index, tree: x.tree, builder: x.b, vis: new Visibility(x.tree), client: x.c }).bill(() => false))!;
  };
  for (const t of [text, turned]) volumes.push(Object.fromEntries((await of(t)).parts.reduce((m, p) => m.set(p.stuff, Number(((m.get(p.stuff) ?? 0) + p.amounts.volume!).toFixed(6))), new Map<string, number>())));
  // 귀의 0.2 × 0.2 × 2.5와 겹친 판의 1 × 1 × 0.15는 GlobalId가 앞선 것에만
  expect(volumes).toEqual([{ 벽돌: 1.5, 몰탈: 1.4, 콘크리트: 1.8, 버림: 0 }, { 벽돌: 1.5, 몰탈: 1.4, 콘크리트: 1.8, 버림: 0 }]);
});

it('재질을 적지 않고 켜마다 부품으로 나눈 벽은 부품의 재질로 나눈다. 지나는 기둥은 부품마다 뺀다', async () => {
  const { found: got } = await find({ storeys: [{ name: '1층', z: 0 }], items: [{ cls: 'WALL', storey: 0, boxes: [[0, 0, 0, 4000, 120, 2400], [0, 120, 0, 4000, 80, 2400]], parts: ['벽돌', '단열재'], axis: 1 }, { cls: 'COLUMN', storey: 0, boxes: [[1000, -50, 0, 300, 300, 2400]], material: '콘크리트' }] });
  // (4 − 0.3) × 2.4 = 8.88
  expect(say(billRows(got, metric))).toEqual({ 단열재: ['volume 0.7104 = WT1 0.7104', 'area 8.88 = WT1 8.88'], 벽돌: ['volume 1.0656 = WT1 1.0656', 'area 8.88 = WT1 8.88'], 콘크리트: ['volume 0.216 = C1 0.216'] });
});

it('켜와 재질의 이름에서 몫을 읽는다. 몫을 모르면 나누지 않고 이름을 함께 적는다', () => {
  const read = (layers: [string, number, true?][], materials: string[] = []): string => sharesOf({ layers: layers.map(([name, thick, word]) => ({ name, thick, ...(word ? { word } : {}) })), materials }).map((s) => `${s.stuff}${s.word ? '*' : ''} ${s.part} ${s.slot}`).join(', ');
  expect([read([]), read([], [' 콘크리트  C30 ']), read([], ['콘크리트', '강재', '콘크리트']), read([['가', NaN], ['나', 0.1]]), read([['막', 0], ['가', 0.05], ['공기층', 0.1, true], ['재질이 적히지 않은 켜', 0.05, true]])]).toEqual(['재료 모름* 1 0', '콘크리트 C30 1 0', '콘크리트 + 강재 1 0', '가 + 나 1 0', '막 0 -1, 가 0.25 0,  0.5 1, 재료 모름* 0.25 2']);
});

it('곧은 난간의 길이는 윗선을 따라 재고, 꺾인 난간은 비운다', () => {
  const box = ([x, y, z]: number[], [dx, dy, dz]: number[], rise = 0): Float64Array => {
    const at = (i: number): number[] => ((p, q) => [p * 0.8 - q * 0.6, p * 0.6 + q * 0.8, z! + (i & 4 ? dz! : 0) + (i & 1 ? rise : 0)])(x! + (i & 1 ? dx! : 0), y! + (i & 2 ? dy! : 0));
    return Float64Array.from([[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]].flatMap((w) => [w[0], w[1], w[2], w[0], w[2], w[3]].flatMap((i) => at(i!))));
  };
  const posts = [box([0, 0, 0], [0.05, 0.05, 0.9]), box([2.95, 0, 0], [0.05, 0.05, 0.9])];
  expect([railLong([box([0, 0, 0.9], [3, 0.05, 0.05]), ...posts]), railLong([box([0, 0, 0.9], [3, 0.05, 0.05], 1.6)]), railLong([box([0, 0, 0], [3, 0.05, 1]), box([0, 0, 0], [0.05, 2, 1])]), railLong([])]).toEqual([expect.closeTo(3, 9), expect.closeTo(3.4, 9), undefined, undefined]);
});

it('재질의 밀도를 두 판본의 적는 법과 적힌 단위에서 읽는다. 같은 이름에 다른 값이 적혀 있으면 비운다', async () => {
  const base = billIfc({ storeys: SAMPLE.storeys, items: [], density: { 강재: 7850 } });
  const more = (lines: string[], schema = 'IFC4'): ArrayBuffer => utf8(base.replace('IFC4', schema).replace('ENDSEC;\nEND-ISO', `${lines.join('\n')}\nENDSEC;\nEND-ISO`));
  const ask = async (bytes: ArrayBuffer): Promise<Record<string, number>> => {
    const c = client();
    await c.open(1, 'a.ifc', bytes, { geometry: false }).done;
    const got = await c.densities();
    c.dispose();
    return Object.fromEntries(got.map((d) => [d.name, Number(d.density.toPrecision(6))]));
  };
  const gram = ['#9001=IFCSIUNIT(*,.MASSUNIT.,$,.GRAM.);', '#9002=IFCSIUNIT(*,.LENGTHUNIT.,.CENTI.,.METRE.);', '#9003=IFCDERIVEDUNIT((#9004,#9005),.MASSDENSITYUNIT.,$,$);', '#9004=IFCDERIVEDUNITELEMENT(#9001,1);', '#9005=IFCDERIVEDUNITELEMENT(#9002,-3);'];
  const own = (n: number, name: string, v: string, unit = '$'): string[] => [`#${n}=IFCMATERIAL('${name}',$,$);`, `#${n + 1}=IFCPROPERTYSINGLEVALUE('MassDensity',$,IFCMASSDENSITYMEASURE(${v}),${unit});`, `#${n + 2}=IFCMATERIALPROPERTIES('Pset_MaterialCommon',$,(#${n + 1}),#${n});`];
  const c = client();
  // H형강 하나에 톤으로 적은 무게와, 프로젝트의 화폐
  const said = utf8(base.replace('.CUBIC_METRE.)', '.CUBIC_METRE.)').replace(/IFCUNITASSIGNMENT\(\(/, 'IFCUNITASSIGNMENT((#9101,#9102,').replace('ENDSEC;\nEND-ISO', "#9101=IFCSIUNIT(*,.MASSUNIT.,.MEGA.,.GRAM.);\n#9102=IFCMONETARYUNIT('KRW');\n#9103=IFCBEAM('0000000000000000009103',$,$,$,$,$,$,$,$);\n#9104=IFCQUANTITYWEIGHT('GrossWeight',$,$,0.33,$);\n#9105=IFCQUANTITYWEIGHT('NetWeight',$,$,0.32,$);\n#9106=IFCELEMENTQUANTITY('0000000000000000009106',$,'Qto_BeamBaseQuantities',$,$,(#9104,#9105));\n#9107=IFCRELDEFINESBYPROPERTIES('0000000000000000009107',$,$,$,(#9103),#9106);\nENDSEC;\nEND-ISO"));
  await c.open(1, 'a.ifc', said, { geometry: false }).done;
  const { currency, list } = await c.weights();
  c.dispose();
  expect([currency, list]).toEqual(['KRW', [{ id: 9103, kg: 320, net: true }]]);
  expect(await ask(more([...gram, ...own(9010, 'Wood', '0.5', '#9003'), ...own(9020, 'Odd', '1.'), ...own(9030, 'Odd', '2.'), ...own(9040, 'Zero', '0.')]))).toEqual({ 강재: 7850, Wood: 500 });
  const old = utf8(base.replace('IFC4', 'IFC2X3').replace(/#\d+=IFCMATERIALPROPERTIES[^\n]*\n/, '').replace(/IFCMATERIAL\((.*),\$,\$\)/, 'IFCMATERIAL($1)').replace('ENDSEC;\nEND-ISO', "#9001=IFCMATERIAL('Steel');\n#9002=IFCGENERALMATERIALPROPERTIES(#9001,$,$,7800.);\nENDSEC;\nEND-ISO"));
  expect(await ask(old)).toEqual({ Steel: 7800 });
});

const box = (id: number, rank: number, [x0, y0, z0, x1, y1, z1]: number[], to?: ReadonlyMap<number, boolean>) => {
  const c = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1 ? x1! : x0!, i & 2 ? y1! : y0!, i & 4 ? z1! : z0!]);
  const own = soup(Float64Array.from([[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]].flatMap(([a, b, d, e]) => [a, b, d, a, d, e].flatMap((i) => c[i!]!))));
  return { id, rank, solids: [own], box: Float64Array.from([x0!, y0!, z0!, x1!, y1!, z1!]), scale: 1, ...(to ? { to } : {}) };
};
it('넓게 맞닿은 요소가 다른 데에서 조금 겹쳐도 그 자리를 넘겨준다: 평균 두께가 얇다고 버리면 몰탈이 많이 나온다(130차)', () => {
  // 두께 15 mm인 몰탈이 윗면을 맞춘 바닥판 둘 속에 있고, 그 사이 0.7 m에서만 두 벽(20 mm 어긋남)에 걸친다. 윗면은 모두 한 높이다
  const all = [box(1, 8, [0, 0, -0.015, 10, 4, 0]), box(2, 2, [-1, -1, -0.2, 5, 5, 0]), box(3, 2, [5.7, -1, -0.2, 11, 5, 0]), box(4, 5, [0, 1, -3, 10, 1.4, 0]), box(5, 5, [0, 0.98, -0.2, 10, 1.38, 0])];
  const turns = [[0, 1, 2, 3, 4], [4, 3, 2, 1, 0], [2, 4, 0, 3, 1], [1, 0, 4, 2, 3], [3, 1, 4, 0, 2]].map((way) => toEnd(handOver(way.map((i) => all[i]!))).get(1)!);
  // 바닥판에 9.3 × 4, 벽에 0.7 × 0.42
  expect(turns.map((l) => [[2, 3], [4, 5]].map((who) => l.filter((x) => who.includes(x.by)).reduce((v, x) => v + x.volume, 0).toFixed(6)))).toEqual(turns.map(() => ['0.558000', '0.004410']));
});

it('구조 속에서 벽 둘이 함께 든 자리는 넓이까지 뺀 벽의 것이다: 두께의 일부만 겹친 벽의 것으로 적으면 같은 넓이를 두 번 뺀다(120차)', () => {
  // 벽 1(두께 0.1)의 밑 0.2 m가 바닥판 9에 묻혔고, 나란한 벽 2가 두께의 반을, 직각인 벽 3이 두께를 다 지난다
  const wall = [0, 0, 0, 4, 0.1, 2];
  for (const [near, cross] of [[2, 3], [3, 2]] as const) {
    const list = [box(1, 5, wall, new Map([[near, false], [cross, true]])), box(near, 5, [0, 0.05, -1, 4, 0.15, 0.2]), box(cross, 5, [1, -1, -1, 1.1, 1, 0.2]), box(9, 2, [-1, -1, -0.1, 5, 2, 0.2])];
    const lost = toEnd(handOver(list)).get(1)!;
    const by = (id: number): string => lost.filter((l) => l.by === id).reduce((v, l) => v + l.volume, 0).toFixed(6);
    // 직각인 벽 0.1 × 0.1 × 0.2, 나란한 벽 3.9 × 0.05 × 0.2, 나머지 3.9 × 0.05 × 0.2는 바닥판
    expect([by(cross), by(near), by(9)]).toEqual(['0.002000', '0.039000', '0.039000']);
  }
});
