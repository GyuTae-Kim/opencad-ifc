/**
 * 파일에 적힌 열의 값(104차 열관류율 표): 재질의 이름마다 열전도율(W/(m·K)), 요소마다 열관류율(W/(m²·K))과 밖에 쓰는 것인지. 셈은 화면 쪽(src/app/thermgauge.ts · thermbook.ts)이 한다.
 *
 * - IFC4부터는 재질에 거는 속성 세트 「Pset_MaterialThermal」의 ThermalConductivity, IFC2X3은 IfcThermalMaterialProperties의 ThermalConductivity다
 * - 요소의 것은 「Pset_WallCommon」 · 「Pset_SlabCommon」 · 「Pset_WindowCommon」 …의 ThermalTransmittance와 IsExternal. 타입에 적힌 것도 읽는다(psets.ts propEntry와 같다)
 * - 단위는 속성에 적힌 것, 프로젝트의 것(THERMALCONDUCTANCEUNIT · THERMALTRANSMITTANCEUNIT), 둘 다 없으면 SI다
 * - 이름이 같은 재질에 서로 다른 값이 적혀 있으면 어느 것인지 알 수 없어 비운다
 * - 습기 저항(113차): 「Pset_MaterialHygroscopic」의 LowerVaporResistanceFactor(낮은 습도에서 — 0/50 %)와 UpperVaporResistanceFactor(높은 습도에서 — 95/50 %). 둘 다 없고 VaporPermeability(kg/(s·m·Pa))만 있으면
 *   공기의 투과율 2 · 10⁻¹⁰을 그것으로 나눈 것이다. IFC2X3은 IfcHygroscopicMaterialProperties의 같은 이름의 속성이다
 */
import type { EntityStore, ThermalFacts } from '../../contracts';
import { propEntry } from './psets';
import { modelUnits, readUnit } from './units';
import { attr, attrAny, idsOf, isA, nameOf, numOf, ref, refs } from './util';

/** 공기의 습기 투과율(kg/(m·s·Pa)) — src/app/dewgauge.ts와 같다 */
const AIR_PERMEABILITY = 2e-10;

export function thermalFacts(store: EntityStore): ThermalFacts {
  const { byType } = modelUnits(store);
  const unit = byType.get('THERMALCONDUCTANCEUNIT')?.toSI ?? 1;
  const by = new Map<string, number>();
  const into = (by: Map<string, number>) => (material: number, v: number, scale = 1): void => {
    const name = material ? nameOf(store, material).trim() : '';
    if (!name || !(v > 0) || !Number.isFinite(v)) return;
    const [now, was] = [v * scale, by.get(name)];
    by.set(name, was === undefined || Math.abs(was - now) <= 1e-6 * now ? now : NaN);
  };
  const put = into(by);
  const [dry, wet, open] = [new Map<string, number>(), new Map<string, number>(), new Map<string, number>()];
  const damp = byType.get('VAPORPERMEABILITYUNIT')?.toSI ?? 1;
  for (const p of idsOf(store, 'IfcMaterialProperties')) {
    const material = ref(attr(store, p, 'Material'));
    put(material, numOf(attr(store, p, 'ThermalConductivity')), unit);
    into(dry)(material, numOf(attr(store, p, 'LowerVaporResistanceFactor')));
    into(wet)(material, numOf(attr(store, p, 'UpperVaporResistanceFactor')));
    into(open)(material, numOf(attr(store, p, 'VaporPermeability')), damp);
    for (const x of refs(attrAny(store, p, ['Properties', 'ExtendedProperties']))) {
      const name = nameOf(store, x);
      if (name === 'LowerVaporResistanceFactor' || name === 'UpperVaporResistanceFactor') into(name[0] === 'L' ? dry : wet)(material, numOf(attr(store, x, 'NominalValue')));
      if (name === 'VaporPermeability') ((own) => into(open)(material, numOf(attr(store, x, 'NominalValue')), (own ? readUnit(store, own)?.toSI : undefined) ?? damp))(ref(attr(store, x, 'Unit')));
      if (name !== 'ThermalConductivity') continue;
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
  const vapour = [...new Set([...dry.keys(), ...wet.keys(), ...open.keys()])].flatMap((name): ThermalFacts['vapour'] => {
    const [d, w, o] = [dry, wet, open].map((m) => m.get(name)) as [number?, number?, number?];
    if ([d, w].some(Number.isNaN)) return [];
    if (d === undefined && w === undefined) return o! > 0 ? [{ name, dry: AIR_PERMEABILITY / o!, wet: AIR_PERMEABILITY / o! }] : [];
    return [{ name, ...(d === undefined ? {} : { dry: d }), ...(w === undefined ? {} : { wet: w }) }];
  });
  return { conductivity: [...by].flatMap(([name, value]) => (Number.isNaN(value) ? [] : [{ name, value }])), said, vapour };
}
