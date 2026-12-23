/**
 * 개구부 빼기(IfcRelVoidsElement → IfcOpeningElement의 Body 항목). 모두 제품 국소 좌표(파일 단위)에서 한다.
 * 1. 빠른 길: 바탕이 돌출 입체이고 개구부 돌출 방향이 나란하며 바탕 두께를 꿰뚫고, 바탕 단면 안에 온전히 들면
 *    단면에 구멍을 더해 다시 민다(바닥판의 샤프트 등 — 정확하고 닫힌 결과).
 * 2. 일반 길: 개구부를 자르기 영역으로 바꿔(regions.ts — 오목하거나 속이 빈 단면도) 평면 쪼개기·뚜껑(clip.ts).
 * 3. 돌출이 아닌 오목한 개구부(회전·쓸기·면으로 적은 입체)는 볼록 칸으로 나누어 뺀다(cells.ts — 31차).
 *    오래 걸릴 수 있어 2의 개구부를 모두 뺀 다음에 한다(먼저 하면 촘촘한 입체 하나가 시간을 다 써 창과 문이 안 뚫린다).
 * 4. 닫히지 않은 개구부나 시간 예산을 넘긴 것은 건너뛰고 「부분」 경고를 남긴다(바탕은 자르지 않은 채).
 */
import { cross, invert, len, mul, transformDir, transformPoint, type M4, type V3 } from '../../../kernel/math';
import { extrudeRegions, type PrismInfo } from '../extrude';
import type { ItemMesh } from '../items';
import { bounds, isWatertight, type Region, transformMesh } from '../mesh';
import { area2, farEps, type Geo, type P2, pointInRing } from '../util';
import { meshBoolean } from './cells';
import { type CutRegion, OUT_OF_TIME, subtractRegion } from './clip';
import { solidRegions } from './regions';

export interface OpeningInput {
  parts: ItemMesh[];
  /** 개구부 국소 → 바탕 제품 국소 */
  rel: M4;
}

/**
 * 다시 자를 때의 허용 거리(처음의 몇 배 — 57차). 개구부끼리 허용 거리(1 nm)의 언저리만큼 어긋나면 같은 자리인지 아닌지가 점마다 갈려 틈이 남는다.
 * 그 어긋남이 허용 거리보다 훨씬 작아지게 넓혀 처음부터 다시 자른다(가장 넓혀도 약 1 µm)
 */
const WIDER = [32, 1024];

/** 바탕 조각들에서 개구부를 뺀다(제자리 고침). eps = 같은 자리로 볼 거리. 하나라도 건너뛰면 false */
export function applyOpenings(g: Geo, hosts: ItemMesh[], openings: OpeningInput[], eps = g.eps): boolean {
  const shut = (h: Cut): boolean => isWatertight(h.mesh.p, h.mesh.i);
  const save = (): Cut[] => hosts.map(({ mesh, prism }) => ({ mesh, prism }));
  const load = (from: Cut[]): void => hosts.forEach((h, i) => Object.assign(h, from[i]));
  const before = save();
  /** 닫혀 있던 바탕이 잘린 뒤 열렸거나 막지 못한 자리가 남았는지 */
  const spoiled = (r: Carved): boolean => hosts.some((h, i) => h.mesh !== before[i]!.mesh && (r.torn.has(i) || !shut(h)) && shut(before[i]!));
  const said = g.warnings;
  g.warnings = said.slice();
  const first = carve(g, hosts, openings, eps);
  if (spoiled(first)) {
    const [kept, warnings] = [save(), g.warnings];
    for (const k of WIDER) {
      if (g.overBudget()) break;
      load(before);
      g.warnings = said.slice();
      const again = carve(g, hosts, openings, eps * k);
      if (!spoiled(again) && again.skipped <= first.skipped) return !again.skipped && !again.torn.size;
    }
    // 넓혀도 닫히지 않으면 처음 자른 것을 두고 알린다
    load(kept);
    g.warnings = warnings;
  }
  return !first.skipped && !first.torn.size;
}

type Cut = Pick<ItemMesh, 'mesh' | 'prism'>;
interface Carved {
  /** 자르지 않고 건너뛴 수(시간·읽지 못한 개구부) */
  skipped: number;
  /** 잘린 자리를 다 막지 못한 바탕의 번호 */
  torn: Set<number>;
}

/** eps를 허용 거리로 모두 뺀다 */
function carve(g: Geo, hosts: ItemMesh[], openings: OpeningInput[], eps: number): Carved {
  const out: Carved = { skipped: 0, torn: new Set() };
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
          if (tryHole(eps, h.prism, regs, part.prism, o.rel)) {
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
      out.skipped++;
      return out;
    }
    cuts.push({ part, rel, regions: solidRegions([part], rel, eps) });
  }
  cuts.sort((a, b) => Number(!a.regions) - Number(!b.regions));
  for (const { part, rel, regions } of cuts) {
    if (g.overBudget()) {
      g.warn('time-budget', 'openings');
      out.skipped++;
      return out;
    }
    const cutter = transformMesh(part.mesh, rel);
    const ob = bounds(cutter.p);
    for (let hi = 0; hi < hosts.length; hi++) {
      const h = hosts[hi]!;
      const hb = hostBox[hi]!;
      if (!boxesOverlap(hb, ob, eps)) continue;
      const uncut = h.mesh;
      let changed = false;
      if (!regions) {
        try {
          const r = meshBoolean('DIFFERENCE', uncut, cutter, eps, () => g.overBudget());
          if (!r) g.warn('opening-fallback', 'non-convex opening');
          h.mesh = r ?? uncut;
          changed = !!r;
          if (!r) out.skipped++;
        } catch (e) {
          if (e !== OUT_OF_TIME) throw e;
          g.warn('time-budget', 'openings');
          out.skipped++;
        }
      }
      for (const region of regions ?? []) {
        // 단면이 여럿인 개구부를 자르다 시간 예산을 넘기면 반만 잘린 바탕을 두지 않고 알린다(전에는 알림 없이 반만 잘렸다)
        if (region !== regions![0] && g.overBudget()) {
          g.warn('time-budget', 'openings');
          h.mesh = uncut;
          changed = false;
          out.skipped++;
          break;
        }
        const r = subtractRegion(h.mesh, region, eps);
        if (!r) continue;
        h.mesh = r.mesh;
        changed = true;
        if (!r.capsOk) {
          g.warn('opening-cap', 'unclosed section');
          out.torn.add(hi);
        }
      }
      if (changed) {
        h.prism = null;
        hostBox[hi] = bounds(h.mesh.p);
      }
    }
  }
  return out;
}

function boxesOverlap(a: [V3, V3], b: [V3, V3], eps: number): boolean {
  for (let k = 0; k < 3; k++) if (a[0][k]! > b[1][k]! + eps || b[0][k]! > a[1][k]! + eps) return false;
  return true;
}

/** 개구부 기둥이 바탕 기둥을 나란히 꿰뚫고 단면 안에 들면 regs에 구멍을 더하고 true */
function tryHole(eps: number, host: PrismInfo, regs: Region[], op: PrismInfo, rel: M4): boolean {
  const inv = invert(host.m);
  if (!inv) return false;
  const T = mul(inv, mul(rel, op.m));
  const dh = host.dir;
  const dO = transformDir(T, op.dir);
  const lh = len(dh), lo = len(dO);
  if (!(lh > 0) || !(lo > 0) || len(cross(dh, dO)) > 1e-9 * lh * lo) return false;
  if (op.regions.length !== 1 || op.regions[0]!.holes.length) return false;
  if (Math.abs(dh[2]) < 1e-12) return false;
  const zLo = Math.min(0, dh[2]) + eps;
  const zHi = Math.max(0, dh[2]) - eps;
  const ring: P2[] = [];
  for (const q of op.regions[0]!.outer) {
    const b = transformPoint(T, [q[0], q[1], 0]);
    const t: V3 = [b[0] + dO[0], b[1] + dO[1], b[2] + dO[2]];
    if (Math.min(b[2], t[2]) > zLo || Math.max(b[2], t[2]) < zHi) return false;
    // 바탕 방향으로 z = 0 평면에 투영
    const k = b[2] / dh[2];
    ring.push([b[0] - dh[0] * k, b[1] - dh[1] * k]);
  }
  if (ring.length < 3 || Math.abs(area2(ring)) <= eps * eps) return false;
  // 닿았는지는 자르기와 같은 거리로 본다(57차 — 반올림만큼 떨어진 두 구멍을 따로 넣으면 사이에 두께 0인 막이 남는다)
  const tol = 4 * farEps(eps, [host.m, rel, op.m].flatMap((m) => [m[12]!, m[13]!, m[14]!]).concat(ring.flat()));
  for (const r of regs) {
    if (!ring.every((p) => pointInRing(p[0], p[1], r.outer))) continue;
    if (crossesRing(ring, r.outer, tol)) return false;
    for (const h of r.holes) {
      if (crossesRing(ring, h, tol)) return false;
      if (ring.some((p) => pointInRing(p[0], p[1], h)) || h.some((p) => pointInRing(p[0], p[1], ring))) return false;
    }
    r.holes.push(area2(ring) > 0 ? ring.slice().reverse() : ring);
    return true;
  }
  return false;
}

/** 두 고리의 변이 엇갈리거나 tol 안으로 닿는지 */
function crossesRing(a: P2[], b: P2[], tol: number): boolean {
  for (let i = 0; i < a.length; i++) {
    const p = a[i]!, q = a[(i + 1) % a.length]!;
    for (let j = 0; j < b.length; j++) if (segmentsTouch(p, q, b[j]!, b[(j + 1) % b.length]!, tol)) return true;
  }
  return false;
}

/** 두 선분이 엇갈리거나 tol 안으로 닿는지(닿음도 참 — 보수적으로). 엇갈리지 않으면 가장 가까운 곳은 늘 한 선분의 끝점이다 */
function segmentsTouch(p: P2, q: P2, a: P2, b: P2, tol: number): boolean {
  if (Math.max(p[0], q[0]) < Math.min(a[0], b[0]) - tol || Math.max(a[0], b[0]) < Math.min(p[0], q[0]) - tol) return false;
  if (Math.max(p[1], q[1]) < Math.min(a[1], b[1]) - tol || Math.max(a[1], b[1]) < Math.min(p[1], q[1]) - tol) return false;
  const o = (x: P2, y: P2, z: P2) => (y[0] - x[0]) * (z[1] - x[1]) - (y[1] - x[1]) * (z[0] - x[0]);
  const d1 = o(p, q, a), d2 = o(p, q, b), d3 = o(a, b, p), d4 = o(a, b, q);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  return nearSegment(p, q, a, tol) || nearSegment(p, q, b, tol) || nearSegment(a, b, p, tol) || nearSegment(a, b, q, tol);
}

/** 점 z가 선분 xy에서 tol 안인지 */
function nearSegment(x: P2, y: P2, z: P2, tol: number): boolean {
  const dx = y[0] - x[0], dy = y[1] - x[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((z[0] - x[0]) * dx + (z[1] - x[1]) * dy) / l2)) : 0;
  return Math.hypot(z[0] - x[0] - dx * t, z[1] - x[1] - dy * t) <= tol;
}
