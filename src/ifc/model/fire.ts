/**
 * 파일에 적힌 방화의 값(106차 방화구획도): 요소마다의 등급과 구획을 이루는 것인지, 채움과 방화 댐퍼, 아무것도 끼우지 않은 개구부의 점들. 구획을 짓고 뚫린 데를 찾는 셈은 화면 쪽(src/app/firegauge.ts)이 한다.
 *
 * 근거(buildingSMART IFC4.3에서 읽음): 「Pset_WallCommon」 — FireRating은 나라의 분류로 적은 글(IfcLabel), Compartmentation은 방화구획으로 쓰는 것인지(TRUE · FALSE). 「Pset_OpeningElementCommon」 — FireRating은 개구부를 채우는 것에 요구하는 등급. ProtectedOpening은 이름만 있고 뜻은 적혀 있지 않아, 채운 개구부라는 뜻으로 읽었다.
 * - 등급은 어느 속성 세트에 적혔든 이름이 FireRating이나 「Fire Rating」이면 읽는다(「Pset_DoorCommon」 · 「Pset_SlabCommon」 …과 프로그램마다의 세트). 형식에 적힌 것도 읽는다(psets.ts propEntry)
 * - 방화 댐퍼는 IfcDamper의 종류(PredefinedType)가 FIREDAMPER나 FIRESMOKEDAMPER인 것이다. IFC2X3에는 IfcDamper가 없어 형식(IfcDamperType)으로 안다
 * - 채움은 따로 정한 클래스가 없어 이름이나 형식의 이름으로 안다(STOP). 짐작이므로 화면에서 그렇다고 말한다
 */
import type { EntityStore, ExpressId, FireFacts } from '../../contracts';
import type { GeomOptions } from '../geom';
import { finePoints } from './joinery';
import { enumOf, kindOf } from './plansymbols';
import { propEntry } from './psets';
import { typeObjectOf } from './types';
import { attr, idsOf, isA, nameOf, ref, textAttr } from './util';

const NAMES = ['FireRating', 'Fire Rating'] as const;
const WANTED = /^(Fire ?Rating|Compartmentation|ProtectedOpening)$/i;
/** 관통부의 채움을 이르는 말들 */
const STOP = /(방화|내화|차염)\s*(채움|충전|실란트|실링|코킹|폼|시트)|fire\s*-?\s*(stop|seal|barrier\s+pillow)|brandschott|abschottung|brandschutzmanschette|防火\s*(封堵|区画貫通|措置)|耐火\s*(パテ|仕切|充填)/i;
const DAMPER = /^(FIRE|FIRESMOKE)DAMPER$/;

export function fireFacts(store: EntityStore, geom: GeomOptions): FireFacts {
  // 그런 속성이 하나도 없으면 요소마다 묻지 않는다
  const told = [...idsOf(store, 'IfcPropertySingleValue')].some((p) => WANTED.test(nameOf(store, p)));
  const said: FireFacts['said'] = [];
  const guard = new Map<ExpressId, { rating?: string; guard?: boolean }>();
  for (const id of idsOf(store, 'IfcElement')) {
    const rating = told ? NAMES.reduce<string>((s, name) => s || (propEntry(store, id, '*', name)?.label ?? '').trim(), '') : '';
    if (isA(store, id, 'IfcFeatureElement')) {
      const open = told ? propEntry(store, id, '*', 'ProtectedOpening')?.bool : undefined;
      if (rating || typeof open === 'boolean') guard.set(id, { ...(rating ? { rating } : {}), ...(typeof open === 'boolean' ? { guard: open } : {}) });
      continue;
    }
    const line = told ? propEntry(store, id, '*', 'Compartmentation')?.bool : undefined;
    const type = typeObjectOf(store, id);
    const damper = (isA(store, id, 'IfcDamper') || isA(store, type, 'IfcDamperType')) && DAMPER.test(kindOf(store, id, 'PredefinedType') || enumOf(store, type, 'PredefinedType'));
    const stop = STOP.test([nameOf(store, id), textAttr(store, id, 'ObjectType'), nameOf(store, type)].join(' '));
    if (rating || typeof line === 'boolean' || damper || stop) said.push({ id, ...(rating ? { rating } : {}), ...(typeof line === 'boolean' ? { line } : {}), ...(damper ? { damper: true as const } : {}), ...(stop ? { stop: true as const } : {}) });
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
  return { said, holes: all.flatMap(({ id, host }, i) => (made[i] ? [{ id, host, ...guard.get(id), points: made[i] }] : [])) };
}
