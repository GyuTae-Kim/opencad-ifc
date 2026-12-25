/** 바닥 · 지붕 · 천장 종류표(88차)의 시험이 쓰는 작은 IFC: 판을 표(층 · 위에서 본 고리 · 윗면의 높이 · 두께 · 기울기 · 개구부 · 켜, mm)에서 짓는다. 답은 시험이 그 표에서 따로 셈한다 */
type P2 = [number, number];
type V3 = [number, number, number];
export interface DeckRow {
  storey: number;
  /** 없으면 SLAB. pt는 PredefinedType */
  cls?: 'SLAB' | 'ROOF' | 'COVERING';
  pt?: string;
  /** 위에서 본 바깥 고리(반시계)와 윤곽에 처음부터 그린 구멍들 */
  ring: P2[];
  voids?: P2[][];
  /** 윗면의 높이(모형 — 기운 것은 고리의 첫 점에서)와, 면에 똑바로 잰 두께 */
  top: number;
  thick: number;
  /** 기울기: 오르는 쪽(위에서 본 도)과 1 갈 때 오르는 높이 */
  tilt?: [deg: number, rise: number];
  /** 적는 법: 옆을 세로로 자른 것(없을 때) · 옆이 면에 똑바른 것 · 면으로 두른 입체 · 윗면에서 아래로 민 것 · 좌표계를 뒤집어 아래로 민 것 */
  how?: 'square' | 'mesh' | 'down' | 'flip';
  /** 개구부 요소: 위에서 본 고리와, 다 뚫지 않으면 윗면에서의 깊이 */
  holes?: [ring: P2[], deep?: number][];
  type?: string | null;
  /** 켜(재질의 이름 · 두께)와 쌓는 쪽(1이면 적힌 차례대로 배치의 위로, 없으면 적지 않음), 켜가 아니면 재질 하나 */
  layers?: [name: string | null, thick: number][];
  sense?: 1 | -1;
  material?: string;
  reference?: string;
  /** 적힌 수량(mm · m² · m³) */
  said?: Record<string, number>;
  /** 형상 없음 · 이 번호의 지붕(IfcRoof)이나 계단을 이루는 판 */
  bare?: boolean;
  roof?: number;
  stair?: boolean;
  /** 다른 형상(파일의 항목들을 짓는 함수. 높이는 층에서 잰다)과 그 꼴의 이름 */
  raw?: (tool: Tool) => string | string[];
  form?: string;
}
/** 형상을 적는 도구: 고리마다의 면으로 두른 입체, 고리를 z에서 h만큼 민 입체 */
export interface Tool {
  add: (t: string) => string;
  L: (v: number) => string;
  brep: (faces: V3[][][]) => string;
  prism: (ring: readonly P2[], z: number, h: number, voids?: readonly (readonly P2[])[]) => string;
}
export interface DeckHouse {
  storeys: { name: string; z: number }[];
  decks: DeckRow[];
  /** 지붕(IfcRoof)들: 타입의 이름과 적힌 수량(m²) */
  roofs?: { type?: string; said?: Record<string, number>; layers?: [string, number][] }[];
  walls?: { storey: number; p: P2; long: number; thick: number; high: number; turn?: number }[];
}
export interface DeckOpts {
  unit?: 'mm' | 'm' | 'ft' | 'in';
  turn?: number;
  at?: V3;
}
/** 기운 면의 세 방향(오르는 쪽 · 옆 · 바깥)과 기울기의 코사인 */
export function planeOf([deg, rise]: [number, number] = [0, 0]): { x: V3; y: V3; n: V3; cos: number } {
  const [a, l] = [(deg * Math.PI) / 180, Math.hypot(1, rise)];
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return { x: [c / l, s / l, rise / l], y: [-s, c, 0], n: [(-rise * c) / l, (-rise * s) / l, 1 / l], cos: 1 / l };
}
/** 고리의 첫 점에서 잰, 위에서 본 점의 높이 */
export const rises = ({ ring, tilt = [0, 0] }: Pick<DeckRow, 'ring' | 'tilt'>, [x, y]: P2): number => tilt[1] * ((x - ring[0]![0]) * Math.cos((tilt[0] * Math.PI) / 180) + (y - ring[0]![1]) * Math.sin((tilt[0] * Math.PI) / 180));

export function deckIfc({ storeys, decks, roofs = [], walls = [] }: DeckHouse, { unit = 'mm', turn = 0, at = [0, 0, 0] }: DeckOpts = {}): string {
  const lines: string[] = [];
  const add = (t: string): string => `#${lines.push(`#${lines.length + 1}=${t};`)}`;
  const k = { mm: 1, m: 1e-3, ft: 1 / 304.8, in: 1 / 25.4 }[unit];
  const R = (v: number): string => (Number.isInteger(v) ? `${v}.` : String(v).includes('e') ? v.toFixed(15) : String(v));
  const L = (v: number): string => R(Number((v * k).toPrecision(15)));
  const S = (s: string | null | undefined): string => (s ? `'${s.replace(/[^\x20-\x7e]/g, (c) => `\\X2\\${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}\\X0\\`)}'` : '$');
  let n = 1;
  const id = (): string => `'${String(n++).padStart(22, '0')}'`;
  const pt = (p: readonly number[]): string => add(`IFCCARTESIANPOINT((${p.map(L)}))`);
  const dir = (p: readonly number[]): string => add(`IFCDIRECTION((${p.map(R)}))`);
  const place = (p: readonly number[], z: V3 = [0, 0, 1], x: V3 = [1, 0, 0]): string => add(`IFCAXIS2PLACEMENT3D(${pt(p)},${dir(z)},${dir(x)})`);
  const local = (to: string, axis: string): string => add(`IFCLOCALPLACEMENT(${to},${axis})`);
  const metre = add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)');
  const length = unit === 'm' ? metre : unit === 'mm' ? add('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)') : add(`IFCCONVERSIONBASEDUNIT(${add('IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0)')},.LENGTHUNIT.,'${unit}',${add(`IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(${unit === 'in' ? 0.0254 : 0.3048}),${metre})`)})`);
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${place([0, 0, 0])},$)`);
  const project = add(`IFCPROJECT(${id()},$,'P',$,$,$,$,(${ctx}),${add(`IFCUNITASSIGNMENT((${length},${add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)')},${add('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)')},${add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')}))`)})`);
  const a = (turn * Math.PI) / 180;
  const home = local('$', place(at, [0, 0, 1], [Math.cos(a), Math.sin(a), 0]));
  const building = add(`IFCBUILDING(${id()},$,'A',$,$,${home},$,$,.ELEMENT.,$,$,$)`);
  add(`IFCRELAGGREGATES(${id()},$,$,$,${project},(${building}))`);
  const floors = storeys.map((s) => ((p) => ({ p, z: s.z, id: add(`IFCBUILDINGSTOREY(${id()},$,${S(s.name)},$,$,${p},$,$,.ELEMENT.,${L(s.z)})`), kids: [] as string[] }))(local(home, place([0, 0, s.z]))));
  add(`IFCRELAGGREGATES(${id()},$,$,$,${building},(${floors.map((f) => f.id)}))`);
  const shape = (items: string | string[]): string => add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${ctx},'Body','SweptSolid',(${items}))`)}))`);
  const line = (p: readonly (readonly number[])[]): string => add(`IFCPOLYLINE((${[...p, p[0]!].map(pt)}))`);
  const outline = (p: readonly (readonly P2[])[]): string => (p[1] ? add(`IFCARBITRARYPROFILEDEFWITHVOIDS(.AREA.,$,${line(p[0]!)},(${p.slice(1).map(line)}))`) : add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${line(p[0]!)})`));
  const extrude = (rings: readonly (readonly P2[])[], axis: string, way: V3, h: number): string => add(`IFCEXTRUDEDAREASOLID(${outline(rings)},${axis},${dir(way)},${L(h)})`);
  const tool: Tool = {
    add,
    L,
    prism: (ring, z, h, voids = []) => extrude([ring, ...voids], place([0, 0, z]), [0, 0, 1], h),
    brep: (faces) => add(`IFCFACETEDBREP(${add(`IFCCLOSEDSHELL((${faces.map((rings) => add(`IFCFACE((${rings.map((r, i) => add(`IFCFACE${i ? '' : 'OUTER'}BOUND(${add(`IFCPOLYLOOP((${r.map(pt)}))`)},.T.)`))}))`))}))`)})`),
  };
  const solid = (d: DeckRow, z: number): string => {
    const { x, y, n: up, cos } = planeOf(d.tilt);
    const [o, rings] = [d.ring[0]!, [d.ring, ...(d.voids ?? [])]];
    const top = d.top - z;
    if (d.how === 'mesh') {
      const at_ = (p: P2, down: number): V3 => [...p, top + rises(d, p) - down];
      const deep = d.thick / cos;
      const sides = rings.flatMap((r, i) => r.map((q, j) => ((e) => (i ? [[at_(e, deep), at_(q, deep), at_(q, 0), at_(e, 0)]] : [[at_(q, deep), at_(e, deep), at_(e, 0), at_(q, 0)]]))(r[(j + 1) % r.length]!)));
      return tool.brep([rings.map((r) => r.map((p) => at_(p, 0))), rings.map((r) => r.map((p) => at_(p, deep)).reverse()), ...sides]);
    }
    const flip = d.how === 'flip' ? -1 : 1;
    const flat = rings.map((r) => r.map(([px, py]): P2 => ((s, t) => [s / cos, t * flip])((px - o[0]) * x[0] * (1 / cos) + (py - o[1]) * x[1] * (1 / cos), (px - o[0]) * y[0] + (py - o[1]) * y[1])));
    // 미는 쪽(면의 좌표): 세로나 면에 똑바로
    const way: V3 = d.how === 'square' || d.how === 'flip' ? [0, 0, 1] : [x[2], 0, up[2]];
    const long = d.how === 'square' || d.how === 'flip' ? d.thick : d.thick / cos;
    const foot: V3 = d.how === 'square' ? [o[0] - up[0] * long, o[1] - up[1] * long, top - up[2] * long] : d.how === 'down' || d.how === 'flip' ? [...o, top] : [...o, top - long];
    return extrude(flat, place(foot, up.map((v) => v * flip) as V3, x), d.how === 'down' ? (way.map((v) => 0 - v) as V3) : way, long);
  };
  const cache = new Map<string, string>();
  const once = (key: string, make: () => string): string => cache.get(key) ?? (cache.set(key, make()), cache.get(key)!);
  const matter = (name: string): string => once(`m ${name}`, () => add(`IFCMATERIAL(${S(name)},$,$)`));
  const layerSet = (l: NonNullable<DeckRow['layers']>): string => once(`l ${JSON.stringify(l)}`, () => add(`IFCMATERIALLAYERSET((${l.map(([m, t]) => add(`IFCMATERIALLAYER(${m === null ? '$' : matter(m)},${L(t)},$,$,$,$,$)`))}),$,$)`));
  const amounts = (own: string, set: string, said: Record<string, number>): void => void add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${own}),${add(`IFCELEMENTQUANTITY(${id()},$,'${set}',$,$,(${Object.entries(said).map(([q, v]) => add(/Area/.test(q) ? `IFCQUANTITYAREA('${q}',$,$,${R(v)},$)` : /Volume/.test(q) ? `IFCQUANTITYVOLUME('${q}',$,$,${R(v)},$)` : `IFCQUANTITYLENGTH('${q}',$,$,${L(v)},$)`))}))`)})`);
  const typed = (own: string, cls: string, name: string): void => void add(`IFCRELDEFINESBYTYPE(${id()},$,$,$,(${own}),${once(`t ${cls} ${name}`, () => add(`IFC${cls}TYPE(${id()},$,${S(name)},$,$,$,$,$,$,.NOTDEFINED.)`))})`);
  const [under, steps] = [roofs.map(() => [] as string[]), [] as string[]];
  for (const d of decks) {
    const cls = d.cls ?? 'SLAB';
    const floor = floors[d.storey]!;
    const p = local(floor.p, place([0, 0, 0]));
    const own = add(`IFC${cls}(${id()},$,$,$,$,${p},${d.bare ? '$' : shape(d.raw ? d.raw(tool) : solid(d, floor.z))},$,${d.pt ? `.${d.pt}.` : '$'})`);
    (d.roof !== undefined ? under[d.roof]! : d.stair ? steps : floor.kids).push(own);
    for (const [ring, deep] of d.holes ?? []) {
      const hi = d.ring.reduce((m, q) => Math.max(m, rises(d, q)), 0) + 300;
      const lo = deep === undefined ? d.ring.reduce((m, q) => Math.min(m, rises(d, q)), 0) - 3 * d.thick - 300 : -deep;
      const hole = add(`IFCOPENINGELEMENT(${id()},$,$,$,$,${local(p, place([0, 0, 0]))},${shape(tool.prism(ring, d.top - floor.z + lo, hi - lo))},$,.${deep === undefined ? 'OPENING' : 'RECESS'}.)`);
      add(`IFCRELVOIDSELEMENT(${id()},$,$,$,${own},${hole})`);
    }
    if (d.type) typed(own, cls, d.type);
    if (d.layers) add(`IFCRELASSOCIATESMATERIAL(${id()},$,$,$,(${own}),${d.sense ? add(`IFCMATERIALLAYERSETUSAGE(${layerSet(d.layers)},.AXIS3.,.${d.sense < 0 ? 'NEGATIVE' : 'POSITIVE'}.,0.,$)`) : layerSet(d.layers)})`);
    if (d.material) add(`IFCRELASSOCIATESMATERIAL(${id()},$,$,$,(${own}),${matter(d.material)})`);
    const name = `${cls[0]}${cls.slice(1).toLowerCase()}`;
    if (d.reference) add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${own}),${add(`IFCPROPERTYSET(${id()},$,'Pset_${name}Common',$,(${add(`IFCPROPERTYSINGLEVALUE('Reference',$,IFCIDENTIFIER(${S(d.reference)}),$)`)}))`)})`);
    if (d.said) amounts(own, `Qto_${name}BaseQuantities`, d.said);
  }
  roofs.forEach((r, i) => {
    const own = add(`IFCROOF(${id()},$,$,$,$,${local(floors.at(-1)!.p, place([0, 0, 0]))},$,$,$)`);
    if (under[i]!.length) add(`IFCRELAGGREGATES(${id()},$,$,$,${own},(${under[i]}))`);
    if (r.type) typed(own, 'ROOF', r.type);
    if (r.layers) add(`IFCRELASSOCIATESMATERIAL(${id()},$,$,$,(${own}),${layerSet(r.layers)})`);
    if (r.said) amounts(own, 'Qto_RoofBaseQuantities', r.said);
    floors[decks.find((d) => d.roof === i)?.storey ?? 0]!.kids.push(own);
  });
  if (steps.length) {
    const own = add(`IFCSTAIR(${id()},$,$,$,$,${local(floors[0]!.p, place([0, 0, 0]))},$,$,$)`);
    add(`IFCRELAGGREGATES(${id()},$,$,$,${own},(${steps}))`);
    floors[0]!.kids.push(own);
  }
  for (const w of walls) {
    const [c, s] = [Math.cos(((w.turn ?? 0) * Math.PI) / 180), Math.sin(((w.turn ?? 0) * Math.PI) / 180)];
    floors[w.storey]!.kids.push(add(`IFCWALL(${id()},$,$,$,$,${local(floors[w.storey]!.p, place([...w.p, 0], [0, 0, 1], [c, s, 0]))},${shape(tool.prism([[0, 0], [w.long, 0], [w.long, w.thick], [0, w.thick]], 0, w.high))},$,$)`));
  }
  for (const f of floors) if (f.kids.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${id()},$,$,$,(${f.kids}),${f.id})`);
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('a.ifc','2026-12-25T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}
