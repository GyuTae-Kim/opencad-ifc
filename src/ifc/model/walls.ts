/**
 * 벽 종류표(83차)에 쓸 벽(IfcWall과 그 아래)에 적힌 것: 타입의 이름, 켜의 구성, 수량. 형상은 src/worker/quantity.ts가 함께 주고, 재고 묶는 것은 화면 쪽(src/app/wallgauge.ts · walltypes.ts)이다.
 *
 * 근거(buildingSMART IFC4 ADD2 TC1):
 * - 「Pset_WallCommon」(83차에 읽음): Reference는 이 프로젝트에서 그 벽 종류를 부르는 이름이고(보기 「A-1」), 타입 객체를 쓰지 못하는 프로그램이 타입의 이름 대신 적는다
 * - 「IfcMaterialLayer」(83차에 읽음): 재질을 적지 않은 켜는 공기층이 아니라 재질을 말하지 않은 것이다. 두께 0은 방습지 같은 막이고 형상에 없을 수 있다. 켜의 갈래(Category)는 안팎을 가리지 않고 「Finish」라, 어느 쪽이 바깥인지 말하지 않는다
 * - 「Qto_WallBaseQuantities」(67차에 읽음): Length는 벽의 중심선을 따라 잰 길이, GrossSideArea · NetSideArea는 벽 가운데 평면에서 본 넓이이고 개구부를 빼지 않은 것 · 뺀 것이다
 * - 다른 벽을 이루는 부품인 벽은 따로 세지 않는다. 제 형상이 없는 벽은 부품들의 형상이 그 벽이다
 */
import type { EntityStore, ExpressId, WallFact, WallSaid } from '../../contracts';
import { materialForm } from './materialform';
import { propEntry } from './psets';
import { wholeOf } from './spatial';
import { typeObjectOf } from './types';
import { modelUnits } from './units';
import { attr, idsOf, isA, nameOf, ref, refs, textAttr } from './util';

const SETS = ['Qto_WallBaseQuantities', 'BaseQuantities'];
const SAID: Readonly<Record<keyof WallSaid, readonly [name: string, unit: string]>> = {
  long: ['Length', 'LENGTHUNIT'],
  thick: ['Width', 'LENGTHUNIT'],
  gross: ['GrossSideArea', 'AREAUNIT'],
  net: ['NetSideArea', 'AREAUNIT'],
  volume: ['NetVolume', 'VOLUMEUNIT'],
};

/** 요소에 적힌 수량들(m · m² · m³). sets는 먼저 볼 세트의 차례, names는 [수량의 이름, 단위의 갈래] */
export function saidIn<K extends string>(store: EntityStore, id: ExpressId, sets: readonly string[], names: Readonly<Record<K, readonly [name: string, unit: string]>>): Partial<Record<K, number>> {
  const { length, area, volume } = modelUnits(store);
  const scale: Readonly<Record<string, number>> = { LENGTHUNIT: length.toSI, AREAUNIT: area.toSI, VOLUMEUNIT: volume.toSI };
  const said: Partial<Record<K, number>> = {};
  for (const [key, [name, unit]] of Object.entries(names) as [K, readonly [string, string]][]) {
    const e = sets.reduce((m, set) => m ?? propEntry(store, id, set, name), undefined as ReturnType<typeof propEntry>);
    if (e && e.unitType === unit && e.norm! > 0) said[key] = e.norm! * (e.scale?.toSI ?? scale[unit]!);
  }
  return said;
}
/** 요소에 적힌 켜(두께는 m)나, 켜가 아닌 재질의 이름들 */
export function stuffIn(store: EntityStore, id: ExpressId): Pick<WallFact, 'layers' | 'materials'> {
  const form = materialForm(store, id);
  const { toMetre } = modelUnits(store);
  return {
    layers: form?.k === 'layers' ? form.layers.map(({ name, word, thick }) => ({ name, ...(word ? { word } : {}), thick: thick * toMetre })) : [],
    materials: !form || form.k === 'layers' ? [] : form.k === 'one' ? [form.name] : form.k === 'parts' ? form.parts.map((p) => p.name) : form.names,
  };
}

export function wallFacts(store: EntityStore): WallFact[] {
  const whole = wholeOf(store);
  return [...idsOf(store, 'IfcWall')].filter((id) => !whole(id).some((w) => isA(store, w, 'IfcWall'))).map((id): WallFact => ({ id, ...namesIn(store, id, 'Pset_WallCommon'), ...stuffIn(store, id), said: saidIn(store, id, SETS, SAID) }));
}
/** 타입의 이름(타입이 없으면 ObjectType)과, 프로젝트가 그 종류를 부르는 이름(세트 set의 Reference) */
export const namesIn = (store: EntityStore, id: ExpressId, set: string): Pick<WallFact, 'type' | 'reference'> => ({
  type: (nameOf(store, typeObjectOf(store, id)) || textAttr(store, id, 'ObjectType')).trim(),
  reference: (propEntry(store, id, set, 'Reference')?.label ?? '').trim(),
});

/** 요소를 이루는 부품들(부품의 부품까지) */
export function piecesOf(store: EntityStore, id: ExpressId, depth = 0): ExpressId[] {
  if (depth > 6) return [];
  return [...store.relationsOf(id, 'IfcRelAggregates')].filter((r) => ref(attr(store, r, 'RelatingObject')) === id).flatMap((r) => refs(attr(store, r, 'RelatedObjects'))).flatMap((p) => [p, ...piecesOf(store, p, depth + 1)]);
}
