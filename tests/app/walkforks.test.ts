/**
 * 나가는 길이 갈라지는 데(98차 — walkforks.ts · walksolve.ts): 처음부터 길이 하나뿐인 거리, 막다른 거리, 겹치지 않는 둘째 길, 두 나가는 데의 사이, 계단으로 밖까지. 답은 표(mm)에서 손으로 셈한 것이다.
 * 방이 많은 층의 셈을 지키는 것: 나눠 담은 도형이 하나씩 센 것과 같은 답을 하고, 긴 복도에서 물은 수가 복도의 길이만큼만 는다. 무작위 견줌은 저장소에 넣지 않았다
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ExpressId } from '../../src/contracts';
import { checksMade } from '../../src/app/checkdlg';
import { Counted, floorsBy, type CutHost } from '../../src/app/cutjobs';
import { Cover, Mass, outlineOf, segsOf } from '../../src/app/planarea';
import { toEnd } from '../../src/app/plancut';
import { drive } from '../../src/app/sheetset';
import { Shelf, type Box } from '../../src/app/shelf';
import { Visibility } from '../../src/app/visibility';
import { lineOf, walksMade } from '../../src/app/walkdlg';
import { cutsTo, gatesTo } from '../../src/app/walkforks';
import { walkOut, type WalkRoom, type WalksFound, type WalkSite, type Way } from '../../src/app/walkjobs';
import { farthest, Field, partedAt, Sight, spread, Web, type Spot } from '../../src/app/walkmath';
import { funnelText, gateText, WALK_PEN, wayArt, type WayRoom } from '../../src/app/walksheet';
import { opened, type Opened } from './modelcheck';
import { box, wall, walkIfc, type Hole, type Level, type P2, type Thing } from './walkhouse';

const H = Math.hypot;
const no = (): boolean => false;
const rand = (s: number) => (): number => ((s = (s * 48271) % 2147483647), s / 2147483647);

it('이어 묶어 본 도형은 토막을 하나씩 센 것과 같은 답을 하고, 나눠 담은 도형과의 넓이도 같다', () => {
  const r = rand(11);
  const off: number[] = [];
  for (let k = 0; k < 6; k++) {
    // 같은 높이에 늘어선 네모와 세모들. 끊긴 것도 섞는다
    const segs = Array.from({ length: 60 }, () => ((x, y, w) => segsOf(r() < 0.8 ? [x, y, x + w, y, x + w, y + 2, x, y + 2] : [x, y, x + w, y, x + w / 2, y + 2]))(Math.round(r() * 200) / 2, Math.round(r() * 6) / 2, 1 + r() * 4)).flat();
    if (k > 3) segs.splice(40, 4);
    const cover = new Cover(segs);
    const slow = (x: number, y: number): boolean => {
      let n = 0;
      for (let i = 0; i < segs.length; i += 4) {
        const [x0, y0, x1, y1] = segs.slice(i, i + 4) as [number, number, number, number];
        if (y0 <= y !== y1 <= y && x0 + ((x1 - x0) * (y - y0)) / (y1 - y0) > x) n += y1 > y0 ? 1 : -1;
      }
      return n > 0;
    };
    for (let i = 0; i < 200; i++) {
      const [x, y] = i % 2 ? [r() * 105, r() * 6] : [segs[Math.floor(r() * 50) * 4]!, segs[Math.floor(r() * 50) * 4 + 1]!];
      if (cover.has(x, y) !== slow(x, y)) off.push(k);
    }
    if (k > 3) continue;
    const room = segsOf([20, 1, 28, 1, 28, 4, 20, 4]);
    const mass = new Mass(segs);
    // 방 하나와 견줄 때 온 층을 보지 않는다
    if (mass.in([20, 1, 28, 4]).length > segs.length / 4) off.push(-k);
    const [a, b] = [segs, mass].map((s) => toEnd(outlineOf([room, s], (has) => has(0) && !has(1)))!.reduce((sum, v, i, l) => sum + (i % 4 ? 0 : v * l[i + 3]! - l[i + 2]! * l[i + 1]!), 0) / 2);
    if (Math.abs(a! - b!) > 1e-4) off.push(k + 0.5);
  }
  expect(off).toEqual([]);
});

it('기둥이 늘어선 긴 복도에서 가장 먼 자리를 찾느라 묻는 수는 복도의 길이만큼만 는다', () => {
  const asked = (n: number): number => {
    // 폭 2 m, 4 m마다 양쪽에 폭 0.4 · 깊이 0.3의 기둥
    const side = (k: number): number[] => [4 * k + 2, 0, 4 * k + 2, 0.3, 4 * k + 2.4, 0.3, 4 * k + 2.4, 0];
    const low = Array.from({ length: n }, (_, k) => side(k)).flat();
    const ring = [0, 0, ...low, 4 * n, 0, 4 * n, 2, ...Array.from({ length: low.length / 2 }, (_, i) => [4 * n - low[i * 2]!, 2 - low[i * 2 + 1]!]).flat(), 0, 2];
    const sight = new Sight([ring]);
    const spots: Spot[] = [...[0, 4 * n].map((x, goal): Spot => ({ at: [x, 1], area: 0, to: [], goal })), ...sight.horns().map((h): Spot => ({ at: h.at, area: 0, to: [], bend: [h.prev, h.next] }))];
    const web = new Web([sight], spots);
    const spy = vi.spyOn(Field.prototype, 'from');
    const got = toEnd(farthest(new Field(sight, 0, spots, toEnd(spread(web))), [ring]))!;
    const { length } = spy.mock.calls;
    spy.mockRestore();
    // 두 끝에서 가장 먼 자리는 한가운데의 벽이다
    expect(Math.abs(got.at[0] - 2 * n)).toBeLessThan(0.5);
    return length;
  };
  const [one, two] = [asked(20), asked(40)];
  expect([two < 400, two < one * 3]).toEqual([true, true]);
});

it('두 방의 가장 먼 자리가 벽을 두고 붙어 있어도, 글은 제 자리에 더 가깝거나 지시선이 남의 자리를 지나지 않는다', () => {
  // 0.8 m 떨어진 두 동그라미(글의 높이 1 m). 왼쪽 자리의 왼쪽은 막혀 있다
  const spots: P2[] = [[0, 0], [0.8, 0]];
  const set: WayRoom = { said: new Shelf<Box>(), rings: new Shelf<Box>(), words: new Shelf<Box>(), leads: new Shelf<Box>(), hard: new Shelf<Box>(), area: [-30, -30, 30, 30] };
  for (const [x, y] of spots) set.rings!.add([x - 0.35, y - 0.35, x + 0.35, y + 0.35], [x - 0.35, y - 0.35, x + 0.35, y + 0.35]);
  for (let y = -6; y <= 6; y += 0.5) set.hard.add([-30, y, -1, y], [-30, y, -1, y]);
  const off = spots.map(([x, y], i) => {
    const { signs, fits } = wayArt({ points: [[x, y], [x, -20]] } as unknown as Way, (p) => p, `10${i} 4.93 m`, 1, WALK_PEN, set, 1 as ExpressId);
    const t = signs[0]!.texts[0]!;
    const far = ([cx, cy]: P2): number => H(Math.max(Math.abs(cx - t.x) - t.width! / 2, 0), Math.max(Math.abs(cy - t.y) - 0.6, 0));
    const line = signs.find((s) => !s.bold)?.lines[0]!.points;
    const [ox, oy] = spots[1 - i]!;
    // 지시선이 있으면 다른 동그라미를 지나지 않는지, 없으면 제 것이 더 가까운지
    return fits && (line ? Array.from({ length: 50 }, (_, k) => H(line[0]! + ((line[2]! - line[0]!) * k) / 49 - ox, line[1]! + ((line[3]! - line[1]!) * k) / 49 - oy)).every((d) => d > 0.3) : far(spots[i]!) <= far(spots[1 - i]!));
  });
  expect(off).toEqual([true, true]);
});

it('밖까지의 모든 길이 지나는 점 가운데 밖에 가장 가까운 것을 찾는다', () => {
  // 0(밖) - 1 - 2 - (3, 4로 갈라졌다가) - 5 - 6 - 7, 8은 이어지지 않음
  const to = [[1], [0, 2], [1, 3, 4], [2, 5], [2, 5], [3, 4, 6], [5, 7], [6], []];
  expect([[...gatesTo(to, () => true)], [...gatesTo(to, (n) => n > 4)]]).toEqual([[-1, -1, 1, 1, 1, 1, 1, 1, -2], [-1, -1, -1, -1, -1, -1, 5, 5, -2]]);
  // 저에게 가장 가까운 것부터 차례로
  expect([...cutsTo(to)]).toEqual([-1, -1, 1, 2, 2, 2, 5, 6, -2]);
});

const W = (a: P2, b: P2, holes: Hole[] = []): Thing => ({ ring: wall(a, b), holes });
const D = (x: number, y: number, turn = 0, more: Partial<Hole> = {}): Hole => ({ at: [x, y], turn, w: 900, ...more });
const OUT = (x: number, y: number, turn = 0): Hole => ({ at: [x, y], turn, w: 1000, outer: true });
const room = (id: string, x: number, y: number, w: number, d: number) => ({ no: id, ring: box(x + 100, y + 100, w - 200, d - 200) });
type Part = Pick<Level, 'rooms' | 'things' | 'stairs'>;
/** T 갈림: 막다른 가지(x 9 ~ 11, y 2 ~ 12)가 양 끝에 바깥 문이 있는 복도(y 0 ~ 2)로 난다. 가지의 끝에 방 T1, 옆에 문이 둘인 방 T2 */
const tee: Part = {
  rooms: [{ no: 'T복도', ring: [[100, 100], [19900, 100], [19900, 1900], [10900, 1900], [10900, 11900], [9100, 11900], [9100, 1900], [100, 1900]] }, room('T1', 8000, 12000, 4000, 4000), room('T2', 11000, 6000, 4000, 5000)],
  things: [W([-100, 0], [20100, 0]), W([0, 0], [0, 2000], [OUT(0, 1000, 90)]), W([20000, 0], [20000, 2000], [OUT(20000, 1000, 90)]), W([-100, 2000], [9100, 2000]), W([10900, 2000], [20100, 2000]), W([9000, 1900], [9000, 12000]), W([11000, 1900], [11000, 12000], [D(11000, 7000, 90), D(11000, 10000, 90)]), W([7900, 12000], [12100, 12000], [D(10000, 12000)]), W([8000, 12000], [8000, 16000]), W([12000, 12000], [12000, 16000]), W([7900, 16000], [12100, 16000]), W([11000, 6000], [15000, 6000]), W([11000, 11000], [15000, 11000]), W([15000, 5900], [15000, 11100])],
};
/** 고리 복도(밖 20 × 16, 덩이 x 2 ~ 18, y 2 ~ 14). 서쪽 바깥의 방 O1에서 나오면 두 바깥 문이 다 남쪽에 있다 */
const ring: Part = {
  rooms: [{ no: 'O복도', ring: box(100, 100, 19800, 15800), voids: [box(1900, 1900, 16200, 12200)] }, room('O1', -4000, 6000, 4000, 4000)],
  things: [W([-100, 0], [20100, 0], [OUT(4000, 0), OUT(8000, 0)]), W([-100, 16000], [20100, 16000]), W([20000, 0], [20000, 16000]), W([0, 0], [0, 16000], [D(0, 8000, 90)]), W([2000, 1900], [2000, 14100]), W([18000, 1900], [18000, 14100]), W([1900, 2000], [18100, 2000]), W([1900, 14000], [18100, 14000]), W([-4000, 5900], [-4000, 10100]), W([-4000, 6000], [0, 6000]), W([-4000, 10000], [0, 10000])],
};
/** 위층의 방 S1에서 두 비상구 문이 한 계단실로 나고, 아래층에서는 복도를 지나 밖으로 */
const shaft = (floor: 0 | 1): Part => ({
  rooms: [...(floor ? [room('S1', 0, -1000, 10000, 4000)] : [room('S복도', 0, 0, 10000, 2000)]), room(`계단실${floor}`, -6000, -1000, 6000, 4000)],
  things: [W([0, -1100], [0, 3100], floor ? [D(0, -300, 90, { exit: true }), D(0, 2300, 90, { exit: true })] : [D(0, 1000, 90)]), W([-6000, -1100], [-6000, 3100]), W([-6100, -1000], [10100, -1000]), W([-6100, 3000], [10100, 3000]), W([10000, -1100], [10000, 3100], floor ? [] : [OUT(10000, 1000, 90)]), ...(floor ? [] : [W([-100, 0], [10100, 0]), W([-100, 2000], [10100, 2000])])],
  ...(floor ? {} : { stairs: [{ at: [-1000, 1500] as P2, dir: 180, n: 11, rise: 3000 / 11, going: 280, wide: 1200 }] }),
});
/** 위층의 방 V1에서 두 비상구 문이 저마다 다른 계단실로 난다. 아래층에서는 두 계단실이 다 로비로 나고, 로비의 바깥 문은 하나다 */
const twin = (floor: 0 | 1): Part => ({
  rooms: [room(floor ? 'V1' : '로비', 0, 0, 8000, 3000), room(`서${floor}`, -6000, 0, 6000, 3000), room(`동${floor}`, 8000, 0, 6000, 3000)],
  things: [W([0, -100], [0, 3100], [D(0, 700, 90, floor ? { exit: true } : {})]), W([8000, -100], [8000, 3100], [D(8000, 700, 90, floor ? { exit: true } : {})]), W([-6000, -100], [-6000, 3100]), W([14000, -100], [14000, 3100]), W([-6100, 0], [14100, 0], floor ? [] : [OUT(4000, 0)]), W([-6100, 3000], [14100, 3000])],
  ...(floor ? {} : { stairs: [{ at: [-1000, 1600] as P2, dir: 180, n: 11, rise: 3000 / 11, going: 280, wide: 1200 }, { at: [9000, 2800] as P2, dir: 0, n: 11, rise: 3000 / 11, going: 280, wide: 1200 }] }),
});
const moved = ({ rooms = [], things = [], stairs = [] }: Part, dy: number): Part => {
  const up = (p: P2): P2 => [p[0], p[1] + dy];
  return { rooms: rooms.map((r) => ({ ...r, ring: r.ring!.map(up), ...(r.voids ? { voids: r.voids.map((v) => v.map(up)) } : {}) })), things: things.map((t) => ({ ...t, ring: t.ring!.map(up), holes: (t.holes ?? []).map((h) => ({ ...h, at: up(h.at) })) })), stairs: stairs.map((s) => ({ ...s, at: up(s.at) })) };
};

describe('파일에서', () => {
  let o: Opened;
  let counted: Counted;
  let site: WalkSite;
  let found: WalksFound;
  const ask = { off: 0, furniture: false, picked: new Map() };
  beforeAll(async () => {
    const level = (name: string, z: number, parts: Part[]): Level => ({ name, z, rooms: parts.flatMap((p) => p.rooms!), things: parts.flatMap((p) => p.things!), stairs: parts.flatMap((p) => p.stairs ?? []) });
    o = await opened(walkIfc([level('1층', 0, [tee, moved(ring, 30_000), moved(shaft(0), 60_000), moved(twin(0), 90_000)]), level('2층', 3000, [moved(shaft(1), 60_000), moved(twin(1), 90_000)])], { turn: 25, at: [40_000, -70_000, 0] }));
    const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
    counted = new Counted(host);
    site = (await counted.walks(no))!;
    found = toEnd(walkOut(site, ask));
  });
  afterAll(() => o.c.dispose());
  const of = (id: string, all = found): WalkRoom => all.rooms.find((r) => r.room.fact.number === id)!;
  const s1Room = () => of('S1').room;
  const near = (v: number | undefined, mm: number): boolean => v !== undefined && Math.abs(v * 1e3 - mm) < 1;

  it('길이 하나뿐인 거리는 두 길이 벽을 달리 스치거나 다른 문으로 나와도, 막히면 나갈 수 없는 마지막 데까지다', () => {
    // 가지의 어귀까지. 문이 둘이어도 같은 막다른 가지로 난다
    const mouth = [H(1900, 3800) + 200 + H(900, 10000), H(3800, 3900) + 200 + 5100, H(3800, 1900) + 100];
    expect([near(of('T1').alone, mouth[0]!), near(of('T2').alone, mouth[1]!), near(of('T복도').dead?.long, 10000), of('T1').dead, of('T1').ways, of('T1').other]).toEqual([true, true, true, undefined, 2, undefined]);
    // 고리: 가까운 두 문이 다 왼쪽으로 도는 데 있어도 방의 문까지만 함께 간다. 둘째 문은 거꾸로 돌아서 간다
    const o1 = of('O1');
    const back = H(3800, 1900) + 200 + H(1800, 6100) + 16200 + 12200 + H(10100, 1800) + 100;
    expect([near(o1.alone, mouth[2]!), near(o1.other?.long, back), o1.other!.gate === o1.first!.gate, o1.second!.long < o1.other!.long]).toEqual([true, true, false, true]);
    // 폭을 1 m로 넣으면 복도는 넓은 데라 문에서 갈라진다
    const thin = toEnd(walkOut(site, { ...ask, lane: 1 }));
    expect([near(of('T1', thin).alone, H(1900, 3800) + 100), of('T복도', thin).dead]).toEqual([true, undefined]);
    const names = new Map(found.rooms.map((r) => [r.room.id, r.room.fact.number]));
    expect(of('T2').through!.map((id) => names.get(id))).toEqual(['T복도']);
  });

  it('한 계단실로 나는 두 비상구는 나가는 데 하나이고, 밖까지는 계단을 단의 앞 끝으로 재어 더한다', () => {
    const s1 = of('S1');
    const stair = 10 * H(280, 3000 / 11);
    const total = H(9800, 1300) + 200 + H(1740, 800) + 1960 + 600 + stair + H(900, 1100) + 200 + 9800 + 100;
    expect([s1.ways, s1.second, near(s1.alone, H(9800, 1300) + 100), near(s1.out?.long, total), near(s1.out?.stairs, stair), s1.out?.marks]).toEqual([1, undefined, true, true, true, ['ST3']]);
    const [low, high] = found.floors;
    // 2층의 나가는 데는 하나, 1층에서 가장 넓게 이어진 데는 고리 복도다
    expect([high!.apart?.b, near(low!.apart?.long, 4000)]).toEqual([undefined, true]);
  });

  it('갈라진 두 계단이 아래층에서 한 문으로 나가면 그 문의 이름을 말한다. 길의 수는 그대로다', () => {
    const v1 = of('V1');
    // 로비의 바깥 문은 다른 문들과 같은 종류라 창호의 번호로는 가를 수 없다
    const door = v1.out!.gate;
    const twins = found.gates.filter((g) => g.nth && g.mark === door.mark && g.floor === door.floor);
    expect([v1.ways, funnelText(v1.via!), twins.length > 1, twins.filter((g) => gateText(g) === gateText(door)).length]).toEqual([2, `밖까지는 모두 한 데를 지남: 나감 ${door.nth} (${door.mark} 1층)`, true, 1]);
    // 나가는 데가 하나뿐인 방과, 드나드는 층의 방에는 적지 않는다
    expect(found.rooms.filter((r) => r.via).map((r) => r.room.fact.number)).toEqual(['V1']);
  });

  it('이름이 빈칸뿐인 층은 이름 없는 층이다: 표에서 번호로 부른다', () => {
    const { id } = s1Room();
    const named = (name: string): string => floorsBy({ index: { ...o.index, storeys: o.index.storeys.map((s) => ({ ...s, name })) }, tree: o.tree } as CutHost, undefined)(id)!.name;
    expect([named('2층'), named(''), named(' ')].map((s) => s.replace(/\d+$/, 'n'))).toEqual(['2층', '#n', '#n']);
  });

  it('표와 화면의 선과 점검표에 두 길을 적는다', async () => {
    const made = walksMade(found, o.index.lengthUnit, { lane: 3 });
    if ('why' in made) throw new Error(made.why);
    const csv = made.board.csv();
    const at = (id: string, head: string): unknown => csv.find((r) => r[2] === id)![csv[0]!.findIndex((h) => String(h).startsWith(head))];
    expect([at('T1', '갈라져 나가는 길의 수'), at('O1', '겹치지 않는 둘째 길'), at('T복도', '막다른 거리'), at('S1', '지나는 계단'), at('T2', '지나는 방')]).toEqual([2, Math.round(of('O1').other!.long * 1e4) / 10, 10_000, 'ST3', 'T복도']);
    expect(made.notes.some((t) => t.includes('나가는 데가 하나뿐'))).toBe(true);
    const pages = (await drive(made.board.lay(WALK_PEN, { w: made.board.width(WALK_PEN), h: Infinity }), no))!;
    const signs = pages.flatMap((p) => p.signs!);
    const words = signs.flatMap((s) => s.texts.map((t) => t.text));
    expect([words.some((t) => t.startsWith('가장 떨어진 두 나가는 데:')), words.some((t) => t.startsWith('나가는 데가 하나뿐:')), words.some((t) => t.startsWith('함께 가는'))]).toEqual([true, true, true]);
    // 갈라진 뒤는 굵지 않다: 굵은 선의 길이는 하나뿐인 거리다
    const long = (l: readonly number[]): number => l.reduce((s, v, i) => (i > 1 && i % 2 === 0 ? s + H(v - l[i - 2]!, l[i + 1]! - l[i - 1]!) : s), 0);
    const bold = signs.filter((s) => s.bold && s.id === of('T1').room.id).flatMap((s) => s.lines.filter((l) => !l.closed));
    expect(Math.abs(long(bold[0]!.points) - of('T1').alone! * 1e3)).toBeLessThan(2);
    const [head, rest] = partedAt([[0, 0], [3, 0], [3, 4]], 5);
    expect([head, rest]).toEqual([[[0, 0], [3, 0], [3, 2]], [[3, 2], [3, 4]]]);
    const { first, alone, other } = of('O1');
    expect(lineOf(first!, alone, other).positions.length).toBeGreaterThan(lineOf(first!).positions.length + 60);
    const checks = (await counted.checks(no))!;
    const row = (id: string) => checks.rooms.find((r) => r.room!.fact.number === id)!.values;
    expect([row('T1').ways!.v, row('S1').ways!.why, near(row('T복도').dead!.v![0], 10_000), row('T1').dead, near(row('S1').out!.v![0], of('S1').out!.long * 1e3), row('T2').pass!.v]).toEqual([[2, 2], ['sole'], true, undefined, true, [1, 1]]);
    expect(checks.floors.map((r) => [r.title, r.values.apart!.why, r.values.apart!.v?.map((v) => v < 0.1)])).toEqual([['1층', [], [true, true]], ['2층', ['sole'], undefined]]);
    // 한계를 넣은 갈래만 층의 표에 들고, 하나뿐인 층의 사이는 견줄 수 없다
    const checked = checksMade(checks, o.index.lengthUnit, { rules: [{ kind: 'ways', names: '', limit: 2 }, { kind: 'dead', names: 'T복도', limit: 6 }, { kind: 'apart', names: '', limit: 0.5 }] });
    if ('why' in checked) throw new Error(checked.why);
    // 점검표에도 나가는 길의 표와 같은 이름을
    const v1 = checked.board.csv().filter((r) => r[2] === 'V1');
    expect([v1.find((r) => r[5] === '갈라져 나가는 길의 수')![13], v1.find((r) => r[5] === '나가는 거리')![12]]).toEqual([funnelText(of('V1').via!), gateText(of('V1').first!.gate)]);
    expect([checked.board.lines.filter((l) => l.verdict === 'over').map((l) => `${l.row.title} ${l.kind}`).sort(), checked.board.lines.filter((l) => l.verdict === 'unsure').map((l) => l.row.title), checked.board.kindsOf('floor'), checked.board.kindsOf('room').includes('alone')]).toEqual([['1층 apart', 'S1 ways', 'S복도 ways', 'T복도 dead', '계단실0 ways', '동0 ways', '로비 ways', '서0 ways'], ['2층'], ['apart'], false]);
  });
});
