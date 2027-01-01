/**
 * 방화구획을 짓고 뚫린 데를 찾는 셈(106차, 순수 — DOM 없음). 무엇을 모으는지는 firejobs.ts, 등급의 글은 firebook.ts, 표와 그림은 firesheet.ts. 좌표는 장면의 m.
 *
 * - 방(IfcSpace)의 둘레를 이웃 방과 벽의 귀마다 나눠, 토막마다 바깥으로 곧게 나가며 다음 방까지 무엇을 지나는지 본다. 그래서 1 mm의 틈도 찾고, 방을 벽의 가운데 선까지 그린 파일과 벽면에서 들여 그린 파일이 같다
 * - 구획선은 등급이 적힌 벽이다. 구획으로 쓰지 않는다고 적힌 벽(Compartmentation FALSE)은 등급이 있어도 아니고, 쓴다고 적힌 벽은 등급이 없어도 구획선이다. 두 겹이면 한 겹만 구획선이어도 막힌 것이다
 * - 구획선이 아닌 벽으로만 나뉘거나 벽 없이 트인(0.5 m 넘게) 두 방은 한 구획이다. 벽선에 든 기둥은 막힌 것으로 보고 구획을 잇지도 가르지도 않는다. 0.5 m가 안 되는 틈은 구획을 잇지 않고 뚫린 데로 말한다
 * - 위아래의 방은 그 사이의 바닥판이 뚫렸으면(0.5 m² 넘게, 폭 0.1 m 넘게) 한 구획이다: 계단실과 샤프트. 결정(2026-12-26) 바닥판에 등급이 없어도 층은 나뉜 것으로 본다. 바닥판에 등급을 적는 파일이 드물어, 그러지 않으면 온 건물이 한 구획이 된다. 사용자가 끌 수 있다(slabs)
 * - 사용자가 방에 구획의 이름을 붙이면 그것이 앞선다: 이름이 같은 방은 한 구획, 다른 방은 다른 구획이고, 그 사이의 등급 없는 벽과 벽 없는 데가 뚫린 데다. 이름을 붙이지 않은 방은 이름이 다른 두 구획을 잇지 못한다
 * - 뚫린 데는 구획이 다른 두 방의 사이에서만 찾는다. 밖으로 난 문과 창, 방으로 적히지 않은 데의 벽은 보지 않는다(그 길이를 준다)
 * - 양쪽이 같은 구획인 구획선은 닫히지 않은 것이다: 어디로 이어지는지 가장 적은 방을 지나는 길을 준다
 * - 벽의 위: 구획선의 벽마다 1 m까지의 사이로 그 위의 바닥판 · 지붕 · 보의 아랫면까지 잰다. 20 mm 넘게 못 미치면 닿지 않은 것이다. 위에 아무것도 없으면 모르는 것이다
 * - 엇갈려 겹친 두 벽의 사이로 돌아 나가는 데(107차): 곧게 보면 어디서나 벽을 지나므로, 구획선을 따라 벽들을 뺀 띠를 두고 양쪽의 방이 그 띠에서 이어지는지 본다. 폭은 서로 떨어진 두 벽의 가장 가까운 사이다. 0.5 m 넘게 트였으면(문 없이 꺾어 드는 데) 두 방은 한 구획이다
 * - 두 겹 벽의 속(116차): 나란한 두 벽의 좁은(0.3 m 안) 사이는 벽의 끝이나 겹의 틈에서 여러 방으로 트일 수 있다. 그 벽의 양쪽이 아닌 셋째와 넷째 구획도 속을 지나 이어지므로, 속마다 어느 방들로 트였는지 따로 본다(hollowsOf)
 * - 결정(2026-12-26): 0.5 m · 0.5 m² · 0.1 m · 20 mm · 방과 방의 사이 1.2 m는 스스로 정했다
 * - 일의 양: 방의 변마다 그 곁의 것들의 귀의 수 × 그 곁의 것들의 변의 수. 위아래는 자리가 겹친 방의 짝마다 도형 한 번
 */
import type { ExpressId } from '../contracts';
import { patchesOf } from './areagauge';
import { shadowOf } from './areajobs';
import { soup } from './ductgauge';
import { areaOf, Cover, lengthOf, loopsIn, outlineOf, segsOf, type Segs } from './planarea';
import type { CutElement, Paced } from './plancut';
import { boxOf, Seats, type Box } from './shelf';

export type P2 = [number, number];
export type P3 = [number, number, number];
type Span = [number, number];

/** 등급: text가 적힌 글, min이 읽은 분(0이면 등급이 없다는 글, 없으면 읽지 못한 것) */
export interface Rated {
  text?: string;
  min?: number;
}
export interface FireRoom {
  id: ExpressId;
  segs: Segs;
  lo: number;
  hi: number;
  area: number;
  /** 사용자가 붙인 구획의 이름 */
  name?: string;
}
/** 막는 것. wall은 벽과 유리벽, post는 기둥, leaf는 문과 창, slab은 바닥판과 지붕, beam은 보 */
export interface FireSolid extends Rated {
  id: ExpressId;
  kind: 'wall' | 'post' | 'leaf' | 'slab' | 'beam';
  el: CutElement;
  /** 구획선이 아니라고(false) 또는 맞다고(true) 적힘 */
  line?: boolean;
}
/** 벽에 난 것: 문 · 창 · 비어 있는 개구부 · 관과 덕트가 지나는 자리. n은 벽에 곧은 방향, half는 폭의 반 */
export interface FireHole extends Rated {
  id: ExpressId;
  kind: 'door' | 'window' | 'hole' | 'pass';
  at: P3;
  n: P2;
  half: number;
  z: Span;
  /** 바닥판에 난 것 */
  flat?: true;
  /** 막았다고 적힘: 방화 댐퍼, 보호한 개구부, 이름이 채움인 것 */
  sealed?: 'damper' | 'guard' | 'stop';
  /** 관이나 덕트의 자리면 지나는 부재, 구멍의 크기(m) */
  host?: ExpressId;
  size?: readonly [number, number];
}
export interface FireWorld {
  rooms: readonly FireRoom[];
  solids: readonly FireSolid[];
  holes: readonly FireHole[];
}
export interface FireRule {
  wall?: number | undefined;
  leaf?: number | undefined;
  slabs?: true | undefined;
}

/** 두 방(a, b는 rooms의 차례) 사이의 토막: 가운데 선의 두 끝과 b 쪽을 보는 방향, 그 자리의 벽들 */
export interface Piece {
  a: number;
  b: number;
  from: P2;
  to: P2;
  n: P2;
  long: number;
  /** 두 방의 사이(m) */
  deep: number;
  /** line은 구획선, plain은 등급이 없는 벽, post는 기둥뿐, leaf는 문이나 창뿐, open은 아무것도 없음 */
  is: 'line' | 'plain' | 'post' | 'leaf' | 'open';
  walls: ExpressId[];
}
/**
 * 뚫린 데의 갈래: 문 · 창 · 빈 개구부 · 관통 · 바닥의 구멍 · 위에 닿지 않는 벽 · 벽 사이의 틈 · 벽이 없는 데 · 등급 없는 벽 · 넣은 등급보다 낮은 벽
 */
export type BreachKind = 'door' | 'window' | 'hole' | 'pass' | 'well' | 'short' | 'gap' | 'open' | 'bare' | 'weak';
/** 까닭: 등급이 적히지 않음 · 등급이 낮음 · 글을 읽지 못함 */
export type BreachWhy = 'none' | 'low' | 'unread';
export interface Breach {
  kind: BreachKind;
  why?: BreachWhy;
  /** 두 방(rooms의 차례) */
  a: number;
  b: number;
  at: P3;
  /** 그 자리의 선(평면) */
  line: [P2, P2];
  ids: ExpressId[];
  rated?: Rated;
  need?: number;
  /** 틈의 폭, 벽이 못 미친 높이, 구멍의 크기(m), 바닥이 뚫린 넓이(m²) */
  gap?: number;
  size?: readonly [number, number];
  area?: number;
  /** 두 겹 벽의 속을 지나 이어진 틈: 두 방이 이웃하지 않을 수 있다 */
  hollow?: true;
}
/** 양쪽이 같은 구획인 구획선. through는 돌아서 이어지는 방들(양 끝까지)과, 그 이음마다의 까닭 */
export interface Loose {
  wall: ExpressId;
  a: number;
  b: number;
  long: number;
  at: P3;
  line: [P2, P2];
  through: number[];
  by: Link['by'][];
}
interface Link {
  a: number;
  b: number;
  /** 등급 없는 벽 · 벽 없이 트임 · 뚫린 바닥(ids가 있으면 등급 없는 바닥판) · 사용자가 같은 이름을 붙임 */
  by: { is: 'bare' | 'open' | 'floor' | 'name'; ids: ExpressId[] };
}
export interface Compartment {
  /** 사용자가 붙인 이름. 없으면 번호로 부른다 */
  name?: string;
  rooms: number[];
  area: number;
}
export interface FireSolved {
  parts: Compartment[];
  /** 방마다의 구획(parts의 차례) */
  of: number[];
  pieces: Piece[];
  breaches: Breach[];
  loose: Loose[];
  /** 양쪽의 구획이 다른 문들(110차 — 나가는 길이 몇을 지나는지 센다). why는 등급이 없거나 낮은 까닭 */
  doors: { id: ExpressId; a: number; b: number; why?: BreachWhy }[];
  /** 벽의 위를 견줄 것이 없던 구획선의 벽, 등급이 없는데 층을 나눈 것으로 본 바닥판 */
  blind: ExpressId[];
  plates: ExpressId[];
  /** 건너편에 방이 없어 보지 않은 구획선의 길이(m) */
  unseen: number;
  /** 벽과 기둥의 위에서 본 자리와 높이(그림에 그릴 것) */
  prints: readonly { id: ExpressId; segs: Segs; lo: number; hi: number }[];
}

/** 방과 방의 사이로 보는 가장 먼 거리, 이보다 좁게 트인 것은 틈, 구획을 잇는 등급 없는 벽의 가장 짧은 길이 */
const REACH = 1.2;
// 꼭 0.5 m인 데가 돌린 건물이나 피트 파일의 반올림으로 갈리지 않게 조금 적게 둔다(122차)
const GAP = 0.5 - 5e-4;
const LEAST = 0.2;
/** 벽을 따라 지나는 것으로 보는 길이, 방의 테두리가 벽 속으로 들어간 만큼 */
const ALONG = 0.6;
const SUNK = 0.35;
/** 나란한 두 벽의 사이가 이보다 좁으면 방이 아니라 두 겹 벽의 속으로 본다(111차) */
const HOLLOW = 0.3;
/** 변의 앞을 가로지르는 옆면을 찾는 깊이들 */
const CROSS = [-0.2, 0, 0.2] as const;
/** 뚫린 바닥의 넓이와 폭, 위아래의 방으로 보는 겹친 넓이, 위에 닿은 것으로 보는 사이, 같은 자리 */
const WELL = 0.5;
const SLIT = 0.1;
const SHARED = 0.05;
const TOUCH = 0.02;
const SAME = 1e-4;
const BESIDE = [[1e-3, 1e-3], [1e-3, -1e-3], [-1e-3, 1e-3], [-1e-3, -1e-3]] as const;
const AROUND = [0, 1, 2, 3, 4, 5, 6, 7].map((k): P2 => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)]);

const dot = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[0] + a[1] * b[1];
const least = (l: readonly number[]): number => l.reduce((m, v) => Math.min(m, v), Infinity);
const most = (l: readonly number[]): number => l.reduce((m, v) => Math.max(m, v), -Infinity);
/** 폭: 넓이의 두 배 ÷ 둘레 */
const wide = (segs: Segs): number => (2 * Math.abs(areaOf(segs))) / (lengthOf(segs) || 1);

/** 위에서 본 자리 */
export class Print {
  readonly cover: Cover;
  readonly box: Box;
  constructor(readonly segs: Segs) {
    this.cover = new Cover(segs);
    this.box = boxOf(segs);
  }
  /** 점 o에서 n 쪽으로 그은 직선이 속을 지나는 구간들 */
  along(o: P2, n: P2): Span[] {
    const e = this.segs;
    const at: number[] = [];
    for (let i = 0; i + 3 < e.length; i += 4) {
      const [ax, ay, bx, by] = [e[i]! - o[0], e[i + 1]! - o[1], e[i + 2]! - o[0], e[i + 3]! - o[1]];
      const [sa, sb] = [n[0] * ay - n[1] * ax, n[0] * by - n[1] * bx];
      if (sa > 0 === sb > 0) continue;
      const k = sa / (sa - sb);
      at.push(n[0] * (ax + (bx - ax) * k) + n[1] * (ay + (by - ay) * k));
    }
    at.sort((p, q) => p - q);
    const out: Span[] = [];
    for (let i = 1; i < at.length; i++) {
      const [p, q] = [at[i - 1]!, at[i]!];
      if (q - p < SAME || !this.cover.has(o[0] + (n[0] * (p + q)) / 2, o[1] + (n[1] * (p + q)) / 2)) continue;
      const last = out.at(-1);
      if (last && p - last[1] < SAME) last[1] = q;
      else out.push([p, q]);
    }
    return out;
  }
}
interface Body extends FireSolid {
  print: Print;
  lo: number;
  hi: number;
  /** 구획선인지 */
  on: boolean;
}

/** 점 o가 u 쪽으로 나란히 선 두 벽의 좁은 사이인지 */
function hollow(by: readonly Body[], o: P2, u: P2): boolean {
  const spans = by.flatMap((x) => (x.kind === 'wall' ? x.print.along(o, u) : []));
  return most(spans.flatMap(([, y]) => (y <= SAME ? [y] : []))) + HOLLOW > least(spans.flatMap(([x]) => (x >= -SAME ? [x] : [])));
}

/** 요소의 형상에서 (x, y)를 지나는 면들의 높이 */
export function levelsAt(el: CutElement, x: number, y: number): number[] {
  const { P, T } = soup(el);
  const out: number[] = [];
  for (let i = 0; i + 2 < T.length; i += 3) {
    const [a, b, c] = [T[i]!, T[i + 1]!, T[i + 2]!];
    const [ax, ay, bx, by, cx, cy] = [P[a]! - x, P[a + 1]! - y, P[b]! - x, P[b + 1]! - y, P[c]! - x, P[c + 1]! - y];
    const [u, v, w] = [bx * cy - by * cx, cx * ay - cy * ax, ax * by - ay * bx];
    const s = u + v + w;
    if (Math.abs(s) < 1e-9 || ((u > 0 || v > 0 || w > 0) && (u < 0 || v < 0 || w < 0))) continue;
    out.push((P[a + 2]! * u + P[b + 2]! * v + P[c + 2]! * w) / s);
  }
  return out;
}

/** 요구하는 분과 견준다. need가 없으면 등급이 적혔는지만 */
export const lacks = ({ text, min }: Rated, need?: number): BreachWhy | undefined => (min === undefined ? (text ? 'unread' : 'none') : min <= 0 ? 'none' : need !== undefined && min < need ? 'low' : undefined);

export function* gaugeFire({ rooms, solids, holes }: FireWorld, rule: FireRule = {}): Paced<FireSolved | null> {
  const plans = rooms.map((r) => new Print(r.segs));
  const bodies: Body[] = [];
  for (const s of solids) {
    const box = s.el.bbox;
    if (!box) continue;
    yield;
    const segs = shadowOf(s.el);
    if (segs.length) bodies.push({ ...s, print: new Print(segs), lo: box[2]!, hi: box[5]!, on: s.kind === 'wall' && s.line !== false && (s.line === true || (!!s.text && s.min !== 0)) });
  }
  const seats = new Seats(plans.map((p) => p.box));
  const flats = bodies.filter((b) => b.kind === 'slab');
  const uprights = bodies.filter((b) => b.kind !== 'slab' && b.kind !== 'beam');
  const [plates, stands] = [flats, uprights].map((l) => new Seats(l.map((b) => b.print.box))) as [Seats, Seats];
  const overlap = (a: { lo: number; hi: number }, b: { lo: number; hi: number }): number => Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo);
  /** 나란한 높이의 방인지 */
  const level = (i: number, j: number): boolean => ((over) => over > 1 || over > 0.6 * Math.min(rooms[i]!.hi - rooms[i]!.lo, rooms[j]!.hi - rooms[j]!.lo))(overlap(rooms[i]!, rooms[j]!));

  const pieces: Piece[] = [];
  let unseen = 0;
  for (const [a, room] of rooms.entries()) {
    const e = room.segs;
    for (let i = 0; i + 3 < e.length; i += 4) {
      yield;
      const [p, q]: [P2, P2] = [[e[i]!, e[i + 1]!], [e[i + 2]!, e[i + 3]!]];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (l < 1e-3) continue;
      const u: P2 = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
      const n: P2 = [u[1], 0 - u[0]];
      const box = boxOf(([[p, -SUNK], [q, SUNK]] as const).flatMap(([c, k]) => [REACH, -SUNK].flatMap((t) => [c[0] + u[0] * k + n[0] * t, c[1] + u[1] * k + n[1] * t])));
      const near = seats.at(box).filter((j) => j !== a && level(a, j));
      const by = stands.at(box).map((k) => uprights[k]!).filter((b) => overlap(b, room) > 0.3);
      // 방 요소가 벽면에 못 미치면 귀의 곁은 변의 끝을 넘어서 있다: 직각인 벽에 닿을 때까지 늘여 본다
      const [head, tail] = ([[p, -1], [q, 1]] as const).map(([c, way]) => {
        const o: P2 = [c[0] - n[0] * 1e-3, c[1] - n[1] * 1e-3];
        const to: P2 = [u[0] * way, u[1] * way];
        const next = least(by.flatMap((x) => (x.kind === 'leaf' ? [] : x.print.along(o, to).flatMap(([x0, x1]) => (x1 > SAME ? [Math.max(0, x0)] : [])))));
        // 늘인 자리가 이미 다른 방이면 그 방의 변이 본다: 네 방이 만나는 데서 마주 보지 않는 방끼리의 틈을 적지 않게(110차 검토)
        return next > 5e-4 && next <= SUNK && ![a, ...near].some((j) => plans[j]!.cover.has(o[0] + (to[0] * next) / 2, o[1] + (to[1] * next) / 2)) ? next : 0;
      }) as [number, number];
      const stops = [-head, 0, l, l + tail];
      for (const s of [...near.map((j) => plans[j]!), ...by.map((b) => b.print)])
        for (let k = 0; k < s.segs.length; k += 4) {
          const [d0, d1] = [0, 2].map((i): P2 => [s.segs[k + i]! - p[0], s.segs[k + i + 1]! - p[1]]) as [P2, P2];
          const [x0, t0, x1, t1] = [dot(d0, u), dot(d0, n), dot(d1, u), dot(d1, n)];
          const put = (x: number): void => void (x > SAME - head && x < l + tail - SAME && stops.push(x));
          if (t0 > -SUNK && t0 < REACH + SUNK) put(x0);
          // 긴 벽은 귀가 멀리 있어도 그 옆면이 이 변의 앞을 가로지른다
          for (const t of CROSS) if (t0 > t !== t1 > t) put(x0 + ((x1 - x0) * (t - t0)) / (t1 - t0));
        }
      stops.sort((x, y) => x - y);
      const facing = (o: P2): [number, number] => {
        let [b, far] = [-1, Infinity];
        for (const j of near) for (const [x, y] of plans[j]!.along(o, n)) if (x > -SUNK && y > 0.02 && x < REACH && x < far) [b, far] = [j, x];
        return [b, far];
      };
      let last: Piece | null = null;
      let blank = 0;
      for (let k = 1; k < stops.length; k++) {
        const [s, t] = [stops[k - 1]!, stops[k]!];
        if (t - s < 5e-4) continue;
        const o: P2 = [p[0] + (u[0] * (s + t)) / 2, p[1] + (u[1] * (s + t)) / 2];
        let [b, far] = facing(o);
        // 이웃 방도 벽면에 못 미쳤으면 귀의 곁에서는 만나지 않는다: 변의 끝에서 본 방으로 치고, 정말 트인 것만 본다
        const lent = b < 0 && (s < 0 || t > l);
        if (lent) [b, far] = facing([p[0] + u[0] * (s < 0 ? 1e-3 : l - 1e-3), p[1] + u[1] * (s < 0 ? 1e-3 : l - 1e-3)]);
        /** 두 방의 사이에 걸친 것들 */
        // 두 방이 맞닿게 그려졌으면(벽의 가운데 선까지) 그 선이 두 겹 벽의 사이에 놓일 수 있다
        const beside = far < 0.05 ? 0.2 : 0.01;
        const [lo, hi] = b < 0 ? [0, REACH] : [Math.min(0, far) - beside, Math.max(0, far) + beside];
        // 벽을 따라 지나는 자리면 벽이 두 방의 사이에서 한쪽으로 훨씬 멀리 이어진다
        const met = by.flatMap((x) => x.print.along(o, n).flatMap(([x0, x1]) => (x1 > lo && x0 < hi ? [{ x, side: x0 <= lo - ALONG || x1 >= hi + ALONG }] : [])));
        if (b < 0 && met.some((m) => m.x.on && !m.side)) {
          // 직각인 벽이 붙은 자리(벽의 두께만큼)는 방이 없는 데가 아니다
          blank += t - s;
          last = null;
          continue;
        }
        if (blank > ALONG) unseen += blank;
        blank = 0;
        if (b < 0) {
          last = null;
          continue;
        }
        // 두 쪽에서 한 번씩 보므로 앞의 방에서 본 것만 남긴다
        if (b < a) {
          last = null;
          continue;
        }
        const walls = met.filter((m) => m.x.kind === 'wall');
        // 벽을 따라 지나는 자리(방의 테두리가 직각인 벽 속까지 간 데)는 두 방의 사이가 아니다
        if (walls.length && walls.every((m) => m.side)) continue;
        const across = walls.filter((m) => !m.side).map((m) => m.x);
        const own = across.some((x) => x.on) ? across.filter((x) => x.on) : across;
        const is: Piece['is'] = own.some((x) => x.on) ? 'line' : own.length ? 'plain' : met.some((m) => m.x.kind === 'leaf') ? 'leaf' : met.length ? 'post' : 'open';
        if (lent && is !== 'open') continue;
        // 두 겹 벽의 끝이 이 변의 앞에서 끝나면 그 속은 방에서 방으로 가는 데가 아니다: 벽을 따라 지나는 자리와 같다(111차)
        if (is === 'open' && t - s < HOLLOW && ([[lo, -1], [hi, 1]] as const).some(([edge, way]) => [1e-3, ALONG].every((k) => ((c) => hollow(by, [o[0] + n[0] * c, o[1] + n[1] * c], u))(edge + way * k)))) continue;
        const ids = own.map((x) => x.id).sort((x, y) => x - y);
        const mid = far / 2;
        const go = (x: number): P2 => [p[0] + u[0] * x + n[0] * mid, p[1] + u[1] * x + n[1] * mid];
        if (last && last.b === b && last.is === is && last.walls.join() === ids.join() && Math.hypot(last.to[0] - go(s)[0], last.to[1] - go(s)[1]) < 2e-3) {
          last.to = go(t);
          last.long += t - s;
        } else pieces.push((last = { a, b, from: go(s), to: go(t), n, long: t - s, deep: Math.abs(far), is, walls: ids }));
      }
      if (blank > ALONG) unseen += blank;
    }
  }

  const links: Link[] = [];
  const rounds: Round[] = [];
  const pairs = new Map<string, Piece[]>();
  for (const x of pieces) ((k) => pairs.get(k)?.push(x) ?? pairs.set(k, [x]))(`${x.a} ${x.b}`);
  for (const list of pairs.values()) {
    const { a, b } = list[0]!;
    const bare = list.filter((x) => x.is === 'plain');
    if (bare.reduce((s, x) => s + x.long, 0) > LEAST) links.push({ a, b, by: { is: 'bare', ids: [...new Set(bare.flatMap((x) => x.walls))] } });
    if (list.some((x) => x.is === 'open' && x.long >= GAP)) links.push({ a, b, by: { is: 'open', ids: [] } });
  }
  const names = rooms.map((r) => r.name?.trim() || undefined);
  /** 묶기: 이름이 같은 방 먼저, 그다음 이어진 방. 이름이 다른 두 묶음은 잇지 않는다 */
  const grouped = (): { find: (i: number) => number; names: (string | undefined)[] } => {
    const parent = rooms.map((_, i) => i);
    const own = [...names];
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
    const join = (i: number, j: number): void => {
      const [p, q] = [find(i), find(j)];
      if (p === q || (own[p] && own[q] && own[p] !== own[q])) return;
      own[p] ??= own[q];
      parent[q] = p;
    };
    const first = new Map<string, number>();
    names.forEach((name, i) => name && (first.has(name) ? join(first.get(name)!, i) : first.set(name, i)));
    for (const { a, b } of links) join(a, b);
    return { find, names: own };
  };
  const soon = grouped();
  for (const list of pairs.values()) {
    const { a, b } = list[0]!;
    if (!list.some((x) => x.is === 'line')) continue;
    yield;
    const by = stands.at(growBox(boxOf(list.flatMap((x) => [...x.from, ...x.to])), REACH)).map((k) => uprights[k]!).filter((w) => overlap(w, rooms[a]!) > 0.3 && overlap(w, rooms[b]!) > 0.3);
    const [p, q] = [soon.find(a), soon.find(b)];
    // 옆방은 지나지 않는다. 다만 두 방의 하나와 이미 한 구획인 옆방은 그 방과 같다: 겹 사이의 속이 벽의 끝에서 옆방으로 트여도 두 구획이 이어진다(115차)
    const others = (box: Box): Around => {
      const l = seats.at(box).filter((j) => j !== a && j !== b && level(a, j));
      return { rest: l.map((j) => plans[j]!.segs), side: l.map((j) => (p === q ? -1 : soon.find(j) === p ? 0 : soon.find(j) === q ? 1 : -1)) };
    };
    const found = yield* roundsOf(list, by, others);
    if (!found) return null;
    rounds.push(...found);
    if (found.some((x) => x.gap >= GAP)) links.push({ a, b, by: { is: 'open', ids: [] } });
  }
  /** 위아래: 겹친 데와 그 가운데 뚫린 데 */
  const wells: Breach[] = [];
  const bored = new Set<Body>();
  for (const [b, up] of rooms.entries())
    for (const a of seats.at(plans[b]!.box)) {
      const low = rooms[a]!;
      if (a === b || up.lo - low.hi > 1.5 || up.lo - low.hi < -0.6 || up.lo - low.lo < 1) continue;
      yield;
      // 맞닿기만 한 방(위층의 옆방)은 위아래가 아니다
      const both = yield* outlineOf([low.segs, up.segs], (has) => has(0) && has(1));
      if (!both) return null;
      if (Math.abs(areaOf(both)) < SHARED) continue;
      const mid = Math.max(low.hi, up.lo - 0.01);
      const between = plates.at(plans[b]!.box).map((k) => flats[k]!).filter((s) => s.hi > low.lo + 1 && s.lo < up.lo + 0.3 && s.hi < up.lo + 0.6);
      const walls = uprights.filter((x) => x.kind !== 'leaf' && x.lo < mid && x.hi > low.hi - 0.3 && x.print.box[0] < plans[b]!.box[2] && x.print.box[2] > plans[b]!.box[0] && x.print.box[1] < plans[b]!.box[3] && x.print.box[3] > plans[b]!.box[1]);
      const cut = yield* outlineOf([low.segs, up.segs, ...between.map((s) => s.print.segs), ...walls.map((s) => s.print.segs)], (has) => has(0) && has(1) && ![...between, ...walls].some((_, i) => has(i + 2)));
      if (!cut) return null;
      const open = patchesOf(loopsIn(cut)).filter((p) => p.area > 1e-3 && wide(p.loops.flatMap((l) => segsOf(l))) > SLIT);
      const area = open.reduce((s, p) => s + p.area, 0);
      const joins = area >= WELL || (area > 0 && area >= 0.5 * Math.min(low.area, up.area));
      if (joins) links.push({ a, b, by: { is: 'floor', ids: [] } });
      // 사용자가 두 방에 다른 이름을 붙였으면 크게 뚫린 바닥도 두 구획의 사이가 뚫린 데다(115차). 한 구획이면 끝에서 빠진다
      for (const p of open) {
        const [x0, y0, x1, y1] = boxOf(p.loops[0]!);
        wells.push({ kind: 'well', a, b, at: [(x0 + x1) / 2, (y0 + y1) / 2, up.lo], line: [[x0, y0], [x1, y1]], ids: [], area: p.area, size: [x1 - x0, y1 - y0] });
      }
      if (joins) continue;
      const weak = between.filter((s) => !(s.min! > 0) && !(s.text && s.min === undefined) && s.line !== true);
      for (const s of weak) bored.add(s);
      if (rule.slabs && between.length && weak.length === between.length) links.push({ a, b, by: { is: 'floor', ids: weak.map((s) => s.id) } });
    }

  const { find, names: called } = grouped();
  const by = new Map<number, number[]>();
  rooms.forEach((_, i) => ((k) => by.get(k)?.push(i) ?? by.set(k, [i]))(find(i)));
  // 낮은 층부터, 위에서 왼쪽부터
  const rank = (l: readonly number[]): readonly [number, number, number] => ((i) => [Math.round(rooms[i]!.lo * 2), -Math.round(plans[i]!.box[3] * 2), plans[i]!.box[0]] as const)(l.reduce((m, i) => (rooms[i]!.lo < rooms[m]!.lo - 0.3 || (rooms[i]!.lo < rooms[m]!.lo + 0.3 && plans[i]!.box[3] > plans[m]!.box[3]) ? i : m)));
  const parts = [...by].map(([k, l]): Compartment & { at: ReturnType<typeof rank> } => ({ ...(called[k] ? { name: called[k] } : {}), rooms: l, area: l.reduce((s, i) => s + rooms[i]!.area, 0), at: rank(l) })).sort((p, q) => p.at[0] - q.at[0] || p.at[1] - q.at[1] || p.at[2] - q.at[2]).map(({ at: _, ...c }): Compartment => c);
  const of = rooms.map(() => 0);
  parts.forEach((c, k) => c.rooms.forEach((i) => (of[i] = k)));

  const breaches: Breach[] = [];
  const parted = (i: number, j: number): boolean => i >= 0 && j >= 0 && of[i] !== of[j];
  const mid = ({ from, to }: Pick<Piece, 'from' | 'to'>): P2 => [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  const at = (x: Piece): P3 => [...mid(x), Math.max(rooms[x.a]!.lo, rooms[x.b]!.lo) + 1.2];
  const bodyOf = new Map(uprights.map((b) => [b.id, b]));
  const blind = new Set<ExpressId>();
  const told = new Set(rounds.flatMap((x) => x.open));
  for (const list of pairs.values()) {
    const { a, b } = list[0]!;
    if (!parted(a, b)) continue;
    for (const x of list) if (x.is === 'open' && x.long > 1e-3 && !told.has(x)) breaches.push({ kind: x.long < GAP ? 'gap' : 'open', a, b, at: at(x), line: [x.from, x.to], ids: [], gap: x.long });
    const once = (is: Piece['is'], put: (x: Piece, wall: Body) => void): void => {
      const seen = new Map<ExpressId, Piece>();
      for (const x of list) if (x.is === is && (is === 'line' || x.long > 0.05)) for (const id of x.walls) if (!seen.has(id) || seen.get(id)!.long < x.long) seen.set(id, x);
      for (const [id, x] of seen) put(x, bodyOf.get(id)!);
    };
    once('plain', (x, w) => breaches.push({ kind: 'bare', a, b, at: at(x), line: [x.from, x.to], ids: [w.id] }));
    once('line', (x, w) => {
      // 겹벽이면 가장 나은 겹으로
      if (x.walls.some((id) => id !== w.id && (bodyOf.get(id)!.min ?? -1) > (w.min ?? -1))) return;
      const why = lacks(w, rule.wall);
      if (why) breaches.push({ kind: 'weak', why, a, b, at: at(x), line: [x.from, x.to], ids: [w.id], rated: w, ...(rule.wall === undefined ? {} : { need: rule.wall }) });
    });
    for (const x of list) {
      if (x.is !== 'line') continue;
      yield;
      const short = shortOf(x, x.walls.map((id) => bodyOf.get(id)!), bodies, blind);
      for (const s of short) breaches.push({ kind: 'short', a, b, at: [...mid({ from: s.line[0], to: s.line[1] }), s.top], line: s.line, ids: s.ids, gap: s.gap });
    }
  }
  for (const { a, b, gap, spot, line } of rounds) if (parted(a, b)) breaches.push({ kind: gap < GAP ? 'gap' : 'open', a, b, at: [...spot, Math.max(rooms[a]!.lo, rooms[b]!.lo) + 1.2], line, ids: [], gap });
  // 두 겹 벽의 속으로 이어진 구획들. 두 구획의 사이로 이미 말한 데를 막고도 이어진 것만
  const said = breaches.flatMap((x) => (x.kind === 'gap' || x.kind === 'open' ? [x] : []));
  const levels: number[][] = [];
  for (const i of rooms.map((_, k) => k).sort((x, y) => rooms[x]!.lo - rooms[y]!.lo)) {
    const own = levels.at(-1);
    if (own && rooms[i]!.lo - rooms[own[0]!]!.lo < 0.3) own.push(i);
    else levels.push([i]);
  }
  for (const own of levels) {
    if (new Set(own.map((i) => of[i])).size < 2) continue;
    const span = { lo: rooms[own[0]!]!.lo, hi: most(own.map((i) => rooms[i]!.hi)) };
    const got = yield* hollowsOf(uprights.filter((w) => overlap(w, span) > 0.3), own.map((i) => ({ i, part: of[i]!, print: plans[i]! })), (p, q) => said.filter((x) => ((m, n) => (m === p && n === q) || (m === q && n === p))(of[x.a], of[x.b]) && Math.abs(x.at[2] - 1.2 - span.lo) < 0.5));
    if (!got) return null;
    for (const { a, b, gap, spot, line } of got) breaches.push({ kind: 'gap', a, b, at: [...spot, Math.max(rooms[a]!.lo, rooms[b]!.lo) + 1.2], line, ids: [], gap, hollow: true });
  }
  /** 자리의 양옆에서 가장 가까운 방 */
  const sides = (o: P2, n: P2, z: Span): [number, number] => {
    const [near, far] = [[-1, Infinity], [-1, Infinity]] as [P2, P2];
    for (const j of seats.at([o[0] - REACH, o[1] - REACH, o[0] + REACH, o[1] + REACH])) {
      if (Math.min(rooms[j]!.hi, z[1]) - Math.max(rooms[j]!.lo, z[0]) < Math.min(0.1, 0.5 * (z[1] - z[0]))) continue;
      for (const [x, y] of plans[j]!.along(o, n)) {
        if ((x + y) / 2 > 0 && Math.max(x, 0) < Math.min(REACH, far[1])) [far[0], far[1]] = [j, Math.max(x, 0)];
        if ((x + y) / 2 < 0 && Math.max(-y, 0) < Math.min(REACH, near[1])) [near[0], near[1]] = [j, Math.max(-y, 0)];
      }
    }
    return [near[0], far[0]];
  };
  /** 바닥판에 난 자리의 아래와 위의 방 */
  const over = ([x, y, z]: P3): [number, number] => {
    const l = seats.at([x, y, x, y]).filter((j) => plans[j]!.cover.has(x, y));
    const below = l.filter((j) => rooms[j]!.lo < z - 1 && rooms[j]!.hi > z - 2).sort((i, j) => rooms[j]!.hi - rooms[i]!.hi)[0];
    const above = l.filter((j) => rooms[j]!.lo > z - 0.6 && rooms[j]!.lo < z + 1.5).sort((i, j) => rooms[i]!.lo - rooms[j]!.lo)[0];
    return [below ?? -1, above ?? -1];
  };
  const doors: FireSolved['doors'] = [];
  for (const h of holes) {
    yield;
    const o: P2 = [h.at[0], h.at[1]];
    const [a, b] = h.flat ? over(h.at) : sides(o, h.n, h.z);
    if (!parted(a, b) || h.sealed) continue;
    const u: P2 = [0 - h.n[1], h.n[0]];
    const line: [P2, P2] = [[o[0] - u[0] * h.half, o[1] - u[1] * h.half], [o[0] + u[0] * h.half, o[1] + u[1] * h.half]];
    const put = (more: Partial<Breach>): void => void breaches.push({ kind: h.kind, a, b, at: h.at, line, ids: h.host ? [h.id, h.host] : [h.id], ...(h.size ? { size: h.size } : {}), ...more });
    if (h.kind === 'hole' || h.kind === 'pass') {
      // 관이 지나는 빈 개구부는 관의 자리로 한 번만 말한다
      if (h.kind === 'pass' || !holes.some((x) => x.kind === 'pass' && !x.flat && Math.abs(dot([x.at[0] - o[0], x.at[1] - o[1]], u)) <= h.half + 1e-3 && Math.abs(dot([x.at[0] - o[0], x.at[1] - o[1]], h.n)) < 0.5 && x.at[2] > h.z[0] - 1e-3 && x.at[2] < h.z[1] + 1e-3)) put({});
      continue;
    }
    // 문과 창은 그것이 난 벽의 등급과: 두 겹이면 나은 쪽
    const box = boxOf([0, 1].flatMap((k) => [-1, 1].flatMap((s) => [line[k]![0] + (k ? 1 : -1) * u[0] * 0.05 + h.n[0] * s * 0.3, line[k]![1] + (k ? 1 : -1) * u[1] * 0.05 + h.n[1] * s * 0.3])));
    const own = stands.at(box).map((k) => uprights[k]!).filter((w) => w.on && w.min! > 0 && overlap(w, { lo: h.z[0] - 0.1, hi: h.z[1] + 0.1 }) > 0.1 && [-1.02, -0.5, 0, 0.5, 1.02].some((s) => w.print.along([o[0] + u[0] * (h.half * s + Math.sign(s) * 0.02), o[1] + u[1] * (h.half * s + Math.sign(s) * 0.02)], h.n).some(([x, y]) => x < 0.3 && y > -0.3)));
    const need = rule.leaf ?? (own.length ? most(own.map((w) => w.min!)) : undefined);
    const why = lacks(h, need);
    if (h.kind === 'door') doors.push({ id: h.id, a, b, ...(why ? { why } : {}) });
    if (why) put({ why, rated: h, ...(need === undefined ? {} : { need }) });
  }
  breaches.push(...wells.filter((w) => parted(w.a, w.b)));

  // 닫히지 않은 구획선
  const next = rooms.map((): { to: number; by: Link['by'] }[] => []);
  for (const { a, b, by: how } of links) if (of[a] === of[b]) (next[a]!.push({ to: b, by: how }), next[b]!.push({ to: a, by: how }));
  const loose = new Map<ExpressId, Piece>();
  for (const x of pieces) if (x.is === 'line' && of[x.a] === of[x.b]) for (const id of x.walls) if (x.long >= LEAST && (loose.get(id)?.long ?? 0) < x.long) loose.set(id, x);
  const ways = new Map<string, Pick<Loose, 'through' | 'by'>>();
  const wayOf = (a: number, b: number): Pick<Loose, 'through' | 'by'> => {
    const from = new Map<number, { at: number; by: Link['by'] } | null>([[a, null]]);
    const line = [a];
    for (let k = 0; k < line.length && !from.has(b); k++) for (const { to, by: how } of next[line[k]!]!) if (!from.has(to)) (from.set(to, { at: line[k]!, by: how }), line.push(to));
    if (!from.has(b)) return { through: [a, b], by: [{ is: 'name', ids: [] }] };
    const out: Pick<Loose, 'through' | 'by'> = { through: [b], by: [] };
    for (let s = from.get(b); s; s = from.get(s.at)) (out.through.unshift(s.at), out.by.unshift(s.by));
    return out;
  };
  const kept = [...loose].map(([wall, x]): Loose => ((key) => ({ wall, a: x.a, b: x.b, long: x.long, at: at(x), line: [x.from, x.to], ...(ways.get(key) ?? ways.set(key, wayOf(x.a, x.b)).get(key)!) }))(`${x.a} ${x.b}`));
  const floorAt = (x: { a: number; b: number }): number => Math.round(Math.max(rooms[x.a]!.lo, rooms[x.b]!.lo) * 2);
  const order = (x: { at: P3; a: number; b: number }, y: { at: P3; a: number; b: number }): number => floorAt(x) - floorAt(y) || y.at[1] - x.at[1] || x.at[0] - y.at[0];
  // 겹벽의 두 개구부나 관이 지나는 두 겹, 두 방에서 저마다 본 통로는 한 번만
  const twin = (x: Breach, y: Breach): boolean => x.kind === y.kind && (x.kind === 'hole' ? 0.35 : x.kind === 'pass' && x.ids[0] === y.ids[0] ? 0.6 : 0) > Math.hypot(...x.at.map((v, k) => v - y.at[k]!)) && Math.min(x.a, x.b) === Math.min(y.a, y.b) && Math.max(x.a, x.b) === Math.max(y.a, y.b);
  const once: Breach[] = [];
  const dup = new Map<string, Breach[]>();
  for (const x of breaches) {
    const key = `${x.kind} ${Math.min(x.a, x.b)} ${Math.max(x.a, x.b)}`;
    const own = dup.get(key) ?? dup.set(key, []).get(key)!;
    if (own.some((y) => twin(x, y))) continue;
    own.push(x);
    once.push(x);
  }
  return { parts, of, pieces, breaches: once.sort(order), loose: kept.sort(order), doors, blind: [...blind], plates: [...bored].map((s) => s.id), unseen, prints: uprights.flatMap((b) => (b.kind === 'leaf' ? [] : [{ id: b.id, segs: b.print.segs, lo: b.lo, hi: b.hi }])) };
}

const growBox = ([x0, y0, x1, y1]: Box, by: number): Box => [x0 - by, y0 - by, x1 + by, y1 + by];
/** 돌아 나가는 데 하나: 폭, 그 자리, 두 벽의 가장 가까운 두 점 */
interface Round {
  a: number;
  b: number;
  gap: number;
  spot: P2;
  line: [P2, P2];
  /** 같은 데를 곧게 본 토막들: 방을 벽면에서 들여 그렸으면 그만큼 짧다 */
  open: Piece[];
}
/** 떨어진 두 벽(by)의 사이 */
interface Slit extends Round {
  by: [Body, Body];
}
/** 좁은 것부터. 폭이 같으면 구획선인 겹의 것(양쪽이 다 구획선인 것부터)을 다른 겹의 것보다 앞에: 두 겹이 나란히 끝나면 폭이 같아, 어느 겹을 먼저 막아 보는지에 따라 겹 사이로 도는 길을 놓쳤다(115차) */
function byWidth(l: readonly Slit[]): Slit[] {
  const on = (x: Slit): number => x.by.filter((w) => w.on).length;
  const line = [...l].sort((p, q) => p.gap - q.gap);
  let k = 0;
  const step = line.map((x, i) => (i && x.gap - line[i - 1]!.gap > SAME ? ++k : k));
  return line.map((x, i) => ({ x, k: step[i]! })).sort((p, q) => p.k - q.k || on(q.x) - on(p.x)).map(({ x }) => x);
}
/** 두 도형의 가장 가까운 사이. 나란히 마주한 데면 그 가운데 */
function between(p: Segs, q: Segs): { d: number; from: P2; to: P2 } {
  let d = Infinity;
  let met: [P2, P2][] = [];
  const look = (points: Segs, lines: Segs, flip: boolean): void => {
    for (let i = 0; i + 3 < points.length; i += 4)
      for (let j = 0; j + 3 < lines.length; j += 4) {
        const [x, y, ax, ay] = [points[i]!, points[i + 1]!, lines[j]!, lines[j + 1]!];
        const [dx, dy] = [lines[j + 2]! - ax, lines[j + 3]! - ay];
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        const on: P2 = [ax + dx * t, ay + dy * t];
        const far = Math.hypot(x - on[0], y - on[1]);
        if (far > d + SAME) continue;
        if (far < d - SAME) met = [];
        d = Math.min(d, far);
        met.push(flip ? [on, [x, y]] : [[x, y], on]);
      }
  };
  look(p, q, false);
  look(q, p, true);
  const mean = (k: 0 | 1): P2 => [0, 1].map((c) => met.reduce((s, m) => s + m[k][c]!, 0) / met.length) as P2;
  return { d, from: mean(0), to: mean(1) };
}
/** 떨어진 두 벽마다의 가장 좁은 사이 */
function slitsOf(near: readonly Body[], { a, b }: Pick<Round, 'a' | 'b'>, reach = REACH): Slit[] {
  const out: Slit[] = [];
  near.forEach((p, i) => {
    for (const q of near.slice(i + 1)) {
      const [m, n] = [growBox(p.print.box, reach), q.print.box];
      if (m[0] > n[2] || m[2] < n[0] || m[1] > n[3] || m[3] < n[1]) continue;
      const { d, from, to } = between(p.print.segs, q.print.segs);
      const spot: P2 = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
      if (d > 1e-3 && d < reach && !near.some((w) => w.print.cover.has(...spot))) out.push({ a, b, gap: d, spot, line: [from, to], open: [], by: [p, q] });
    }
  });
  return out;
}
/** 두 점의 사이를 막는 폭 20 mm의 띠. 양 끝을 10 mm씩 넘긴다 */
function plugOf([[x0, y0], [x1, y1]]: readonly [P2, P2]): Segs {
  const l = Math.hypot(x1 - x0, y1 - y0) || 1;
  const [dx, dy] = [((x1 - x0) / l) * 0.01, ((y1 - y0) / l) * 0.01];
  return segsOf([x0 - dx + dy, y0 - dy - dx, x1 + dx + dy, y1 + dy - dx, x1 + dx - dy, y1 + dy + dx, x0 - dx - dy, y0 - dy + dx]);
}
/**
 * 좁은 데부터 막아 본다: 두 쪽이 끊기면, 막지 않아도 끊긴 것은 길이 아니거나 같은 길의 더 넓은 데다. 넓은 것부터 빼 보고 남은 것이 저마다의 틈이다. 벽의 양 끝이 다 트였으면 둘이다(111차).
 * linked는 막은 데(plugs)를 빼고도 두 쪽이 이어지는지. 다 막아도 이어지면 빈 줄, 셈하지 못했으면 null
 */
function* cutting(own: readonly Slit[], linked: (plugs: Segs) => Paced<boolean | null>): Paced<Slit[] | null> {
  let cut: { s: Slit; plug: Segs }[] = [];
  const without = (skip?: (typeof cut)[number]): Segs => cut.flatMap((c) => (c === skip ? [] : c.plug));
  for (const s of own) {
    cut.push({ s, plug: plugOf(s.line) });
    const left = yield* linked(without());
    if (left === null) return null;
    if (left) continue;
    for (const c of cut.slice(0, -1).reverse()) {
      const still = yield* linked(without(c));
      if (still === null) return null;
      if (!still) cut = cut.filter((x) => x !== c);
    }
    return cut.map((c) => c.s);
  }
  return [];
}
/** 띠에 든 옆방들과, 그 방이 두 방의 하나와 한 구획이면 그 쪽(0 · 1), 아니면 -1 */
interface Around {
  rest: Segs[];
  side: number[];
}
/** 띠의 한쪽: 그 방의 점들과, 그 방과 한 구획인 옆방들 */
interface Shore {
  points: P2[];
  kin: Segs[];
}
/**
 * 두 방 사이의 구획선에서 벽들의 사이로 돌아 나가는 데들. 서로 떨어진 두 벽이 없으면 도형을 셈하지 않는다. 셈하지 못했으면 null.
 * 두 겹의 속은 벽의 끝에서 한 구획인 옆방으로 트였을 수도 있다: 그때는 옆방까지 넣어 한 번 더 보고, 이 벽의 두 겹 사이인 것만 더한다(옆방의 벽에 난 틈은 그 방의 것이다)
 */
function* roundsOf(list: readonly Piece[], near: readonly Body[], others: (box: Box) => Around): Paced<Round[] | null> {
  const slits = slitsOf(near, list[0]!);
  if (!slits.length) return [];
  const band: Segs = [];
  const ends: [P2[], P2[]] = [[], []];
  /** 두 방의 사이에 선 것들 */
  const amid = new Set<Body>();
  for (const x of list) {
    const o: P2 = [(x.from[0] + x.to[0]) / 2, (x.from[1] + x.to[1]) / 2];
    // 벽을 따라 지나는 자리의 그 벽은 넣지 않는다
    const spans = near.flatMap((w) => {
      const own = w.print.along(o, x.n).filter(([s, t]) => t > -x.deep / 2 - 0.25 && s < x.deep / 2 + 0.25 && s > -x.deep / 2 - ALONG && t < x.deep / 2 + ALONG);
      if (own.length && x.is === 'line') amid.add(w);
      return own;
    });
    const [lo, hi] = [Math.min(-x.deep / 2, least(spans.map((s) => s[0]))) - 0.02, Math.max(x.deep / 2, most(spans.map((s) => s[1]))) + 0.02];
    const go = (s: number): P2 => [o[0] + x.n[0] * s, o[1] + x.n[1] * s];
    // 트인 자리에서는 방이 틈 속까지 그려졌을 수 있어 어디부터가 방인지 모른다
    if (spans.length) [lo, hi].forEach((s, k) => ((p) => !near.some((w) => w.print.cover.has(...p)) && ends[k as 0 | 1].push(p))(go(s)));
    const u: P2 = [0 - x.n[1], x.n[0]];
    const half = Math.hypot(x.to[0] - x.from[0], x.to[1] - x.from[1]) / 2 + 0.3;
    segsOf(([[-half, lo - 0.1], [-half, hi + 0.1], [half, hi + 0.1], [half, lo - 0.1]] as const).flatMap(([s, t]) => [o[0] + u[0] * s + x.n[0] * t, o[1] + u[1] * s + x.n[1] * t]), band);
  }
  const { rest, side } = others(boxOf(band));
  const bare: [Shore, Shore] = [{ points: ends[0], kin: [] }, { points: ends[1], kin: [] }];
  const found = yield* passages(list, near, slits, band, rest.flat(), bare);
  if (!found || side.every((k) => k < 0) || !slits.some((s) => s.by.every((w) => amid.has(w)))) return found;
  // 이미 찾은 틈은 막아 놓고, 이 벽의 겹 사이부터 막아 본다: 속이 틈보다 넓으면 좁은 것부터로는 다른 겹의 틈이 골라져 속으로 도는 길이 빠졌다(127차)
  const own = (s: Slit): boolean => s.by.every((w) => amid.has(w));
  const wide = yield* passages(list, near, slits, band, rest.flatMap((l, i) => (side[i]! < 0 ? l : [])), [0, 1].map((k): Shore => ({ points: ends[k]!, kin: rest.filter((_, i) => side[i] === k) })) as [Shore, Shore], { known: found.flatMap((s) => plugOf(s.line)), first: own });
  return wide && [...found, ...wide.filter((s) => own(s) && !found.some((x) => Math.hypot(x.spot[0] - s.spot[0], x.spot[1] - s.spot[1]) < 1e-3))];
}
/** 띠에서 벽들과 옆방(rest)을 빼고 남은 덩어리 가운데 두 쪽에 다 닿은 것들의 가장 좁은 데들. known은 미리 막아 둔 데, first는 먼저 막아 볼 것 */
function* passages(list: readonly Piece[], near: readonly Body[], slits: readonly Slit[], band: Segs, rest: Segs, shores: readonly [Shore, Shore], { known = [], first }: { known?: Segs; first?: (s: Slit) => boolean } = {}): Paced<Slit[] | null> {
  const walls = [...near.flatMap((w) => w.print.segs), ...known];
  /** 벽들과 막은 데(plugs)를 뺀 띠의 덩어리들 가운데 두 쪽에 다 닿은 것들 */
  const joined = function* (plugs: Segs, by: readonly [Shore, Shore]): Paced<{ holds: (p: P2) => boolean; by: [Shore, Shore] }[] | null> {
    const free = yield* outlineOf([band, [...walls, ...plugs], rest], (has) => has(0) && !has(1) && !has(2));
    if (!free) return null;
    const out: { holds: (p: P2) => boolean; by: [Shore, Shore] }[] = [];
    for (const { loops } of patchesOf(loopsIn(free))) {
      const segs = loops.flatMap((l) => segsOf(l));
      const cover = new Cover(segs);
      const holds = (p: P2): boolean => cover.has(...p);
      const met: Shore[] = [];
      for (const { points, kin } of by) {
        const own: Shore = { points: points.filter(holds), kin: [] };
        for (const c of kin) {
          const both = yield* outlineOf([segs, c], (has) => has(0) && has(1));
          if (!both) return null;
          // 벽의 가운데 선까지 그린 방은 겹 사이의 속을 덮는다: 속에서만 겹친 것은 트인 것이 아니다. 귀에서 비스듬히 비켜 본다(두 벽이 맞닿은 선에 놓이지 않게)
          const inside = new Cover(both);
          const n = list[0]!.n;
          if (both.some((x, k) => k % 2 === 0 && BESIDE.some(([i, j]) => ((o: P2) => inside.has(...o) && !hollow(near, o, n))([x + i * n[0] - j * n[1], both[k + 1]! + i * n[1] + j * n[0]])))) own.kin.push(c);
        }
        met.push(own);
      }
      if (met.every((x) => x.points.length || x.kin.length)) out.push({ holds, by: met as [Shore, Shore] });
    }
    return out;
  };
  const out: Slit[] = [];
  const lumps = yield* joined([], shores);
  if (!lumps) return null;
  for (const { holds, by: mine } of lumps) {
    // 방을 벽의 가운데 선까지 그렸으면 틈의 가운데가 꼭 방들의 귀일 수 있다: 바로 곁이 이 덩어리면 여기의 틈이다(110차 검토)
    const all = byWidth(slits.filter(({ spot: [x, y], gap }) => holds([x, y]) || AROUND.some(([i, j]) => ((k) => holds([x + i * k, y + j * k]))(Math.min(1e-3, gap / 4)))));
    const own = first ? [...all.filter(first), ...all.filter((s) => !first(s))] : all;
    const open = list.filter((x) => x.is === 'open' && holds([(x.from[0] + x.to[0]) / 2, (x.from[1] + x.to[1]) / 2]));
    const cut = yield* cutting(own, function* (plugs) {
      const left = yield* joined(plugs, mine);
      return left && left.length > 0;
    });
    if (!cut) return null;
    out.push(...cut.map((c) => ({ ...c, open })));
  }
  return out;
}

/** 속의 어귀에 닿은 방: 그 방이 덮은 데와 그 안의 깊은 점들 */
interface Met {
  i: number;
  part: number;
  size: number;
  own: Segs;
  deep?: P2[];
}
/** 두 벽의 마주 선 옆면 사이의 띠. more는 양 끝에서, by는 옆으로 넓히는 폭 */
interface Strip {
  o: P2;
  u: P2;
  long: number;
  d: number;
}
const stripOf = ({ o, u, long, d }: Strip, more = 0, by = 0): Segs => segsOf(([[-more, -by], [-more, d + by], [long + more, d + by], [long + more, -by]] as const).flatMap(([s, t]) => [o[0] + u[0] * s + u[1] * t, o[1] + u[1] * s - u[0] * t]));
/** 도형의 바로 안쪽 점 하나 */
function pointIn(cover: Cover, loops: readonly (readonly number[])[]): P2 | null {
  for (const by of [1e-3, 2e-4]) for (const l of loops) for (let i = 0; i < l.length; i += 2) for (const [x, y] of AROUND) if (cover.has(l[i]! + x * by, l[i + 1]! + y * by)) return [l[i]! + x * by, l[i + 1]! + y * by];
  return null;
}
/** 도형의 덩어리마다 벽(solid)에서 가장 먼 귀의 바로 안쪽 점: 벽과 벽의 사이를 막아도 방의 쪽에 남는다 */
const deepIn = (segs: Segs, solid: Segs): P2[] =>
  patchesOf(loopsIn(segs)).flatMap(({ loops }): P2[] => {
    const cover = new Cover(loops.flatMap((l) => segsOf(l)));
    let [far, best]: [number, P2 | null] = [-1, null];
    for (const l of loops) {
      const o = pointIn(cover, [l]);
      for (let i = 0; i < l.length; i += 2) {
        const p = pointIn(cover, [[l[i]!, l[i + 1]!]]) ?? o;
        if (!p) continue;
        const d = between([...p, ...p], solid).d;
        if (d > far) [far, best] = [d, p];
      }
    }
    return best ? [best] : [];
  });
/**
 * 두 겹 벽의 속마다 거기로 트인 방들을 보아, 구획이 다른 두 방이 속을 지나 이어진 데(116차). told는 두 구획의 사이로 이미 말한 틈들이다: 막아 놓고 본다. 셈하지 못했으면 null.
 * 속은 나란히 마주 선 두 옆면의 0.3 m가 안 되는 사이다. 속과 그 곁 0.45 m에서 벽들을 빼고 남은 덩어리마다, 속을 뺀 조각이 속의 어귀다. 가로와 세로가 다 0.3 m가 안 되는 조각은 어귀가 아니라 네 벽이 만나는 데에서 속과 속을 잇는 자리다.
 * 어귀가 둘 넘고 그 방들의 구획이 다르면 이어진 것이다. 폭은 두 어귀를 끊는 가장 좁은 사이다. 셋째 구획의 어귀는 지나지 않는다
 */
function* hollowsOf(near: readonly Body[], rooms: readonly { i: number; part: number; print: Print }[], told: (p: number, q: number) => readonly Pick<Breach, 'at' | 'line'>[]): Paced<Round[] | null> {
  const walls = near.filter((w) => w.kind === 'wall');
  const seats = new Seats(walls.map((w) => w.print.box));
  const strips: Strip[] = [];
  for (const [i, w] of walls.entries()) {
    const e = w.print.segs;
    for (const j of seats.at(growBox(w.print.box, HOLLOW))) {
      if (j <= i) continue;
      yield;
      const f = walls[j]!.print.segs;
      for (let k = 0; k + 3 < e.length; k += 4) {
        const o: P2 = [e[k]!, e[k + 1]!];
        const long = Math.hypot(e[k + 2]! - o[0], e[k + 3]! - o[1]);
        if (long < TOUCH) continue;
        const u: P2 = [(e[k + 2]! - o[0]) / long, (e[k + 3]! - o[1]) / long];
        for (let m = 0; m + 3 < f.length; m += 4) {
          const [p, q]: [P2, P2] = [[f[m]! - o[0], f[m + 1]! - o[1]], [f[m + 2]! - o[0], f[m + 3]! - o[1]]];
          const [s0, s1] = [Math.max(0, dot(q, u)), Math.min(long, dot(p, u))];
          const [d0, d1] = [dot(p, [u[1], 0 - u[0]]), dot(q, [u[1], 0 - u[0]])];
          if (s1 - s0 > Math.max(d0, d1, TOUCH) && Math.min(d0, d1) > 1e-3 && Math.max(d0, d1) < HOLLOW && Math.abs(d1 - d0) < 0.02 * Math.hypot(q[0] - p[0], q[1] - p[1])) strips.push({ o: [o[0] + u[0] * s0, o[1] + u[1] * s0], u, long: s1 - s0, d: Math.max(d0, d1) });
        }
      }
    }
  }
  if (!strips.length) return [];
  // 곁의 띠끼리 묶는다
  const zones = strips.map((x) => stripOf(x, HOLLOW + SUNK, SUNK + 0.1));
  const boxes = zones.map((z) => boxOf(z));
  const beside = new Seats(boxes);
  const root = strips.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i]!)));
  boxes.forEach((b, i) => beside.at(b).forEach((j) => (root[find(j)] = find(i))));
  const groups = new Map<number, number[]>();
  strips.forEach((_, i) => ((r) => groups.get(r)?.push(i) ?? groups.set(r, [i]))(find(i)));
  const seatsOf = new Seats(rooms.map((r) => r.print.box));
  const out: Round[] = [];
  for (const own of groups.values()) {
    yield;
    const zone = own.flatMap((i) => zones[i]!);
    const thin = least(own.map((i) => strips[i]!.d));
    const core = own.flatMap((i) => stripOf(strips[i]!));
    const box = boxOf(zone);
    const by = near.filter((w) => w.print.box[0] < box[2] && w.print.box[2] > box[0] && w.print.box[1] < box[3] && w.print.box[3] > box[1]);
    const solid = by.flatMap((w) => w.print.segs);
    const free = yield* outlineOf([zone, solid], (has) => has(0) && !has(1));
    const rim = yield* outlineOf([zone, solid, core], (has) => has(0) && !has(1) && !has(2));
    if (!free || !rim) return null;
    const lumps = patchesOf(loopsIn(free)).map(({ loops }) => ({ cover: new Cover(loops.flatMap((l) => segsOf(l))), mouths: [] as { segs: Segs; rooms: Met[] }[] }));
    for (const { loops } of patchesOf(loopsIn(rim))) {
      const [x0, y0, x1, y1] = boxOf(loops[0]!);
      if (Math.max(x1 - x0, y1 - y0) < HOLLOW) continue;
      const segs = loops.flatMap((l) => segsOf(l));
      const p = pointIn(new Cover(segs), loops);
      const lump = p && lumps.find((l) => l.cover.has(...p));
      if (!lump) continue;
      const met: Met[] = [];
      for (const k of seatsOf.at(boxOf(segs))) {
        const both = yield* outlineOf([segs, rooms[k]!.print.segs], (has) => has(0) && has(1));
        if (!both) return null;
        const size = Math.abs(areaOf(both));
        if (size > 1e-4) met.push({ i: rooms[k]!.i, part: rooms[k]!.part, size, own: both });
      }
      // 벽의 가운데 선까지 그린 옆방은 겹의 틈 속을 조금 덮는다: 어귀의 방이 아니다
      const wide = most(met.map((m) => m.size));
      const kept = met.filter((m) => m.size > 0.2 * wide).sort((a, b) => b.size - a.size);
      if (kept.length) lump.mouths.push({ segs, rooms: kept });
    }
    for (const { cover, mouths } of lumps) {
      const parts = new Map<number, { i: number; size: number }>();
      for (const m of mouths) for (const { i, part, size } of m.rooms) if (!parts.has(part) || parts.get(part)!.size < size) parts.set(part, { i, size });
      if (mouths.length < 2 || parts.size < 2) continue;
      const holds = ([x, y]: P2): boolean => cover.has(x, y) || AROUND.some(([i, j]) => cover.has(x + i * 1e-3, y + j * 1e-3));
      const list = [...parts].sort((a, b) => a[1].i - b[1].i);
      let slits: Slit[] | undefined;
      for (const [k, [p, a]] of list.entries())
        for (const [q, b] of list.slice(k + 1)) {
          const side = (part: number): Segs[] => mouths.flatMap((m) => (m.rooms.some((r) => r.part === part) ? [m.segs] : []));
          // 두 겹의 틈이 마주하면 한 어귀에 두 구획의 방이 다 있다: 그 구획의 방이 덮은 데에서 본다. 어귀의 아무 점이나 쓰면 다른 구획 쪽 겹의 틈을 이 구획의 것으로 짚었다(127차)
          const ends = [p, q].map((part) => mouths.flatMap((m) => m.rooms.flatMap((r) => (r.part === part ? (r.deep ??= deepIn(r.own, solid)) : []))));
          const [from, to] = [side(p), side(q)];
          // 한 어귀에서 이미 트인 두 구획은 거기서 말한다
          if (from.some((s) => to.includes(s))) continue;
          const rest = mouths.flatMap((m) => (from.includes(m.segs) || to.includes(m.segs) ? [] : m.segs));
          const linked = function* (plugs: Segs): Paced<boolean | null> {
            const left = yield* outlineOf([zone, [...solid, ...plugs], rest], (has) => has(0) && !has(1) && !has(2));
            if (!left) return null;
            return patchesOf(loopsIn(left)).some(({ loops }) => ((c) => ends.every((l) => l.some((o) => c.has(...o))))(new Cover(loops.flatMap((l) => segsOf(l)))));
          };
          slits ??= byWidth(slitsOf(by, { a: a.i, b: b.i }, HOLLOW).filter((s) => holds(s.spot)));
          // 말한 틈마다: 그 선, 방을 들여 그려 짧게 적혔으면 그 자리의 나란한 벽과 벽의 사이, 속보다 넓지 않은 틈이면 다른 겹의 같은 틈까지(속으로 도는 길에서도 그 틈이 가장 좁은 목이다)
          const known = told(p, q).flatMap(({ at, line: [m, n] }) => {
            const long = Math.hypot(n[0] - m[0], n[1] - m[1]);
            const same = slits!.filter((s) => {
              const away = Math.hypot(s.spot[0] - at[0], s.spot[1] - at[1]);
              const level = Math.abs((s.line[1][0] - s.line[0][0]) * (n[1] - m[1]) - (s.line[1][1] - s.line[0][1]) * (n[0] - m[0])) < 0.1 * s.gap * long;
              return level && (away < s.gap / 2 + 0.02 || (away < HOLLOW && Math.abs(s.gap - long) < TOUCH / 20 && s.gap < thin + TOUCH / 20));
            });
            return [plugOf([m, n]), ...same.map((s) => plugOf(s.line))].flat();
          });
          const open = yield* linked(known);
          if (open === null) return null;
          if (!open) continue;
          const cut = yield* cutting(slits, (plugs) => linked([...known, ...plugs]));
          if (!cut) return null;
          // 끊지 못했으면(한 벽의 홈으로 도는 데) 가장 좁은 속을 그 자리로
          const whole = cut.length ? cut : slits.slice(0, 1);
          out.push(...whole.map((s) => ({ ...s, a: Math.min(a.i, b.i), b: Math.max(a.i, b.i) })));
        }
    }
  }
  return out;
}

/** 구획선의 토막에서 벽이 그 위의 바닥판 · 지붕 · 보에 닿지 않는 데들 */
function shortOf({ from, to, long }: Piece, walls: readonly Body[], bodies: readonly Body[], blind: Set<ExpressId>): { line: [P2, P2]; gap: number; top: number; ids: ExpressId[] }[] {
  const out: { line: [P2, P2]; gap: number; top: number; ids: ExpressId[] }[] = [];
  const box = boxOf([...from, ...to]);
  const above = bodies.filter((b) => (b.kind === 'slab' || b.kind === 'beam') && b.print.box[0] <= box[2] + 0.1 && b.print.box[2] >= box[0] - 0.1 && b.print.box[1] <= box[3] + 0.1 && b.print.box[3] >= box[1] - 0.1);
  const n = Math.max(1, Math.ceil(long));
  let last: (typeof out)[number] | null = null;
  for (let i = 0; i < n; i++) {
    const go = (k: number): P2 => [from[0] + ((to[0] - from[0]) * k) / n, from[1] + ((to[1] - from[1]) * k) / n];
    // 벽의 한 모서리를 지나는 자리는 면이 두 번 잡힌다: 조금 비켜 본다
    const [x, y] = go(i + 0.4871);
    const tops = walls.map((w) => most(levelsAt(w.el, x, y)));
    const top = most(tops);
    if (!Number.isFinite(top)) {
      last = null;
      continue;
    }
    // 벽의 꼭대기 위에서 처음 만나는 아랫면. 꼭대기가 판 속에 있으면 닿은 것이다
    const next = above.flatMap((b) => ((l) => (l.length ? [[least(l), most(l)] as Span] : []))(levelsAt(b.el, x, y))).filter(([, hi]) => hi > top - TOUCH).sort((p, q) => p[0] - q[0])[0];
    if (!next) {
      walls.forEach((w) => blind.add(w.id));
      last = null;
      continue;
    }
    const gap = next[0] - top;
    if (gap <= TOUCH) {
      last = null;
      continue;
    }
    if (last) [last.line[1], last.gap] = [go(i + 1), Math.max(last.gap, gap)];
    else out.push((last = { line: [go(i), go(i + 1)], gap, top, ids: walls.map((w) => w.id) }));
  }
  return out;
}
