/**
 * 파일에 적힌 열의 값(104차 열관류율 표): 재질의 이름마다 열전도율(W/(m·K)), 요소마다 열관류율(W/(m²·K))과 밖에 쓰는 것인지. 셈은 화면 쪽(src/app/thermgauge.ts · thermbook.ts)이 한다.
 *
 * - IFC4부터는 재질에 거는 속성 세트 「Pset_MaterialThermal」의 ThermalConductivity, IFC2X3은 IfcThermalMaterialProperties의 ThermalConductivity다
 * - 요소의 것은 「Pset_WallCommon」 · 「Pset_SlabCommon」 · 「Pset_WindowCommon」 …의 ThermalTransmittance와 IsExternal. 타입에 적힌 것도 읽는다(psets.ts propEntry와 같다)
 * - 단위는 속성에 적힌 것, 프로젝트의 것(THERMALCONDUCTANCEUNIT · THERMALTRANSMITTANCEUNIT), 둘 다 없으면 SI다
 * - 이름이 같은 재질에 서로 다른 값이 적혀 있으면 어느 것인지 알 수 없어 비운다
 */
import type { EntityStore, ThermalFacts } from '../../contracts';
import { propEntry } from './psets';
import { modelUnits, readUnit } from './units';
import { attr, attrAny, idsOf, isA, nameOf, numOf, ref, refs } from './util';

export function thermalFacts(store: EntityStore): ThermalFacts {
  const { byType } = modelUnits(store);
  const unit = byType.get('THERMALCONDUCTANCEUNIT')?.toSI ?? 1;
  const by = new Map<string, number>();
  const put = (material: number, v: number, scale: number): void => {
    const name = material ? nameOf(store, material).trim() : '';
    if (!name || !(v > 0) || !Number.isFinite(v)) return;
    const [now, was] = [v * scale, by.get(name)];
    by.set(name, was === undefined || Math.abs(was - now) <= 1e-6 * now ? now : NaN);
  };
  for (const p of idsOf(store, 'IfcMaterialProperties')) {
    const material = ref(attr(store, p, 'Material'));
    put(material, numOf(attr(store, p, 'ThermalConductivity')), unit);
    for (const x of refs(attrAny(store, p, ['Properties', 'ExtendedProperties']))) {
      if (nameOf(store, x) !== 'ThermalConductivity') continue;
      const own = ref(attr(store, x, 'Unit'));
      put(material, numOf(attr(store, x, 'NominalValue')), (own ? readUnit(store, own)?.toSI : undefined) ?? unit);
    }
  }
  const said: ThermalFacts['said'] = [];
  // 그런 속성이 하나도 없으면 요소를 훑지 않는다
  if (idsOf(store, 'IfcPropertySingleValue').some((p) => /^(ThermalTransmittance|IsExternal)$/.test(nameOf(store, p))))
    for (const id of idsOf(store, 'IfcElement')) {
      if (isA(store, id, 'IfcFeatureElement')) continue;
      const [u, outer] = [propEntry(store, id, '*', 'ThermalTransmittance'), propEntry(store, id, '*', 'IsExternal')?.bool];
      const v = u?.norm !== undefined && u.norm > 0 ? u.norm * (u.scale?.toSI ?? 1) : undefined;
      if (v !== undefined || typeof outer === 'boolean') said.push({ id, ...(v === undefined ? {} : { u: v }), ...(typeof outer === 'boolean' ? { outer } : {}) });
    }
  return { conductivity: [...by].flatMap(([name, value]) => (Number.isNaN(value) ? [] : [{ name, value }])), said };
}
