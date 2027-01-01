/** 양중 검토(127차)의 시험과 견줌이 쓰는 작은 IFC: 부재의 표(mm)에서 파일을 적는다. 답은 부르는 쪽이 그 표에서 따로 셈한다 */
import { G } from './house';

export type V3 = [number, number, number];
export type P2 = [number, number];
export interface LiftItem {
  /** IFC를 뺀 클래스. 없으면 BUILDINGELEMENTPROXY */
  cls?: string;
  name: string;
  /** 0 · 1(층의 차례). 모듈에 든 것에는 적지 않는다 */
  storey?: number;
  /** 놓인 자리와, 세로축으로 돌린 각(도)이나 x축과 z축의 방향 */
  at?: V3;
  turn?: number;
  axes?: readonly [x: V3, z: V3];
  /** 밑면의 고리(반시계)와 밀 높이. 없으면 반지름 r의 원이거나 형상이 없는 것이다 */
  ring?: readonly P2[];
  r?: number;
  h?: number;
  /** 뺄 상자들(부재의 좌표): 작은 귀와 크기 */
  cuts?: readonly (readonly [V3, V3])[];
  /** 옆면을 적지 않는다(닫히지 않은 형상) */
  open?: true;
  stuff?: string;
  /** y로 쌓은 켜(이름이 없으면 공기층). 빼면 stuff */
  layers?: readonly { name: string; thick: number; air?: true }[];
  /** 적힌 무게(kg) */
  net?: number;
  gross?: number;
  type?: string;
  /** 저를 품은 것(items의 차례) */
  within?: number;
}
export interface LiftFile {
  unit?: 'mm' | 'm' | 'ft';
  /** 온 모형을 옮긴 자리(mm)와 돌린 각(도) */
  move?: V3;
  spin?: number;
  /** 재질에 적힌 밀도(kg/m³) */
  density?: Readonly<Record<string, number>>;
  /** 일정: 일의 이름과 거기 든 것들(items의 차례), 시작과 끝(없으면 2027-02-01에서 02-05) */
  tasks?: readonly (readonly [name: string, items: readonly number[], from?: string, to?: string])[];
  storeys?: readonly (readonly [name: string, z: number])[];
}
const PER = { mm: 1, m: 1000, ft: 304.8 };
export const box2 = (w: number, d: number, x = 0, y = 0): P2[] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];

export function liftIfc(items: readonly LiftItem[], { unit = 'mm', move = [0, 0, 0], spin = 0, density = {}, tasks = [], storeys = [['1층', 0], ['2층', 3000]] }: LiftFile = {}): string {
  const lines: string[] = [];
  let n = 1;
  const add = (t: string): string => (lines.push(`#${n}=${t};`), `#${n++}`);
  const real = (v: number): string => ((s) => (s.includes('e') ? Number(s).toFixed(12) : s.includes('.') ? s : `${s}.`))(String(v));
  const L = (v: number): string => real(Number((v / PER[unit]).toPrecision(15)));
  const pt = (p: readonly number[]): string => add(`IFCCARTESIANPOINT((${p.map(L)}))`);
  const dir = (p: readonly number[]): string => add(`IFCDIRECTION((${p.map(real)}))`);
  const frame = (p: readonly number[], x?: readonly number[], z?: readonly number[]): string => add(`IFCAXIS2PLACEMENT3D(${pt(p)},${z || x ? dir(z ?? [0, 0, 1]) : '$'},${x ? dir(x) : '$'})`);
  const turned = (deg: number): V3 | undefined => (deg ? [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180), 0] : undefined);
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${frame([0, 0, 0])},$)`);
  const metre = (p = '$'): string => add(`IFCSIUNIT(*,.LENGTHUNIT.,${p},.METRE.)`);
  const long = unit === 'ft' ? add(`IFCCONVERSIONBASEDUNIT(${add('IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0)')},.LENGTHUNIT.,'FOOT',${add(`IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.3048),${metre()})`)})`) : metre(unit === 'm' ? '$' : '.MILLI.');
  const units = add(`IFCUNITASSIGNMENT((${long},${add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)')},${add('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)')},${add('IFCSIUNIT(*,.MASSUNIT.,.KILO.,.GRAM.)')},${add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')}))`);
  let g = 1;
  const guid = (): string => G(g++);
  const project = add(`IFCPROJECT('${G(900_001)}',$,'P',$,$,$,$,(${ctx}),${units})`);
  const [site, house] = ['SITE', 'BUILDING'].map((c, i) => add(`IFC${c}('${G(900_002 + i)}',$,'${c}',$,$,${add(`IFCLOCALPLACEMENT($,${frame([0, 0, 0])})`)},$,$,.ELEMENT.,$,$,$${c === 'SITE' ? ',$,$' : ''})`)) as [string, string];
  const root = add(`IFCLOCALPLACEMENT($,${frame(move, turned(spin))})`);
  const floors = storeys.map(([name, z], i) => ({ place: add(`IFCLOCALPLACEMENT(${root},${frame([0, 0, z])})`), id: '', name, z, i })).map((s) => ({ ...s, id: add(`IFCBUILDINGSTOREY('${G(900_010 + s.i)}',$,'${s.name}',$,$,${s.place},$,$,.ELEMENT.,${L(s.z + move[2])})`) }));
  add(`IFCRELAGGREGATES('${guid()}',$,$,$,${project},(${site}))`);
  add(`IFCRELAGGREGATES('${guid()}',$,$,$,${site},(${house}))`);
  add(`IFCRELAGGREGATES('${guid()}',$,$,$,${house},(${floors.map((f) => f.id)}))`);
  const stuffs = new Map<string, string>();
  const stuffOf = (name: string): string => stuffs.get(name) ?? stuffs.set(name, add(`IFCMATERIAL('${name}',$,$)`)).get(name)!;
  const poly = (ring: readonly P2[]): string => add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${add(`IFCPOLYLINE((${[...ring, ring[0]!].map(pt)}))`)})`);
  const push = (profile: string, h: number, z = 0): string => add(`IFCEXTRUDEDAREASOLID(${profile},${frame([0, 0, z])},${dir([0, 0, 1])},${L(h)})`);
  const shape = (item: string, kind = 'SweptSolid'): string => add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${ctx},'Body','${kind}',(${item}))`)}))`);
  const ids: string[] = [];
  const storeyOf = (i: LiftItem): number => (i.within === undefined ? (i.storey ?? 0) : storeyOf(items[i.within]!));
  for (const i of items) {
    const cls = i.cls ?? 'BUILDINGELEMENTPROXY';
    const place = add(`IFCLOCALPLACEMENT(${floors[storeyOf(i)]!.place},${frame(i.at ?? [0, 0, 0], i.axes?.[0] ?? turned(i.turn ?? 0), i.axes?.[1])})`);
    const body = i.open && i.ring ? shape(add(`IFCSHELLBASEDSURFACEMODEL((${add(`IFCOPENSHELL((${[0, i.h!].map((z) => add(`IFCFACE((${add(`IFCFACEOUTERBOUND(${add(`IFCPOLYLOOP((${i.ring!.map(([x, y]) => pt([x, y, z]))}))`)},.T.)`)}))`))}))`)}))`), 'SurfaceModel') : i.ring || i.r ? shape(push(i.ring ? poly(i.ring) : add(`IFCCIRCLEPROFILEDEF(.AREA.,$,$,${L(i.r!)})`), i.h!)) : '$';
    const tail = cls === 'ELEMENTASSEMBLY' ? ',$,$,$' : /^(WALL|SLAB|COLUMN|BEAM|PLATE|MEMBER|FOOTING|BUILDINGELEMENTPROXY|COVERING|RAILING|UNITARYEQUIPMENT|PUMP|TANK|BUILDINGELEMENTPART|DISCRETEACCESSORY|STAIR|ROOF|PIPESEGMENT|VALVE)$/.test(cls) ? ',$,$' : cls === 'REINFORCINGBAR' ? ',$,$,$,$,$,$,$' : cls === 'STAIRFLIGHT' ? ',$,$,$,$,$,$' : ',$';
    const id = add(`IFC${cls}('${G(1000 + ids.length)}',$,'${i.name}',$,$,${place},${body}${tail})`);
    ids.push(id);
    for (const [lo, size] of i.cuts ?? []) {
      const hole = add(`IFCOPENINGELEMENT('${guid()}',$,'구멍',$,$,${add(`IFCLOCALPLACEMENT(${place},${frame(lo)})`)},${shape(push(poly(box2(size[0], size[1])), size[2]))},$,$)`);
      add(`IFCRELVOIDSELEMENT('${guid()}',$,$,$,${id},${hole})`);
    }
    if (i.layers) {
      const set = add(`IFCMATERIALLAYERSET((${i.layers.map((l) => add(`IFCMATERIALLAYER(${l.air ? '$' : stuffOf(l.name)},${L(l.thick)},${l.air ? '.T.' : '$'},$,$,$,$)`))}),$,$)`);
      add(`IFCRELASSOCIATESMATERIAL('${guid()}',$,$,$,(${id}),${add(`IFCMATERIALLAYERSETUSAGE(${set},.AXIS2.,.POSITIVE.,0.,$)`)})`);
    } else if (i.stuff) add(`IFCRELASSOCIATESMATERIAL('${guid()}',$,$,$,(${id}),${stuffOf(i.stuff)})`);
    const qty = ([['NetWeight', i.net], ['GrossWeight', i.gross]] as const).flatMap(([k, v]) => (v === undefined ? [] : [add(`IFCQUANTITYWEIGHT('${k}',$,$,${real(v)},$)`)]));
    if (qty.length) add(`IFCRELDEFINESBYPROPERTIES('${guid()}',$,$,$,(${id}),${add(`IFCELEMENTQUANTITY('${guid()}',$,'Qto_BodyGeometryValidation',$,$,(${qty}))`)})`);
    if (i.type) add(`IFCRELDEFINESBYTYPE('${guid()}',$,$,$,(${id}),${add(`IFC${cls}TYPE('${guid()}',$,'${i.type}',$,$,$,$,$,$${cls === 'ELEMENTASSEMBLY' ? ',.NOTDEFINED.' : ',.NOTDEFINED.'})`)})`);
  }
  items.forEach((_, k) => ((own) => own.length && add(`IFCRELAGGREGATES('${guid()}',$,$,$,${ids[k]},(${own}))`))(items.flatMap((i, j) => (i.within === k ? [ids[j]!] : []))));
  floors.forEach((f) => ((own) => own.length && add(`IFCRELCONTAINEDINSPATIALSTRUCTURE('${guid()}',$,$,$,(${own}),${f.id})`))(items.flatMap((i, j) => (i.within === undefined && (i.storey ?? 0) === f.i ? [ids[j]!] : []))));
  for (const [name, v] of Object.entries(density)) add(`IFCMATERIALPROPERTIES('Pset_MaterialCommon',$,(${add(`IFCPROPERTYSINGLEVALUE('MassDensity',$,IFCMASSDENSITYMEASURE(${real(v)}),$)`)}),${stuffOf(name)})`);
  tasks.forEach(([name, own, from = '2027-02-01', to = '2027-02-05']) => {
    const task = add(`IFCTASK('${guid()}',$,'${name}',$,$,'${name}',$,$,$,.F.,$,${add(`IFCTASKTIME($,$,$,$,$,'${from}T08:00:00','${to}T17:00:00',$,$,$,$,$,$,$,$,$,$,$,$,$)`)},.CONSTRUCTION.)`);
    add(`IFCRELASSIGNSTOPROCESS('${guid()}',$,$,$,(${own.map((k) => ids[k]!)}),$,${task},$)`);
  });
  return `ISO-10303-21;\nHEADER;FILE_DESCRIPTION((''),'2;1');FILE_NAME('','',(''),(''),'','','');FILE_SCHEMA(('IFC4'));ENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}
