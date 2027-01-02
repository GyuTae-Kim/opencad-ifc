/**
 * 방마다의 전개도(89차 — interior.ts · interiorsheet.ts · interiormarks.ts)와 그것이 쓰는 방의 면(roomgauge.ts). 방과 벽과 개구부의 표(mm)에서 지은 집을 진짜 모델 워커로 읽고, 답은 그 표에서 손으로 냈다. 메뉴와 창은 planmore.test.ts, 도면 묶음은 drawset.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Counted, sheetPicks, type CutHost } from '../../src/app/cutjobs';
import { letterOf, type RoomViews, type WallView } from '../../src/app/interior';
import type { InteriorsFound } from '../../src/app/interiorjobs';
import { InteriorBoard, ordered } from '../../src/app/interiorsheet';
import { BOARD_PEN } from '../../src/app/joinerysheet';
import { toEnd } from '../../src/app/plancut';
import { roomsIn } from '../../src/app/roomjobs';
import { Visibility } from '../../src/app/visibility';
import { file, type Part } from './house';
import { opened, type Opened } from './modelcheck';
import { box, thermIfc, type ThermItem } from './thermhouse';

vi.mock('../../src/ifc/geom/jobs', async (load) => (await import('./roomy')).roomy(await load()));

const room = (g: number, name: string, x: number, y: number, w: number, d: number, h = 2700): Part => ({ g, name, cls: 'IFCSPACE', at: [x, y, 0], size: [w, d, h], tail: `'방',.ELEMENT.,.INTERNAL.,$` });
const wall = (g: number, x: number, y: number, w: number, d: number, cuts: [x: number, y: number, z: number, w: number, d: number, h: number][] = [], h = 3000): Part => ({ g, at: [x, y, 0], size: [w, d, h], cuts: cuts.map(([a, b, z, p, q, r], i) => ({ g: g * 10 + 5000 + i, at: [a, b, z], size: [p, q, r] })) });
const thing = (g: number, cls: string, x: number, y: number, z: number, w: number, d: number, h: number): Part => ({ g, cls, at: [x, y, z], size: [w, d, h] });
/**
 * 방 101: 안쪽 4000 × 3000(방 요소는 벽의 가운데 선까지 4200 × 3200). 남쪽에 문(500 ~ 1400)과 통로(2000 ~ 2900), 북쪽에 창(1000 ~ 2500, 900 ~ 2100). 서쪽 벽에 옷장, 북쪽 벽에 세면대, 가운데에 탁자, 벽 뒤에 상자
 * 방 102: 안쪽 3000 × 3000. 101과는 벽(4000 ~ 4200)으로 나뉘고, 103(3000 × 3000)과는 1.1 m 낮은 벽이 남쪽 2 m에만 있다
 */
const HOUSE: Part[] = [
  wall(1, -200, -200, 10600, 200, [[700, 0, 0, 900, 200, 2100], [2200, 0, 0, 900, 200, 2100]]),
  wall(2, -200, 3000, 10600, 200, [[1200, 0, 900, 1500, 200, 1200]]),
  wall(3, -200, 0, 200, 3000), wall(4, 4000, 0, 200, 3000), wall(5, 10200, 0, 200, 3000), wall(6, 7200, 0, 100, 2000, [], 1100),
  { g: 11, cls: 'IFCDOOR', object: '문', at: [500, -140, 0], size: [900, 80, 2100], tail: '$,2100.,900.,$,$,$' },
  { g: 12, cls: 'IFCWINDOW', object: '창', at: [1000, 3060, 900], size: [1500, 80, 1200], tail: '$,1200.,1500.,$,$,$' },
  thing(21, 'IFCFURNITURE', 0, 500, 0, 600, 1200, 2200), thing(22, 'IFCSANITARYTERMINAL', 3000, 2600, 700, 500, 400, 200),
  thing(23, 'IFCFURNITURE', 1800, 1300, 0, 800, 600, 750), thing(24, 'IFCFURNITURE', 1000, 3250, 0, 600, 400, 2000),
  room(31, '101', -100, -100, 4200, 3200), room(32, '102', 4200, 0, 3000, 3000), room(33, '103', 7300, 0, 2900, 3000),
];
const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
const hostOf = async (parts: Part[], rels?: [string, string][]): Promise<CutHost> => {
  const o = await opened(file(parts, rels ? { rels } : {}));
  all.push(o);
  return { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
};
const mm = (v: number): number => Math.round(v * 1e4) / 10 + 0;
const named = (f: InteriorsFound, no: string): RoomViews => f.rooms.find((r) => r.room.fact.number === no)!;
/** 글자 · 폭 × 높이 · 깊이가 바뀌는 자리 · 개구부들 */
const told = ({ letter, w, h, breaks, holes }: WallView): string => [`${letter} ${mm(w)}×${mm(h)}`, ...breaks.map((b) => `| ${mm(b)}`), ...holes.map((o) => `${o.kind?.mark ?? (o.open ? '벽 없음' : '통로')} ${o.box.map(mm)}`)].join(' ');
/** 요소마다 그린 선의 범위 */
const drawn = (v: WallView, like: RegExp): string[] => v.lines.filter((l) => like.test(l.layer)).map((l) => { const p = l.lines.flatMap((x) => x.points); const [x, z] = [0, 1].map((k) => p.filter((_, i) => i % 2 === k)); return `${l.layer} ${[Math.min(...x!), Math.min(...z!), Math.max(...x!), Math.max(...z!)].map(mm)}`; });

let host: CutHost;
let counted: Counted;
let found: InteriorsFound;
beforeAll(async () => {
  host = await hostOf(HOUSE, [['IFCRELFILLSELEMENT', '@5010,@11'], ['IFCRELFILLSELEMENT', '@5020,@12']]);
  counted = new Counted(host);
  found = (await counted.interiors(() => false))!;
});

describe('벽을 마주 본 그림', () => {
  it('위쪽 벽부터 시계 방향으로, 폭은 방 요소가 아니라 벽면 사이이고, 문과 창과 통로가 벽을 보는 사람의 왼쪽부터 놓인다', () => {
    expect(named(found, '101').views.map(told)).toEqual(['A 4000×2700 W1 1000,900,2500,2100', 'B 3000×2700', 'C 4000×2700 통로 1100,0,2000,2100 D1 2600,0,3500,2100', 'D 3000×2700']);
  });

  it('벽에 붙은 것만 그린다: 방 가운데의 탁자와 벽 뒤의 상자는 어느 그림에도 없고, 옷장은 옆에서 본 벽에는 없다', () => {
    expect(named(found, '101').views.map((v) => drawn(v, /Furn|Sanitary/))).toEqual([['IfcSanitaryTerminal 3000,700,3500,900'], [], [], ['IfcFurniture 500,0,1700,2200']]);
  });

  it('낮은 벽은 그 위를, 벽이 없는 데는 바닥까지 벽 없음으로 말한다. 통째로 트인 변은 그리지 않고 센다', async () => {
    expect(named(found, '102').views.map(told)[1]).toBe('B 3000×2700 벽 없음 0,0,1000,2700 벽 없음 1000,1100,3000,2700');
    const flat = await hostOf([wall(1, -200, -200, 7400, 200), wall(2, -200, 3000, 7400, 200), wall(3, -200, 0, 200, 3000), wall(4, 7000, 0, 200, 3000), room(31, '1', 0, 0, 4000, 3000), room(32, '2', 4000, 0, 3000, 3000)]);
    const open = (await new Counted(flat).interiors(() => false))!;
    expect(open.rooms.map((r) => [r.open, r.views.map(told)])).toEqual([[1, ['A 4000×2700', 'B 4000×2700', 'C 3000×2700']], [1, ['A 3000×2700', 'B 3000×2700', 'C 3000×2700']]]);
  });

  it('글자는 스물여섯을 넘으면 두 자다', () => {
    expect([0, 25, 26, 51, 52].map(letterOf)).toEqual(['A', 'Z', 'AA', 'AZ', 'BA']);
  });
});

/** 다각형(반시계)을 위로 민 방과, 그 변마다 바깥에 두께 200인 벽. 벽은 면 여섯의 상자가 아니라 돌려 놓은 상자다 */
const around = (poly: [number, number][], tops: number[]): Part[] => poly.flatMap(([x, y], i): Part[] => {
  const [p, q] = poly[(i + 1) % poly.length]!;
  const l = Math.hypot(p - x, q - y);
  const [u, v] = [(p - x) / l, (q - y) / l];
  return tops[i] ? [{ g: 100 + i, at: [x + v * 200, y - u * 200, 0], turn: (Math.atan2(v, u) * 180) / Math.PI, size: [l, 200, tops[i]!] }] : [];
});

describe('네모가 아닌 방', () => {
  // 방 요소는 상자뿐이라, ㄴ자는 상자 둘을 한 요소로 적지 못한다. 손으로 적은 다각형의 돌출로 바꿔 넣는다
  const shaped = (poly: [number, number][]): string => {
    const text = file([...around(poly, poly.map(() => 3000)), room(31, '101', 0, 0, 1000, 1000)]);
    const at = Math.max(...[...text.matchAll(/^#(\d+)=/gm)].map((m) => Number(m[1]))) + 1;
    const pts = [...poly, poly[0]!].map(([x, y], i) => `#${at + i}=IFCCARTESIANPOINT((${x}.,${y}.));`);
    const [line, area] = [at + pts.length, at + pts.length + 1];
    const solid = /#(\d+)=IFCEXTRUDEDAREASOLID\((#\d+),(#\d+,#\d+,2700\.)\);/.exec(text)!;
    return text.replace(solid[0], `${pts.join('\n')}\n#${line}=IFCPOLYLINE((${pts.map((_, i) => `#${at + i}`)}));\n#${area}=IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,#${line});\n#${solid[1]}=IFCEXTRUDEDAREASOLID(#${area},${solid[3]});`).replace(/(IFCAXIS2PLACEMENT2D\()#(\d+),\$\)/g, '$1#$2,$)');
  };
  const views = async (poly: [number, number][]): Promise<RoomViews> => {
    const o = await opened(shaped(poly));
    all.push(o);
    return (await new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c }).interiors(() => false))!.rooms[0]!;
  };

  it('ㄴ자 방에서 앞뒤로 물러난 두 벽은 한 그림이고 깊이가 바뀌는 데를 말한다. 벽에서 나온 기둥의 옆면은 그리지 않고 센다', async () => {
    const l = await views([[0, 0], [6000, 0], [6000, 3000], [3000, 3000], [3000, 5000], [0, 5000]]);
    expect(l.views.map(told)).toEqual(['A 6000×2700 | 3000', 'B 5000×2700 | 2000', 'C 6000×2700', 'D 5000×2700']);
    const pier = await views([[0, 0], [5000, 0], [5000, 3000], [2800, 3000], [2800, 2600], [2300, 2600], [2300, 3000], [0, 3000]]);
    expect([pier.views.map(told), pier.narrow]).toEqual([['A 5000×2700 | 2300 | 2800', 'B 3000×2700', 'C 5000×2700', 'D 3000×2700'], 2]);
  });

  it('비스듬한 벽은 제 길이로 따로 그리고, 둥근 벽은 이어 펴서 하나로 그린다', async () => {
    expect((await views([[0, 0], [4000, 0], [4000, 1000], [0, 4000]])).views.map(told)).toEqual(['A 5000×2700', 'B 1000×2700', 'C 4000×2700', 'D 4000×2700']);
    const arc = Array.from({ length: 11 }, (_, i): [number, number] => ((a) => [Math.round(2000 + 2000 * Math.cos(a)), Math.round(2000 + 2000 * Math.sin(a))])(((i + 1) * Math.PI) / 12));
    const round = await views([[0, 0], [4000, 0], [4000, 2000], ...arc, [0, 2000]]);
    // 곧은 두 벽 2 m씩과, 반지름 2 m의 반원을 열둘로 나눈 현
    expect([round.views.length, round.views[0]!.bent, round.views[0]!.w]).toEqual([2, true, expect.closeTo(4 + 12 * 4 * Math.sin(Math.PI / 24), 2)]);
  });
});

it('좁은 틈 너머의 벽에는 앞벽의 창이 나지 않는다: 마감표의 창도 하나다', async () => {
  // 두 방 사이에 0.4 m 샤프트. 창은 왼쪽 방의 동쪽 벽(4000 ~ 4200)에만 있다
  const shaft = await hostOf([wall(1, 4000, 0, 200, 3000, [[0, 1000, 900, 200, 1200, 1000]]), wall(2, 4600, 0, 200, 3000), wall(3, 0, -200, 9000, 200), wall(4, 0, 3000, 9000, 200), wall(5, -200, 0, 200, 3000), wall(6, 9000, 0, 200, 3000), thing(12, 'IFCWINDOW', 4060, 1000, 900, 80, 1200, 1000), room(31, '1', 0, 0, 4000, 3000), room(32, '2', 4800, 0, 4200, 3000)].map((p) => (p.g === 12 ? { ...p, tail: '$,1000.,1200.,$,$,$' } : p)), [['IFCRELFILLSELEMENT', '@5010,@12']]);
  const f = (await new Counted(shaft).interiors(() => false))!;
  expect(f.rooms.map((r) => r.views.map((v) => v.holes.length).join(''))).toEqual(['0100', '0000']);
  const { rooms, gauges } = (await roomsIn(shaft, () => false))!;
  expect(rooms.map((r) => [...gauges.get(r.id)!.marks.values()])).toEqual([[1], []]);
});

describe('종이와 평면', () => {
  const board = (): InteriorBoard => new InteriorBoard(found, host.index.lengthUnit);

  it('칸마다 아래의 줄은 벽의 끝과 개구부의 옆 사이, 왼쪽의 줄은 개구부의 밑과 위이고, 이어진 값을 더하면 전체다', () => {
    const [page] = toEnd(board().lay(BOARD_PEN, { w: 1000, h: Infinity }))!;
    const [north, , south, west] = page!.tags!.map((t) => t.texts.map((x) => x.text));
    expect([north, south, west]).toEqual([['1000', '1500', '1500', '4000', '900', '1200', '600', '2700', 'W1'], ['1100', '900', '600', '900', '500', '4000', '2100', '600', '2700', '개구부', 'D1'], ['3000', '2700']]);
    expect(page!.signs!.flatMap((s) => s.texts.map((t) => t.text)).filter((t) => /^(101|10[23]) 방 · 1층$|^벽 번호 W/.test(t)).length).toBe(2 * board().counts.views);
    // 층과 번호의 차례이고, 한 방만 고를 수 있다
    expect([ordered(found.rooms).map((r) => r.room.fact.number), new InteriorBoard(found, host.index.lengthUnit, [], [named(found, '103')]).counts]).toMatchObject([['101', '102', '103'], { rooms: 1, views: 4 }]);
    expect(board().csv().slice(1, 4)).toEqual([['1층', '101', '방', 'A', 4000, 2700, '', 'W1', 'WT1', ''], ['1층', '101', '방', 'B', 3000, 2700, '', '', 'WT1', ''], ['1층', '101', '방', 'C', 4000, 2700, 'D1', '', 'WT1', '']]);
  });

  it('평면의 표시는 제 벽 앞 방 안에 놓이고 뾰족한 쪽이 그 벽이다. 켜지 않은 평면은 그대로다', async () => {
    const pick = sheetPicks(host, { planned: null, narrow: false, turn: 0, grids: () => [] }, null, false, counted).picks[0]!;
    const [off, on] = await Promise.all([undefined, true].map(async (x) => (await pick.draw(false, () => false, false, false, false, false, false, x))!.dress(true)));
    expect([on!.counts.interiors, off!.counts.interiors, { ...on!.plan, signs: undefined, bounds: null }]).toEqual([{ said: 12, tight: 0, unseen: 0 }, undefined, { ...off!.plan, signs: undefined, bounds: null }]);
    const marks = on!.plan.signs!.slice(0, 4).map(({ lines, texts: [t] }) => ({ text: t!.text, x: t!.x, y: t!.y, tip: lines[0]!.points.slice(0, 2) }));
    // 101의 북 · 동 · 남 · 서
    expect(marks.map((m) => [m.text, Math.sign(Math.round(m.tip[0]! - m.x)), Math.sign(Math.round(m.tip[1]! - m.y))])).toEqual([['A', 0, 1], ['B', 1, 0], ['C', 0, -1], ['D', -1, 0]]);
    expect(marks.every((m) => m.x > 0 && m.x < 4000 && m.y > 0 && m.y < 3000)).toBe(true);
  });
});

describe('ㄷ자 방의 날개를 가르는 벽이 거의 다 문일 때(105차)', () => {
  // 안쪽 2750 × 2600에서 위 가운데(1000 ~ 1750, 1850 위)가 빠진 방. 날개 사이의 두 벽(200)은 350 떨어져 있다
  const walls = [[-200, -200, 3150, 200], [2750, 0, 200, 2800], [1550, 2600, 1200, 200], [1000, 1850, 750, 200], [1000, 2050, 200, 750], [-200, 2600, 1200, 200], [-200, 0, 200, 2600]] as const;
  /** 방 요소가 벽면에서 d만큼 들어온 것 */
  const inner = (d: number): [number, number][] => [[d, d], [2750 - d, d], [2750 - d, 2600 - d], [1750 + d, 2600 - d], [1750 + d, 1850 - d], [1000 - d, 1850 - d], [1000 - d, 2600 - d], [d, 2600 - d]];
  /** right는 문이 난 벽. flip이면 가로와 세로를 바꾼 집이고 방 요소가 벽면에서 inset만큼 들어온다 */
  const views = async (right: ThermItem, flip = false, inset = 0): Promise<string[]> => {
    const items = walls.map(([x, y, w, d]): ThermItem => ({ cls: 'WALL', storey: 0, ring: flip ? box(y, x, d, w) : box(x, y, w, d), h: 2900 }));
    const ring = flip ? inner(inset).map(([x, y]): [number, number] => [y, x]).reverse() : inner(15);
    const o = await opened(thermIfc({ storeys: [{ name: '1층', z: 0 }], items: [...items, right, { cls: 'SPACE', storey: 0, ring, h: 2700, name: '101' }] }));
    all.push(o);
    return (await new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c }).interiors(() => false))!.rooms[0]!.views.map(told);
  };
  it('문 너머로 보이는 다른 날개의 벽을 제 벽으로 보지 않는다', async () => {
    const ring = (y: number, d: number): [number, number][] => box(1550, y, 200, d);
    expect(await views({ cls: 'WALL', storey: 0, ring: ring(2050, 750), h: 2900, holes: [{ cls: 'DOOR', ring: ring(2060, 540), z: 0, h: 2100, name: 'd' }] })).toEqual(['A 2750×2700 | 1000 | 1750', 'B 2600×2700', 'C 750×2700', 'D 2750×2700', 'E 2600×2700', 'F 750×2700 D1 210,0,750,2100']);
  });
  it('개구부 요소 없이 벽의 형상에만 파인 문도 그렇다', async () => {
    const side = [[2050, 0], [2070, 0], [2070, 2100], [2600, 2100], [2600, 0], [2800, 0], [2800, 2900], [2050, 2900]] as const;
    expect(await views({ cls: 'WALL', storey: 0, ring: [], side: { ring: side.map(([x, z]): [number, number] => [x, z]), from: 1550, to: 1750 } }, true)).toEqual(['A 2600×2700', 'B 750×2700', 'C 2750×2700 | 1000 | 1750', 'D 2600×2700', 'E 750×2700 통로 0,0,530,2100', 'F 2750×2700']);
  });
  it('벽의 끝에 닿은 통로는 방 요소가 안으로 들어왔어도 벽면에서 시작하고, 10 mm 떨어진 문설주는 남긴다(106차)', async () => {
    const at = async (end: number): Promise<string> => (await views({ cls: 'WALL', storey: 0, ring: [], side: { ring: ([[2050, 0], [2070, 0], [2070, 2100], [end, 2100], [end, 0], [2800, 0], [2800, 2900], [2050, 2900]] as const).map(([x, z]): [number, number] => [x, z]), from: 1550, to: 1750 } }, true, 15))[4]!;
    expect([await at(2600), await at(2590)]).toEqual(['E 750×2700 통로 0,0,530,2100', 'E 750×2700 통로 10,0,530,2100']);
  });
});

it('좁은 틈(450)을 두고 마주 선 두 벽의 창은 저마다 제 벽의 그림에만 있다(115차)', async () => {
  // ㄷ자 방의 두 팔이 바깥의 폭 950인 틈을 사이에 두었다. 전에는 창의 높이와 자리가 겹쳐, 건너편 벽도 뚫린 것으로 보고 두 그림에 창이 둘씩 있었다
  const ring: [number, number][] = [[0, 0], [4000, 0], [4000, 3700], [2500, 3700], [2500, 1400], [1550, 1400], [1550, 3700], [0, 3700]];
  const window = (x: number, y: number, d: number, z: number, h: number, name: string) => ({ cls: 'WINDOW' as const, ring: box(x, y, 250, d), z, h, name });
  const walls: ThermItem[] = [box(-250, -250, 4500, 250), box(4000, 0, 250, 3700), box(-250, 0, 250, 3700), box(1800, 1400, 450, 250), box(2250, 3700, 2000, 250), box(-250, 3700, 2050, 250)].map((r) => ({ cls: 'WALL', storey: 0, ring: r, h: 3200 }));
  const o = await opened(thermIfc({ storeys: [{ name: '1층', z: 0 }], items: [...walls, { cls: 'WALL', storey: 0, ring: box(1550, 1400, 250, 2300), h: 3200, holes: [window(1550, 1700, 1400, 600, 1100, '왼쪽 창')] }, { cls: 'WALL', storey: 0, ring: box(2250, 1400, 250, 2300), h: 3200, holes: [window(2250, 1945, 950, 400, 1300, '오른쪽 창')] }, { cls: 'SPACE', storey: 0, name: '101', ring, h: 3000 }] }));
  const found = (await new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c }).interiors(() => false))!;
  o.c.dispose();
  expect(found.rooms[0]!.views.flatMap((v) => (v.holes.length ? [v.holes.map((h) => Math.round((h.box[2]! - h.box[0]!) * 1e3))] : []))).toEqual([[1400], [950]]);
});

it('좁은 틈 너머의 벽에 난 창을, 앞벽의 문 없는 통로로 보인다고 앞벽의 창으로 그리지 않는다. 겹벽의 안쪽 겹에 낸 자리로 보이는 창은 그린다(133차)', async () => {
  // 방은 벽의 가운데 선으로 그렸다
  const ring: [number, number][] = [[-75, -75], [4075, -75], [4075, 3775], [2325, 3775], [2325, 1475], [1475, 1475], [1475, 3775], [-75, 3775]];
  const hole = (cls: 'WINDOW' | 'NONE', x: number, y: number, d: number, z: number, h: number) => ({ cls, ring: box(x, y, 150, d), z, h, name: cls === 'NONE' ? undefined : '창' });
  const wall = (r: ReturnType<typeof box>, holes: ThermItem['holes'] = []): ThermItem => ({ cls: 'WALL', storey: 0, ring: r, h: 3200, holes });
  const items: ThermItem[] = [
    // ㄷ자 방: 왼쪽 팔의 창(1400 ~ 1550)과 700 너머의 벽(2250 ~ 2400)에 그보다 큰 통로
    wall(box(1400, 1400, 150, 2300), [hole('WINDOW', 1400, 2200, 550, 800, 950)]), wall(box(2250, 1400, 150, 2300), [hole('NONE', 2250, 2000, 900, 0, 2100)]),
    ...[box(-150, -150, 4300, 150), box(4000, 0, 150, 3700), box(1550, 1400, 700, 150), box(2250, 3700, 1900, 150), box(-150, 3700, 1700, 150), box(-150, 0, 150, 3700)].map((r) => wall(r)), { cls: 'SPACE', storey: 0, name: '101', ring, h: 3000 },
    // 네모난 방: 바깥 겹(150)의 창과 안쪽 겹(150)에 낸 같은 자리. 겹 사이가 250이라 창의 가운데에서 방까지 475
    wall(box(10_000, -550, 3000, 150), [{ cls: 'WINDOW', ring: box(11_000, -550, 900, 150), z: 800, h: 1200, name: '겹벽의 창' }]), wall(box(10_000, -150, 3000, 150), [{ cls: 'NONE', ring: box(10_950, -150, 1000, 150), z: 750, h: 1300 }]),
    ...[box(13_000, -550, 150, 3550), box(9850, -550, 150, 3550), box(9850, 3000, 3300, 150)].map((r) => wall(r)), { cls: 'SPACE', storey: 0, name: '102', ring: box(10_000, 0, 3000, 3000), h: 3000 },
  ];
  const o = await opened(thermIfc({ storeys: [{ name: '1층', z: 0 }], items }));
  const found = (await new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c }).interiors(() => false))!;
  o.c.dispose();
  expect(found.rooms.map((r) => r.views.flatMap((v) => v.holes.map((h) => `${v.letter} ${Math.round((h.box[2]! - h.box[0]!) * 1e3)}${h.kind ? ' 창' : ''}`)).sort())).toEqual([[expect.stringMatching(/ 550 창$/), expect.stringMatching(/ 900$/)], [expect.stringMatching(/ 900 창$/)]]);
});

it('벽에서 0.45 m 떨어진 기둥의 옆면을 건너편 벽의 것으로 보지 않는다: 15 mm 들여 그린 방도 벽면 사이로 잰다(123차)', async () => {
  // 전에는 기둥의 왼쪽 면을 왼쪽 벽의 바깥 면(−100)으로 옮기려다 귀가 뒤집혀, 온 방이 파일의 윤곽(3370 × 5420) 그대로 남았다
  const walls: ThermItem[] = [box(-100, -100, 3600, 100), box(3400, 0, 100, 5450), box(-100, 5450, 3600, 100), box(-100, 0, 100, 5450), box(450, 5300, 400, 150)].map((ring) => ({ cls: 'WALL', storey: 0, ring, h: 2700 }));
  const ring: [number, number][] = [[15, 15], [3385, 15], [3385, 5435], [865, 5435], [865, 5285], [435, 5285], [435, 5435], [15, 5435]];
  const o = await opened(thermIfc({ storeys: [{ name: '1층', z: 0 }], items: [...walls, { cls: 'SPACE', storey: 0, name: '101', ring, h: 2400 }] }));
  const found = (await new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c }).interiors(() => false))!;
  o.c.dispose();
  expect(found.rooms[0]!.views.map((v) => Math.round(v.w * 1e3))).toEqual([3400, 5450, 3400, 5450]);
});
