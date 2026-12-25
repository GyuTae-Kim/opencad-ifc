/**
 * 재질에 적힌 밀도(93차 물량 내역서): 재질의 이름마다 kg/m³. 무게는 화면 쪽(src/app/bill.ts)이 부피에 곱해 낸다.
 *
 * - IFC4부터는 재질에 거는 속성 세트(IfcMaterialProperties, 이름은 Pset_MaterialCommon)의 MassDensity, IFC2X3은 IfcGeneralMaterialProperties의 속성 MassDensity다. 명세는 보통 kg/m³로 잰다고 적는다(검색 요지)
 * - 단위는 속성에 적힌 것, 프로젝트의 밀도 단위(MASSDENSITYUNIT), 둘 다 없으면 kg/m³다
 * - 이름이 같은 재질에 서로 다른 밀도가 적혀 있으면 어느 것인지 알 수 없어 비운다
 */
import type { EntityStore } from '../../contracts';
import { modelUnits, readUnit } from './units';
import { attr, attrAny, idsOf, nameOf, numOf, ref, refs } from './util';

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
