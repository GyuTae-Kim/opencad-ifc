/** 벽 종류표(83차)의 시험이 쓰는 작은 IFC: 벽을 표(층 · 자리 · 길이 · 두께 · 종류 · 개구부, mm)에서 짓는다. 답은 시험이 그 표에서 따로 셈한다 */
type P2 = [number, number];
type V3 = [number, number, number];
/** 벽의 종류: 타입의 이름(null이면 타입 없음)과 켜(재질의 이름 · 두께 · 공기층), 켜가 아니면 재질 하나, 프로젝트가 부르는 이름 */
export interface TypeRow {
  name: string | null;
  layers?: [name: string | null, thick: number, air?: 'T'][];
  material?: string;
  reference?: string;
}
export interface WallRow {
  storey: number;
  /** 벽의 한 귀와 벽이 뻗는 쪽(도). 두께는 그 왼쪽으로 */
  p: P2;
  turn?: number;
  long: number;
  thick: number;
  high: number;
  z?: number;
  type?: number;
  /** 밑면의 점들(벽의 좌표 — 길이, 두께). 없으면 네모 */
  poly?: P2[];
  /** 끝의 높이(기운 윗변) */
  end?: number;
  /** 개구부: 벽을 따라간 자리 · 폭 · 밑 · 높이 */
  holes?: [at: number, wide: number, z: number, high: number][];
  /** 켜를 쌓는 쪽: 1이면 앞면(두께 0)부터, −1이면 뒷면부터. 0이면 적지 않는다 */
  sense?: 1 | -1 | 0;
  /** 적힌 수량(m² · m³, 길이는 mm) */
  said?: Record<string, number>;
  cls?: string;
  bare?: boolean;
}
export interface House {
  storeys: { name: string; z: number }[];
  types: TypeRow[];
  walls: WallRow[];
  /** 벽과 상관없이 놓은 상자(문 · 창 · 기둥): 벽과 같은 자리의 적는 법. parts면 형상을 두 부품에 나눠 적는다 */
  fits?: FitRow[];
}
export interface FitRow {
  storey: number;
  p: P2;
  turn?: number;
  long: number;
  thick: number;
  z?: number;
  high: number;
  cls: string;
  parts?: boolean;
}
export function wallIfc({ storeys, types, walls, fits = [] }: House, { unit = 'mm', turn = 0, at = [0, 0, 0] as V3 }: { unit?: 'mm' | 'm' | 'ft' | 'in'; turn?: number; at?: V3 } = {}): string {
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
  const axis = (p: readonly number[], deg = 0): string => add(`IFCAXIS2PLACEMENT3D(${pt(p)},${dir([0, 0, 1])},${dir([Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180), 0])})`);
  const metre = add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)');
  const length = unit === 'm' ? metre : unit === 'mm' ? add('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)') : add(`IFCCONVERSIONBASEDUNIT(${add('IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0)')},.LENGTHUNIT.,'${unit === 'in' ? 'INCH' : 'FOOT'}',${add(`IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(${unit === 'in' ? 0.0254 : 0.3048}),${metre})`)})`);
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${axis([0, 0, 0])},$)`);
  const project = add(`IFCPROJECT(${id()},$,'P',$,$,$,$,(${ctx}),${add(`IFCUNITASSIGNMENT((${length},${add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)')},${add('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)')},${add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')}))`)})`);
  const home = add(`IFCLOCALPLACEMENT($,${axis(at, turn)})`);
  const building = add(`IFCBUILDING(${id()},$,'A',$,$,${home},$,$,.ELEMENT.,$,$,$)`);
  add(`IFCRELAGGREGATES(${id()},$,$,$,${project},(${building}))`);
  const floors = storeys.map((s) => ((p) => ({ p, id: add(`IFCBUILDINGSTOREY(${id()},$,${S(s.name)},$,$,${p},$,$,.ELEMENT.,${L(s.z)})`), kids: [] as string[] }))(add(`IFCLOCALPLACEMENT(${home},${axis([0, 0, s.z])})`)));
  add(`IFCRELAGGREGATES(${id()},$,$,$,${building},(${floors.map((f) => f.id)}))`);
  const shape = (item: string): string => add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${ctx},'Body','SweptSolid',(${item}))`)}))`);
  const prism = (p: readonly P2[], z: number, h: number): string => add(`IFCEXTRUDEDAREASOLID(${add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${add(`IFCPOLYLINE((${[...p, p[0]!].map(pt)}))`)})`)},${axis([0, 0, z])},${dir([0, 0, 1])},${L(h)})`);
  /** 앞에서 본 꼴을 두께만큼 민 것 */
  const front = (p: readonly P2[], thick: number): string => add(`IFCEXTRUDEDAREASOLID(${add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${add(`IFCPOLYLINE((${[...p, p[0]!].map(([x, z]) => pt([x, -z]))}))`)})`)},${add(`IFCAXIS2PLACEMENT3D(${pt([0, 0, 0])},${dir([0, 1, 0])},${dir([1, 0, 0])})`)},${dir([0, 0, 1])},${L(thick)})`);
  const mats = new Map<string, string>();
  const matter = (name: string): string => mats.get(name) ?? (mats.set(name, add(`IFCMATERIAL(${S(name)},$,$)`)), mats.get(name)!);
  const kinds = types.map((t) => ({
    id: t.name === null ? '' : add(`IFCWALLTYPE(${id()},$,${S(t.name)},$,$,$,$,$,$,.STANDARD.)`),
    set: t.layers && add(`IFCMATERIALLAYERSET((${t.layers.map(([m, d, air]) => add(`IFCMATERIALLAYER(${m === null ? '$' : matter(m)},${L(d)},${air ? '.T.' : '$'},$,$,$,$)`))}),$,$)`),
  }));
  for (const w of walls) {
    const p = add(`IFCLOCALPLACEMENT(${floors[w.storey]!.p},${axis([...w.p, 0], w.turn)})`);
    const z = w.z ?? 0;
    const poly = w.poly ?? [[0, 0], [w.long, 0], [w.long, w.thick], [0, w.thick]];
    const body = w.end === undefined ? prism(poly as P2[], z, w.high) : front([[0, z], [w.long, z], [w.long, z + w.end], [0, z + w.high]], w.thick);
    const own = add(`${w.cls ?? 'IFCWALL'}(${id()},$,$,$,$,${p},${w.bare ? '$' : shape(body)},$,$)`);
    floors[w.storey]!.kids.push(own);
    for (const [x, wide, from, high] of w.holes ?? []) {
      const hole = add(`IFCOPENINGELEMENT(${id()},$,$,$,$,${add(`IFCLOCALPLACEMENT(${p},${axis([0, 0, 0])})`)},${shape(prism([[x, -50], [x + wide, -50], [x + wide, w.thick + 50], [x, w.thick + 50]], from, high))},$,.OPENING.)`);
      add(`IFCRELVOIDSELEMENT(${id()},$,$,$,${own},${hole})`);
    }
    const [t, kind] = [types[w.type ?? -1], kinds[w.type ?? -1]];
    if (kind?.id) add(`IFCRELDEFINESBYTYPE(${id()},$,$,$,(${own}),${kind.id})`);
    if (kind?.set) add(`IFCRELASSOCIATESMATERIAL(${id()},$,$,$,(${own}),${w.sense === 0 ? kind.set : add(`IFCMATERIALLAYERSETUSAGE(${kind.set},.AXIS2.,.${w.sense === -1 ? 'NEGATIVE' : 'POSITIVE'}.,${L(w.sense === -1 ? w.thick : 0)},$)`)})`);
    if (t?.material) add(`IFCRELASSOCIATESMATERIAL(${id()},$,$,$,(${own}),${matter(t.material)})`);
    if (t?.reference) add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${own}),${add(`IFCPROPERTYSET(${id()},$,'Pset_WallCommon',$,(${add(`IFCPROPERTYSINGLEVALUE('Reference',$,IFCIDENTIFIER(${S(t.reference)}),$)`)}))`)})`);
    if (w.said) add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${own}),${add(`IFCELEMENTQUANTITY(${id()},$,'Qto_WallBaseQuantities',$,$,(${Object.entries(w.said).map(([q, v]) => add(/Area/.test(q) ? `IFCQUANTITYAREA('${q}',$,$,${R(v)},$)` : /Volume/.test(q) ? `IFCQUANTITYVOLUME('${q}',$,$,${R(v)},$)` : `IFCQUANTITYLENGTH('${q}',$,$,${L(v)},$)`))}))`)})`);
  }
  for (const { storey, p: at, turn: deg, long, thick, z = 0, high, cls, parts } of fits) {
    const p = add(`IFCLOCALPLACEMENT(${floors[storey]!.p},${axis([...at, 0], deg)})`);
    const box = (x: number, wide: number): string => shape(prism([[x, 0], [x + wide, 0], [x + wide, thick], [x, thick]], z, high));
    const tail = { IFCDOOR: ',$,$,$,$', IFCWINDOW: ',$,$,$,$' }[cls] ?? '';
    const own = add(`${cls}(${id()},$,$,$,$,${p},${parts ? '$' : box(0, long)},$,$${tail})`);
    floors[storey]!.kids.push(own);
    if (parts) add(`IFCRELAGGREGATES(${id()},$,$,$,${own},(${[0, long / 2].map((x) => add(`IFCMEMBER(${id()},$,$,$,$,${p},${box(x, long / 2)},$,$)`))}))`);
  }
  for (const f of floors) if (f.kids.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${id()},$,$,$,(${f.kids}),${f.id})`);
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('a.ifc','2026-12-25T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}
