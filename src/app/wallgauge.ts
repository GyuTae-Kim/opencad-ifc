/**
 * 벽마다의 길이 · 넓이 · 부피를 형상에서 잰다(83차 벽 종류표, 순수 — DOM 없음). 파일에 적힌 것과 형상은 워커(src/worker/quantity.ts walls)가, 모을 벽과 층은 walljobs.ts가 준다. 종류로 묶는 것은 walltypes.ts.
 *
 * - 길이와 넓이는 벽의 두께 가운데를 지나는 평면에서 본 것이다: 명세의 Length가 중심선의 길이이고 GrossSideArea · NetSideArea가 가운데 평면에서 본 넓이다(src/ifc/model/walls.ts). 비스듬히 맞댄 귀(연귀)에서는 두 벽의 가운데 선이 만나는 데까지다.
 *   개구부를 뺀 넓이는 뚫은 형상을, 빼지 않은 넓이와 길이는 뚫기 전의 형상을 그 평면으로 잘라 잰다. 구멍의 꼴은 가리지 않는다
 * - 굽거나 꺾인 벽: 길이는 두께의 가운데를 따라 잰 것(wallband.ts), 넓이는 부피 ÷ 두께다. 두께가 고른 띠에서 그것이 곧 가운데에서 본 넓이다
 * - 결정(2026-12-25) 같은 자리는 한 번만 센다. 벽의 끝이 다른 벽에 두께를 다 넣어 묻혔으면 묻힌 만큼은 그 벽의 길이와 넓이가 아니다(다른 벽의 면까지). 서로 그렇게 묻혔으면(귀를 둘 다 끝까지 그린 파일, 서로 지나는 벽) 두꺼운 벽,
 *   두께가 같으면 GlobalId가 앞선 벽에 남긴다(turns.ts — 103차. 전에는 먼저 적힌 벽이라 파일을 다시 내보내면 달라졌다). 두께의 일부만 겹친 귀(가운데 선끼리 만나는 것)는 길이와 넓이를 줄이지 않는다: 가운데 선까지가 그 벽의 길이다. 부피는 어느 쪽이든 겹친 데를 한 번만 센다
 * - 묻힌 데가 벽 높이의 절반에 못 미치면(낮은 벽이 지나는 자리) 넓이만 빼고 길이는 그대로다
 * - 바깥을 보는 켜: 켜의 자리를 아는 벽에서, 층마다 벽과 창 · 문 · 기둥 · 커튼월로 둘러싸인 데를 찾아 어느 켜 쪽이 바깥인지 본다. 양쪽이 모두 건물 속이면 안벽이고, 어느 쪽인지 가릴 수 없으면 모르는 것이다
 * - 일의 양: 벽마다 삼각형의 수, 겹친 벽의 짝마다 두 벽의 삼각형의 수. 바깥을 찾는 일은 켜의 자리를 아는 벽이 든 층마다 칸의 수(많아야 4백만)
 */
import type { ExpressId, WallFact, WallShape } from '../contracts';
import { soup, type Soup } from './clashgeom';
import type { JoineryFloor } from './joinery';
import { lapVolumes, type LapAsk, volumeOf } from './lapvolume';
import type { Paced } from './plancut';
import { byNumber, type Turn } from './turns';
import { Ground, type Seg } from './walldims';

type V3 = readonly [number, number, number];
export interface WallIn {
  /** 도면의 번호(plancut.ts drawnId) */
  id: ExpressId;
  fact: WallFact;
  shape: WallShape;
  floor: JoineryFloor | null;
}
export interface Amounts {
  long: number;
  gross: number;
  net: number;
}
export interface WallGauge {
  /** 두께(m)와, 겹친 데를 뺀 길이 · 넓이 둘. 벽의 두 면을 정할 수 없으면 없다 */
  thick?: number;
  size?: Amounts;
  /** 겹친 데를 뺀 부피 */
  volume: number;
  /** 겹친 데를 빼지 않은 것 */
  whole: Partial<Amounts> & { volume: number };
  bent: boolean;
  /** 겹친 자리를 넘겨준 벽들과, 두께를 다 넣어 묻혀 넓이에서도 뺐는지(93차 — 물량 내역서가 그 자리를 다시 빼지 않게) */
  to?: ReadonlyMap<ExpressId, boolean>;
  /** 바깥을 보는 쪽: 첫 켜 · 끝 켜 · 양쪽 다 건물 속(안벽) · 모름. 켜의 자리를 모르면 없다 */
  side?: 'first' | 'last' | 'inside' | '';
  /** 다른 벽 속에 모두 들어 세지 않는 것 */
  twin?: true;
}

const dot = (a: ArrayLike<number>, x: number, y: number, z: number): number => a[0]! * x + a[1]! * y + a[2]! * z;
/** 같은 자리로 보는 거리(m)와, 가운데 평면을 옮기는 거리: 켜마다의 입체가 맞닿은 면과 겹치지 않게 */
const TINY = 1e-9;
const NUDGE = 3e-6;
/** 다른 벽 속에 모두 들었다고 보는, 남은 부피의 몫 */
const GONE = 0.01;
/** 같은 두께로 보는 차이(m) */
const ALIKE = 1e-4;

/** 토막들(u0, v0, u1, v1 차례)로 두른 영역들: 입체마다 하나 */
type Region = readonly (readonly number[])[];
/** 벽을 보는 틀: 두께의 방향 · 벽을 따라 수평 · 위, 두께의 처음과 끝 */
interface View {
  n: V3;
  u: V3;
  v: V3;
  lo: number;
  hi: number;
}

/** 입체마다 평면 n·p = at에서 잘린 토막들 */
function slice(solids: readonly Pick<Soup, 'P' | 'box'>[], { n, u, v }: Pick<View, 'n' | 'u' | 'v'>, at: number): number[][] {
  return solids.map(({ P }) => {
    const out: number[] = [];
    for (let o = 0; o < P.length; o += 9) {
      const d = [0, 3, 6].map((k) => dot(n, P[o + k]!, P[o + k + 1]!, P[o + k + 2]!) - at);
      const up = d.map((x) => x >= 0);
      if (up[0] === up[1] && up[1] === up[2]) continue;
      for (let i = 0; i < 3; i++) {
        const j = (i + 1) % 3;
        if (up[i] === up[j]) continue;
        const t = d[i]! / (d[i]! - d[j]!);
        const p = [0, 1, 2].map((k) => P[o + i * 3 + k]! + (P[o + j * 3 + k]! - P[o + i * 3 + k]!) * t) as [number, number, number];
        out.push(dot(u, ...p), dot(v, ...p));
      }
    }
    return out;
  });
}

type Span = [number, number];
/** 겹친 구간을 이은 것 */
function merged(list: Span[]): Span[] {
  const out: Span[] = [];
  for (const [a, b] of list.sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}
const sum = (l: readonly Span[]): number => l.reduce((s, [a, b]) => s + b - a, 0);
/** 두 구간 목록이 함께 덮은 길이 */
function common(p: readonly Span[], q: readonly Span[]): number {
  let [i, j, s] = [0, 0, 0];
  while (i < p.length && j < q.length) {
    s += Math.max(0, Math.min(p[i]![1], q[j]![1]) - Math.max(p[i]![0], q[j]![0]));
    if (p[i]![1] < q[j]![1]) i++;
    else j++;
  }
  return s;
}

/** 덮는 영역 하나와, 덮는다고 볼 u의 구간들(없으면 모두) */
interface Cover {
  region: Region;
  within?: readonly Span[];
}
/**
 * own에서 covers가 덮은 데를 뺀 넓이와 u를 따라 잰 길이. 토막의 끝과 만나는 점에서 u로 나눈 띠마다 폭이 곧게 변하므로 가운데의 높이 × 너비가 꼭 그 넓이다.
 * met은 covers에 닿은 데의 u 구간들이다. 길이는 높이의 절반 넘게 남은 띠만 센다
 */
function sweep(own: Region, covers: readonly Cover[]): { area: number; long: number; met: Span[] } {
  interface Bit { a: number; b: number; va: number; vb: number; set: number }
  const bits: Bit[] = [];
  const add = (region: Region, from: number): void =>
    region.forEach((s, k) => {
      for (let i = 0; i + 3 < s.length; i += 4) {
        const [p, q] = s[i]! <= s[i + 2]! ? [i, i + 2] : [i + 2, i];
        if (s[q]! - s[p]! > TINY) bits.push({ a: s[p]!, b: s[q]!, va: s[p + 1]!, vb: s[q + 1]!, set: from + k });
      }
    });
  add(own, 0);
  const mine = own.length;
  const ends = bits.flatMap((x) => [x.a, x.b]);
  if (!ends.length) return { area: 0, long: 0, met: [] };
  const [lo, hi] = [ends.reduce((m, x) => Math.min(m, x)), ends.reduce((m, x) => Math.max(m, x))];
  /** 덮는 영역의 번호마다 그 구간들 */
  const within: (readonly Span[] | undefined)[] = [];
  for (const c of covers) {
    add(c.region, mine + within.length);
    c.region.forEach(() => within.push(c.within));
    for (const [a, b] of c.within ?? []) ends.push(a, b);
  }
  bits.sort((x, y) => x.a - y.a);
  // 서로 다른 입체의 토막이 엇갈리는 자리
  let live: Bit[] = [];
  for (const x of bits) {
    if (x.set >= mine) ends.push(x.a, x.b);
    live = live.filter((y) => y.b > x.a + TINY);
    for (const y of live) {
      if (y.set === x.set) continue;
      const [a, b] = [x.a, Math.min(x.b, y.b)];
      const at = (z: Bit, u: number): number => z.va + ((z.vb - z.va) * (u - z.a)) / (z.b - z.a);
      const [p, q] = [at(x, a) - at(y, a), at(x, b) - at(y, b)];
      if (p > TINY !== q > TINY && Math.abs(p - q) > TINY) ends.push(a + ((b - a) * p) / (p - q));
    }
    live.push(x);
  }
  const stops = ends.filter((x) => x >= lo && x <= hi).sort((x, y) => x - y);
  const out = { area: 0, long: 0, met: [] as Span[] };
  live = [];
  let next = 0;
  for (let i = 0; i + 1 < stops.length; i++) {
    const [a, b] = [stops[i]!, stops[i + 1]!];
    if (b - a <= TINY) continue;
    const m = (a + b) / 2;
    while (next < bits.length && bits[next]!.a <= m) live.push(bits[next++]!);
    live = live.filter((x) => x.b >= m);
    const hits = new Map<number, number[]>();
    for (const x of live) ((v) => hits.get(x.set)?.push(v) ?? hits.set(x.set, [v]))(x.va + ((x.vb - x.va) * (m - x.a)) / (x.b - x.a));
    const spans = (want: (set: number) => boolean): Span[] =>
      merged([...hits].flatMap(([set, l]) => (want(set) ? l.sort((p, q) => p - q).flatMap((v, k): Span[] => (k % 2 ? [[l[k - 1]!, v]] : [])) : [])));
    const is = spans((set) => set < mine);
    const off = spans((set) => set >= mine && (within[set - mine]?.some(([p, q]) => m > p && m < q) ?? true));
    const [all, gone] = [sum(is), common(is, off)];
    out.area += (all - gone) * (b - a);
    if (all - gone > Math.max(TINY, all / 2)) out.long += b - a;
    if (gone > 1e-4) {
      const last = out.met[out.met.length - 1];
      if (last && a - last[1] <= 1e-6) last[1] = b;
      else out.met.push([a, b]);
    }
  }
  return out;
}

interface Body {
  id: ExpressId;
  net: Soup[];
  /** 개구부를 뚫기 전의 것(뚫지 않은 벽이면 net) */
  full: Soup[];
  vol: number;
  /** 뚫기 전의 부피 */
  bulk: number;
  /** 상자(뚫은 것 · 뚫기 전의 것) */
  box: Float64Array;
  hull: Float64Array;
  thick?: number;
  view?: View;
  /** 가운데 평면의 자리와, 거기서 본 개구부를 뚫기 전 · 뚫은 영역 */
  mid: number;
  gross: Region;
  cut: Region;
  whole: WallGauge['whole'];
}
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function bodyOf({ id, shape }: WallIn): Body | null {
  if (shape.why || !shape.solids.length) return null;
  const move = (l: readonly Float64Array[]): Soup[] => l.map((P) => soup(P.map((v, i) => v + shape.at[i % 3]!)));
  const net = move(shape.solids);
  const full = shape.whole ? move(shape.whole) : net;
  const boxOf = (l: readonly Soup[]): Float64Array => l.reduce((m, s) => m.map((v, k) => (k < 3 ? Math.min(v, s.box[k]!) : Math.max(v, s.box[k]!))), new Float64Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]));
  const box = boxOf(net);
  const volume = (l: readonly Soup[]): number => l.reduce((s, x) => s + volumeOf(x.P), 0);
  const vol = volume(net);
  const bulk = full === net ? vol : volume(full);
  const base: Body = { id, net, full, vol, bulk, box, hull: full === net ? box : boxOf(full), mid: 0, gross: [], cut: [], whole: { volume: vol } };
  const { n, bent } = shape;
  if (bent) {
    const { thick, long } = bent;
    return { ...base, thick, whole: { volume: vol, gross: bulk / thick, net: vol / thick, ...(long === undefined ? {} : { long }) } };
  }
  if (!n) return base;
  const flat = Math.hypot(n[0], n[1]);
  // 바닥에 누운 벽은 어느 쪽이 길이인지 알 수 없다
  if (flat < 0.2) return base;
  const u: V3 = [-n[1] / flat, n[0] / flat, 0];
  const v = cross(n, u);
  let [lo, hi] = [Infinity, -Infinity];
  for (const { P } of full) for (let i = 0; i < P.length; i += 3) ((d) => ((lo = Math.min(lo, d)), (hi = Math.max(hi, d))))(dot(n, P[i]!, P[i + 1]!, P[i + 2]!));
  const view: View = { n, u, v, lo, hi };
  // 두 장으로 나뉜 벽의 가운데는 비어 있다: 가장 넓게 잘리는 데를 본다
  let best: { at: number; gross: Region; seen: ReturnType<typeof sweep> } | undefined;
  for (const f of [0.5, 0.25, 0.75, 0.1, 0.9]) {
    const at = lo + (hi - lo) * f + NUDGE;
    const gross = slice(full, view, at);
    const seen = sweep(gross, []);
    if (!best || seen.area > best.seen.area * 1.5) best = { at, gross, seen };
    if (best.seen.area * (hi - lo) > 0.5 * bulk) break;
  }
  const { at, gross, seen } = best!;
  const cut = full === net ? gross : slice(net, view, at);
  return { ...base, thick: hi - lo, view, mid: at, gross, cut, whole: { volume: vol, long: seen.long, gross: seen.area, net: sweep(cut, []).area } };
}

/** 벽 a의 어느 데가 벽 b 속에 두께를 다 넣어 묻혔는지(가운데 평면에서 본 u의 구간들). 없으면 빈 것 */
function sunk(a: Body, b: Body): Span[] {
  if (!a.view) return [];
  const { lo, hi } = a.view;
  const t = hi - lo;
  const seen = (at: number): Span[] => sweep(slice(a.full, a.view!, at), [{ region: slice(b.net, a.view!, at) }]).met;
  const inner = Math.min(1e-3, t / 20);
  const planes = [lo + inner, (lo + hi) / 2 - inner, (lo + hi) / 2 + inner, hi - inner];
  let own = sweep(a.gross, [{ region: slice(b.net, a.view, a.mid) }]).met;
  for (const at of planes) {
    if (!own.length) break;
    // 비스듬히 지나는 벽은 두께의 앞뒤에서 자리가 옮겨 간다
    const list = seen(at);
    own = own.filter(([p, q]) => list.some(([x, y]) => x < q + t && y > p - t));
  }
  return own;
}

/** 상자 a가 상자 b에 거의 다 드는지(제 크기의 1%까지 나와도) */
const nested = (a: Float64Array, b: Float64Array): boolean => [0, 1, 2].every((k) => ((pad) => a[k]! >= b[k]! - pad && a[k + 3]! <= b[k + 3]! + pad)(GONE * (a[k + 3]! - a[k]!) + ALIKE));

/** 모든 벽을 잰다. fences는 층의 바닥 높이마다, 벽이 아니면서 건물을 두르는 것(창 · 문 · 기둥 · 커튼월)을 바닥에서 1.2 m 위에서 자른 선들 */
export function* gaugeWalls(walls: readonly WallIn[], fences: (floor: JoineryFloor) => readonly Seg[], turn: Turn = byNumber): Paced<Map<ExpressId, WallGauge>> {
  const out = new Map<ExpressId, WallGauge>();
  const bodies: Body[] = [];
  for (const w of walls) {
    yield;
    const b = bodyOf(w);
    if (b) bodies.push(b);
  }
  const boxes = new Float64Array(bodies.length * 6);
  bodies.forEach((b, i) => boxes.set(b.box, i * 6));
  const pairs: { a: number; b: number; volume: number }[] = [];
  /** 벽들이 겹쳐 두 번 더해진 부피. plain이면 개구부를 뚫기 전의 형상으로 */
  const run = function* (list: readonly number[], ask: Partial<LapAsk> = {}, plain = false): Paced<number> {
    const g = lapVolumes(list.length, list.length === bodies.length ? boxes : new Float64Array(list.flatMap((i) => [...bodies[i]!.box])), function* (k) {
      const { net, full, box } = bodies[list[k]!]!;
      return { shape: { solids: plain ? full : net, box }, at: [0, 0, 0] as const };
    }, { kin: () => 0, ...ask });
    for (;;) {
      const r = g.next();
      if (r.done) return r.value.volume.reduce((s, v) => s + v, 0);
      yield;
    }
  };
  if (bodies.length > 1) yield* run(bodies.map((_, i) => i), { pair: ({ a, b, volume }) => void pairs.push({ a, b, volume }) });
  /** 벽마다, 겹친 데를 넘겨주는 상대들과 묻힌 자리 */
  const lost = bodies.map((): { to: number; volume: number; at: Span[] }[] => []);
  /** 겹친 데가 남는 차례: 두꺼운 벽, 두께가 같으면 turn */
  const first = (a: Body, b: Body): boolean => ((d) => (Math.abs(d) > ALIKE ? d > 0 : turn(a.id, b.id) < 0))((a.thick ?? 0) - (b.thick ?? 0));
  const twins = new Set<number>();
  for (const { a, b, volume } of pairs) {
    yield;
    const [x, y] = [sunk(bodies[a]!, bodies[b]!), sunk(bodies[b]!, bodies[a]!)];
    const loses = x.length && !y.length ? a : y.length && !x.length ? b : first(bodies[a]!, bodies[b]!) ? b : a;
    lost[loses]!.push({ to: loses === a ? b : a, volume, at: loses === a ? x : y });
    // 같은 벽을 두 번 적으면서 개구부는 한쪽에만 낸 파일: 개구부를 메운 만큼이 남는 것이 아니다
    if (nested(bodies[loses]!.hull, bodies[loses === a ? b : a]!.hull) && (yield* run([a, b], {}, true)) >= (1 - GONE) * bodies[loses]!.bulk) twins.add(loses);
  }
  for (const [i, body] of bodies.entries()) {
    yield;
    const mine = lost[i]!;
    let gone = mine.reduce((s, l) => s + l.volume, 0);
    // 상대끼리도 겹치면 그 자리는 두 번 뺀 것이다
    if (mine.length > 1 && pairs.some(({ a, b }) => mine.some((l) => l.to === a) && mine.some((l) => l.to === b))) gone = (yield* run([i, ...mine.map((l) => l.to)])) - (yield* run(mine.map((l) => l.to)));
    const { whole, thick, view } = body;
    const covers = !view ? [] : mine.filter((l) => l.at.length).map((l): Cover => ({ region: slice(bodies[l.to]!.net, view, body.mid), within: l.at }));
    const volume = twins.has(i) ? 0 : Math.max(0, body.vol - gone);
    const [g, n] = covers.length ? [sweep(body.gross, covers), sweep(body.cut, covers)] : [];
    const size = g && n ? { long: g.long, gross: g.area, net: n.area } : whole.long !== undefined && whole.gross !== undefined ? { long: whole.long, gross: whole.gross, net: whole.net! } : undefined;
    out.set(body.id, { ...(thick === undefined ? {} : { thick }), ...(size ? { size } : {}), volume, whole, bent: !view && thick !== undefined, ...(mine.length ? { to: new Map(mine.map((l) => [bodies[l.to]!.id, l.at.length > 0])) } : {}), ...(twins.has(i) || (volume < GONE * body.vol && size && size.gross < GONE * whole.gross!) ? { twin: true as const } : {}) });
  }
  yield* sides(walls, bodies, out, fences);
  return out;
}

/** 켜의 자리를 아는 벽마다 어느 켜 쪽이 바깥인지 적는다 */
function* sides(walls: readonly WallIn[], bodies: readonly Body[], out: Map<ExpressId, WallGauge>, fences: (floor: JoineryFloor) => readonly Seg[]): Paced<void> {
  const at = new Map(bodies.map((b) => [b.id, b]));
  const floors = new Map<string, WallIn[]>();
  for (const w of walls) if (at.has(w.id) && w.floor) floors.get(w.floor.key)?.push(w) ?? floors.set(w.floor.key, [w]);
  const flat = { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] } as const;
  for (const list of floors.values()) {
    yield;
    if (!list.some((w) => w.shape.way)) continue;
    const floor = list[0]!.floor!;
    const z = floor.z + 1.2;
    // 다른 층에 적힌 벽도 이 높이를 지나면 건물을 두른다
    const segs = bodies.flatMap((b) => (b.box[2]! < z && b.box[5]! > z ? slice(b.full, flat, z + NUDGE) : [])).flatMap((s) => Array.from({ length: s.length / 4 }, (_, i): Seg => [[s[i * 4]!, s[i * 4 + 1]!], [s[i * 4 + 2]!, s[i * 4 + 3]!]]));
    for (const s of fences(floor)) segs.push(s);
    if (!segs.length) continue;
    const ground = yield* Ground.of(segs, []);
    const reach = 1.6 * ground.size;
    for (const { id, shape } of list) {
      const [g, b] = [out.get(id), at.get(id)!];
      // 막이 어느 쪽인지 모르는 벽은 어느 켜가 밖인지도 모른다(121차)
      if (!shape.way || shape.way.either || !g || g.thick === undefined) continue;
      const { p, d } = shape.way;
      const l = Math.hypot(d[0], d[1]);
      if (l < 0.5) continue;
      const far = g.thick / 2 + reach;
      const spots: [number, number][] = [];
      if (b.view) {
        const { n, u, v } = b.view;
        const us = b.gross.flatMap((s) => s.filter((_, i) => i % 2 === 0));
        const [from, to] = [us.reduce((m, x) => Math.min(m, x), Infinity), us.reduce((m, x) => Math.max(m, x), -Infinity)];
        const high = dot(v, ...p);
        for (let i = 0; i < 9; i++) ((s) => spots.push([u[0] * s + v[0] * high + n[0] * ((b.view!.lo + b.view!.hi) / 2), u[1] * s + v[1] * high + n[1] * ((b.view!.lo + b.view!.hi) / 2)]))(from + ((to - from) * (i + 0.5)) / 9);
      } else spots.push([p[0], p[1]]);
      const open = (way: 1 | -1): number => spots.filter(([x, y]) => ground.outside(x + (way * d[0] * far) / l, y + (way * d[1] * far) / l)).length / spots.length;
      const [head, tail] = [open(-1), open(1)];
      g.side = head >= 0.6 && tail <= 0.2 ? 'first' : tail >= 0.6 && head <= 0.2 ? 'last' : head <= 0.2 && tail <= 0.2 ? 'inside' : '';
    }
  }
}
