/**
 * 층 평면의 방 안 치수(78차, 순수 — DOM 없음): 방마다 안쪽 폭과 깊이를 한 줄씩. 앱은 「방 안 치수 넣기」를 켰을 때만 부른다(dxf.ts).
 *
 * - 값은 도면에 그린 단면선의 벽면 사이를 그 줄이 놓인 자리에서 잰 것이다. 방 요소(IfcSpace)의 윤곽이나 수량을 읽지 않는다. 벽에 붙여 따로 적은 마감(IfcCovering)이 잘렸으면 그 면에서 잰다.
 *   방 요소의 윤곽이 벽면과 다르면(벽의 가운데 선이나 마감면까지 그린 파일) 벽면 사이를 적고 몇 곳이 얼마나 다른지 센다
 * - 방: 벽 · 기둥 · 창 · 문의 단면선과 개구부의 틈으로 나뉜 건물 속의 빈칸(walldims.ts Ground)이다. 방 요소가 없는 파일에서도 된다. 문 없이 트인 데서 이어진 방들은 한 방이고, 그 전체의 폭과 깊이를 말할 수
 *   없으면 방 요소마다 따로 본다. 그때는 그 방의 양쪽 벽 사이만이다(트인 쪽은 넣지 않는다)
 * - 결정(2026-12-25): 하나로 말할 수 있는 것만 적는다. 벽이 향하는 쪽마다 방을 0.1 m 간격의 줄로 훑어, 셋에 둘이 넘는 줄에서 마주 보는 두 벽면의 사이가 1 cm 안으로 같아야 그 방의 폭(깊이)이다.
 *   귀의 샤프트나 좁은 벽감은 폭을 바꾸지 않는다. 문과 창의 자리는 벽이 이어진 것으로 본다
 * - 결정(2026-12-25, 81차): 폭이나 깊이를 하나로 말할 수 없는 방(ㄱ자 · ㄷ자 · 비스듬한 벽)이 벽으로 닫혔으면 벽마다의 길이를 그 벽 바로 앞에 적는다(roomsides.ts · sidetags.ts). 폭과 깊이가 있어도 방이 그 끝보다
 *   1 m 넘게 더 나가면(크게 파낸 ㄷ자) 함께 적는다. 굽은 벽, 유리벽, 트인 데가 있어 귀를 다 알 수 없는 방은 넣지 않고 센다
 * - 기둥(IfcColumn)은 폭을 바꾸지 않는다: 줄은 기둥을 비켜 벽면에서 벽면까지 긋는다. 두 벽면에 꼭 닿지 못하는 자리(문 앞, 기둥 앞)에는 줄을 놓지 않는다
 * - 바깥벽의 창과 문의 자리는 방 안에서 다시 적지 않는다: 바깥벽의 치수(walldims.ts)가 이미 말한다. 안벽의 문과 창은 가까운 귀에서 떨어진 거리와 폭을 적는다(81차).
 *   결정(2026-12-25): 따로 켜지 않고 이것과 함께 넣는다. 방 안 치수를 켜는 사람이 찾는 것이고, 폭과 깊이를 먼저 놓은 뒤 남는 자리에만 놓으므로 그것을 밀어내지 않는다
 * - 놓는 자리: 글은 벽 · 기둥 · 문 열림 · 방의 글 · 다른 치수와 겹치지 않는 데만 놓고, 가구와 격자와 너머의 선은 되도록 비킨다. 줄은 방의 글을 비켜 긋고, 좁은 방이라 비킬 데가 없으면 글에서 끊는다.
 *   들어가지 않으면 줄이고(종이에서는 읽을 수 있는 크기까지), 그래도 안 되면 빼고 센다
 * - 칸은 5 cm다. 바깥벽의 치수를 재는 칸이 그보다 거친 큰 층은(긴 변 100 m부터) 떨어져 선 건물마다 다시, 넓이에 맞춘 칸으로 나눈다: 건물 하나가 만 m²를 넘어야 5 cm보다 커진다
 * - 일의 양: 건물마다 칸의 수(많아야 4백만)와, 방마다 (방의 칸 수) × (벽의 방향, 많아야 넷) + (줄, 많아야 96) × (그 방 둘레의 변의 수). 놓는 일은 방마다 (줄 24 × 자리 9) × (방 둘레의 토막의 수)까지다
 */
import type { Paced, PlanCut, PlanLine } from './plancut';
import { DIM, TICK } from './chains';
import type { Lettering, Room, RoomText, TextLine } from './roomtext';
import { bandsOf, sidesOf, strays, type Bands } from './roomsides';
import { Near, readable, Shelf, touching, turned, within, type Box } from './shelf';
import { holesIn, lengthsOf, SideTags, Taken, type Laid, type Run, type Zone } from './sidetags';
import { apart, edgesOf, Ground, solidAt, type Edge, type Quad, type Seg, type Walls } from './walldims';
import type { Wide } from './widest';

/** 넣은 방과 값의 수(그 가운데 벽마다의 길이로 적은 방 — walled), 안벽의 문과 창 가운데 자리를 적은 것과 적지 못한 것의 수, 폭이나 깊이를 하나로 말할 수 없던 방 · 벽으로 둘러싸이지 않은 방 요소 · 자리가 없어 다 넣지 못한 방의 수, 방 요소의 윤곽이 벽면과 다른 방의 수와 가장 큰 차이(m) */
export interface RoomCounts {
  rooms: number;
  values: number;
  walled: number;
  holes: number;
  lost: number;
  vague: number;
  bare: number;
  tight: number;
  off: number;
  most: number;
  /** 안벽의 문과 창 가운데 가장 넓은 폭으로 적은 것과, 이웃한 것과 겹쳐 절단 높이의 폭으로 적은 것의 수(82차 widest.ts — 있을 때만) */
  wide?: number;
  kept?: number;
}

/** 같은 폭으로 보는 차이(m)와, 한쪽이 그 폭이어야 하는 줄의 비 */
const LOOSE = 0.01;
const MOST = 2 / 3;
/** 나란하다고 보는 각의 sin(1° — 방 안에서 LOOSE 넘게 벌어지면 줄마다의 값이 가른다) */
const TURN = 0.0175;
/** 방으로 보는 가장 작은 넓이(m² — 벽에 걸친 칸이 빠져 실제 1 m² 남짓이다. 방 요소가 있으면 그보다 작아도)와, 겹 사이의 틈과 가르는 폭의 반(m) */
const LEAST = 0.8;
const HALF = 0.25;
/** 방 요소의 윤곽이 벽면과 다르다고 보는 차이(m) */
const OFF = 2e-3;
/** 문이 난 안벽 앞에 비워 두는 너비(m) */
const ROOMY = 1;
/** 방이 폭이나 깊이의 끝보다 이만큼 넘게 더 나가면 그 값은 방의 전체가 아니다(m — 깊이 0.6 m쯤인 벽감은 넘지 않는다) */
const BEYOND = 1;
/** 줄 사이(m)와 가장 많은 수 */
const STEP = 0.1;
const ROWS = 96;

type P2 = [number, number];
const dot = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[0] + a[1] * b[1];
const cross = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[1] - a[1] * b[0];

/** 줄 하나를 놓을 수 있는 자리: 줄의 높이 v와 두 벽면의 자리 a · b(읽는 쪽 u를 따라). cost가 작을수록 좋다 */
interface Spot {
  v: number;
  a: number;
  b: number;
  cost: number;
}
/** 방의 한쪽(폭이나 깊이): 읽는 쪽 u와 그 위쪽 up, 놓을 자리들(좋은 것부터), 비킬 것들((u, up) 좌표의 토막들) */
interface Way {
  u: P2;
  up: P2;
  spots: Spot[];
  hard: number[];
  soft: number[];
}
interface Unit {
  box: Box;
  ways: Way[];
  /** 폭과 깊이를 하나로 말할 수 없지만 벽으로 닫힌 방(81차): 벽마다의 길이가 될 줄들. 트인 데서 이어진 방들이면 첫 방에 든다 */
  walls?: Run[][];
  /** 이 방에 하나뿐인 방 요소 */
  space?: Room;
}

/** (u, up) 좌표의 점을 (x, y)로 */
const point = ({ u, up }: Way, x: number, y: number): P2 => [u[0] * x + up[0] * y, u[1] * x + up[1] * y];

/**
 * 방들을 한 번 재고, 글자의 크기와 이미 놓은 글(방의 글 · 격자)을 받아 치수를 놓는 함수를 돌려준다. read는 층의 벽(벽이 없으면 null), spaces는 이 층의 방 요소들(roomtext.ts — 도면 좌표의 윤곽)
 */
export function* roomDims(plan: PlanCut, read: Walls | null, spaces: readonly Room[]): Paced<(pen: Lettering, rooms: readonly RoomText[] | undefined, grids: PlanCut['grids']) => Paced<{ dims: NonNullable<PlanCut['inner']>; counts: RoomCounts }>> {
  const { units, bare, vague, holes, stray } = read ? yield* survey(plan, read, spaces) : { units: [], bare: spaces.length, vague: 0, holes: [], stray: 0 };
  return function* (pen, rooms, grids) {
    const dims: NonNullable<PlanCut['inner']> = { layer: 'IfcSpace', lines: [], texts: [] };
    const counts: RoomCounts = { rooms: 0, values: 0, walled: 0, holes: 0, lost: stray, vague, bare, tight: 0, off: 0, most: 0 };
    if (!read) return { dims, counts };
    const { k, ox, oy, say, metre } = read;
    const boxed = (l: TextLine): { q: Quad; b: Box } => {
      const a = ((l.turn ?? 0) * Math.PI) / 180;
      const pad = (DIM * pen.size) / 8;
      const [c, s, w, h, x, y] = [Math.cos(a), Math.sin(a), (l.width * k) / 2 + pad, (l.height * k) / 2 + pad, (l.x - ox) * k, (l.y - oy) * k];
      const q = [[-w, -h], [w, -h], [w, h], [-w, h]].map(([p, r]): P2 => [x + p! * c - r! * s, y + p! * s + r! * c]);
      return { q, b: q.reduce((m: Box, p) => [Math.min(m[0], p[0]), Math.min(m[1], p[1]), Math.max(m[2], p[0]), Math.max(m[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]) };
    };
    const taken = new Taken();
    const said = [...(rooms ?? []).flatMap((r) => r.lines), ...(grids ?? []).flatMap((g) => [...g.tags, ...(g.dims?.texts ?? [])])].map(boxed);
    for (const { q } of said) taken.text(q);
    /** 값을 적은 방과, 다 넣지 못한 방 */
    const [told, short] = [new Set<Unit>(), new Set<Unit>()];
    for (const unit of units) {
      yield;
      const { box } = unit;
      const near = said.filter(({ b }) => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1]).map((x) => x.q);
      /** 차례대로 놓아 본 것들. 뒤의 것은 앞의 것을 비킨다 */
      const tryAll = (ways: readonly Way[]): (Seat & { way: Way; t: TextLine })[] => {
        const mine: Quad[] = [];
        const lines: number[] = [];
        return ways.flatMap((way) => {
          const { u, up } = way;
          const [others, texts] = [near, mine].map((l) => l.map((q) => q.map((p): P2 => [dot(p, u), dot(p, up)]))) as [Quad[], Quad[]];
          const at = seat(way, pen, say, others, texts, turned(lines, u, up));
          if (!at) return [];
          const { spot, s, size, text } = at;
          const turn = (Math.atan2(u[1], u[0]) * 180) / Math.PI;
          const [x, y] = point(way, s, spot.v + liftOf(pen) + size / 2);
          const t: TextLine = { text, x: x / k + ox, y: y / k + oy, height: size / k, width: (pen.wide(text) * size) / k, ...(turn ? { turn } : {}) };
          mine.push(boxed(t).q);
          lines.push(...point(way, spot.a, spot.v), ...point(way, spot.b, spot.v));
          return [{ ...at, way, t }];
        });
      };
      const size = (l: readonly Seat[]): number => l.reduce((n, x) => n + x.size, 0);
      let put = tryAll(unit.ways);
      // 하나가 자리를 막아 다른 하나를 놓지 못하거나 줄였으면 차례를 바꿔 본다
      if (unit.ways.length > 1 && size(put) < 2 * DIM * pen.size - 1e-9) {
        const other = tryAll([...unit.ways].reverse());
        if (other.length > put.length || (other.length === put.length && size(other) > size(put) + 1e-9)) put = other;
      }
      let off = 0;
      for (const { way, spot, gaps, t } of put) {
        const line = (p: P2, q: P2): void => void dims.lines.push({ points: [p, q].flatMap(([x, y]) => [x / k + ox, y / k + oy]), closed: false });
        const tick = TICK * pen.size;
        let from = spot.a;
        for (const [g, h] of [...gaps, [spot.b, spot.b]] as const) {
          if (g > from) line(point(way, from, spot.v), point(way, g, spot.v));
          from = Math.max(from, h);
        }
        for (const at of [spot.a, spot.b]) line(point(way, at - tick, spot.v - tick), point(way, at + tick, spot.v + tick));
        dims.texts.push(t);
        taken.text(boxed(t).q);
        taken.line(point(way, spot.a, spot.v), point(way, spot.b, spot.v));
        if (!unit.space) continue;
        const over = across(turned(unit.space.region.flatMap((p) => around(metre(p))), way.u, way.up), spot.v);
        // 끝마다 본다: 한쪽은 벽 속으로 들어가고 다른 쪽은 그만큼 못 미치면 폭의 차이로는 보이지 않는다(100차)
        if (over) off = Math.max(off, Math.abs(over[1] - over[0] - (spot.b - spot.a)), Math.abs(over[0] - spot.a), Math.abs(over[1] - spot.b));
      }
      if (off > OFF) counts.off++, (counts.most = Math.max(counts.most, off));
      counts.values += put.length;
      if (put.length) told.add(unit);
      if (put.length < unit.ways.length) short.add(unit);
    }
    // 폭과 깊이를 모두 놓은 뒤에 벽마다의 길이를, 그다음에 안벽의 문의 자리를
    const tags = new SideTags(pen, say, taken);
    const lengths: { unit: Unit; runs: Run[]; laid: Laid | null }[] = [];
    for (const unit of units)
      for (const runs of unit.walls ?? []) {
        yield;
        lengths.push({ unit, runs, laid: tags.put(runs) });
      }
    const near = new Map<Zone, typeof lengths>();
    for (const l of lengths) ((z) => near.get(z)?.push(l) ?? near.set(z, [l]))(l.runs[0]!.zone);
    const found: Laid[] = [];
    /** 가장 넓은 폭의 자리에 긋는 점선(82차) */
    const marks: [P2, P2][] = [];
    for (const runs of holes) {
      yield;
      let laid = tags.put(runs);
      // 문의 자리는 그 벽 가까이에만 놓을 수 있다: 막혔으면 그 앞에 닿는 길이들을 걷고 놓은 뒤에 길이를 다시 놓는다. 다시 놓지 못한 길이가 있으면 되돌린다
      const mine = laid ? [] : [...new Set(runs.map((r) => r.zone))].flatMap((z) => near.get(z) ?? []).filter((l) => l.laid && tags.meets(runs, l.laid));
      if (mine.length) {
        for (const l of mine) tags.show(l.laid!, false);
        laid = tags.put(runs);
        const again = laid ? mine.map((l) => tags.put(l.runs)) : [];
        if (laid && again.every(Boolean)) mine.forEach((l, i) => (l.laid = again[i]!));
        else {
          for (const l of [laid, ...again]) if (l) tags.show(l, false);
          for (const l of mine) tags.show(l.laid!, true);
          laid = null;
        }
      }
      if (laid) {
        found.push(laid);
        counts.holes++;
        const { wide, kept } = runs[0]!.hole!;
        if (kept) counts.kept = (counts.kept ?? 0) + 1;
        if (wide?.marks.length) counts.wide = (counts.wide ?? 0) + 1;
        marks.push(...(wide?.marks ?? []));
      } else counts.lost++;
    }
    const walled = new Set<Unit>();
    for (const { unit, laid } of lengths) {
      if (!laid) short.add(unit);
      else counts.values++, told.add(unit), walled.add(unit);
    }
    counts.walled = walled.size;
    for (const { lines, texts } of [...lengths.flatMap((l) => l.laid ?? []), ...found]) {
      for (const l of lines) dims.lines.push({ points: l.flatMap(([x, y]) => [x / k + ox, y / k + oy]), closed: false });
      for (const t of texts) dims.texts.push({ ...t, x: t.x / k + ox, y: t.y / k + oy, height: t.height / k, width: t.width / k });
    }
    for (const l of marks) dims.lines.push({ points: l.flatMap(([x, y]) => [x / k + ox, y / k + oy]), closed: false });
    [counts.rooms, counts.tight] = [told.size, short.size];
    return { dims, counts };
  };
}

/** 줄에서 글까지(m): 치수 줄(chains.ts)과 같다 */
const liftOf = (pen: Lettering): number => (pen.least ? TICK * 1.1 : DIM * 0.3) * pen.size;

/** 고리의 변들(x0, y0, x1, y1 차례) */
const around = (p: readonly number[]): number[] => p.flatMap((_, i) => (i % 2 ? [] : [p[i]!, p[i + 1]!, p[(i + 2) % p.length]!, p[(i + 3) % p.length]!]));

/** 높이 v의 선이 고리들과 만나는 처음과 끝 */
function across(segs: readonly number[], v: number): [number, number] | null {
  let [lo, hi] = [Infinity, -Infinity];
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const [p, q] = [segs[i + 1]!, segs[i + 3]!];
    if (p > v === q > v) continue;
    const t = segs[i]! + ((segs[i + 2]! - segs[i]!) * (v - p)) / (q - p);
    [lo, hi] = [Math.min(lo, t), Math.max(hi, t)];
  }
  return lo < hi ? [lo, hi] : null;
}

interface Seat {
  spot: Spot;
  /** 글의 가운데와 높이(m) */
  s: number;
  size: number;
  text: string;
  /** 방의 글이 놓여 줄을 끊는 데들(차례대로) */
  gaps: [number, number][];
}
/** 줄과 글의 자리를 고른다. others는 방의 글과 격자의 글, texts와 lines는 같은 방에 먼저 놓은 치수((u, up) 좌표) */
function seat({ spots, hard, soft }: Way, pen: Lettering, say: Walls['say'], others: readonly Quad[], texts: readonly Quad[], lines: readonly number[]): Seat | null {
  const lift = liftOf(pen);
  const full = DIM * pen.size;
  const free = (b: Box, list: readonly Quad[]): boolean => {
    const q: Quad = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
    return list.every((o) => apart(q, o));
  };
  const band = ({ v, a, b }: Spot): Box => [a, v - full * 0.1, b, v + full * 0.1];
  /** 줄이 방의 글을 지나는 데들. 줄의 끝이 가려지거나 반 넘게 끊기면 null */
  const broken = (spot: Spot): [number, number][] | null => {
    const out: [number, number][] = [];
    for (const [g, h] of others.flatMap((q) => (free(band(spot), [q]) ? [] : [[q.reduce((m, p) => Math.min(m, p[0]), Infinity), q.reduce((m, p) => Math.max(m, p[0]), -Infinity)] as [number, number]])).sort((x, y) => x[0] - y[0])) {
      const last = out[out.length - 1];
      if (last && g <= last[1]) last[1] = Math.max(last[1], h);
      else out.push([g, h]);
    }
    return out.every(([g, h]) => g > spot.a + full / 2 && h < spot.b - full / 2) && out.reduce((n, [g, h]) => n + h - g, 0) < (spot.b - spot.a) / 2 ? out : null;
  };
  // 다른 글을 지나지 않는 줄이 먼저고, 그런 자리가 없으면 방의 글에서 끊는다
  const clear = spots.filter((x) => free(band(x), texts));
  const open = clear.filter((x) => free(band(x), others));
  for (let size = full; size >= full * (pen.least ?? 0.5) - 1e-9; size *= 0.8)
    for (const cut of [false, true]) {
      let best: (Seat & { cost: number }) | null = null;
      let looked = 0;
      for (const spot of cut ? clear : open) {
        if (best && (spot.cost >= best.cost || looked >= 24)) break;
        const { v, a, b } = spot;
        const text = say([b - a])[0]!;
        const half = (pen.wide(text) * size) / 2 + size * 0.2;
        const room = (b - a) / 2 - half - size * 0.1;
        if (room < 0) continue;
        const gaps = cut ? broken(spot) : [];
        if (!gaps) continue;
        looked++;
        for (let i = 0; i < 9; i++) {
          // 가운데에서 좌우로 번갈아
          const s = (a + b) / 2 + (room / 4) * ((i + 1) >> 1) * (i % 2 ? 1 : -1);
          const cost = spot.cost + ((i + 1) >> 1) * 0.05;
          if (best && cost >= best.cost) break;
          const box: Box = [s - half, v + lift * 0.8, s + half, v + lift + size * 1.15];
          // 벽은 줄에서 글까지 사이에도 없어야 한다: 벽에 바짝 붙은 줄의 글이 벽 너머 옆방에 놓이지 않게
          if (touching(hard, [box[0], v + 1e-3, box[2], box[3]], 1) || touching(lines, box, 1) || !free(box, others) || !free(box, texts)) continue;
          const crowd = touching(soft, box, 8);
          if (!best || cost + crowd * 0.15 < best.cost) best = { spot, s, size, text, gaps, cost: cost + crowd * 0.15 };
          if (!room) break;
        }
      }
      if (best) return best;
    }
  return null;
}

/** 5 m 안에서 이어진 토막들끼리(떨어져 선 건물마다) */
function blocks(segs: readonly Seg[]): Seg[][] {
  const at = (v: number): number => Math.floor(v / 5);
  const bins = new Map<string, number[]>();
  const touched = segs.map(([p, q], i) => {
    const keys: [number, number][] = [];
    for (let x = at(Math.min(p[0], q[0])); x <= at(Math.max(p[0], q[0])); x++) for (let y = at(Math.min(p[1], q[1])); y <= at(Math.max(p[1], q[1])); y++) keys.push([x, y]);
    for (const [x, y] of keys) bins.get(`${x},${y}`)?.push(i) ?? bins.set(`${x},${y}`, [i]);
    return keys;
  });
  const seen = new Set<string>();
  const known = new Set<number>();
  return segs.flatMap((_, first): Seg[][] => {
    if (known.has(first)) return [];
    known.add(first);
    const own = [first];
    for (const i of own)
      for (const [x, y] of touched[i]!)
        for (const dx of [-1, 0, 1])
          for (const dy of [-1, 0, 1]) {
            const key = `${x + dx},${y + dy}`;
            if (seen.has(key)) continue;
            seen.add(key);
            for (const j of bins.get(key) ?? []) if (!known.has(j)) known.add(j), own.push(j);
          }
    return [own.map((i) => segs[i]!)];
  });
}

/** 층의 방들을 찾아 잰다 */
function* survey(plan: PlanCut, read: Walls, spaces: readonly Room[]): Paced<{ units: Unit[]; bare: number; vague: number; holes: Run[][]; stray: number }> {
  const lines = (): Seg[] => [...read.edges.map((e): Seg => [e.p, e.q]), ...read.fillers, ...read.gaps.flatMap((g) => g.sides)];
  const homeless = new Set(spaces);
  const units: Unit[] = [];
  const zones: Zone[] = [];
  let vague = 0;
  yield;
  const bands = yield* bandsOf(read);
  for (const segs of read.ground.size > 0.05 ? blocks(lines()) : [null]) vague += yield* surveyOne(plan, read, segs ? yield* Ground.of(segs, read.regions, true) : read.ground, homeless, units, zones, bands);
  yield;
  return { units, bare: homeless.size, vague, holes: holesIn(zones), stray: strays(bands, zones.flatMap((z) => z.sides.flatMap((s) => s.holes.map((h) => h.mid))), read.ground) };
}

/** 건물 하나의 방들을 units에, 그 벽면들을 zones에 더하고, 찾은 방 요소를 homeless에서 뺀다. 폭이나 깊이를 말할 수 없는 방의 수를 돌려준다 */
function* surveyOne(plan: PlanCut, read: Walls, ground: Ground, homeless: Set<Room>, units: Unit[], zones: Zone[], bands: Bands): Paced<number> {
  const { solid, metre } = read;
  const c = ground.size;
  const { of, cells } = yield* ground.inner(0.3);
  const area = c * c;
  yield;

  // 방 요소마다 어느 빈칸에 드는지: 가장 많이 겹치는 것
  const held = new Map<number, { room: Room; own: number[] }[]>();
  for (const room of [...homeless]) {
    yield;
    const by = new Map<number, number[]>();
    let all = 0;
    ground.within(room.region.map(metre), (i) => {
      all++;
      if (of[i]) by.get(of[i]!)?.push(i) ?? by.set(of[i]!, [i]);
    });
    const most = [...by].reduce<[number, number[]]>((m, x) => (x[1].length > m[1].length ? x : m), [0, []]);
    if (most[1].length < all * 0.3 || !most[0]) continue;
    homeless.delete(room);
    held.get(most[0])?.push({ room, own: most[1] }) ?? held.set(most[0], [{ room, own: most[1] }]);
  }

  // 벽면: 벽과, 벽에 붙여 따로 적은 마감
  const covers = (plan.fills ?? []).filter((e) => /^IfcCovering/.test(e.layer)).map((e) => ({ id: e.id, regions: e.regions.map((r) => r.map(metre)) }));
  const skins = covers.flatMap((e) => edgesOf(e.regions, e.id, 0, true));
  const faces = [...read.edges.filter((e) => e.wall), ...skins];
  const bareWalls = read.edges.filter((e) => e.wall);
  const flat = (list: readonly Edge[]): number[] => list.flatMap((e) => [...e.p, ...e.q]);
  const [faceBins, wallBins, solidBins] = [new Near(flat(faces)), new Near(flat(bareWalls)), new Near(flat([...read.edges, ...skins]))];
  const [swings, loose] = clutter(plan, read);
  const [swingBins, looseBins] = [new Near(swings), new Near(loose)];
  // 창과 문, 개구부의 틈의 두 옆선: 글이 문틀이나 옆방에 걸치지 않게
  const holeBins = new Near(read.gaps.flatMap((g) => g.sides).flatMap(([p, q]) => [...p, ...q]));
  const sillBins = new Near([...read.fillers, ...read.gaps.flatMap((g) => g.sides)].flatMap(([p, q]) => [...p, ...q]));

  const doorBins = new Near(bands.list.flatMap((b) => b.faces.flatMap((f) => [...f.p, ...f.q])));
  const measure = (list: readonly number[], own: (i: number) => boolean): { box: Box; ways: Way[] } => {
    const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const i of list) {
      const [x, y] = ground.middle(i);
      [box[0], box[1], box[2], box[3]] = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
    }
    const wide: Box = [box[0] - 0.3, box[1] - 0.3, box[2] + 0.3, box[3] + 0.3];
    const near = faceBins.at(wide).map((i) => faces[i / 4]!);
    /** 벽면의 점에서 n 쪽 바로 앞이 이 방인지 */
    const fronts = (x: number, y: number, n: Readonly<P2>, most = Infinity): boolean => [1.6 * c, 0.15, 0.3].some((d) => d < most && own(ground.cellAt(x + n[0] * d, y + n[1] * d)));
    // 벽이 향하는 쪽들(이 방에 드러난 길이가 긴 것부터)
    const turns: { u: P2; long: number }[] = [];
    for (const e of [...near].sort((x, y) => y.len - x.len)) {
      if (e.bent || e.len < 0.1) continue;
      // 방 여럿을 지나는 긴 벽은 이 방의 둘레만 본다
      const span = within([...e.p, ...e.q], 0, wide);
      if (!span) continue;
      const [from, to] = span;
      const spots = Math.min(64, Math.max(1, Math.ceil((e.len * (to - from)) / 0.2)));
      let seen = 0;
      for (let i = 0; i < spots; i++) {
        const f = from + ((to - from) * (i + 0.5)) / spots;
        if (fronts(e.p[0] + (e.q[0] - e.p[0]) * f, e.p[1] + (e.q[1] - e.p[1]) * f, e.n)) seen++;
      }
      if (!seen) continue;
      const long = (seen / spots) * e.len * (to - from);
      const same = turns.find((t) => Math.abs(cross(t.u, e.n)) <= TURN);
      if (same) same.long += long;
      else turns.push({ u: readable(e.n), long });
    }
    const ways: Way[] = [];
    for (const { u } of turns.sort((x, y) => y.long - x.long).slice(0, 4)) {
      if (ways.length === 2 || (ways[0] && Math.abs(cross(ways[0].u, u)) < 0.5)) continue;
      const up: P2 = [0 - u[1], u[0]];
      const found = spotsOf(list, near, holeBins.in(wide), u, up, fronts);
      if (!found) continue;
      const [hard, soft] = [[...solidBins.in(wide), ...sillBins.in(wide), ...swingBins.in(wide)], looseBins.in(wide)].map((l) => turned(l, u, up)) as [number[], number[]];
      const [stuck, doorways] = [turned(solidBins.in(wide), u, up), turned(doorBins.in(wide), u, up)];
      const door = turned(swingBins.in(wide), u, up);
      const spots = found.spots.flatMap(({ v, a, b }): Spot[] => {
        // 기둥이나 벽을 지나는 줄, 마주 보는 두 문을 지나 다른 방을 가로지르는 줄은 놓지 않는다
        if (touching(stuck, [a + LOOSE, v - 1e-3, b - LOOSE, v + 1e-3], 1) || touching(doorways, [a + LOOSE, v - 1e-3, b - LOOSE, v + 1e-3], 1)) return [];
        const f = (v - found.from) / (found.to - found.from);
        // 방의 글이 놓이는 가운데와 벽 바로 곁의 사이가 좋다. 벽에 바짝 붙거나 문 열림을 지나거나 다른 선에 포개지면 나쁘다
        const hug = Math.min(v - found.from, found.to - v) < DIM ? 0.3 : 0;
        let along = 0;
        for (let i = 0; i + 3 < soft.length; i += 4) if (Math.abs(soft[i + 1]! - v) < 0.05 && Math.abs(soft[i + 3]! - v) < 0.05 && Math.min(Math.max(soft[i]!, soft[i + 2]!), b) - Math.max(Math.min(soft[i]!, soft[i + 2]!), a) > 0.2) along++;
        return [{ v, a, b, cost: hug + Math.min(Math.abs(f - 0.25), Math.abs(f - 0.75) + 0.01) + 0.2 * Math.min(3, touching(door, [a, v - 1e-3, b, v + 1e-3], 3)) + 0.2 * Math.min(2, along) + 0.01 * touching(soft, [a, v - 1e-3, b, v + 1e-3], 10) }];
      });
      ways.push({ u, up, spots: spots.sort((x, y) => x.cost - y.cost), hard, soft });
    }
    return { box: wide, ways };
  };

  /** 한쪽의 폭: 그 폭인 줄들이 셋에 둘을 넘으면 그 줄들 */
  const spotsOf = (list: readonly number[], near: readonly Edge[], holes: readonly number[], u: P2, up: P2, fronts: (x: number, y: number, n: Readonly<P2>, most?: number) => boolean): { spots: { v: number; a: number; b: number }[]; from: number; to: number } | null => {
    let [from, to] = [Infinity, -Infinity];
    for (const i of list) {
      const v = dot(ground.middle(i), up);
      [from, to] = [Math.min(from, v), Math.max(to, v)];
    }
    [from, to] = [from - c / 2, to + c / 2];
    const n = Math.min(ROWS, Math.max(8, Math.ceil((to - from) / STEP)));
    const gap = (to - from) / n;
    const rows = Array.from({ length: n }, (_, r) => ({ v: from + (r + 0.5) * gap, lo: Infinity, hi: -Infinity, hits: [] as { t: number; e: Edge }[], spans: [] as [number, number][], lefts: [] as number[], rights: [] as number[], holes: [] as number[] }));
    for (const i of list) {
      const p = ground.middle(i);
      const row = rows[Math.min(n - 1, Math.floor((dot(p, up) - from) / gap))]!;
      const s = dot(p, u);
      [row.lo, row.hi] = [Math.min(row.lo, s), Math.max(row.hi, s)];
    }
    /** 토막 pq가 지나는 줄마다 그 자리 */
    const across = (p: P2, q: P2, visit: (row: (typeof rows)[number], t: number) => void): void => {
      const [v0, v1] = [dot(p, up), dot(q, up)];
      if (v0 === v1) return;
      const [first, last] = [(Math.min(v0, v1) - from) / gap - 0.5, (Math.max(v0, v1) - from) / gap - 0.5];
      for (let r = Math.max(0, Math.floor(first)); r <= Math.min(n - 1, Math.ceil(last)); r++) {
        const { v } = rows[r]!;
        if (v0 > v !== v1 > v) visit(rows[r]!, dot(p, u) + ((dot(q, u) - dot(p, u)) * (v - v0)) / (v1 - v0));
      }
    };
    for (const e of near) across(e.p, e.q, (row, t) => void row.hits.push({ t, e }));
    for (let i = 0; i + 3 < holes.length; i += 4) across([holes[i]!, holes[i + 1]!], [holes[i + 2]!, holes[i + 3]!], (row, t) => void row.holes.push(t));
    const square = (e: Edge): boolean => !e.bent && Math.abs(cross(e.n, u)) <= TURN;
    for (const { v, hits, spans, lefts, rights } of rows) {
      hits.sort((x, y) => x.t - y.t);
      // 앞이 이 방인 벽면들: 왼쪽 것(오른쪽을 봄)과 오른쪽 것
      const seen = hits.map(({ t, e }, i) => {
        const side = Math.sign(dot(e.n, u));
        const next = hits[i + side];
        const on = square(e) && fronts(u[0] * t + up[0] * v, u[1] * t + up[1] * v, e.n, next ? Math.abs(next.t - t) : Infinity);
        if (on) (side > 0 ? lefts : rights).push(t);
        return on ? side : 0;
      });
      for (let i = 0; i + 1 < hits.length; i++) if (seen[i]! > 0 && seen[i + 1]! < 0 && hits[i + 1]!.t - hits[i]!.t >= 0.1) spans.push([hits[i]!.t, hits[i + 1]!.t]);
    }
    const used = rows.filter((r) => r.lo <= r.hi);
    const like = ([a, b]: readonly [number, number], [x, y]: readonly [number, number]): boolean => Math.abs(a - x) <= LOOSE && Math.abs(b - y) <= LOOSE && Math.abs(b - a - y + x) <= LOOSE;
    /** 이 방에 보이는 벽면의 자리들(1 mm로 묶어) */
    const [lefts, rights] = [used.flatMap((r) => r.lefts), used.flatMap((r) => r.rights)].map((l) => [...new Map(l.map((t) => [Math.round(t * 1e3), t])).values()]) as [number[], number[]];
    /**
     * 벽면 a · b가 이 줄에서도 방의 양쪽인지. 마주 보는 두 벽면이 없는 줄(문 앞, 기둥 앞)이면 두 면 사이에 벽이 없고, 보이는 벽면이 있는 쪽은 그 면이고, 방이 거기까지 닿아야 한다(기둥이 막았으면 닿은 것).
     * 보이는 벽면이 없는 쪽은 방이 끝나는 데로 본다. 개구부의 틈이면 그 옆선이 벽면을 이은 것이다. 문 양옆이 서로 다른 벽이라 틈이 없으면 문까지의 깊이는 보되, 그 사이에 이 방의 다른 벽면이 있으면
     * 그 벽에 난 문이다: 얕은 샤프트가 있는 방에서 건너편의 문을 지나는 줄을 샤프트 앞의 폭으로 세지 않는다. 기둥에 막혀 끝난 줄도 그 면을 지났으면 그 폭이 아니다
     */
    const holds = (r: (typeof rows)[number], [a, b]: readonly [number, number]): boolean => {
      if (r.spans.length) return r.spans.length === 1 && like(r.spans[0]!, [a, b]);
      if (r.hits.some((h) => h.t > a + LOOSE && h.t < b - LOOSE)) return false;
      const blocked = (t: number): boolean => solid([u[0] * t + up[0] * r.v, u[1] * t + up[1] * r.v]);
      // side는 바깥쪽(왼쪽 -1, 오른쪽 1), past는 그 면을 지나 더 나간 길이
      const ends = (side: 1 | -1, at: number, end: number, own: readonly number[], all: readonly number[]): boolean => {
        const past = (t: number): number => (t - at) * side;
        if (own.length) return own.some((t) => Math.abs(past(t)) <= LOOSE);
        const hole = r.holes.filter((t) => Math.abs(t - end) <= 2 * c).sort((x, y) => Math.abs(x - end) - Math.abs(y - end))[0];
        if (hole !== undefined) return Math.abs(past(hole)) <= LOOSE;
        if (past(end) > c && (past(end) > 0.5 || blocked(end + 1.5 * c * side) || all.some((t) => past(t) > LOOSE && past(t) <= past(end) + c))) return false;
        return past(end) >= -0.5 || blocked(at - 2 * c * side);
      };
      return ends(-1, a, r.lo, r.lefts, lefts) && ends(1, b, r.hi, r.rights, rights);
    };
    const kinds: { span: [number, number]; n: number }[] = [];
    for (const { spans } of used) {
      if (spans.length !== 1) continue;
      const known = kinds.find((k) => Math.abs(k.span[0] - spans[0]![0]) < 1e-3 && Math.abs(k.span[1] - spans[0]![1]) < 1e-3);
      if (known) known.n++;
      else kinds.push({ span: spans[0]!, n: 1 });
    }
    let best: { span: [number, number]; n: number } | null = null;
    for (const { span } of kinds.sort((x, y) => y.n - x.n).slice(0, 8)) {
      const count = used.filter((r) => holds(r, span)).length;
      if (!best || count > best.n) best = { span, n: count };
    }
    if (!best || best.n <= used.length * MOST) return null;
    const { span } = best;
    return { spots: used.flatMap((r) => (r.spans.length === 1 && like(r.spans[0]!, span) ? [{ v: r.v, a: r.spans[0]![0], b: r.spans[0]![1] }] : [])), from, to };
  };

  const wides = new Shelf<{ from: P2; to: P2; wide: Wide }>();
  for (const wide of read.wides) for (const m of wide.moves) wides.add([...m.from, ...m.from], { ...m, wide });
  const [skinBins, all, clad] = [new Near(flat(skins)), [...read.edges, ...skins], solidAt(covers.flatMap((e) => e.regions))];
  const look = { walls: (b: Box) => wallBins.at(b).map((i) => bareWalls[i / 4]!), skins: (b: Box) => skinBins.at(b).map((i) => skins[i / 4]!), solids: (b: Box) => solidBins.at(b).map((i) => all[i / 4]!), solid: (p: P2) => solid(p) || clad(p), bands, wides };
  let vague = 0;
  /** 방 하나(트인 데서 이어진 방들이면 그 모두)의 벽면을 찾고, 폭과 깊이를 말할 수 없는 것은 벽마다의 길이로 적을 수 있는지 본다 */
  const add = function* (list: readonly number[], own: (i: number) => boolean, found: readonly Unit[]): Paced<void> {
    units.push(...found);
    const { sides, closed } = yield* sidesOf(ground, list, own, look);
    const zone: Zone = { sides, near: (b) => ({ walls: faceBins.in(b), solid: solidBins.in(b), sills: sillBins.in(b), swings: swingBins.in(b), loose: looseBins.in(b) }) };
    zones.push(zone);
    // 안벽의 문의 자리가 놓일, 그 벽 바로 앞을 비워 둔다
    for (const { t, n, w, holes } of sides) if (holes.length) for (const { u, up, spots } of found.flatMap((x) => x.ways)) if (Math.abs(cross(u, t)) <= TURN) {
      for (const s of spots) if (s.v * dot(up, n) - w < ROOMY) s.cost += 0.6;
      spots.sort((x, y) => x.cost - y.cost);
    }
    // 폭이나 깊이가 방의 전체가 아니면(크게 파낸 ㄷ자) 둘을 말했어도 벽마다의 길이를 함께 적는다
    const ends = sides.flatMap(({ t, n, w, a, b }) => [a, b].flatMap((s): P2[] => (s === null ? [] : [[t[0] * s + n[0] * w, t[1] * s + n[1] * w]])));
    const part = ({ u, spots: [s] }: Way): boolean => !!s && ends.some((p) => dot(p, u) < s.a - BEYOND || dot(p, u) > s.b + BEYOND);
    const short = found.filter((u) => u.ways.length < 2 || (found.length === 1 && u.ways.some(part)));
    // 벽마다의 길이가 있어야 하는데 귀를 모르면 센다
    if (closed && short.length) short[0]!.walls = lengthsOf(zone, found.flatMap((u) => u.ways.flatMap((w) => (w.spots[0] ? [{ u: w.u, a: w.spots[0].a, b: w.spots[0].b }] : []))));
    else vague += short.length;
  };
  let owners: Int32Array | undefined;
  for (const [n, list] of cells.entries()) {
    yield;
    if (!n) continue;
    const inside = held.get(n) ?? [];
    const own = (i: number): boolean => i >= 0 && of[i] === n;
    // 방 요소가 없는 빈칸은 넓이와 폭이 방만 할 때만(두 겹 벽의 사이, 배관의 틈은 방이 아니다)
    if (!inside.length && (list.length * area < LEAST || !list.some((i) => { const [x, y] = ground.middle(i); return [[HALF, 0], [-HALF, 0], [0, HALF], [0, -HALF]].every(([p, q]) => own(ground.cellAt(x + p!, y + q!))); }))) continue;
    const whole = measure(list, own);
    if (whole.ways.length === 2 || inside.length < 2) {
      yield* add(list, own, [{ ...whole, ...(inside.length === 1 ? { space: inside[0]!.room } : {}) }]);
      continue;
    }
    // 트인 데서 이어진 방들은 방 요소마다
    const by = (owners ??= new Int32Array(of.length));
    const [first, parts]: [number, Unit[]] = [units.length + 1, []];
    inside.forEach(({ own: mine }, i) => mine.forEach((at) => (by[at] = first + i)));
    for (const [i, { own: mine }] of inside.entries()) {
      yield;
      parts.push(measure(mine, (at) => at >= 0 && by[at] === first + i));
    }
    yield* add(list, own, parts);
  }
  return vague;
}

/** 글이 비킬 것들(m): 문 열림의 토막들과, 되도록 비킬 선들(너머 · 자른 가구와 기구 · 위쪽 · 설비 · 계단 화살표 · 격자) */
function clutter(plan: PlanCut, { metre }: Walls): [swings: number[], loose: number[]] {
  const [swings, loose]: [number[], number[]] = [[], []];
  const run = (out: number[], { points, closed }: PlanLine): void => {
    const p = metre(points);
    for (let i = 0; i + 3 < p.length; i += 2) out.push(p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!);
    if (closed) out.push(p[p.length - 2]!, p[p.length - 1]!, p[0]!, p[1]!);
  };
  for (const s of plan.swings ?? []) {
    for (const l of (s.marks ?? []).flat()) run(swings, l);
    for (const l of s.leaves) {
      const sweep = (((l.to - l.from + 360) % 360) * Math.PI) / 180;
      const arc = Array.from({ length: 13 }, (_, i) => (l.from * Math.PI) / 180 + (sweep * i) / 12).flatMap((a) => [l.hinge[0] + l.radius * Math.cos(a), l.hinge[1] + l.radius * Math.sin(a)]);
      run(swings, { points: [...l.hinge, ...l.tip], closed: false });
      run(swings, { points: arc, closed: false });
    }
  }
  const lists = [plan.beyond, plan.overhead, plan.climbs, plan.grids, plan.elements.filter((e) => !/^Ifc(Wall|Column|Covering|Door|Window|Space)/.test(e.layer)), plan.ceiling, plan.ceiling?.map((e) => ({ lines: e.under }))];
  for (const list of lists) for (const e of list ?? []) for (const l of e.lines) run(loose, l);
  return [swings, loose];
}
