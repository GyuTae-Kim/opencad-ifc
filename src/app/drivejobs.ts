/**
 * 차가 들어가 도는 길(135차, 순수 — DOM 없음): 넣은 차가 넣은 점들을 따라갈 때 쓸고 가는 자리와, 기둥 · 벽 · 난간 · 문까지 남는 거리와, 보 · 관 · 덕트 · 문의 밑까지의 높이를 낸다. 차의 자리는 drivepath.ts, 거리는 drivegauge.ts, 넣은 값은 drivebook.ts, 표와 그림은 drivesheet.ts
 *
 * - 길을 스스로 찾지 않는다: 사람이 점을 놓고, 걸리면 어디에서 몇 mm인지 말한다. 앞으로만 간다
 * - 걸리는 것은 그려진 모든 것이다(숨긴 것도). 바닥판 · 경사로 · 대지 · 기초의 윗면은 밟는 면이고, 문과 그 부품은 연 것으로 보아 개구부의 양옆과 위에 「문에서 뺄 값」만큼을 남긴다. 없는 것으로 볼 것은 사람이 말로 적는다
 * - 문을 지나는데 뺄 값이 비었으면 그 길은 모른다고 한다. 바닥이 그려지지 않은 데를 지나거나, 그 층에 형상이 없는 벽이나 기둥이 있거나, 형상을 끝까지 만들지 못한 것이 곁에 있어도 그렇다
 * - 경사로의 기울기가 바뀌는 데를 지나는데 바닥의 높이가 비었으면 배가 닿는지 모르므로 괜찮다고 하지 않는다. 밟거나 넘어야 하는 낮은 것이 있어도 그렇다: 넘을 수 있는지는 보지 않는다
 * - 말하지 않는 것: 실제 운전이 그 길대로인지, 뒤로 대는 것, 주차 칸마다 한 번에 서는지, 법에 맞는지, 바닥이 견디는지
 * - 결정(2027-01-02): 첫 점의 바닥을 적은 높이의 0.5 m 위에서 1 m 밑까지에서 찾는 것, 기울기가 1%p 넘게 바뀌면 꺾이는 데로 보는 것, 틈이 모자란다고 말하는 여유 1 mm는 스스로 정했다
 * - 일의 양: 길마다 길이 ÷ 0.25 m × 곁의 삼각형의 수
 */
import type { ExpressId } from '../contracts';
import { namedIn } from './checkbook';
import type { Counted, CutHost } from './cutjobs';
import { type DriveLack, type DriveLine, type DriveOdd, type DriveSet, drivesLack, oddIn } from './drivebook';
import { bentFloor, Deck, type DriveSpot, type DriveSwept, type DriveThing, sweepOf } from './drivegauge';
import { type Bend, type Car, Drive, least, mostOf, type Pose, trackOf } from './drivepath';
import { pacer } from './dxf';
import type { JoineryFloor } from './joinery';
import { unfinished } from './mend';
import type { Paced } from './plancut';
import { prismOf } from './pourgauge';
import type { Box } from './shelf';
import type { Surround, Thing } from './surround';
import type { WheelSite } from './wheeljobs';

/** 한 번 모아 두고 값을 바꿔도 다시 쓰는 것 */
export interface DriveSite {
  around: Surround;
  wheel: WheelSite;
  floors: readonly JoineryFloor[];
  /** 장면 좌표에 더하면 파일의 좌표(m)가 되는 것 */
  shift: readonly [number, number, number];
  mute: readonly string[];
  rough: ReadonlySet<ExpressId>;
}
/** 닿음 · 거울이 닿을 수 있음 · 그만큼 꺾지 못함 · 넣은 틈이 모자람 · 모름 · 지나감 */
export type DriveState = 'hit' | 'mirror' | 'turn' | 'tight' | 'unknown' | 'ok';
/** 까닭: 층을 모름 · 점이 모자람 · 되돌아감 · 첫 점에 바닥이 없음 · 바닥이 없는 데 · 문에서 뺄 값이 빔 · 형상이 없는 벽 · 덜 만든 것이 곁에 있음 · 낮은 것을 넘음 · 배를 보지 못함 · 너무 꺾어 끝까지 가지 못함 */
export type DriveWhy = 'storey' | 'few' | 'back' | 'start' | 'floor' | 'door' | 'blind' | 'rough' | 'low' | 'belly' | 'stuck';
export interface DriveRow {
  line: DriveLine;
  floor: JoineryFloor | null;
  state: DriveState;
  why: DriveWhy[];
  /** 되돌아가는 점(첫 점이 1) */
  point?: number;
  drive?: Drive;
  swept?: DriveSwept;
  /** 반지름이 든 원호보다 큰 꺾는 데들과, 앞바퀴를 더 꺾어야 하는 데들 */
  short: Bend[];
  far: { from: number; to: number; at: number; steer: number }[];
  /** 가장 크게 꺾는 데(rad)와, 마지막에 차가 길의 쪽에서 비껴 선 각(rad, 왼쪽이 +) */
  widest?: { at: number; steer: number };
  askew?: number;
  /** 지나는 층들 */
  floors: JoineryFloor[];
}
export interface DrivesFound {
  site: DriveSite;
  set: DriveSet;
  missing: DriveLack[];
  odd: DriveOdd | null;
  car: Car | null;
  /** 꺾는 데의 반지름 */
  radius: number;
  rows: DriveRow[] | null;
  skipped: number;
}

/** 모은다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function driveSite(host: CutHost, stopped: () => boolean, counted: Counted): Promise<DriveSite | null> {
  const around = await counted.around(stopped);
  const wheel = around && (await counted.wheelbase(stopped));
  if (!wheel || stopped()) return null;
  const { index, over } = host;
  return { around, wheel, floors: around.floorOf.all, shift: [index.shift[0] ?? 0, index.shift[1] ?? 0, index.shift[2] ?? 0], mute: [...new Set([...around.mute, ...wheel.mute])], rough: new Set([...unfinished(host.builder), ...(over?.rough ?? [])]) };
}
export async function drivesOf(site: DriveSite, set: DriveSet, stopped: () => boolean): Promise<DrivesFound | null> {
  return pacer(() => !stopped())(solved(site, set));
}
const plain = (s: string): string => s.normalize('NFKC').trim().toLowerCase();
/** 층의 이름이나 높이에서 시작하는 바닥의 높이(장면)와 층 */
function startOf({ floors, shift }: DriveSite, { floor, z }: Pick<DriveLine, 'floor' | 'z'>): { z: number; floor: JoineryFloor | null } | null {
  const own = floors.find((f) => plain(f.name) === plain(floor)) ?? (z === undefined ? ((l) => (l.length === 1 ? l[0] : undefined))(floors.filter((f) => plain(f.name).includes(plain(floor)))) : undefined);
  if (own) return { z: own.z, floor: own };
  return z === undefined ? null : { z: z - shift[2], floor: null };
}
/** 그 길이 시작하는 층. 높이로 적었으면 그 높이의 층 */
export const floorOfLine = (site: DriveSite, l: Pick<DriveLine, 'floor' | 'z'>): JoineryFloor | null => ((s) => s && (s.floor ?? floorAt(site.floors, s.z)))(startOf(site, l));
const floorAt = (floors: readonly JoineryFloor[], z: number): JoineryFloor | null => floors.filter((f) => f.z <= z + 0.5).reduce<JoineryFloor | null>((m, f) => (!m || f.z > m.z ? f : m), null);
const isDeck = (t: Thing): boolean => t.role === 'floor' && !/^IfcStair/.test(t.cls);

/** 차가 만나는 것들(136차에 길의 셈에서 떼어 냄 — 주차 칸의 셈이 함께 쓴다): 없는 것으로 볼 것을 빼고, 문은 연 것으로 보아 옆기둥과 머리만 남긴다 */
export interface Ground {
  skipped: number;
  /** 상자에 걸친 것들. near에는 그 요소의 번호를 담는다 */
  at(b: readonly [number, number, number, number, number, number], near?: Set<ExpressId>): DriveThing[];
  /** 네모에 걸친 밟는 면의 삼각형들 */
  tops(box: Readonly<Box>): Paced<Float64Array>;
}
export function groundOf(site: DriveSite, set: Pick<DriveSet, 'skip' | 'jamb' | 'lintel'>): Ground {
  const { around, wheel } = site;
  const wordsOf = (t: Thing): string => [around.whom(t.id).name, ...(t.of === t.id ? [] : [around.whom(t.of).name]), t.cls, around.floorOf(t.id)?.name ?? ''].join(' ');
  const gone = new Set(set.skip ? around.things.filter((t) => namedIn(set.skip!, wordsOf(t))) : []);
  const doors = new Map(wheel.world.doors.map((d) => [d.id, d]));
  const known = new Map<Thing, DriveThing>();
  const thingOf = (t: Thing): DriveThing => known.get(t) ?? known.set(t, { id: t.id, box: t.box, P: around.soup(t), ground: isDeck(t) }).get(t)!;
  /** 문의 자리: 양옆의 기둥과 머리, 뺄 값이 비었으면 지나는지만 볼 네모 */
  const frames = wheel.world.doors.flatMap(({ id, c, u, n, half, deep: own, z, rise }): DriveThing[] => {
    const top = z + (rise ?? 2.1);
    const deep = thickAt(around, c, u, n, half, z, top, own);
    const put = (a: number, b: number, lo: number, hi: number): number[] => {
      if (!(b - a > 1e-6) || !(hi - lo > 1e-6)) return [];
      const ring = [[a, 0 - deep], [b, 0 - deep], [b, deep], [a, deep]].flatMap(([p, q]) => [c[0] + u[0] * p! + n[0] * q!, c[1] + u[1] * p! + n[1] * q!]);
      return [...prismOf([ring], lo, hi).P];
    };
    const { jamb, lintel } = set;
    const thing = (P: number[], kind: 'door' | 'gate'): DriveThing[] => (P.length ? [{ id, P: Float64Array.from(P), ground: false, box: P.reduce((m, v, i) => ((m[i % 3] = Math.min(m[i % 3]!, v)), (m[3 + (i % 3)] = Math.max(m[3 + (i % 3)]!, v)), m), [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]), [kind]: true }] : []);
    return [
      // 양옆과 위를 한 문으로: 문 하나가 두 줄로 나오지 않는다
      ...thing([...(jamb === undefined ? [] : [...put(0 - half, Math.min(half, jamb - half), z, top), ...put(Math.max(0 - half, half - jamb), half, z, top)]), ...(lintel === undefined ? [] : put(0 - half, half, top - lintel, top))], 'door'),
      ...(jamb === undefined || lintel === undefined ? thing(put(0 - half, half, z, top), 'gate') : []),
    ];
  });
  return {
    skipped: gone.size,
    at: (b, near) => [
      ...around.at(b).flatMap((t) => (gone.has(t) || (t.role === 'door' && doors.has(t.of)) ? [] : (near?.add(t.id), [thingOf(t)]))),
      ...frames.filter(({ box: o }) => o[0]! <= b[3] && o[3]! >= b[0] && o[1]! <= b[4] && o[4]! >= b[1] && o[2]! <= b[5] && o[5]! >= b[2]),
    ],
    *tops([x0, y0, x1, y1]) {
      const tops: number[] = [];
      for (const t of around.at([x0, y0, -Infinity, x1, y1, Infinity])) {
        if (!isDeck(t) || gone.has(t)) continue;
        yield;
        const P = around.local(t, [x0, y0, x1, y1]);
        for (let o = 0; o + 8 < P.length; o += 9) {
          const up = (P[o + 3]! - P[o]!) * (P[o + 7]! - P[o + 1]!) - (P[o + 4]! - P[o + 1]!) * (P[o + 6]! - P[o]!);
          const [a, b] = [(P[o + 4]! - P[o + 1]!) * (P[o + 8]! - P[o + 2]!) - (P[o + 5]! - P[o + 2]!) * (P[o + 7]! - P[o + 1]!), (P[o + 5]! - P[o + 2]!) * (P[o + 6]! - P[o]!) - (P[o + 3]! - P[o]!) * (P[o + 8]! - P[o + 2]!)];
          if (up > 0.5 * Math.hypot(a, b, up)) for (let k = 0; k < 9; k++) tops.push(P[o + k]!);
        }
      }
      return Float64Array.from(tops);
    },
  };
}
function* solved(site: DriveSite, set: DriveSet): Paced<DrivesFound> {
  const { around, shift } = site;
  const found: DrivesFound = { site, set, missing: drivesLack(set), odd: oddIn(set), car: null, radius: 0, rows: null, skipped: 0 };
  if (found.missing.length || found.odd) return found;
  const { long, wide, mirror, high, base, front, side, over } = set as Required<Pick<DriveSet, 'long' | 'wide' | 'mirror' | 'high' | 'base' | 'front' | 'side' | 'over'>>;
  const most = mostOf({ base, steer: set.steer, round: set.round, track: set.track })!;
  const car: Car = { long, wide, mirror, high, base, front, most, ...(set.track === undefined ? {} : { track: set.track }), ...(set.belly === undefined ? {} : { belly: set.belly }) };
  found.car = car;
  found.radius = Math.max(set.arc ?? 0, least(car));
  const ground = groundOf(site, set);
  found.skipped = ground.skipped;
  const blind = new Set(around.blind.map((b) => b.floor?.key ?? ''));
  const rows: DriveRow[] = [];
  for (const line of set.routes!) {
    yield;
    const from = startOf(site, line);
    const row: DriveRow = { line, floor: from?.floor ?? null, state: 'unknown', why: [], short: [], far: [], floors: [] };
    rows.push(row);
    if (!from) {
      row.why.push('storey');
      continue;
    }
    const points = line.points.map(([x, y]): [number, number] => [x - shift[0], y - shift[1]]);
    const track = trackOf(points, found.radius);
    if ('why' in track) {
      row.why.push(track.why);
      if (track.why === 'back') row.point = track.point + 1;
      continue;
    }
    const drive = (row.drive = new Drive(track, base));
    // ───────── 밟는 면 ─────────
    const pad = long + 2;
    const [x0, y0, x1, y1] = [points.reduce((m, p) => Math.min(m, p[0]), Infinity) - pad, points.reduce((m, p) => Math.min(m, p[1]), Infinity) - pad, points.reduce((m, p) => Math.max(m, p[0]), -Infinity) + pad, points.reduce((m, p) => Math.max(m, p[1]), -Infinity) + pad];
    const deck = new Deck(yield* ground.tops([x0, y0, x1, y1]));
    const first = drive.pose(0);
    const z0 = [deck.on(...first.front, from.z, 0.5, 1), deck.on(...first.rear, from.z, 0.5, 1)].find((z) => !Number.isNaN(z));
    if (z0 === undefined) {
      row.why.push('start');
      continue;
    }
    const near = new Set<ExpressId>();
    const swept = (row.swept = yield* sweepOf(drive, car, deck, z0, (b) => ground.at(b, near), side, over));
    swept.spots = swept.spots.filter((s) => s.kind === 'low' || s.gap < 0 || (s.kind !== 'belly' && s.gap < (s.kind === 'side' ? side : over) - 1e-3));
    row.short = track.bends.filter((b) => b.has < b.want - 1e-3);
    row.far = drive.tooFar(most);
    row.widest = drive.widest();
    row.askew = drive.pose(drive.long).steer;
    for (const { z } of swept.line) ((f) => f && !row.floors.includes(f) && row.floors.push(f))(floorAt(site.floors, z));
    // ───────── 까닭과 결과 ─────────
    const { why } = row;
    if (drive.long < track.long - 1e-6) why.push('stuck');
    if (swept.lost > 1e-3) why.push('floor');
    if (swept.gates.length) why.push('door');
    if ([...(row.floors.length ? row.floors : [null])].some((f) => blind.has(f?.key ?? ''))) why.push('blind');
    if ([...near].some((id) => site.rough.has(id))) why.push('rough');
    if (swept.steps.length || swept.spots.some((s) => s.kind === 'low')) why.push('low');
    if (car.belly === undefined && bentFloor(drive, deck, swept, car)) why.push('belly');
    const { spots } = swept;
    row.state = spots.some((s) => (s.kind === 'side' ? s.body! < 0 : s.kind !== 'low' && s.gap < 0)) ? 'hit'
      : spots.some((s) => s.kind === 'side' && s.gap < 0) ? 'mirror'
      : row.far.length ? 'turn'
      : spots.some((s) => s.kind === 'side' || s.kind === 'head') ? 'tight'
      : why.length ? 'unknown' : 'ok';
  }
  found.rows = rows;
  return found;
}
/** 문이 난 벽의 두께의 반: 문틀은 벽의 두께 어디에나 설 수 있다. 개구부의 양옆 0.25 m에 선 벽을 문의 가운데에서 잰다 */
function thickAt(around: Surround, c: readonly [number, number], u: readonly [number, number], n: readonly [number, number], half: number, z: number, top: number, least: number): number {
  let deep = least;
  const far = half + 0.25;
  const [wx, wy] = [Math.abs(u[0]) * far + Math.abs(n[0]) * 0.6, Math.abs(u[1]) * far + Math.abs(n[1]) * 0.6];
  for (const t of around.at([c[0] - wx, c[1] - wy, z + 0.1, c[0] + wx, c[1] + wy, top])) {
    if (t.role !== 'wall') continue;
    const P = around.local(t, [c[0] - wx, c[1] - wy, c[0] + wx, c[1] + wy]);
    let [low, high] = [Infinity, -Infinity];
    const beside = [false, false];
    for (let o = 0; o + 8 < P.length; o += 9) {
      const at = [0, 3, 6].map((k) => ((x, y) => [x * u[0] + y * u[1], x * n[0] + y * n[1]] as const)(P[o + k]! - c[0], P[o + k + 1]! - c[1]));
      // 개구부의 옆에서 벽의 두 면까지: 문의 줄과 나란한 면만 본다(직각으로 선 이웃 벽은 더 깊다)
      const [a, b] = [Math.min(...at.map((p) => p[0])), Math.max(...at.map((p) => p[0]))];
      const [lo, hi] = [Math.min(...at.map((p) => p[1])), Math.max(...at.map((p) => p[1]))];
      if (hi - lo < 1e-3 && b - a > 1e-3 && b > 0 - far && a < far && Math.abs(lo) < 0.6) {
        [low, high] = [Math.min(low, lo), Math.max(high, lo)];
        beside[0] ||= a < 0 - half - 1e-3;
        beside[1] ||= b > half + 1e-3;
      }
    }
    // 문의 줄이 그 벽의 두께 안에 있고 개구부의 양옆에 다 서 있어야 문이 난 벽이다
    if (beside[0] && beside[1] && low <= least + 0.05 && high >= 0 - least - 0.05) deep = Math.max(deep, 0 - low, high);
  }
  return deep;
}
export type { Pose };
/** 줄 하나에서 가장 급한 데: 들어간 것, 아니면 가장 가까운 것 */
export const worstOf = ({ swept }: DriveRow): DriveSpot | undefined => swept && (swept.spots.find((s) => s.kind !== 'low') ?? swept.near ?? swept.low);
