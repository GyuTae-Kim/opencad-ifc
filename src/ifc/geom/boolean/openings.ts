/**
 * 개구부 빼기(IfcRelVoidsElement → IfcOpeningElement의 Body 항목). 모두 제품 국소 좌표(파일 단위)에서 한다.
 * 1. 빠른 길: 바탕이 돌출 입체이고 개구부 돌출 방향이 나란하며 바탕 두께를 꿰뚫고, 바탕 단면 안에 온전히 들면
 *    단면에 구멍을 더해 다시 민다(바닥판의 샤프트 등 — 정확하고 닫힌 결과).
 * 2. 바탕의 평평한 면들을 곧게 지나는 개구부는 그 면들의 고리에 구멍을 더해 한 번에 뚫는다(punch.ts — 70차. 벽의 창과 슬리브).
 * 3. 일반 길: 개구부를 자르기 영역으로 바꿔(regions.ts — 오목하거나 속이 빈 단면도) 평면 쪼개기·뚜껑(clip.ts).
 * 4. 돌출이 아닌 오목한 개구부(회전·쓸기·면으로 적은 입체)는 볼록 칸으로 나누어 뺀다(cells.ts — 31차).
 *    오래 걸릴 수 있어 2와 3의 개구부를 모두 뺀 다음에 한다(먼저 하면 촘촘한 입체 하나가 시간을 다 써 창과 문이 안 뚫린다).
 * 5. 닫히지 않은 개구부나 시간 예산을 넘긴 것은 건너뛰고 「부분」 경고를 남긴다(바탕은 자르지 않은 채).
 */
import { cross, invert, len, mul, transformDir, transformPoint, type M4, type V3 } from '../../../kernel/math';
import { extrudeRegions, type PrismInfo } from '../extrude';
import type { ItemMesh } from '../items';
import { bounds, isWatertight, type Region, transformMesh, type TriMesh } from '../mesh';
import { area2, farEps, type Geo, type P2, pointInRing } from '../util';
import { meshBoolean } from './cells';
import { type CutRegion, OUT_OF_TIME, subtractRegion } from './clip';
import { type Bar, barsOf, crossesRing, ringsMeet, Shell } from './punch';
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
    // 넓혀도 안 되면 거꾸로 된 차례로 빼 본다: 중간의 그물이 달라 끝자리가 얽힌 데를 피한다(113차 검토 — 측량 좌표의 기운 판에서 개구부 셋)
    const turned = openings.length > 1 ? openings.slice().reverse() : null;
    for (const [list, k] of [...WIDER.map((k) => [openings, k] as const), ...(turned ? [1, ...WIDER].map((k) => [turned, k] as const) : [])]) {
      if (g.overBudget()) break;
      load(before);
      g.warnings = said.slice();
      const again = carve(g, hosts, list, eps * k);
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

/** 뺄 개구부 하나와, 바탕의 좌표에서 본 상자 */
interface Item {
  part: ItemMesh;
  rel: M4;
  box: [V3, V3];
  /** 곧은 기둥으로 본 것(상자는 세 방향) */
  bars: Bar[];
  /** 자르기 영역(쓸 때 셈한다). 못 바꾸면 null */
  regions?: CutRegion[] | null;
}

/** 시간이 넘었는지 묻지 않고 한 번에 뚫는 개구부의 수. 더 많으면 네 배씩 늘려 가며 사이사이 시간을 본다 */
const AT_ONCE = 128;

/** eps를 허용 거리로 모두 뺀다 */
function carve(g: Geo, hosts: ItemMesh[], openings: OpeningInput[], eps: number): Carved {
  const out: Carved = { skipped: 0, torn: new Set() };
  const late = (n = 1): void => {
    g.warn('time-budget', 'openings');
    out.skipped += n;
  };
  const items = openings.flatMap(({ parts, rel }) => parts.map((part): Item => ({ part, rel, box: boxOf(part, rel), bars: barsOf(part.prism, rel, eps) })));
  const regionsOf = (x: Item): CutRegion[] | null => (x.regions === undefined ? (x.regions = solidRegions([x.part], x.rel, eps)) : x.regions);
  const hostBox = hosts.map((h) => bounds(h.mesh.p));
  // 1. 단면에 구멍 더하기. 한 요소에 입체가 여럿이면 입체마다 따로 본다(70차 — 전에는 구조 바닥과 마감을 따로 적은 바닥판에서 첫 입체만 뚫렸다)
  const left = hosts.map((h, hi): Item[] => {
    const near = items.filter((x) => boxesOverlap(hostBox[hi]!, x.box, eps));
    const { prism } = h;
    if (!prism) return near;
    const regs = prism.regions.map((r): Region => ({ outer: r.outer, holes: r.holes.slice() }));
    const rest = near.filter((x) => !x.part.prism || !tryHole(eps, prism, regs, x.part.prism, x.rel));
    if (rest.length < near.length) {
      h.mesh = transformMesh(extrudeRegions(regs, null, prism.dir), prism.m);
      h.prism = { regions: regs, m: prism.m, dir: prism.dir };
    }
    return rest;
  });
  if (!left.some((l) => l.length)) return out;
  if (g.overBudget()) {
    late();
    return out;
  }
  // 2. 곧게 지나는 것은 면에서 한 번에 뚫고(punch.ts), 나머지는 하나씩 자른다. 그물이 작을 때 자르는 것이 빨라 자르기를 먼저 한다.
  //    뚫는 것은 그물의 크기만큼만 걸려, 자르다가 시간을 넘겨도 한다
  hosts.forEach((h, hi) => {
    let rest = left[hi]!.filter((x) => x.bars.length || regionsOf(x));
    let straight = true;
    let over = false;
    while (rest.length) {
      const shell = straight && rest.some((x) => x.bars.length) ? new Shell(h.mesh, eps) : null;
      const { holes, others } = shell?.plan(rest) ?? { holes: [], others: rest };
      if (shell && holes.length && (over || !others.length)) {
        const n = holes.length;
        let made: TriMesh | null = null;
        for (let k = Math.min(n, AT_ONCE); ; k = Math.min(n, k * 4)) {
          made = shell.punch(holes.slice(0, k));
          if (!made || k === n) break;
          if (!g.overBudget()) continue;
          late(n - k);
          break;
        }
        if (made) [h.mesh, h.prism] = [made, null];
        else straight = false;
        if (made || over) return;
        continue;
      }
      if (over) return;
      for (const x of others) {
        if (g.overBudget()) {
          late();
          over = true;
          break;
        }
        cut(hi, x, regionsOf(x)!);
      }
      rest = holes.map((x) => x.of);
    }
  });
  // 3. 볼록 칸으로 나누어 빼는 것
  for (const x of items) {
    if (x.regions !== null) continue;
    const cutter = transformMesh(x.part.mesh, x.rel);
    for (let hi = 0; hi < hosts.length; hi++) {
      if (!left[hi]!.includes(x) || !boxesOverlap(hostBox[hi]!, x.box, eps)) continue;
      if (g.overBudget()) {
        late();
        return out;
      }
      const h = hosts[hi]!;
      try {
        const r = meshBoolean('DIFFERENCE', h.mesh, cutter, eps, () => g.overBudget());
        if (!r) {
          g.warn('opening-fallback', 'non-convex opening');
          out.skipped++;
          continue;
        }
        [h.mesh, h.prism] = [r, null];
        hostBox[hi] = bounds(r.p);
      } catch (e) {
        if (e !== OUT_OF_TIME) throw e;
        late();
      }
    }
  }
  return out;

  /** 개구부 하나를 바탕 하나에서 자른다 */
  function cut(hi: number, x: Item, regions: CutRegion[]): void {
    const h = hosts[hi]!;
    if (!boxesOverlap(hostBox[hi]!, x.box, eps)) return;
    const uncut = h.mesh;
    for (const region of regions) {
      // 단면이 여럿인 개구부를 자르다 시간 예산을 넘기면 반만 잘린 바탕을 두지 않고 알린다(전에는 알림 없이 반만 잘렸다)
      if (region !== regions[0] && g.overBudget()) {
        h.mesh = uncut;
        late();
        return;
      }
      const r = subtractRegion(h.mesh, region, eps, undefined, undefined, x.box);
      if (!r) continue;
      h.mesh = r.mesh;
      if (r.capsOk) continue;
      g.warn('opening-cap', 'unclosed section');
      out.torn.add(hi);
    }
    if (h.mesh === uncut) return;
    h.prism = null;
    hostBox[hi] = bounds(h.mesh.p);
  }
}

/** 개구부의 상자(바탕의 좌표). 돌출이면 두 끝의 고리로 — 그물은 만들지 않는다 */
function boxOf(part: ItemMesh, rel: M4): [V3, V3] {
  const q: number[] = [];
  const { prism } = part;
  if (prism) {
    const T = mul(rel, prism.m);
    const d = transformDir(T, prism.dir);
    for (const { outer } of prism.regions)
      for (const o of outer) {
        const p = transformPoint(T, [o[0], o[1], 0]);
        q.push(p[0], p[1], p[2], p[0] + d[0], p[1] + d[1], p[2] + d[2]);
      }
    return bounds(q);
  }
  const { p } = part.mesh;
  for (let k = 0; k < p.length; k += 3) for (const v of transformPoint(rel, [p[k]!, p[k + 1]!, p[k + 2]!])) q.push(v);
  return bounds(q);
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
    if (crossesRing(ring, r.outer, tol) || r.holes.some((h) => ringsMeet(ring, h, tol))) return false;
    r.holes.push(area2(ring) > 0 ? ring.slice().reverse() : ring);
    return true;
  }
  return false;
}
