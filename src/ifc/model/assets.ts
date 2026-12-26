/**
 * 준공 인수인계 장부(111차)에 쓸, 건물을 넘겨받은 사람이 관리할 것들(문 · 창 · 위생기구 · 기계 · 전기 · 소방 · 승강기 · 가구)과 거기 적힌 것: 형식, 방의 관계, 계통, 제조사와 일련번호와 보증과 수명과 점검 주기, 이어진 문서. 처음 쓸 때 나눠 받는다. 방을 형상으로 찾고 날을 셈하는 것은 화면 쪽(src/app/assetjobs.ts · assetbook.ts)이다.
 *
 * 근거(buildingSMART — 111차에 모두 읽음):
 * - IFC4.3 「Pset_ManufacturerTypeInformation」: Manufacturer · ModelReference · ModelLabel · ArticleNumber. 형식에 적고 요소에 같은 이름의 세트가 있으면 그것이 덮는다. OperationalDocument · SafetyDocument · PerformanceCertificate는 문서를 가리키는 값(IfcPropertyReferenceValue)이다
 * - IFC4.3 「Pset_ManufacturerOccurrence」: SerialNumber · BarCode · AcquisitionDate · ManufacturingDate. 요소에만 붙인다. 그래서 형식에 적힌 일련번호는 읽지 않는다: 같은 형식의 것이 모두 같은 번호가 된다
 * - 「Pset_Warranty」: WarrantyStartDate · WarrantyEndDate(IfcDate) · WarrantyPeriod(IfcDuration) · PointOfContact. IFC4.3의 표에는 끝나는 날(WarrantyEndDate)이 없고 IFC4(ADD2 TC1)와 IFC2X3에는 있다. IFC2X3은 날이 IfcCalendarDate를 가리키는 값이고 기간은 IfcTimeMeasure, 연락할 데는 IfcOrganization이다
 * - IFC4.3 「Pset_InstallationOccurrence」: InstallationDate · AcceptanceDate · PutIntoOperationDate. 「Pset_ServiceLife」: ServiceLifeDuration은 범위(IfcPropertyBoundedValue)이고 설정값이 보통의 수명, 하한이 박하게 잡은 것이다. 「Pset_MaintenanceTriggerDuration」: DurationMaintenanceLevel이 손보는 사이다
 * - IFC4.3 「IfcDuration」: PnYnMnDTnHnMnS. 「IfcDocumentReference」: 이름은 문서 정보가 없을 때만 적고, 자리(Location)는 대개 URL이다. 「IfcRelSpaceBoundary」: 방 하나와 요소 하나를 잇는다. 문의 두 쪽은 관계가 둘이다
 * - 세트의 이름이 다르고 속성의 이름이 같으면 읽는다(명세의 세트가 먼저다): 프로그램마다 제 세트에 담는다. 이름을 풀어 짐작하지는 않는다(「제조원」 · 「Mfr」)
 * - IFC2X3은 요소가 갈래를 말하지 않아(IfcFlowTerminal …) 형식의 클래스로 안다(services.ts와 같다)
 * - 다른 설비를 이루는 부품(공조기 속의 팬)과, 관 · 덕트 · 케이블과 그 이음쇠는 넣지 않는다
 */
import type { AssetDoc, AssetFact, AssetField, AssetGroup, AssetList, AssetSaid, EntityStore, ExpressId } from '../../contracts';
import { StepTyped } from '../../kernel/part21';
import { enumOf, kindOf } from './plansymbols';
import { parsedSet, psetIndex, typeSetIds } from './psets';
import { groupMembers } from './relations';
import { PLAIN } from './services';
import { wholeOf } from './spatial';
import { dayText } from './tasks';
import { typeObjectOf } from './types';
import { modelUnits, readUnit } from './units';
import { assetDeeds, type Seated, upkeepJobs } from './upkeep';
import { attr, attrAny, classOf, idsOf, isA, nameOf, numOf, ref, refs, str, textAttr } from './util';

const FIRE_KINDS = /^(FIRE|FIRESMOKE|SMOKE)DAMPER$|^(SMOKE|HEAT|FIRE|CO|CO2|FLAME)SENSOR$/;
const GROUPS: readonly (readonly [RegExp, AssetGroup])[] = [
  [/^Ifc(SanitaryTerminal|WasteTerminal|StackTerminal)$/, 'sanitary'],
  [/^Ifc(FireSuppressionTerminal|Alarm)$/, 'fire'],
  [/^IfcTransportElement$/, 'lift'],
  [/^Ifc(Electric\w+|LightFixture|Lamp|Outlet|SwitchingDevice|Transformer|SolarDevice|AudioVisualAppliance|CommunicationsAppliance|MobileTelecommunicationsAppliance|Controller|Actuator|Sensor|UnitaryControlElement|ProtectiveDevice(TrippingUnit)?|MotorConnection|FlowInstrument)$/, 'elec'],
];
/** 지나가는 것과 그 이음쇠, 포트를 뺀 것이 아니라 길이로 세는 것 */
const RUNS = /(Segment|Fitting)$|^IfcJunctionBox$/;
/** 갈래마다 볼 클래스 */
const ROOTS = ['IfcDoor', 'IfcWindow', 'IfcDistributionElement', 'IfcTransportElement', 'IfcFurnishingElement'] as const;

/** 칸마다의 세트와 속성의 이름들(앞의 것이 먼저), 요소에 적힌 것만 읽는지 */
const FIELDS: Readonly<Record<AssetField, { set: string; props: readonly string[]; lone?: true }>> = {
  maker: { set: 'Pset_ManufacturerTypeInformation', props: ['Manufacturer'] },
  model: { set: 'Pset_ManufacturerTypeInformation', props: ['ModelReference', 'ModelLabel'] },
  article: { set: 'Pset_ManufacturerTypeInformation', props: ['ArticleNumber'] },
  serial: { set: 'Pset_ManufacturerOccurrence', props: ['SerialNumber'], lone: true },
  code: { set: 'Pset_ManufacturerOccurrence', props: ['BarCode'], lone: true },
  installed: { set: 'Pset_InstallationOccurrence', props: ['InstallationDate'], lone: true },
  running: { set: 'Pset_InstallationOccurrence', props: ['PutIntoOperationDate', 'AcceptanceDate'], lone: true },
  start: { set: 'Pset_Warranty', props: ['WarrantyStartDate'] },
  end: { set: 'Pset_Warranty', props: ['WarrantyEndDate'] },
  period: { set: 'Pset_Warranty', props: ['WarrantyPeriod'] },
  contact: { set: 'Pset_Warranty', props: ['PointOfContact'] },
  life: { set: 'Pset_ServiceLife', props: ['ServiceLifeDuration'] },
  cycle: { set: 'Pset_MaintenanceTriggerDuration', props: ['DurationMaintenanceLevel'] },
};
const DOCS = ['OperationalDocument', 'SafetyDocument', 'PerformanceCertificate'] as const;

const [DAY, YEAR, JULIAN] = [86_400, 365 * 86_400, 31_557_600];
/** 초로 적힌 기간(IFC2X3)을 ISO의 글로: 365일이나 365.25일의 배수는 해, 그 열두째의 배수는 달, 나머지는 날 */
export function spanText(seconds: number): string {
  if (!(seconds > 0) || !Number.isFinite(seconds)) return '';
  const whole = (by: number): number => ((n) => (n > 0 && Math.abs(seconds - n * by) < 1 ? n : 0))(Math.round(seconds / by));
  const [y, m] = [whole(YEAR) || whole(JULIAN), whole(JULIAN / 12)];
  return y ? `P${y}Y` : m ? `P${m}M` : `P${Math.max(1, Math.round(seconds / DAY))}D`;
}

export function assetFacts(store: EntityStore): AssetList {
  const index = psetIndex(store);
  const units = modelUnits(store);
  const whole = wholeOf(store);
  /** 값 하나를 글로 */
  const say = (v: ReturnType<typeof attr>, unit: ExpressId): string => {
    if (v instanceof StepTyped && v.type === 'IFCTIMEMEASURE') return spanText(numOf(v) * ((unit ? readUnit(store, unit) : units.byType.get('TIMEUNIT'))?.toSI ?? 1));
    const text = str(v).trim();
    const n = text ? NaN : numOf(v);
    return Number.isFinite(n) ? String(n) : text;
  };
  const valueOf = (id: ExpressId): string => {
    const unit = ref(attr(store, id, 'Unit'));
    if (isA(store, id, 'IfcPropertySingleValue')) return say(attr(store, id, 'NominalValue'), unit);
    // 수명: 설정값이 보통의 것이고, 없으면 박하게 잡은 하한이다
    if (isA(store, id, 'IfcPropertyBoundedValue')) return ['SetPointValue', 'LowerBoundValue', 'UpperBoundValue'].reduce((s, k) => s || say(attr(store, id, k), unit), '');
    const at = ref(attr(store, id, 'PropertyReference'));
    if (at && store.has(at)) return isA(store, at, 'IfcCalendarDate') || isA(store, at, 'IfcDateAndTime') ? dayText(store, id, 'PropertyReference') : nameOf(store, at).trim();
    for (const k of ['EnumerationValues', 'ListValues']) {
      const l = attr(store, id, k);
      if (Array.isArray(l)) return l.map((x) => say(x, unit)).filter(Boolean).join(', ');
    }
    return '';
  };
  const known = new Map<ExpressId, string>();
  const textOf = (id: ExpressId): string => known.get(id) ?? known.set(id, valueOf(id)).get(id)!;
  /** 세트들에서 그 속성의 개체: 명세의 세트가 먼저다. 값이 빈 것보다 적힌 것이 먼저다 */
  const seek = (sets: readonly ExpressId[], set: string, prop: string): ExpressId => {
    const found = sets.flatMap((s) => ((p) => (p?.kind === 'pset' ? ((e) => (e && !e.view.nested ? [{ id: e.view.id, own: p.name.toLowerCase() === set.toLowerCase() }] : []))(p.byName.get(prop.toLowerCase())) : []))(parsedSet(store, s)));
    const pick = [...found.filter((f) => f.own), ...found.filter((f) => !f.own)];
    return (pick.find((f) => textOf(f.id)) ?? pick[0])?.id ?? 0;
  };
  const read = (sets: readonly ExpressId[], { set, props }: { set: string; props: readonly string[] }, both = false): string | undefined => {
    const all = props.map((p) => seek(sets, set, p)).filter(Boolean);
    const texts = [...new Set(all.map(textOf).filter(Boolean))];
    return texts.length ? (both ? texts.join(' · ') : texts[0]) : all.length ? '' : undefined;
  };
  // 그 이름의 속성이 하나도 없는 칸은 요소마다 묻지 않는다
  const names = new Set<string>();
  for (const p of idsOf(store, 'IfcProperty')) names.add(nameOf(store, p).toLowerCase());
  const fields = (Object.keys(FIELDS) as AssetField[]).filter((f) => FIELDS[f].props.some((p) => names.has(p.toLowerCase())));
  const papers = DOCS.filter((p) => names.has(p.toLowerCase()));

  // 문서: 요소나 형식에 이은 것(IfcRelAssociatesDocument)
  const docs = new Map<ExpressId, ExpressId[]>();
  for (const r of idsOf(store, 'IfcRelAssociatesDocument')) ((d) => d && refs(attr(store, r, 'RelatedObjects')).forEach((o) => docs.get(o)?.push(d) ?? docs.set(o, [d])))(ref(attr(store, r, 'RelatingDocument')));
  const infos = new Map<ExpressId, ExpressId>();
  if (docs.size || papers.length) for (const d of idsOf(store, 'IfcDocumentInformation')) for (const r of refs(attr(store, d, 'DocumentReferences'))) infos.set(r, d);
  const docOf = (id: ExpressId): AssetDoc | null => {
    if (!store.has(id)) return null;
    const list = [id, isA(store, id, 'IfcDocumentInformation') ? 0 : ref(attr(store, id, 'ReferencedDocument')) || infos.get(id) || 0].filter(Boolean);
    const first = (names_: readonly string[]): string => list.reduce((s, x) => s || str(attrAny(store, x, names_)).trim(), '');
    const [name, url] = [first(['Name']) || first(['Identification', 'ItemReference', 'DocumentId']), first(['Location'])];
    return name || url ? { name: name || url, url } : null;
  };

  // 방의 관계
  const add = (to: Map<ExpressId, ExpressId[]>, k: ExpressId, room: ExpressId): void => ((l) => (l ? void (l.includes(room) || l.push(room)) : void to.set(k, [room])))(to.get(k));
  const [held, bound] = [new Map<ExpressId, ExpressId[]>(), new Map<ExpressId, ExpressId[]>()];
  for (const rel of ['IfcRelContainedInSpatialStructure', 'IfcRelReferencedInSpatialStructure'])
    for (const r of idsOf(store, rel)) ((at) => at && isA(store, at, 'IfcSpace') && refs(attr(store, r, 'RelatedElements')).forEach((x) => add(held, x, at)))(ref(attr(store, r, 'RelatingStructure')));
  for (const r of idsOf(store, 'IfcRelSpaceBoundary')) ((at, x) => at && x && isA(store, at, 'IfcSpace') && add(bound, x, at))(ref(attr(store, r, 'RelatingSpace')), ref(attr(store, r, 'RelatedBuildingElement')));
  // 계통: 요소에 이은 것, 없으면 포트에 이은 것
  const systems = new Map<ExpressId, string[]>();
  for (const r of idsOf(store, 'IfcRelAssignsToGroup')) {
    const g = ref(attr(store, r, 'RelatingGroup'));
    if (!g || !isA(store, g, 'IfcSystem') || isA(store, g, 'IfcZone') || isA(store, g, 'IfcStructuralAnalysisModel')) continue;
    const name = (nameOf(store, g) || textAttr(store, g, 'LongName')).trim();
    if (name) for (const x of refs(attr(store, r, 'RelatedObjects'))) ((l) => (l ? l.includes(name) || l.push(name) : systems.set(x, [name])))(systems.get(x));
  }
  const ports = new Map<ExpressId, ExpressId[]>();
  if (systems.size) {
    for (const r of idsOf(store, 'IfcRelConnectsPortToElement')) add(ports, ref(attr(store, r, 'RelatedElement')), ref(attr(store, r, 'RelatingPort')));
    for (const r of idsOf(store, 'IfcRelNests')) for (const p of refs(attr(store, r, 'RelatedObjects'))) if (isA(store, p, 'IfcPort')) add(ports, ref(attr(store, r, 'RelatingObject')), p);
  }

  const bundled = (id: ExpressId): boolean => /^IfcDistribution(Element|FlowElement)$/.test(classOf(store, id)) && !ref(attr(store, id, 'Representation'));
  const assets: AssetFact[] = [];
  for (const root of ROOTS)
    for (const id of idsOf(store, root)) {
      if (bundled(id) || whole(id).some((w) => isA(store, w, root) && !bundled(w))) continue;
      const type = typeObjectOf(store, id);
      const own = classOf(store, id);
      const cls = PLAIN.test(own) && type ? ((t) => (isA(store, type, 'IfcDistributionElementType') && !PLAIN.test(t) ? t : own))(classOf(store, type).replace(/Type$/, '')) : own;
      if (root === 'IfcDistributionElement' && RUNS.test(cls)) continue;
      const pre = ((k) => (k === 'NOTDEFINED' || k === 'USERDEFINED' ? '' : k))(kindOf(store, id, 'PredefinedType') || kindOf(store, id, 'OperationType') || enumOf(store, type, 'PredefinedType'));
      const group: AssetGroup = root === 'IfcDoor' ? 'door' : root === 'IfcWindow' ? 'window' : root === 'IfcFurnishingElement' ? 'furniture' : FIRE_KINDS.test(pre) ? 'fire' : (GROUPS.find(([r]) => r.test(cls))?.[1] ?? (PLAIN.test(cls) ? 'etc' : 'mech'));
      const mine = index.defs.get(id) ?? [];
      const theirs = type ? typeSetIds(store, type) : [];
      const said: AssetFact['said'] = {};
      for (const f of fields) {
        const both = f === 'model';
        const [a, b] = [read(mine, FIELDS[f], both), FIELDS[f].lone ? undefined : read(theirs, FIELDS[f], both)];
        if (a !== undefined || b !== undefined) said[f] = { ...(a === undefined ? {} : { own: a }), ...(b === undefined ? {} : { type: b }) } as AssetSaid;
      }
      const linked = (who: ExpressId, sets: readonly ExpressId[], from?: true): AssetDoc[] =>
        [...(docs.get(who) ?? []), ...papers.map((p) => ref(attr(store, seek(sets, FIELDS.maker.set, p), 'PropertyReference')))].flatMap((d) => ((x) => (x ? [{ ...x, ...(from ? { type: from } : {}) }] : []))(d ? docOf(d) : null));
      const papers_ = [...linked(id, mine), ...(type ? linked(type, theirs, true) : [])];
      const up = [id, ...whole(id)];
      const rooms = up.map((x) => held.get(x)).find(Boolean);
      const lines = systems.get(id) ?? (ports.get(id) ?? []).flatMap((p) => systems.get(p) ?? []);
      const kind = type ? nameOf(store, type).trim() : '';
      assets.push({
        id, guid: textAttr(store, id, 'GlobalId'), cls, pre, group, name: nameOf(store, id).trim(), tag: textAttr(store, id, 'Tag').trim(),
        ...(type ? { type: { guid: textAttr(store, type, 'GlobalId'), name: kind || textAttr(store, id, 'ObjectType').trim() } } : textAttr(store, id, 'ObjectType').trim() ? { type: { guid: '', name: textAttr(store, id, 'ObjectType').trim() } } : {}),
        ...(rooms ? { held: rooms } : {}), ...((b) => (b ? { bound: b } : {}))((group === 'door' || group === 'window') && bound.get(id)),
        systems: [...new Set(lines)], said, ...(papers_.length ? { docs: papers_.filter((d, i) => papers_.findIndex((x) => x.name === d.name && x.url === d.url) === i) } : {}),
      });
    }
  const zones = Array.from(idsOf(store, 'IfcZone'), (z) => ({ name: (nameOf(store, z) || textAttr(store, z, 'LongName')).trim(), rooms: groupMembers(store, z).filter((r) => isA(store, r, 'IfcSpace')) })).filter((z) => z.name && z.rooms.length);
  // 유지 보수의 일과 자산에 든 요소를 장부의 기기로: 부품이면 그것이 이룬 기기다
  const mine = new Set(assets.map((a) => a.id));
  const seated: Seated = (ids) => {
    const items = new Set<ExpressId>();
    let more = 0;
    for (const id of ids) ((x) => (x === undefined ? more++ : items.add(x)))([id, ...whole(id)].find((x) => mine.has(x)));
    return { items: [...items], more };
  };
  return { assets, zones, jobs: upkeepJobs(store, seated), ...assetDeeds(store, seated) };
}
