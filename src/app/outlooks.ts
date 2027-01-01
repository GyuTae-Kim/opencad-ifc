/**
 * 방의 면에 난 창과 문, 그 너머가 밖인지 다른 방인지(순수 — DOM 없음). 97차에 설계 점검표(checkjobs.ts)에서 셈하던 것을 125차에 떼어, 방마다 창의 넓이(lightjobs.ts)와 나눠 쓴다. 방의 면과 거기 비춘 개구부는 방 마감표(roomgauge.ts)의 것이다.
 *
 * - 창의 넓이는 개구부에서 그 방의 벽면(지붕창이면 천장면)에 든 만큼이다. 두 방에 걸친 창은 방마다 제 몫만 든다
 * - 건너편에 다른 방의 면이 있으면 그 방이다. 없으면 벽을 벗어난 자리에 놓인 방을 찾고, 그것도 없으면 층의 외곽선 밖이거나 안마당일 때 밖이다. 외곽선 안인데 방이 없거나 외곽선을 모르면 모르는 것이다. 지붕창은 위에 방이 없으면 밖이다
 * - 겹친 창(125차): 한 방의 나란한 면에서 반이 넘게 겹쳐 보이는 창들은 안팎으로 겹친 것이라 한 번만 센다(이중창을 창 둘로 적은 파일, ㄷ자 방에서 다른 면까지 비춘 창). 조금 겹치는 것은 겹친 만큼을 뒤의 것에서 뺀다
 */
import type { ExpressId } from '../contracts';
import { nearby } from './checkmath';
import type { Gauged } from './joinery';
import { areaOf as sizeOf, Cover, Mass, segsOf, type Segs } from './planarea';
import type { Paced } from './plancut';
import { areaOf, clip, type Face, type RoomIn, type Shell } from './roomgauge';
import { boxOf, Shelf, type Box } from './shelf';
import { HIGH, LOW, printOf, type WalkSite } from './walkjobs';

export type V3 = [number, number, number];
export type P2 = [number, number];
/** 방의 면에서 창 너머의 자리를 찾는 거리, 벽을 벗어나 더 나가는 거리(m) */
const PAST = 1.5;
const CLEAR = 0.3;

/** 방의 면에 난 창이나 문이나 유리벽 하나. 유리벽은 id와 one이 없다 */
export interface Seen {
  id?: ExpressId;
  one?: Gauged;
  door: boolean;
  mark: string;
  face: Face;
  /** 면의 좌표(u, v)의 볼록한 둘레와, 그 방의 면에 든 넓이 */
  ring: P2[];
  area: number;
  room: RoomIn;
}
/** 건너편: 다른 방들, 없으면 밖 · 모름 · 건물 안인데 방이 없는 데 */
export interface Look {
  rooms: readonly RoomIn[];
  side: 'out' | 'blind' | 'inside';
}
/** 면의 점을 장면 좌표로 */
export const spotOf = ({ face: { u, v, n, at } }: Pick<Seen, 'face'>, [x, y]: Readonly<P2>): V3 => [0, 1, 2].map((k) => u[k]! * x + v[k]! * y + n[k]! * at) as V3;
/** 볼록한 둘레가 면에 든 넓이 */
export const areaOn = (ring: readonly P2[], face: Pick<Face, 'tris'>): number => face.tris.reduce((s, t) => s + Math.abs(areaOf(clip(ring, t))), 0);
/** 볼록한 둘레를 네모 안으로 */
export function within(ring: readonly P2[], [x0, y0, x1, y1]: readonly number[]): P2[] {
  let out = [...ring];
  for (const [k, v, s] of [[0, x0!, 1], [0, x1!, -1], [1, y0!, 1], [1, y1!, -1]] as const) {
    out = out.flatMap((p, i) => {
      const q = out[(i + 1) % out.length]!;
      const [a, b] = [(p[k] - v) * s, (q[k] - v) * s];
      return [...(a >= 0 ? [p] : []), ...(a >= 0 !== b >= 0 ? [[p[0] + ((q[0] - p[0]) * a) / (a - b), p[1] + ((q[1] - p[1]) * a) / (a - b)] as P2] : [])];
    });
  }
  return out;
}
/** 창의 옆이 그 방의 면을 벗어나 다른 방이나 벽에 나눠 들었는지: 면의 높이 안에서 견준다. 위만 방의 형상보다 높은 것은 아니다 */
export function spans({ ring, face, area }: Pick<Seen, 'ring' | 'face' | 'area'>): boolean {
  const [, y0, , y1] = boxOf(face.tris.flat(2));
  return area < Math.abs(areaOf(within(ring, [-Infinity, y0, Infinity, y1]))) * 0.99;
}
/** 방의 바닥을 위에서 본 자리 */
export function floorOf(shell: Pick<Shell, 'ground'>): Segs {
  const out: Segs = [];
  for (const t of shell.ground) for (const v of ((s) => (sizeOf(s) > 0 ? s : segsOf([...t].reverse().flat())))(segsOf(t.flat()))) out.push(v);
  return out;
}
/** 방들의 바닥의 높이마다 벽과 기둥의 단면을 재어 둔다: 나가는 길을 셈하지 않았으면 비어 있다(열쇠는 walkjobs.ts deckFloor와 같다). 일의 양: 높이의 수 × 거기 선 벽의 삼각형의 수 */
export function* printsAt({ solids, prints }: Pick<WalkSite, 'solids' | 'prints'>, heights: Iterable<number>): Paced<void> {
  for (const z of new Set(heights)) {
    yield;
    const [lo, hi] = [z + LOW, z + HIGH];
    for (const { el, soft } of solids) {
      const key = `${el.id} ${lo} ${hi}`;
      if (!soft && !prints.has(key) && el.bbox![2]! < hi && el.bbox![5]! > lo) prints.set(key, printOf(el, lo, hi));
    }
  }
}
/** 바닥의 높이에 가장 가까운 단면에서 상자에 걸친 벽과 기둥(나가는 길이 바닥의 높이마다 재어 둔 것). 원점을 옮겨 준다 */
export function solidsAt(site: Pick<WalkSite, 'solids' | 'prints'>): (z: number, box: Box, o?: P2) => Segs {
  const hard = new Set(site.solids.flatMap(({ el, soft }) => (soft ? [] : [el.id])));
  const decks = new Map<number, Shelf<Mass>>();
  for (const [key, segs] of site.prints) {
    const [id, from] = key.split(' ').map(Number) as [number, number];
    if (!hard.has(id) || !segs.length) continue;
    const own = decks.get(from) ?? decks.set(from, new Shelf()).get(from)!;
    own.add(boxOf(segs), new Mass(segs));
  }
  const deckAt = (z: number) => [...decks].reduce<{ d: number; own: Shelf<Mass> | null }>((m, [from, own]) => ((d) => (d < m.d ? { d, own } : m))(Math.abs(from - LOW - z)), { d: 0.3, own: null }).own;
  return (z, box, o = [0, 0]) => {
    const out: Segs = [];
    const seen = new Set<Mass>();
    deckAt(z)?.some(box, (segs) => {
      if (!seen.has(segs)) seen.add(segs), nearby(segs, box, out, o);
      return false;
    });
    return out;
  };
}
/** 방마다 그 면에 난 문과 창. curtain이면 유리벽의 면도 */
export function* seenIn(rooms: readonly RoomIn[], shells: ReadonlyMap<ExpressId, Shell>, of: ReadonlyMap<ExpressId, { kind: { door: boolean; mark: string }; one: Gauged }>, curtain = false): Paced<Seen[]> {
  const out: Seen[] = [];
  for (const room of rooms) {
    yield;
    for (const face of shells.get(room.id)?.faces ?? [])
      for (const { ring, id, kind, glass, net = 0 } of face.holes) {
        if (glass && curtain && net > 1e-4) out.push({ door: false, mark: '', face, ring, area: net, room });
        const known = id === undefined || !kind ? undefined : of.get(id);
        if (!known) continue;
        const area = areaOn(ring, face);
        if (area > 1e-4) out.push({ id: id!, one: known.one, door: known.kind.door, mark: known.kind.mark, face, ring, area, room });
      }
  }
  return out;
}
/**
 * 안팎으로 겹친 창들: 앞의 것(첫째)의 차례와, 조금 겹친 만큼 뺄 넓이. 겹치지 않은 것은 답에 없다. mix면 문과 창이 겹친 것도 본다.
 * 일의 양: 방마다 창의 수의 제곱 × 면의 삼각형의 수
 */
export function layered(seen: readonly Seen[], mix = false): Map<Seen, { over: Seen; same: boolean; area: number }> {
  const out = new Map<Seen, { over: Seen; same: boolean; area: number }>();
  const by = new Map<ExpressId, Seen[]>();
  for (const w of seen) if (w.id !== undefined) (by.get(w.room.id) ?? by.set(w.room.id, []).get(w.room.id)!).push(w);
  for (const list of by.values()) list.forEach((w, i) => {
    for (const o of list.slice(0, i)) {
      const [f, g] = [w.face, o.face];
      if ((!mix && w.door !== o.door) || out.get(o)?.same || (f !== g && (f.n[0] * g.n[0] + f.n[1] * g.n[1] + f.n[2] * g.n[2] < 0.999 || (Math.abs(f.at - g.at) > 0.6 && w.id !== o.id)))) continue;
      const shared = clip(w.ring, o.ring);
      const area = shared.length > 2 ? (f === g ? areaOn(shared, f) : Math.abs(areaOf(shared))) : 0;
      if (area < 1e-4) continue;
      const same = w.id === o.id || area > 0.5 * Math.min(w.area, o.area);
      const was = out.get(w);
      if (same) return void out.set(w, { over: o, same, area });
      out.set(w, { over: o, same, area: area + (was?.area ?? 0) });
    }
  });
  return out;
}

/** 창마다 그 너머를 찾는 것 */
export function outlook(rooms: readonly RoomIn[], shells: ReadonlyMap<ExpressId, Shell>, seen: readonly Seen[], site: Pick<WalkSite, 'rims'>, solidIn: ReturnType<typeof solidsAt>): (w: Seen) => Look {
  const places = new Shelf<{ r: RoomIn; z: number; cover: Cover }>();
  for (const r of rooms) {
    const shell = shells.get(r.id);
    const floor = shell ? floorOf(shell) : [];
    if (floor.length) places.add(boxOf(floor), { r, z: r.shape!.bbox![2]!, cover: new Cover(floor) });
  }
  const facing = new Map<ExpressId, Seen[]>();
  for (const w of seen) if (w.id !== undefined) facing.get(w.id)?.push(w) ?? facing.set(w.id, [w]);
  /** 층의 외곽선과 안마당 */
  const outlines = new Map<WalkSite['rims'][number], [Cover[], Cover[]]>();
  const rimsOf = (rim: WalkSite['rims'][number]): [Cover[], Cover[]] => {
    const cover = (p: readonly number[]): Cover => new Cover(((s) => (sizeOf(s) > 0 ? s : segsOf(p.map((_, i) => p[p.length - 2 - (i - (i % 2)) + (i % 2)]!))))(segsOf(p)));
    return outlines.get(rim) ?? outlines.set(rim, [rim.outer.map(cover), rim.yards.map(cover)]).get(rim)!;
  };
  return (w) => {
    const { n } = w.face;
    const back = (w.id === undefined ? [] : facing.get(w.id)!).filter((o) => o.face.n[0] * n[0] + o.face.n[1] * n[1] + o.face.n[2] * n[2] < 0);
    if (back.length) return { rooms: back.map((o) => o.room), side: 'inside' };
    const flat = Math.hypot(n[0], n[1]);
    // 지붕창: 위에 방이 없다
    if (flat < 0.7) return { rooms: [], side: 'out' };
    const mid = spotOf(w, [0, 1].map((k) => w.ring.reduce((s, p) => s + p[k]!, 0) / w.ring.length) as P2);
    const z = w.room.shape!.bbox![2]!;
    const solid = new Cover(solidIn(z, [mid[0] - PAST, mid[1] - PAST, mid[0] + PAST, mid[1] + PAST]));
    let t = 0.05;
    while (t < PAST && solid.has(mid[0] + (n[0] / flat) * t, mid[1] + (n[1] / flat) * t)) t += 0.05;
    const [x, y] = [mid[0] + (n[0] / flat) * (t + CLEAR), mid[1] + (n[1] / flat) * (t + CLEAR)];
    let there: RoomIn | null = null;
    places.some([x, y, x, y], (p) => Math.abs(p.z - z) < 1.5 && p.r !== w.room && p.cover.has(x, y) && ((there = p.r), true));
    if (there) return { rooms: [there], side: 'inside' };
    const house = w.room.floor?.house ?? '';
    const rim = site.rims.filter((r) => !r.floor.house || r.floor.house === house).sort((a, b) => Math.abs(a.floor.z - z) - Math.abs(b.floor.z - z))[0];
    if (!rim || Math.abs(rim.floor.z - z) >= 1) return { rooms: [], side: 'blind' };
    const [outside, yards] = rimsOf(rim);
    return { rooms: [], side: yards.some((c) => c.has(x, y)) || !outside.some((c) => c.has(x, y)) ? 'out' : 'inside' };
  };
}
