/**
 * 설비 물량표(94차)에 쓸 설비(IfcDistributionElement와 그 아래)와 그것을 덮은 보온(IfcCovering)에 적힌 것: 갈래, 종류, 재료, 계통, 호칭, 포트. 형상은 src/worker/quantity.ts가 함께 주고, 재는 것은 src/app/rungauge.ts, 묶는 것은 src/app/servicejobs.ts다.
 *
 * 근거(buildingSMART IFC4.3 — 94차에 읽음):
 * - 「Qto_PipeSegmentBaseQuantities」: Length는 단면의 가운데에서 잰, 들어오는 포트와 나가는 포트 사이의 거리이고 OuterSurfaceArea는 끝의 뚜껑을 빼고 둘레 × 길이다
 * - 「Pset_PipeSegmentTypeCommon」 「Pset_DuctSegmentTypeCommon」: NominalDiameter · NominalDiameterOrWidth · NominalHeight는 호칭이고 OuterDiameter는 실제 바깥 지름이다. 호칭이 형상과 다르면 형상이 앞선다
 * - 「IfcDistributionSystem」: 설비는 IfcRelAssignsToGroup으로 계통에 들고, 갈래가 다른 계통 여럿에 들 수 있다. 포트를 따로 계통에 넣을 수도 있다. Name은 짧은 이름이나 번호, LongName은 풀어 쓴 이름이다
 * - 계통의 갈래(120차 — 「IfcDistributionSystem」의 PredefinedType과 「IfcDistributionPort」의 SystemType, IfcDistributionSystemEnum): SEWAGE · WASTEWATER · STORMWATER · RAINWATER · DRAINAGE 따위. 배수관의 물매(drainjobs.ts)가 어느 관을 볼지 고를 때 쓴다. IFC2X3에는 없다
 * - IFC2X3은 갈래를 요소가 아니라 타입(IfcPipeSegmentType …)에 적는다
 * - 흐르는 쪽(121차에 읽음 — 「IfcFlowDirectionEnum」): SINK는 흐르는 것이 이음으로 들어오는 데, SOURCE는 이음에서 나가는 데다. 관의 포트가 SINK면 물이 그 끝으로 관에 든다. SOURCEANDSINK와 NOTDEFINED는 쪽을 말하지 않는다
 * - 적힌 물매(121차에 읽음 — 「Pset_PipeSegmentOccurrence」): Gradient는 관의 물매를 비(IfcPositiveRatioMeasure)로 적은 것이다
 * - 적힌 관저의 높이(122차에 읽음 — 같은 쪽): InvertElevation은 「the datum established for the project」에서 잰 길이다. 그 기준이 파일의 어느 높이인지와 관의 어느 끝인지는 적혀 있지 않아 형상과 견주지 않고 값만 준다
 * - 끝 기기의 풍량(124차에 읽음 — 「Pset_AirTerminalOccurrence」의 AirFlowRate: 설계한 대로의 실제 풍량, IfcVolumetricFlowRateMeasure. AirFlowType: SUPPLYAIR · RETURNAIR · EXHAUSTAIR · OTHER · NOTKNOWN · UNSET). 끝에 없으면 덕트 포트의 「Pset_DistributionPortTypeDuct」 VolumetricFlowRate(범위 값 — 두 끝이 같을 때만)
 *   풍량의 단위를 모형에도 속성에도 적지 않은 값은 m³/s인지 m³/h인지 알 수 없어 쓰지 않고 그 수만 준다
 *
 * - 계통이 적히지 않은 것은 이어진 것을 따라가 짐작하지 않는다. 제 것이 없으면 제 포트에 적힌 것, 그것도 없으면 저를 부품으로 품은 묶음의 것까지만 본다
 * - 다른 설비를 이루는 부품은 따로 세지 않는다(공조기 속의 팬). 형상도 갈래도 없는 묶음(IfcDistributionElement로 묶은 것)은 부품을 센다
 */
import type { EntityStore, ExpressId, ServiceFact, ServiceKind } from '../../contracts';
import { materialSet } from './materialform';
import { enumOf, kindOf } from './plansymbols';
import { propEntry } from './psets';
import { wholeOf } from './spatial';
import { typeObjectOf } from './types';
import { modelUnits } from './units';
import { attr, classOf, idsOf, isA, nameOf, ref, refs, textAttr } from './util';

/** 갈래마다의 클래스. 앞의 것부터 */
const KINDS: readonly (readonly [RegExp, ServiceKind])[] = [
  [/^IfcPipeSegment/, 'pipe'],
  [/^IfcDuctSegment/, 'duct'],
  [/^IfcCableCarrierSegment/, 'carrier'],
  [/^IfcCableSegment/, 'cable'],
  [/Fitting$|^IfcJunctionBox/, 'fitting'],
  [/Segment$/, 'flow'],
];
/** 갈래를 말하지 않는 클래스 */
export const PLAIN = /^Ifc(Distribution(Element|FlowElement|ControlElement)|Flow(Segment|Fitting|Controller|Terminal|MovingDevice|StorageDevice|TreatmentDevice)|EnergyConversionDevice)$/;
/** 형상이 없으면 묶음으로만 보는 클래스 */
const BUNDLE = /^IfcDistribution(Element|FlowElement)$/;
/** 바람을 미는 것: 포트의 흐르는 쪽으로 내보내는 덕트와 빨아들이는 덕트를 가른다(124차) */
const FANS = /^Ifc(Fan|UnitaryEquipment|AirToAirHeatRecovery)$/;
/** 설비의 계통이 아닌 IfcSystem */
const OTHER = ['IfcZone', 'IfcStructuralAnalysisModel'];
const NOMINAL = ['NominalDiameter', 'NominalDiameterOrWidth', 'NominalWidth'];

export function serviceFacts(store: EntityStore): ServiceFact[] {
  const { length, area } = modelUnits(store);
  const whole = wholeOf(store);
  /** 관계마다 [한쪽, 다른 쪽]들 */
  const each = (rel: string, one: string, many: string, run: (a: ExpressId, b: ExpressId) => void): void => {
    for (const r of idsOf(store, rel)) {
      const a = ref(attr(store, r, one));
      if (a) for (const b of refs(attr(store, r, many))) run(a, b);
    }
  };
  const add = <V>(to: Map<ExpressId, V[]>, k: ExpressId, v: V): void => void (to.get(k)?.push(v) ?? to.set(k, [v]));

  const systems = new Map<ExpressId, string[]>();
  const uses = new Map<ExpressId, string[]>();
  const useOf = (id: ExpressId, name: string): string => ((v) => (v === 'NOTDEFINED' || v === 'USERDEFINED' ? '' : v))(enumOf(store, id, name) ?? '');
  const named = new Map<ExpressId, string | null>();
  const nameIn = (id: ExpressId): string | null => {
    if (!named.has(id)) {
      const [short, long] = [nameOf(store, id).trim(), textAttr(store, id, 'LongName').trim()];
      named.set(id, !isA(store, id, 'IfcSystem') || OTHER.some((c) => isA(store, id, c)) ? null : short && long && short !== long ? `${short} (${long})` : short || long);
    }
    return named.get(id)!;
  };
  each('IfcRelAssignsToGroup', 'RelatingGroup', 'RelatedObjects', (group, part) => ((n) => n === null || (add(systems, part, n), ((u) => u && add(uses, part, u))(useOf(group, 'PredefinedType'))))(nameIn(group)));

  const [ports, owner] = [new Map<ExpressId, ExpressId[]>(), new Map<ExpressId, ExpressId>()];
  const hold = (element: ExpressId, port: ExpressId): void => {
    if (!isA(store, port, 'IfcPort') || owner.has(port)) return;
    owner.set(port, element);
    add(ports, element, port);
  };
  each('IfcRelConnectsPortToElement', 'RelatedElement', 'RelatingPort', hold);
  each('IfcRelNests', 'RelatingObject', 'RelatedObjects', hold);
  const joined = new Map<ExpressId, ExpressId[]>();
  each('IfcRelConnectsPorts', 'RelatingPort', 'RelatedPort', (a, b) => (add(joined, a, b), add(joined, b, a)));
  const hosts = new Map<ExpressId, ExpressId[]>();
  each('IfcRelCoversBldgElements', 'RelatingBuildingElement', 'RelatedCoverings', (host, skin) => void (isA(store, host, 'IfcDistributionElement') && add(hosts, skin, host)));

  /** 물매로 적힌 비. 각으로 적었으면 그 탄젠트 */
  const slopeIn = (id: ExpressId): number | undefined => {
    const e = propEntry(store, id, '', 'Gradient');
    const v = e?.norm === undefined ? NaN : !e.unitType ? e.norm : e.unitType === 'PLANEANGLEUNIT' && e.scale ? Math.tan(e.norm * e.scale.toSI) : NaN;
    return Number.isFinite(v) ? Math.abs(v) : undefined;
  };
  const invertIn = (id: ExpressId): number | undefined => ((e) => (e?.unitType === 'LENGTHUNIT' && Number.isFinite(e.norm) ? e.norm! * (e.scale?.toSI ?? length.toSI) : undefined))(propEntry(store, id, '', 'InvertElevation'));
  /** 풍량(m³/s)이나, 단위가 적히지 않은 수 */
  const flowIn = (id: ExpressId, set: string, name: string): { flow?: number; bare?: number } | undefined => {
    // 범위로 적었으면 설정값(SetPointValue)이 먼저다
    const e = propEntry(store, id, set, `${name}.SetPointValue`) ?? propEntry(store, id, set, name);
    if (!e || (e.unitType ?? e.scale?.type) !== 'VOLUMETRICFLOWRATEUNIT') return undefined;
    const v = e.norm ?? (e.bounds?.length && e.bounds.every((b) => Math.abs(b - e.bounds![0]!) <= 1e-9 * Math.abs(b)) ? e.bounds[0] : undefined);
    return v === undefined || !Number.isFinite(v) || v < 0 ? undefined : e.scale?.id ? { flow: v * e.scale.toSI } : { bare: v };
  };
  const airOf = (id: ExpressId, mine: readonly ExpressId[]): ServiceFact['air'] => {
    const own = flowIn(id, 'Pset_AirTerminalOccurrence', 'AirFlowRate');
    const ports = own ? [] : mine.flatMap((p) => flowIn(p, 'Pset_DistributionPortTypeDuct', 'VolumetricFlowRate') ?? []);
    const got = own ?? (ports.length === 1 ? ports[0] : undefined);
    const type = propEntry(store, id, 'Pset_AirTerminalOccurrence', 'AirFlowType')?.texts[0] ?? '';
    const way = /^SUPPLY/i.test(type) ? ('supply' as const) : /^(RETURN|EXHAUST)/i.test(type) ? ('back' as const) : undefined;
    return got || way ? { ...got, ...(got?.flow === undefined ? {} : { by: own ? ('set' as const) : ('port' as const) }), ...(way ? { way } : {}) } : undefined;
  };
  const bundled = (id: ExpressId): boolean => BUNDLE.test(classOf(store, id)) && !ref(attr(store, id, 'Representation'));
  const size = (id: ExpressId, names: readonly string[], set = ''): number | undefined => {
    for (const n of names) {
      const e = propEntry(store, id, set, n);
      if (e?.unitType === 'LENGTHUNIT' && e.norm! > 0) return e.norm! * (e.scale?.toSI ?? length.toSI);
    }
    return undefined;
  };
  const list = [...idsOf(store, 'IfcDistributionElement')].filter((id) => !bundled(id) && !whole(id).some((w) => isA(store, w, 'IfcDistributionElement') && !bundled(w)));
  return [...list, ...[...hosts.keys()].filter((id) => isA(store, id, 'IfcCovering'))].map((id): ServiceFact => {
    const type = typeObjectOf(store, id);
    const own = classOf(store, id);
    const cls = PLAIN.test(own) && type ? ((t) => (isA(store, type, 'IfcDistributionElementType') && !PLAIN.test(t) ? t : own))(classOf(store, type).replace(/Type$/, '')) : own;
    const skin = hosts.get(id);
    const set = enumOf(store, id, 'PredefinedType');
    const pre = ((k) => (k === 'USERDEFINED' ? (set === k && textAttr(store, id, 'ObjectType').trim()) || (type ? textAttr(store, type, 'ElementType').trim() : '') || textAttr(store, id, 'ObjectType').trim() : k === 'NOTDEFINED' ? '' : k))(kindOf(store, id, 'PredefinedType'));
    const mine = ports.get(id) ?? [];
    const sets = [`Qto_${cls.slice(3)}BaseQuantities`, 'BaseQuantities'];
    const quantity = (name: string, unit: string, si: number): number | undefined => ((e) => (e && e.unitType === unit && e.norm! > 0 ? e.norm! * (e.scale?.toSI ?? si) : undefined))(sets.reduce((m, s) => m ?? propEntry(store, id, s, name), undefined as ReturnType<typeof propEntry>));
    const [long, wide, outer, nominal, tall] = [quantity('Length', 'LENGTHUNIT', length.toSI), quantity('OuterSurfaceArea', 'AREAUNIT', area.toSI), size(id, ['OuterDiameter']), size(id, NOMINAL), size(id, ['NominalHeight'])];
    const at = (x: ExpressId): string[] => systems.get(x) ?? [];
    const told = [at(id), mine.flatMap(at), ...whole(id).map(at), ...(skin ?? []).map(at)].find((l) => l.length) ?? [];
    const using = (x: ExpressId): string[] => uses.get(x) ?? [];
    const used = [using(id), mine.flatMap(using), ...whole(id).map(using), mine.map((p) => useOf(p, 'SystemType')).filter(Boolean)].find((l) => l.length) ?? [];
    const kind = skin ? 'cover' : (KINDS.find(([r]) => r.test(cls))?.[1] ?? 'device');
    const piped = kind === 'pipe' || kind === 'flow';
    const flows = !piped && !FANS.test(cls) ? [] : mine.flatMap((port): NonNullable<ServiceFact['flows']> => ((d) => (d === 'SINK' || d === 'SOURCE' ? [{ way: d === 'SINK' ? 'in' : 'out', port, to: (joined.get(port) ?? []).flatMap((q) => owner.get(q) ?? []).filter((x) => x !== id) }] : []))(enumOf(store, port, 'FlowDirection')));
    const [slope, invert] = piped ? [slopeIn(id), invertIn(id)] : [];
    const air = /^IfcAirTerminal$/.test(cls) ? airOf(id, mine) : undefined;
    const mates = [...new Set(mine.flatMap((p) => (joined.get(p) ?? []).flatMap((q) => owner.get(q) ?? [])))].filter((x) => x !== id);
    return {
      id,
      kind,
      cls,
      pre,
      type: (nameOf(store, type) || (pre ? '' : textAttr(store, id, 'ObjectType'))).trim(),
      materials: [...(materialSet(store, id) ?? [])],
      systems: [...new Set(told)],
      ...(used.length ? { uses: [...new Set(used)] } : {}),
      said: { ...(long ? { long } : {}), ...(wide ? { area: wide } : {}), ...(outer ? { outer } : {}), ...(nominal ? { nominal: tall ? [nominal, tall] : [nominal] } : {}), ...(slope === undefined ? {} : { slope }), ...(invert === undefined ? {} : { invert }) },
      ...(flows.length ? { flows } : {}),
      ...(air ? { air } : {}),
      ...(mine.length ? { ports: [mine.length, mine.filter((p) => joined.has(p)).length] as [number, number] } : {}),
      ...(mates.length ? { mates } : {}),
      ...(skin ? { hosts: [...new Set(skin)] } : {}),
    };
  });
}
/** 요소의 포트들(형상에서 어느 쪽이 길이인지 볼 때 쓴다) */
export function portsBy(store: EntityStore): Map<ExpressId, ExpressId[]> {
  const out = new Map<ExpressId, ExpressId[]>();
  const put = (element: ExpressId, port: ExpressId): void => {
    if (!element || !isA(store, port, 'IfcPort')) return;
    const own = out.get(element) ?? [];
    if (!own.includes(port)) out.set(element, [...own, port]);
  };
  for (const r of idsOf(store, 'IfcRelConnectsPortToElement')) put(ref(attr(store, r, 'RelatedElement')), ref(attr(store, r, 'RelatingPort')));
  for (const r of idsOf(store, 'IfcRelNests')) for (const p of refs(attr(store, r, 'RelatedObjects'))) put(ref(attr(store, r, 'RelatingObject')), p);
  return out;
}
