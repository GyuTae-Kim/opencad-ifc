/**
 * 비스듬한 단면의 DXF(55차, 순수 — DOM·GL 없음). 축에 수직인 단면을 그리는 셈(plancut·beyond·roomtext·griddraw)은 그대로 두고, 형상을 평면의 틀로 옮긴 뒤 같은 셈을 쓴다.
 *
 * - 틀: 첫 축 = 평면의 앞(법선), 둘째 = 그 평면 안의 수평선(Z × 법선), 셋째 = 평면을 따라 가장 가파르게 올라가는 쪽. X 단면을 돌린 것과 같은 자리라, 도면의 가로는 평면의 가로이고
 *   길이가 그대로 남는다. 세로 평면이면 셋째 축이 Z라 도면의 세로는 높이이다. 섹션 박스는 상자의 세 축이 틀이다.
 * - 도면 좌표: 모형 원점에서 틀의 축을 따라 잰 값이다. 같은 방향으로 자른 도면들은 서로 맞는다.
 * - 격자 축선은 세로 평면과 상자의 면에만 그린다(기운 평면에서는 축의 세로 면이 비스듬한 선이 된다).
 * - 위에서 본 도면(층 평면과 수평 단면, 69차 levelFrame)은 Z 둘레로만 돌린 틀이다. 높이는 그대로라 snap이 없다: 돌리지 않은 도면과 같은 점을 자른다.
 * - 틀로 옮기면 평면과 겹친 면의 꼭짓점이 반올림만큼 흔들린다. snap(좌표 크기의 2⁻²¹) 안에서 평면 위로 나온 점은 평면에 놓인 것으로 세어, 축에 맞춘 단면과 같은 답을 낸다.
 */
import type { GridLines } from '../contracts';
import type { CutElement, CutMesh, CutOptions } from './plancut';
import { cosSin } from './sectionturn';

export type Frame = readonly (readonly number[])[];

/** 평면의 앞(단위 법선)에서 틀을 만든다. 수평 평면은 null */
export function frameOf(dir: readonly number[]): Frame | null {
  const [x, y, z] = [dir[0]!, dir[1]!, dir[2]!];
  const l = Math.hypot(x, y);
  if (!(l > 1e-9)) return null;
  const right = [0 - y / l, x / l, 0];
  return [[x, y, z], right, z ? [0 - z * right[1]!, z * right[0]!, x * right[1]! - y * right[0]!] : [0, 0, 1]];
}

/** 위에서 본 도면을 deg만큼 돌린 틀: 그 방향이 도면의 오른쪽이 된다(69차) */
export function levelFrame(deg: number): Frame {
  const [c, s] = cosSin(deg);
  return [[c, s, 0], [0 - s, c, 0], [0, 0, 1]];
}

/** 장면의 점(또는 방향)을 틀로 */
export const intoFrame = (F: Frame, p: ArrayLike<number>, i = 0): number[] => F.map((f) => f[0]! * p[i]! + f[1]! * p[i + 1]! + f[2]! * p[i + 2]!);

function turnMesh(F: Frame, m: CutMesh): CutMesh {
  const M = m.matrix ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  return { ...m, matrix: [0, 4, 8, 12].flatMap((c) => [...intoFrame(F, M, c), M[c + 3]!]) };
}

/** 상자의 여덟 꼭짓점을 옮겨 다시 감싼 상자(건너뛸 요소를 고르는 데만 쓴다) */
function turnBox(F: Frame, b: ArrayLike<number>): number[] {
  const all = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => intoFrame(F, [b[k & 1 ? 3 : 0]!, b[k & 2 ? 4 : 1]!, b[k & 4 ? 5 : 2]!]));
  return [Math.min, Math.max].flatMap((f) => [0, 1, 2].map((i) => f(...(all.map((p) => p[i]!) as [number, ...number[]]))));
}

/** 자를 요소들을 틀로 옮긴다(정점은 그대로 나눠 쓰고 행렬만 바뀐다) */
export function turnElements(F: Frame, list: readonly CutElement[]): CutElement[] {
  return list.map((e) => ({ ...e, meshes: e.meshes.map((m) => turnMesh(F, m)), ...(e.bbox && e.bbox.length >= 6 ? { bbox: turnBox(F, e.bbox) } : {}) }));
}

/** 자를 평면(frame이 있는 것)을 틀 안의 축 단면으로. elements는 틀로 옮긴 요소들 */
export function turnCut(cut: CutOptions, elements: readonly CutElement[]): CutOptions {
  const F = cut.frame!;
  const up = F[2]!;
  const level = up[0] === 0 && up[1] === 0;
  let reach = Math.abs(cut.z);
  for (const e of elements) for (let i = 0; i < 6; i++) reach = Math.max(reach, Math.abs(e.bbox?.[i] ?? 0));
  const grids = level ? (cut.grids ?? []).map((g): GridLines => ({ id: g.id, axes: g.axes.map((a) => ({ tag: a.tag, points: a.points.flatMap((_, i) => (i % 3 ? [] : intoFrame(F, a.points, i))) })) })) : [];
  // 수평으로 자르고 상자도 없으면 옮기며 흔들린 좌표가 자르는 자리에 들지 않는다
  const snap = level && (cut.axis ?? 2) === 2 && !cut.clip ? undefined : Math.max(1e-6, reach * 2 ** -21);
  return { ...cut, frame: undefined, shift: intoFrame(F, cut.shift), snap, grids: grids.length ? grids : undefined };
}
