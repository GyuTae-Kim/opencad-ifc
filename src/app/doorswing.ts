/**
 * 층 평면의 문 열림 표시(20차 — README 「아직 안 되는 것」 문 열림 호, 순수 — DOM·GL 없음). 문의 뜻(여는 방식·너비·배치 축)은 워커(src/ifc/model/plansymbols.ts)가,
 * 자리는 절단 높이에서 잘린 문의 단면선(plancut.ts)이 정한다. 앱은 DXF를 저장할 때만 받는다(첫 화면 JS 밖).
 *
 * - 뜻(buildingSMART IFC4 ADD2 TC1 「IfcDoor」·「IfcDoorTypeOperationEnum」): 문짝은 문 배치의 +Y 쪽으로 열리고, 왼쪽(LEFT)은 +Y를 바라볼 때의 왼쪽 = −X 쪽이다.
 *   SINGLE_SWING은 한 짝, DOUBLE_DOOR_SINGLE_SWING은 두 짝이 바깥쪽 끝에 달려 +Y로, DOUBLE_SWING·DOUBLE_DOOR_DOUBLE_SWING은 +Y·−Y 양쪽으로,
 *   SWING_FIXED는 그쪽 짝만 열린다(다른 짝은 고정).
 *   DOUBLE_DOOR_SINGLE_SWING_OPPOSITE_*(두 짝이 서로 반대쪽으로)는 어느 짝이 +Y로 열리는지 글로 정해져 있지 않아 그리지 않는다. 미닫이·접이·회전·셔터는 여닫이가 아니다.
 * - 자리: 배치 원점은 믿지 않는다 — 원점이 문 귀퉁이가 아닌 파일이 있다(예제 집의 문은 층 원점에 놓고 형상을 옮겼다). 단면선의 배치 X 방향 범위가 문 너비이고,
 *   OverallWidth가 그보다 좁으면(문선 두른 문) 가운데에서 그 너비만 쓴다. 경첩은 가장 넓은 단면선(문짝)의 여는 쪽 면에 둔다.
 * - 그림: 90° 열린 문짝 선 하나와 그 끝에서 닫힌 자리까지의 호(반지름 = 짝 너비). 절단 높이에 걸리지 않는 문, 배치가 기울어 X·Y 축이 눕지 않은 문은 그리지 않는다.
 */
import type { DoorSwing } from '../contracts';
import type { PlanCut } from './plancut';

/** 문짝 하나의 열림: 열린 문짝 선(경첩 → 끝)과 호(가운데 = 경첩, 도면 x축에서 반시계로 from → to, 도) */
export interface SwingLeaf {
  hinge: [number, number];
  tip: [number, number];
  radius: number;
  from: number;
  to: number;
}

/** 여는 방식 → 짝마다 [경첩(0 왼쪽 · 1 오른쪽), 두 짝 문의 반쪽인지, 양쪽으로 열리는지] */
const LEAVES: Record<string, readonly (readonly [0 | 1, boolean, boolean])[]> = {
  SINGLE_SWING_LEFT: [[0, false, false]],
  SINGLE_SWING_RIGHT: [[1, false, false]],
  DOUBLE_SWING_LEFT: [[0, false, true]],
  DOUBLE_SWING_RIGHT: [[1, false, true]],
  DOUBLE_DOOR_SINGLE_SWING: [[0, true, false], [1, true, false]],
  DOUBLE_DOOR_DOUBLE_SWING: [[0, true, true], [1, true, true]],
  SWING_FIXED_LEFT: [[0, true, false]],
  SWING_FIXED_RIGHT: [[1, true, false]],
};

/** 평면에 누운 단위 방향(길이가 1에서 1% 넘게 짧으면 — 기운 배치 — null) */
function flat(v: readonly [number, number]): [number, number] | null {
  const l = Math.hypot(v[0], v[1]);
  return l > 0.99 ? [v[0] / l, v[1] / l] : null;
}

const degrees = (x: number, y: number): number => (Math.round(((Math.atan2(y, x) * 180) / Math.PI) * 1e6) / 1e6 + 360) % 360;

/** 층 평면 단면(plan.elements — 도면 좌표)의 문마다 열림. toMetre: 모형 길이 단위의 m 배율(문 너비는 m로 온다) */
export function doorSwings(plan: PlanCut, doors: readonly DoorSwing[], toMetre: number): Required<PlanCut>['swings'] {
  const k = toMetre > 0 && Number.isFinite(toMetre) ? toMetre : 1;
  const byId = new Map(doors.map((d) => [d.id, d]));
  const out: Required<PlanCut>['swings'] = [];
  for (const e of plan.elements) {
    const door = byId.get(e.id);
    const kind = door && LEAVES[door.operation];
    const x = door && flat(door.x), y = door && flat(door.y);
    if (!kind || !x || !y) continue;
    /** 폴리선의 방향 a 쪽 범위 */
    const range = (p: readonly number[], a: readonly [number, number]): [number, number] => {
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i + 1 < p.length; i += 2) {
        const s = p[i]! * a[0] + p[i + 1]! * a[1];
        lo = Math.min(lo, s);
        hi = Math.max(hi, s);
      }
      return [lo, hi];
    };
    let left = Infinity, right = -Infinity, widest = 0;
    let face: [number, number] = [0, 0];
    for (const l of e.lines) {
      const [lo, hi] = range(l.points, x);
      left = Math.min(left, lo);
      right = Math.max(right, hi);
      if (hi - lo > widest * (1 + 1e-6)) {
        widest = hi - lo;
        face = range(l.points, y);
      }
    }
    const spare = door.width > 0 ? Math.max(0, right - left - door.width / k) / 2 : 0;
    left += spare;
    right -= spare;
    if (!(right > left)) continue;
    const leaves: SwingLeaf[] = [];
    for (const [hand, half, both] of kind) {
      const r = (right - left) * (half ? (hand ? 1 - door.split : door.split) : 1);
      for (const way of both ? [1, -1] : [1]) {
        const s = hand ? right : left, t = way > 0 ? face[1] : face[0];
        // 배치 축의 자리 (s, t) → 도면 좌표(두 축은 서로 직각인 단위 방향)
        const hinge: [number, number] = [x[0] * s + y[0] * t, x[1] * s + y[1] * t];
        const open: [number, number] = [y[0] * way, y[1] * way];
        const shut: [number, number] = hand ? [-x[0], -x[1]] : [x[0], x[1]];
        const a = degrees(shut[0], shut[1]), b = degrees(open[0], open[1]);
        const ccw = shut[0] * open[1] - shut[1] * open[0] > 0;
        leaves.push({ hinge, tip: [hinge[0] + open[0] * r, hinge[1] + open[1] * r], radius: r, from: ccw ? a : b, to: ccw ? b : a });
      }
    }
    out.push({ id: e.id, layer: e.layer, leaves });
  }
  return out;
}

/** 열림이 차지하는 점들(문짝 선의 두 끝, 호의 두 끝과 도면 축 방향의 꼭대기 — 도면 범위) */
export function swingPoints(l: SwingLeaf): number[] {
  const [cx, cy] = l.hinge;
  const at = (deg: number): number[] => [cx + l.radius * Math.cos((deg * Math.PI) / 180), cy + l.radius * Math.sin((deg * Math.PI) / 180)];
  const sweep = (l.to - l.from + 360) % 360;
  return [cx, cy, ...l.tip, ...at(l.from), ...at(l.to), ...[0, 90, 180, 270].filter((q) => (q - l.from + 360) % 360 < sweep).flatMap(at)];
}
