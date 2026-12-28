/**
 * 좁은 조각이 남지 않는 시작 자리 찾기(110차 벽 나눔도, 순수 — DOM 없음). 놓는 셈은 coursegauge.ts, 벽을 모으는 것은 coursejobs.ts.
 *
 * - 끝에서 온 장으로 시작했을 때 넣은 폭보다 좁은 조각이 있는 벽만 옮긴다: 온 장으로 시작해 되는 벽은 그대로 두는 것이 놓기 쉽다. 옮겨도 좁은 조각의 수가 줄지 않으면 옮기지 않는다
 * - 두 끝에서 첫 온 장을 한 걸음(1 mm, 피트 파일은 1/16인치)씩 한 장의 길이까지 모두 밀어 보고, 좁은 조각이 가장 적은 것, 그 가운데 자른 장이 가장 적은 것, 그 가운데 가장 적게 민 것, 그 가운데 고른 끝의 것을 쓴다. 끝에 첫 장 없이 줄눈만 남는 자리는 쓰지 않는다. 귀를 상대에게 넘겨준 켜의 끝은 상대의 면에서 줄눈만큼 떨어진 데다(lead, 119차: 거기에 또 줄눈만 남으면 두 줄눈이 이어져 2 cm로 벌어진다)
 * - 자리마다 실제로 자르지 않고 센다: 켜에 걸친 도형을 세로줄로 나눈 띠를 한 번 만들어 두고, 자리마다 장에 든 띠들을 이어 조각의 상자만 본다. 꼴이 같은 켜는 한 번만 센다. 세는 규칙(1 mm보다 좁은 것은 조각이 아니고, 모서리에서 1 mm 안은 모서리다)은 tilegauge.ts trimmed와 같다
 * - 일의 양: 걸음의 수 × 꼴이 다른 켜의 수 × 그 켜에 걸친 장의 수 × 장에 든 띠의 수
 */
import type { Segs } from './planarea';
import type { Paced } from './plancut';

const [SNAP, SLIP] = [5e-4, 1e-3];
/** 놓을 켜 하나: 도형과 밑의 높이, 시작하는 끝에서 첫 온 장까지 */
export interface Bed {
  segs: Segs;
  y: number;
  shift: number;
  /** 귀를 넘겨준 켜면 시작하는 자리에서 이 켜의 끝까지(119차) */
  lead?: number;
}
/** 놓는 법: 한 장의 크기와 걸음, 시작하는 자리와 끝 */
export interface Grid {
  w: number;
  h: number;
  pitch: number;
  from: number;
  right: boolean;
}
/** 켜의 띠 하나(s의 구간)와 그 속의 구간들: 왼쪽 끝과 오른쪽 끝에서의 [밑, 위] */
interface Strip {
  a: number;
  b: number;
  spans: (readonly [lo0: number, hi0: number, lo1: number, hi1: number])[];
}
interface Row {
  strips: Strip[];
  shift: number;
  lead: number;
  times: number;
}

/** 켜 하나의 띠들. s는 시작하는 끝에서 안쪽으로 잰다 */
function stripsIn(segs: Segs, y: number, { h, from, right }: Grid): Strip[] {
  const at = (s: number): number => (right ? from - s : s - from);
  const cuts: number[] = [];
  const near: [s0: number, z0: number, s1: number, z1: number, turn: number][] = [];
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const [z0, z1] = [segs[i + 1]! - y, segs[i + 3]! - y];
    const [s0, s1] = [at(segs[i]!), at(segs[i + 2]!)];
    // 띠의 속을 아는 데는 위아래의 줄이 다 든다. 나누는 자리는 켜에 든 것만
    if (Math.abs(s0 - s1) > 1e-9) near.push(s0 < s1 ? [s0, z0, s1, z1, 1] : [s1, z1, s0, z0, -1]);
    const cross = (z: number): void => void ((z0 < z !== z1 < z) && cuts.push(s0 + ((s1 - s0) * (z - z0)) / (z1 - z0)));
    for (const [s, z] of [[s0, z0], [s1, z1]] as const) if (z > -1e-9 && z < h + 1e-9) cuts.push(s);
    cross(0);
    cross(h);
  }
  cuts.sort((p, q) => p - q);
  const out: Strip[] = [];
  let a = NaN;
  for (const b of cuts) {
    if (!(b - a > 1e-7)) {
      if (Number.isNaN(a)) a = b;
      continue;
    }
    const mid = (a + b) / 2;
    const lines = near.filter((l) => l[0] <= mid && l[2] > mid).map((l) => ((z) => ({ z0: z(a), z1: z(b), mid: z(mid), turn: l[4] }))((s: number) => l[1] + ((l[3] - l[1]) * (s - l[0])) / (l[2] - l[0]))).sort((p, q) => p.mid - q.mid || q.turn - p.turn);
    const spans: Strip['spans'] = [];
    let n = 0;
    let low = lines[0];
    const clip = (v: number): number => Math.min(h, Math.max(0, v));
    for (const l of lines) {
      if (n === 0) low = l;
      n += l.turn;
      if (n !== 0) continue;
      const span = [clip(low!.z0), clip(l.z0), clip(low!.z1), clip(l.z1)] as const;
      if (Math.max(span[1] - span[0], span[3] - span[2]) > 1e-7) spans.push(span);
    }
    if (spans.length) out.push({ a, b, spans });
    a = b;
  }
  return out;
}

/** 자리 [l, r]에 남은 조각들을 센다: 자른 장의 수와 좁은 것의 수를 times만큼 더한다. from은 거기 걸친 첫 띠 */
function countAt(strips: readonly Strip[], from: number, l: number, r: number, h: number, least: number, times: number, sum: [cut: number, slim: number]): void {
  interface Bit { a: number; b: number; lo: number; hi: number; area: number; full: boolean; /** 오른쪽 끝에서의 [밑, 위] */ tail: readonly [number, number]; up: Bit | null }
  const root = (x: Bit): Bit => (x.up ? root(x.up) : x);
  const bits: Bit[] = [];
  let open: Bit[] = [];
  let end = NaN;
  // 띠의 한 끝에서 밑(p)과 위(q)로 남은 틈. 장의 귀에서 2 mm 안을 비스듬히 깎은 것은 온 장이다(trimmed)
  const whole = (p: number, q: number, edge: boolean, wide: number, p1: number, q1: number): boolean => (!p && !q) || (edge && !(p && p1) && !(q && q1) && (Math.max(p, q) < 2 * SLIP || wide < 2 * SLIP));
  const snap = (v: number): number => (v < SLIP ? 0 : v > h - SLIP ? h : v);
  for (let k = from; k < strips.length && strips[k]!.a < r - SLIP; k++) {
    const t = strips[k]!;
    if (t.b <= l + SLIP) continue;
    // 장의 모서리에서 1 mm 안의 줄은 모서리다
    const [a, b] = [t.a < l + SLIP ? l : t.a, t.b > r - SLIP ? r : t.b];
    const next: Bit[] = [];
    const f = (s: number): number => (Math.min(t.b, Math.max(t.a, s)) - t.a) / (t.b - t.a);
    const [f0, f1] = [f(a), f(b)];
    for (const [lo0, hi0, lo1, hi1] of t.spans) {
      const [p0, q0, p1, q1] = [snap(lo0 + (lo1 - lo0) * f0), snap(hi0 + (hi1 - hi0) * f0), snap(lo0 + (lo1 - lo0) * f1), snap(hi0 + (hi1 - hi0) * f1)];
      if (Math.max(q0 - p0, q1 - p1) < 1e-7) continue;
      const own: Bit = { a, b, lo: Math.min(p0, p1), hi: Math.max(q0, q1), area: ((q0 - p0 + q1 - p1) / 2) * (b - a), full: whole(p0, h - q0, a === l, b - a, p1, h - q1) && whole(p1, h - q1, b === r, b - a, p0, h - q0), tail: [p1, q1], up: null };
      // 앞 띠의 조각들에 닿으면 하나다
      if (Math.abs(end - a) < 1e-9) for (const o of open) if (Math.min(o.tail[1], q0) - Math.max(o.tail[0], p0) > 1e-7) ((x, y) => x !== y && (x.up = y))(root(o), root(own));
      bits.push(own);
      next.push(own);
    }
    open = next;
    end = b;
  }
  for (const x of bits) {
    if (!x.up) continue;
    const o = root(x);
    [o.a, o.b, o.lo, o.hi, o.area, o.full] = [Math.min(o.a, x.a), Math.max(o.b, x.b), Math.min(o.lo, x.lo), Math.max(o.hi, x.hi), o.area + x.area, o.full && x.full];
  }
  for (const x of bits) {
    const [w, t] = [x.b - x.a, x.hi - x.lo];
    if (x.up || Math.min(w, t) < SLIP || x.area < 1e-6 || (x.full && x.a === l && x.b === r)) continue;
    sum[0] += times;
    if (Math.min(w, t) < least - SNAP) sum[1] += times;
  }
}

/** 민 거리 하나에서 자른 장과 좁은 조각의 수 */
export function countOff(rows: readonly Row[], { w, h, pitch }: Grid, off: number, least: number): [cut: number, slim: number] {
  const sum: [number, number] = [0, 0];
  for (const { strips, shift, times } of rows) {
    if (!strips.length) continue;
    const [near, far] = [strips[0]!.a, strips.at(-1)!.b];
    const first = (off + shift) % pitch;
    let k = 0;
    for (let i = Math.floor((near - first - w + SNAP) / pitch) + 1; ; i++) {
      const l = first + i * pitch;
      if (l >= far - SNAP) break;
      while (k < strips.length && strips[k]!.b <= l) k++;
      countAt(strips, k, l, l + w, h, least, times, sum);
    }
  }
  return sum;
}
/** 꼴이 같은 켜를 모은다. times는 같은 켜들이 거듭되는 수(두 면) */
export function rowsOf(beds: readonly Bed[], grid: Grid): Row[] {
  const by = new Map<string, Row>();
  for (const { segs, y, shift, lead = 0 } of beds) {
    const strips = stripsIn(segs, y, grid);
    const key = JSON.stringify([Math.round(shift * 1e6), Math.round(lead * 1e6), strips.map((t) => [t.a, t.b, ...t.spans.flat()].map((v) => Math.round(v * 1e6)))]);
    const was = by.get(key);
    was ? was.times++ : by.set(key, { strips, shift, lead, times: 1 });
  }
  return [...by.values()];
}
/** 한 끝에서 놓는 법 */
export interface End {
  beds: readonly Bed[];
  grid: Grid;
}
/** 어느 끝(ends의 차례)에서 첫 온 장을 얼마나 밀어 시작할지(m). 첫째 끝에서 온 장으로 시작해 좁은 조각이 없거나, 어디서 시작해도 줄지 않으면 첫째 끝의 0 */
export function* startFor(ends: readonly End[], least: number, step: number): Paced<{ end: number; off: number }> {
  const stay = { end: 0, off: 0 };
  let base = Infinity;
  let best: { end: number; off: number; cut: number; slim: number } | null = null;
  for (const [end, { beds, grid }] of ends.entries()) {
    const rows = rowsOf(beds, grid);
    if (!end && !(base = countOff(rows, grid, 0, least)[1])) return stay;
    const joint = grid.pitch - grid.w;
    for (let i = end ? 0 : 1; i * step < grid.pitch - 1e-9; i++) {
      if (i % 64 === 0) yield;
      const off = i * step;
      // 첫 장 없이 끝에 줄눈만 남는 자리에서는 시작하지 않는다. 1 mm보다 좁은 것은 조각이 아니므로 거기까지다
      if (rows.some((r) => ((v) => v > SNAP && v < joint + SLIP + 1e-9)((((off + r.shift - r.lead) % grid.pitch) + grid.pitch) % grid.pitch))) continue;
      const [cut, slim] = countOff(rows, grid, off, least);
      if (slim < base && (!best || slim < best.slim || (slim === best.slim && (cut < best.cut || (cut === best.cut && off < best.off - 1e-9))))) best = { end, off, cut, slim };
    }
  }
  return best ? { end: best.end, off: best.off } : stay;
}
