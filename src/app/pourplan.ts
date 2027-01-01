/**
 * 콘크리트를 치는 구획(130차, 순수 — DOM 없음)의 평면: 함께 칠 부재들의 그림자의 둘레를 넣은 선들로 나눠 구획과 이음의 토막을 낸다. 부피와 이음의 넓이는 pourgauge.ts, 모으는 것은 pourjobs.ts.
 *
 * - 선은 둘레의 속에서만 산다: 개구부와 건물의 밖을 지나는 데는 이음이 아니다. 둘레의 변을 따라가는 선도 한쪽이 비어 이음이 아니다
 * - 선의 두 끝은 50 mm씩 더 늘여 본다: 반올림해 넣은 좌표가 부재의 끝에 조금 모자란 것이 구획을 막지 않게. 그보다 모자라 양옆이 한 구획으로 이어진 데는 가르지 못한 것(loose)이고 이음으로 세지 않는다
 * - 구획은 모든 선에서 같은 쪽에 있는 것들이다: 선을 두 끝에서 곧게 이어 본다. 그래서 떨어져 선 기둥들도 선의 양쪽으로 나뉘고, 한 선이 두 날개를 지나면 그 너머의 두 날개가 한 구획이다. 선이 만든 섬은 그 속이 구획이다
 *   이어 본 선에 걸쳤지만 정말로 잘리지는 않은 데(안마당에서 끝난 선의 맞은편 동)는 저 혼자 구획이다
 * - 결정(2027-01-02): 50 mm, 좌표가 0.1 mm 안이면 같은 점으로 보는 것은 스스로 정했다
 * - 일의 양: 선의 토막의 수 × 둘레의 토막의 수, 그리고 나눈 토막의 수
 */
import { inLoop, loopArea } from './beyond';
import { Cover, type Segs } from './planarea';
import { mergeNodes, type Paced } from './plancut';

export type P2 = readonly [number, number];
export interface PourCell {
  /** 떨어진 데마다의 고리들: 바깥 고리(반시계)와 그 속의 구멍들(시계) */
  parts: number[][][];
  area: number;
  /** 번호를 적을, 속의 한 점 */
  spot: P2;
}
/** 이음의 곧은 토막 하나: a에서 b로 갈 때 왼쪽과 오른쪽의 구획 */
export interface PourBit {
  a: P2;
  b: P2;
  left: number;
  right: number;
  line: number;
}
export interface PourPlan {
  cells: PourCell[];
  bits: PourBit[];
  /** 부재의 속에 있으나 양옆이 한 구획인 데 */
  loose: { line: number; a: P2; b: P2 }[];
  /** 아무것도 나누지 않은 선: 부재가 모두 한쪽에 있다 */
  out: number[];
}
const REACH = 0.05;
const TOL = 1e-4;
const SIDE = 3e-4;
/** 이보다 작은 구획은 그물의 반올림이다(m²) */
const LEAST = 1e-4;

interface Half {
  from: number;
  to: number;
  /** 선의 차례. 둘레의 변이면 −1 */
  line: number;
  twin: number;
}

/** 고리들의 속에서 가장자리에서 먼 점: 가로로 훑은 줄들에서 가장 넓은 사이의 가운데 */
export function spotIn(loops: readonly (readonly number[])[]): P2 {
  const ys = loops[0]!.filter((_, i) => i % 2);
  const [lo, hi] = [ys.reduce((m, v) => Math.min(m, v), Infinity), ys.reduce((m, v) => Math.max(m, v), -Infinity)];
  let best: { at: P2; wide: number } = { at: [loops[0]![0]!, loops[0]![1]!], wide: -1 };
  for (const f of [0.5, 0.42, 0.58, 0.3, 0.7, 0.15, 0.85]) {
    const y = lo + (hi - lo) * f;
    const xs = loops.flatMap((p) => p.flatMap((_, i) => {
      if (i % 2) return [];
      const [ax, ay, bx, by] = [p[i]!, p[i + 1]!, p[(i + 2) % p.length]!, p[(i + 3) % p.length]!];
      return ay > y !== by > y ? [ax + ((bx - ax) * (y - ay)) / (by - ay)] : [];
    })).sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1]! - xs[i]! > best.wide * 1.2) best = { at: [(xs[i]! + xs[i + 1]!) / 2, y], wide: xs[i + 1]! - xs[i]! };
  }
  return best.at;
}

/** 두 끝에서 곧게 이은 꺾은선의 어느 쪽인지(닫힌 선이면 속인지): 먼 기준점까지 선을 몇 번 건너는지의 짝홀 */
function sideOf(p: readonly P2[]): (at: P2) => boolean {
  const [a, z] = [p[0]!, p.at(-1)!];
  if (Math.hypot(a[0] - z[0], a[1] - z[1]) <= TOL && p.length > 3) return ([x, y]) => inLoop(p.slice(0, -1).flat(), x, y);
  const FAR = 1e6;
  const stretch = (from: P2, to: P2): P2 => ((l) => [to[0] + ((to[0] - from[0]) / l) * FAR, to[1] + ((to[1] - from[1]) / l) * FAR])(Math.hypot(to[0] - from[0], to[1] - from[1]) || 1);
  const all: P2[] = [stretch(p[1]!, a), ...p.slice(1, -1), stretch(p.at(-2)!, z)];
  // 이은 선과 먼 고리로 한쪽을 두른다: 첫 끝에서 끝까지 간 뒤 왼쪽으로 돌아온다
  const [s, e] = [all[0]!, all.at(-1)!];
  const mid: P2 = [(s[0] + e[0]) / 2, (s[1] + e[1]) / 2];
  const r = 4 * FAR;
  const [t0, t1] = [Math.atan2(e[1] - mid[1], e[0] - mid[0]), Math.atan2(s[1] - mid[1], s[0] - mid[0])];
  const turn = ((t1 - t0) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) || 2 * Math.PI;
  const ring = [...all.flat(), ...Array.from({ length: 33 }, (_, i) => ((w) => [mid[0] + r * Math.cos(w), mid[1] + r * Math.sin(w)])(t0 + (turn * i) / 32)).flat()];
  return ([x, y]) => inLoop(ring, x, y);
}

export function* planPours(outline: Segs, lines: readonly (readonly P2[])[]): Paced<PourPlan> {
  const cover = new Cover(outline);
  // ───────── 만나는 자리마다 나눈다 ─────────
  type Seg = { a: P2; b: P2; line: number; at: number[] };
  const rims: Seg[] = [];
  for (let i = 0; i + 3 < outline.length; i += 4) rims.push({ a: [outline[i]!, outline[i + 1]!], b: [outline[i + 2]!, outline[i + 3]!], line: -1, at: [0, 1] });
  const ways: Seg[] = lines.flatMap((p, line) => p.slice(1).flatMap((q, i): Seg[] => {
    const [a, b] = [p[i]!, q];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!(l > TOL)) return [];
    const [dx, dy] = [((b[0] - a[0]) / l) * REACH, ((b[1] - a[1]) / l) * REACH];
    return [{ a: i ? a : [a[0] - dx, a[1] - dy], b: i + 2 < p.length ? b : [b[0] + dx, b[1] + dy], line, at: [0, 1] }];
  }));
  const meet = (p: Seg, q: Seg): void => {
    const [ux, uy, vx, vy] = [p.b[0] - p.a[0], p.b[1] - p.a[1], q.b[0] - q.a[0], q.b[1] - q.a[1]];
    const [lu, lv] = [Math.hypot(ux, uy), Math.hypot(vx, vy)];
    if (Math.max(p.a[0], p.b[0]) < Math.min(q.a[0], q.b[0]) - TOL || Math.max(q.a[0], q.b[0]) < Math.min(p.a[0], p.b[0]) - TOL || Math.max(p.a[1], p.b[1]) < Math.min(q.a[1], q.b[1]) - TOL || Math.max(q.a[1], q.b[1]) < Math.min(p.a[1], p.b[1]) - TOL) return;
    // 한쪽의 끝이 다른 쪽에 닿은 것
    const touch = (s: Seg, l: number, dx: number, dy: number, [x, y]: P2): void => {
      const t = ((x - s.a[0]) * dx + (y - s.a[1]) * dy) / (l * l);
      if (t > 0 && t < 1 && Math.abs((x - s.a[0]) * dy - (y - s.a[1]) * dx) / l <= TOL) s.at.push(t);
    };
    for (const e of [q.a, q.b]) touch(p, lu, ux, uy, e);
    for (const e of [p.a, p.b]) touch(q, lv, vx, vy, e);
    const det = ux * vy - uy * vx;
    if (Math.abs(det) <= 1e-9 * lu * lv) return;
    const [wx, wy] = [q.a[0] - p.a[0], q.a[1] - p.a[1]];
    const [s, t] = [(wx * vy - wy * vx) / det, (wx * uy - wy * ux) / det];
    if (s > 0 && s < 1 && t > 0 && t < 1) (p.at.push(s), q.at.push(t));
  };
  for (const [i, w] of ways.entries()) {
    yield;
    for (const r of rims) meet(w, r);
    for (let j = i + 1; j < ways.length; j++) meet(w, ways[j]!);
  }
  const { xs, ys, node } = mergeNodes(TOL);
  const bitsOf = (s: Seg): [number, number][] => {
    const ts = s.at.sort((a, b) => a - b);
    const ids = ts.map((t) => (t === 0 ? node(...s.a) : t === 1 ? node(...s.b) : node(s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t)));
    return ids.slice(1).flatMap((n, i): [number, number][] => (n === ids[i] ? [] : [[ids[i]!, n]]));
  };
  const halves: Half[] = [];
  const known = new Set<string>();
  // 둘레를 먼저 넣어 그 점이 기준이 된다
  for (const r of rims) for (const [a, b] of bitsOf(r)) halves.push({ from: a, to: b, line: -1, twin: -1 });
  for (const h of halves) known.add(h.from < h.to ? `${h.from} ${h.to}` : `${h.to} ${h.from}`);
  for (const w of ways) {
    yield;
    for (const [a, b] of bitsOf(w)) {
      const key = a < b ? `${a} ${b}` : `${b} ${a}`;
      const [dx, dy] = [xs[b]! - xs[a]!, ys[b]! - ys[a]!];
      const l = Math.hypot(dx, dy);
      const [mx, my, nx, ny] = [(xs[a]! + xs[b]!) / 2, (ys[a]! + ys[b]!) / 2, ((0 - dy) / l) * SIDE, (dx / l) * SIDE];
      if (known.has(key) || !cover.has(mx + nx, my + ny) || !cover.has(mx - nx, my - ny)) continue;
      known.add(key);
      const n = halves.length;
      halves.push({ from: a, to: b, line: w.line, twin: n + 1 }, { from: b, to: a, line: w.line, twin: n });
    }
  }
  // ───────── 고리 ─────────
  const gone = new Uint8Array(halves.length);
  const face = new Int32Array(halves.length);
  let loops: { points: number[]; area: number; side: P2 }[] = [];
  let of: number[] = [];
  const trace = (): void => {
    const out = new Map<number, number[]>();
    halves.forEach((h, i) => gone[i] || (out.get(h.from)?.push(i) ?? out.set(h.from, [i])));
    const angle = (h: Half): number => Math.atan2(ys[h.to]! - ys[h.from]!, xs[h.to]! - xs[h.from]!);
    face.fill(-1);
    loops = [];
    for (let first = 0; first < halves.length; first++) {
      if (gone[first] || face[first]! >= 0) continue;
      const points: number[] = [];
      let wide = -1;
      let side: P2 = [0, 0];
      for (let i = first; face[i]! < 0; ) {
        face[i] = loops.length;
        const h = halves[i]!;
        points.push(xs[h.from]!, ys[h.from]!);
        const [dx, dy] = [xs[h.to]! - xs[h.from]!, ys[h.to]! - ys[h.from]!];
        const l = Math.hypot(dx, dy);
        if (l > wide) (wide = l), (side = [(xs[h.from]! + xs[h.to]!) / 2 - (dy / l) * SIDE, (ys[h.from]! + ys[h.to]!) / 2 + (dx / l) * SIDE]);
        // 되돌아가는 쪽에서 시계 방향으로 처음 만나는 것: 가장 왼쪽으로 꺾는다
        const back = Math.atan2(0 - dy, 0 - dx);
        let [best, least] = [-1, Infinity];
        for (const j of out.get(h.to) ?? []) {
          const turn = j === h.twin ? 2 * Math.PI : ((v) => (v < 1e-9 ? 2 * Math.PI - 1e-9 : v))((((back - angle(halves[j]!)) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI));
          if (turn < least) [best, least] = [j, turn];
        }
        if (best < 0) break;
        i = best;
      }
      loops.push({ points, area: loopArea(points), side });
    }
    // 구멍은 그것을 감싼 가장 작은 바깥 고리의 것
    const outer = loops.flatMap((l, i) => (l.area > 0 ? [i] : [])).sort((a, b) => loops[a]!.area - loops[b]!.area);
    of = loops.map((l, i) => (l.area > 0 ? i : (outer.find((o) => inLoop(loops[o]!.points, ...l.side)) ?? -1)));
  };
  const loose: PourPlan['loose'] = [];
  /** 늘여 본 끝이면 넣은 점으로 되돌린다 */
  const said = (line: number, k: number): P2 => {
    const p = lines[line]!;
    return [p[0]!, p.at(-1)!].find((e) => Math.hypot(e[0] - xs[k]!, e[1] - ys[k]!) <= REACH + TOL) ?? [xs[k]!, ys[k]!];
  };
  for (;;) {
    yield;
    trace();
    let more = false;
    halves.forEach((h, i) => {
      if (gone[i] || h.line < 0 || i > h.twin || of[face[i]!] !== of[face[h.twin]!]) return;
      gone[i] = gone[h.twin] = 1;
      more = true;
      loose.push({ line: h.line, a: said(h.line, h.from), b: said(h.line, h.to) });
    });
    if (!more) break;
  }
  // ───────── 구획 ─────────
  const seat = new Map<number, number>();
  /** 이어진 데마다 */
  const lots: { loops: number[][]; area: number; probes: P2[] }[] = [];
  loops.forEach((l, i) => l.area > LEAST && (seat.set(i, lots.length), lots.push({ loops: [l.points], area: l.area, probes: [] })));
  loops.forEach((l, i) => {
    const own = l.area < 0 ? lots[seat.get(of[i]!) ?? -1] : undefined;
    if (own && l.area < 0 - LEAST / 100) (own.loops.push(l.points), (own.area += l.area));
  });
  for (const c of lots) {
    // 변마다 속으로 조금 들어간 점에서 어느 쪽인지 본다
    for (const p of c.loops) for (let i = 0; i < p.length; i += 2) {
      const [ax, ay, bx, by] = [p[i]!, p[i + 1]!, p[(i + 2) % p.length]!, p[(i + 3) % p.length]!];
      const l = Math.hypot(bx - ax, by - ay);
      if (l > 4 * SIDE) c.probes.push([(ax + bx) / 2 - ((by - ay) / l) * 2 * SIDE, (ay + by) / 2 + ((bx - ax) / l) * 2 * SIDE]);
    }
    c.probes.push(spotIn(c.loops));
  }
  const cut = halves.flatMap((h, i) => {
    if (gone[i] || h.line < 0 || i > h.twin) return [];
    const [left, right] = [seat.get(of[face[i]!]!), seat.get(of[face[h.twin]!]!)];
    return left === undefined || right === undefined ? [] : [{ a: [xs[h.from]!, ys[h.from]!] as P2, b: [xs[h.to]!, ys[h.to]!] as P2, left, right, line: h.line }];
  });
  const torn = new Set(loose.map((l) => l.line));
  const live = new Set(cut.map((b) => b.line));
  /** 구획의 열쇠: 선마다 어느 쪽인지 */
  const keys = lots.map(() => '');
  const out: number[] = [];
  lines.forEach((p, line) => {
    // 조금도 가르지 못하고 부재 속에서 끝난 선은 다른 것도 나누지 않는다
    if (p.length < 2 || (torn.has(line) && !live.has(line))) return;
    const side = sideOf(p);
    const own = lots.map((c, i) => {
      const all = new Set(c.probes.map(side));
      if (all.size === 1) return [...all][0]! ? '+' : '-';
      // 이 선이 만든 이음에 닿은 데는 그 이음의 쪽이다
      const bit = cut.find((b) => b.line === line && (b.left === i || b.right === i));
      if (!bit) return `0${i}`;
      const k = bit.left === i ? 1 : -1;
      const l = Math.hypot(bit.b[0] - bit.a[0], bit.b[1] - bit.a[1]);
      return side([(bit.a[0] + bit.b[0]) / 2 - ((k * (bit.b[1] - bit.a[1])) / l) * 2 * SIDE, (bit.a[1] + bit.b[1]) / 2 + ((k * (bit.b[0] - bit.a[0])) / l) * 2 * SIDE]) ? '+' : '-';
    });
    if (new Set(own).size < 2) out.push(line);
    own.forEach((k, i) => (keys[i] += k));
  });
  const names = [...new Set(keys)];
  const cells = names.map((name): PourCell => {
    const own = lots.filter((_, i) => keys[i] === name).sort((a, b) => b.area - a.area);
    return { parts: own.map((c) => c.loops), area: own.reduce((s, c) => s + c.area, 0), spot: own[0]!.probes.at(-1)! };
  });
  const bits = cut.map((b): PourBit => ({ ...b, left: names.indexOf(keys[b.left]!), right: names.indexOf(keys[b.right]!) })).filter((b) => b.left !== b.right);
  // 늘여 본 끝이 남긴 짧은 토막은 말하지 않는다
  const long = new Map<number, number>();
  for (const l of loose) long.set(l.line, (long.get(l.line) ?? 0) + Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]));
  return { cells, bits, loose: loose.filter((l) => long.get(l.line)! > 2 * REACH + 0.01), out };
}
