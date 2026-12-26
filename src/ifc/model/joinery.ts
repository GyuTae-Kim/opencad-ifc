/**
 * 창호표와 평면의 번호(80차)에 쓸 문과 창의 자료: 종류를 가르는 글과 여는 방식, 적힌 크기, 배치의 축, 그 문이나 창만 든 개구부의 점들. 처음 쓸 때 나눠 받는다. 재고 묶는 것은 화면 쪽(src/app/joinery.ts).
 *
 * 근거(buildingSMART IFC4 ADD2 TC1): 「IfcDoor」(20차에 읽음)와 「IfcWindow」(읽음) — OverallWidth · OverallHeight는 문선까지가 아니라 개구부의 크기이고, 적지 않았으면 끼운 개구부의 형상에서 얻는다. 폭은 배치의 X,
 *   높이는 Z이고 창짝은 +Y 쪽으로 열린다. Tag는 요소 하나하나의 식별자다(일련번호나 자리 번호).
 * - 타입: 타입 객체의 이름, 타입 객체가 없거나 이름이 비었으면 ObjectType
 * - 여는 방식: 문은 OperationType(plansymbols.ts와 같은 규칙), 창은 나눈 꼴(PartitioningType — IFC2X3은 IfcWindowStyle의 OperationType)과 창짝마다의 방식(IfcWindowPanelProperties)
 * - 원호는 한 바퀴를 720토막으로 나눠 잰다(81차): 그리는 그물은 12 ~ 64토막이라 꼭대기에 꼭짓점이 없으면 지름 1000인 둥근 창이 1000×998, 폭 2400인 아치 창이 3 mm 낮게 나왔다. 720토막이면 반지름 5 m에서 0.05 mm다
 * - 나가는 문(96차 — 「Pset_DoorCommon」, IFC4.3에서 읽음): FireExit는 불이 났을 때 나가는 데로 쓰는 것인지, IsExternal은 바깥에 쓰는 것인지다. 지나는 폭의 속성은 이 세트에 없다
 * - 유리와 여는 넓이(97차 설계 점검표 — 「Pset_WindowCommon」과 「IfcWindowPanelOperationEnum」, IFC4.3에서 읽음): GlazingAreaFraction은 끼운 것의 온 넓이에 견준 유리의 몫이다(1보다 크면 읽지 않는다 — 백분율로 적은 것인지 알 수 없다).
 *   창짝마다의 방식이 모두 적혀 있을 때만 여는 몫을 준다: 경첩이나 축으로 여는 것과 떼어 내는 것은 온 넓이, FIXEDCASEMENT는 0, 두 짝이 다 미닫이면 절반이다. 섞였거나 미닫이가 두 짝이 아니면 창짝의 폭과 레일의 수를 몰라 주지 않는다
 * - 개구부 하나에 둘 넘게 끼웠으면(문과 옆 창) 그 크기는 어느 것의 것도 아니라 주지 않는다. 다른 문이나 창을 이루는 부품인 문과 창은 따로 세지 않는다
 */
import type { EntityStore, ExpressId, Joinery, JoineryList } from '../../contracts';
import { shapeSamples } from '../compare';
import type { GeomOptions } from '../geom';
import { enumOf, kindOf, leftShare } from './plansymbols';
import { propEntry, typeSetIds } from './psets';
import { wholeOf } from './spatial';
import { typeObjectOf } from './types';
import { attr, idsOf, isA, nameOf, numOf, ref, textAttr } from './util';

/** 원 한 바퀴의 토막(맨 위 주석) */
const ROUND = 720;

/** 나눈 꼴마다의 창짝의 수 */
const PANELS: Readonly<Record<string, number>> = { SINGLE: 1, DOUBLE: 2, TRIPLE: 3 };
/** 창에서 열리는 넓이의 몫(맨 위 주석). 모르면 undefined */
function openShare(partition: string, panels: readonly string[]): number | undefined {
  const many = PANELS[partition.split('_')[0]!];
  if (!panels.length || (many !== undefined && many !== panels.length)) return undefined;
  if (panels.every((p) => p === 'FIXEDCASEMENT')) return 0;
  if (panels.every((p) => /^(SIDEHUNG|TILTANDTURN|TOPHUNG|BOTTOMHUNG|PIVOT|REMOVABLE)/.test(p))) return 1;
  return panels.length === 2 && panels.every((p) => p.startsWith('SLIDING')) ? 0.5 : undefined;
}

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

/** 요소마다 형상의 점들(장면 좌표). 원호는 잘게 나눈다 */
export function finePoints(store: EntityStore, geom: GeomOptions, ids: readonly ExpressId[]): (number[] | undefined)[] {
  const shift = geom.shift ?? [0, 0, 0];
  const { points, shapes } = shapeSamples(store, ids, { ...geom, arcLeast: ROUND });
  return shapes.map((s) => (s && s.to > s.from ? Array.from({ length: s.to - s.from }, (_, k) => points[s.from + k]! + s.origin[k % 3]! - shift[k % 3]!) : undefined));
}
/** 점들이 세로로 곧게 민 기둥인지: 맨 아래와 맨 위에만 있고 두 끝의 평면 자리가 같다. 어느 높이에서 잘라도 폭이 같다 */
function upright(P: readonly number[]): boolean {
  const zs = P.filter((_, i) => i % 3 === 2);
  const [lo, hi] = [zs.reduce((m, v) => Math.min(m, v)), zs.reduce((m, v) => Math.max(m, v))];
  const [low, high] = [new Set<string>(), new Set<string>()];
  for (let i = 0; i + 2 < P.length; i += 3) {
    const end = Math.abs(P[i + 2]! - lo) <= FLAT ? low : Math.abs(P[i + 2]! - hi) <= FLAT ? high : null;
    if (!end) return false;
    end.add([P[i]!, P[i + 1]!].map((v) => Math.round(v / FLAT / 4)).join());
  }
  return low.size === high.size && [...low].every((k) => high.has(k));
}
/** 같은 자리로 보는 차이(m) */
const FLAT = 5e-5;
/**
 * 벽들에 뚫린 개구부 가운데 높이마다 폭이 다를 수 있는 것(82차 — 층 평면의 치수가 가장 넓은 폭을 적는다): 벽의 id와 창호표의 것과 같은 점들. 근거: 명세 「IfcRelVoidsElement」(읽음) — 요소에서 개구부를 뺀다.
 * 일의 양: 그 벽들의 개구부마다 형상 하나
 */
export function wallHoles(store: EntityStore, geom: GeomOptions, ids: Iterable<ExpressId>): { id: ExpressId; points: number[] }[] {
  const own = [...ids].filter((id) => store.has(id) && isA(store, id, 'IfcWall')).flatMap((id) =>
    [...store.relationsOf(id, 'IfcRelVoidsElement')].flatMap((r) => (ref(attr(store, r, 'RelatingBuildingElement')) === id ? [{ id, hole: ref(attr(store, r, 'RelatedOpeningElement')) }] : [])).filter((x) => x.hole),
  );
  if (!own.length) return [];
  const made = finePoints(store, geom, own.map((x) => x.hole));
  return own.flatMap(({ id }, i) => (made[i] && !upright(made[i]) ? [{ id, points: made[i] }] : []));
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
    const operation = (!door && kindOf(store, id, 'PartitioningType')) || kindOf(store, id, 'OperationType');
    const [set, opens] = [door ? 'Pset_DoorCommon' : 'Pset_WindowCommon', door ? undefined : openShare(operation, panels)];
    const [outer, glazed] = [propEntry(store, id, set, 'IsExternal')?.bool, propEntry(store, id, set, 'GlazingAreaFraction')?.norm];
    const size = (name: string): number => Math.max(0, numOf(attr(store, id, name)) * toMetre || 0);
    return [{
      id,
      door,
      type: (nameOf(store, type) || textAttr(store, id, 'ObjectType')).trim(),
      typeId: type,
      tag: textAttr(store, id, 'Tag').trim(),
      operation,
      panels: panels.filter((p) => p && p !== 'NOTDEFINED').sort(),
      split: leftShare(store, type),
      width: size('OverallWidth'),
      height: size('OverallHeight'),
      ...(door ? ((exit) => (typeof exit === 'boolean' ? { exit } : {}))(propEntry(store, id, set, 'FireExit')?.bool) : {}),
      ...(typeof outer === 'boolean' ? { outer } : {}),
      ...(typeof glazed === 'number' && glazed >= 0 && glazed <= 1 ? { glazed } : {}),
      ...(opens === undefined ? {} : { opens }),
      ...(m ? { axes: [0, 1, 2, 4, 5, 6, 8, 9, 10].map((i) => m[i]!) } : {}),
    }];
  });
  const pointsOf = (ids: readonly ExpressId[]): (number[] | undefined)[] => finePoints(store, geom, ids);
  const cut = holes.length ? pointsOf(holes) : [];
  items.forEach((x, i) => {
    const p = cut[own[i]!];
    if (p) x.opening = p;
  });
  const bare = items.filter((x) => !x.opening);
  if (bare.length) pointsOf(bare.map((x) => x.id)).forEach((p, i) => p && (bare[i]!.rim = farthest(p, [...(bare[i]!.axes ?? []), 0, 0, 1])));
  return { items, curtains: idsOf(store, 'IfcCurtainWall').length };
}
