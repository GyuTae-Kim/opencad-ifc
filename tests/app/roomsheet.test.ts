/**
 * 방 마감표(82차 — roomgauge.ts · roomsheet.ts · src/ifc/model/rooms.ts). IFC는 손으로 적었고(mm) 형상과 관계는 진짜 모델 워커가 읽는다. 답은 표의 길이에서 손으로 셈했다.
 * 기운 천장과 트인 방은 기둥꼴의 그물을 바로 준다. 화면에서 저장하는 길은 planmore.test.ts, 겹친 파일은 drawfiles.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RoomFact } from '../../src/contracts';
import { jobDxf, type CutHost } from '../../src/app/cutjobs';
import { planDxf, planJob, storeyAbove } from '../../src/app/dxf';
import { BOARD_PEN } from '../../src/app/joinerysheet';
import { toEnd, type CutElement, type PlanCut } from '../../src/app/plancut';
import { roomsText } from '../../src/app/roomdlg';
import { gaugeRooms, type RoomGauge, type RoomIn } from '../../src/app/roomgauge';
import { roomsIn, type RoomsFound } from '../../src/app/roomjobs';
import { RoomBoard } from '../../src/app/roomsheet';
import { planCutZ } from '../../src/app/section';
import { Visibility } from '../../src/app/visibility';
import { file, type Opts, type Part } from './house';
import { opened, type Opened } from './modelcheck';

const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
const MM = { name: 'mm', toMetre: 1e-3 };
const hostOf = (o: Opened): CutHost => ({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c });
async function find(parts: Part[], opts?: Opts): Promise<{ o: Opened; found: RoomsFound }> {
  const o = await opened(file(parts, opts));
  all.push(o);
  return { o, found: (await roomsIn(hostOf(o), () => false))! };
}
const round = (v: number): number => Math.round(v * 1000) / 1000;
/** 바닥 · 둘레 · 걸레받이 · 천장의 낮은 데와 높은 데 · 벽 · 문과 창을 뺀 벽 · 천장 */
const sizes = (g: RoomGauge): number[] => [g.floor, g.around, g.skirt, g.low, g.high, g.gross, g.net, g.ceiling].map(round);

/** 방 요소의 뒤 속성 */
const room = (name: string, kind = 'INTERNAL'): string => `'${name}',.ELEMENT.,.${kind}.,$`;
/** 두 방과 그 사이의 벽: 왼쪽 방에 문과 창, 오른쪽 방에 둥근 창. 2층에 방 하나. 방 9는 부분 둘로 나뉘고, 방 12는 층의 연면적이다 */
const HOUSE: Part[] = [
  { g: 1, size: [9000, 200, 2700], cuts: [{ g: 501, at: [2000, 0, 900], size: [1500, 200, 1200] }, { g: 502, at: [6500, 0, 1400], size: [1000, 200, 1000], round: 500 }] },
  { g: 2, at: [0, 5800, 0], size: [9000, 200, 2700] },
  { g: 3, at: [0, 200, 0], size: [200, 5600, 2700] },
  { g: 4, at: [8800, 200, 0], size: [200, 5600, 2700] },
  // 칸막이: 문 하나와 문 없는 통로 하나
  { g: 5, at: [5000, 200, 0], turn: 90, size: [5600, 100, 2700], cuts: [{ g: 503, at: [1000, 0, 0], size: [900, 100, 2100] }, { g: 504, at: [3000, 0, 0], size: [1200, 100, 2200] }] },
  { g: 11, cls: 'IFCWINDOW', object: 'W1500', at: [2010, 60, 910], size: [1480, 80, 1180], tail: '$,1200.,1500.,$,$,$' },
  { g: 13, cls: 'IFCDOOR', object: '방문', at: [4990, 1210, 0], turn: 90, size: [880, 40, 2090], tail: '$,2100.,900.,$,$,$' },
  { g: 14, cls: 'IFCWINDOW', object: '둥근 창', at: [6150, 60, 1050], size: [700, 80, 700], tail: '$,1000.,1000.,$,$,$' },
  { g: 21, name: '102', cls: 'IFCSPACE', at: [5000, 200, 0], size: [3800, 5600, 2400], tail: room('침실'), sets: [['Pset_SpaceCoveringRequirements', [['FloorCovering', "IFCLABEL('장판')"], ['WallCovering', "IFCLABEL('=벽지')"]]]] },
  { g: 22, name: '101', cls: 'IFCSPACE', at: [200, 200, 0], size: [4700, 5600, 2400], tail: room('거실'), sets: [['수량', [['NetFloorArea', 'IFCAREAMEASURE(25.)'], ['Height', 'IFCLENGTHMEASURE(L9000)']]], ['Pset_SpaceCoveringRequirements', [['FloorCovering', "IFCLABEL('요구한 바닥')"]]]] },
  { g: 23, name: '201', cls: 'IFCSPACE', storey: 2, at: [200, 200, 0], size: [3000, 2000, 2400], tail: room('다락') },
  { g: 9, name: '큰 방', cls: 'IFCSPACE', storey: 2, at: [4000, 200, 0], size: [4000, 2000, 2400], tail: room('묶음') },
  { g: 24, name: '202-1', cls: 'IFCSPACE', storey: 0, at: [4000, 200, 3000], size: [2000, 2000, 2400], tail: room('부분') },
  { g: 12, name: '연면적', cls: 'IFCSPACE', size: [9000, 6000, 2400], tail: room('', 'GFA') },
  { g: 31, name: '마루', cls: 'IFCCOVERING', bare: true, tail: '$,.FLOORING.' },
  { g: 32, name: '이름', object: '석고보드', cls: 'IFCCOVERING', storey: 0, bare: true, tail: '$,.CEILING.' },
];
const RELS: Opts = { rels: [['IFCRELFILLSELEMENT', '@501,@11'], ['IFCRELFILLSELEMENT', '@502,@14'], ['IFCRELFILLSELEMENT', '@503,@13'], ['IFCRELCOVERSSPACES', '@22,(@31)'], ['IFCRELCONTAINEDINSPATIALSTRUCTURE', '(@32),@22'], ['IFCRELAGGREGATES', '@9,(@24)']] };

describe('방마다의 넓이와 둘레', () => {
  let made: Awaited<ReturnType<typeof find>>;
  let board: RoomBoard;
  beforeAll(async () => {
    made = await find(HOUSE, RELS);
    board = new RoomBoard(made.found, MM);
  });
  const of = (no: string): RoomGauge => made.found.gauges.get(made.found.rooms.find((r) => r.fact.number === no)!.id)!;

  it('바닥 · 둘레 · 벽 · 천장을 방의 형상에서 재고, 두 방 사이의 문은 양쪽에서, 둥근 창은 둥근 넓이로 벽에서 뺀다', () => {
    // 101: 4.7 × 5.6 × 2.4 m. 창 1.5 × 1.2, 문 0.9 × 2.1, 통로 1.2 × 2.2
    const [door, pass, side] = [0.9 * 2.1, 1.2 * 2.2, 20.6 * 2.4];
    expect(sizes(of('101'))).toEqual([26.32, 20.6, 18.5, 2.4, 2.4, side, side - 1.8 - door - pass, 26.32].map(round));
    expect(sizes(of('102'))).toEqual([21.28, 18.8, 16.7, 2.4, 2.4, 45.12, 45.12 - Math.PI / 4 - door - pass, 21.28].map(round));
    expect(['101', '102'].map((no) => [[...of(no).marks].map(([k, n]) => `${k.mark} ${n}`), of(no).passes, of(no).open, of(no).into + of(no).shy])).toEqual([[['D1 1', 'W1 1'], 1, 0, 0], [['D1 1', 'W2 1'], 1, 0, 0]]);
  });

  it('부분으로 나뉜 방은 부분만, 층의 연면적은 빼고 센다. 붙인 마감 요소가 방의 속성보다 먼저다', () => {
    const { rooms, parted, gross } = made.found;
    expect([rooms.map((r) => r.fact.number).sort(), parted, gross]).toEqual([['101', '102', '201', '202-1'], 1, 1]);
    expect(rooms.filter((r) => /^10/.test(r.fact.number)).map((r) => r.fact.covers)).toEqual([{ floor: '장판', wall: '=벽지' }, { floor: '마루', ceiling: '석고보드' }]);
  });

  it('층마다의 합과 전체의 합을 적고, 파일의 수량이 다르면 둘 다 적고 다르다고 말한다. 평면에 적는 넓이는 그 두 값 가운데 하나다', async () => {
    const rows = board.csv();
    const at = (name: string): number => rows[0]!.indexOf(name);
    const pick = (r: (string | number | null)[]): (string | number | null)[] => [r[0]!, r[at('층')]!, r[at('번호')]!, ...['바닥 넓이 (m²)', '둘레 (mm)', '벽 넓이 (m²)', '천장 높이(낮은 데) (mm)', '파일 NetFloorArea (m²)', '비고'].map((n) => r[at(n)]!)];
    expect(rows.slice(1).map(pick)).toEqual([
      ['방', '1층', '101', 26.32, 20600, 49.44, 2400, 25, '파일과 다름: NetFloorArea · 문 없는 통로 1곳'],
      ['방', '1층', '102', 21.28, 18800, 45.12, 2400, null, '문 없는 통로 1곳'],
      ['층 합계', '1층', '', 47.6, 39400, 94.56, null, null, ''],
      // 2층의 방 곁에는 벽이 없다
      ['방', '2층', '201', 6, 10000, 24, 2400, null, '곁에 벽이 없어 옆면을 모두 셈'],
      ['방', '2층', '202-1', 4, 8000, 19.2, 2400, null, '곁에 벽이 없어 옆면을 모두 셈'],
      ['층 합계', '2층', '', 10, 18000, 43.2, null, null, ''],
      ['전체 합계', '', '', 57.6, 57400, 137.76, null, null, ''],
    ]);
    expect(roomsText(board.counts, made.found, MM).map((t) => t.split('.')[0])).toEqual(['방 1개는 파일에 적힌 수량이 형상과 다릅니다', '방 2개는 곁에 벽이 없어 옆면을 모두 벽 넓이로 셌습니다', '부분으로 나눠 적은 방 1개는 그 부분만 셌습니다', '층의 연면적을 적은 방 요소 1개는 넣지 않았습니다']);
    const { o } = made;
    const s = o.index.storeys[0]!;
    const plan = (await jobDxf(hostOf(o), planJob(planCutZ(s, o.index.shift), s.name, o.index.shift, 1e-3, storeyAbove(o.index, o.tree, s.id)), false, false, () => false))!;
    const words = [...plan.text.matchAll(/\r\n +1\r\n([^\r]*)\r\n/g)].map((m) => m[1]!.replace(/\\U\+([0-9A-F]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))));
    expect(words.filter((t) => /NetFloorArea|21\.28/.test(t))).toEqual(['자른 윤곽 21.28 m²', 'NetFloorArea 25 m²']);
  });

  /** 쪽마다 글들(위에서부터, 왼쪽부터) */
  const texts = (pages: PlanCut[]): string[][] => pages.map((p) => p.signs!.flatMap((s) => s.texts).sort((a, b) => b.y - a.y || a.x - b.x).map((t) => t.text));
  it('DXF 한 장에 모두 적는다. 글은 제 칸 안에 있고 서로 겹치지 않는다. 종이가 짧으면 머리줄과 층의 이름을 다시 적어 잇고, 좁으면 꺾고 줄이다가 그래도 넘치면 놓지 않는다', () => {
    const w = board.width(BOARD_PEN);
    const [page] = toEnd(board.lay(BOARD_PEN, { w, h: Infinity }))!;
    const { lines, texts: words } = page!.signs![0]!;
    const seen = texts([page!])[0]!;
    expect(seen).toEqual(expect.arrayContaining(['101', '26.32', '파일 25', '거실', 'D1', 'W1', '마루', '석고보드', '47.6', '57.6']));
    expect(planDxf(page!, 1e-3)).toContain('IfcSpace-IDEN');
    // 칸막이 선이 글을 지나지 않는다
    const crossed = words.filter((t) => lines.some(({ points: [x0, y0, x1, y1] }) => Math.min(x0!, x1!) < t.x + t.width / 2 - 1 && Math.max(x0!, x1!) > t.x - t.width / 2 + 1 && Math.min(y0!, y1!) < t.y + t.height / 2 - 1 && Math.max(y0!, y1!) > t.y - t.height / 2 + 1));
    const over = words.filter((t, i) => words.some((u, j) => j > i && Math.abs(t.x - u.x) < (t.width + u.width) / 2 - 1 && Math.abs(t.y - u.y) < (t.height + u.height) / 2 - 1));
    expect([crossed, over]).toEqual([[], []]);
    // 2층의 첫 방에서 넘친다
    const many = texts(toEnd(board.lay(BOARD_PEN, { w, h: 3.3 }))!);
    expect(many.map((l) => [l.filter((t) => /^바닥 넓이/.test(t)).length, l.filter((t) => t.includes('(이어서)')).length])).toEqual([[1, 0], ...many.slice(1).map(() => [1, expect.any(Number)])]);
    expect([many.length > 1, many.flat().filter((t) => /^(101|102|201|202-1)$/.test(t)).sort()]).toEqual([true, ['101', '102', '201', '202-1']]);
    const narrow = (part: number): number | null => toEnd(board.lay({ ...BOARD_PEN, least: 0.64 }, { w: w * part, h: Infinity }))?.[0]!.signs![0]!.texts[0]!.height ?? null;
    expect([narrow(1), narrow(0.6)! < narrow(1)!, narrow(0.2)]).toEqual([100, true, null]);
  });
});

type P2 = [number, number];
/** 평면의 다각형(반시계, m)을 z에서 자리마다의 높이까지 올린 닫힌 그물 */
function prism(id: number, layer: string, poly: P2[], top: (p: P2) => number, z = 0): CutElement {
  const n = poly.length;
  const points = [...poly.map(([x, y]) => [x, y, z]), ...poly.map(([x, y]) => [x, y, top([x, y])])];
  // 볼록하지 않은 바닥은 첫 점에서 모두 보이는 것만 준다
  const fan = poly.slice(2).map((_, i) => [0, i + 1, i + 2]);
  const sides = poly.flatMap((_, i) => ((j) => [i, j, j + n, i, j + n, i + n])((i + 1) % n));
  const indices = [...fan.flatMap(([a, b, c]) => [a!, c!, b!]), ...fan.flatMap(([a, b, c]) => [a! + n, b! + n, c! + n]), ...sides];
  const box = [0, 1, 2].map((k) => points.map((p) => p[k]!));
  return { id, layer, empty: layer === 'IfcSpace', meshes: [{ positions: Float32Array.from(points.flat()), indices: Uint32Array.from(indices), closed: true }], bbox: [...box.map((v) => Math.min(...v)), ...box.map((v) => Math.max(...v))] };
}
const rect = (x0: number, y0: number, x1: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const wall = (id: number, x0: number, y0: number, x1: number, y1: number, z = 0, high = 3, layer = 'IfcWall'): CutElement => prism(id, layer, rect(x0, y0, x1, y1), () => high, z);
const fact = (id: number): RoomFact => ({ id, number: String(id), name: '', said: {}, covers: {} });
const gauge = (poly: P2[], top: (p: P2) => number, walls: CutElement[], bare: Parameters<typeof gaugeRooms>[2] = []): RoomGauge => {
  const one: RoomIn = { id: 1, fact: fact(1), shape: prism(1, 'IfcSpace', poly, top), floor: { key: 'a', name: '1층', z: 0 } };
  return toEnd(gaugeRooms([one], new Map(), bare, walls)).get(1)!;
};
/** 5 × 4 m 방을 벽면에서 두르는 벽 셋(동쪽이 비었다) */
const THREE = [wall(2, -0.2, -0.2, 5, 0), wall(3, -0.2, 4, 5, 4.2), wall(4, -0.2, 0, 0, 4)];

describe('방의 꼴(손셈)', () => {
  it('기운 천장은 그 면을 따라 재고, 바닥은 위에서 본 넓이다. 평면의 윤곽이 바닥보다 좁으면 그 넓이도 준다', () => {
    // 서쪽 0.6 m에서 동쪽 3.1 m로: 5 m에 2.5 m 오른다. 1.2 m 높이의 윤곽은 x = 1.2부터다
    const g = gauge(rect(0, 0, 5, 4), ([x]) => 0.6 + x / 2, [...THREE, wall(5, 5, -0.2, 5.2, 4.2)]);
    expect([...sizes(g), round(g.contour!), g.into + g.shy, g.open]).toEqual([20, 18, 18, 0.6, 3.1, round(2 * 9.25 + 2.4 + 12.4), round(2 * 9.25 + 2.4 + 12.4), round(20 * Math.sqrt(1.25)), 15.2, 0, 0]);
  });

  it('벽 없이 트인 변은 벽에서 빼고 길이를 준다. 그 위에 벽이 걸쳐 있으면 밑만 통로로 뺀다', () => {
    const flat = (): number => 2.5;
    const [open, hung] = [THREE, [...THREE, wall(5, 5, 0, 5.1, 4, 2.1)]].map((l) => gauge(rect(0, 0, 5, 4), flat, l)) as [RoomGauge, RoomGauge];
    expect([open.gross, open.net, open.skirt, open.open, open.passes].map(round)).toEqual([35, 35, 14, 4, 0]);
    expect([hung.gross, hung.net, hung.skirt, hung.open, hung.passes].map(round)).toEqual([45, 45 - 4 * 2.1, 14, 0, 1]);
    // 1 m 높이의 난간벽 위만 트였다. 걸레받이는 난간벽을 따라 잇는다
    const low = gauge(rect(0, 0, 5, 4), flat, [...THREE, wall(5, 5, 0, 5.1, 4, 0, 1)]);
    expect([low.gross, low.net, low.skirt, low.open].map(round)).toEqual([39, 39, 18, 4]);
    // 유리벽으로 막힌 변은 트인 데가 아니고, 그 넓이는 창처럼 뺀다
    const glass = gauge(rect(0, 0, 5, 4), flat, [...THREE, wall(5, 5, 0, 5.05, 4, 0, 3, 'IfcCurtainWall')]);
    expect([glass.gross, glass.net, glass.glass, glass.open, glass.skirt].map(round)).toEqual([45, 35, 10, 0, 18]);
  });

  it('천장이 기울어 걸친 벽이 일부에서만 보여도 통로이고, 그 자리의 천장보다 높이 걸친 벽은 없는 것이다. 걸친 벽을 토막으로 나눠 적어도 통로는 하나다', () => {
    // 남쪽 2.8 m에서 북쪽 2.0 m로: 2.2 m에 걸친 벽은 y = 3까지만 보인다. y가 0.5까지는 벽이 바닥까지 있다
    const slope = ([, y]: P2): number => 2.8 - y / 5;
    const side = wall(5, 5, -0.2, 5.1, 0.5);
    const sums = (g: RoomGauge): number[] => [g.gross, g.net, g.skirt, g.open, g.passes].map(round);
    const all = 5 * 2.8 + 5 * 2 + 2 * 4 * 2.4;
    // 비운 넓이: 0.5 ~ 3 m는 2.2, 3 ~ 4 m는 천장(2.2 ~ 2.0)까지
    const free = 2.5 * 2.2 + 2.1;
    const seen = [round(all), round(all - free), 14.5, 0, 1];
    expect(sums(gauge(rect(0, 0, 5, 4), slope, [...THREE, side, wall(6, 5, 0.5, 5.1, 4.2, 2.2)]))).toEqual(seen);
    expect(sums(gauge(rect(0, 0, 5, 4), slope, [...THREE, side, wall(6, 5, 0.5, 5.1, 2, 2.2), wall(7, 5, 2, 5.1, 4.2, 2.2)]))).toEqual(seen);
    // 북쪽의 반(2 ~ 4 m)에만 2.5 m에 걸친 벽: 천장이 2.4 m 아래라 보이지 않는다
    const lost = 1.5 * 2.55 + 2 * 2.2;
    expect(sums(gauge(rect(0, 0, 5, 4), slope, [...THREE, side, wall(6, 5, 2, 5.1, 4.2, 2.5)]))).toEqual([round(all - lost), round(all - lost), 14.5, 3.5, 0]);
  });

  it('창턱이 꼭 단면의 높이(1.2 m)인 창의 밑은 벽이다. 천장에 닿지 않는 칸막이는 제 높이까지만 벽이다', () => {
    const flat = (): number => 2.5;
    const parts = [wall(5, 5, -0.2, 5.2, 1.5), wall(6, 5, 2.5, 5.2, 4.2), wall(7, 5, 1.5, 5.2, 2.5, 0, 1.2), wall(8, 5, 1.5, 5.2, 2.5, 2.2, 3)];
    const points = [5, 5.2].flatMap((x) => [1.5, 2.5].flatMap((y) => [1.2, 2.2].flatMap((z) => [x, y, z])));
    const g = gauge(rect(0, 0, 5, 4), flat, [...THREE, ...parts], [{ points, wall: parts[0]!, empty: true }]);
    expect([g.gross, g.net, g.skirt, g.open, g.passes].map(round)).toEqual([45, 44, 18, 0, 1]);
    const half = gauge(rect(0, 0, 5, 4), flat, [...THREE, wall(5, 5, 0, 5.1, 4, 0, 2)]);
    expect([half.gross, half.net, half.skirt, half.open, half.short].map(round)).toEqual([43, 43, 18, 0, 4]);
    // 천장에 0.1 m 안으로 다가간 벽은 닿은 것이다
    expect(round(gauge(rect(0, 0, 5, 4), flat, [...THREE, wall(5, 5, 0, 5.1, 4, 0, 2.45)]).gross)).toBe(45);
  });

  it('벽의 가운데 선까지 그린 방과 마감만큼 들인 방은 벽면과 얼마나 다른지 말한다. 벽의 속을 지나는 데는 트인 데가 아니다', () => {
    const off = (d: number, walls: CutElement[]): number[] => ((g) => [round(g.into), round(g.shy), round(g.open), round(g.around)])(gauge(rect(-d, -d, 5 + d, 4 + d), () => 2.5, walls));
    const four = [...THREE, wall(5, 5, -0.2, 5.2, 4.2)];
    expect([off(0, four), off(0.1, four), off(-0.02, four)]).toEqual([[0, 0, 0, 18], [0.1, 0, 0, 18.8], [0, 0.02, 0, 17.84]]);
    // 동쪽이 트였으면 두 옆벽의 속을 뺀 4 m
    expect(off(0.1, [wall(2, -0.2, -0.2, 6, 0), wall(3, -0.2, 4, 6, 4.2), wall(4, -0.2, 0, 0, 4)])[2]).toBe(4);
  });

  it('어느 변은 벽 속으로 들어가고 다른 변은 벽면에 못 미친 방은 둘 다 말한다. 이름이 다른 적힌 높이도 둘 다 적는다(100차)', () => {
    // 서쪽은 0.1 m 들어가고 동쪽은 0.15 m 못 미친다. 다른 방은 들어가기만 한다
    const four = [...THREE, wall(5, 5, -0.2, 5.2, 4.2)];
    const both = gauge(rect(-0.1, 0, 4.85, 4), () => 2.5, four);
    const deep = gauge(rect(-0.05, 0, 5, 4), () => 2.5, four);
    expect([both, deep].map((g) => [round(g.into), round(g.shy)])).toEqual([[0.1, 0.15], [0.05, 0]]);
    const room = (id: number, said: RoomFact['said'] = {}): RoomIn => ({ id, fact: { ...fact(id), said }, shape: null, floor: null });
    const found = { area: { symbol: 'm²', toSI: 1 }, survey: { kinds: [] }, parted: 0, gross: 0, twins: 0, mute: [], rooms: [room(1, { height: [{ name: 'FinishCeilingHeight', value: 2.2 }, { name: 'Height', value: 2.8 }] }), room(2)], gauges: new Map([[1, both], [2, deep]]) } as unknown as RoomsFound;
    const own = new RoomBoard(found, MM);
    const [page] = toEnd(own.lay(BOARD_PEN, { w: own.width(BOARD_PEN), h: Infinity }))!;
    const words = page!.signs![0]!.texts.map((t) => t.text).join(' ');
    expect(['벽 속으로 100까지 들어감', '벽면에서 150까지 떨어짐', '파일 2200', '파일 2800', 'FinishCeilingHeight · Height'].filter((t) => !words.includes(t))).toEqual([]);
    expect(roomsText(own.counts, found, MM).slice(1, 3).map((t) => t.split('. ')[0])).toEqual(['방 2개는 윤곽이 벽 속으로 들어갔습니다(가장 깊은 데 100 mm)', '방 1개는 윤곽이 벽면에 못 미칩니다(가장 먼 데 150 mm)']);
  });
});
