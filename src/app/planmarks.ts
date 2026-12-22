/**
 * 층 평면의 계단 오름 화살표와 화살표 꼴(22차 — README 「아직 안 되는 것」 계단 오름 표시, 순수 — DOM·GL 없음). 앱은 DXF를 저장할 때만 받는다(첫 화면 JS 밖).
 *
 * 오르는 쪽은 형상으로 셈한다.
 * - 명세(buildingSMART IFC4 ADD2 TC1 「IfcStairFlight」)는 걷는 선(Axis 표현)이 「오르는 쪽을 향한다」고 정하지만 Axis는 없어도 되는 표현이고, 배치 축과 오르는 쪽의 관계는 적지 않는다.
 *   그래서 배치 축으로 짐작하지 않고 디딤면의 높이 차례를 본다 — 높아지는 쪽이 오르는 쪽이라 Axis의 뜻과 같고, 도면에 그려지는 단과 어긋날 수 없다.
 * - 디딤면: 요소(IfcStairFlight, 제 형상이 있는 IfcStair)의 위를 보는 수평면을 높이마다 모은 것. 넓이가 가운데값의 반보다 작은 면(코·난간 끝)은 뺀다.
 *   닫힌 입체가 아니면 위아래를 가르지 못하므로 수평면을 다 센다(밑면까지 섞이면 아래 조건에 걸려 그리지 않는다).
 * - 결정(2026-12-22 — 원칙: 확실하지 않으면 그리지 않음): 층 바닥과 절단 높이 사이에 디딤면이 셋 이상이고, 단 높이가 50~300 mm로 고르며(같은 명세의 RiserHeight:
 *   「한 계단참 사이의 단 높이는 모두 같은 것으로 본다」 — 10% 또는 10 mm까지 봐줌), 디딤면 가운데가 100~1500 mm씩 45° 넘게 꺾이지 않고 나아가고, 절단 높이 아래에 그 단들 말고 이어지는 수평면이 없을 때만 그린다.
 *   낱개 디딤판(판마다 다른 요소)·두 단짜리는 그리지 않는다.
 * - 계단참(23차): 45° 넘게 꺾이는 디딤면은 계단참일 때만 이어 그린다. 결정(2026-12-22 — 원칙: 확실하지 않으면 그리지 않음): 넓이가 디딤면 가운데값의 1.5배 이상이고 그 앞에 곧은 단이 둘 이상이며,
 *   꺾인 뒤의 단도 위의 조건(고른 단 높이·비슷한 넓이)대로 이어질 때다. 여느 디딤면에서 꺾이면 단이 아니라 다른 판이 섞인 것일 수 있어 그리지 않는다.
 * - 그림: 첫 디딤면의 앞 끝에서 절단 높이 바로 아래 디딤면의 가운데까지 디딤면 가운데를 잇는 선과 그 끝의 화살촉. 절단 높이 위의 단은 층 평면에 그려지지 않으므로 화살표도 거기서 끝난다.
 *   결정(2026-12-22): 화살표는 늘 오르는 쪽을 가리킨다. 나라·사무소마다 「그 층에서 가는 쪽」으로 그리기도 하지만(검색 요지), 여기서 그리는 것은 그 층 바닥에서 올라가는 계단뿐이라 두 관례가 같은 쪽이다.
 */
import type { ExpressId } from '../contracts';
import { simplify, type CutElement, type CutOptions, type PlanLine } from './plancut';

/** 화살촉 길이(m — 1:100 종이에서 1.2 mm) */
const HEAD = 0.12;

/** 꺾은선 path(도면 좌표 x, y 차례)를 따라가는 화살표: 선 하나와 끝의 열린 화살촉(폴리선). metre는 1 m의 도면 길이 */
export function arrow(path: readonly number[], metre: number): PlanLine[] {
  const n = path.length;
  const x = path[n - 2]!, y = path[n - 1]!;
  const dx = x - path[n - 4]!, dy = y - path[n - 3]!;
  const len = Math.hypot(dx, dy);
  const h = Math.min(HEAD * metre, len / 2) / len;
  const wing = (s: number): number[] => [x - h * (dx - s * 0.45 * dy), y - h * (dy + s * 0.45 * dx)];
  return [
    { points: [...path], closed: false },
    { points: [...wing(1), x, y, ...wing(-1)], closed: false },
  ];
}

/** 요소의 위를 보는 수평면을 높이마다 모은 것(세계 좌표 m — 낮은 것부터): 높이 · 넓이 · 가운데 */
function flatLevels(el: CutElement): { z: number; area: number; x: number; y: number }[] {
  const flats: [number, number, number, number][] = [];
  for (const m of el.meshes) {
    const P = m.positions, M = m.matrix, I = m.indices;
    const at = (i: number): [number, number, number] => {
      const x = P[i]! + (m.origin?.[0] ?? 0), y = P[i + 1]! + (m.origin?.[1] ?? 0), z = P[i + 2]! + (m.origin?.[2] ?? 0);
      return M ? [M[0]! * x + M[4]! * y + M[8]! * z + M[12]!, M[1]! * x + M[5]! * y + M[9]! * z + M[13]!, M[2]! * x + M[6]! * y + M[10]! * z + M[14]!] : [x, y, z];
    };
    const own: [number, number, number, number][] = [];
    const count = I ? Math.floor(I.length / 3) : Math.floor(P.length / 9);
    if (!count) continue;
    const o = at(0);
    let volume = 0;
    for (let t = 0; t < count; t++) {
      const [a, b, c] = [at((I ? I[t * 3]! : t * 3) * 3), at((I ? I[t * 3 + 1]! : t * 3 + 1) * 3), at((I ? I[t * 3 + 2]! : t * 3 + 2) * 3)];
      const u = [0, 1, 2].map((j) => b[j]! - a[j]!), v = [0, 1, 2].map((j) => c[j]! - a[j]!);
      const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      volume += (a[0]! - o[0]) * n[0]! + (a[1]! - o[1]) * n[1]! + (a[2]! - o[2]) * n[2]!;
      const size = Math.hypot(n[0]!, n[1]!, n[2]!);
      if (size > 0 && Math.abs(n[2]!) > size * 0.9995) own.push([(a[2]! + b[2]! + c[2]!) / 3, n[2]! / 2, (a[0]! + b[0]! + c[0]!) / 3, (a[1]! + b[1]! + c[1]!) / 3]);
    }
    // 닫힌 입체는 감기가 한결같다: 부피의 부호로 바깥을 알아 위를 보는 면만
    for (const f of own) if (!m.closed || f[1] * volume > 0) flats.push([f[0], Math.abs(f[1]), f[2], f[3]]);
  }
  const out: { z: number; area: number; x: number; y: number }[] = [];
  for (const [z, area, x, y] of flats.sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && z - last.z < 5e-3) {
      last.x += ((x - last.x) * area) / (last.area + area);
      last.y += ((y - last.y) * area) / (last.area + area);
      last.area += area;
    } else out.push({ z, area, x, y });
  }
  return out;
}

const median = (v: readonly number[]): number => [...v].sort((a, b) => a - b)[v.length >> 1] ?? 0;

/** 층 바닥 floor(장면 z)에서 올라가는 계단마다 절단 높이까지의 오름 화살표(도면 좌표). 확실하지 않은 계단은 없다(맨 위 주석) */
export function stairClimbs(elements: readonly CutElement[], cut: CutOptions, floor: number): { id: ExpressId; layer: string; lines: PlanLine[] }[] {
  const k = cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1;
  const out: { id: ExpressId; layer: string; lines: PlanLine[] }[] = [];
  for (const el of elements) {
    if (el.layer !== 'IfcStair' && el.layer !== 'IfcStairFlight') continue;
    const all = flatLevels(el);
    const least = median(all.map((l) => l.area)) / 2;
    const steps = all.filter((l) => l.area >= least && l.z > floor + 0.01 && l.z <= cut.z);
    if (steps.length < 3) continue;
    const moves = steps.slice(1).map((s, i) => ({ rise: s.z - steps[i]!.z, x: s.x - steps[i]!.x, y: s.y - steps[i]!.y }));
    const rise = median(moves.map((m) => m.rise));
    const landing = median(steps.map((s) => s.area)) * 1.5;
    const sure = moves.every((m, i) => {
      const run = Math.hypot(m.x, m.y), p = moves[i - 1];
      return (
        m.rise > 0.05 && m.rise < 0.3 && Math.abs(m.rise - rise) <= Math.max(0.01, rise * 0.1) && run > 0.1 && run < 1.5 && (!p || m.x * p.x + m.y * p.y >= Math.SQRT1_2 * run * Math.hypot(p.x, p.y) || (i > 1 && steps[i]!.area >= landing))
      );
    });
    // 뺀 작은 면이 마지막 단 위에 더 있으면(좁아지며 이어지는 단·난간) 어디까지 오르는지 알 수 없다
    if (!sure || all.some((l) => l.z > steps[steps.length - 1]!.z + rise * 0.9 && l.z <= cut.z)) continue;
    const [a, b] = [steps[0]!, steps[1]!];
    const pts = [{ x: a.x - (b.x - a.x) / 2, y: a.y - (b.y - a.y) / 2 }, ...steps].map((s): [number, number] => [(s.x + (cut.shift[0] ?? 0)) / k, (s.y + (cut.shift[1] ?? 0)) / k]);
    const path = simplify(pts, false, 1e-3 / k);
    if (path) out.push({ id: el.id, layer: el.layer, lines: arrow(path.points, 1 / k) });
  }
  return out;
}
