/**
 * 주차 칸마다 댈 수 있는지(136차, 순수 — DOM 없음): 파일의 주차 칸과 손으로 놓은 줄을 모으고, 칸 둘레의 것과 함께 워커에 나눠 맡긴다. 찾는 셈은 bayfind.ts, 넣은 값은 baybook.ts, 표와 그림은 baysheet.ts
 *
 * - 칸: 정해진 형이 PARKING인 방과 이름에 그 말이 든 방, 그리고 손으로 놓은 줄의 칸이다. PARKING은 차로까지 든 방에도 쓰므로(rooms.ts), 이 차 두 대가 나란히나 앞뒤로 들어가는 방은 칸 하나로 보지 않고 그 수를 말한다
 *   「없는 것으로 볼 것」의 말이 이름에 든 방도 칸이 아니다
 * - 칸의 네모는 바닥을 두른 볼록한 모양의 가장 작은 네모다. 그 모양이 네모의 97%가 안 되면(평행사변형 · 세모) 네모난 칸이 아니라 셈하지 않는다
 * - 들어오는 쪽: 짧은 두 쪽 가운데 바로 바깥이 다른 칸이 아닌 쪽이다. 둘 다 트였으면 두 쪽에서 다 찾아 나은 것을, 둘 다 막혔으면(평행 주차 · 앞뒤로 댄 칸) 셈하지 않는다
 * - 차로의 방향: 양옆의 칸이 같은 만큼씩 비켜 놓인 줄이면 그 줄의 방향이고(비스듬한 칸), 아니면 칸의 앞줄과 나란하다
 * - 다른 칸에는 같은 차가 서 있다고 본다(비었다고 볼 수도 있다). 형상이 없는 벽이나 기둥이 있는 층과, 형상을 끝까지 만들지 못한 것이 곁에 있는 칸은 댄다고 하지 않는다
 * - 말하지 않는 것: 법의 칸 크기와 대수, 실제 운전 솜씨, 일방통행, 차로까지 오는 길, 평행 주차
 * - 결정(2027-01-02): 바깥 0.3 m를 보는 것, 97%, 비켜 놓인 것이 사이의 14%(8°)를 넘으면 비스듬한 줄로 보는 것은 스스로 정했다
 * - 일의 양: 칸마다 한 번 찾는다. 워커는 코어의 수 − 2, 넷까지(손가락으로 쓰는 기기는 하나)
 */
import type { ExpressId } from '../contracts';
import { type BaySet, bayBoxes, type BayRow, baysLack, type BayLack, MOVES } from './baybook';
import { type BayFound, type BayPlace, type BayState, type BayWorld, findBays } from './bayfind';
import { namedIn } from './checkbook';
import type { Counted } from './cutjobs';
import { hullOf } from './ductgauge';
import { type DriveOdd, type DriveSet, oddIn } from './drivebook';
import type { DriveThing } from './drivegauge';
import { type DriveSite, floorOfLine, groundOf } from './drivejobs';
import { type Car, mostOf, type P2 } from './drivepath';
import { pacer } from './dxf';
import type { JoineryFloor } from './joinery';
import { areaOf, segsOf } from './planarea';
import type { Paced } from './plancut';
import type { RoomIn } from './roomgauge';
import { type Box, boxOf, Seats } from './shelf';
import { baseOf } from './walkjobs';
import type { FromBays } from '../worker/bays';

/** 셈하지 못한 까닭: 네모가 아님 · 앞뒤가 다 다른 칸 · 곁의 칸과 어긋나 차로의 방향을 모름 · 층을 모름 · 칸에 바닥이 없음 · 바닥이 없는 데를 지남 · 바닥의 턱 · 뺄 값을 비운 문 · 배를 보지 못함 · 막다른 쪽에서 들어와야 함 · 형상이 없는 벽 · 덜 만든 것이 곁에 있음 */
export type BayBlur = 'shape' | 'along' | 'lane' | 'storey' | 'floor' | 'bare' | 'step' | 'gate' | 'belly' | 'trap' | 'blind' | 'rough';
export interface Bay {
  /** 적힌 번호나, 줄의 이름과 차례 */
  name: string;
  /** 파일의 방이면 그 번호 */
  id?: ExpressId;
  floor: JoineryFloor | null;
  z: number;
  /** 네 귀(장면) */
  ring: P2[];
  place: BayPlace | null;
  why: BayBlur[];
  found: BayFound | null;
}
export interface BaySite {
  drive: DriveSite;
  rooms: readonly RoomIn[];
}
export interface BaysFound {
  site: BaySite;
  set: BaySet;
  drive: DriveSet;
  missing: BayLack[];
  odd: DriveOdd | null;
  car: Car | null;
  bays: Bay[];
  /** 차가 서 있다고 본 칸들의 차례: 찾은 것의 번호 −1 − i가 가리킨다 */
  stood: Bay[];
  /** 칸 하나로 보지 않은 큰 방과 형상이 없는 방의 수, 없는 것으로 본 요소의 수 */
  large: number;
  shapeless: number;
  skipped: number;
}
/** 칸의 결과: 찾았어도 그 둘레를 다 알지 못하면 모른다고 한다 */
export const stateOf = ({ found, why }: Bay): BayState => (found && (found.state === 'none' || found.state === 'small' || !why.length) ? found.state : 'unknown');
const OUTSIDE = 0.3;
const SQUARE = 0.97;
const LEAN = 0.14;

/** 한 번 모아 두고 값을 바꿔도 다시 쓰는 것 */
export async function baySite(stopped: () => boolean, counted: Counted): Promise<BaySite | null> {
  const drive = await counted.drivable(stopped);
  const rooms = drive && (await counted.rooms(stopped));
  return rooms && !stopped() ? { drive, rooms: rooms.rooms } : null;
}
/** 점들을 두른 가장 작은 네모: 가운데, 긴 쪽의 단위 벡터, 폭과 길이. full은 볼록한 모양이 그 네모를 다 채우는지 */
export function squareOf(points: readonly P2[]): { mid: P2; out: P2; wide: number; long: number; full: boolean } | null {
  const ring = hullOf([...points], 1e-4);
  if (ring.length < 3) return null;
  const size = Math.abs(areaOf(segsOf(ring.flat())));
  let best: { mid: P2; out: P2; wide: number; long: number } | null = null;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-3) return;
    const u: P2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    const p = boxOf(ring.flatMap(([x, y]) => [x * u[0] + y * u[1], y * u[0] - x * u[1]]));
    const [w, d] = [p[2] - p[0], p[3] - p[1]];
    // 거의 같은 넓이면 앞의 변을 쓴다: 반올림으로 방향이 갈리지 않는다
    if (best && w * d > best.wide * best.long * (1 - 1e-6)) return;
    const [x, y] = [(p[0] + p[2]) / 2, (p[1] + p[3]) / 2];
    best = { mid: [u[0] * x - u[1] * y, u[1] * x + u[0] * y], out: w > d ? u : [0 - u[1], u[0]], wide: Math.min(w, d), long: Math.max(w, d) };
  });
  const got = best as { mid: P2; out: P2; wide: number; long: number } | null;
  return got && { ...got, full: size > SQUARE * got.wide * got.long };
}
const corners = ({ mid, out, wide, long }: Pick<BayPlace, 'mid' | 'out' | 'wide' | 'long'>): P2[] => ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]) => [mid[0] + (out[0] * a * long) / 2 - (out[1] * b * wide) / 2, mid[1] + (out[1] * a * long) / 2 + (out[0] * b * wide) / 2]);

/** 칸들을 모은다. 값이 비어도 모은다: 창의 평면에 보인다 */
export function baysIn(site: BaySite, set: BaySet, car: Pick<Car, 'long' | 'mirror'> | null, skip: string | undefined): Pick<BaysFound, 'bays' | 'large' | 'shapeless'> {
  const { shift } = site.drive;
  const bays: Bay[] = [];
  let [large, shapeless] = [0, 0];
  for (const r of site.rooms) {
    const title = [r.fact.number, r.fact.name].filter(Boolean).join(' ');
    if ((!r.fact.parking && !namedIn(set.words, title)) || namedIn(skip, title)) continue;
    const segs = r.shape?.bbox ? baseOf(r.shape) : [];
    if (!segs.length) {
      shapeless++;
      continue;
    }
    const points = Array.from({ length: segs.length / 2 }, (_, i): P2 => [segs[i * 2]!, segs[i * 2 + 1]!]);
    const square = squareOf(points);
    if (!square) {
      shapeless++;
      continue;
    }
    const { full, ...own } = square;
    if (car && (own.wide >= 2 * car.mirror || own.long >= 2 * car.long)) {
      large++;
      continue;
    }
    const z = r.shape!.bbox![2]!;
    bays.push({ name: title || `#${r.id}`, id: r.id, floor: r.floor, z, ring: full ? corners(own) : hullOf(points, 1e-4), place: full ? { ...own, z, mouths: [] } : null, why: full ? [] : ['shape'], found: null });
  }
  for (const row of set.rows ?? []) placed(site, row, shift, bays);
  lanes(bays);
  return { bays, large, shapeless };
}
function placed(site: BaySite, row: BayRow, shift: readonly [number, number, number], bays: Bay[]): void {
  const floor = floorOfLine(site.drive, row);
  const z = row.z === undefined ? floor?.z : row.z - shift[2];
  bayBoxes(row).forEach(({ mid, into }, i) => {
    const own = { mid: [mid[0] - shift[0], mid[1] - shift[1]] as P2, out: [0 - into[0], 0 - into[1]] as P2, wide: row.wide, long: row.long };
    // 줄의 오른쪽이 차로다: 들어오는 쪽을 안다
    const lane: P2 = [Math.cos((row.way * Math.PI) / 180), Math.sin((row.way * Math.PI) / 180)];
    bays.push({ name: row.count > 1 ? `${row.name}-${i + 1}` : row.name, floor, z: z ?? 0, ring: corners(own), place: z === undefined ? null : { ...own, z, mouths: [1], ...(row.lean === undefined ? {} : { lane }) }, why: z === undefined ? ['storey'] : [], found: null });
  });
}
/** 들어올 수 있는 쪽과 차로의 방향을 둘레의 칸에서 정한다 */
function lanes(bays: Bay[]): void {
  const seats = new Seats(bays.map((b) => boxOf(b.ring.flat())));
  const near = ([x, y]: P2, z: number, self: Bay, far = 0): Bay | undefined => seats.at([x - far, y - far, x + far, y + far]).map((i) => bays[i]!).find((b) => b !== self && Math.abs(b.z - z) < 1 && b.ring.every((p, i) => ((q) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]) >= -1e-9)(b.ring[(i + 1) % b.ring.length]!)));
  const side = new Map<Bay, [P2 | null, P2 | null]>();
  for (const b of bays) {
    const { place: p } = b;
    if (!p) continue;
    const at = (a: number, c: number): P2 => [p.mid[0] + p.out[0] * a - p.out[1] * c, p.mid[1] + p.out[1] * a + p.out[0] * c];
    if (b.id !== undefined) {
      p.mouths = ([1, -1] as const).filter((k) => !near(at(k * (p.long / 2 + OUTSIDE), 0), b.z, b));
      if (!p.mouths.length) b.why.push('along');
    }
    if (b.id === undefined) continue;
    side.set(b, ([1, -1] as const).map((k): P2 | null => {
      // 기둥만큼 떨어져 있어도, 비스듬히 어긋나 있어도 같은 줄이다. 나란한 칸만 본다
      const all = [1, 2, 3, 4].flatMap((j) => [-0.4, -0.2, 0, 0.2, 0.4].map((a) => near(at(a * p.long, k * (p.wide / 2 + OUTSIDE * j)), b.z, b)?.place)).flatMap((o) => (o && Math.abs(o.out[0] * p.out[1] - o.out[1] * p.out[0]) < 0.02 ? [[o.mid[0] - p.mid[0], o.mid[1] - p.mid[1]] as P2] : []));
      return all.reduce<P2 | null>((m, v) => (!m || Math.hypot(...v) < Math.hypot(...m) ? v : m), null);
    }) as [P2 | null, P2 | null]);
  }
  const slant = (p: BayPlace, v: P2): number => (v[0] * p.out[0] + v[1] * p.out[1]) / Math.abs(v[1] * p.out[0] - v[0] * p.out[1]);
  const put = (p: BayPlace, v: P2): void => {
    if (Math.abs(slant(p, v)) > LEAN) p.lane = ((l) => [v[0] / l, v[1] / l] as P2)(Math.hypot(...v));
  };
  // 양옆의 칸이 같은 줄에 있을 때만 줄의 방향을 안다. 줄의 끝 칸은 곁의 칸을 따른다
  for (const [b, [l, r]] of side) if (l && r && Math.hypot(l[0] + r[0], l[1] + r[1]) < 0.1 * Math.hypot(...l)) put(b.place!, l);
  const known = bays.filter((b) => b.place?.lane && b.id !== undefined);
  for (const [b, [l, r]] of side) {
    const v = l && r ? null : (l ?? r);
    if (!v || b.place!.lane) continue;
    const mate = known.find((o) => Math.hypot(o.place!.mid[0] - b.place!.mid[0] - v[0], o.place!.mid[1] - b.place!.mid[1] - v[1]) < 1e-6);
    if (mate && Math.abs(mate.place!.lane![0] * v[1] - mate.place!.lane![1] * v[0]) < 0.05 * Math.hypot(...v)) put(b.place!, v);
  }
  // 곁의 칸과 어긋나 놓였는데 줄의 방향을 정하지 못한 것은 직각 칸이라고 하지 않는다
  for (const [b, mates] of side) if (!b.place!.lane && mates.some((v) => v && Math.abs(slant(b.place!, v)) > LEAN)) b.why.push('lane');
}

/** 셈한다. 하나가 끝날 때마다 told에 끝난 수를 준다. 그만두었으면 null */
export async function baysOf(site: BaySite, set: BaySet, drive: DriveSet, stopped: () => boolean, told: (done: number, all: number) => void = () => {}): Promise<BaysFound | null> {
  const out: BaysFound = { site, set, drive, missing: baysLack(set, drive), odd: oddIn(drive), car: null, bays: [], stood: [], large: 0, shapeless: 0, skipped: 0 };
  if (out.missing.length || out.odd) return { ...out, ...baysIn(site, set, null, drive.skip) };
  const { long, wide, mirror, high, base, front, side, over } = drive as Required<Pick<DriveSet, 'long' | 'wide' | 'mirror' | 'high' | 'base' | 'front' | 'side' | 'over'>>;
  const car: Car = { long, wide, mirror, high, base, front, most: mostOf({ base, steer: drive.steer, round: drive.round, track: drive.track })!, ...(drive.track === undefined ? {} : { track: drive.track }), ...(drive.belly === undefined ? {} : { belly: drive.belly }) };
  Object.assign(out, { car }, baysIn(site, set, car, drive.skip));
  const own = out.bays.filter((b): b is Bay & { place: BayPlace } => !!b.place);
  out.stood = own;
  if (!own.some((b) => !b.why.length)) return out;
  // ───────── 칸 둘레의 것들 ─────────
  const gather = function* (): Paced<BayWorld & { near: Set<ExpressId>[] }> {
    const ground = groundOf(site.drive, drive);
    out.skipped = ground.skipped;
    const far = 4 * long + base / Math.tan(car.most);
    const things = new Set<DriveThing>();
    const near: Set<ExpressId>[] = [];
    let all: Box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const b of own) {
      yield;
      const [x0, y0, x1, y1] = boxOf(b.ring.flat());
      const box: Box = [x0 - far, y0 - far, x1 + far, y1 + far];
      all = [Math.min(all[0], box[0]), Math.min(all[1], box[1]), Math.max(all[2], box[2]), Math.max(all[3], box[3])];
      for (const t of ground.at([box[0], box[1], b.z - 3, box[2], box[3], b.z + high + 5])) things.add(t);
      // 덜 만든 것은 칸과 바로 앞의 차로에서만 본다
      const mine = new Set<ExpressId>();
      if (site.drive.rough.size) ground.at([x0 - long, y0 - long, b.z - 0.5, x1 + long, y1 + long, b.z + high + over], mine);
      near.push(mine);
    }
    const tops = yield* ground.tops(all);
    return { car, rule: { side, over, door: set.door!, wind: set.wind!, moves: set.moves ?? MOVES, ...(set.empty ? { empty: true } : {}), ...(set.nose ? { nose: true } : {}) }, things: [...things], tops, bays: own.map((b) => b.place), ask: own.map((b) => !b.why.length), near };
  };
  const world = await pacer(() => !stopped())(gather());
  if (!world) return null;
  const { near, ...load } = world;
  const got = await shared(load, stopped, told);
  if (!got) return null;
  const blind = new Set(site.drive.around.blind.map((b) => b.floor?.key ?? ''));
  own.forEach((b, i) => {
    const f = got[i];
    if (!f) return;
    b.found = f;
    const sure = f.state === 'ok' || f.state === 'tight' || f.state === 'door';
    b.why.push(...f.why, ...(sure && blind.has(b.floor?.key ?? '') ? ['blind' as const] : []), ...(sure && [...near[i]!].some((id) => site.drive.rough.has(id)) ? ['rough' as const] : []));
  });
  return out;
}
/** 워커에 나눠 맡긴다. 워커를 띄울 수 없으면 화면에서 조금씩 한다 */
async function shared(world: BayWorld, stopped: () => boolean, told: (done: number, all: number) => void): Promise<(BayFound | undefined)[] | null> {
  const out: (BayFound | undefined)[] = [];
  const ask = world.ask.flatMap((v, i) => (v ? [i] : []));
  const turn = new Map(ask.map((i, k) => [i, k]));
  let done = 0;
  const put = (i: number, f: BayFound): void => {
    if (!out[i]) told(++done, ask.length);
    out[i] = f;
  };
  const alone = async (): Promise<typeof out | null> => ((await pacer(() => !stopped())(findBays({ ...world, ask: world.ask.map((v, i) => v && !out[i]) }, put))) ? out : null);
  const count = Math.min(crew(), Math.ceil(ask.length / 4));
  if (!count) return alone();
  const workers: Worker[] = [];
  let timer = 0;
  try {
    const all = Array.from({ length: count }, (_, k) => new Promise<void>((done_, fail) => {
      const w = new Worker(new URL('../worker/bays.ts', import.meta.url), { type: 'module', name: 'opencad-ifc-bays' });
      workers.push(w);
      w.addEventListener('message', ({ data }: MessageEvent<FromBays>) => ('done' in data ? done_() : put(data.i, data.found)));
      w.addEventListener('error', (e) => fail(new Error(e.message || '워커 오류')));
      // 이웃한 칸은 셈의 양이 비슷하다: 하나씩 번갈아 맡긴다
      w.postMessage({ ...world, ask: world.ask.map((v, i) => v && turn.get(i)! % count === k) });
    }));
    const halt = new Promise<'halt'>((r) => (timer = window.setInterval(() => stopped() && r('halt'), 100)));
    return (await Promise.race([Promise.all(all), halt])) === 'halt' ? null : out;
  } catch {
    // 워커를 띄우지 못하거나 도중에 죽었으면 남은 칸만 화면에서
    return stopped() ? null : alone();
  } finally {
    clearInterval(timer);
    for (const w of workers) w.terminate();
  }
}
function crew(): number {
  if (typeof Worker === 'undefined' || typeof window === 'undefined') return 0;
  return globalThis.matchMedia?.('(pointer: coarse)').matches ? 1 : Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 2));
}
