/**
 * 파일에 적힌 방화의 값(106차 방화구획도): 요소마다의 등급과 구획을 이루는 것인지, 채움과 방화 댐퍼, 아무것도 끼우지 않은 개구부의 점들. 구획을 짓고 뚫린 데를 찾는 셈은 화면 쪽(src/app/firegauge.ts)이 한다.
 *
 * 근거(buildingSMART IFC4.3에서 읽음): 「Pset_WallCommon」 — FireRating은 나라의 분류로 적은 글(IfcLabel), Compartmentation은 방화구획으로 쓰는 것인지(TRUE · FALSE). 「Pset_OpeningElementCommon」 — FireRating은 개구부를 채우는 것에 요구하는 등급. ProtectedOpening은 이름만 있고 뜻은 적혀 있지 않아, 채운 개구부라는 뜻으로 읽었다.
 * - 등급은 어느 속성 세트에 적혔든 이름이 FireRating이나 「Fire Rating」이면 읽는다(「Pset_DoorCommon」 · 「Pset_SlabCommon」 …과 프로그램마다의 세트). 형식에 적힌 것도 읽는다(psets.ts propEntry)
 * - 방화 댐퍼는 IfcDamper의 종류(PredefinedType)가 FIREDAMPER나 FIRESMOKEDAMPER인 것이다. IFC2X3에는 IfcDamper가 없어 형식(IfcDamperType)으로 안다
 * - 방화구획의 존(107차 — 「IfcZone」, IFC4.3.2에서 읽음): 방화구획이면 ObjectType에 FireCompartment를 권하고, 존에는 다른 존도 들 수 있다. 바로 든 방이 먼저고 속의 존에 든 방이 다음이며, 한 방이 둘에 들었으면 파일에서 앞선 것이다
 * - 공간 구역(108차 — 「IfcSpatialZone」 · 「IfcSpatialZoneTypeEnum」, IFC4.3에서 읽음): 종류가 FIRESAFETY면 방화구획("a fire safety zone, or fire compartment")이고, 방은 IfcRelReferencedInSpatialStructure로 가리킨다. 저만의 형상만 있고 방을 가리키지 않은 구역은 어느 방인지 말하지 않으니 그 수만 센다.
 *   한 방이 존과 공간 구역에 모두 들었으면 존의 이름이다: 앱이 적는 것이 존이라 나중에 적은 것일 때가 많다
 * - 채움은 따로 정한 클래스가 없어 이름이나 형식의 이름으로 안다(STOP). 짐작이므로 화면에서 그렇다고 말한다
 */
import type { EntityStore, ExpressId, FireFacts } from '../../contracts';
import type { GeomOptions } from '../geom';
import { finePoints } from './joinery';
import { enumOf, kindOf } from './plansymbols';
import { propEntry } from './psets';
import { groupMembers } from './relations';
import { typeObjectOf } from './types';
import { attr, idsOf, isA, isFireSpace, isFireZone, nameOf, ref, refs, textAttr } from './util';

const NAMES = ['FireRating', 'Fire Rating'] as const;
/** 소리를 막는 값(118차): 「Pset_WallCommon」 AcousticRating — 나라의 건축 규정에 따른 분류이고 소리를 막는 정도를 지수로 적는다(IfcLabel) */
const SOUNDS = ['AcousticRating', 'Acoustic Rating'] as const;
const WANTED = /^(Fire ?Rating|Acoustic ?Rating|Compartmentation|ProtectedOpening)$/i;
/** 관통부의 채움을 이르는 말들 */
const STOP = /(방화|내화|차염)\s*(채움|충전|실란트|실링|코킹|폼|시트)|fire\s*-?\s*(stop|seal|barrier\s+pillow)|brandschott|abschottung|brandschutzmanschette|防火\s*(封堵|区画貫通|措置)|耐火\s*(パテ|仕切|充填)/i;
const DAMPER = /^(FIRE|FIRESMOKE)DAMPER$/;

export function fireFacts(store: EntityStore, geom: GeomOptions): FireFacts {
  // 그런 속성이 하나도 없으면 요소마다 묻지 않는다
  const told = [...idsOf(store, 'IfcPropertySingleValue')].some((p) => WANTED.test(nameOf(store, p)));
  const said: FireFacts['said'] = [];
  const guard = new Map<ExpressId, { rating?: string; guard?: boolean }>();
  for (const id of idsOf(store, 'IfcElement')) {
    const said_ = (names: readonly string[]): string => (told ? names.reduce<string>((s, name) => s || (propEntry(store, id, '*', name)?.label ?? '').trim(), '') : '');
    const [rating, sound] = [said_(NAMES), said_(SOUNDS)];
    if (isA(store, id, 'IfcFeatureElement')) {
      const open = told ? propEntry(store, id, '*', 'ProtectedOpening')?.bool : undefined;
      if (rating || typeof open === 'boolean') guard.set(id, { ...(rating ? { rating } : {}), ...(typeof open === 'boolean' ? { guard: open } : {}) });
      continue;
    }
    const line = told ? propEntry(store, id, '*', 'Compartmentation')?.bool : undefined;
    const type = typeObjectOf(store, id);
    const damper = (isA(store, id, 'IfcDamper') || isA(store, type, 'IfcDamperType')) && DAMPER.test(kindOf(store, id, 'PredefinedType') || enumOf(store, type, 'PredefinedType'));
    const stop = STOP.test([nameOf(store, id), textAttr(store, id, 'ObjectType'), nameOf(store, type)].join(' '));
    if (rating || sound || typeof line === 'boolean' || damper || stop) said.push({ id, ...(rating ? { rating } : {}), ...(sound ? { sound } : {}), ...(typeof line === 'boolean' ? { line } : {}), ...(damper ? { damper: true as const } : {}), ...(stop ? { stop: true as const } : {}) });
  }
  const rels = [...idsOf(store, 'IfcRelVoidsElement')].flatMap((r) => {
    const [host, id] = [ref(attr(store, r, 'RelatingBuildingElement')), ref(attr(store, r, 'RelatedOpeningElement'))];
    if (!id || !host || !isA(store, host, 'IfcWall')) return [];
    const fills = [...store.relationsOf(id, 'IfcRelFillsElement')].filter((f) => ref(attr(store, f, 'RelatingOpeningElement')) === id).length;
    return fills ? [] : [{ id, host }];
  });
  const more = [...guard.keys()].filter((id) => !rels.some((r) => r.id === id));
  const all = [...rels, ...more.map((id) => ({ id, host: 0 }))];
  const made = all.length ? finePoints(store, geom, all.map((x) => x.id)) : [];
  return { said, holes: all.flatMap(({ id, host }, i) => (made[i] ? [{ id, host, ...guard.get(id), points: made[i] }] : [])), ...fireZones(store) };
}
function fireZones(store: EntityStore): Pick<FireFacts, 'zones' | 'blind'> {
  const zones = [...idsOf(store, 'IfcZone')].filter((z) => isFireZone(textAttr(store, z, 'ObjectType'))).map((id) => ({ id, name: (nameOf(store, id) || textAttr(store, id, 'LongName')).trim(), rooms: [] as ExpressId[] })).filter((z) => z.name);
  const seen = new Set<ExpressId>();
  const put = (z: (typeof zones)[number], list: readonly ExpressId[]): void => {
    for (const x of list) if (isA(store, x, 'IfcSpace') && !seen.has(x)) (seen.add(x), z.rooms.push(x));
  };
  for (const z of zones) for (const r of store.relationsOf(z.id, 'IfcRelAssignsToGroup')) if (ref(attr(store, r, 'RelatingGroup')) === z.id) put(z, refs(attr(store, r, 'RelatedObjects')));
  for (const z of zones) put(z, groupMembers(store, z.id));
  let blind = 0;
  for (const id of idsOf(store, 'IfcSpatialZone')) {
    if (!isFireSpace(kindOf(store, id, 'PredefinedType') || enumOf(store, typeObjectOf(store, id), 'PredefinedType'), textAttr(store, id, 'ObjectType'))) continue;
    const own = [...store.relationsOf(id, 'IfcRelReferencedInSpatialStructure')].flatMap((r) => (ref(attr(store, r, 'RelatingStructure')) === id ? refs(attr(store, r, 'RelatedElements')) : []));
    // 4.3에서는 존을 통째로 가리킬 수도 있다
    const rooms = own.flatMap((x) => (isA(store, x, 'IfcSpace') ? [x] : isA(store, x, 'IfcGroup') ? groupMembers(store, x).filter((m) => isA(store, m, 'IfcSpace')) : []));
    const z = { id, name: (nameOf(store, id) || textAttr(store, id, 'LongName')).trim(), rooms: [] as ExpressId[] };
    if (!rooms.length) blind++;
    else if (z.name) put(z, rooms), zones.push(z);
  }
  return { zones: zones.flatMap(({ name, rooms }) => (rooms.length ? [{ name, rooms }] : [])), ...(blind ? { blind } : {}) };
}
