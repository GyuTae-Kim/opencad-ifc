/** 열관류율 표(104차)의 시험이 쓰는 작은 IFC: 표(mm)에서 켜가 있는 벽 · 바닥판 · 지붕판(기울 수 있다) · 기둥 · 창과 문 · 방을 적는다. 답은 시험이 그 표에서 따로 셈한다 */
import { CutTool, type P2 } from './areaifc';

export interface Stuff {
  name: string;
  lambda?: number;
  /** 습기 저항(113차 결로 보기): 마를 때와 습할 때 */
  dry?: number;
  wet?: number;
}
export interface ThermItem {
  cls: 'WALL' | 'SLAB' | 'ROOF' | 'COLUMN' | 'BEAM' | 'SPACE' | 'COVERING' | 'CURTAINWALL' | /** 천장에 다는 것들(108차 천장도) */ 'LIGHTFIXTURE' | 'AIRTERMINAL' | 'FIRESUPPRESSIONTERMINAL' | 'SENSOR' | 'BUILDINGELEMENTPROXY' | /** 바닥의 배수구(114차) */ 'WASTETERMINAL' | /** 지나가는 것들(109차) */ 'DUCTSEGMENT' | 'PIPESEGMENT' | 'CABLECARRIERSEGMENT' | /** 막는 것들과 가구와 승강기(115차 떨어질 수 있는 가장자리) */ 'RAILING' | 'PLATE' | 'MEMBER' | 'FURNITURE' | 'TRANSPORTELEMENT' | /** 바퀴로 갈 수 있는 길(116차) */ 'RAMP' | 'STAIR' | 'SANITARYTERMINAL' | /** 꺼낼 설비(123차) */ 'BOILER' | /** 땅(131차 비계): side로 기운 땅 */ 'GEOGRAPHICELEMENT';
  storey: number;
  /** 위에서 본 고리를 층의 바닥에서 z만큼 위에 h만큼 세운 것 */
  ring: readonly P2[];
  voids?: readonly (readonly P2[])[];
  z?: number;
  h?: number;
  /** 옆에서 본 고리(x, z)를 y의 from에서 to까지 민 것: 기운 지붕과 박공벽 */
  side?: { ring: readonly P2[]; from: number; to: number };
  name?: string;
  type?: string;
  /** 켜: 재료와 두께(mm) */
  layers?: readonly (readonly [stuff: string, thick: number, /** 바람이 지나는 공기층(113차) */ flow?: boolean])[];
  /** 켜를 쌓는 쪽(113차 — IfcMaterialLayerSetUsage): 요소의 축과 부호. 첫 켜가 그 반대쪽 면에서 시작한다. 없으면 적지 않는다 */
  way?: readonly [axis: 'x' | 'y' | 'z', sign: 1 | -1];
  material?: string;
  /** 창과 문: 뚫는 자리와 끼우는 것 */
  holes?: readonly { /** NONE이면 뚫기만 한다 */ cls: 'WINDOW' | 'DOOR' | 'NONE'; ring: readonly P2[]; z: number; h: number; name?: string; u?: number; outer?: boolean; sound?: string; /** 창짝의 여는 방식(116차) */ pane?: string; /** 창짝마다의 여는 방식과 자리, 나누는 선의 자리(119차 — op는 나눈 꼴) */ panes?: readonly (readonly [way: string, at: string])[]; splits?: Readonly<Record<string, number>>; /** 문의 여는 방식과, 문틀의 밑틀의 높이 */ op?: string; sill?: number }[];
  u?: number;
  outer?: boolean;
  /** 적힌 소리를 막는 값의 글(118차 — AcousticRating) */
  sound?: string;
  /** 적힌 물매(도, 115차 — PitchAngle). typed면 형식에 적는다 */
  pitch?: number;
  typed?: true;
  pt?: string;
  /** 이것이 덮은 것(보온)의 이름(109차) */
  of?: string;
  /** 엘리베이터의 칸의 안 치수(폭 · 깊이 · 높이)와, 포트로 이어진 것의 이름(123차) */
  cabin?: readonly [number, number, number];
  joins?: string;
}
export interface ThermHouse {
  storeys: readonly { name: string; z: number }[];
  items: readonly ThermItem[];
  stuffs?: readonly Stuff[];
}
export interface ThermOpts {
  unit?: 'mm' | 'm' | 'ft';
  turn?: number;
  at?: readonly [number, number, number];
  /** 진북의 방향(모형 좌표) */
  north?: P2;
  /** 각의 단위가 도인 파일 */
  deg?: true;
  /** 대지(133차): 위에서 본 고리와 밑의 높이와 두께 */
  site?: { ring: readonly P2[]; z: number; h: number };
}
/** 켜를 쌓기 시작하는 면(요소의 축에서 mm) */
function startOf({ ring, z = 0, h = 2800 }: ThermItem, [axis, sign]: NonNullable<ThermItem['way']>): number {
  const all = axis === 'z' ? [z, z + h] : ring.map((p) => p[axis === 'x' ? 0 : 1]);
  return sign > 0 ? Math.min(...all) : Math.max(...all);
}
const SETS: Readonly<Record<string, string>> = { WALL: 'Pset_WallCommon', SLAB: 'Pset_SlabCommon', ROOF: 'Pset_RoofCommon', WINDOW: 'Pset_WindowCommon', DOOR: 'Pset_DoorCommon', CURTAINWALL: 'Pset_CurtainWallCommon' };

export function thermIfc({ storeys, items, stuffs = [] }: ThermHouse, { unit = 'mm', turn = 0, at = [0, 0, 0], north, deg, site }: ThermOpts = {}): string {
  const t = new CutTool({ mm: 1, m: 1e-3, ft: 1 / 304.8 }[unit]);
  const { add, id, text, local, place, L, R, way, point } = t;
  const metre = add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)');
  const length = unit === 'm' ? metre : unit === 'mm' ? add('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)') : add(`IFCCONVERSIONBASEDUNIT(${add('IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0)')},.LENGTHUNIT.,'ft',${add(`IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.3048),${metre})`)})`);
  t.ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${place([0, 0, 0])},${north ? way(north) : '$'})`);
  const project = add(`IFCPROJECT(${id()},$,'P',$,$,$,$,(${t.ctx}),${add(`IFCUNITASSIGNMENT((${length},${add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)')},${deg ? add(`IFCCONVERSIONBASEDUNIT(${add('IFCDIMENSIONALEXPONENTS(0,0,0,0,0,0,0)')},.PLANEANGLEUNIT.,'DEGREE',${add(`IFCMEASUREWITHUNIT(IFCPLANEANGLEMEASURE(${Math.PI / 180}),${add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')})`)})`) : add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')}))`)})`);
  const a = (turn * Math.PI) / 180;
  const home = local('$', place(at, [Math.cos(a), Math.sin(a), 0]));
  const hall = add(`IFCBUILDING(${id()},$,'A',$,$,${home},$,$,.ELEMENT.,$,$,$)`);
  const plot = site && add(`IFCSITE(${id()},$,'대지',$,$,${home},${t.shape(t.prism([site.ring], site.z, site.h))},$,.ELEMENT.,$,$,$,$,$)`);
  if (plot) add(`IFCRELAGGREGATES(${id()},$,$,$,${project},(${plot}))`);
  add(`IFCRELAGGREGATES(${id()},$,$,$,${plot ?? project},(${hall}))`);
  const floors = storeys.map((s) => ((p) => ({ p, own: add(`IFCBUILDINGSTOREY(${id()},$,${text(s.name)},$,$,${p},$,$,.ELEMENT.,${L(s.z)})`), kids: [] as string[], rooms: [] as string[] }))(local(home, place([0, 0, s.z]))));
  add(`IFCRELAGGREGATES(${id()},$,$,$,${hall},(${floors.map((f) => f.own)}))`);
  const stuff = new Map<string, string>();
  const material = (name: string): string => {
    if (!stuff.has(name)) stuff.set(name, add(`IFCMATERIAL(${text(name)},$,$)`));
    return stuff.get(name)!;
  };
  for (const s of stuffs) if (s.dry ?? s.wet) add(`IFCMATERIALPROPERTIES('Pset_MaterialHygroscopic',$,(${[['Lower', s.dry], ['Upper', s.wet]].flatMap(([n, v]) => (v ? [add(`IFCPROPERTYSINGLEVALUE('${n}VaporResistanceFactor',$,IFCPOSITIVERATIOMEASURE(${R(v as number)}),$)`)] : []))}),${material(s.name)})`);
  for (const s of stuffs) if (s.lambda !== undefined) add(`IFCMATERIALPROPERTIES('Pset_MaterialThermal',$,(${add(`IFCPROPERTYSINGLEVALUE('ThermalConductivity',$,IFCTHERMALCONDUCTIVITYMEASURE(${R(s.lambda)}),$)`)}),${material(s.name)})`);
  const said = (own: string, cls: string, { u, outer, sound, pitch, typed }: { u?: number | undefined; outer?: boolean | undefined; sound?: string | undefined; pitch?: number | undefined; typed?: true | undefined }): void => {
    const angle = pitch === undefined ? [] : [add(`IFCPROPERTYSINGLEVALUE('PitchAngle',$,IFCPLANEANGLEMEASURE(${R(deg ? pitch : (pitch * Math.PI) / 180)}),$)`)];
    if (typed) add(`IFCRELDEFINESBYTYPE(${id()},$,$,$,(${own}),${add(`IFC${cls}TYPE(${id()},$,'T',$,$,(${add(`IFCPROPERTYSET(${id()},$,'${SETS[cls]}',$,(${angle}))`)}),$,$,$,.NOTDEFINED.)`)})`);
    const list = [...(typed ? [] : angle), ...(u === undefined ? [] : [add(`IFCPROPERTYSINGLEVALUE('ThermalTransmittance',$,IFCTHERMALTRANSMITTANCEMEASURE(${R(u)}),$)`)]), ...(outer === undefined ? [] : [add(`IFCPROPERTYSINGLEVALUE('IsExternal',$,IFCBOOLEAN(${outer ? '.T.' : '.F.'}),$)`)]), ...(sound === undefined ? [] : [add(`IFCPROPERTYSINGLEVALUE('AcousticRating',$,IFCLABEL(${text(sound)}),$)`)])];
    if (list.length) add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${own}),${add(`IFCPROPERTYSET(${id()},$,'${SETS[cls] ?? 'Pset_ElementCommon'}',$,(${list}))`)})`);
  };
  const sets = new Map<string, string>();
  const named = new Map<string, string>();
  for (const b of items) {
    const f = floors[b.storey]!;
    const p = local(f.p, place([0, 0, 0]));
    const poly = (r: readonly P2[]): string => add(`IFCPOLYLINE((${[...r, r[0]!].map(point)}))`);
    // 옆에서 본 고리: x축은 그대로, 단면의 y가 위를 본다(민 쪽은 -y)
    const solid = b.side
      ? add(`IFCEXTRUDEDAREASOLID(${add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${poly(b.side.ring)})`)},${add(`IFCAXIS2PLACEMENT3D(${point([0, b.side.to, 0])},${way([0, -1, 0])},${way([1, 0, 0])})`)},${way([0, 0, 1])},${L(b.side.to - b.side.from)})`)
      : t.prism([b.ring, ...(b.voids ?? [])], b.z ?? 0, b.h ?? 2800);
    const tail = b.cls === 'SPACE' ? "'',.ELEMENT.,$,$" : `$,${b.pt ? `.${b.pt}.` : '$'}`;
    const own = add(`IFC${b.cls}(${id()},$,${text(b.name ?? '')},$,${b.type ? text(b.type) : '$'},${p},${t.shape(solid)},${tail})`);
    (b.cls === 'SPACE' ? f.rooms : f.kids).push(own);
    said(own, b.cls, b);
    if (b.name) named.set(b.name, own);
    if (b.cabin) add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${own}),${add(`IFCPROPERTYSET(${id()},$,'Pset_TransportElementElevator',$,(${b.cabin.map((v, k) => add(`IFCPROPERTYSINGLEVALUE('${['ClearWidth', 'ClearDepth', 'ClearHeight'][k]}',$,IFCPOSITIVELENGTHMEASURE(${L(v)}),$)`))}))`)})`);
    if (b.joins) {
      const ports = [own, named.get(b.joins)!].map((x) => ((port) => (add(`IFCRELNESTS(${id()},$,$,$,${x},(${port}))`), port))(add(`IFCDISTRIBUTIONPORT(${id()},$,$,$,$,$,$,$,$,$)`)));
      add(`IFCRELCONNECTSPORTS(${id()},$,$,$,${ports[0]},${ports[1]},$)`);
    }
    if (b.of) add(`IFCRELCOVERSBLDGELEMENTS(${id()},$,$,$,${named.get(b.of)},(${own}))`);
    if (b.layers) {
      const key = JSON.stringify([b.layers, b.type]);
      if (!sets.has(key)) sets.set(key, add(`IFCMATERIALLAYERSET((${b.layers.map(([s, w, flow]) => add(`IFCMATERIALLAYER(${material(s)},${L(w)},${flow ? '.T.' : '$'},$,$,$,$)`))}),${b.type ? text(b.type) : '$'},$)`));
      const use = b.way && add(`IFCMATERIALLAYERSETUSAGE(${sets.get(key)},.AXIS${{ x: 1, y: 2, z: 3 }[b.way[0]]}.,.${b.way[1] > 0 ? 'POSITIVE' : 'NEGATIVE'}.,${L(startOf(b, b.way))},$)`);
      add(`IFCRELASSOCIATESMATERIAL(${id()},$,$,$,(${own}),${use ?? sets.get(key)})`);
    } else if (b.material) add(`IFCRELASSOCIATESMATERIAL(${id()},$,$,$,(${own}),${material(b.material)})`);
    for (const w of b.holes ?? []) {
      const at0 = local(p, place([0, 0, 0]));
      const hole = add(`IFCOPENINGELEMENT(${id()},$,$,$,$,${at0},${t.shape(t.prism([w.ring], w.z, w.h))},$,.OPENING.)`);
      add(`IFCRELVOIDSELEMENT(${id()},$,$,$,${own},${hole})`);
      if (w.cls === 'NONE') continue;
      // 끼운 것은 개구부의 가운데 60 mm(판에 난 지붕창은 눕힌 60 mm)
      const [x0, y0] = [Math.min(...w.ring.map((q) => q[0])), Math.min(...w.ring.map((q) => q[1]))];
      const [x1, y1] = [Math.max(...w.ring.map((q) => q[0])), Math.max(...w.ring.map((q) => q[1]))];
      const across = x1 - x0 >= y1 - y0;
      const mid = across ? (y0 + y1) / 2 : (x0 + x1) / 2;
      // 비스듬한 벽(118차): 고리의 첫 변이 벽을 따른다
      const [p0, p1, p2, p3] = w.ring as [P2, P2, P2, P2];
      const lean = w.ring.length === 4 && Math.min(Math.abs(p1[0] - p0[0]), Math.abs(p1[1] - p0[1])) > 1;
      const deep = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]);
      const mids = ([[p0, p3, -1], [p1, p2, -1], [p1, p2, 1], [p0, p3, 1]] as const).map(([a, b, k]): P2 => [(a[0] + b[0]) / 2 + ((p3[0] - p0[0]) / deep) * 30 * k, (a[1] + b[1]) / 2 + ((p3[1] - p0[1]) / deep) * 30 * k]);
      const long = lean ? Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) : across ? x1 - x0 : y1 - y0;
      const box: P2[] = lean ? mids : across ? [[x0, mid - 30], [x1, mid - 30], [x1, mid + 30], [x0, mid + 30]] : [[mid - 30, y0], [mid + 30, y0], [mid + 30, y1], [mid - 30, y1]];
      const fit = add(`IFC${w.cls}(${id()},$,${text(w.name ?? '')},$,$,${local(at0, place([0, 0, 0]))},${t.shape(b.cls === 'SLAB' || b.cls === 'ROOF' ? t.prism([w.ring], w.z + w.h / 2, 60) : w.sill ? `${t.prism([box], w.z + w.sill + 5, w.h - w.sill - 5)},${t.prism([w.ring], w.z, w.sill)}` : t.prism([box], w.z, w.h))},$,${L(b.cls === 'SLAB' || b.cls === 'ROOF' ? y1 - y0 : w.h)},${L(long)},$,${w.op ? `.${w.op}.` : '$'},$)`);
      add(`IFCRELFILLSELEMENT(${id()},$,$,$,${hole},${fit})`);
      f.kids.push(fit);
      said(fit, w.cls, w);
      const set = (name: string, props: readonly string[]): void => void add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${fit}),${add(`IFCPROPERTYSET(${id()},$,'${name}',$,(${props.map((p) => add(p))}))`)})`);
      for (const [way, at] of w.panes ?? []) set('Pset_WindowPanelProperties', [`IFCPROPERTYENUMERATEDVALUE('OperationType',$,(IFCLABEL('${way}')),$)`, `IFCPROPERTYENUMERATEDVALUE('PanelPosition',$,(IFCLABEL('${at}')),$)`]);
      if (w.splits) set('Pset_WindowLiningProperties', Object.entries(w.splits).map(([k, v]) => `IFCPROPERTYSINGLEVALUE('${k}',$,IFCREAL(${v.toFixed(4)}),$)`));
      if (w.pane) add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${fit}),${add(`IFCPROPERTYSET(${id()},$,'Pset_WindowPanelProperties',$,(${add(`IFCPROPERTYENUMERATEDVALUE('OperationType',$,(IFCLABEL('${w.pane}')),$)`)}))`)})`);
    }
  }
  for (const f of floors) {
    if (f.kids.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${id()},$,$,$,(${f.kids}),${f.own})`);
    if (f.rooms.length) add(`IFCRELAGGREGATES(${id()},$,$,$,${f.own},(${f.rooms}))`);
  }
  return t.file();
}
/** 네모 */
export const box = (x: number, y: number, w: number, d: number): P2[] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
