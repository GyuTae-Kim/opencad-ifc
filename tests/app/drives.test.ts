/** 차가 들어가 도는 길(135차 — drivepath.ts · drivegauge.ts · drivejobs.ts · drivesheet.ts): 답은 표에서 손으로 셈하거나, 끈에 매인 점을 잘게 끌어 낸다. 창은 drivedesk.test.ts */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { type DriveSet, driveSetOf, drivesLack, oddIn, routeRows, routeText } from '../../src/app/drivebook';
import { driveIssues, drivesMade } from '../../src/app/drivedlg';
import type { DriveRow } from '../../src/app/drivejobs';
import { Drive, least, mostOf, type Track, trackOf } from '../../src/app/drivepath';
import type { DriveBoard } from '../../src/app/drivesheet';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import { Visibility } from '../../src/app/visibility';
import { opened, type Opened } from './modelcheck';
import { box, type Thing, walkIfc } from './walkhouse';

const RAD = Math.PI / 180;

describe('앞바퀴가 길을 따라가고 뒷바퀴는 끌려온다', () => {
  it('한 바퀴 가까이 돌면 꺾은 각은 asin(축간 ÷ 반지름)이고, 다시 곧게 가면 tan(각 ÷ 2)이 거리 ÷ 축간만큼 준다', () => {
    // 반지름 6인 원호 셋(120°씩): 앞바퀴는 25 m쯤을 이어 돈다
    const s = 6 * Math.tan(60 * RAD) * 2;
    const points = [[0, 0], [s, 0], [s / 2, s * Math.sin(60 * RAD)], [0, 0], [60, 0]].map(([x, y]): [number, number] => [x!, y!]);
    const track = trackOf(points, 6) as Track;
    expect(track.bends.map((b) => [Number(b.has.toFixed(6)), Number((b.turn / RAD).toFixed(6))])).toEqual([[6, 120], [6, 120], [6, 120]]);
    const drive = new Drive(track, 2.8);
    const end = track.bends[2]!.to;
    const out = drive.pose(end);
    expect(out.steer).toBeCloseTo(Math.asin(2.8 / 6), 5);
    // 뒷바퀴 축은 √(36 − 2.8²)인 원을 돈다
    const c = [out.front[0] - 6 * Math.sin(out.turn + out.steer), out.front[1] + 6 * Math.cos(out.turn + out.steer)];
    expect(Math.hypot(out.rear[0] - c[0]!, out.rear[1] - c[1]!)).toBeCloseTo(Math.sqrt(36 - 2.8 ** 2), 4);
    for (const far of [1, 4, 9]) expect(Math.tan(drive.pose(end + far).steer / 2)).toBeCloseTo(Math.tan(out.steer / 2) * Math.exp(-far / 2.8), 8);
  });
  it('두 점 사이가 짧으면 두 원호가 같은 몫으로 줄고, 되돌아가는 점과 점 하나뿐인 길은 짓지 않는다', () => {
    const track = trackOf([[0, 0], [5, 0], [5, 4], [20, 4]], 5) as Track;
    expect(track.bends.map((b) => [b.point, b.want, Number(b.has.toFixed(6))])).toEqual([[1, 5, 2], [2, 5, 2]]);
    expect(new Drive(track, 1.5).tooFar(25 * RAD).length).toBe(2);
    expect([trackOf([[0, 0], [5, 0], [1, 0.1]], 5), trackOf([[1, 1], [1, 1]], 5)]).toEqual([{ why: 'back', point: 1 }, { why: 'few' }]);
  });
  it('왼쪽으로 돌다 곧바로 오른쪽으로 도는 데에서도 뒷바퀴 축은 잘게 끌어 낸 자리에 있다', () => {
    // 0.58이면 두 원호 사이에 반올림만큼(1e-15 m)의 곧은 토막이 남는다: 거기서 앞 원호로 한 걸음을 더 꺾어 뒷바퀴가 3 mm 어긋났다
    const far = [0, 0.3, 0.58].map((k) => {
      const track = trackOf([[-0.025 - k, -0.237], [7.033, 3.752 + k], [7.482, 10.096], [17.603, 9.742 - k]], 7.5) as Track;
      const drive = new Drive(track, 3.3);
      let [x, y] = drive.pose(0).rear;
      let most = 0;
      for (let s = 0; s <= drive.long; s += 5e-4) {
        const { front, rear } = drive.pose(s);
        const l = Math.hypot(front[0] - x, front[1] - y);
        [x, y] = [front[0] - ((front[0] - x) * 3.3) / l, front[1] - ((front[1] - y) * 3.3) / l];
        most = Math.max(most, Math.hypot(rear[0] - x, rear[1] - y));
      }
      return most;
    });
    expect(far.filter((v) => v > 4e-4)).toEqual([]);
  });
  it('회전 반지름은 바깥 앞바퀴까지다. 각과 함께 넣으면 덜 꺾는 쪽이고, 바퀴 사이가 없으면 모른다', () => {
    // 뒤 축의 가운데가 도는 반지름 4, 바퀴 사이 1.6, 축간 2.8: 바깥 앞바퀴는 √(4.8² + 2.8²)
    const round = Math.hypot(4.8, 2.8);
    expect(mostOf({ base: 2.8, round, track: 1.6 })).toBeCloseTo(Math.atan(2.8 / 4), 9);
    expect([mostOf({ base: 2.8, steer: 30, round, track: 1.6 })! / RAD, mostOf({ base: 2.8, round })]).toEqual([30.000000000000004, null].map((v) => (v === null ? v : expect.closeTo(30, 9))));
    expect(least({ base: 2.8, most: 30 * RAD })).toBeCloseTo(5.6, 9);
  });
});

/** 길이 4.8, 폭 1.9(거울까지 2.1), 높이 1.7, 축간 2.8, 앞 0.9. 30°면 앞바퀴 축의 가운데가 5.6 m로 돈다 */
const CAR: DriveSet = { long: 4.8, wide: 1.9, mirror: 2.1, high: 1.7, base: 2.8, front: 0.9, steer: 30, side: 0.35, over: 0.1 };
const slab = (x: number, y: number, w: number, d: number): Thing => ({ cls: 'SLAB', pt: 'FLOOR', name: '바닥', ring: box(x, y, w, d), z: -300, h: 300 });
const post = (name: string, x: number, y: number, w: number, d: number, z = 0, h = 2800, cls = 'COLUMN'): Thing => ({ cls, name, ring: box(x, y, w, d), z, h });
const THINGS: Thing[] = [
  slab(-6000, -6000, 46_000, 36_000),
  // 첫째 길(y = 0): 옆벽 0.3, 난간 0.1, 앞벽 0.3, 보의 밑 1.75, 연석, 머리 위 3 m의 관
  post('옆벽', 3000, 1350, 3000, 200, 0, 2800, 'WALL'), post('난간', 2000, -1170, 3000, 20, 0, 1000, 'RAILING'), post('앞벽', 11_200, -900, 200, 1800, 0, 2800, 'WALL'), post('보', 6000, -3000, 300, 2500, 1750, 400, 'BEAM'), post('높은 보', 8000, -3000, 300, 6000, 2500, 300, 'BEAM'),
  // 둘째 길(y = 8): 문 폭 2.6, 높이 2.1
  { cls: 'WALL', name: '문벽', ring: box(4900, 5000, 200, 6000), z: 0, h: 2800, holes: [{ at: [5000, 8000], turn: 90, w: 2600, h: 2100, name: '차고 문' }] },
  // 셋째 길: (0, 16) → (10, 16) → (10, 28)의 안쪽 기둥
  post('안쪽 기둥', 6500, 19_200, 500, 500),
  // 넷째 길(y = 20, x = 24부터 내려가는 경사로 1:5), 그 앞의 연석
  post('연석', 19_000, 19_000, 500, 2000, 0, 90, 'BUILDINGELEMENTPROXY'),
];
const RAMPED: Thing[] = [slab(-10_000, -4000, 20_000, 8000), { cls: 'RAMP', name: '경사로', slope: { at: [10_000, 4000], side: [[0, -300], [8000, -1900], [8000, -1600], [0, 0]], wide: 8000 } }, { ...slab(18_000, -4000, 12_000, 8000), z: -1900 }];

let o: Opened;
let ramp: Opened;
const hostOf = (x: Opened): CutHost => ({ index: x.index, tree: x.tree, builder: x.b, vis: new Visibility(x.tree), client: x.c });
let counted: Counted;
let ramps: Counted;
beforeAll(async () => {
  o = await opened(walkIfc([{ name: '지하 1층', z: 0, things: THINGS }, { name: '지하 2층', z: -4000, things: [slab(-6000, -6000, 46_000, 36_000), { cls: 'WALL', ghost: true, name: '형상 없는 벽' }] }], { turn: 90, at: [200_000_000, 450_000_000, 0] }));
  ramp = await opened(walkIfc([{ name: '1층', z: 0, things: RAMPED }]));
  [counted, ramps] = [new Counted(hostOf(o)), new Counted(hostOf(ramp))];
});
afterAll(() => [o, ramp].forEach((x) => x.c.dispose()));
const no = (): boolean => false;
/** 표의 자리(m)를 90° 돌려 측량 좌표로 옮긴 파일의 자리 */
const at = (x: number, y: number): [number, number] => [200_000 - y, 450_000 + x];
const line = (name: string, points: [number, number][], floor = '지하 1층'): NonNullable<DriveSet['routes']>[number] => ({ name, floor, points: points.map((p) => at(...p)) });
const boardOf = async (c: Counted, x: Opened, set: DriveSet): Promise<DriveBoard> => {
  c.driveSet = set;
  const made = drivesMade(await c.drives(no), x.index);
  if ('why' in made) throw new Error(made.why);
  return made.board;
};
const solve = async (set: DriveSet): Promise<{ board: DriveBoard; row: DriveRow; said: string[] }> => {
  const board = await boardOf(counted, o, set);
  const row = board.lines[0]!;
  return { board, row, said: [row.state, ...row.why, ...(row.swept?.spots ?? []).map((s) => `${board.name(s.id)} ${s.kind} ${(s.gap * 1e3).toFixed(0)}${s.body === undefined ? '' : `/${(s.body * 1e3).toFixed(0)}`}${s.part ? ` ${s.part}` : ''}`)] };
};

describe('파일에서', () => {
  it('곧은 길: 옆과 앞과 위까지 남는 거리를 표의 수 그대로 말하고, 먼 것은 적지 않고, 넣은 높이가 낮으면 닿는다고 한다', async () => {
    const routes = [line('곧게', [[0, 0], [10, 0]])];
    expect((await solve({ ...CAR, routes })).said).toEqual(['tight', '보 head 50', expect.stringMatching(/^난간 side 100\/200 (fr|right)$/), expect.stringMatching(/^(옆벽 side 300\/400 (fl|left)|앞벽 side 300\/300 (f[lr]|front))$/), expect.stringMatching(/^(옆벽 side 300\/400 (fl|left)|앞벽 side 300\/300 (f[lr]|front))$/)]);
    expect((await solve({ ...CAR, high: 1.8, routes })).said.slice(0, 2)).toEqual(['hit', '보 head -50']);
    // 거울만 닿는 것과 몸까지 닿는 것, 없는 것으로 본 것
    expect((await solve({ ...CAR, mirror: 2.36, side: 0, over: 0, routes })).said).toEqual(['mirror', expect.stringMatching(/^난간 side -3[0-2]\/200 (fr|right)$/)]);
    expect((await solve({ ...CAR, wide: 2.36, mirror: 2.36, side: 0, over: 0, routes })).said).toEqual(['hit', expect.stringMatching(/^난간 side -3[0-2]\/-3[0-2] (fr|right)$/)]);
    const gone = await solve({ ...CAR, wide: 2.36, mirror: 2.36, side: 0, over: 0, skip: '난간', routes });
    expect([gone.said, gone.board.notes().some((n) => n.startsWith('없는 것으로 본 것: 난간 (1)'))]).toEqual([['ok'], true]);
  });
  it('문: 뺄 값을 비우면 괜찮다고 하지 않고, 넣으면 개구부의 옆과 위에서 그만큼 뺀다', async () => {
    const routes = [line('문으로', [[0, 8], [10, 8]])];
    expect((await solve({ ...CAR, side: 0.2, routes })).said).toEqual(['unknown', 'door']);
    expect((await solve({ ...CAR, side: 0.2, jamb: 0, lintel: 0, routes })).said).toEqual(['ok']);
    const { said } = await solve({ ...CAR, side: 0.24, over: 0.4, jamb: 0.06, lintel: 0.05, routes });
    expect(said).toEqual(['tight', expect.stringMatching(/^문 D?\d* ?차고 문 side 190\/290 /), expect.stringMatching(/차고 문 head 350$/)]);
  });
  it('도는 길: 안쪽 기둥까지의 거리는 뒷바퀴 축을 잘게 끌어 낸 것과 같고, 더 꺾어야 하는 길과 비껴 선 끝을 말한다', async () => {
    const points: [number, number][] = [[0, 16], [10, 16], [10, 28]];
    const { row } = await solve({ ...CAR, side: 1.4, routes: [line('안쪽으로', points)] });
    // 앞바퀴 축의 길을 1 mm씩: 5.6 m 원호의 가운데는 (4.4, 21.6)
    let [rx, ry, near] = [-2.8, 16, Infinity];
    const long = 4.4 + 5.6 * (Math.PI / 2) + 6.4;
    for (let s = 0; s <= long; s += 1e-3) {
      const a = Math.min(Math.PI / 2, Math.max(0, (s - 4.4) / 5.6));
      const [x, y] = s < 4.4 ? [s, 16] : [4.4 + 5.6 * Math.sin(a), 21.6 - 5.6 * Math.cos(a) + Math.max(0, s - 4.4 - 5.6 * (Math.PI / 2))];
      const l = Math.hypot(x - rx, y - ry);
      const [ux, uy] = [(x - rx) / l, (y - ry) / l];
      [rx, ry] = [x - ux * 2.8, y - uy * 2.8];
      // 기둥의 가까운 귀 (7, 19.2)에서 차의 왼쪽 옆까지
      const [u, v] = [(7 - rx) * ux + (19.2 - ry) * uy, (19.2 - ry) * ux - (7 - rx) * uy];
      near = Math.min(near, Math.hypot(Math.max(0, -1.1 - u, u - 3.7), Math.max(0, v - 1.05)));
    }
    expect([row.state, row.swept!.spots.length, row.swept!.spots[0]!.part]).toEqual(['tight', 1, 'left']);
    expect(Math.abs(row.swept!.spots[0]!.gap - near)).toBeLessThan(1e-3);
    // 꺾은 각은 점점 30°로 간다
    expect([row.widest!.steer / RAD < 30, row.widest!.steer / RAD > 25, row.askew! > 0.01, row.short, row.far]).toEqual([true, true, true, [], []]);
    const tight = (await solve({ ...CAR, routes: [line('짧게', [[0, 24], [3, 24], [3, 27], [9, 27]])] })).row;
    expect([tight.state, tight.short.map((b) => [b.point, Number(b.want.toFixed(3)), Number(b.has.toFixed(3))]), tight.far.length > 0]).toEqual(['turn', [[1, 5.6, 1.5], [2, 5.6, 1.5]], true]);
  });
  it('낮은 것: 바닥의 높이를 비우면 걸리는 것이고, 넣으면 넘어야 하는 것이라 모른다고 한다. 층을 모르거나 되돌아가거나 형상이 없는 벽이 있는 층도 그렇다', async () => {
    const over = [line('연석으로', [[14, 20], [24, 20]])];
    expect((await solve({ ...CAR, routes: over })).said).toEqual(['hit', expect.stringMatching(/^연석 side -105[0-2]\/-95[0-2] /)]);
    expect((await solve({ ...CAR, belly: 0.12, routes: over })).said).toEqual(['unknown', 'low', '연석 low 90']);
    const many = await boardOf(counted, o, { ...CAR, routes: [line('없는 층', [[14, 24], [20, 24]], '옥상'), line('되돌아', [[14, 24], [20, 24], [15, 24.1]]), line('밖', [[90, 24], [99, 24]]), line('아래층', [[14, 24], [20, 24]], '지하 2층'), line('빈 데', [[14, 24], [20, 24]])] });
    expect(many.lines.map((l) => [l.state, l.why])).toEqual([['unknown', ['storey']], ['unknown', ['back']], ['unknown', ['start']], ['unknown', ['blind']], ['ok', []]]);
    expect(many.why(many.lines[1]!)).toBe('되돌아가는 점이 있음(뒤로 가는 길은 셈하지 않음): 2째 점');
  });
  it('경사로의 꼭대기: 두 바퀴를 이은 줄보다 바닥이 기울기 × 축간 ÷ 4만큼 높다. 바닥의 높이를 비우면 괜찮다고 하지 않는다', async () => {
    const routes: DriveSet['routes'] = [{ name: '내려가기', floor: '0', z: 0, points: [[0, 0], [15, 0]] }];
    const run = async (belly?: number): Promise<DriveRow> => (await boardOf(ramps, ramp, { ...CAR, ...(belly === undefined ? {} : { belly }), routes })).lines[0]!;
    const [none, low, high] = [await run(), await run(0.1), await run(0.15)];
    expect([none.state, none.why, high.state, high.why, low.state]).toEqual(['unknown', ['belly'], 'ok', [], 'hit']);
    // 꼭대기가 축 사이의 가운데일 때 줄의 기울기는 1:10이라 밑은 0.1 ÷ cos
    const worst = low.swept!.spots.filter((s) => s.kind === 'belly').reduce((m, s) => Math.min(m, s.gap), 0);
    expect(worst).toBeGreaterThan(0.1 * Math.hypot(1, 0.1) - 0.14 - 3e-3);
    expect(worst).toBeLessThan(0.1 * Math.hypot(1, 0.1) - 0.14 + 1e-4);
  });
  it('표와 CSV와 그림과 이슈와 견줌이 같은 수를 말한다', async () => {
    const set: DriveSet = { ...CAR, high: 1.8, routes: [line('곧게', [[0, 0], [10, 0]]), line('빈 데', [[14, 24], [20, 24]])] };
    const b = await boardOf(counted, o, set);
    const [rows, spots] = b.tables();
    expect(rows!.rows[0]!.slice(0, 5)).toEqual(['C1', '곧게', '지하 1층', '무엇에 닿음', '10']);
    expect([rows!.rows[0]![6], rows!.rows[0]![7], rows!.rows[1]!.slice(3, 8)]).toEqual(['P2 난간 99 mm 남음', 'P1 보 51 mm 들어감', ['지나감', '6', '0°', '가까이에 없음', '가까이에 없음']].map((v) => (v === 'P2 난간 99 mm 남음' ? expect.stringMatching(/^P2 난간 (99|100) mm 남음$/) : v === 'P1 보 51 mm 들어감' ? expect.stringMatching(/^P1 보 5[01] mm 들어감$/) : v)));
    expect(spots!.rows[0]!.slice(0, 4)).toEqual(['P1', 'C1', '차의 지붕', '보']);
    const csv = b.csv();
    expect([csv.every((r) => r.length === csv[0]!.length), csv.filter((r) => r[0] === '길').map((r) => r[4]), csv.filter((r) => r[1] === 'P1').map((r) => [r[6], Math.round(Number(r[8]))])]).toEqual([true, ['무엇에 닿음', '지나감'], [['보', -50]]]);
    // 보의 밑의 자리: 표의 (6, −0.5)에서 (6.3, −1.05)까지를 90° 돌린 데
    const p1 = csv.find((r) => r[1] === 'P1')!;
    expect([Number(p1[15]) >= 200_000.499 && Number(p1[15]) <= 200_001.051, Number(p1[16]) >= 450_005.99 && Number(p1[16]) <= 450_006.31, p1[17]]).toEqual([true, true, 1.75]);
    const [issue, ...more] = driveIssues(b, new Map([[b.owner(b.lines[0]!), 'GUID']]));
    expect([issue!.title, issue!.guid, issue!.description.includes('P1 차의 지붕 · 보'), more.length]).toEqual(['차가 들어가 도는 길 · 무엇에 닿음 · 곧게', 'GUID', true, 0]);
    expect(b.wires(b.lines[0]!)!.positions.length).toBeGreaterThan(300);
    // 그 층이 없던 앞 판과 견준다
    counted.driveSet = set;
    const past = { counted: ramps, host: hostOf(ramp), pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision;
    const diff = await compareTable('drives', hostOf(o), counted, past, o.index.lengthUnit, no);
    expect(JSON.stringify(diff)).toMatch(/모름.*무엇에 닿음/);
  });
});

it('넣은 줄을 읽고, 비거나 어긋난 값을 말하고, 꼴이 아닌 것은 버린다', () => {
  expect(routeRows('들어오는 길 | B1 | 0 | 0 | 12 | 0\n\n나가는 길 | -3.3 | 1 | 2 | 3 | 4', 1)).toEqual([{ name: '들어오는 길', floor: 'B1', points: [[0, 0], [12, 0]] }, { name: '나가는 길', floor: '-3.3', z: -3.3, points: [[1, 2], [3, 4]] }]);
  expect(['가 | B1 | 0 | 0', '가 | B1 | 0 | 0 | 1', '가 | | 0 | 0 | 1 | 1', '가 | B1 | 0 | 0 | x | 1', '가 | B1 | 0 | 0 | 1 | 1\n가 | B1 | 0 | 0 | 1 | 1'].map((s) => routeRows(s, 1))).toEqual([{ line: 1, why: 'few' }, { line: 1, why: 'cells' }, { line: 1, why: 'name' }, { line: 1, why: 'number' }, { line: 2, why: 'twice' }]);
  const routes = routeRows('가 | 10 | 1.5 | 2 | 3 | 4', 0.3048) as NonNullable<DriveSet['routes']>;
  expect([routes[0]!.z, routeText(routes, 0.3048)]).toEqual([3.048, '가 | 10 | 1.5 | 2 | 3 | 4']);
  const { steer: _, ...car } = CAR;
  expect([drivesLack({}), drivesLack({ ...car, round: 5, routes }), drivesLack({ ...car, round: 5, track: 1.6, routes })]).toEqual([['long', 'wide', 'mirror', 'high', 'base', 'front', 'side', 'over', 'turn', 'routes'], ['track'], []]);
  expect([oddIn(CAR), oddIn({ ...CAR, mirror: 1.8 }), oddIn({ ...CAR, front: 2.1 }), oddIn({ ...CAR, track: 2 }), oddIn({ ...CAR, round: 2.8, track: 1.6 }), oddIn({ ...CAR, belly: 1.7 })]).toEqual([null, 'mirror', 'front', 'track', 'round', 'belly']);
  const set: DriveSet = { ...CAR, routes, skip: '차' };
  expect([driveSetOf(JSON.parse(JSON.stringify({ ...set, high: 90, belly: '낮음', routes: [...routes, { name: '나', floor: 'B1', points: [[1, 2]] }, 3] }))), formOf({ name: 'x', plans: [], sides: false, cuts: false, tables: ['drives'], ticks: [], sheet: null, drive: set })?.drive]).toEqual([(({ high: _h, ...x }) => x)(set), set]);
});
