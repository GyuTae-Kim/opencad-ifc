/** 설비 물량표(94차)의 시험과 견줌이 쓰는 작은 IFC: 두 점을 이은 관(mm)과 이음쇠의 표에서 설비 파일을 적는다. 답은 부르는 쪽이 그 표에서 따로 셈한다 */
import { CutTool, type P2 } from './areaifc';

export type P3 = [number, number, number];
/** 단면: 원(d) · 네모(w × h) · 타원(w × h, oval). t는 두께(없으면 속이 찬 것) */
export interface Section {
  d?: number;
  w?: number;
  h?: number;
  t?: number;
  oval?: true;
  /** 위가 트인 트레이(두께 t) */
  tray?: true;
}
export interface Item {
  /** 없으면 PIPESEGMENT */
  cls?: string;
  storey?: number;
  name?: string;
  pre?: string;
  /** 지나는 점들(둘이면 곧은 것)과 단면. 없으면 box */
  path?: readonly P3[];
  sec?: Section;
  /** 적는 법: 단면을 민 것(없으면) · 쓸어 만든 원 · 세계 좌표의 면들 · 뚜껑 없는 면들 */
  by?: 'disk' | 'faces' | 'sheet';
  /** 첫 점에서 둘째 점 쪽으로 나가 옆으로 굽은 것: 가운데 선의 반지름과 각(도) */
  bend?: readonly [r: number, deg: number];
  /** 끝의 단면(faces — 처음의 것과 다르면 가늘어지는 것) */
  to?: Section;
  /** 원을 나눈 수(faces · sheet) */
  sides?: number;
  /** 두 끝을 세로로 비스듬히 자른 각의 tan(faces · sheet) */
  skew?: P2;
  /** 토막마다 [처음, 끝, 단면]인 물건(이음쇠). 속이 찼거나, by가 sheet면 옆면만 */
  pieces?: readonly (readonly [P3, P3, Section])[];
  /** 네모난 물건: 가장 작은 귀와 크기. voids는 위아래로 뚫린 네모들(x · y · 폭 · 깊이 — 126차의 바닥판) */
  box?: readonly [P3, P3];
  voids?: readonly (readonly [number, number, number, number])[];
  type?: string;
  /** 타입의 클래스(IFC2X3 꼴 — 없으면 cls + TYPE) */
  typed?: string;
  stuff?: string;
  systems?: readonly string[];
  /** 관계로 덮은 것(items의 차례) */
  covers?: number;
  /** 저를 품은 것(items의 차례) */
  within?: number;
  /** 포트: 두 끝에 두고, 같은 이름끼리 잇는다 */
  ports?: readonly string[];
  /** 포트를 계통에 넣는다 */
  portSystem?: string;
  /** 포트의 SystemType(120차) */
  portUse?: string;
  /** 포트마다의 흐르는 쪽(121차 — ports의 차례)과, 배치를 적지 않은 포트. slope는 적힌 물매(Gradient) */
  flows?: readonly ('SINK' | 'SOURCE' | 'SOURCEANDSINK' | '')[];
  loosePorts?: true;
  /** 두 포트를 한 자리(첫 끝)에 적은 것 */
  onePort?: true;
  slope?: number;
  /** 적힌 관저의 높이(122차 — InvertElevation, mm) */
  invert?: number;
  /** 끝의 풍량(124차 — 파일의 풍량 단위로 적은 수)과 쪽, 첫 포트에 적은 풍량 */
  flow?: number;
  airway?: 'SUPPLYAIR' | 'RETURNAIR' | 'EXHAUSTAIR';
  portFlow?: number;
  props?: Readonly<Record<string, number>>;
  quantities?: Readonly<Record<string, number>>;
}
export interface PlantOpts {
  unit?: 'mm' | 'm' | 'ft';
  turn?: number;
  at?: P3;
  storeys?: readonly { name: string; z: number }[];
  old?: boolean;
  /** 계통의 갈래(120차): 계통의 이름마다 PredefinedType */
  uses?: Readonly<Record<string, string>>;
  /** 풍량의 단위(124차 — 없으면 적지 않음) */
  flowUnit?: 'm3/h' | 'm3/s' | 'L/s';
}
const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: readonly number[]): P3 => a.map((v) => v / Math.hypot(...a)) as P3;
/** 길이의 쪽 z와, 거기 수평으로 선 x */
const frame = (p: P3, q: P3): [x: P3, y: P3, z: P3] => ((z) => ((x: P3) => [x, cross(z, x), z] as [P3, P3, P3])(Math.hypot(z[0], z[1]) < 1e-9 ? [1, 0, 0] : unit([-z[1], z[0], 0])))(unit(sub(q, p)));
/** 단면의 둘레(x는 옆, y는 위) */
export const outline = ({ d, w = d!, h = d!, oval, tray, t = 2 }: Section, sides = 64): P2[] => {
  if (tray) return [[w / 2, -h / 2], [w / 2, h / 2], [w / 2 - t, h / 2], [w / 2 - t, t - h / 2], [t - w / 2, t - h / 2], [t - w / 2, h / 2], [-w / 2, h / 2], [-w / 2, -h / 2]];
  if (!d && !oval) return [[w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2], [-w / 2, -h / 2]];
  const [r, long] = [Math.min(w, h) / 2, Math.abs(w - h) / 2];
  // 타원 덕트는 반원 둘과 곧은 변 둘이다
  return Array.from({ length: sides + (d ? 0 : 2) }, (_, i): P2 => {
    const half = sides / 2 + (d ? 0 : 1);
    const a = d ? (2 * Math.PI * i) / sides : -Math.PI / 2 + (Math.PI * (i % half)) / (half - 1) + (i >= half ? Math.PI : 0);
    const p: P2 = [r * Math.cos(a) + (d ? 0 : i >= half ? -long : long), r * Math.sin(a)];
    return w >= h ? p : [-p[1], p[0]];
  });
};

export function plantIfc(items: readonly Item[], { unit: name = 'mm', turn = 0, at = [0, 0, 0], storeys = [{ name: '1층', z: 0 }], old, uses = {}, flowUnit }: PlantOpts = {}): string {
  const k = { mm: 1, m: 1e-3, ft: 1 / 304.8 }[name];
  const t = new CutTool(k);
  const { add, id, text, local, place, point, way, L, R } = t;
  const tail = (n: number): string => (old ? '' : ',$'.repeat(n));
  const metre = add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)');
  const length = name === 'm' ? metre : name === 'mm' ? add('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)') : add(`IFCCONVERSIONBASEDUNIT(${add('IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0)')},.LENGTHUNIT.,'ft',${add(`IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.3048),${metre})`)})`);
  const second = 'IFCSIUNIT(*,.TIMEUNIT.,$,.SECOND.)';
  const power = (u: string, n: number): string => add(`IFCDERIVEDUNITELEMENT(${u},${n})`);
  const volume = (prefix: string): string => add(prefix ? `IFCCONVERSIONBASEDUNIT(${add('IFCDIMENSIONALEXPONENTS(3,0,0,0,0,0,0)')},.VOLUMEUNIT.,'LITRE',${add(`IFCMEASUREWITHUNIT(IFCVOLUMEMEASURE(0.001),${add('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)')})`)})` : 'IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)');
  const rate = !flowUnit ? '' : `,${add(`IFCDERIVEDUNIT((${power(volume(flowUnit === 'L/s' ? 'L' : ''), 1)},${power(flowUnit === 'm3/h' ? add(`IFCCONVERSIONBASEDUNIT(${add('IFCDIMENSIONALEXPONENTS(0,0,1,0,0,0,0)')},.TIMEUNIT.,'HOUR',${add(`IFCMEASUREWITHUNIT(IFCTIMEMEASURE(3600.),${add(second)})`)})`) : add(second), -1)}),.VOLUMETRICFLOWRATEUNIT.,$)`)}`;
  t.ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${place([0, 0, 0])},$)`);
  const project = add(`IFCPROJECT(${id()},$,'P',$,$,$,$,(${t.ctx}),${add(`IFCUNITASSIGNMENT((${length},${add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)')},${add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')}${rate}))`)})`);
  const a = (turn * Math.PI) / 180;
  const home = local('$', place(at, [Math.cos(a), Math.sin(a), 0]));
  const hall = add(`IFCBUILDING(${id()},$,'A',$,$,${home},$,$,.ELEMENT.,$,$,$)`);
  add(`IFCRELAGGREGATES(${id()},$,$,$,${project},(${hall}))`);
  const floors = storeys.map((s) => ((p) => ({ p, own: add(`IFCBUILDINGSTOREY(${id()},$,${text(s.name)},$,$,${p},$,$,.ELEMENT.,${L(s.z)})`), kids: [] as string[] }))(local(home, place([0, 0, s.z]))));
  add(`IFCRELAGGREGATES(${id()},$,$,$,${hall},(${floors.map((f) => f.own)}))`);
  const turned = (p: P3, x: P3, z: P3): string => add(`IFCAXIS2PLACEMENT3D(${point(p)},${way(z)},${way(x)})`);
  const flat = add(`IFCAXIS2PLACEMENT2D(${add('IFCCARTESIANPOINT((0.,0.))')},$)`);
  const body = (kind: string, item: string): string => add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${t.ctx},'Body','${kind}',(${item}))`)}))`);
  const profile = (s: Section): string => {
    if (s.d) return add(s.t ? `IFCCIRCLEHOLLOWPROFILEDEF(.AREA.,$,${flat},${L(s.d / 2)},${L(s.t)})` : `IFCCIRCLEPROFILEDEF(.AREA.,$,${flat},${L(s.d / 2)})`);
    if (!s.oval && !s.tray) return add(s.t ? `IFCRECTANGLEHOLLOWPROFILEDEF(.AREA.,$,${flat},${L(s.w!)},${L(s.h!)},${L(s.t)},$,$)` : `IFCRECTANGLEPROFILEDEF(.AREA.,$,${flat},${L(s.w!)},${L(s.h!)})`);
    const line = (l: P2[]): string => add(`IFCPOLYLINE((${[...l, l[0]!].map((p) => add(`IFCCARTESIANPOINT((${p.map(L)}))`))}))`);
    return add(s.t && !s.tray ? `IFCARBITRARYPROFILEDEFWITHVOIDS(.AREA.,$,${line(outline(s))},(${line(outline({ ...s, w: s.w! - 2 * s.t, h: s.h! - 2 * s.t }))}))` : `IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${line(outline(s))})`);
  };
  /** 두 끝 사이의 면들. 뚜껑이 없으면 옆면만 */
  const faces = ({ path, sec, to = sec, sides = 24, skew = [0, 0], by }: Item): string => {
    const [p, q] = path as [P3, P3];
    const [x, y, z] = frame(p, q);
    const spot = (o: P3, [u, v]: P2, tan: number): P3 => [0, 1, 2].map((i) => o[i]! + x[i]! * u + y[i]! * v + z[i]! * v * tan) as P3;
    const rings = [outline(sec!, sides), ...(sec!.t ? [outline({ ...sec!, ...(sec!.d ? { d: sec!.d - 2 * sec!.t } : { w: sec!.w! - 2 * sec!.t, h: sec!.h! - 2 * sec!.t }) }, sides)] : [])];
    const n = rings[0]!.length;
    const last = to === sec ? rings : [outline(to!, sides)];
    const all = rings.flatMap((r, i) => [...r.map((c) => spot(p, c, skew[0])), ...last[i]!.map((c) => spot(q, c, skew[1]))]);
    const tri: P3[] = [];
    const quad = (i: number, j: number, k: number, l: number): void => void tri.push([i, j, k], [i, k, l]);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      quad(i, j, n + j, n + i);
      if (rings[1]) quad(2 * n + j, 2 * n + i, 3 * n + i, 3 * n + j);
      if (by === 'sheet') continue;
      if (rings[1]) (quad(j, i, 2 * n + i, 2 * n + j), quad(n + i, n + j, 3 * n + j, 3 * n + i));
      else if (i && j) (tri.push([0, j, i]), tri.push([n, n + i, n + j]));
    }
    return add(`IFCTRIANGULATEDFACESET(${add(`IFCCARTESIANPOINTLIST3D((${all.map((c) => `(${c.map(L)})`)}))`)},$,${by === 'sheet' ? '.F.' : '.T.'},(${tri.map((c) => `(${c.map((i) => i + 1)})`)}),$)`);
  };
  const groups = new Map<string, string[]>();
  const assign = (system: string, what: string): void => void (groups.get(system)?.push(what) ?? groups.set(system, [what]));
  const types = new Map<string, { own: string; of: string[] }>();
  const joints = new Map<string, string[]>();
  const made: string[] = [];
  const parts = new Map<number, string[]>();
  for (const item of items) {
    const { cls = 'PIPESEGMENT', path, sec, box, by, storey = 0 } = item;
    const f = floors[storey]!;
    const z0 = storeys[storey]!.z;
    // 관의 자리는 건물의 좌표다: 층의 높이를 뺀다
    const low = (p: P3): P3 => [p[0], p[1], p[2] - z0];
    let [where, shape] = [local(f.p, place([0, 0, 0])), '$'];
    const four = (x: number, y: number, w: number, d: number): P2[] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
    if (box) shape = t.shape(t.prism([four(box[0][0], box[0][1], box[1][0], box[1][1]), ...(item.voids ?? []).map((v) => four(...v))], box[0][2] - z0, box[1][2]));
    else if (path && sec && by === 'disk') shape = body('AdvancedSweptSolid', add(`IFCSWEPTDISKSOLID(${add(`IFCPOLYLINE((${path.map((p) => point(low(p)))}))`)},${L(sec.d! / 2)},${sec.t ? L(sec.d! / 2 - sec.t) : '$'},$,$)`));
    else if (item.pieces) shape = body('Tessellation', item.pieces.map(([p, q, sec]) => faces({ path: [low(p), low(q)], sec, sides: item.sides ?? 24, ...(by ? { by } : {}) })).join());
    else if (path && sec && by) shape = body('Tessellation', faces({ ...item, path: path.map(low) }));
    else if (path && sec) {
      const [p, q] = path as [P3, P3];
      const [x, , z] = frame(p, q);
      where = local(f.p, turned(low(p), x, z));
      shape = item.bend ? body('SweptSolid', add(`IFCREVOLVEDAREASOLID(${profile(sec)},${place([0, 0, 0])},${add(`IFCAXIS1PLACEMENT(${point([item.bend[0], 0, 0])},${way([0, -1, 0])})`)},${R((item.bend[1] * Math.PI) / 180)})`)) : body('SweptSolid', add(`IFCEXTRUDEDAREASOLID(${profile(sec)},${place([0, 0, 0])},${way([0, 0, 1])},${L(Math.hypot(...sub(q, p)))})`));
    }
    const own = add(`IFC${cls}(${id()},$,${text(item.name ?? '')},$,$,${where},${shape},$${/^(FLOW|DISTRIBUTIONELEMENT|ELEMENTASSEMBLY)/.test(cls) ? '' : `,${item.pre ? `.${item.pre}.` : '$'}`}${cls === 'ELEMENTASSEMBLY' ? ',$,$' : ''})`);
    made.push(own);
    if (item.within === undefined) f.kids.push(own);
    else parts.get(item.within)?.push(own) ?? parts.set(item.within, [own]);
    if (item.type !== undefined) {
      const kind = item.typed ?? `${cls}TYPE`;
      const key = `${kind} ${item.type} ${item.typed ? item.pre : ''}`;
      types.get(key)?.of.push(own) ?? types.set(key, { own: add(`IFC${kind}(${id()},$,${text(item.type)},$,$,$,$,$,$,${/FLOW/.test(kind) ? '' : `.${item.typed ? (item.pre ?? 'NOTDEFINED') : 'NOTDEFINED'}.`})`), of: [own] });
    }
    if (item.stuff !== undefined) add(`IFCRELASSOCIATESMATERIAL(${id()},$,$,$,(${own}),${add(`IFCMATERIAL(${text(item.stuff)}${tail(2)})`)})`);
    for (const s of item.systems ?? []) assign(s, own);
    if (item.covers !== undefined) add(`IFCRELCOVERSBLDGELEMENTS(${id()},$,$,$,${made[item.covers]},(${own}))`);
    for (const [i, key] of (item.ports ?? []).entries()) {
      const [p, q] = path?.length ? [path[0]!, path[path.length - 1]!] : ((o) => [o, o])(box?.[0] ?? item.pieces?.[0]![0] ?? ([0, 0, 0] as P3));
      const port = add(`IFCDISTRIBUTIONPORT(${id()},$,$,$,$,${item.loosePorts ? '$' : local(f.p, place(low(i && !item.onePort ? q : p)))},$,.${item.flows?.[i] || 'NOTDEFINED'}.${old ? '' : `,$,${item.portUse ? `.${item.portUse}.` : '$'}`})`);
      add(`IFCRELCONNECTSPORTTOELEMENT(${id()},$,$,$,${port},${own})`);
      if (key) joints.get(key)?.push(port) ?? joints.set(key, [port]);
      if (item.portSystem) assign(item.portSystem, port);
      if (item.portFlow !== undefined && !i) add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${port}),${add(`IFCPROPERTYSET(${id()},$,'Pset_DistributionPortTypeDuct',$,(${add(`IFCPROPERTYBOUNDEDVALUE('VolumetricFlowRate',$,IFCVOLUMETRICFLOWRATEMEASURE(${R(item.portFlow)}),IFCVOLUMETRICFLOWRATEMEASURE(${R(item.portFlow)}),$,$)`)}))`)})`);
    }
    const set = (kind: string, list: Readonly<Record<string, number>> | undefined): void => {
      if (!list) return;
      const nominal = Object.entries(list).map(([q, v]) => (kind === 'Q' ? add(/Area/.test(q) ? `IFCQUANTITYAREA('${q}',$,$,${R(v)}${tail(1)})` : `IFCQUANTITYLENGTH('${q}',$,$,${L(v)}${tail(1)})`) : add(`IFCPROPERTYSINGLEVALUE('${q}',$,IFCPOSITIVELENGTHMEASURE(${L(v)}),$)`)));
      const title = cls.toLowerCase().replace('pipesegment', 'PipeSegment').replace('ductsegment', 'DuctSegment');
      add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${own}),${add(kind === 'Q' ? `IFCELEMENTQUANTITY(${id()},$,'Qto_${title}BaseQuantities',$,$,(${nominal}))` : `IFCPROPERTYSET(${id()},$,'Pset_${title}TypeCommon',$,(${nominal}))`)})`);
    };
    set('P', item.props);
    if (item.invert !== undefined) add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${own}),${add(`IFCPROPERTYSET(${id()},$,'Pset_PipeSegmentOccurrence',$,(${add(`IFCPROPERTYSINGLEVALUE('InvertElevation',$,IFCLENGTHMEASURE(${L(item.invert)}),$)`)}))`)})`);
    if (item.slope !== undefined) add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${own}),${add(`IFCPROPERTYSET(${id()},$,'Pset_PipeSegmentOccurrence',$,(${add(`IFCPROPERTYSINGLEVALUE('Gradient',$,IFCPOSITIVERATIOMEASURE(${R(item.slope)}),$)`)}))`)})`);
    set('Q', item.quantities);
    const airs = [...(item.flow === undefined ? [] : [add(`IFCPROPERTYSINGLEVALUE('AirFlowRate',$,IFCVOLUMETRICFLOWRATEMEASURE(${R(item.flow)}),$)`)]), ...(item.airway ? [add(`IFCPROPERTYENUMERATEDVALUE('AirFlowType',$,(IFCLABEL('${item.airway}')),$)`)] : [])];
    if (airs.length) add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${own}),${add(`IFCPROPERTYSET(${id()},$,'Pset_AirTerminalOccurrence',$,(${airs}))`)})`);
  }
  for (const f of floors) if (f.kids.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${id()},$,$,$,(${f.kids}),${f.own})`);
  for (const [i, l] of parts) add(`IFCRELAGGREGATES(${id()},$,$,$,${made[i]},(${l}))`);
  for (const { own, of } of types.values()) add(`IFCRELDEFINESBYTYPE(${id()},$,$,$,(${of}),${own})`);
  for (const [s, l] of groups) add(`IFCRELASSIGNSTOGROUP(${id()},$,$,$,(${[...new Set(l)]}),$,${add(old ? `IFCSYSTEM(${id()},$,${text(s)},$,$)` : `IFCDISTRIBUTIONSYSTEM(${id()},$,${text(s)},$,$,$,.${uses[s] ?? 'NOTDEFINED'}.)`)})`);
  for (const l of joints.values()) if (l.length > 1) add(`IFCRELCONNECTSPORTS(${id()},$,$,$,${l[0]},${l[1]},$)`);
  return old ? t.file().replace("FILE_SCHEMA(('IFC4'))", "FILE_SCHEMA(('IFC2X3'))") : t.file();
}
