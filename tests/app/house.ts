/**
 * 화면 시험이 함께 쓰는 손으로 적은 IFC(39차부터 compare.test.ts에 있던 것을 42차에 나눴다): 부재 몇 개를 mm로 주면 파일 글을 만든다.
 * 진짜 모델 워커를 쓰는 손님과, 받은 장면·보이기·겉모습을 적어 두는 뷰어 대역도 여기 둔다
 */
import type { Rgba } from '../../src/contracts';
import type { Mesh3d, Pick3d, PickEvent, Scene3d, Viewer3d } from 'opencad-viewer3d';
import { ModelClient } from '../../src/app/client';
import type { Extra } from '../../src/app/gonelayer';
import { LocalWorker } from './localworker';

export const G = (n: number): string => String(n).padStart(22, '0');

/** 부재 하나(mm). hole은 벽 안 개구부의 왼쪽 자리 */
export interface Part {
  g: number;
  name?: string;
  cls?: string;
  /** 0이면 층에 넣지 않는다 */
  storey?: 0 | 1 | 2;
  type?: string;
  at?: [number, number, number];
  /** 평면에서 돌린 각(도) */
  turn?: number;
  size?: [number, number, number];
  hole?: number;
  /** 배치는 두고 돌출 입체만 올린 높이 */
  lift?: number;
  /** 크기가 같은 부재끼리 형상 하나를 나눠 쓴다(IfcMappedItem) */
  mapped?: boolean;
  /** 형상 자리에 점 하나만 적는다(만들 수 없는 형상) */
  dot?: number;
  /** 형상을 면으로 적는다(BREP) */
  faces?: boolean;
  props?: [string, string][];
  /** 그 밖의 속성 세트(50차): 이름과 속성들. 값의 `L300`은 파일의 단위로 바꿔 적는 길이(mm)다 */
  sets?: [name: string, props: [string, string][]][];
  qty?: number;
  /** 같은 수량 세트의 길이(mm — 59차). qty와 함께 */
  long?: number;
  material?: string;
  /** GlobalId를 그대로 적는다 */
  guid?: string;
  /** 둥근 관: 자리에서 x축으로 size[0]만큼 뻗은 원기둥의 반지름 */
  round?: number;
  /** 속이 빈 관·덕트의 판 두께(49차): 둥근 관은 round와, 네모는 z로 뻗은 상자(size)와 함께 */
  wall?: number;
  /** 형상을 열린 면으로 적는다: size의 상자에서 바닥 면 하나 */
  open?: boolean;
  /** 형상이 없다 */
  bare?: boolean;
  /** 형상 뒤의 속성(없으면 Tag와 PredefinedType을 비운다) */
  tail?: string;
  /** ObjectType(48차)과, 이 부재의 형식을 그대로 적은 글(`IFC…TYPE(…)`) */
  object?: string;
  typed?: string;
  /** 부재의 x축과 z축의 방향(47차 — turn 대신. inPoints·inSolids에는 듣지 않는다) */
  axes?: [x: readonly [number, number, number], z: readonly [number, number, number]];
  /** 부재에서 뺄 개구부 상자들(부재의 좌표) */
  cuts?: { g: number; at: [number, number, number]; size: [number, number, number]; /** 둥근 개구부의 반지름. at은 그 가운데 */ round?: number }[];
}
/** 그 단위 하나가 몇 mm인지 */
export const PER = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 };
export interface Opts {
  /** 첫 번호와 간격(내보낼 때마다 번호가 다른 파일) */
  from?: number;
  by?: number;
  unit?: 'mm' | 'cm' | 'm' | 'in' | 'ft';
  schema?: 'IFC2X3' | 'IFC4' | 'IFC4X3_ADD2';
  /** 진북의 방향(모형 좌표) */
  north?: [number, number];
  /** 지도 변환: 동·북·높이(m)와 돌린 각(도) */
  map?: [e: number, n: number, h: number, turn?: number];
  /** 좌표에 더할 끝자리 */
  noise?: number;
  storeyZ?: number;
  /** 모형 전체를 옮긴 자리(mm)와 수직축으로 돌린 각(도)·x축으로 기울인 각. 층 배치에 적거나(기본), inPoints면 배치는 원점에 두고 형상의 점에 적는다 */
  move?: [number, number, number];
  spin?: number;
  tilt?: number;
  inPoints?: boolean;
  /** 부재의 배치는 모두 층의 원점이고, 자리는 돌출 입체의 Position에 적는다 */
  inSolids?: boolean;
  /** 좌표의 소수 자릿수(적는 단위에서) */
  digits?: number;
  /** 격자 축: 이름과 두 점(mm) */
  axes?: [tag: string, x0: number, y0: number, x1: number, y1: number][];
  /** 동(IfcBuilding — 층 하나씩)과 거기 든 부재의 g, 그 동만의 이동과 회전. 이것을 주면 현장(IfcSite) 아래에 놓고, 어느 동에도 없는 부재는 현장에 바로 넣는다 */
  blocks?: { g: number; name: string; has: number[]; move?: [number, number, number]; spin?: number }[];
  /** 관계 [클래스, 뒤의 속성]들. `@20`은 g가 20인 부재, `@520`은 그 벽의 개구부다 */
  rels?: [cls: string, rest: string][];
  /** 존: 이름과 구성원의 g */
  zones?: { g: number; name: string; has: number[]; cls?: string }[];
}

export function file(parts: readonly Part[], { from = 100, by = 1, unit = 'mm', noise = 0, storeyZ = 3000, move = [0, 0, 0], spin = 0, tilt = 0, inPoints = false, inSolids = false, digits, axes, zones, blocks, rels, schema = 'IFC4', north, map }: Opts = {}): string {
  const lines: string[] = [];
  let n = from;
  const add = (t: string): string => {
    lines.push(`#${n}=${t};`);
    n += by;
    return `#${n - by}`;
  };
  const real = (v: number): string => (Number.isInteger(v) ? `${v}.` : String(v));
  const cutTo = (v: number): number => (digits === undefined ? v : Number(v.toFixed(digits)));
  const L = (v: number): string => real(cutTo(unit === 'mm' ? v + (v ? noise : 0) : Number((v / PER[unit]).toPrecision(15))));
  /** 모형 전체의 이동을 점에 */
  const whole = ([x, y, z]: readonly number[]): number[] => {
    const [a, b] = [(spin * Math.PI) / 180, (tilt * Math.PI) / 180];
    const [v, w] = [y! * Math.cos(b) - z! * Math.sin(b), y! * Math.sin(b) + z! * Math.cos(b)];
    return [x! * Math.cos(a) - v * Math.sin(a) + move[0], x! * Math.sin(a) + v * Math.cos(a) + move[1], w + move[2]];
  };
  const pt = (p: readonly number[]): string => add(`IFCCARTESIANPOINT((${p.map(L)}))`);
  const dir = (p: readonly number[]): string => add(`IFCDIRECTION((${p.map(real)}))`);
  const axis = (p: readonly number[], turn = 0): string => add(`IFCAXIS2PLACEMENT3D(${pt(p)},${turn ? dir([0, 0, 1]) : '$'},${turn ? dir([Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180), 0]) : '$'})`);
  const place = (rel: string, p: readonly number[], turn = 0, axes?: Part['axes']): string => add(`IFCLOCALPLACEMENT(${rel},${axes ? add(`IFCAXIS2PLACEMENT3D(${pt(p)},${dir(axes[1])},${dir(axes[0])})`) : axis(p, turn)})`);
  const metre = (prefix = '$'): string => add(`IFCSIUNIT(*,.LENGTHUNIT.,${prefix},.METRE.)`);
  const foot = (inch = false): string => add(`IFCCONVERSIONBASEDUNIT(${add('IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0)')},.LENGTHUNIT.,'${inch ? 'INCH' : 'FOOT'}',${add(`IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(${inch ? 0.0254 : 0.3048}),${metre()})`)})`);
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${axis([0, 0, 0])},${north ? dir(north) : '$'})`);
  if (map) {
    const [e, nn, hh, by0 = 0] = map;
    const a = (by0 * Math.PI) / 180;
    add(`IFCMAPCONVERSION(${ctx},${add(`IFCPROJECTEDCRS('EPSG:5186',$,$,$,$,$,${metre()})`)},${real(e)},${real(nn)},${real(hh)},${real(Math.cos(a))},${real(Math.sin(a))},${unit === 'mm' ? '0.001' : '1.'})`);
  }
  const units = add(`IFCUNITASSIGNMENT((${unit === 'ft' || unit === 'in' ? foot(unit === 'in') : metre(unit === 'm' ? '$' : unit === 'cm' ? '.CENTI.' : '.MILLI.')},${add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)')},${add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')}))`);
  const project = add(`IFCPROJECT('${G(900)}',$,'P',$,$,$,$,(${ctx}),${units})`);
  const box = ([w, d, h]: readonly number[], x = 0, z = 0, o: readonly number[] = [0, 0, 0], turn = 0, wall?: number): string => add(`IFCEXTRUDEDAREASOLID(${add(`IFCRECTANGLE${wall ? 'HOLLOW' : ''}PROFILEDEF(.AREA.,$,${add(`IFCAXIS2PLACEMENT2D(${pt([x + w! / 2, d! / 2])},$)`)},${L(w!)},${L(d!)}${wall ? `,${L(wall)},$,$` : ''})`)},${axis([o[0]!, o[1]!, o[2]! + z], turn)},${dir([0, 0, 1])},${L(h!)})`);
  const brep = ([w, d, h]: readonly number[], to = (q: readonly number[]): readonly number[] => q): string => {
    const v = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => pt(to([i & 1 ? w! : 0, i & 2 ? d! : 0, i & 4 ? h! : 0])));
    const f = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]].map((r) => add(`IFCFACE((${add(`IFCFACEOUTERBOUND(${add(`IFCPOLYLOOP((${r.map((i) => v[i]!)}))`)},.T.)`)}))`));
    return add(`IFCFACETEDBREP(${add(`IFCCLOSEDSHELL((${f}))`)})`);
  };
  const tube = (r: number, len: number, wall?: number): string => add(`IFCEXTRUDEDAREASOLID(${add(wall ? `IFCCIRCLEHOLLOWPROFILEDEF(.AREA.,$,$,${L(r)},${L(wall)})` : `IFCCIRCLEPROFILEDEF(.AREA.,$,$,${L(r)})`)},${add(`IFCAXIS2PLACEMENT3D(${pt([0, 0, 0])},${dir([1, 0, 0])},${dir([0, 1, 0])})`)},${dir([0, 0, 1])},${L(len)})`);
  const sheet = ([w, d]: readonly number[]): string => add(`IFCSHELLBASEDSURFACEMODEL((${add(`IFCOPENSHELL((${add(`IFCFACE((${add(`IFCFACEOUTERBOUND(${add(`IFCPOLYLOOP((${[[0, 0, 0], [w!, 0, 0], [w!, d!, 0], [0, d!, 0]].map(pt)}))`)},.T.)`)}))`)}))`)}))`);
  const shape = (item: string, type = 'SweptSolid'): string => add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${ctx},'Body','${type}',(${item}))`)}))`);
  const maps = new Map<string, string>();
  const mapped = (size: readonly number[]): string => {
    const key = String(size);
    if (!maps.has(key)) maps.set(key, add(`IFCREPRESENTATIONMAP(${axis([0, 0, 0])},${add(`IFCSHAPEREPRESENTATION(${ctx},'Body','SweptSolid',(${box(size)}))`)})`));
    return add(`IFCMAPPEDITEM(${maps.get(key)},${add(`IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,${pt([0, 0, 0])},1.,$)`)})`);
  };
  const base = inPoints || (!spin && !tilt && !move.some(Boolean)) ? '$' : (() => {
    const [o, x, z] = [whole([0, 0, 0]), whole([1, 0, 0]), whole([0, 0, 1])];
    return add(`IFCLOCALPLACEMENT($,${add(`IFCAXIS2PLACEMENT3D(${pt(o)},${dir(z.map((v, k) => v - o[k]!))},${dir(x.map((v, k) => v - o[k]!))})`)})`);
  })();
  const storeys = [1, 2].map((i) => {
    const p = place(base, [0, 0, i === 1 || inPoints ? 0 : storeyZ]);
    return { p, id: add(`IFCBUILDINGSTOREY('${G(900 + i)}',$,'${i}층',$,$,${p},$,$,.ELEMENT.,${L(i === 1 ? 0 : storeyZ)})`), has: [] as string[] };
  });
  let rel = 950;
  const link = (cls: string, rest: string): string => add(`${cls}('${G(rel++)}',$,$,$,${rest})`);
  /** 그 동만의 이동 */
  const shifted = (b: { move?: [number, number, number]; spin?: number }, [x, y, z]: readonly number[]): number[] => {
    const a = ((b.spin ?? 0) * Math.PI) / 180;
    const o = b.move ?? [0, 0, 0];
    return [x! * Math.cos(a) - y! * Math.sin(a) + o[0], x! * Math.sin(a) + y! * Math.cos(a) + o[1], z! + o[2]];
  };
  const land = blocks ? { p: place(base, [0, 0, 0]), id: '', has: [] as string[] } : null;
  if (land) land.id = add(`IFCSITE('${G(910)}',$,'대지',$,$,${land.p},$,$,.ELEMENT.,$,$,$,$,$)`);
  const towers = (blocks ?? []).map((b) => {
    const p = place(land!.p, inPoints ? [0, 0, 0] : (b.move ?? [0, 0, 0]), inPoints ? 0 : b.spin);
    const id = add(`IFCBUILDING('${G(b.g)}',$,'${b.name}',$,$,${p},$,$,.ELEMENT.,$,$,$)`);
    const q = place(p, [0, 0, 0]);
    return { b, id, floor: { p: q, id: add(`IFCBUILDINGSTOREY('${G(b.g + 1)}',$,'${b.name} 1층',$,$,${q},$,$,.ELEMENT.,0.)`), has: [] as string[] } };
  });
  link('IFCRELAGGREGATES', `${project},(${[...storeys, ...(land ? [land] : [])].map((s) => s.id)})`);
  if (land && towers.length) link('IFCRELAGGREGATES', `${land.id},(${towers.map((t) => t.id)})`);
  for (const t of towers) link('IFCRELAGGREGATES', `${t.id},(${t.floor.id})`);
  const own = new Map<number, string>();
  for (const p of parts) {
    const tower = towers.find((t) => t.b.has.includes(p.g));
    const s = tower?.floor ?? land ?? storeys[(p.storey || 1) - 1]!;
    const at = place(s.p, inPoints || inSolids ? [0, 0, 0] : (p.at ?? [0, 0, 0]), inPoints || inSolids ? 0 : p.turn, p.axes);
    const size = p.size ?? [1000, 200, 3000];
    /** 형상을 모형 좌표의 점으로 바로 적는다(돌린 부재까지) */
    const spot = (q: readonly number[]): number[] => {
      const a = ((p.turn ?? 0) * Math.PI) / 180;
      const o = p.at ?? [0, 0, 0];
      return whole(shifted(tower?.b ?? {}, [o[0] + q[0]! * Math.cos(a) - q[1]! * Math.sin(a), o[1] + q[0]! * Math.sin(a) + q[1]! * Math.cos(a), o[2] + q[2]! + (p.storey === 2 ? storeyZ : 0)]));
    };
    const id = add(`${p.cls ?? 'IFCWALL'}('${p.guid ?? G(p.g)}',$,'${p.name ?? ''}',$,${p.object ? `'${p.object}'` : '$'},${at},${p.bare ? '$' : p.round ? shape(tube(p.round, size[0]!, p.wall)) : p.open ? shape(sheet(size), 'SurfaceModel') : p.dot !== undefined ? shape(pt([p.dot, 0, 0])) : p.mapped ? shape(mapped(size), 'MappedRepresentation') : p.faces || inPoints ? shape(brep(size, inPoints ? spot : undefined), 'Brep') : shape(box(size, 0, p.lift, inSolids ? p.at : undefined, inSolids ? p.turn : 0, p.wall))},${p.tail ?? `$${schema === 'IFC2X3' ? '' : ',$'}`})`);
    if (p.storey !== 0) s.has.push(id);
    own.set(p.g, id);
    if (p.hole !== undefined) {
      const o = add(`IFCOPENINGELEMENT('${G(500 + p.g)}',$,'개구부',$,$,${place(at, [0, 0, 0])},${shape(box([900, size[1]!, 2100], p.hole))},$,.OPENING.)`);
      link('IFCRELVOIDSELEMENT', `${id},${o}`);
      own.set(500 + p.g, o);
    }
    for (const c of p.cuts ?? []) {
      const o = add(`IFCOPENINGELEMENT('${G(c.g)}',$,'개구부',$,$,${place(at, c.at, 0, c.round ? [[0, 1, 0], [0, 0, 1]] : undefined)},${shape(c.round ? tube(c.round, c.size[1]) : box(c.size))},$,.OPENING.)`);
      link('IFCRELVOIDSELEMENT', `${id},${o}`);
      own.set(c.g, o);
    }
    if (p.type) link('IFCRELDEFINESBYTYPE', `(${id}),${add(`IFCWALLTYPE('${G(600 + p.g)}',$,'${p.type}',$,$,$,$,$,$,.STANDARD.)`)}`);
    if (p.typed) link('IFCRELDEFINESBYTYPE', `(${id}),${add(p.typed)}`);
    if (p.props) link('IFCRELDEFINESBYPROPERTIES', `(${id}),${add(`IFCPROPERTYSET('${G(700 + p.g)}',$,'Pset_WallCommon',$,(${p.props.map(([k, v]) => add(`IFCPROPERTYSINGLEVALUE('${k}',$,${v.replace(/L([\d.]+)/, (_, x: string) => L(Number(x)))},$)`))}))`)}`);
    p.sets?.forEach(([name, own], i) => link('IFCRELDEFINESBYPROPERTIES', `(${id}),${add(`IFCPROPERTYSET('${G(70000 + p.g * 10 + i)}',$,'${name}',$,(${own.map(([k, v]) => add(`IFCPROPERTYSINGLEVALUE('${k}',$,${v.replace(/L([\d.]+)/, (_, x: string) => L(Number(x)))},$)`))}))`)}`));
    if (p.qty) link('IFCRELDEFINESBYPROPERTIES', `(${id}),${add(`IFCELEMENTQUANTITY('${G(800 + p.g)}',$,'Qto_WallBaseQuantities',$,$,(${add(`IFCQUANTITYAREA('NetSideArea',$,$,${real(p.qty)},$)`)}${p.long ? `,${add(`IFCQUANTITYLENGTH('Length',$,$,${L(p.long)},$)`)}` : ''}))`)}`);
    if (p.material) link('IFCRELASSOCIATESMATERIAL', `(${id}),${add(`IFCMATERIAL('${p.material}',$,$)`)}`);
  }
  if (axes) {
    const list = axes.map(([tag, x0, y0, x1, y1]) => add(`IFCGRIDAXIS('${tag}',${add(`IFCPOLYLINE((${[[x0, y0, 0], [x1, y1, 0]].map((q) => pt((inPoints ? whole(q) : q).slice(0, 2)))}))`)},.T.)`));
    const curves = add(`IFCSHAPEREPRESENTATION(${ctx},'FootPrint','GeometricCurveSet',(${add(`IFCGEOMETRICCURVESET((${pt([0, 0])}))`)}))`);
    storeys[0]!.has.push(add(`IFCGRID('${G(990)}',$,'격자',$,$,${place(storeys[0]!.p, [0, 0, 0])},${add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${curves}))`)},(${list.slice(0, -1)}),(${list.slice(-1)}),$,.RECTANGULAR.)`));
  }
  for (const z of zones ?? []) own.set(z.g, add(z.cls ? `${z.cls}('${G(z.g)}',$,'${z.name}',$,$${z.cls === 'IFCZONE' ? ',$' : ''})` : `IFCZONE('${G(z.g)}',$,'${z.name}',$,$,$)`));
  for (const z of zones ?? []) if (z.has.length) link('IFCRELASSIGNSTOGROUP', `(${z.has.map((g) => own.get(g)!)}),$,${own.get(z.g)}`);
  for (const [cls, rest] of rels ?? []) link(cls, rest.replace(/@(\d+)/g, (_, g: string) => own.get(Number(g))!));
  for (const s of [...storeys, ...(land ? [land] : []), ...towers.map((t) => t.floor)]) if (s.has.length) link('IFCRELCONTAINEDINSPATIALSTRUCTURE', `(${s.has}),${s.id}`);
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('a.ifc','2026-12-23T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('${schema}'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}

export const client = (): ModelClient => new ModelClient({ createModelWorker: () => new LocalWorker() });
export const utf8 = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;

/** 짝이 넉넉한 모형(mm): 두 층에 네 개씩, 하나는 비스듬하다 */
export const HOUSE: Part[] = Array.from({ length: 8 }, (_, i) => ({
  g: 20 + i,
  name: `벽 ${i}`,
  storey: i < 4 ? 1 : 2,
  at: [(i % 4) * 5000 + 1234.5, (i % 3) * 7000 - 321.25, 0],
  size: [3000 + i * 111, 200, 2700],
  ...(i === 5 ? { turn: 33 } : {}),
}));

/** 장면·보이기·겉모습·맞춤만 적어 두는 뷰어 대역 */
export class Seen3d {
  scene: Scene3d | null = null;
  shown = new Map<string, boolean>();
  looks = new Map<string, { opacity?: number; pickable?: boolean; color?: Rgba } | null>();
  fits: string[][] = [];
  /** 장면을 세울 때마다 보던 자리를 지켰는지 */
  kept: boolean[] = [];
  /** 강조한 그물 */
  lit: readonly string[] = [];
  sections: unknown[] = [];
  ready = false;
  /** 그물을 누른다(빈 글이면 빈 곳) */
  click: (id: string, e?: Partial<PickEvent>) => void = () => undefined;
  setScene(s: Scene3d, o: { keepView?: boolean } = {}): void {
    this.scene = s;
    this.kept.push(!!o.keepView);
    this.shown.clear();
    this.looks.clear();
  }
  setItemVisible(id: string, on: boolean): void {
    this.shown.set(id, on);
  }
  /** 진짜 뷰어처럼 준 칸만 바꾼다: 없는 칸은 앞에 건 값이 남고, null인 칸은 되돌린다(옅기를 되돌리면 「고르기 안 됨」도) */
  setItemLooks(list: [string, { opacity?: number | null; pickable?: boolean; color?: Rgba | null } | null][]): void {
    for (const [id, l] of list) {
      const now = l ? { ...this.looks.get(id) } : {};
      if (l?.opacity === null) {
        delete now.opacity;
        delete now.pickable;
      } else if (l?.opacity !== undefined) {
        now.opacity = l.opacity;
        if (l.pickable !== undefined) now.pickable = l.pickable;
      }
      if (l?.color === null) delete now.color;
      else if (l?.color) now.color = l.color;
      this.looks.set(id, Object.keys(now).length ? now : null);
    }
  }
  async fitItems(ids: string[]): Promise<void> {
    this.fits.push([...ids]);
  }
  camera: { yaw: number; pitch: number; target?: readonly number[]; distance?: number; fovY?: number } = { yaw: 0, pitch: 0.5, fovY: 0.8 };
  getCamera(): { yaw: number; pitch: number } {
    return this.camera;
  }
  setCamera(c: { yaw: number; pitch: number }): void {
    this.camera = c;
  }
  flyTo(c: { yaw: number; pitch: number }): void {
    this.camera = c;
  }
  fitBounds = { min: [0, 0, 0], max: [0, 0, 0] };
  setSections(list: unknown[] | null): void {
    this.sections = list ?? [];
  }
  async setView(): Promise<void> {}
  highlight(ids: readonly string[] | null): void {
    this.lit = ids ?? [];
  }
  /** 점 찍기(측정 모드): 찍은 점과 표시. 진짜 뷰어처럼 캔버스에서 떼기가 끝나면 찍은 점이 생긴다 */
  canvas = globalThis.document?.createElement('canvas');
  measuring = false;
  measurePoints: { point: readonly number[]; snap: string | null }[] = [];
  notes: { kind: string; a: readonly number[]; label?: string }[] = [];
  setMeasureMode(on: boolean): void {
    this.measuring = on;
    this.measurePoints = [];
  }
  clearMeasure(): void {
    this.measurePoints = [];
  }
  setAnnotations(list: typeof this.notes | null): void {
    this.notes = list ?? [];
  }
  /** 장면 좌표의 그 점을 누른다. snap이 null이면 꼭짓점에 붙지 않은 자리다 */
  press(point: readonly number[], snap: string | null = 'vertex'): void {
    if (this.measuring) this.measurePoints = [...this.measurePoints, { point, snap }].slice(-2);
    this.canvas.dispatchEvent(new Event('pointerup', { bubbles: true }));
  }
  onPick(cb: (p: Pick3d | null, e: PickEvent) => void): () => void {
    this.ready = true;
    this.click = (id, e = {}) => cb(id ? ({ id } as Pick3d) : null, { clicks: 1, pointerType: 'mouse', ...e } as PickEvent);
    return () => undefined;
  }
  /** 겹친 파일의 그물 */
  over(): Mesh3d[] {
    return this.scene!.meshes.filter((m) => /^o\d/.test(m.id));
  }
  /** 앞 판에서 옮겨 온 것 */
  gone(): string[] {
    return [...this.scene!.meshes, ...this.scene!.lines!].map((x) => x.id).filter((id) => id.startsWith('gone:'));
  }
  /** 보이는 빠진 것 */
  seen(): string[] {
    return this.gone().filter((id) => this.shown.get(id) !== false);
  }
}
export const asViewer = (f: Seen3d): Viewer3d => new Proxy(f, { get: (t, k) => (k in t ? (typeof Reflect.get(t, k) === 'function' ? (Reflect.get(t, k) as () => void).bind(t) : Reflect.get(t, k)) : typeof k === 'string' && k !== 'then' ? () => undefined : undefined) }) as unknown as Viewer3d;
/** 그린 것들의 범위(모형 좌표 mm, 0.1 mm까지) */
export function range(e: Pick<Extra, 'meshes' | 'lines'>, shift: readonly number[], of: 'meshes' | 'lines' = 'meshes'): number[] {
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const m of e[of]) {
    const o = m.origin ?? [0, 0, 0];
    const t = ('matrix' in m && m.matrix) || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    for (let i = 0; i < m.positions.length; i += 3) {
      const [x, y, z] = [0, 1, 2].map((k) => m.positions[i + k]! + o[k]!) as [number, number, number];
      for (let k = 0; k < 3; k++) {
        const v = t[k]! * x + t[k + 4]! * y + t[k + 8]! * z + t[k + 12]! + shift[k]!;
        box[k] = Math.min(box[k]!, v);
        box[k + 3] = Math.max(box[k + 3]!, v);
      }
    }
  }
  return box.map((v) => Math.round(v * 1e4) / 10 + 0);
}
