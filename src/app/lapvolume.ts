/**
 * 요소끼리 겹친 곳의 부피(57차 — 모델 워커가 처음 쓸 때 받는다. 부르는 곳은 src/worker/quantity.ts).
 *
 * - 겹친 형상을 만들지 않고 겉면에서 셈한다(발산 정리): 부피 = Σ 면의 넓이 × 원점에서 면까지의 거리 ÷ 3. 요소마다 겉면 삼각형이 다른 요소의 속에 든 넓이를 정확히 재므로,
 *   면·변이 맞닿거나 똑같이 겹친 요소에서도 불리언처럼 열리거나 실패하는 일이 없다
 * - 덮은 넓이: 삼각형의 평면으로 다른 요소를 자른 선분들을 (u, v)로 내려놓고 v로 훑는다. 선분의 끝과 만나는 점 사이에서는 폭이 직선으로 변해 가운데의 폭 × 높이가 곧 넓이다
 * - 이웃이 많은 삼각형(기둥·배관이 수천 개 지나는 슬래브)은 한 높이에 선분이 몇 안 남을 때까지 u로 반씩 나눠 훑는다. 나란한 것 1,000개를 한꺼번에 훑으면 셈이 세제곱으로 는다
 * - 요소마다 몇십 nm씩 다른 쪽으로 밀어 놓고 셈한다. 똑같은 자리의 두 면 가운데 어느 쪽이 속인지가 늘 하나로 정해진다(어긋남은 닿은 넓이 × 40 nm 아래)
 * - 한 번만 세기: 한 점에 요소 n개가 겹치면 n−1번 더 센 것이다. 짝마다의 부피를 더하고, 셋 넘게 겹친 곳에서 그만큼 더 뺀 것을 바로잡는다
 * - 줄(row)로 가르기(58차): 같은 줄의 요소만 놓고 한 번만 셀 때 빠지는 부피를 줄마다 따로 낸다. 한 점에 줄 g의 요소가 n_g개면 n−1 = Σ(n_g−1) + (든 줄의 수−1)이라,
 *   전체에서 줄마다의 것을 뺀 나머지가 곧 서로 다른 줄 사이에 겹친 부피다
 * - 재질 사이(Kin)로 가르기: 같은 재질끼리 먼저 하나로 묶고, 정할 수 없는 것, 다른 재질의 차례로 묶는다. 셋을 더하면 늘 전체다
 * - 요소를 자리로 가르기(62차 — 켜로 된 벽의 켜, 이름 붙은 부분): 켜의 경계 평면을 그 요소만의 뚜껑으로 두고, 뚜껑의 겉넓이를 아래 켜에는 더하고 위 켜에는 뺀다. 뚜껑을 만들지 않고
 *   요소를 평면으로 자른 자리를 같은 셈으로 훑으므로 홈이나 구멍이 있어도 실패하지 않고, 켜마다의 것을 더하면 늘 가르지 않은 부피다. 겹친 상대가 어느 켜인지는 그 경계를 반쪽 공간으로 보아 함께 센다
 * - 굽거나 꺾인 벽의 켜(66차)는 똑바로 선 네모 기둥들을 이어 붙인 것이다. 뚜껑은 기둥마다 하나씩이고, 겉면이 어느 켜인지는 기둥의 네 면으로 잘라 가린다. 이웃한 두 기둥은 한 면을 같은 셈으로 나눠 쓰므로
 *   그 면에 꼭 놓인 겉면도 한쪽에만 든다
 * - 덮은 넓이만 쓰기(101차 — 거푸집 넓이): faces를 그대로 부른다. 면을 조금 띄운 자리에서 자르면 맞닿은 것도 덮은 것이 되고(by), 다른 높이의 수평 단면을 면에 내려놓을 수도 있다(far). 덮은 조각의 자리까지 받으려면 work.trace를 준다
 * - 겹친 데를 하나에게만 주기(93차 — 물량 내역서): 한 점에 든 요소들 가운데 누가 그 자리를 갖는지를 owner가 정하면, 요소의 자리(켜)마다 누구에게 얼마를 넘겨주는지를 낸다. 셋 넘게 겹친 데에서도 넘겨준 것을 뺀 부피를 모두 더하면 합친 부피다
 */
import type { LayerFold, LayerPlanes } from '../contracts';
import { BoxTree, type Soup, treeOf } from './clashgeom';

type V3 = [number, number, number];

/** 두 요소의 재질 사이: 0 같음 · 1 정할 수 없음 · 2 다름 */
export type Kin = 0 | 1 | 2;

/** 요소를 자리로 가르는 것: 나란한 평면들이거나, 굽거나 꺾인 벽을 따라 놓인 네모 기둥들. 형상의 좌표다 */
export type Cuts = LayerPlanes | LayerFold;
const dot = (a: Readonly<V3>, b: Readonly<V3>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** 형상을 by만큼(way −1이면 거꾸로) 옮긴 좌표에서 본 것 */
export function moveCuts(c: Cuts, by: Readonly<V3>, way: 1 | -1 = 1): Cuts {
  if (!('rows' in c)) return { n: c.n, at: c.at.map((v) => v + way * dot(c.n, by)) };
  const off = [way * dot(c.x, by), way * dot(c.y, by)];
  return { ...c, rows: c.rows.map((r) => r.map((v, i) => v + off[i & 1]!)) };
}
/** 입체 하나의 삼각형들 */
export type Lump = Pick<Soup, 'n' | 'P' | 'box' | 'tree'>;
/** 요소의 형상과, 그 좌표에 더하면 모두의 좌표(m)가 되는 자리. 자리가 하나뿐이면 cuts도 of도 없다 */
export interface Body {
  shape: { solids: readonly Lump[]; box: ArrayLike<number> };
  at: Readonly<V3>;
  cuts?: Cuts;
  /** 입체마다 든 자리(이름 붙은 부분) */
  of?: readonly number[];
}
/** 부피(m³)와 겹친 짝의 수 */
export interface Lapped {
  volume: number;
  pairs: number;
}
export interface Laps {
  /** 재질 사이마다 한 번만 셀 때 빠지는 부피와 겹친 짝의 수. 켜마다 재질 사이가 다른 짝은 저마다 센다 */
  volume: [number, number, number];
  pairs: [number, number, number];
  /** 겹친 짝의 수 */
  count: number;
  /** 줄마다 그 줄의 것끼리 겹친 것. 겹친 것이 없는 줄은 없다 */
  rows: Map<number, Lapped>;
  /** 서로 다른 줄끼리 겹친 것과, 한쪽이라도 줄을 정하지 못한 것 */
  across: Lapped;
  loose: Lapped;
}
/** 겹친 짝 하나: 두 요소의 자리마다의 부피. 더하면 volume이다 */
export interface LapPair {
  a: number;
  b: number;
  volume: number;
  cells: { s: number; t: number; volume: number }[];
}
/** 요소 a의 자리 s와 요소 b의 자리 t의 재질 사이 */
export type KinOf = (a: number, b: number, s: number, t: number) => Kin;
/** 요소 m이 든 점에 함께 든 다른 요소들을 보고 그 자리를 갖는 것의 표(0 이상 — 요소의 번호가 아니어도 된다). m이 그대로 가지면 −1 */
export type OwnerOf = (m: number, others: readonly number[]) => number;
/** 요소 m의 자리 s에서 by(OwnerOf가 준 표)에게 넘겨준 부피 */
export interface Taken {
  m: number;
  s: number;
  by: number;
  volume: number;
}
/** 요소 i의 자리 s가 든 줄. 정할 수 없으면 −1 */
export type RowOf = (i: number, s: number) => number;
export interface LapAsk {
  kin: KinOf;
  row?: RowOf;
  progress?(f: number): void;
  /** 겹친 짝마다 부른다 */
  pair?(p: LapPair): void;
  /** 겹친 데를 하나에게만 줄 때: 누가 갖는지와, 넘겨준 것들을 받는 곳 */
  owner?: OwnerOf;
  taken?(t: Taken): void;
}

/** 닫힌 입체 하나의 부피(첫 꼭짓점에서 재어 먼 자리의 반올림을 피한다) */
export const volumeOf = (P: Float64Array): number => {
  let v = 0;
  const [x, y, z] = [P[0]!, P[1]!, P[2]!];
  for (let o = 0; o < P.length; o += 9) {
    const [a, b, c, d, e, f, g, h, i] = Array.from(P.subarray(o, o + 9), (n, k) => n - [x, y, z][k % 3]!) as [number, number, number, number, number, number, number, number, number];
    v += a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  }
  return v / 6;
};

/** 겹친 곳의 평균 두께가 이보다 얇으면 맞닿은 것이다(m — 요소 안의 입체끼리 겹침을 보는 0.1 mm와 같다) */
const THIN = 1e-4;
/** 요소마다 미는 거리(m) */
const NUDGE = 2e-8;
/**
 * 요소의 차례에 곱해 미는 쪽을 정하는 세 수: x⁴ = x + 1의 근의 역수와 그 제곱과 세제곱. 셋과 1을 정수 배로 더해 0이 되는 짝이 없어, 두 요소가 어느 정수 비의 면을 따라서도 나란히 밀리지 않는다.
 * 93차 전의 것(x³ = x + 1의 근)은 뒤의 두 수를 더하면 꼭 1이라, y와 z로 45° 기운 면에서는 어느 두 요소도 서로 밀리지 않아 똑같이 겹친 지붕판의 두 면을 어느 쪽에서도 세지 않았다
 */
const PUSH: Readonly<V3> = [0.8191725133961645, 0.671043606703789, 0.5497004779019703];

/** 상자(여섯 수씩)를 1 µm와 크기의 백만분의 일만큼 넓힌 것 */
function widen(boxes: Float64Array): Float64Array {
  return boxes.map((x, i) => {
    const o = i - (i % 6);
    const pad = 1e-6 * (1 + Math.max(boxes[o + 3]! - boxes[o]!, boxes[o + 4]! - boxes[o + 1]!, boxes[o + 5]! - boxes[o + 2]!));
    return i - o < 3 ? x - pad : x + pad;
  });
}

/** 두 자리의 번호를 하나로 */
const WIDE = 65_536;
/** 겹친 곳 하나의 부피와, 그것을 두른 넓이 */
interface Room {
  vol: number;
  skin: number;
}
const thinRoom = (r: Room): boolean => 2 * r.vol <= THIN * r.skin;

/** 요소 n개(상자는 여섯 수씩 모두의 좌표)의 겹친 부피. body는 형상을 준다(만들지 못하면 null) */
export function* lapVolumes(n: number, boxes: Float64Array, body: (i: number) => Generator<void, Body | null>, { kin, row = () => 0, progress, pair, owner, taken }: LapAsk): Generator<void, Laps> {
  // 상자는 형상과 따로 셈한 것이라 마지막 자리가 다르다. 맞닿은 요소를 이웃에서 빠뜨리면 셋이 맞닿은 면을 한쪽에서만 세므로, 좌표의 반올림보다 넉넉히 넓혀 고른다
  const wide = widen(boxes);
  const tree = yield* BoxTree.grow(n, wide);
  const box = (i: number): Float64Array => boxes.subarray(i * 6, i * 6 + 6);
  /** 짝마다의 것. rooms는 어느 한쪽이라도 자리로 갈랐을 때 자리의 짝(a의 자리 × WIDE + b의 자리)마다의 것 */
  const pairs = new Map<number, Room & { a: number; b: number; mid: V3; rooms: Map<number, Room> | null }>();
  type Pair = typeof pairs extends Map<number, infer P> ? P : never;
  const pairOf = (i: number, j: number): Pair => {
    const [a, b] = i < j ? [i, j] : [j, i];
    let p = pairs.get(a * n + b);
    // 거리는 두 상자가 겹친 곳의 가운데에서 잰다: 넓이의 반올림이 거리만큼 커지지 않게
    if (!p) pairs.set(a * n + b, (p = { a, b, vol: 0, skin: 0, mid: [0, 1, 2].map((k) => (Math.max(box(a)[k]!, box(b)[k]!) + Math.min(box(a)[k + 3]!, box(b)[k + 3]!)) / 2) as V3, rooms: null }));
    return p;
  };
  const roomOf = (p: Pair, i: number, s: number, t: number): Room => {
    const key = p.a === i ? s * WIDE + t : t * WIDE + s;
    const all = (p.rooms ??= new Map());
    let r = all.get(key);
    if (!r) all.set(key, (r = { vol: 0, skin: 0 }));
    return r;
  };
  /** 넘겨준 것: 요소의 자리(m × WIDE + s)마다 받는 요소로 */
  const given = new Map<number, Map<number, Room>>();
  const give = (m: number, s: number, by: number, vol: number, skin: number): void => {
    const key = m * WIDE + s;
    const to = given.get(key) ?? new Map<number, Room>();
    given.set(key, to);
    const r = to.get(by) ?? { vol: 0, skin: 0 };
    to.set(by, r);
    r.vol += vol;
    r.skin += skin;
  };
  const volume: V3 = [0, 0, 0];
  const rows: Laps['rows'] = new Map();
  const loose: Lapped = { volume: 0, pairs: 0 };
  const inRow = (r: number, vol: number, one: number): void => {
    let x = r < 0 ? loose : rows.get(r);
    if (!x) rows.set(r, (x = { volume: 0, pairs: 0 }));
    x.volume += vol;
    x.pairs += one;
  };
  const nudge = (i: number, k: number): number => NUDGE * ((((i + 1) * PUSH[k]!) % 1) - 0.5);
  const work = { n: 0 };
  // 가까운 요소끼리 이어서 보면 형상을 덜 다시 만든다
  for (let s = 0; s < n; s++) {
    const i = tree.order[s]!;
    progress?.(s / n);
    if ((work.n += 1000) > STEP) yield void (work.n = 0);
    const near = tree.hits(wide.subarray(i * 6, i * 6 + 6)).filter((j) => j !== i);
    if (!near.length) continue;
    const own = yield* body(i);
    if (!own) continue;
    /** 선분의 번호가 뜻하는 것: 요소 id의 자리 slot에 든 입체들이거나, 그 요소를 가르는 평면 하나의 위쪽(up)이거나, 그 요소의 slot째 켜의 기둥들(in) */
    const tags: Tag[] = [];
    const known = new Map<number, number>();
    const tag = (id: number, slot: number, k?: Tag['k']): number => {
      const old = k ? undefined : known.get(id * WIDE + slot);
      if (old !== undefined) return old;
      const code = tags.push({ id, slot, ...(k ? { k } : {}) }) - 1;
      if (!k) known.set(id * WIDE + slot, code);
      return code;
    };
    /** 요소 id를 자리로 가르는 것. by는 그 형상의 좌표에 더하면 보는 요소의 좌표가 되는 자리 */
    const splitter = function* (id: number, cuts: Cuts, by: Readonly<V3>): Generator<void, Splitter> {
      if ('rows' in cuts) return yield* columns(moveCuts(cuts, by) as LayerFold, (slot) => tag(id, slot, 'in'));
      const edges = cuts.at.map((c): Edge => ({ n: cuts.n, c: c + cuts.n[0] * by[0] + cuts.n[1] * by[1] + cuts.n[2] * by[2], code: tag(id, 0, 'up') }));
      return (T, u, v) => edges.map((e) => above(e, T, u, v));
    };
    const others: Other[] = [];
    /** 이 요소와 이웃을 자리로 가르는 평면들 */
    const edges = new Map<number, Splitter>();
    let split = !!own.cuts || !!own.of;
    for (const j of near) {
      const b = yield* body(j);
      if (!b) continue;
      const by = [0, 1, 2].map((k) => b.at[k]! - own.at[k]! + (nudge(j, k) - nudge(i, k))) as V3;
      for (const [q, solid] of b.shape.solids.entries()) others.push({ id: j, code: tag(j, b.of?.[q] ?? 0), solid, tree: yield* treeOf(solid), by });
      if (b.cuts) edges.set(j, yield* splitter(j, b.cuts, by));
      split ||= !!b.cuts || !!b.of;
    }
    if (!others.length) continue;
    const mine = own.cuts ? yield* splitter(i, own.cuts, [0, 0, 0]) : null;
    const memo = new Map<string, Patch | null>();
    /**
     * 넓이 하나(du·dv)를 덮은 것들 cover에 나눠 적는다. N은 바깥 법선(길이는 넓이의 두 배), a는 면 위의 점.
     * slot은 보는 입체의 자리이고, cap이 있으면 cap − 1째와 cap째 자리 사이의 뚜껑이다(이 요소의 속인 곳만 뚜껑이다)
     */
    const add = (area: number, cover: number[], N: V3, a: V3, k: number, slot: number, cap: number): void => {
      const key = `${slot},${cap}|${cover}`;
      let patch = memo.get(key);
      if (patch === undefined) memo.set(key, (patch = patchOf(cover.map((c) => tags[c]!), i, slot, cap, kin, row, owner)));
      if (!patch) return;
      const { on, under, over, jumps, moves } = patch;
      const w = area / Math.abs(N[k]!);
      const lever = (mid: Readonly<V3>): number => (N[0] * (a[0] + own.at[0] - mid[0]) + N[1] * (a[1] + own.at[1] - mid[1]) + N[2] * (a[2] + own.at[2] - mid[2])) / 3;
      const skin = Math.hypot(...N) * w;
      for (const { id: j, slot: t } of on) {
        const p = pairOf(i, j);
        const v = lever(p.mid) * w;
        if (!cap) {
          p.vol += v;
          p.skin += skin;
        }
        if (!split) continue;
        const low = roomOf(p, i, under, t);
        low.vol += v;
        low.skin += skin;
        if (!cap) continue;
        const high = roomOf(p, i, over, t);
        high.vol -= v;
        high.skin += skin;
      }
      for (const [m, jump, turns] of jumps) {
        const b = box(m);
        const v = lever([(b[0]! + b[3]!) / 2, (b[1]! + b[4]!) / 2, (b[2]! + b[5]!) / 2]) * w;
        for (let l = 0; l < 3; l++) volume[l]! += jump[l]! * v;
        for (const [r, x] of turns) inRow(r, x * v, 0);
      }
      for (const [m, s, by, turn] of moves) {
        const b = box(m);
        give(m, s, by, turn * lever([(b[0]! + b[3]!) / 2, (b[1]! + b[4]!) / 2, (b[2]! + b[5]!) / 2]) * w, skin);
      }
    };
    const reach = new Float64Array(others.length * 6);
    others.forEach(({ solid, by }, o) => solid.box.forEach((x, k) => (reach[o * 6 + k] = x + by[k % 3]!)));
    const about = yield* BoxTree.grow(others.length, widen(reach));
    for (const [q, solid] of own.shape.solids.entries()) {
      const slot = own.of?.[q] ?? 0;
      yield* faces(solid.P, others, about, edges, mine, work, (area, cover, N, a, k) => add(area, cover, N, a, k, slot, 0));
    }
    if (own.cuts) {
      const lids = lidsOf(own.cuts, own.shape.box);
      const inside: Other[] = [];
      for (const solid of own.shape.solids) inside.push({ id: i, code: tag(i, 0), solid, by: [0, 0, 0], tree: yield* treeOf(solid) });
      const all = [...others, ...inside];
      const boxes = new Float64Array(all.length * 6);
      boxes.set(reach);
      inside.forEach(({ solid }, o) => boxes.set(solid.box, (others.length + o) * 6));
      const both = yield* BoxTree.grow(all.length, widen(boxes));
      for (const { P, n: up, c, cap } of lids) {
        // 이 요소의 속은 겉면을 자른 것과 같은 셈으로 가려야 뚜껑이 그 자리에 꼭 맞는다
        for (const x of inside) x.flat = { n: up, c };
        yield* faces(P, all, both, edges, null, work, (area, cover, N, a, k) => add(area, cover, N, a, k, 0, cap));
      }
    }
  }
  const count: V3 = [0, 0, 0];
  const across: Lapped = { volume: 0, pairs: 0 };
  let total = 0;
  for (const p of pairs.values()) {
    // 맞닿은 두 면은 좌표의 반올림만큼 겹친다: 겹친 것으로 세지 않는다
    if (thinRoom(p)) continue;
    const cells = cellsOf(p);
    pair?.({ a: p.a, b: p.b, volume: p.vol, cells });
    total++;
    const [kinds, homes] = [new Set<Kin>(), new Set<number>()];
    for (const { s, t, volume: v } of cells) {
      const l = kin(p.a, p.b, s, t);
      volume[l]! += v;
      kinds.add(l);
      const [q, r] = [row(p.a, s), row(p.b, t)];
      const home = q < 0 || r < 0 ? -1 : q === r ? q : -2;
      if (home > -2) inRow(home, v, 0);
      homes.add(home);
    }
    for (const l of kinds) count[l]!++;
    for (const r of homes) if (r > -2) inRow(r, 0, 1);
    if (homes.has(-2)) across.pairs++;
  }
  // 똑같은 자리의 면들을 요소마다 밀어 생긴 얇은 막만 뺀다. 평균 두께로 맞닿음을 가르면(thinRoom) 넓게 맞닿은 데의 겉넓이 때문에 다른 데에서 정말 겹친 자리까지 버린다(130차: 바닥판의 구멍 속에서 두 벽에 걸친 몰탈)
  if (taken) for (const [key, to] of given) for (const [by, r] of to) if (r.vol > 2 * NUDGE * r.skin) taken({ m: Math.floor(key / WIDE), s: key % WIDE, by, volume: r.vol });
  across.volume = volume[0] + volume[1] + volume[2] - loose.volume;
  for (const x of rows.values()) across.volume -= x.volume;
  return { volume: volume.map((v) => Math.max(0, v)) as V3, pairs: count, count: total, rows, across, loose };
}

/** 짝의 자리마다의 부피. 평균 두께가 THIN보다 얇게 걸친 자리는 맞닿은 것이라 빼고, 그 부피는 가장 많이 겹친 자리가 진다(더하면 늘 짝의 부피다) */
function cellsOf(p: Room & { rooms: Map<number, Room> | null }): LapPair['cells'] {
  if (!p.rooms) return [{ s: 0, t: 0, volume: p.vol }];
  const all = [...p.rooms].sort(([a], [b]) => a - b);
  const big = all.reduce((a, b) => (b[1].vol > a[1].vol ? b : a));
  // 넓이가 반올림뿐인 자리도 뺀다
  const cells = all.filter((x) => x === big || (!thinRoom(x[1]) && x[1].skin > 1e-9 * p.skin)).map(([key, r]) => ({ s: Math.floor(key / WIDE), t: key % WIDE, volume: r.vol, big: r === big[1] }));
  const rest = cells.reduce((v, c) => (c.big ? v : v - c.volume), p.vol);
  return cells.map(({ s, t, volume, big: b }) => ({ s, t, volume: b ? rest : volume }));
}

/** 요소의 자리 하나 */
interface Spot {
  id: number;
  slot: number;
}
/** 겉면이나 뚜껑의 한 조각에서: 덮은 요소들의 자리, 이 요소의 자리(뚜껑이면 아래와 위), 셋 넘게 겹친 곳에서 바로잡을 것 */
interface Patch {
  on: Spot[];
  under: number;
  over: number;
  jumps: Jump[];
  /** 넘겨주는 것이 달라지는 요소의 자리: 받는 요소와, 이 면의 안쪽에서만이면 1 · 바깥쪽에서만이면 −1 */
  moves: [m: number, s: number, by: number, turn: 1 | -1][];
}
/** 요소 m의 몫: 재질 사이마다, 그리고 줄마다 */
type Jump = [m: number, kinds: V3, rows: [row: number, by: number][]];

function patchOf(cover: readonly Tag[], i: number, slot: number, cap: number, kin: KinOf, row: RowOf, owner?: OwnerOf): Patch | null {
  const at = new Map<number, number>([[i, slot]]);
  let inside = false;
  for (const c of cover) {
    if (c.k) continue;
    if (c.id === i) inside = true;
    else at.set(c.id, c.slot);
  }
  if ((cap && !inside) || at.size < 2) return null;
  for (const c of cover) if (c.k && at.has(c.id)) at.set(c.id, c.k === 'up' ? at.get(c.id)! + 1 : c.slot);
  const under = cap ? cap - 1 : at.get(i)!;
  at.delete(i);
  const on = [...at].map(([id, s]): Spot => ({ id, slot: s })).sort((x, y) => x.id - y.id);
  const out: Patch = { on, under, over: cap, jumps: [], moves: [] };
  if (owner) {
    const ids = on.map((x) => x.id);
    const own = owner(i, ids);
    if (own >= 0) out.moves.push([i, under, own, 1], ...(cap ? [[i, cap, own, -1] as Patch['moves'][number]] : []));
    // 뚜껑을 넘어도 이 요소의 속이라 다른 요소의 것은 그대로다
    if (!cap)
      for (const { id: m, slot: s } of on) {
        const rest = ids.filter((x) => x !== m);
        const [a, b] = [owner(m, [...rest, i]), rest.length ? owner(m, rest) : -1];
        if (a === b) continue;
        if (a >= 0) out.moves.push([m, s, a, 1]);
        if (b >= 0) out.moves.push([m, s, b, -1]);
      }
  }
  if (on.length < 2) return out;
  // 이 면을 넘어 밖(뚜껑이면 다음 자리)으로 나갈 때 줄어드는 만큼
  const put = (s: number): Spot[] => [...on, { id: i, slot: s }].sort((x, y) => x.id - y.id);
  const [from, to] = [excess(put(under), kin, row), excess(cap ? put(cap) : on, kin, row)];
  for (const [m, x] of from) {
    const y = to.get(m);
    const turns = [...x.rows, ...(y?.rows ?? []).map(([r, v]): [number, number] => [r, -v])].filter(([, v]) => v);
    const kinds = x.kinds.map((v, l) => v - (y?.kinds[l] ?? 0)) as V3;
    if (turns.length || kinds.some((v) => v)) out.jumps.push([m, kinds, turns]);
  }
  return out;
}

/**
 * 요소들이 한 점에 겹칠 때 재질 사이마다 (묶여서 줄어든 수 − 겹친 짝의 수): 셋 넘게 겹칠 때만 0이 아니다. 이 수를 번호가 작은 요소부터 하나씩 더해 가며 늘어난 몫으로 나눠 낸다.
 * 요소 m의 몫은 m의 속에만 있어 거리를 m의 가운데에서 잴 수 있다. 줄마다의 것도 같은 줄의 것만 놓고 그렇게 센다. 줄을 정하지 못한 것(−1)은 그것이 있어 더 줄어든 수에서 그것이 낀 짝의 수를 뺀 것이다
 */
function excess(list: readonly Spot[], kin: KinOf, row: RowOf): Map<number, { kinds: V3; rows: [row: number, by: number][] }> {
  /** 재질 사이가 l까지인 것을 묶은 무리 */
  const up = [0, 1, 2].map(() => list.map((_, i) => i));
  const root = (l: number, i: number): number => {
    const to = up[l]!;
    while (to[i] !== i) i = to[i] = to[to[i]!]!;
    return i;
  };
  const near = new Map<number, number>();
  let [known, lost, bulk] = [0, 0, 0];
  return new Map(
    list.map(({ id: m, slot: s }, i): [number, { kinds: V3; rows: [number, number][] }] => {
      const out: V3 = [0, 0, 0];
      /** 새 요소가 이어 붙인 무리의 수 */
      const joined = [0, 0, 0];
      for (let j = 0; j < i; j++) {
        const { id, slot } = list[j]!;
        const k = m < id ? kin(m, id, s, slot) : kin(id, m, slot, s);
        out[k]!--;
        for (let l = k; l < 3; l++) {
          const [a, b] = [root(l, i), root(l, j)];
          if (a !== b) joined[l]!++;
          up[l]![a] = b;
        }
      }
      const r = row(m, s);
      const k = near.get(r) ?? 0;
      near.set(r, k + 1);
      if (r < 0) lost++;
      else known++;
      const was = bulk;
      bulk = lost ? lost - (known ? 0 : 1) - lost * known - (lost * (lost - 1)) / 2 : 0;
      // 같은 줄의 앞의 k개와 짝을 짓지만 한 번만 줄어든다
      const rows: [number, number][] = r < 0 || k < 2 ? [] : [[r, 1 - k]];
      if (bulk !== was) rows.push([-1, bulk - was]);
      return [m, { kinds: out.map((v, l) => v + joined[l]! - (joined[l - 1] ?? 0)) as V3, rows }];
    }),
  );
}

/** 상자를 덮고도 남는 네모(삼각형 둘)를 평면 n·p = c에 놓는다. 앞면이 n 쪽이다 */
function sheetAt(n: Readonly<V3>, c: number, box: ArrayLike<number>): Float64Array {
  const mid = [0, 1, 2].map((k) => (box[k]! + box[k + 3]!) / 2) as V3;
  const wide = Math.hypot(box[3]! - box[0]!, box[4]! - box[1]!, box[5]! - box[2]!) + 1e-3;
  // 다른 파일에서 옮겨 온 법선은 길이가 1에서 1e-10쯤 벗어난다. 길이가 1이라고 보면 뚜껑이 제 평면에서 떠, 경계가 거의 겹친 두 켜에서 두 뚜껑이 서로를 다르게 가른다
  const off = (c - n[0] * mid[0] - n[1] * mid[1] - n[2] * mid[2]) / (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]);
  const least = [0, 1, 2].reduce((a, k) => (Math.abs(n[k]!) < Math.abs(n[a]!) ? k : a), 0);
  const e: V3 = [0, 0, 0];
  e[least] = 1;
  const cross = (a: Readonly<V3>, b: Readonly<V3>): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const u = cross(e, n);
  const l = Math.hypot(...u);
  const [x, y] = [u.map((v) => v / l) as V3, cross(n, u.map((v) => v / l) as V3)];
  const at = (p: number, q: number): number[] => mid.map((m, k) => m + n[k]! * off + (x[k]! * p + y[k]! * q) * wide);
  const [a, b, d, f] = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
  return Float64Array.from([...a!, ...b!, ...d!, ...a!, ...d!, ...f!]);
}

/** 선분의 번호가 뜻하는 것 */
interface Tag extends Spot {
  k?: 'up' | 'in';
}
/** 삼각형에서 요소의 자리마다 든 곳을 두른 선분들(자리나 경계마다 하나의 묶음) */
type Splitter = (T: readonly V3[], u: number, v: number) => Line[][];

/** 자리와 자리 사이의 뚜껑: 삼각형들(앞면이 다음 자리 쪽)과 그 평면, 다음 자리의 번호 */
interface Lid {
  P: Float64Array;
  n: Readonly<V3>;
  c: number;
  cap: number;
}
function lidsOf(cuts: Cuts, box: ArrayLike<number>): Lid[] {
  if (!('rows' in cuts)) return cuts.at.map((c, q) => ({ P: sheetAt(cuts.n, c, box), n: cuts.n, c, cap: q + 1 }));
  const { x, y, rows } = cuts;
  const { seams } = wallsOf(cuts);
  // 두 축과의 곱이 그 점과 꼭 같은 자리(축의 길이와 각은 1e-10쯤 틀릴 수 있다)
  const [a, b, c] = [dot(x, x), dot(x, y), dot(y, y)];
  const det = a * c - b * b;
  const z: V3 = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  let [lo, hi] = [Infinity, -Infinity];
  for (let k = 0; k < 8; k++) {
    const h = dot(z, [box[k & 1 ? 3 : 0]!, box[k & 2 ? 4 : 1]!, box[k & 4 ? 5 : 2]!]);
    [lo, hi] = [Math.min(lo, h), Math.max(hi, h)];
  }
  const at = (p: number, q: number, h: number): number[] => [0, 1, 2].map((k) => (x[k]! * (p * c - q * b) + y[k]! * (q * a - p * b)) / det + z[k]! * h);
  const out: Lid[] = [];
  for (let j = 0; j + 1 < rows.length; j++)
    for (let m = 1; m < rows[j]!.length / 2 - 1; m++) {
      const e = seams[j]![m];
      if (!e) continue;
      const [r, s] = [rows[j]!, rows[j + 1]!];
      const [p, q, t, w] = [at(r[m * 2]!, r[m * 2 + 1]!, lo - 1e-3), at(s[m * 2]!, s[m * 2 + 1]!, lo - 1e-3), at(s[m * 2]!, s[m * 2 + 1]!, hi + 1e-3), at(r[m * 2]!, r[m * 2 + 1]!, hi + 1e-3)];
      const [f, g] = [q.map((v, k) => v - p[k]!), w.map((v, k) => v - p[k]!)];
      const front = e.n[0] * (f[1]! * g[2]! - f[2]! * g[1]!) + e.n[1] * (f[2]! * g[0]! - f[0]! * g[2]!) + e.n[2] * (f[0]! * g[1]! - f[1]! * g[0]!) > 0;
      out.push({ P: Float64Array.from(front ? [...p, ...q, ...t, ...p, ...t, ...w] : [...p, ...t, ...q, ...p, ...w, ...t]), n: e.n, c: e.c, cap: m });
    }
  return out;
}

/** 똑바로 선 면 하나: n과의 곱이 c를 넘는 쪽이 다음 켜(또는 다음 마디) 쪽이다. 길이가 없어 정해지지 않으면 null */
type Upright = { n: V3; c: number } | null;
/** 바깥 두 경계와 벽의 두 끝을 형상의 반올림과 미는 거리보다 넉넉히 내미는 거리(m). 꼭 그 자리에 놓인 겉면이 어느 칸에도 들지 않는 일이 없게 */
const PAD = 5e-5;
/** 굽은 켜의 칸을 두르는 면들: seams[j][m]은 마디 j와 j + 1 사이에서 m째 경계, ribs[j][m]은 마디 j에서 m째 켜를 가로지르는 면 */
export function wallsOf({ x, y, rows }: LayerFold): { seams: Upright[][]; ribs: Upright[][] } {
  const L = rows[0]!.length / 2 - 1;
  const put = (nx: number, ny: number, l: number): V3 => [0, 1, 2].map((k) => (x[k]! * nx + y[k]! * ny) / l) as V3;
  // 켜가 마디의 차례에서 왼쪽으로 쌓이면 1
  let turn = 0;
  for (let j = 0; j + 1 < rows.length; j++) {
    const [r, s] = [rows[j]!, rows[j + 1]!];
    const e = L * 2;
    turn += (s[e]! - r[0]!) * (r[e + 1]! - s[1]!) - (s[e + 1]! - r[1]!) * (r[e]! - s[0]!);
  }
  const way = Math.sign(turn) || 1;
  const side = (px: number, py: number, qx: number, qy: number, to: number, off = 0): Upright => {
    const [dx, dy] = [qx - px, qy - py];
    const l = Math.hypot(dx, dy);
    return l < 1e-9 ? null : { n: put(-dy * to, dx * to, l), c: (to * (dx * py - dy * px)) / l + off };
  };
  const last = rows.length - 1;
  // 온 바퀴 도는 벽은 끝이 없다: 이음매의 두 마디가 한 면을 나눠 쓴다(내밀면 거기서 두 켜가 함께 잡힌다)
  const closed = rows[0]!.every((v, i) => Math.abs(v - rows[last]![i]!) < 1e-9);
  const ribs = rows.map((r, j) => Array.from({ length: L }, (_, m) => side(r[m * 2]!, r[m * 2 + 1]!, r[m * 2 + 2]!, r[m * 2 + 3]!, -way, closed ? 0 : j === 0 ? -PAD : j === last ? PAD : 0)));
  if (closed) ribs[last] = ribs[0]!;
  return {
    seams: rows.slice(1).map((s, j) => Array.from({ length: L + 1 }, (_, m) => side(rows[j]![m * 2]!, rows[j]![m * 2 + 1]!, s[m * 2]!, s[m * 2 + 1]!, way, m === 0 ? -PAD : m === L ? PAD : 0))),
    ribs,
  };
}
/** 굽은 켜의 칸들로 삼각형을 가른다. 어느 칸에도 들지 않은 곳은 첫 자리다 */
function* columns(fold: LayerFold, code: (slot: number) => number): Generator<void, Splitter> {
  const { x, y, rows } = fold;
  const { seams, ribs } = wallsOf(fold);
  const L = rows[0]!.length / 2 - 1;
  const boxes = new Float64Array(seams.length * 6);
  for (let j = 0; j < seams.length; j++)
    for (const k of [0, 1]) {
      const all = [rows[j]!, rows[j + 1]!].flatMap((r) => r.filter((_, i) => (i & 1) === k));
      boxes[j * 6 + k] = Math.min(...all) - 2 * PAD;
      boxes[j * 6 + 3 + k] = Math.max(...all) + 2 * PAD;
    }
  const tree = yield* BoxTree.grow(seams.length, boxes);
  const codes = Array.from({ length: L }, (_, m) => (m ? code(m) : -1));
  return (T, u, v) => {
    const plan = T.map((p) => [dot(x, p), dot(y, p)] as const);
    const out = codes.map((): Line[] => []);
    const reach = [0, 1].map((k) => [Math.min(plan[0]![k]!, plan[1]![k]!, plan[2]![k]!), Math.max(plan[0]![k]!, plan[1]![k]!, plan[2]![k]!)] as const);
    for (const j of tree.hits([reach[0]![0], reach[1]![0], 0, reach[0]![1], reach[1]![1], 0]))
      for (let m = 1; m < L; m++) {
        let poly = keep(keep(T, seams[j]![m]!, true), seams[j]![m + 1]!, false);
        poly = keep(keep(poly, ribs[j]![m]!, true), ribs[j + 1]![m]!, false);
        around(poly, u, v, codes[m]!, out[m]!);
      }
    return out;
  };
}
/** 볼록 다각형에서 면의 위쪽(up)이나 아래쪽. 면에 놓인 점은 아래쪽이다 */
function keep(poly: readonly V3[], side: Upright, up: boolean): readonly V3[] {
  if (!side || !poly.length) return poly;
  const h = poly.map((p) => dot(side.n, p) - side.c);
  const on = h.map((x) => x > 0 === up);
  if (on.every((x) => x)) return poly;
  const out: V3[] = [];
  poly.forEach((p, i) => {
    const j = (i + 1) % poly.length;
    if (on[i]) out.push(p);
    if (on[i] === on[j]) return;
    // 이웃한 칸이 같은 변에서 같은 점을 얻게, 늘 아래쪽 끝에서 위쪽 끝으로 셈한다
    const [lo, hi] = h[i]! > 0 ? [j, i] : [i, j];
    const w = h[lo]! / (h[lo]! - h[hi]!);
    out.push([0, 1, 2].map((k) => poly[lo]![k]! + w * (poly[hi]![k]! - poly[lo]![k]!)) as V3);
  });
  return out;
}
/** (u, v)로 내려놓은 볼록 다각형을 두른 선분 */
function around(poly: readonly V3[], u: number, v: number, id: number, out: Line[]): void {
  if (poly.length < 3) return;
  let size = 0;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length]!;
    size += (p[u]! - poly[0]![u]!) * (q[v]! - poly[0]![v]!) - (p[v]! - poly[0]![v]!) * (q[u]! - poly[0]![u]!);
  });
  if (!size) return;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length]!;
    if (p[v] === q[v]) return;
    const rising = q[v]! > p[v]!;
    const [a, b] = rising ? [p, q] : [q, p];
    out.push({ lo: a[v]!, hi: b[v]!, at: a[u]!, slope: (b[u]! - a[u]!) / (b[v]! - a[v]!), turn: rising === size > 0 ? -1 : 1, id });
  });
}

/** 요소를 가르는 평면 하나(보는 요소의 좌표)와 그 위쪽의 번호 */
interface Edge {
  n: Readonly<V3>;
  c: number;
  code: number;
}
export interface Other {
  id: number;
  /** 선분에 적을 번호 */
  code: number;
  solid: Lump;
  tree: BoxTree;
  /** 그 입체의 좌표에 더하면 보는 요소의 좌표가 되는 자리 */
  by: V3;
  /** 이 평면으로 자른다(보는 삼각형이 이 입체의 뚜껑일 때): 겉면을 가를 때와 꼭 같은 셈으로 위와 아래를 가린다 */
  flat?: { n: Readonly<V3>; c: number };
  /** flat이 보는 삼각형에서 떨어진 수평면이다: 그 높이의 단면을 위아래로 내려놓아 덮은 것으로 센다(101차) */
  far?: true;
}
/** 일의 양을 세는 것. trace가 있으면 삼각형을 나눈 조각마다(덮이지 않은 데까지) v의 두 끝과, 그 높이마다의 왼쪽과 오른쪽 u를 받는다 */
export interface Work {
  n: number;
  trace?: (cover: readonly number[], v0: number, v1: number, left: readonly [number, number], right: readonly [number, number]) => void;
}
/** 평면에서 자른 선분: v가 lo~hi인 동안 u는 at + slope · (v − lo). turn은 u가 커지는 쪽으로 지날 때 속으로 들어가면 1, 나오면 −1 */
interface Line {
  lo: number;
  hi: number;
  at: number;
  slope: number;
  turn: 1 | -1;
  id: number;
}
export type Add = (area: number, cover: number[], N: V3, a: V3, k: number) => void;

/** 한 걸음(쉬는 곳 사이)에 보는 선분의 수 */
const STEP = 20_000;
/** 한 높이에 걸리는 선분이 고르게 이보다 많으면 u로 반을 나눠 본다 */
const MANY = 16;

/** 삼각형들마다 다른 입체들(그 상자의 나무 about)이 덮은 넓이를 add로 낸다. 덮은 요소가 있으면 그 요소들의 자리(edges)와 보는 요소의 자리(mine)도 덮은 것으로 센다 */
export function* faces(P: Float64Array, others: readonly Other[], about: BoxTree, edges: ReadonlyMap<number, Splitter>, mine: Splitter | null, work: Work, add: Add): Generator<void, void> {
  for (let o = 0; o < P.length; o += 9) {
    if ((work.n += 80) > STEP) yield void (work.n = 0);
    const T = [0, 3, 6].map((e): V3 => [P[o + e]!, P[o + e + 1]!, P[o + e + 2]!]) as [V3, V3, V3];
    const [a, b, c] = T;
    const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const N: V3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const k = Math.abs(N[0]) >= Math.abs(N[1]) && Math.abs(N[0]) >= Math.abs(N[2]) ? 0 : Math.abs(N[1]) >= Math.abs(N[2]) ? 1 : 2;
    if (!N[k]) continue;
    const [u, v] = [(k + 1) % 3, (k + 2) % 3];
    const sheets: Line[][] = [];
    const met = new Set<number>();
    // 상자가 떨어져 있으면 이 삼각형을 덮지 못한다
    for (const q of about.hits([...[0, 1, 2].map((x) => Math.min(a[x]!, b[x]!, c[x]!)), ...[0, 1, 2].map((x) => Math.max(a[x]!, b[x]!, c[x]!))])) {
      const lines = section(others[q]!, T, N, k, u, v);
      if (lines.length) {
        sheets.push(lines);
        // 보는 요소 자신은 제 뚜껑 자리를 가리는 것이라 덮은 요소로 치지 않는다
        if (!others[q]!.flat || others[q]!.far) met.add(others[q]!.id);
      }
      if ((work.n += lines.length + 20) > STEP) yield void (work.n = 0);
    }
    if (!met.size && !work.trace) continue;
    for (const by of [mine, ...Array.from(met, (id) => edges.get(id))])
      for (const lines of by?.(T, u, v) ?? []) {
        if (lines.length) sheets.push(lines);
        work.n += lines.length;
      }
    yield* halves(
      T.map((p): P2 => [p[u]!, p[v]!]) as [P2, P2, P2],
      [-Infinity, Infinity],
      sheets,
      Infinity,
      3,
      work,
      (area, cover) => add(area, cover, N, a, k),
    );
  }
}

/** 삼각형 T에서 평면 e의 위쪽인 곳을 두른 선분 */
function above({ n, c, code: id }: Edge, T: readonly V3[], u: number, v: number): Line[] {
  const h = T.map((p) => n[0] * p[0] + n[1] * p[1] + n[2] * p[2] - c) as V3;
  const up = h.filter((x) => x > 0).length;
  if (!up) return [];
  const [a, b, d] = T as [V3, V3, V3];
  const [lo, hi] = [Math.min(a[v]!, b[v]!, d[v]!), Math.max(a[v]!, b[v]!, d[v]!)];
  const [left, right] = [Math.min(a[u]!, b[u]!, d[u]!), Math.max(a[u]!, b[u]!, d[u]!)];
  /** 삼각형의 왼쪽에 선 선분: 그 오른쪽이 모두 위쪽이다 */
  const all = (from: number, to: number): Line[] => (to > from ? [{ lo: from, hi: to, at: left - 1, slope: 0, turn: 1, id }] : []);
  if (up === 3) return all(lo, hi);
  // 평면에서 잰 높이가 u와 v로 변하는 빠르기
  const [ub, vb, ud, vd] = [b[u]! - a[u]!, b[v]! - a[v]!, d[u]! - a[u]!, d[v]! - a[v]!];
  const det = ub * vd - ud * vb;
  const [gu, gv] = [((h[1] - h[0]) * vd - (h[2] - h[0]) * vb) / det, (ub * (h[2] - h[0]) - ud * (h[1] - h[0])) / det];
  if (Math.abs(gu) * (right - left) <= 1e-12 * Math.abs(gv) * (hi - lo)) {
    const y = Math.min(hi, Math.max(lo, a[v]! - h[0] / gv));
    return gv > 0 ? all(y, hi) : all(lo, y);
  }
  const line: Line = { lo, hi, at: a[u]! - (h[0] + gv * (lo - a[v]!)) / gu, slope: -gv / gu, turn: gu > 0 ? 1 : -1, id };
  return gu > 0 ? [line] : [...all(lo, hi), line];
}

type P2 = [number, number];
type Cover = (area: number, cover: number[]) => void;

/** 삼각형에서 u가 창 안에 든 곳을 훑는다. 한 높이에 걸리는 선분이 많으면 창을 반으로 나눈다. crowd는 나누기 전의 그 수, spare는 나눠도 줄지 않을 때 더 나눠 볼 횟수 */
function* halves(T: readonly [P2, P2, P2], window: P2, sheets: readonly Line[][], crowd: number, spare: number, work: Work, add: Cover): Generator<void, void> {
  const u0 = Math.max(window[0], Math.min(T[0][0], T[1][0], T[2][0]));
  const u1 = Math.min(window[1], Math.max(T[0][0], T[1][0], T[2][0]));
  /** 창 안에 든 꼭짓점과, 변이 창의 가장자리를 지나는 자리의 높이 */
  const stops: number[] = [];
  T.forEach((p, e) => {
    const q = T[(e + 1) % 3]!;
    if (p[0] >= u0 && p[0] <= u1) stops.push(p[1]);
    for (const w of [u0, u1]) if (p[0] < w !== q[0] < w) stops.push(p[1] + ((q[1] - p[1]) * (w - p[0])) / (q[0] - p[0]));
  });
  const [v0, v1] = [Math.min(...stops), Math.max(...stops)];
  if (!(u1 > u0 && v1 > v0)) return;
  const here: Line[][] = [];
  let long = 0;
  for (const lines of sheets) {
    if ((work.n += lines.length) > STEP) yield void (work.n = 0);
    const left = within(lines, [u0, v0, u1, v1]);
    if (!left.length) continue;
    here.push(left);
    for (const l of left) long += Math.min(l.hi, v1) - Math.max(l.lo, v0);
  }
  if (!here.length && !work.trace) return;
  const now = long / (v1 - v0);
  const more = now < crowd * 0.9 ? 3 : spare - 1;
  if (now <= MANY || more < 0) return yield* sweep(T, [u0, u1], stops, here.flat(), work, add);
  const mid = (u0 + u1) / 2;
  yield* halves(T, [u0, mid], here, now, more, work, add);
  yield* halves(T, [mid, u1], here, now, more, work, add);
}

/**
 * 한 입체를 자른 선분 가운데 상자에서 볼 것. 상자를 지나는 선분이 없으면 통째로 속이거나 밖이다: 속이면 왼쪽에 선 선분 하나로 줄인다.
 * 가로로 누운 선분은 담아 두지 않으므로, 왼쪽 선분의 끝이 다른 선분의 끝과 맞물리지 않으면 그 높이로 상자를 지나는 것이 있다고 본다
 */
function within(lines: readonly Line[], [u0, v0, u1, v1]: readonly [number, number, number, number]): Line[] {
  let deep = 0;
  let cut = false;
  const ends = new Map<number, number>();
  const end = (y: number, turn: number): void => void ends.set(y, (ends.get(y) ?? 0) + turn);
  const out = lines.filter((l) => {
    if (l.hi <= v0 || l.lo >= v1) return false;
    const [p, q] = [l.at + l.slope * (Math.max(l.lo, v0) - l.lo), l.at + l.slope * (Math.min(l.hi, v1) - l.lo)];
    if (p > u1 && q > u1) return false;
    if (p >= u0 || q >= u0) cut = true;
    else if (!cut) {
      if (l.lo > v0) end(l.lo, l.turn);
      else deep += l.turn;
      if (l.hi < v1) end(l.hi, -l.turn);
    }
    return true;
  });
  if (!cut) for (const x of ends.values()) if (x) cut = true;
  return cut ? out : deep > 0 ? [{ lo: v0, hi: v1, at: u0 - 1, slope: 0, turn: 1, id: lines[0]!.id }] : [];
}

/** 삼각형 T의 평면으로 q를 자른 선분 가운데 T의 v 범위에 들고 T보다 오른쪽이 아닌 것 */
function section(q: Other, T: readonly V3[], N: V3, k: number, u: number, v: number): Line[] {
  const out: Line[] = [];
  const { P } = q.solid;
  const [a] = T as [V3];
  const reach = [-Infinity, -Infinity, -Infinity, Infinity, Infinity, Infinity];
  reach[v] = Math.min(T[0]![v]!, T[1]![v]!, T[2]![v]!) - q.by[v]!;
  reach[v + 3] = Math.max(T[0]![v]!, T[1]![v]!, T[2]![v]!) - q.by[v]!;
  reach[u] = q.solid.box[u]!;
  reach[u + 3] = Math.max(T[0]![u]!, T[1]![u]!, T[2]![u]!) - q.by[u]!;
  // 평면이 그 (u, v) 안에서 지나는 곳만(먼 자리의 반올림보다 넉넉히 1 µm)
  const at = [reach[u]!, reach[u + 3]!].flatMap((x) => [reach[v]!, reach[v + 3]!].map((y) => a[k]! - q.by[k]! - (N[u]! * (x + q.by[u]! - a[u]!) + N[v]! * (y + q.by[v]! - a[v]!)) / N[k]!));
  reach[k] = Math.min(...at) - 1e-6;
  reach[k + 3] = Math.max(...at) + 1e-6;
  const { flat } = q;
  if (flat && q.far) [reach[k], reach[k + 3]] = [flat.c / flat.n[k]! - 1e-6, flat.c / flat.n[k]! + 1e-6];
  const side = flat
    ? (o: number): number => flat.n[0] * P[o]! + flat.n[1] * P[o + 1]! + flat.n[2] * P[o + 2]! - flat.c
    : (o: number): number => N[0] * (P[o]! + q.by[0] - a[0]) + N[1] * (P[o + 1]! + q.by[1] - a[1]) + N[2] * (P[o + 2]! + q.by[2] - a[2]);
  for (const t of q.tree.hits(reach)) {
    const o = t * 9;
    const s = [side(o), side(o + 3), side(o + 6)];
    const up = s.map((x) => x > 0);
    if (up[0] === up[1] && up[1] === up[2]) continue;
    const [from, to]: [number, number][] = [[0, 0], [0, 0]];
    for (let e = 0; e < 3; e++) {
      const f = (e + 1) % 3;
      if (up[e] === up[f]) continue;
      // 변을 함께 쓰는 두 삼각형이 같은 점을 얻게, 늘 아래쪽 끝에서 위쪽 끝으로 셈한다
      const [lo, hi] = up[f] ? [e, f] : [f, e];
      const w = s[lo]! / (s[lo]! - s[hi]!);
      const end = up[f] ? to : from;
      end[0] = P[o + lo * 3 + u]! + w * (P[o + hi * 3 + u]! - P[o + lo * 3 + u]!) + q.by[u]!;
      end[1] = P[o + lo * 3 + v]! + w * (P[o + hi * 3 + v]! - P[o + lo * 3 + v]!) + q.by[v]!;
    }
    if (from[1] === to[1]) continue;
    const rising = to[1] > from[1];
    const [p, r] = rising ? [from, to] : [to, from];
    out.push({ lo: p[1], hi: r[1], at: p[0], slope: (r[0] - p[0]) / (r[1] - p[1]), turn: rising === N[k]! > 0 ? -1 : 1, id: q.code });
  }
  return out;
}

/** 삼각형의 창 안을 v로 훑으며, 같은 요소들이 덮은 조각의 넓이(du·dv)를 낸다 */
function* sweep(T: readonly P2[], [u0, u1]: P2, stops: number[], lines: Line[], work: Work, add: Cover): Generator<void, void> {
  const [a, b, c] = [...T].sort((p, q) => p[1] - q[1]) as [P2, P2, P2];
  const along = (p: P2, q: P2, y: number): number => (q[1] === p[1] ? p[0] : p[0] + ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1]));
  const clamp = (x: number): number => Math.min(Math.max(x, u0), u1);
  const [low, high] = [Math.min(...stops), Math.max(...stops)];
  // 창 밖에 있는 가운데 꼭짓점의 높이에서도 쉰다: 반올림만큼(1e-15 m) 누운 변은 창의 가장자리를 밑의 꼭짓점과 같은 높이로 지나는 것이 되어, 쉬지 않으면 그 높이 위의 넓이까지 누운 변을 따라 줄었다(135차)
  if (b[1] > low && b[1] < high) stops.push(b[1]);
  for (const l of lines) for (const y of [l.lo, l.hi]) if (y > low && y < high) stops.push(y);
  const ys = Float64Array.from(stops).sort();
  lines.sort((p, q) => p.lo - q.lo);
  let next = 0;
  let live: Line[] = [];
  for (let s = 0; s + 1 < ys.length; s++) {
    const [y0, y1] = [ys[s]!, ys[s + 1]!];
    if (!(y1 > y0)) continue;
    if ((work.n += live.length + 4) > STEP) yield void (work.n = 0);
    live = live.filter((l) => l.hi > y0);
    while (next < lines.length && lines[next]!.lo <= y0) {
      const l = lines[next++]!;
      if (l.hi > y0) live.push(l);
    }
    const short: [P2, P2] = y0 < b[1] ? [a, b] : [b, c];
    const [long0, long1, short0, short1] = [along(a, c, y0), along(a, c, y1), along(...short, y0), along(...short, y1)];
    const [L0, L1, R0, R1] = (long0 + long1 < short0 + short1 ? [long0, long1, short0, short1] : [short0, short1, long0, long1]).map(clamp) as [number, number, number, number];
    if (!(R0 > L0 || R1 > L1)) continue;
    /** 왼쪽 밖에서 이미 들어간 요소들의 겹 */
    const base = new Map<number, number>();
    /** 삼각형 안을 지나는 선분: 두 끝의 u */
    const inner: { p: number; q: number; turn: number; id: number }[] = [];
    for (const l of live) {
      const [p, q] = [l.at + l.slope * (y0 - l.lo), l.at + l.slope * (y1 - l.lo)];
      if (p <= L0 && q <= L1) base.set(l.id, (base.get(l.id) ?? 0) + l.turn);
      else if (p < R0 || q < R1) inner.push({ p, q, turn: l.turn, id: l.id });
    }
    const cover = (m: ReadonlyMap<number, number>): number[] => [...m].flatMap(([id, x]) => (x > 0 ? [id] : [])).sort((x, y) => x - y);
    if (!inner.length) {
      const on = cover(base);
      if (on.length) add(((R0 - L0 + R1 - L1) / 2) * (y1 - y0), on);
      work.trace?.(on, y0, y1, [L0, L1], [R0, R1]);
      continue;
    }
    // 두 끝 사이에서 선분끼리나 삼각형의 변과 엇갈리면 그 자리에서 다시 나눈다
    const cuts = [0, 1];
    // 아래 끝의 차례로 놓고 위 끝의 차례로 끼워 넣으며 옮긴다: 서로 자리를 바꾼 짝이 엇갈린 짝이다
    const all = [...inner, { p: L0, q: L1 }, { p: R0, q: R1 }].sort((x, y) => x.p - y.p || x.q - y.q);
    for (let i = 1; i < all.length; i++) {
      const x = all[i]!;
      let j = i;
      for (; j && all[j - 1]!.q > x.q; j--) {
        const y = (all[j] = all[j - 1]!);
        if (x.p > y.p) cuts.push((x.p - y.p) / (x.p - y.p - (x.q - y.q)));
      }
      all[j] = x;
    }
    cuts.sort((x, y) => x - y);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const [w, tall] = [(cuts[i]! + cuts[i + 1]!) / 2, (cuts[i + 1]! - cuts[i]!) * (y1 - y0)];
      if (!(tall > 0)) continue;
      const mix = (p: number, q: number): number => p + (q - p) * w;
      const [L, R] = [mix(L0, L1), mix(R0, R1)];
      const now = new Map(base);
      let at = L;
      /** 이 조각의 아래와 위에서의 u */
      const ends = (p: number, q: number): [number, number] => [p + (q - p) * cuts[i]!, p + (q - p) * cuts[i + 1]!];
      let from: [number, number] = [L0, L1];
      const trace = (on: readonly number[], to: [number, number]): void => work.trace!(on, y0 + (y1 - y0) * cuts[i]!, y0 + (y1 - y0) * cuts[i + 1]!, ends(...from), ends(...to));
      for (const x of inner.map((l) => ({ u: mix(l.p, l.q), l })).sort((p, q) => p.u - q.u)) {
        const to = Math.min(Math.max(x.u, L), R);
        if (to > at) {
          const on = cover(now);
          if (on.length) add((to - at) * tall, on);
          const next: [number, number] = to < x.u ? [R0, R1] : [x.l.p, x.l.q];
          if (work.trace) trace(on, next);
          from = next;
          at = to;
        }
        now.set(x.l.id, (now.get(x.l.id) ?? 0) + x.l.turn);
      }
      const on = cover(now);
      if (R > at && on.length) add((R - at) * tall, on);
      if (R > at && work.trace) trace(on, [R0, R1]);
    }
  }
}
