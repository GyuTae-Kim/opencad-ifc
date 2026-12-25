/**
 * 벽 종류표와 평면의 벽 번호(83차 — wallgauge.ts · walltypes.ts · wallsheet.ts · wallmarks.ts · src/ifc/model/walls.ts, 84차 wallruns.ts). IFC는 벽의 표(wallhouse.ts, mm)에서 짓고 형상은 진짜 모델 워커가 읽는다. 답은 그 표에서 손으로 셈했다.
 * 화면에서 저장하는 길은 planmore.test.ts, 겹친 파일은 drawfiles.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { jobDxf, type CutHost } from '../../src/app/cutjobs';
import { planDxf, planJob, storeyAbove, typesText } from '../../src/app/dxf';
import { toEnd, type PlanCut } from '../../src/app/plancut';
import { planCutZ } from '../../src/app/section';
import { Visibility } from '../../src/app/visibility';
import { wallsText } from '../../src/app/walldlg';
import { wallsIn, type WallsFound } from '../../src/app/walljobs';
import { facesOf } from '../../src/app/wallmarks';
import { WALL_PEN, WallBoard } from '../../src/app/wallsheet';
import type { WallKind } from '../../src/app/walltypes';
import { opened, type Opened } from './modelcheck';
import { wallIfc, type FitRow, type House, type WallRow } from './wallhouse';

const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
const hostOf = (o: Opened): CutHost => ({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c });
async function find(house: House, opts?: Parameters<typeof wallIfc>[1]): Promise<{ o: Opened; found: WallsFound }> {
  const o = await opened(wallIfc(house, opts));
  all.push(o);
  return { o, found: (await wallsIn(hostOf(o), () => false))! };
}
type P2 = [number, number];
const H = 3000;
const wall = (p: P2, turn: number, long: number, thick: number, type: number, over: Partial<WallRow> = {}): WallRow => ({ storey: 0, p, turn, long, thick, high: H, type, sense: 1, ...over });
const round = (v: number): number => Math.round(v * 1000) / 1000;
/** 종류의 벽들을 더한 길이 · 넓이 · 개구부를 뺀 넓이 · 부피(m) */
const sums = (k: WallKind): number[] => (['long', 'gross', 'net'] as const).map((key) => round(k.items.reduce((s, i) => s + i.gauge!.size![key], 0))).concat(round(k.items.reduce((s, i) => s + i.gauge!.volume, 0)));
const named = (f: WallsFound, name: string): WallKind => f.survey.kinds.find((k) => k.type === name)!;

describe('벽이 만나는 귀에서 길이와 넓이와 부피', () => {
  /** 6 × 4 m 집을 두께 300으로. 왼쪽 아래 귀가 (x, 0)이고 종류는 집마다 하나 */
  const shells: [string, (x: number, type: number) => WallRow[], number[]][] = [
    // 남북 벽이 끝까지, 동서 벽이 그 사이: 6 · 3.4 · 6 · 3.4
    ['맞댄 귀', (x, t) => [wall([x, 0], 0, 6000, 300, t), wall([x + 6000, 300], 90, 3400, 300, t), wall([x + 6000, 4000], 180, 6000, 300, t), wall([x, 3700], 270, 3400, 300, t)], [18.8, 56.4, 56.4, 16.92]],
    // 네 벽이 모두 끝까지: 겹친 귀를 한 번만 세면 맞댄 것과 같다
    ['둘 다 끝까지', (x, t) => [wall([x, 0], 0, 6000, 300, t), wall([x + 6000, 0], 90, 4000, 300, t), wall([x + 6000, 4000], 180, 6000, 300, t), wall([x, 4000], 270, 4000, 300, t)], [18.8, 56.4, 56.4, 16.92]],
    // 가운데 선까지: 5.7 · 3.7. 귀마다 150 × 150이 두 벽에 겹친다
    ['가운데 선', (x, t) => [wall([x + 150, 0], 0, 5700, 300, t), wall([x + 6000, 150], 90, 3700, 300, t), wall([x + 5850, 4000], 180, 5700, 300, t), wall([x, 3850], 270, 3700, 300, t)], [18.8, 56.4, 56.4, round(18.8 * 0.3 * 3 - 4 * 0.15 * 0.15 * 3)]],
    // 연귀: 두께의 가운데에서 5.7 · 3.7
    ['연귀', (x, t) => ([[[x, 0], 0, 6000], [[x + 6000, 0], 90, 4000], [[x + 6000, 4000], 180, 6000], [[x, 4000], 270, 4000]] as [P2, number, number][]).map(([p, turn, long]) => wall(p, turn, long, 300, t, { poly: [[0, 0], [long, 0], [long - 300, 300], [300, 300]] })), [18.8, 56.4, 56.4, 16.92]],
  ];
  it('맞댄 귀 · 겹친 귀 · 연귀는 같은 답이고, 가운데 선에서 만나는 벽은 가운데 선까지다. 돌린 집과 측량 좌표의 피트 파일도 같다', async () => {
    const house: House = { storeys: [{ name: '1층', z: 0 }], types: shells.map(([name]) => ({ name, material: '콘크리트' })), walls: shells.flatMap(([, make], i) => make(i * 9000, i)) };
    for (const opts of [{}, { unit: 'ft', turn: 17.3, at: [2e8, 5e8, 40_000] }] as Parameters<typeof wallIfc>[1][]) {
      const { found } = await find(house, opts);
      expect(shells.map(([name]) => [name, sums(named(found, name))])).toEqual(shells.map(([name, , want]) => [name, want]));
    }
  });

  it('묻힌 끝과 서로 지나는 데는 두꺼운 벽에만 세고, 낮은 벽이 지나는 데는 넓이만 뺀다. 두께의 일부만 겹친 두 벽은 부피만 한 번 센다', async () => {
    const types = ['두꺼운 벽', '묻힌 벽', '지나는 벽', '낮은 벽', '겹친 겹', '비스듬한 벽', '두 번 적은 벽'].map((name) => ({ name, material: '콘크리트' }));
    const { found } = await find({ storeys: [{ name: '1층', z: 0 }], types, walls: [
      wall([0, 0], 0, 20_000, 300, 0),
      // 50 묻힌 칸막이: 문(900 × 2100)
      wall([2000, 250], 90, 3050, 100, 1, { holes: [[100, 900, 0, 2100]] }),
      wall([5000, -2000], 90, 5000, 100, 2),
      wall([8000, -2000], 90, 5000, 400, 3, { high: 1000 }),
      wall([10_000, 290], 0, 4000, 100, 4),
      // 60°: 묻힌 만큼(두께의 가운데에서 75 ÷ sin 60°)을 뺀다
      wall([16_000, 200], 60, 3000, 100, 5),
      wall([0, 8000], 0, 4000, 200, 6, { holes: [[1000, 1000, 0, 2000]] }),
      wall([0, 8000], 0, 4000, 200, 6),
    ] });
    // 두꺼운 벽: 낮은 벽(400)이 더 두꺼워 0.4 × 1 m²를 내준다
    expect(sums(named(found, '두꺼운 벽'))).toEqual([20, 59.6, 59.6, 17.88]);
    expect(sums(named(found, '묻힌 벽'))).toEqual([3, 9, 7.11, 0.711]);
    expect(sums(named(found, '지나는 벽'))).toEqual([4.7, 14.1, 14.1, 1.41]);
    expect(sums(named(found, '낮은 벽'))).toEqual([5, 5, 5, 2]);
    expect(sums(named(found, '겹친 겹'))).toEqual([4, 12, 12, 1.08]);
    const long = 3 - 0.075 / Math.sin(Math.PI / 3);
    expect(sums(named(found, '비스듬한 벽')).slice(0, 2)).toEqual([long, long * 3].map(round));
    // 개구부를 한쪽에만 낸 같은 벽: 앞의 것 하나만
    expect([sums(named(found, '두 번 적은 벽')), found.survey.gone.size]).toEqual([[4, 12, 10, 2], 1]);
  });
});

describe('종류와 켜', () => {
  const LAYERS: House['types'] = [
    { name: '외벽', layers: [['벽돌', 90], ['단열재', 60], ['콘크리트', 150]] },
    { name: '측벽', layers: [['모르타르', 20], ['방습지', 0], ['콘크리트', 180]] },
    { name: '칸막이', layers: [['석고보드', 12.5], ['공기', 75, 'T'], ['합판', 12.5]] },
    { name: null, material: '벽돌' },
  ];
  /** 9 × 6 m 집: 남북은 외벽(남쪽은 첫 켜가, 북쪽은 끝 켜가 바깥), 동서는 끝 켜가 바깥인 측벽, 안에 칸막이 둘. 2층에는 외벽 하나 */
  const HOUSE: House = {
    storeys: [{ name: '1층', z: 0 }, { name: '2층', z: 3200 }],
    types: LAYERS,
    walls: [
      wall([0, 0], 0, 9000, 300, 0, { holes: [[1000, 1500, 900, 1200]], said: { Length: 9000, GrossSideArea: 27, NetSideArea: 25.2, NetVolume: 7.56 } }),
      wall([9000, 6000], 180, 9000, 300, 0, { sense: -1, said: { Length: 9000, GrossSideArea: 27, NetSideArea: 24, NetVolume: 8.1 } }),
      wall([9000, 300], 90, 5400, 200, 1, { sense: -1, said: { Width: 210 } }),
      wall([0, 5700], 270, 5400, 200, 1, { sense: -1 }),
      wall([4000, 300], 90, 5400, 100, 2),
      wall([4000, 3000], 0, 4800, 100, 2, { holes: [[500, 900, 0, 2100]] }),
      wall([6000, 1000], 90, 1000, 120, 3, { high: 1100 }),
      { ...wall([0, 0], 0, 9000, 300, 0, { said: { Length: 9000, GrossSideArea: 27, NetSideArea: 27, NetVolume: 8.1 } }), storey: 1 },
    ],
  };
  let o: Opened;
  let found: WallsFound;
  let board: WallBoard;
  beforeAll(async () => {
    ({ o, found } = await find(HOUSE));
    board = new WallBoard(found, o.index.lengthUnit);
  });

  it('바깥벽의 켜는 바깥에서 안으로, 안벽은 적힌 차례로 적는다. 반대로 놓인 벽과 쌓는 쪽을 모르는 벽을 말한다', async () => {
    expect(found.survey.kinds.map((k) => [k.mark, k.type, round(k.thick! * 1e3), k.order, k.turned, k.layers.map((l) => l.name).join('/')])).toEqual([
      // 2층의 벽은 홀로 서 있어 어느 쪽이 바깥인지 말하지 못한다
      ['WT1', '외벽', 300, 'out', 1, '벽돌/단열재/콘크리트'],
      ['WT2', '측벽', 200, 'out', 0, '콘크리트/방습지/모르타르'],
      ['WT3', '', 120, 'one', 0, ''],
      ['WT4', '칸막이', 100, 'inner', 0, '석고보드/공기층/합판'],
    ]);
    // 쌓는 쪽이 적히지 않은 켜, 이름이 같고 두께나 켜가 다른 것, 종류마다 하나인 짧은 Reference
    const shapes: House['types'] = [{ name: '벽', layers: [['가', 50], ['나', 100]], reference: 'A-2' }, { name: '벽', layers: [['나', 50], ['가', 100]], reference: 'A-10' }];
    const more = await find({ storeys: [{ name: '1층', z: 0 }], types: shapes, walls: [wall([0, 0], 0, 3000, 150, 0, { sense: 0 }), wall([0, 1000], 0, 3000, 150, 1), wall([0, 2000], 0, 3000, 150, 0, { bare: true })] });
    expect([more.found.survey.tagged, more.found.survey.kinds.map((k) => [k.mark, k.order, k.items.length])]).toEqual([true, [['A-2', 'unknown', 2], ['A-10', 'unknown', 1]]]);
    // 형상의 두께가 다르면 켜가 같아도 다른 종류이고, 켜의 합을 함께 적는다
    const thin = await find({ storeys: [{ name: '1층', z: 0 }], types: shapes.slice(0, 1), walls: [wall([0, 0], 0, 3000, 150, 0), wall([0, 1000], 0, 3000, 120, 0)] });
    expect([thin.found.survey.tagged, thin.found.survey.kinds.map((k) => round(k.thick! * 1e3)), new WallBoard(thin.found, thin.o.index.lengthUnit).counts.off]).toEqual([false, [150, 120], 1]);
  });

  it('CSV에는 켜와 층마다의 줄과 합이 있고, 파일의 수량이 다르면 그 수를 말한다', () => {
    const rows = board.csv();
    const at = (name: string): number => rows[0]!.indexOf(name);
    const pick = (r: (string | number | null)[]): (string | number | null)[] => ['구분', '번호', '켜의 재질', '켜의 두께 (mm)', '층', '개수', '길이 (mm)', '벽 넓이 (m²)', '개구부를 뺀 넓이 (m²)', '부피 (m³)', '파일 NetSideArea (m²)'].map((n) => r[at(n)]!);
    expect(rows.filter((r) => r[1] === 'WT1').map(pick)).toEqual([
      ['켜', 'WT1', '벽돌', 90, '', null, null, null, null, null, null],
      ['켜', 'WT1', '단열재', 60, '', null, null, null, null, null, null],
      ['켜', 'WT1', '콘크리트', 150, '', null, null, null, null, null, null],
      ['층', 'WT1', '', null, '1층', 2, 18000, 54, 52.2, 15.66, 49.2],
      ['층', 'WT1', '', null, '2층', 1, 9000, 27, 27, 8.1, 27],
      ['합계', 'WT1', '', null, '', 3, 27000, 81, 79.2, 23.76, 76.2],
    ]);
    // 북쪽 벽의 24는 27과 다르다. 측벽의 Width 210은 두께 200과 다르다
    expect(rows.filter((r) => r[0] === '합계').map((r) => r[at('비고')])).toEqual(['파일에 적힌 수량이 다른 벽 1개: NetSideArea', '파일에 적힌 것은 다름: Width 210', '', '']);
    expect(wallsText(board.counts, found).map((t) => t.split('.')[0])).toEqual(['1종류는 파일에 적힌 두께나 켜의 합이 형상의 두께와 다릅니다', '벽 1개는 파일에 적힌 수량이 형상과 다릅니다']);
  });

  /** 도면의 글과 선 */
  const words = (p: PlanCut) => [...p.signs!, ...p.tags!].flatMap((s) => s.texts);
  it('칸에는 켜를 적힌 두께대로 쌓은 그림과 층마다의 표가 있다. 글은 서로 겹치지 않고 칸막이 선이 지나지 않는다. DXF로도 적는다', () => {
    const [page] = toEnd(board.lay(WALL_PEN, { w: board.width(WALL_PEN), h: Infinity }))!;
    const texts = words(page!);
    expect(texts.map((t) => t.text)).toEqual(expect.arrayContaining(['WT1', '벽돌 90', '단열재 60', '방습지 (막)', '공기층 75', '바깥', '안', '두께 300', '27000', '79.2', '켜가 그림과 반대로 놓인 벽 1개', '안벽: 켜는 파일에 적힌 차례', '타입의 이름 없음']));
    // 그림은 종류마다 하나이고 높이가 켜의 합이다
    const strip = page!.elements.map((e) => e.lines[0]!.points.filter((_, i) => i % 2)).map((ys) => round(Math.max(...ys) - Math.min(...ys)));
    expect(strip).toEqual([300, 200, 120, 100]);
    const boxes = page!.signs!.flatMap((s) => s.lines).filter((l) => l.points.length === 4 && l.points[1] === l.points[3] && Math.abs(l.points[2]! - l.points[0]!) > 300);
    const over = texts.filter((t, i) => texts.some((u, j) => j > i && !t.turn && !u.turn && Math.abs(t.x - u.x) < (t.width + u.width) / 2 - 1 && Math.abs(t.y - u.y) < (t.height + u.height) / 2 - 1)).map((t) => t.text);
    const crossed = texts.filter((t) => !t.turn && boxes.some(({ points: [x0, y, x1] }) => Math.min(x0!, x1!) < t.x + t.width / 2 && Math.max(x0!, x1!) > t.x - t.width / 2 && Math.abs(y! - t.y) < t.height / 2 - 1)).map((t) => t.text);
    expect([over, crossed]).toEqual([[], []]);
    const dxf = planDxf(page!, 1e-3);
    expect(['IfcWall-IDEN', 'IfcWall-DIMS'].map((l) => dxf.includes(l))).toEqual([true, true]);
  });

  it('평면에는 이어진 같은 종류에 번호 하나씩 붙이고, 켜지 않은 도면은 그대로다. 절단 높이에 걸리지 않는 낮은 벽과 2층의 벽은 센다', async () => {
    const s = o.index.storeys[0]!;
    const job = planJob(planCutZ(s, o.index.shift), s.name, o.index.shift, 1e-3, storeyAbove(o.index, o.tree, s.id));
    const save = (walls?: boolean) => jobDxf(hostOf(o), job, false, true, () => false, { walls });
    const [plain, off, on] = [await save(), await save(false), await save(true)];
    expect([off!.text === plain!.text, plain!.text.includes('IfcWall-IDEN')]).toEqual([true, false]);
    // 남쪽과 북쪽의 외벽, 동쪽과 서쪽의 측벽은 떨어져 있고, 칸막이 둘은 이어졌다
    const marks = [...on!.text.matchAll(/\r\n +1\r\n(WT\d)\r\n/g)].map((m) => m[1]).sort();
    expect([marks, on!.counts.types]).toEqual([['WT1', 'WT1', 'WT2', 'WT2', 'WT4'], { said: 5, tight: 0, unseen: 2 }]);
  });
});
/** 줄마다 벽 두 토막 사이를 무엇이 채우는지(84차): 벽의 종류는 줄마다 하나라, 번호의 수가 곧 무리의 수다 */
describe('문설주 곁의 짧은 토막에만 남은 벽의 번호(85차)', () => {
  // 가로벽은 문을 빼면 세로벽에 붙은 토막(x 2018.5 ~ 2118.5)만 보이고, 다른 토막은 바깥벽에 묻혔다. 2층은 토막의 왼쪽을 긴 치수선이 지난다(x 2082.5 ~ 2182.5)
  const house: House = {
    storeys: [{ name: '1층', z: 0 }, { name: '2층', z: 3200 }],
    types: [{ name: '긴 벽', layers: [['콘크리트', 148.5]] }, { name: '토막', layers: [['벽돌', 302.5]] }, { name: '두꺼운 벽', layers: [['콘크리트', 362.5]] }, { name: '칸막이', layers: [['석고보드', 100]] }, { name: '둘째 토막', layers: [['벽돌', 257.5]] }],
    walls: [
      wall([0, 0], 0, 8160, 148.5, 0), wall([8160, 0], 90, 8540, 148.5, 0), wall([8160, 8540], 180, 8160, 148.5, 0), wall([0, 8540], 270, 8540, 148.5, 0), wall([2267, 118.5], 90, 8421.5, 148.5, 0),
      wall([0, 6068.5], 0, 2118.5, 302.5, 1, { holes: [[148.5, 1870, 0, 2100]] }),
      ...[wall([0, 0], 0, 8730, 362.5, 2), wall([8730, 362.5], 90, 9625, 362.5, 2), wall([8730, 10350], 180, 8730, 362.5, 2), wall([0, 9987.5], 270, 9625, 362.5, 2), wall([2282.5, 181.25], 90, 9987.5, 100, 3), wall([362.5, 2662.5], 0, 1850, 257.5, 4, { holes: [[0, 1720, 0, 3000]] })].map((w) => ({ ...w, storey: 1 })),
    ],
  };
  it('벽을 따라 비켜 지시선으로 잇는다. 끝은 도면에 보이는 제 토막에 닿고 어느 벽도 지나지 않으며, 다른 번호의 자리는 그대로다', async () => {
    const { o, found } = await find(house);
    const look = async (n: number): Promise<{ counts: unknown; at: (name: string) => number[][]; lead: number[][] }> => {
      const s = o.index.storeys[n]!;
      const out = (await jobDxf(hostOf(o), planJob(planCutZ(s, o.index.shift), s.name, o.index.shift, 1e-3, storeyAbove(o.index, o.tree, s.id)), false, true, () => false, { inside: true, walls: true }))!;
      // 도면층이 벽 번호인 것: 글의 자리와, 점이 둘뿐인 선
      const parts = out.text.slice(out.text.indexOf('ENTITIES')).split(/\r\n +0\r\n/).filter((e) => e.includes('\r\nIfcWall-IDEN\r\n')).map((e) => ({ kind: e.split('\r\n')[0]!, name: /\r\n +1\r\n([^\r]+)/.exec(e)?.[1], p: [10, 20, 11, 21].map((c) => Number(new RegExp(`\\r\\n +${c}\\r\\n([^\\r]+)`).exec(e)?.[1])) }));
      return { counts: out.counts.types, at: (name) => parts.filter((e) => e.name === named(found, name).mark).map((e) => (Number.isFinite(e.p[2]!) ? e.p.slice(2) : e.p.slice(0, 2))), lead: parts.filter((e) => e.kind === 'LINE').map((e) => e.p) };
    };
    for (const [n, name, said, box, wallX] of [[0, '토막', 2, [2018.5, 6068.5, 2118.5, 6371], 2118.5], [1, '둘째 토막', 3, [2082.5, 2662.5, 2182.5, 2920], 2182.5]] as const) {
      const { counts, at, lead } = await look(n);
      expect(counts, name).toMatchObject({ said, tight: 0 });
      const [[x, y]] = at(name) as [number[]];
      const ends = lead.filter((l) => [[l[0]!, l[1]!], [l[2]!, l[3]!]].some(([a, b]) => a! >= box[0] - 0.5 && a! <= box[2] + 0.5 && b! >= box[1] - 0.5 && b! <= box[3] + 0.5));
      expect([ends.length, x! < box[0], Math.hypot(x! - box[0], y! - box[1]) < 2500, ends.flatMap((l) => [l[0]!, l[2]!]).every((v) => v <= wallX + 0.5)], `${name} ${JSON.stringify([x, y, lead])}`).toEqual([1, true, true, true]);
    }
  });
});

describe('문이나 창을 사이에 두고 따로 그린 벽의 번호', () => {
  it('비스듬히 맞댄 끝도 두께보다 길어 벽의 면으로 본다. 지시선이 닿을 두 면의 가운데는 그 끝에서도 벽을 벗어나지 않는다', () => {
    // 두께 0.239, 안쪽 0.765 · 바깥 1.015, 한 끝은 0.25를 비스듬히 깎은 토막. 깎은 변(0.346)의 가운데에서 두께만큼 들어가면 바깥 면을 53 mm 벗어난다
    const loop = [0, 0, 0.239, 0, 0.239, 0.765, 0, 1.015];
    const faces = facesOf(loop, 0.239);
    const tips = faces.flatMap(({ at, n, d }) => [1, -1].map((s) => [at[0] + n[0] * d * s, at[1] + n[1] * d * s] as const));
    expect(faces.length).toBe(3);
    // 벽 안이거나 면 위: 가로는 0 ~ 0.239, 위는 깎은 줄 아래
    expect(tips.filter(([x, y]) => x < -1e-9 || x > 0.239 + 1e-9 || y < -1e-9 || y > 1.015 - (x * 0.25) / 0.239 + 1e-9)).toEqual([]);
  });
  const fit = (cls: string, x: number, long: number, over: Partial<FitRow> = {}): FitRow => ({ storey: 0, p: [x, 35], long, thick: 80, z: 0, high: 2100, cls, ...over });
  const one = (x: number, long: number, over: Partial<WallRow> = {}): WallRow => wall([x, 0], 0, long, 150, 0, over);
  /** 토막은 0 ~ 1000과 2000 ~ 3000(따로 적지 않으면). 둘째 토막의 자리와, 그 사이에 놓은 것, 번호의 수 */
  const rows: [string, WallRow[], FitRow[], number][] = [
    ['문', [one(2000, 1000)], [fit('IFCDOOR', 1010, 980)], 1],
    ['문과 곁의 창', [one(2000, 1000)], [fit('IFCDOOR', 1000, 600), fit('IFCWINDOW', 1600, 400, { z: 900, high: 1200 })], 1],
    ['절단 높이보다 낮은 문', [one(2000, 1000)], [fit('IFCDOOR', 1000, 1000, { high: 1000 })], 1],
    ['두 부품으로 이룬 문', [one(2000, 1000)], [fit('IFCDOOR', 1000, 1000, { parts: true })], 1],
    ['벽면에 붙은 미닫이문', [one(2000, 1000)], [fit('IFCDOOR', 950, 1100, { p: [950, -45], thick: 45 })], 1],
    ['문 없이 인방만', [one(2000, 1000), one(1000, 1000, { z: 2100, high: 700 })], [], 1],
    ['두께보다 짧은 토막까지 문 둘', [one(2000, 90), one(3090, 1000)], [fit('IFCDOOR', 1000, 1000), fit('IFCDOOR', 2090, 1000)], 1],
    ['문 곁에서 가로지르는 같은 벽', [one(2150, 1000), wall([2150, 0], 90, 1200, 150, 0)], [fit('IFCDOOR', 1000, 1000)], 1],
    // 한 벽이라고 말해 주는 것이 없다
    ['빈틈', [one(2000, 1000)], [], 2],
    ['문과 기둥', [one(2400, 1000)], [fit('IFCDOOR', 1000, 1000), fit('IFCCOLUMN', 2000, 400, { p: [2000, 0], thick: 150, high: 3000 })], 2],
    ['60 어긋난 줄', [wall([2000, 60], 0, 1000, 150, 0)], [fit('IFCDOOR', 1000, 1000)], 2],
    ['문 너머에서 꺾여 가는 벽', [wall([2150, 0], 90, 1200, 150, 0)], [fit('IFCDOOR', 1000, 1000)], 2],
    ['문 곁에서 가로지르는 다른 벽', [one(2100, 1000), wall([2100, 0], 90, 1200, 100, -1)], [fit('IFCDOOR', 1000, 1000)], 2],
  ];
  it('같은 줄이고 그 사이가 문 · 창 · 같은 벽으로 채워졌으면 하나만 붙이고 그 수를 말한다. 사이가 비었거나 다른 것이 있으면 저마다 붙인다. 돌린 도면도 같다', async () => {
    const house: House = {
      storeys: [{ name: '1층', z: 0 }],
      types: [...rows.map(([name]) => ({ name, layers: [['콘크리트', 150]] as [string, number][] })), { name: '다른 벽', layers: [['벽돌', 100]] }],
      walls: rows.flatMap(([, more], i) => [one(0, 1000), ...more].map((w) => ({ ...w, p: [w.p[0], w.p[1] + i * 4000] as P2, type: w.type === -1 ? rows.length : i }))),
      fits: rows.flatMap(([, , fits], i) => fits.map((f) => ({ ...f, p: [f.p[0], f.p[1] + i * 4000] as P2 }))),
    };
    const { o, found } = await find(house);
    // 두께보다 짧은 토막도 켜의 합과 맞는 쪽이 두께다: 줄마다 한 종류다
    expect(found.survey.kinds.map((k) => k.type).sort()).toEqual(house.types.map((t) => t.name).sort());
    const s = o.index.storeys[0]!;
    for (const turn of [0, 30]) {
      const job = planJob(planCutZ(s, o.index.shift), s.name, o.index.shift, 1e-3, storeyAbove(o.index, o.tree, s.id), undefined, turn);
      const out = (await jobDxf(hostOf(o), job, false, false, () => false, { walls: true }))!;
      const marks = [...out.text.matchAll(/\r\n +1\r\n(WT\d+)\r\n/g)].map((m) => m[1]);
      expect(rows.map(([name]) => [name, marks.filter((m) => m === named(found, name).mark).length])).toEqual(rows.map(([name, , , n]) => [name, n]));
      expect([out.counts.types, typesText(out.counts.types!)[1]![1]]).toEqual([{ said: 19, tight: 0, unseen: 1, once: 8 }, '그 가운데 8개는 문이나 창을 사이에 두고 같은 줄로 이어진 벽들에 하나만 붙인 것입니다.']);
    }
  });
});
