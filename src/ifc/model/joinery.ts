/**
 * 창호표와 평면의 번호(80차)에 쓸 문과 창의 자료: 종류를 가르는 글과 여는 방식, 적힌 크기, 배치의 축, 그 문이나 창만 든 개구부의 점들. 처음 쓸 때 나눠 받는다. 재고 묶는 것은 화면 쪽(src/app/joinery.ts).
 *
 * 근거(buildingSMART IFC4 ADD2 TC1): 「IfcDoor」(20차에 읽음)와 「IfcWindow」(읽음) — OverallWidth · OverallHeight는 문선까지가 아니라 개구부의 크기이고, 적지 않았으면 끼운 개구부의 형상에서 얻는다. 폭은 배치의 X,
 *   높이는 Z이고 창짝은 +Y 쪽으로 열린다. Tag는 요소 하나하나의 식별자다(일련번호나 자리 번호).
 * - 타입: 타입 객체의 이름, 타입 객체가 없거나 이름이 비었으면 ObjectType
 * - 여는 방식: 문은 OperationType(plansymbols.ts와 같은 규칙), 창은 나눈 꼴(PartitioningType — IFC2X3은 IfcWindowStyle의 OperationType)과 창짝마다의 방식(IfcWindowPanelProperties)
 * - 원호는 한 바퀴를 720토막으로 나눠 잰다(81차): 그리는 그물은 12 ~ 64토막이라 꼭대기에 꼭짓점이 없으면 지름 1000인 둥근 창이 1000×998, 폭 2400인 아치 창이 3 mm 낮게 나왔다. 720토막이면 반지름 5 m에서 0.05 mm다
 * - 개구부 하나에 둘 넘게 끼웠으면(문과 옆 창) 그 크기는 어느 것의 것도 아니라 주지 않는다. 다른 문이나 창을 이루는 부품인 문과 창은 따로 세지 않는다
 */
import type { EntityStore, ExpressId, Joinery, JoineryList } from '../../contracts';
import { shapeSamples } from '../compare';
import type { GeomOptions } from '../geom';
import { enumOf, kindOf, leftShare } from './plansymbols';
import { typeSetIds } from './psets';
import { wholeOf } from './spatial';
import { typeObjectOf } from './types';
import { attr, idsOf, isA, nameOf, numOf, ref, textAttr } from './util';

/** 원 한 바퀴의 토막(맨 위 주석) */
const ROUND = 720;

/** 요소가 끼워진 개구부(혼자 끼워졌을 때만) */
function openingOf(store: EntityStore, id: ExpressId): ExpressId {
  const over = (of: ExpressId, name: string): ExpressId[] => [...store.relationsOf(of, 'IfcRelFillsElement')].filter((r) => ref(attr(store, r, name)) === of);
  const hole = ref(attr(store, over(id, 'RelatedBuildingElement')[0] ?? 0, 'RelatingOpeningElement'));
  return hole && over(hole, 'RelatingOpeningElement').length === 1 ? hole : 0;
}

/** 점들에서 방향(셋씩)마다 가장 멀리 나온 점 둘씩 */
function farthest(P: readonly number[], axes: readonly number[]): number[] {
  const out: number[] = [];
  for (let a = 0; a + 2 < axes.length; a += 3) {
    const at = (i: number): number => axes[a]! * P[i]! + axes[a + 1]! * P[i + 1]! + axes[a + 2]! * P[i + 2]!;
    let [lo, hi] = [0, 0];
    for (let i = 3; i + 2 < P.length; i += 3) {
      const v = at(i);
      if (v < at(lo)) lo = i;
      if (v > at(hi)) hi = i;
    }
    for (const i of [lo, hi]) out.push(P[i]!, P[i + 1]!, P[i + 2]!);
  }
  return out;
}

/** matrixOf: 요소 배치의 세계 행렬(열 우선 4×4 — 방향만 쓴다. 풀지 못하면 null), toMetre: 모형 길이 단위의 m 배율 */
export function joineryOf(store: EntityStore, geom: GeomOptions, matrixOf: (id: ExpressId) => ArrayLike<number> | null, toMetre: number): JoineryList {
  const whole = wholeOf(store);
  const fits = (id: ExpressId): boolean => isA(store, id, 'IfcDoor') || isA(store, id, 'IfcWindow');
  const holes: ExpressId[] = [];
  const own: number[] = [];
  const items = [...idsOf(store, 'IfcDoor'), ...idsOf(store, 'IfcWindow')].flatMap((id): Joinery[] => {
    if (whole(id).some(fits)) return [];
    const door = isA(store, id, 'IfcDoor');
    const type = typeObjectOf(store, id);
    const panels = door ? [] : typeSetIds(store, type).filter((s) => isA(store, s, 'IfcWindowPanelProperties')).map((s) => enumOf(store, s, 'OperationType'));
    const m = matrixOf(id);
    const hole = openingOf(store, id);
    if (hole) own.push(holes.push(hole) - 1);
    else own.push(-1);
    const size = (name: string): number => Math.max(0, numOf(attr(store, id, name)) * toMetre || 0);
    return [{
      id,
      door,
      type: (nameOf(store, type) || textAttr(store, id, 'ObjectType')).trim(),
      typeId: type,
      tag: textAttr(store, id, 'Tag').trim(),
      operation: (!door && kindOf(store, id, 'PartitioningType')) || kindOf(store, id, 'OperationType'),
      panels: panels.filter((p) => p && p !== 'NOTDEFINED').sort(),
      split: leftShare(store, type),
      width: size('OverallWidth'),
      height: size('OverallHeight'),
      ...(m ? { axes: [0, 1, 2, 4, 5, 6, 8, 9, 10].map((i) => m[i]!) } : {}),
    }];
  });
  const shift = geom.shift ?? [0, 0, 0];
  const fine = { ...geom, arcLeast: ROUND };
  /** 요소마다 형상의 점들(장면 좌표) */
  const pointsOf = (ids: readonly ExpressId[]): (number[] | undefined)[] => {
    const { points, shapes } = shapeSamples(store, ids, fine);
    return shapes.map((s) => (s && s.to > s.from ? Array.from({ length: s.to - s.from }, (_, k) => points[s.from + k]! + s.origin[k % 3]! - shift[k % 3]!) : undefined));
  };
  const cut = holes.length ? pointsOf(holes) : [];
  items.forEach((x, i) => {
    const p = cut[own[i]!];
    if (p) x.opening = p;
  });
  const bare = items.filter((x) => !x.opening);
  if (bare.length) pointsOf(bare.map((x) => x.id)).forEach((p, i) => p && (bare[i]!.rim = farthest(p, [...(bare[i]!.axes ?? []), 0, 0, 1])));
  return { items, curtains: idsOf(store, 'IfcCurtainWall').length };
}
