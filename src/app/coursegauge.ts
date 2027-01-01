/**
 * 벽 하나를 앞에서 본 도형에 블록 · 스터드 · 보드를 놓는 셈(109차 벽 나눔도, 순수 — DOM 없음). 벽의 도형을 모으는 것은 coursejobs.ts, 넣은 값은 coursebook.ts. 판 하나를 자르는 셈은 천장판과 같다(tilegauge.ts trimmed).
 *
 * - 좌표는 벽을 따라 오른쪽으로 s, 위로 z(m)다. 도형은 개구부와, 벽을 끊는 기둥 · 보 · 바닥판을 뺀 것이다
 * - 블록: 맨 밑의 켜를 도형의 가장 낮은 데에서 시작해 높이 + 줄눈마다 한 켜씩 올린다(밑의 깔모르타르는 보지 않는다). 켜마다 시작하는 끝에서 길이 + 줄눈마다 한 장이고, 반 장 엇갈림은 한 켜 걸러 반 걸음, 삼분의 일은 켜마다 삼분의 일 걸음씩 옮긴다
 *   개구부의 위에는 인방의 높이만큼, 양쪽으로 물리는 길이까지 비운다. 맨 위의 켜는 남은 높이로 자른다
 * - 맞물림: 블록 벽끼리 만나는 자리는 켜마다 번갈아 한 벽의 것이다(own은 그 벽의 것인 켜의 짝수 · 홀수). 제 것이 아닌 켜에서는 상대의 면에서 줄눈만큼 떨어져 시작한다
 *   결정(2026-12-27): 반 장 엇갈림은 시작하는 끝의 귀가 이 벽의 것인 켜를 온 장으로 시작한다(그 귀가 홀수 켜의 것이면 짝을 바꾼다). 두께 + 줄눈이 반 걸음인 블록은 그래야 넘겨준 켜도 온 장으로 시작한다.
 *   켜의 자리를 아는 벽(fill — 110차)의 끝은 상대의 블록 켜까지다: 제 것인 켜는 그 먼 면까지, 아닌 켜는 가까운 면에서 줄눈만큼 떨어진 데까지이고, 그 밖으로 그린 미장의 자리에는 쌓지 않는다
 *   시작하는 끝에 귀가 없으면 맨 밑의 켜가 온 장으로 시작하고, 벽의 가운데에서 만나는 자리와 삼분의 일 · 통줄눈에서는 옮기지 않는다. 그래서 좁은 조각이 남을 수 있고, 그것은 세어 말한다
 * - 스터드: 벽의 두 끝과 개구부의 양옆과 만나는 벽의 자리에 세우고, 그 사이에는 시작하는 끝에서 간격마다 가운데가 오게 세운다. 이미 선 것과 겹치면 세우지 않되 사이가 스터드의 폭보다 더 벌어지면 그 곁에 붙여 세우고, 개구부의 옆선에 걸치면 개구부 쪽에 붙인다. 개구부의 위와 아래에는 같은 간격의 짧은 것이 선다
 *   길이는 위아래 러너의 두께를 뺀 것이고, 위가 기울었으면 긴 쪽이다(거기서 비스듬히 자른다). 러너는 세로가 아닌 모든 가를 따라간다
 * - 보드: 시작하는 끝의 밑에서 온 장으로 시작한다. 겹과 면이 하나 넘어갈 때마다 세로 이음을 스터드 간격의 배수로(반 장에 가장 가깝게) 옮기고 위에서부터 붙인다. 눕힌 보드는 줄마다도 옮긴다
 *   세로 이음마다 양쪽 보드가 5 mm 넘게 걸리는 스터드가 있는지 본다. 가로 이음의 뒤는 보지 않는다
 * - 일의 양: 장의 자리 수 × 그 켜에 걸친 토막의 수
 */
import type { BlockAsk, BoardAsk } from './coursebook';
import { outlineOf, segsOf, type Segs } from './planarea';
import type { Paced } from './plancut';
import { boxOf, type Box } from './shelf';
import { type Bit, cutsAt, trimmed } from './tilegauge';

/** 다른 벽과 만나는 자리: s의 구간과 그 벽이 선 높이, 이 벽의 것인 켜(짝수 0 · 홀수 1 · 모두 · 아무것도) */
export interface Zone {
  a: number;
  b: number;
  lo: number;
  hi: number;
  own: 0 | 1 | 'all' | 'none';
  /** 벽의 어느 끝인지(가운데면 mid) */
  at: 'left' | 'right' | 'mid';
  /** 구간이 상대의 블록 켜의 것이다(110차 — 없으면 상대의 두께 전체) */
  fill?: true;
}
export interface Face {
  /** 벽(속이 왼쪽) */
  segs: Segs;
  /** 개구부의 상자들 */
  holes: readonly Box[];
  zones: readonly Zone[];
  /** 만나는 자리를 더할 때 비워 둘 것(개구부와 끊는 것 — 속이 왼쪽) */
  stops: Segs;
}
/** 놓은 한 장 */
export interface Piece extends Bit {
  row: number;
}
export interface Laid {
  /** 온 장의 크기 */
  w: number;
  h: number;
  pieces: Piece[];
}
export interface Blocks extends Laid {
  /** 인방의 자리들 */
  lintels: Box[];
}
export type StudKind = 'end' | 'jamb' | 'meet' | 'field' | 'short';
export interface Stud {
  a: number;
  b: number;
  lo: number;
  hi: number;
  kind: StudKind;
}
export interface Frame {
  studs: Stud[];
  /** 러너의 길이: 위아래 가와 개구부의 위아래 */
  runner: number;
}
export interface Boards extends Laid {
  /** 스터드에 걸리지 않은 세로 이음(s와 높이) */
  loose: [s: number, lo: number, hi: number][];
}

const SNAP = 5e-4;
const rect = ([a, b, c, d]: Box): Segs => segsOf([a, b, c, b, c, d, a, d]);
const low = (l: readonly number[]): number => l.reduce((m, v) => Math.min(m, v), Infinity);
const high = (l: readonly number[]): number => l.reduce((m, v) => Math.max(m, v), -Infinity);

/** 만나는 자리를 켜의 짝(turn)에 맞춰 더하고 뺀 도형. joint는 상대의 면에서 띄우는 거리 */
function* joined({ segs, zones, stops }: Face, turn: 0 | 1, joint: number, lintels: readonly Box[] = []): Paced<Segs | null> {
  const mine = (z: Zone): boolean => z.own === 'all' || z.own === turn;
  // 더하는 데의 위는 이 벽의 안쪽에서 이어 온 줄이다: 상대가 더 높아도 거기까지 쌓지 않는다
  const top = (s: number): number | undefined => uprights(segs, s).at(-1)?.[1];
  const [x0, , x1] = segs.length ? boxOf(segs) : [0, 0, 0, 0];
  const add = zones.flatMap((z) => {
    const own = mine(z);
    if (!own && (!z.fill || z.at === 'mid')) return [];
    // 상대의 켜가 이 벽의 끝보다 멀면(상대의 미장 앞에서 멈춰 그린 벽) 벽의 끝에서부터 잇는다
    const near = z.at === 'left' ? Math.max(z.b, x0) : z.at === 'right' ? Math.min(z.a, x1) : 0;
    const [a, b] = z.at === 'left' ? [own ? z.a : z.b, z.fill ? near : z.b] : z.at === 'right' ? [z.fill ? near : z.a, own ? z.b : z.a] : [z.a, z.b];
    if (b - a < 1e-6) return [];
    const [p, q] = z.at === 'left' ? [b + 1e-3, b + 0.051] : z.at === 'right' ? [a - 0.051, a - 1e-3] : [a - 1e-3, b + 1e-3];
    const [t, u] = [top(p), top(q)];
    if (t === undefined || u === undefined) return [];
    const slope = (u - t) / (q - p);
    const [l, r] = [a, b].map((s) => Math.min(z.hi, Math.abs(slope) < 3 ? t + slope * (s - p) : Math.min(t, u))) as [number, number];
    return Math.min(l, r) > z.lo + SNAP ? segsOf([a, z.lo, b, z.lo, b, r, a, l]) : [];
  });
  // 끝의 자리는 벽의 밖까지 뺀다. 좌표가 크면 거칠게 셈하므로(planarea.ts) 벽에서 1 m까지만
  const out = (z: Zone): Segs => {
    if (mine(z)) return !z.fill || z.at === 'mid' ? [] : z.at === 'left' ? (z.a > x0 + 1e-6 ? rect([x0 - 1, z.lo, z.a, z.hi]) : []) : z.b < x1 - 1e-6 ? rect([z.b, z.lo, x1 + 1, z.hi]) : [];
    return rect([z.at === 'left' ? Math.min(x0, z.a) - 1 : z.a - joint, z.lo, z.at === 'right' ? Math.max(x1, z.b) + 1 : z.b + joint, z.hi]);
  };
  const gone = [...zones.flatMap(out), ...lintels.flatMap(rect)];
  if (!add.length && !gone.length) return segs;
  return yield* outlineOf([segs, add, stops, gone], (has) => (has(0) || (has(1) && !has(2))) && !has(3));
}

/** 자리들에 놓는다. rows는 켜마다의 [밑, 위, 자리의 왼쪽들] */
function* placed(segs: Segs, w: number, rows: Iterable<{ row: number; y: number; h: number; xs: readonly number[] }>): Paced<Piece[] | null> {
  const out: Piece[] = [];
  for (const { row, y, h, xs } of rows) {
    yield;
    /** 이 켜에 걸친 토막들. 오른쪽의 것까지 들어야 속인지 안다 */
    const band: Segs = [];
    for (let i = 0; i + 3 < segs.length; i += 4) if (Math.min(segs[i + 1]!, segs[i + 3]!) <= y + h && Math.max(segs[i + 1]!, segs[i + 3]!) >= y) band.push(segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!);
    if (!band.length) continue;
    const walls = Array.from({ length: band.length / 4 }, (_, k) => k * 4);
    for (const x of xs) {
      const c: Box = [x, y, x + w, y + h];
      if (!walls.some((k) => cutsAt(band, k, c))) {
        if (windAt(band, x + w / 2, y + h / 2) > 0) out.push({ row, loops: [[c[0], c[1], c[2], c[1], c[2], c[3], c[0], c[3]]], box: c, area: w * h, whole: true });
        continue;
      }
      const got = yield* trimmed(band, c);
      if (!got) return null;
      // 천장판과 달리 속에 난 구멍도 자르는 것이다: 창이 온 장의 속에 들기도 한다
      for (const b of got) out.push({ row, ...b, whole: b.whole && b.loops.length === 1 });
    }
  }
  return out;
}
/** 점의 감은 수(planarea.ts Cover와 같다 — 켜마다의 적은 토막에) */
function windAt(s: Segs, x: number, y: number): number {
  let n = 0;
  for (let i = 0; i + 3 < s.length; i += 4) {
    const [y0, y1] = [s[i + 1]!, s[i + 3]!];
    if (y0 <= y === y1 <= y) continue;
    if (s[i]! + ((s[i + 2]! - s[i]!) * (y - y0)) / (y1 - y0) > x) n += y1 > y0 ? 1 : -1;
  }
  return n;
}
/** 시작하는 자리(from)에서 pitch마다 놓은 자리의 왼쪽들. off는 첫 온 장을 안쪽으로 민 거리. 벽(x0 ~ x1)에 걸치는 것을 모두 준다: 시작하는 자리보다 바깥에 선 데가 있으면 거기까지 */
export function lefts([x0, x1]: readonly [number, number], w: number, pitch: number, off: number, right: boolean, from = right ? x1 : x0): number[] {
  const out: number[] = [];
  // 시작하는 끝에서 안쪽으로 잰 벽의 두 끝
  const [near, far] = right ? [from - x1, from - x0] : [x0 - from, x1 - from];
  for (let i = Math.floor((near - off - w + SNAP) / pitch) + 1; ; i++) {
    const at = off + i * pitch;
    if (at >= far - SNAP) break;
    if (at + w > near + SNAP) out.push(right ? from - at - w : from + at);
  }
  return out;
}
/** 블록을 놓는 켜들: 맨 밑의 높이와 놓는 끝, 켜마다의 첫 온 장을 안쪽으로 민 거리(off는 벽 전체를 더 민 거리 — 110차) */
export function coursesIn({ segs, zones }: Pick<Face, 'segs' | 'zones'>, { w, h, joint, bond }: BlockAsk, right: boolean, off = 0): { all: Box; from: number; pitch: number; rise: number; shift: (row: number) => number } {
  const all = boxOf([...segs, ...zones.flatMap((z) => (z.own === 'none' ? [] : [z.a, z.lo, z.b, z.hi]))]);
  const [pitch, rise] = [w + joint, h + joint];
  const parts = bond === 'half' ? 2 : bond === 'third' ? 3 : 1;
  // 시작하는 끝의 귀(높이가 다른 벽 둘과 만나면 긴 쪽)가 홀수 켜의 것이면 홀수 켜가 온 장으로 시작한다
  const corner = zones.filter((z) => z.at === (right ? 'right' : 'left') && typeof z.own === 'number').sort((p, q) => q.hi - q.lo - (p.hi - p.lo))[0];
  const first = bond === 'half' && corner?.own === 1 ? 1 : 0;
  // 켜의 자리를 아는 귀면 상대의 블록 켜의 먼 면에서 시작한다(그 밖은 미장이다)
  const from = corner?.fill ? (right ? corner.b : corner.a) : right ? all[2] : all[0];
  return { all, from, pitch, rise, shift: (row) => (off + (((row + first) % parts) * pitch) / parts) % pitch };
}

/** 켜의 짝마다의 도형(짝수 · 홀수)과 인방. 셈하지 못하면 null */
export function* bedsOf(face: Face, ask: BlockAsk): Paced<{ beds: [Segs, Segs]; lintels: Box[] } | null> {
  const { joint, lintel, bear } = ask;
  const [x0, , x1, y1] = coursesIn(face, ask, false).all;
  const lintels = lintel ? face.holes.flatMap((o): Box[] => (o[3] < y1 - SNAP ? [[Math.max(x0, o[0] - bear), o[3], Math.min(x1, o[2] + bear), Math.min(y1, o[3] + lintel)]] : [])) : [];
  const even = yield* joined(face, 0, joint, lintels);
  const odd = face.zones.some((z) => typeof z.own === 'number') ? yield* joined(face, 1, joint, lintels) : even;
  return even && odd && { beds: [even, odd], lintels };
}
/** 블록을 놓는다. off는 첫 온 장을 시작하는 끝에서 더 민 거리(110차), made는 이미 셈한 도형. 셈하지 못하면 null */
export function* blocksOn(face: Face, ask: BlockAsk, right: boolean, off = 0, made?: { beds: [Segs, Segs]; lintels: Box[] }): Paced<Blocks | null> {
  const got = made ?? (yield* bedsOf(face, ask));
  if (!got) return null;
  const { beds, lintels } = got;
  const { w, h } = ask;
  const { all: [x0, y0, x1, y1], from, pitch, rise, shift } = coursesIn(face, ask, right, off);
  const pieces: Piece[] = [];
  for (const [turn, segs] of beds.entries()) {
    const rows = function* (): Generator<{ row: number; y: number; h: number; xs: number[] }> {
      for (let k = turn; y0 + k * rise < y1 - SNAP; k += 2) yield { row: k, y: y0 + k * rise, h, xs: lefts([x0, x1], w, pitch, shift(k), right, from) };
    };
    const got = yield* placed(segs, w, rows());
    if (!got) return null;
    pieces.push(...got);
  }
  return { w, h, pieces: pieces.sort((a, b) => a.row - b.row || a.box[0] - b.box[0] || a.box[1] - b.box[1]), lintels };
}

/** 세로줄 s에서 벽이 있는 구간들(아래부터) */
export function uprights(segs: Segs, s: number): [number, number][] {
  const at: [z: number, turn: number][] = [];
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const [p, q] = [segs[i]!, segs[i + 2]!];
    if (p > s !== q > s) at.push([segs[i + 1]! + ((segs[i + 3]! - segs[i + 1]!) * (s - p)) / (q - p), q > p ? 1 : -1]);
  }
  at.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const out: [number, number][] = [];
  let [n, from] = [0, 0];
  for (const [z, turn] of at) {
    if (n === 0) from = z;
    n += turn;
    if (n === 0 && z - from > SNAP) out.push([from, z]);
  }
  return out;
}
/** 벽이 있는 s의 구간들 */
function runsOf(segs: Segs): [number, number][] {
  const list: [number, number][] = [];
  for (let i = 0; i + 3 < segs.length; i += 4) if (Math.abs(segs[i]! - segs[i + 2]!) > 1e-9) list.push([Math.min(segs[i]!, segs[i + 2]!), Math.max(segs[i]!, segs[i + 2]!)]);
  list.sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [a, b] of list) ((last) => (last && a <= last[1] + 1e-6 ? (last[1] = Math.max(last[1], b)) : out.push([a, b])))(out.at(-1));
  return out;
}

/** 스터드와 러너를 놓는다. segs는 만나는 자리까지 맞춘 도형, off는 보드의 첫 온 장을 민 거리(110차): 간격도 거기서 센다 */
export function framesOn(segs: Segs, { holes, zones }: Pick<Face, 'holes' | 'zones'>, { gap, stud: w, plate }: Pick<BoardAsk, 'gap' | 'stud' | 'plate'>, right: boolean, off = 0): Frame {
  const studs: Stud[] = [];
  const runs = runsOf(segs);
  if (!runs.length) return { studs, runner: 0 };
  /** 자리 하나를 높이마다. 가에서 기울면 긴 쪽까지 */
  const stand = (at: number, kind: StudKind, last = false): void => {
    // 간격의 것이 개구부의 옆선에 걸치면 개구부 쪽으로 붙인다: 그 위와 아래의 짧은 것이 빠지면 간격보다 벌어진다
    const edge = kind === 'field' ? holes.find((o) => o[0] < at + w - 1e-6 && o[2] > at + 1e-6 && (o[0] > at + 1e-6 || o[2] < at + w - 1e-6) && o[2] - o[0] >= w) : undefined;
    const a = !edge ? at : edge[0] > at ? edge[0] : edge[2] - w;
    const b = a + w;
    if (studs.some((o) => o.a < b - 1e-6 && o.b > a + 1e-6)) return;
    // 개구부의 옆선에 걸친 자리에는 온 길이로 설 수 없다(개구부와 벽의 끝이나 이웃한 개구부의 사이가 스터드보다 좁은 데). 그 개구부의 위와 아래에는 선다(130차: 그것까지 빠뜨려 벽의 끝에 스터드가 없었다)
    const across = holes.filter((o) => o[0] < b - 1e-6 && o[2] > a + 1e-6 && (o[0] > a + 1e-6 || o[2] < b - 1e-6));
    // 온 길이로 서는 것들이 먼저다
    if (across.length && !last) return void tight.push([at, kind]);
    const run = runs.find(([p, q]) => a >= p - 1e-6 && b <= q + 1e-6);
    if (!run) return;
    const [mid, ...sides] = [(a + b) / 2, a + 1e-6, b - 1e-6].map((s) => uprights(segs, s)) as [[number, number][], [number, number][], [number, number][]];
    const spans = across.reduce<[number, number][]>((l, o) => l.flatMap(([p, q]): [number, number][] => [[p, Math.min(q, o[1])], [Math.max(p, o[3]), q]]).filter(([p, q]) => q - p > SNAP), mid);
    for (const [lo, hi] of spans) {
      const near = sides.flatMap((l) => l.filter(([p, q]) => p < hi && q > lo));
      const [floor, ceil] = [across.some((o) => Math.abs(o[3] - lo) < 1e-6), across.some((o) => Math.abs(o[1] - hi) < 1e-6)];
      const [bottom, top] = [floor ? lo : low([lo, ...near.map((s) => s[0]).filter((v) => lo - v < 2 * w)]), ceil ? hi : high([hi, ...near.map((s) => s[1]).filter((v) => v - hi < 2 * w)])];
      // 개구부의 위나 아래에만 선 것은 짧은 것이다
      const cut = across.length > 0 || (kind === 'field' && holes.some((o) => o[0] < a + 1e-6 && o[2] > b - 1e-6 && (Math.abs(o[3] - lo) < 0.01 || Math.abs(o[1] - hi) < 0.01)));
      if (top - bottom - 2 * plate > 1e-3) studs.push({ a, b, lo: bottom + plate, hi: top - plate, kind: cut ? 'short' : kind });
    }
  };
  /** 개구부의 옆선에 걸친 자리들: 온 길이로 서는 것들 다음에 그 위와 아래만 */
  const tight: [at: number, kind: StudKind][] = [];
  const rest = (): void => tight.splice(0).forEach(([at, kind]) => stand(at, kind, true));
  for (const [p, q] of runs) stand(p, 'end'), stand(q - w, 'end');
  for (const o of holes) stand(o[0] - w, 'jamb'), stand(o[2], 'jamb');
  for (const z of zones) if (z.own === 'all') stand(z.at === 'left' ? z.b : z.at === 'right' ? z.a - w : (z.a + z.b - w) / 2, 'meet');
  rest();
  const [x0, x1] = [runs[0]![0], runs.at(-1)![1]];
  const lead = off % gap < SNAP || gap - (off % gap) < SNAP ? 0 : off % gap;
  const grid = Array.from({ length: Math.max(0, Math.ceil((x1 - x0 - lead) / gap) - (lead ? 0 : 1)) }, (_, k) => ((at) => (right ? x1 - at : x0 + at))(lead + (lead ? k : k + 1) * gap));
  for (const c of grid) stand(c - w / 2, 'field');
  rest();
  // 양쪽에서 다 겹쳐 빠지면 사이가 스터드 하나의 폭보다 더 벌어진다: 겹친 것의 곁에 붙여 세운다
  const mid = (s: Stud): number => (s.a + s.b) / 2;
  for (const c of grid) {
    const own = studs.filter((s) => uprights(segs, c).some(([lo, hi]) => s.lo < hi && s.hi > lo));
    const hit = own.find((s) => s.a < c + w / 2 - 1e-6 && s.b > c - w / 2 + 1e-6);
    if (!hit || Math.abs(mid(hit) - c) < 1e-6) continue;
    const [left, next] = [high(own.map(mid).filter((v) => v <= c)), low(own.map(mid).filter((v) => v > c))];
    if (next - left > gap + w + 1e-6) stand(c < mid(hit) ? hit.a - w : hit.b, 'field', true);
  }
  let runner = 0;
  for (let i = 0; i + 3 < segs.length; i += 4) ((dx, dz) => Math.abs(dz) <= 2 * Math.abs(dx) && (runner += Math.hypot(dx, dz)))(segs[i + 2]! - segs[i]!, segs[i + 3]! - segs[i + 1]!);
  return { studs: studs.sort((a, b) => a.a - b.a || a.lo - b.lo), runner };
}

/** 세로 이음을 옮길 거리: 스터드 간격의 배수 가운데 반 장에 가장 가까운 것. 없으면 0 */
export function shiftOf(long: number, gap: number): number {
  let best = 0;
  for (let m = 1; m * gap < long - SNAP; m++) if (!best || Math.abs(m * gap - long / 2) < Math.abs(best - long / 2) - 1e-9) best = m * gap;
  return best;
}
/** 보드 한 겹을 놓는 줄들: 밑의 높이와, 첫 온 장을 안쪽으로 민 거리 */
export function rowsIn([, y0, , y1]: Box, { w, h, lie, gap }: Pick<BoardAsk, 'w' | 'h' | 'lie' | 'gap'>, nth: number, off = 0): { w: number; h: number; rows: { row: number; y: number; shift: number }[] } {
  const [bw, bh] = lie ? [h, w] : [w, h];
  const by = shiftOf(bw, gap);
  const odd = nth % 2;
  // 홀수째 겹은 위에서부터: 가로 이음이 앞 겹과 겹치지 않게
  const from = odd ? y1 - Math.ceil((y1 - y0) / bh - SNAP) * bh : y0;
  const rows: { row: number; y: number; shift: number }[] = [];
  for (let k = 0; from + k * bh < y1 - SNAP; k++) rows.push({ row: k, y: from + k * bh, shift: (off + ((odd + (lie ? k % 2 : 0)) % 2 ? by : 0)) % bw });
  return { w: bw, h: bh, rows };
}
/** 보드 한 겹. nth는 면과 겹의 차례를 더한 것(홀수면 이음을 옮긴다). off는 첫 온 장을 더 민 거리, within은 벽 전체의 상자(천장까지만 붙이는 면에서 시작하는 끝을 벽의 것으로 — 110차) */
export function* boardsOn(segs: Segs, ask: Pick<BoardAsk, 'w' | 'h' | 'lie' | 'gap'>, studs: readonly Stud[], nth: number, right: boolean, off = 0, within: Box = boxOf(segs)): Paced<Boards | null> {
  const [x0, , x1] = within;
  const box = boxOf(segs);
  const { w: bw, h: bh, rows: list } = rowsIn(box, ask, nth, off);
  const rows = list.map(({ row, y, shift }) => ({ row, y, h: bh, xs: lefts([x0, x1], bw, bw, shift, right) }));
  const pieces = yield* placed(segs, bw, rows);
  if (!pieces) return null;
  const loose: Boards['loose'] = [];
  for (const { y, h: tall, xs } of rows)
    for (const x of xs) {
      if (x <= x0 + 1e-3 || x >= x1 - 1e-3) continue;
      const [left, here] = [uprights(segs, x - 1e-3), uprights(segs, x + 1e-3)];
      for (const [p, q] of left)
        for (const [r, s] of here) {
          const [lo, hi] = [Math.max(p, r, y), Math.min(q, s, y + tall)];
          // 양옆에 다 보드가 있는 데만 이음이다
          if (hi - lo > 0.02 && !studs.some((o) => o.a + 0.005 <= x && o.b - 0.005 >= x && o.lo < (lo + hi) / 2 && o.hi > (lo + hi) / 2)) loose.push([x, lo, hi]);
        }
    }
  return { w: bw, h: bh, pieces, loose };
}
/** 만나는 자리까지 맞춘 보드 벽의 도형 */
export const boardFace = (face: Face): Paced<Segs | null> => joined(face, 0, 0);

/**
 * 자른 조각들을 온 장에서 잘라 낼 때 드는 온 장의 수: 폭이 큰 것부터, 들어가는 띠와 장에 앞에서부터 채운다(길이로 띠를 가르고 띠에서 높이로 자른다). 조각을 돌리지 않고 톱날의 폭은 보지 않는다.
 * 앞에서부터 채운 것이라 가장 적은 수는 아닐 수 있다. 일의 양: 조각의 수 × 연 장의 수
 */
export function packed(pieces: readonly { w: number; h: number }[], w: number, h: number): number {
  const strips: { w: number; left: number }[] = [];
  const sheets: number[] = [];
  for (const p of [...pieces].sort((a, b) => b.w - a.w || b.h - a.h)) {
    const fit = strips.filter((s) => s.w >= p.w - SNAP && s.left >= p.h - SNAP).sort((a, b) => a.w - b.w || a.left - b.left)[0];
    if (fit) {
      fit.left -= p.h;
      continue;
    }
    let at = sheets.findIndex((left) => left >= p.w - SNAP);
    if (at < 0) at = sheets.push(w) - 1;
    sheets[at]! -= p.w;
    strips.push({ w: p.w, left: h - p.h });
  }
  return sheets.length;
}
