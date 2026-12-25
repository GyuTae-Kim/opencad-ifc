/**
 * 층 평면 DXF의 덧그림 자료(36차부터 방의 번호·이름·면적도, 20차 — README 「아직 안 되는 것」 문 열림 호 · 절단 평면 위쪽): 보이는 요소 가운데 여닫이·미닫이·접이(22차) 문의 여는 방식·너비·배치 축과,
 * 절단 높이 위를 파선으로 그릴 보·지붕. 73차부터 묻는 것에 층이 있으면 그 층에 적힌 높이도, 78차부터 설비 요소(IfcDistributionElement와 그 아래)도. 그리는 셈은 화면 쪽(src/app/doorswing.ts·dxf.ts)이 한다.
 *
 * 근거: buildingSMART IFC4 ADD2 TC1 「IfcDoor」·「IfcDoorTypeOperationEnum」(IFC2X3은 IfcDoorStyle·IfcDoorStyleOperationEnum — 이름이 같다).
 * - 여는 방식은 타입(IfcDoorType·IfcDoorStyle)의 OperationType, 타입이 정하지 않았으면 문의 OperationType(「타입이 없을 때만 문의 값을 쓴다」).
 *   결정(2026-12-22 — 원칙: 파일이 적은 뜻을 버리지 않음): 타입이 NOTDEFINED인데 문이 스스로 여는 방식을 적었으면 문의 값을 쓴다.
 * - 여닫이 문짝은 늘 문 배치의 +Y 쪽으로 열리고, 왼쪽·오른쪽은 +Y를 바라볼 때다. OverallWidth는 배치의 X 방향 길이.
 */
import type { DoorSwing, EntityStore, ExpressId, PlanSymbols } from '../../contracts';
import { StepEnum } from '../../kernel/part21';
import { propEntry, typeSetIds } from './psets';
import { isStorey, storeyHeights } from './spatial';
import { typeObjectOf } from './types';
import { modelUnits } from './units';
import { attr, isA, numOf, ref, refs, str } from './util';

export const enumOf = (store: EntityStore, id: ExpressId, name: string): string => {
  const v = id ? attr(store, id, name) : undefined;
  return v instanceof StepEnum ? v.value : '';
};

/** 종류(OperationType·PredefinedType): 타입이 정한 값, 타입이 없거나 NOTDEFINED면 요소의 값 */
export const kindOf = (store: EntityStore, id: ExpressId, name: string): string => {
  const set = enumOf(store, typeObjectOf(store, id), name);
  return (set !== 'NOTDEFINED' && set) || enumOf(store, id, name);
};

/** 두 짝 문의 왼쪽 짝 너비 비(IfcDoorPanelProperties의 PanelPosition LEFT·RIGHT와 PanelWidth). 한쪽만 적었으면 나머지, 없으면 반반 */
export function leftShare(store: EntityStore, type: ExpressId): number {
  for (const set of typeSetIds(store, type)) {
    if (!isA(store, set, 'IfcDoorPanelProperties')) continue;
    const w = numOf(attr(store, set, 'PanelWidth'));
    const at = enumOf(store, set, 'PanelPosition');
    if (w > 0 && w < 1 && (at === 'LEFT' || at === 'RIGHT')) return at === 'LEFT' ? w : 1 - w;
  }
  return 0.5;
}

/** 위쪽에 파선으로 그릴 것인지: 보(IfcBeam)와 지붕(IfcRoof), 지붕 슬래브(PredefinedType ROOF — 타입이 정했으면 타입의 것), 보나 지붕을 이루는 부재(보의 부품은 87차부터 — 판을 붙인 보는 제 형상이 없고 부품에만 있다) */
function isAbove(store: EntityStore, id: ExpressId): boolean {
  if (isA(store, id, 'IfcSlab') && kindOf(store, id, 'PredefinedType') === 'ROOF') return true;
  for (let cur = id, guard = 0; cur && guard < 64; guard++) {
    if (isA(store, cur, 'IfcRoof') || isA(store, cur, 'IfcBeam')) return true;
    const rel: ExpressId | undefined = [...store.relationsOf(cur, 'IfcRelAggregates')].find((r) => refs(attr(store, r, 'RelatedObjects')).includes(cur));
    cur = rel ? ref(attr(store, rel, 'RelatingObject')) : 0;
  }
  return false;
}

/**
 * 방의 바닥 면적: 순면적(NetFloorArea)이 먼저, 없으면 총면적(GrossFloorArea) — 명세 「Qto_SpaceBaseQuantities」의 이름(IFC2X3 BaseQuantities도 같은 이름).
 * 넓이 단위가 붙은 0보다 큰 값만
 */
function floorArea(store: EntityStore, id: ExpressId): { name: string; text: string } | undefined {
  for (const name of ['NetFloorArea', 'GrossFloorArea']) {
    const e = propEntry(store, id, '*', name);
    if (e && e.unitType === 'AREAUNIT' && e.norm! > 0) return { name, text: e.label };
  }
  return undefined;
}

/** matrixOf: 요소 배치의 세계 행렬(열 우선 4×4 — 방향만 쓴다. 풀지 못하면 null), toMetre: 모형 길이 단위의 m 배율 */
export function planSymbols(store: EntityStore, ids: Iterable<ExpressId>, matrixOf: (id: ExpressId) => ArrayLike<number> | null, toMetre: number): PlanSymbols {
  const doors: DoorSwing[] = [];
  const overhead: ExpressId[] = [];
  const rooms: NonNullable<PlanSymbols['rooms']> = [];
  const storeys: ExpressId[] = [];
  const services: ExpressId[] = [];
  for (const id of ids) {
    if (!store.has(id)) continue;
    if (isA(store, id, 'IfcDoor')) {
      const operation = kindOf(store, id, 'OperationType');
      const m = /SWING|SLIDING|FOLDING/.test(operation) ? matrixOf(id) : null;
      if (!m) continue;
      const width = numOf(attr(store, id, 'OverallWidth')) * toMetre;
      doors.push({ id, operation, width: width > 0 ? width : 0, split: leftShare(store, typeObjectOf(store, id)), x: [m[0]!, m[1]!], y: [m[4]!, m[5]!] });
    } else if (isA(store, id, 'IfcSpace')) {
      const area = floorArea(store, id);
      rooms.push({ id, number: str(attr(store, id, 'Name')).trim(), name: str(attr(store, id, 'LongName')).trim(), ...(area ? { area } : {}) });
    } else if (isStorey(store, id)) storeys.push(id);
    else if (isA(store, id, 'IfcDistributionElement')) services.push(id);
    else if (isAbove(store, id)) overhead.push(id);
  }
  const out: PlanSymbols = { doors, overhead: Uint32Array.from(overhead) };
  if (rooms.length) {
    const { symbol, toSI } = modelUnits(store).area;
    Object.assign(out, { rooms, areaUnit: { symbol, toSI } });
  }
  if (services.length) out.services = Uint32Array.from(services);
  if (storeys.length) out.levels = storeyHeights(store, storeys);
  return out;
}
