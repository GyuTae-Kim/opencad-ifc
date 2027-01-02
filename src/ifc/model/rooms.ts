/**
 * 방의 마감표(82차)에 쓸 방(IfcSpace)의 자료: 번호와 이름, 파일에 적힌 수량과 마감, 그리고 문이나 창이 하나만 끼워지지 않은 개구부(문 없는 통로 · 문과 옆 창이 함께 쓰는 것). 처음 쓸 때 나눠 받는다. 재는 것은 화면 쪽(src/app/roomgauge.ts).
 *
 * 근거(buildingSMART IFC4 ADD2 TC1 — 모두 읽음):
 * - 「Qto_SpaceBaseQuantities」: GrossPerimeter는 문과 가상의 경계까지 넣은 둘레, NetPerimeter는 그것을 뺀 둘레(걸레받이), GrossWallArea · NetWallArea는 문과 창을 빼지 않은 · 뺀 세로 면의 넓이,
 *   천장의 넓이는 기울었으면 비춘 것이 아니라 그 면의 넓이, FinishCeilingHeight는 마감 바닥에서 매단 천장까지, Height는 위아래 바닥판 사이
 * - 「Pset_SpaceCoveringRequirements」: FloorCovering · WallCovering · CeilingCovering · SkirtingBoard. 그 자리의 IfcCovering을 붙이지 않았을 때 쓰는 값이라, 붙인 마감 요소가 있으면 그것이 먼저다
 * - 「IfcCovering」 · 「IfcCoveringTypeEnum」: IfcRelCoversSpaces로 방에 붙이거나, 제 형상이 있으면 방에 담는다(IfcRelContainedInSpatialStructure). FLOORING 바닥 · CLADDING 벽 · CEILING 천장 · SKIRTINGBOARD 걸레받이
 * - 「IfcSpace」 · 「IfcSpaceTypeEnum」: 방은 IfcRelAggregates로 부분 방이나 방 묶음을 이룬다. 부분이 있는 방은 부분만 준다(같은 넓이를 두 번 더하지 않는다). GFA는 층마다 바깥벽까지 넣은 연면적이라 방이 아니다
 *   PARKING은 차를 세우는 자리인데 드나드는 데(차로)까지 든다(136차 — IFC4.3 판을 읽음): 형만으로는 칸 하나인지 모른다
 * - 「Qto_BuildingStoreyBaseQuantities」(91차 — IFC4.3 판을 읽음): GrossFloorArea는 층의 벽 같은 구조가 차지한 데까지 넣은 바닥, NetFloorArea는 그것을 뺀 쓸 수 있는 바닥, GrossPerimeter는 바깥 둘레.
 *   바깥벽의 어느 면까지인지는 적혀 있지 않다
 */
import type { EntityStore, ExpressId, FloorSaid, RoomCover, RoomFact, RoomList, RoomSaid } from '../../contracts';
import type { GeomOptions } from '../geom';
import { finePoints } from './joinery';
import { enumOf, kindOf } from './plansymbols';
import { materialOf, propEntry } from './psets';
import { typeObjectOf } from './types';
import { modelUnits } from './units';
import { attr, idsOf, isA, nameOf, ref, refs, str, textAttr } from './util';

/** 잰 것마다 견줄 수량의 이름들(앞의 것이 먼저) */
const SAID: Readonly<Record<keyof RoomSaid, readonly string[]>> = {
  floor: ['NetFloorArea', 'GrossFloorArea'],
  around: ['GrossPerimeter'],
  skirt: ['NetPerimeter'],
  height: ['FinishCeilingHeight', 'Height'],
  gross: ['GrossWallArea'],
  net: ['NetWallArea'],
  ceiling: ['GrossCeilingArea', 'NetCeilingArea'],
};
const LENGTHS = new Set<string>(['around', 'skirt', 'height']);
const SETS = ['Qto_SpaceBaseQuantities', 'BaseQuantities'];
/** 층의 수량들 */
const FLOOR_SETS = ['Qto_BuildingStoreyBaseQuantities', 'BaseQuantities'];
const FLOOR_SAID = { gross: 'GrossFloorArea', net: 'NetFloorArea', around: 'GrossPerimeter' } as const;
/** 마감의 자리마다 IfcCovering의 갈래와 방의 속성 이름 */
const COVERS: Readonly<Record<keyof RoomCover, readonly [kind: string, prop: string]>> = {
  floor: ['FLOORING', 'FloorCovering'],
  wall: ['CLADDING', 'WallCovering'],
  ceiling: ['CEILING', 'CeilingCovering'],
  skirting: ['SKIRTINGBOARD', 'SkirtingBoard'],
};

export function roomsOf(store: EntityStore, geom: GeomOptions): RoomList {
  const { area, toMetre } = modelUnits(store);
  const all = [...idsOf(store, 'IfcSpace')];
  const parted = new Set<ExpressId>();
  for (const r of idsOf(store, 'IfcRelAggregates')) {
    const whole = ref(attr(store, r, 'RelatingObject'));
    if (whole && isA(store, whole, 'IfcSpace') && refs(attr(store, r, 'RelatedObjects')).some((p) => isA(store, p, 'IfcSpace'))) parted.add(whole);
  }
  const gross = all.filter((id) => kindOf(store, id, 'PredefinedType') === 'GFA');
  const skip = new Set([...parted, ...gross]);
  // 방마다 붙인 마감 요소
  const laid = new Map<ExpressId, ExpressId[]>();
  const put = (room: ExpressId, list: readonly ExpressId[]): void => {
    if (room && isA(store, room, 'IfcSpace')) for (const c of list) if (isA(store, c, 'IfcCovering') && !laid.get(room)?.includes(c)) laid.get(room)?.push(c) ?? laid.set(room, [c]);
  };
  for (const r of idsOf(store, 'IfcRelCoversSpaces')) put(ref(attr(store, r, 'RelatingSpace')) || ref(attr(store, r, 'RelatedSpace')), refs(attr(store, r, 'RelatedCoverings')));
  for (const r of idsOf(store, 'IfcRelContainedInSpatialStructure')) put(ref(attr(store, r, 'RelatingStructure')), refs(attr(store, r, 'RelatedElements')));
  /** 마감 요소의 이름: 타입의 이름, 없으면 ObjectType · 재질 · 요소의 이름 */
  const called = (id: ExpressId): string => (nameOf(store, typeObjectOf(store, id)) || textAttr(store, id, 'ObjectType') || materialOf(store, id)?.name || nameOf(store, id)).trim();
  const rooms = all.filter((id) => !skip.has(id)).map((id): RoomFact => {
    const said: RoomSaid = {};
    for (const [key, names] of Object.entries(SAID) as [keyof RoomSaid, readonly string[]][]) {
      const long = LENGTHS.has(key);
      const list = names.flatMap((name) => {
        // 넓이는 평면의 글(plansymbols.ts)처럼 어느 세트에서나, 길이는 수량 세트에서만(Height는 다른 속성의 이름이기도 하다)
        const e = SETS.reduce((m, set) => m ?? propEntry(store, id, set, name), undefined as ReturnType<typeof propEntry>) ?? (long ? undefined : propEntry(store, id, '*', name));
        return e && e.unitType === (long ? 'LENGTHUNIT' : 'AREAUNIT') && e.norm! > 0 ? [{ name, value: e.norm! * (long ? toMetre : area.toSI) }] : [];
      });
      // 바닥은 평면에 적는 하나만
      if (list.length) said[key] = key === 'floor' ? list.slice(0, 1) : list;
    }
    const covers: RoomCover = {};
    const drawn: (keyof RoomCover)[] = [];
    for (const [key, [kind, prop]] of Object.entries(COVERS) as [keyof RoomCover, readonly [string, string]][]) {
      const own = (laid.get(id) ?? []).filter((c) => kindOf(store, c, 'PredefinedType') === kind);
      const names = [...new Set(own.map(called).filter(Boolean))];
      const text = names.length ? names.join(' · ') : (propEntry(store, id, '*', prop)?.label ?? '').trim();
      if (text) covers[key] = text;
      if (names.length && own.some((c) => ref(attr(store, c, 'Representation')))) drawn.push(key);
    }
    const outside = ['PredefinedType', 'InteriorOrExteriorSpace'].some((a) => enumOf(store, id, a) === 'EXTERNAL');
    return { id, number: str(attr(store, id, 'Name')).trim(), name: str(attr(store, id, 'LongName')).trim(), said, covers, ...(drawn.length ? { drawn } : {}), ...(outside ? { outside } : {}), ...(kindOf(store, id, 'PredefinedType') === 'PARKING' ? { parking: true as const } : {}) };
  });
  // 문이나 창이 하나만 든 것은 창호표의 자료(joinery.ts)에 있다
  const holes = !rooms.length ? [] : [...idsOf(store, 'IfcRelVoidsElement')].flatMap((r) => {
    const [wall, id] = [ref(attr(store, r, 'RelatingBuildingElement')), ref(attr(store, r, 'RelatedOpeningElement'))];
    if (!id || !isA(store, wall, 'IfcWall')) return [];
    const fills = [...store.relationsOf(id, 'IfcRelFillsElement')].filter((f) => ref(attr(store, f, 'RelatingOpeningElement')) === id).length;
    return fills === 1 ? [] : [{ id, wall, fills }];
  });
  const made = holes.length ? finePoints(store, geom, holes.map((h) => h.id)) : [];
  const floors = [...idsOf(store, 'IfcBuildingStorey')].flatMap((id) => {
    const said: FloorSaid = {};
    for (const [key, name] of Object.entries(FLOOR_SAID) as [keyof FloorSaid, string][]) {
      const long = key === 'around';
      const e = FLOOR_SETS.reduce((m, set) => m ?? propEntry(store, id, set, name), undefined as ReturnType<typeof propEntry>);
      if (e && e.unitType === (long ? 'LENGTHUNIT' : 'AREAUNIT') && e.norm! > 0) said[key] = e.norm! * (long ? toMetre : area.toSI);
    }
    return Object.keys(said).length ? [{ id, said }] : [];
  });
  return {
    rooms,
    floors,
    entrances: [...idsOf(store, 'IfcBuildingStorey')].filter((id) => propEntry(store, id, 'Pset_BuildingStoreyCommon', 'EntranceLevel')?.bool === true),
    parted: parted.size,
    gross: gross.length,
    holes: holes.flatMap(({ wall, fills }, i) => (made[i] ? [{ wall, fills, points: made[i] }] : [])),
    areaUnit: { symbol: area.symbol, toSI: area.toSI },
  };
}
