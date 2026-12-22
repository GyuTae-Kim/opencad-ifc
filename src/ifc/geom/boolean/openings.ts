/**
 * 개구부 빼기(IfcRelVoidsElement → IfcOpeningElement의 Body 항목). 모두 제품 국소 좌표(파일 단위)에서 한다.
 * 1. 빠른 길: 바탕이 돌출 입체이고 개구부 돌출 방향이 나란하며 바탕 두께를 꿰뚫고, 바탕 단면 안에 온전히 들면
 *    단면에 구멍을 더해 다시 민다(바닥판의 샤프트 등 — 정확하고 닫힌 결과).
 * 2. 일반 길: 개구부를 자르기 영역으로 바꿔(regions.ts — 오목하거나 속이 빈 단면도) 평면 쪼개기·뚜껑(clip.ts).
 * 3. 돌출이 아닌 오목한 개구부(회전·쓸기·면으로 적은 입체)는 볼록 칸으로 나누어 뺀다(cells.ts — 31차).
 *    오래 걸릴 수 있어 2의 개구부를 모두 뺀 다음에 한다(먼저 하면 촘촘한 입체 하나가 시간을 다 써 창과 문이 안 뚫린다).
 * 4. 닫히지 않은 개구부나 시간 예산을 넘긴 것은 건너뛰고 「부분」 경고를 남긴다(바탕은 자르지 않은 채).
 */
import { cross, dot, invert, len, mul, transformDir, transformPoint, type M4, type V3 } from '../../../kernel/math';
import { extrudeRegions, type PrismInfo } from '../extrude';
import type { ItemMesh } from '../items';
import { bounds, type Region, transformMesh } from '../mesh';
import { area2, type Geo, type P2, pointInRing } from '../util';
import { meshBoolean } from './cells';
import { type CutRegion, OUT_OF_TIME, subtractRegion } from './clip';
import { solidRegions } from './regions';

export interface OpeningInput {
  parts: ItemMesh[];
  /** 개구부 국소 → 바탕 제품 국소 */
  rel: M4;
}

/** 바탕 조각들에서 개구부를 뺀다(제자리 고침). 하나라도 건너뛰면 false */
export function applyOpenings(g: Geo, hosts: ItemMesh[], openings: OpeningInput[]): boolean {
  let complete = true;
  // 1. 빠른 길
  const general: { part: ItemMesh; rel: M4 }[] = [];
  const holesAdded = new Map<ItemMesh, Region[]>();
  for (const o of openings)
    for (const part of o.parts) {
      let done = false;
      if (part.prism)
        for (const h of hosts) {
          if (!h.prism) continue;
          const regs = holesAdded.get(h) ?? h.prism.regions.map((r) => ({ outer: r.outer, holes: r.holes.slice() }));
          if (tryHole(g, h.prism, regs, part.prism, o.rel)) {
            holesAdded.set(h, regs);
            done = true;
            break;
          }
        }
      if (!done) general.push({ part, rel: o.rel });
    }
  for (const [h, regs] of holesAdded) {
    const p = h.prism!;
    h.mesh = transformMesh(extrudeRegions(regs, null, p.dir), p.m);
    h.prism = { regions: regs, m: p.m, dir: p.dir };
  }
  // 2. 일반 길
  const hostBox = hosts.map((h) => bounds(h.mesh.p));
  const cuts: { part: ItemMesh; rel: M4; regions: CutRegion[] | null }[] = [];
  for (const { part, rel } of general) {
    if (g.overBudget()) {
      g.warn('time-budget', 'openings');
      return false;
    }
    cuts.push({ part, rel, regions: solidRegions([part], rel, g.eps) });
  }
  cuts.sort((a, b) => Number(!a.regions) - Number(!b.regions));
  for (const { part, rel, regions } of cuts) {
    if (g.overBudget()) {
      g.warn('time-budget', 'openings');
      return false;
    }
    const cutter = transformMesh(part.mesh, rel);
    const ob = bounds(cutter.p);
    for (let hi = 0; hi < hosts.length; hi++) {
      const h = hosts[hi]!;
      const hb = hostBox[hi]!;
      if (!boxesOverlap(hb, ob, g.eps)) continue;
      const uncut = h.mesh;
      let changed = false;
      if (!regions) {
        try {
          const r = meshBoolean('DIFFERENCE', uncut, cutter, g.eps, () => g.overBudget());
          if (!r) g.warn('opening-fallback', 'non-convex opening');
          h.mesh = r ?? uncut;
          changed = !!r;
          complete &&= changed;
        } catch (e) {
          if (e !== OUT_OF_TIME) throw e;
          g.warn('time-budget', 'openings');
          complete = false;
        }
      }
      for (const region of regions ?? []) {
        // 단면이 여럿인 개구부를 자르다 시간 예산을 넘기면 반만 잘린 바탕을 두지 않고 알린다(전에는 알림 없이 반만 잘렸다)
        if (region !== regions![0] && g.overBudget()) {
          g.warn('time-budget', 'openings');
          h.mesh = uncut;
          changed = complete = false;
          break;
        }
        const r = subtractRegion(h.mesh, region, g.eps);
        if (!r) continue;
        h.mesh = r.mesh;
        changed = true;
        if (!r.capsOk) {
          g.warn('opening-cap', 'unclosed section');
          complete = false;
        }
      }
      if (changed) {
        h.prism = null;
        hostBox[hi] = bounds(h.mesh.p);
      }
    }
  }
  return complete;
}

function boxesOverlap(a: [V3, V3], b: [V3, V3], eps: number): boolean {
  for (let k = 0; k < 3; k++) if (a[0][k]! > b[1][k]! + eps || b[0][k]! > a[1][k]! + eps) return false;
  return true;
}

/** 개구부 기둥이 바탕 기둥을 나란히 꿰뚫고 단면 안에 들면 regs에 구멍을 더하고 true */
function tryHole(g: Geo, host: PrismInfo, regs: Region[], op: PrismInfo, rel: M4): boolean {
  const inv = invert(host.m);
  if (!inv) return false;
  const T = mul(inv, mul(rel, op.m));
  const dh = host.dir;
  const dO = transformDir(T, op.dir);
  const lh = len(dh), lo = len(dO);
  if (!(lh > 0) || !(lo > 0) || len(cross(dh, dO)) > 1e-9 * lh * lo) return false;
  if (op.regions.length !== 1 || op.regions[0]!.holes.length) return false;
  if (Math.abs(dh[2]) < 1e-12) return false;
  const zLo = Math.min(0, dh[2]) + g.eps;
  const zHi = Math.max(0, dh[2]) - g.eps;
  const ring: P2[] = [];
  for (const q of op.regions[0]!.outer) {
    const b = transformPoint(T, [q[0], q[1], 0]);
    const t: V3 = [b[0] + dO[0], b[1] + dO[1], b[2] + dO[2]];
    if (Math.min(b[2], t[2]) > zLo || Math.max(b[2], t[2]) < zHi) return false;
    // 바탕 방향으로 z = 0 평면에 투영
    const k = b[2] / dh[2];
    ring.push([b[0] - dh[0] * k, b[1] - dh[1] * k]);
  }
  if (ring.length < 3 || Math.abs(area2(ring)) <= g.eps * g.eps) return false;
  for (const r of regs) {
    if (!ring.every((p) => pointInRing(p[0], p[1], r.outer))) continue;
    if (crossesRing(ring, r.outer)) return false;
    for (const h of r.holes) {
      if (crossesRing(ring, h)) return false;
      if (ring.some((p) => pointInRing(p[0], p[1], h)) || h.some((p) => pointInRing(p[0], p[1], ring))) return false;
    }
    r.holes.push(area2(ring) > 0 ? ring.slice().reverse() : ring);
    return true;
  }
  return false;
}

function crossesRing(a: P2[], b: P2[]): boolean {
  for (let i = 0; i < a.length; i++) {
    const p = a[i]!, q = a[(i + 1) % a.length]!;
    for (let j = 0; j < b.length; j++) if (segmentsTouch(p, q, b[j]!, b[(j + 1) % b.length]!)) return true;
  }
  return false;
}

/** 두 선분이 닿거나 엇갈리는지(닿음도 참 — 보수적으로) */
function segmentsTouch(p: P2, q: P2, a: P2, b: P2): boolean {
  const o = (x: P2, y: P2, z: P2) => (y[0] - x[0]) * (z[1] - x[1]) - (y[1] - x[1]) * (z[0] - x[0]);
  const d1 = o(p, q, a), d2 = o(p, q, b), d3 = o(a, b, p), d4 = o(a, b, q);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  const onSeg = (x: P2, y: P2, z: P2, d: number) => Math.abs(d) <= 1e-12 * (1 + dot([y[0] - x[0], y[1] - x[1], 0], [y[0] - x[0], y[1] - x[1], 0])) && Math.min(x[0], y[0]) <= z[0] && z[0] <= Math.max(x[0], y[0]) && Math.min(x[1], y[1]) <= z[1] && z[1] <= Math.max(x[1], y[1]);
  return onSeg(p, q, a, d1) || onSeg(p, q, b, d2) || onSeg(a, b, p, d3) || onSeg(a, b, q, d4);
}
