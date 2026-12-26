/**
 * 재질에 적힌 밀도(93차 물량 내역서): 재질의 이름마다 kg/m³. 무게는 화면 쪽(src/app/bill.ts)이 부피에 곱해 낸다.
 *
 * - IFC4부터는 재질에 거는 속성 세트(IfcMaterialProperties, 이름은 Pset_MaterialCommon)의 MassDensity, IFC2X3은 IfcGeneralMaterialProperties의 속성 MassDensity다. 명세는 보통 kg/m³로 잰다고 적는다(검색 요지)
 * - 단위는 속성에 적힌 것, 프로젝트의 밀도 단위(MASSDENSITYUNIT), 둘 다 없으면 kg/m³다
 * - 요소에 적힌 무게(99차): 「Qto_…BaseQuantities」의 NetWeight(가공한 데를 뺀 것)와 GrossWeight(빼지 않은 것), kg로. IFC2X3의 BaseQuantities에서도 읽는다. 타입에 적힌 것도 읽는다(psets.ts propEntry와 같다)
 * - 화폐(99차): 프로젝트의 단위에 든 IfcMonetaryUnit의 Currency. IFC2X3은 열거(IfcCurrencyEnum), IFC4부터는 글이고 ISO 4217의 세 글자를 쓰라고 한다
 * - 만드는 곳(102차): 「Pset_ConcreteElementGeneral」의 AssemblyPlace. 명세는 공장(FACTORY) · 현장 밖의 다른 곳(OFFSITE) · 현장(SITE) 가운데 어디서 만드는지라고 적는다. 현장이라고 적힌 것은 거푸집을 대는지까지 말하지 않으므로(현장에서 미리 만들 수도 있다) 넘기지 않는다
 * - 이름이 같은 재질에 서로 다른 밀도가 적혀 있으면 어느 것인지 알 수 없어 비운다
 */
import type { EntityStore, ExpressId, Weights } from '../../contracts';
import { propEntry } from './psets';
import { modelUnits, readUnit } from './units';
import { attr, attrAny, idsOf, isA, nameOf, numOf, ref, refs } from './util';

export function densities(store: EntityStore): { name: string; density: number }[] {
  const unit = modelUnits(store).byType.get('MASSDENSITYUNIT')?.toSI ?? 1;
  const by = new Map<string, number>();
  const put = (material: number, v: number, scale: number): void => {
    const name = material ? nameOf(store, material).trim() : '';
    if (!name || !(v > 0) || !Number.isFinite(v)) return;
    const [now, was] = [v * scale, by.get(name)];
    by.set(name, was === undefined || Math.abs(was - now) <= 1e-6 * now ? now : NaN);
  };
  for (const p of idsOf(store, 'IfcMaterialProperties')) {
    const material = ref(attr(store, p, 'Material'));
    put(material, numOf(attr(store, p, 'MassDensity')), unit);
    for (const x of refs(attrAny(store, p, ['Properties', 'ExtendedProperties']))) {
      if (nameOf(store, x) !== 'MassDensity') continue;
      const own = ref(attr(store, x, 'Unit'));
      put(material, numOf(attr(store, x, 'NominalValue')), (own ? readUnit(store, own)?.toSI : undefined) ?? unit);
    }
  }
  return [...by].flatMap(([name, density]) => (Number.isNaN(density) ? [] : [{ name, density }]));
}

/** 공장이나 현장 밖에서 만든다고 적힌 요소들. 그 속성이 하나도 없으면 요소를 훑지 않는다 */
function madeAway(store: EntityStore): ExpressId[] {
  if (!idsOf(store, 'IfcPropertyEnumeratedValue').some((p) => nameOf(store, p) === 'AssemblyPlace')) return [];
  return Array.from(idsOf(store, 'IfcElement')).filter((id) => !isA(store, id, 'IfcFeatureElement') && propEntry(store, id, 'Pset_ConcreteElementGeneral', 'AssemblyPlace')?.texts.some((t) => /^(factory|offsite)$/i.test(t.trim())));
}

/** 요소마다 적힌 무게(kg)와 파일의 화폐. 무게의 수량이 하나도 없으면 요소를 훑지 않는다. 일의 양: 요소의 수 */
export function weightsOf(store: EntityStore): Weights {
  const { mass, byType } = modelUnits(store);
  const currency = byType.get('MONETARYUNIT')?.symbol ?? '';
  const list: Weights['list'] = [];
  if (idsOf(store, 'IfcQuantityWeight').length)
    for (const id of idsOf(store, 'IfcElement')) {
      if (isA(store, id, 'IfcFeatureElement')) continue;
      for (const [name, net] of [['NetWeight', true], ['GrossWeight', false]] as const) {
        const e = propEntry(store, id, '*', name);
        if (!e || e.unitType !== 'MASSUNIT' || !(e.norm! > 0)) continue;
        list.push({ id, kg: e.norm! * (e.scale?.toSI ?? mass.toSI), net });
        break;
      }
    }
  return { currency, list, made: madeAway(store) };
}
