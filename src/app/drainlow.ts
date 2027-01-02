/**
 * 바닥 위로 드러나 지나는 가는 관(121차 배수관의 물매, 순수 — DOM 없음): 응축수나 급수의 가지처럼 가는 관이 바닥에서 낮게 지나는 토막을 찾아, 열린 바닥을 지나는 것과 벽에 붙은 것과 기구나 가구의 밑으로 지나는 것을 가른다. 둘레의 것은 surround.ts, 표는 drainsheet.ts.
 *
 * - 관의 축을 50 mm보다 잘게 나눠 자리마다 보고, 갈래가 바뀌는 데는 반씩 좁혀 찾는다. 45°보다 가파른 관은 보지 않는다
 * - 바닥은 그 자리의 바로 밑에서 관의 위보다 낮은 가장 높은 윗면(깐 마감까지)이다. 관의 온 굵기가 바닥판 속이거나, 그 바닥에서 1.5 m 안의 위에 다른 바닥이나 천장이 있으면(이중 바닥 · 천장 속) 드러난 것이 아니다
 * - 벽 속이거나 덮개(IfcCovering · 덕트처럼 관을 두른 것)의 속이면 드러난 것이 아니다. 관의 겉에서 벽까지가 넣은 거리 안이면 벽에 붙은 것이다. 그 자리의 위에 같은 가구나 기구의 몸이 있고 관이 그 높이 안에 있으면 그 밑이나 속을 지나는 것이다
 * - 처음 값 60 mm · 300 mm · 100 mm(가는 관의 지름 · 바닥에서 관 밑까지 · 벽까지)와 0.1 m보다 짧은 토막을 적지 않는 것은 스스로 정했다(2026-12-28). 앞의 셋은 고칠 수 있다
 * - 바닥을 찾지 못한 관은 드러나지 않았다고 하지 않고 그 수를 말한다
 * - 일의 양: 가는 관마다 나눈 자리의 수 × 그 둘레의 삼각형의 수
 */
import type { ExpressId } from '../contracts';
import { steepOf, type V3 } from './draingauge';
import type { DrainTube } from './drainjobs';
import { cutMesh, type Paced } from './plancut';
import { Cover } from './planarea';
import type { LowSet } from './drainbook';
import { plumb, type Surround, type Thing } from './surround';

export type LowKind = 'open' | 'wall' | 'under';
/** 드러난 토막 하나. lo와 hi는 바닥에서 관의 밑까지(가장 낮은 데와 가장 높은 데 — 반쯤 묻혔으면 음수) */
export interface LowSpan {
  tube: DrainTube;
  kind: LowKind;
  ends: [V3, V3];
  long: number;
  lo: number;
  hi: number;
}
export interface LowsFound {
  set: LowSet;
  /** 열린 바닥을 지나는 것부터, 층과 길이의 차례로 */
  spans: LowSpan[];
  /** 본 가는 관의 수와, 밑에서 바닥을 찾지 못한 것의 수 */
  seen: number;
  lost: number;
}
const STEP = 0.05;
const LEAST = 0.1;
const HEAD = 1.5;
const DEEP = 5;
const SKIN = 5e-3;
const RIM = 1e-3;
type State = { kind: LowKind | 'high' | 'in' | 'none'; low: number };

export function* lowsOf(tubes: readonly DrainTube[], around: Surround, set: LowSet, covers: ReadonlySet<ExpressId>): Paced<LowsFound> {
  const spans: LowSpan[] = [];
  let [seen, lost] = [0, 0];
  for (const tube of tubes) {
    const { ends, outer, reach } = tube.pipe;
    if (2 * reach > set.d + 5e-5 || steepOf(ends)) continue;
    yield;
    seen++;
    const [p, q] = ends;
    const at = (s: number): V3 => [0, 1, 2].map((k) => p[k]! + (q[k]! - p[k]!) * s) as V3;
    const long = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    const down = (outer * long) / Math.hypot(q[0] - p[0], q[1] - p[1]);
    const by = reach + set.wall + 0.05;
    const near = around.at([Math.min(p[0], q[0]) - by, Math.min(p[1], q[1]) - by, Math.min(p[2], q[2]) - down - DEEP, Math.max(p[0], q[0]) + by, Math.max(p[1], q[1]) + by, Math.max(p[2], q[2]) + HEAD + set.h + reach]);
    const lids = near.filter((t) => t.role === 'floor' || t.role === 'ceiling');
    const holds = (t: Thing): boolean => t.box[2]! <= Math.max(p[2], q[2]) + reach && t.box[5]! >= Math.min(p[2], q[2]) - reach;
    const rest = near.filter((t) => (t.role === 'etc' || t.role === 'soft' || /^IfcCableCarrier/.test(t.cls)) && !covers.has(t.id) && holds(t));
    // 관의 높이에서 자른 벽
    const walls = near.filter((t) => t.role === 'wall' && holds(t)).map((t) => {
      const segs: number[] = [];
      for (const m of t.el.meshes) cutMesh(m, (p[2] + q[2]) / 2, segs);
      return { segs, body: new Cover(segs) };
    });
    const over = (t: Thing, x: number, y: number): number[] => (x < t.box[0]! || x > t.box[3]! || y < t.box[1]! || y > t.box[4]! ? [] : plumb(around.local(t, [x, y, x, y]), x, y));
    const stateAt = (s: number): State => {
      const [x, y, z] = at(s);
      const [low, high] = [z - down, z + down];
      let floor = -Infinity;
      let lid = Infinity;
      let sunk = false;
      for (const t of lids) {
        const l = over(t, x, y);
        // 속이 찬 판이면 둘씩 밑과 위다. 한 장으로 그린 것은 그 높이가 윗면이다
        for (let i = 0; i < l.length; i += 2) {
          const [bottom, top] = l.length % 2 ? [l[i]!, l[i]!] : [l[i]!, l[i + 1]!];
          if (top < high - SKIN) t.role === 'floor' && (floor = Math.max(floor, top));
          else if (bottom <= z) sunk = true;
          else lid = Math.min(lid, bottom);
        }
        // 천장판의 위에 놓인 관: 그 밑에 바닥이 있는 것이 아니다
        if (t.role === 'ceiling' && l.some((v) => v < z && v > low - set.h)) sunk = true;
      }
      if (sunk) return { kind: 'in', low: 0 };
      if (floor < z - DEEP) return { kind: 'none', low: 0 };
      const up = low - floor;
      if (up > set.h + 1e-6) return { kind: 'high', low: up };
      if (lid - floor < HEAD) return { kind: 'in', low: up };
      let far = Infinity;
      for (const { segs, body } of walls) {
        if (body.wind(x, y)) return { kind: 'in', low: up };
        for (let i = 0; i + 3 < segs.length; i += 4) {
          const [ax, ay, bx, by2] = [segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!];
          const [dx, dy] = [bx - ax, by2 - ay];
          const f = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
          far = Math.min(far, Math.hypot(x - ax - f * dx, y - ay - f * dy));
        }
      }
      for (const t of rest) {
        const l = over(t, x, y);
        if (!l.length || l.at(-1)! < z) continue;
        // 관을 두른 덮개의 속은 드러난 것이 아니고, 가구나 기구의 밑은 따로 센다
        return { kind: /^Ifc(Covering|CableCarrier)/.test(t.cls) ? 'in' : 'under', low: up };
      }
      return { kind: far - reach <= set.wall + 1e-6 ? 'wall' : 'open', low: up };
    };
    // 두 끝도 본다: 끝에서 나눈 자리의 반보다 짧은 토막을 놓치지 않게. 끝과 갈래의 경계에서는 1 mm 안쪽을 본다: 벽의 겉과 마감의 가장자리가 한 줄이면 그 줄의 위에서는 마감을 놓쳐 바닥을 더 낮게 잰다(132차)
    const cuts = Math.max(2, Math.ceil(long / STEP));
    const rim = Math.min(RIM / long, 0.25 / cuts);
    const list = [rim, ...Array.from({ length: cuts }, (_, i) => (i + 0.5) / cuts), 1 - rim].map((s) => ({ s, ...stateAt(s) }));
    const n = list.length;
    if (list.every((x) => x.kind === 'none')) {
      lost++;
      continue;
    }
    // 같은 갈래로 이어진 토막. 바뀌는 데는 반씩 좁혀, 앞 갈래의 끝과 뒤 갈래의 처음을 준다
    const edge = (i: number): [number, number] => {
      let [a, b] = [list[i]!.s, list[i + 1]!.s];
      for (let k = 0; k < 12; k++) ((m) => (stateAt(m).kind === list[i]!.kind ? (a = m) : (b = m)))((a + b) / 2);
      return [a, b];
    };
    /** 갈래가 그대로인 채 바닥의 높이가 바뀌는 데(이중 바닥 · 마감의 가장자리)의 두 쪽. 50 mm마다 보는 것만으로는 그 사이의 물매만큼 높이를 덜 말한다(132차) */
    const brink = (i: number): number[] => {
      const [a, b] = [list[i]!, list[i + 1]!];
      const on = (from: typeof a, s: number): number => from.low + (q[2] - p[2]) * (s - from.s);
      if (Math.abs(b.low - on(a, b.s)) < RIM) return [];
      let [u, v] = [a.s, b.s];
      for (let k = 0; k < 12; k++) ((m) => ((low) => (Math.abs(low - on(a, m)) < Math.abs(low - on(b, m)) ? (u = m) : (v = m)))(stateAt(m).low))((u + v) / 2);
      return [on(a, u), on(b, v)];
    };
    for (let i = 0, from = 0; i < n; ) {
      let j = i;
      while (j + 1 < n && list[j + 1]!.kind === list[i]!.kind) j++;
      const [to, next] = j + 1 < n ? edge(j) : [1, 1];
      const { kind } = list[i]!;
      if ((kind === 'open' || kind === 'wall' || kind === 'under') && (to - from) * long >= LEAST) {
        const own = [...[...list.slice(i, j + 1), ...[from + rim, to - rim].map(stateAt)].map((x) => x.low), ...list.slice(i, j).flatMap((_, k) => brink(i + k))];
        spans.push({ tube, kind, ends: [at(from), at(to)], long: (to - from) * long, lo: own.reduce((a, b) => Math.min(a, b)), hi: own.reduce((a, b) => Math.max(a, b)) });
      }
      from = next;
      i = j + 1;
    }
  }
  const rank: readonly LowKind[] = ['open', 'under', 'wall'];
  return { set, spans: spans.sort((a, b) => rank.indexOf(a.kind) - rank.indexOf(b.kind) || (a.tube.floor?.z ?? Infinity) - (b.tube.floor?.z ?? Infinity) || b.long - a.long), seen, lost };
}
