/**
 * 형상에서 셈한 수량(53차)의 시험이 쓰는 손으로 적은 IFC: 요소마다 입체 항목을 여럿 주고(mm), 사상 항목·거울·배율·개구부·수량 세트·조립을 함께 적는다.
 * 답은 시험이 손으로 셈한다
 */
import { ModelClient } from '../../src/app/client';
import type { ShapeQuantity } from '../../src/contracts';
import { LocalWorker } from '../app/localworker';

type V3 = readonly [number, number, number];
export const guid = (n: number): string => String(n).padStart(22, '0');

/** 입체 하나(요소의 좌표, mm) */
export type Item =
  /** 상자 */
  | { box: V3; at?: V3 }
  /** z로 뻗은 기둥: 밑면의 점들 */
  | { poly: [number, number][]; h: number; at?: V3 }
  /** 둥근 막대나 관(x로 뻗음) */
  | { rod: number; wall?: number; long: number; at?: V3 }
  /** 상자의 여섯 면을 따로 적은 닫힌 껍질. skip이면 그 면을 뺀다 */
  | { shell: V3; at?: V3; skip?: number; flip?: boolean }
  /** 상자에서 상자를 뺀 불리언 */
  | { less: [V3, V3]; by: [V3, V3] }
  /** 원호를 따라 쓴 관(엘보): 관의 반지름, 굽은 반지름 */
  | { elbow: number; bend: number };

export interface El {
  g: number;
  cls?: string;
  items?: Item[];
  /** 배치: 자리, z축으로 돌린 각(도), x축으로 기울인 각 */
  at?: V3;
  turn?: number;
  tilt?: number;
  /** 항목 전체를 사상 항목 하나로 넣는다: 배율, 거울(y를 뒤집음), 옮김 */
  map?: { scale?: number; mirror?: boolean; at?: V3; key?: string };
  /** 뺄 상자들 */
  cuts?: [size: V3, at: V3][];
  /** 수량: 세트 이름, [이름, 종류, 파일 단위의 수] */
  qty?: [set: string, list: [name: string, kind: 'VOLUME' | 'AREA' | 'LENGTH', value: number][]];
  /** 이 요소가 부품인 전체의 g */
  of?: number;
}

export function solidIfc(els: readonly El[], { unit = 'mm', schema = 'IFC4', rels = [] }: { unit?: 'mm' | 'm' | 'ft'; schema?: string; rels?: [string, string][] } = {}): string {
  const lines: string[] = [];
  const add = (t: string): string => `#${lines.push(`#${lines.length + 1}=${t};`)}`;
  const real = (v: number): string => (Number.isInteger(v) ? `${v}.` : String(v));
  const k = unit === 'mm' ? 1 : unit === 'm' ? 1e-3 : 1 / 304.8;
  const L = (v: number): string => real(unit === 'mm' ? v : Number((v * k).toPrecision(15)));
  const pt = (p: readonly number[]): string => add(`IFCCARTESIANPOINT((${p.map(L)}))`);
  const dir = (p: readonly number[]): string => add(`IFCDIRECTION((${p.map(real)}))`);
  const axis = (p: readonly number[], z?: V3, x?: V3): string => add(`IFCAXIS2PLACEMENT3D(${pt(p)},${z ? dir(z) : '$'},${x ? dir(x) : '$'})`);
  const metre = (): string => add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)');
  const foot = (type: string, name: string, si: string, by: number, base: string): string => add(`IFCCONVERSIONBASEDUNIT(${add(`IFCDIMENSIONALEXPONENTS(${type === 'LENGTHUNIT' ? 1 : type === 'AREAUNIT' ? 2 : 3},0,0,0,0,0,0)`)},.${type}.,'${name}',${add(`IFCMEASUREWITHUNIT(${si}(${by}),${base})`)})`);
  const si = (type: string, name: string): string => add(`IFCSIUNIT(*,.${type}.,$,.${name}.)`);
  const units = [
    unit === 'ft' ? foot('LENGTHUNIT', 'FOOT', 'IFCLENGTHMEASURE', 0.3048, metre()) : unit === 'm' ? metre() : add('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)'),
    unit === 'ft' ? foot('AREAUNIT', 'SQUARE FOOT', 'IFCAREAMEASURE', 0.09290304, si('AREAUNIT', 'SQUARE_METRE')) : si('AREAUNIT', 'SQUARE_METRE'),
    unit === 'ft' ? foot('VOLUMEUNIT', 'CUBIC FOOT', 'IFCVOLUMEMEASURE', 0.028316846592, si('VOLUMEUNIT', 'CUBIC_METRE')) : si('VOLUMEUNIT', 'CUBIC_METRE'),
    si('PLANEANGLEUNIT', 'RADIAN'),
  ];
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${axis([0, 0, 0])},$)`);
  const project = add(`IFCPROJECT('${guid(9001)}',$,'P',$,$,$,$,(${ctx}),${add(`IFCUNITASSIGNMENT((${units}))`)})`);
  const extrude = (profile: string, at: V3, h: number, z?: V3, x?: V3): string => add(`IFCEXTRUDEDAREASOLID(${profile},${axis(at, z, x)},${dir([0, 0, 1])},${L(h)})`);
  const box = (s: V3, at: V3 = [0, 0, 0]): string => extrude(add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${add(`IFCAXIS2PLACEMENT2D(${pt([s[0] / 2, s[1] / 2])},$)`)},${L(s[0])},${L(s[1])})`), at, s[2]);
  const item = (it: Item): string => {
    if ('box' in it) return box(it.box, it.at);
    if ('less' in it) return add(`IFCBOOLEANRESULT(.DIFFERENCE.,${box(...it.less)},${box(...it.by)})`);
    if ('rod' in it) return extrude(add(it.wall ? `IFCCIRCLEHOLLOWPROFILEDEF(.AREA.,$,$,${L(it.rod)},${L(it.wall)})` : `IFCCIRCLEPROFILEDEF(.AREA.,$,$,${L(it.rod)})`), it.at ?? [0, 0, 0], it.long, [1, 0, 0], [0, 1, 0]);
    if ('elbow' in it) return add(`IFCREVOLVEDAREASOLID(${add(`IFCCIRCLEPROFILEDEF(.AREA.,$,$,${L(it.elbow)})`)},${axis([0, 0, 0])},${add(`IFCAXIS1PLACEMENT(${pt([it.bend, 0, 0])},${dir([0, 1, 0])})`)},${Math.PI / 2})`);
    if ('poly' in it) return extrude(add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${add(`IFCPOLYLINE((${[...it.poly, it.poly[0]!].map(pt)}))`)})`), it.at ?? [0, 0, 0], it.h);
    const [o, s] = [it.at ?? [0, 0, 0], it.shell];
    const v = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => pt([o[0]! + (i & 1 ? s[0] : 0), o[1]! + (i & 2 ? s[1] : 0), o[2]! + (i & 4 ? s[2] : 0)]));
    const faces = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]].filter((_, i) => i !== it.skip).map((r) => add(`IFCFACE((${add(`IFCFACEOUTERBOUND(${add(`IFCPOLYLOOP((${(it.flip ? [...r].reverse() : r).map((i) => v[i])}))`)},.T.)`)}))`));
    return it.skip === undefined ? add(`IFCFACETEDBREP(${add(`IFCCLOSEDSHELL((${faces}))`)})`) : add(`IFCSHELLBASEDSURFACEMODEL((${add(`IFCOPENSHELL((${faces}))`)}))`);
  };
  const rep = (items: readonly string[], type = 'SweptSolid'): string => add(`IFCSHAPEREPRESENTATION(${ctx},'Body','${type}',(${items}))`);
  const storeyAt = add(`IFCLOCALPLACEMENT($,${axis([0, 0, 0])})`);
  const storey = add(`IFCBUILDINGSTOREY('${guid(9002)}',$,'1층',$,$,${storeyAt},$,$,.ELEMENT.,0.)`);
  let rel = 8000;
  const link = (cls: string, rest: string): string => add(`${cls}('${guid(rel++)}',$,$,$,${rest})`);
  link('IFCRELAGGREGATES', `${project},(${storey})`);
  const own = new Map<number, string>();
  const maps = new Map<string, string>();
  for (const e of els) {
    const [a, b] = [((e.turn ?? 0) * Math.PI) / 180, ((e.tilt ?? 0) * Math.PI) / 180];
    const at = add(`IFCLOCALPLACEMENT(${storeyAt},${axis(e.at ?? [0, 0, 0], [Math.sin(a) * Math.sin(b), -Math.cos(a) * Math.sin(b), Math.cos(b)], [Math.cos(a), Math.sin(a), 0])})`);
    let shape = '$';
    if (e.items) {
      let body: string;
      if (e.map) {
        const { scale = 1, mirror, at: to = [0, 0, 0], key = JSON.stringify(e.items) } = e.map;
        if (!maps.has(key)) maps.set(key, add(`IFCREPRESENTATIONMAP(${axis([0, 0, 0])},${rep(e.items.map(item))})`));
        body = rep([add(`IFCMAPPEDITEM(${maps.get(key)},${add(`IFCCARTESIANTRANSFORMATIONOPERATOR3D(${dir([1, 0, 0])},${dir([0, mirror ? -1 : 1, 0])},${pt(to)},${real(scale)},${dir([0, 0, 1])})`)})`)], 'MappedRepresentation');
      } else body = rep(e.items.map(item));
      shape = add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${body}))`);
    }
    const cls = e.cls ?? 'IFCWALL';
    const tail = schema === 'IFC2X3' ? (cls === 'IFCSLAB' ? '$,$' : '$') : cls === 'IFCREINFORCINGBAR' ? '$,$,$,$,$,$,$' : cls === 'IFCSPACE' ? '$,.ELEMENT.,$,$' : cls === 'IFCELEMENTASSEMBLY' ? '$,$,$' : '$,$';
    const id = add(`${cls}('${guid(e.g)}',$,'${e.g}',$,$,${at},${shape},${tail})`);
    own.set(e.g, id);
    e.cuts?.forEach(([size, p], i) => {
      const hole = add(`IFCOPENINGELEMENT('${guid(e.g * 100 + i)}',$,'개구부',$,$,${add(`IFCLOCALPLACEMENT(${at},${axis([0, 0, 0])})`)},${add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${rep([box(size, p)])}))`)},$${schema === 'IFC2X3' ? '' : ',.OPENING.'})`);
      link('IFCRELVOIDSELEMENT', `${id},${hole}`);
    });
    if (e.qty) link('IFCRELDEFINESBYPROPERTIES', `(${id}),${add(`IFCELEMENTQUANTITY('${guid(7000 + e.g)}',$,'${e.qty[0]}',$,$,(${e.qty[1].map(([n, kind, v]) => add(`IFCQUANTITY${kind}('${n}',$,$,${real(v)}${schema === 'IFC2X3' ? '' : ',$'})`))}))`)}`);
  }
  for (const whole of new Set(els.flatMap((e) => (e.of === undefined ? [] : [e.of])))) link('IFCRELAGGREGATES', `${own.get(whole)},(${els.filter((e) => e.of === whole).map((e) => own.get(e.g))})`);
  const free = els.filter((e) => e.of === undefined && e.cls !== 'IFCSPACE').map((e) => own.get(e.g));
  if (free.length) link('IFCRELCONTAINEDINSPATIALSTRUCTURE', `(${free}),${storey}`);
  const rooms = els.filter((e) => e.cls === 'IFCSPACE').map((e) => own.get(e.g));
  if (rooms.length) link('IFCRELAGGREGATES', `${storey},(${rooms})`);
  for (const [cls, rest] of rels) link(cls, rest.replace(/@(\d+)/g, (_, g: string) => own.get(Number(g))!));
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('a.ifc','2026-12-23T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('${schema}'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}

/** 진짜 워커로 연 손님(형상 없이) */
export async function opened(text: string): Promise<ModelClient> {
  const c = new ModelClient({ createModelWorker: () => new LocalWorker() });
  await c.open(1, 'a.ifc', new TextEncoder().encode(text).buffer as ArrayBuffer, { geometry: false }).done;
  return c;
}
/** 요소들(g)의 형상 수량 */
export async function measured(text: string, gs: readonly number[]): Promise<ShapeQuantity[]> {
  const c = await opened(text);
  const out = await c.measure(await c.byGuid(gs.map(guid)));
  c.dispose();
  return out;
}
