/** 기둥 · 보 일람표(86차)의 시험이 쓰는 작은 IFC: 기둥과 보를 표(층 · 축의 처음과 방향 · 길이 · 단면 · 적는 법, mm)에서 짓는다. 답은 시험이 그 표에서 따로 셈한다 */
type P2 = [number, number];
type V3 = [number, number, number];
/** 단면: 네모(폭, 높이) · 원(지름) · 원관(지름, 두께) · 네모관(높이, 폭, 두께) · H · ㄷ · T(높이, 폭, 웨브, 날개, 필릿) · ㄱ(높이, 폭, 두께) · 윤곽 */
export type SectionRow = ['rect', number, number] | ['round', number] | ['pipe', number, number] | ['box', number, number, number] | ['H' | 'C' | 'T', number, number, number, number, number?] | ['L', number, number, number] | ['poly', ...P2[]];
export interface FrameRow {
  storey: number;
  beam?: boolean;
  /** 축의 처음(단면의 가운데)과 방향. 없으면 기둥은 위, 보는 x */
  p: V3;
  d?: V3;
  /** 축을 돌린 각(도) */
  roll?: number;
  long: number;
  cut: SectionRow;
  /** 적는 법: 정해진 꼴의 단면 · 윤곽 · 면으로 두른 입체 · 사상 항목 · 옆에서 본 꼴을 폭만큼 민 것(네모만). 없으면 정해진 꼴 */
  how?: 'outline' | 'mesh' | 'mapped' | 'side';
  type?: string | null;
  profile?: string;
  material?: string;
  reference?: string;
  /** 축에서 본 끝 자르기: 끝(1)이나 처음(-1)을 위에서 본 기울기(폭 1에 길이 얼마) */
  miter?: [end: 1 | -1, slope: number][];
  /** 가로로 지나는 개구부 요소: 축을 따라간 가운데, 지름 대신 네모의 크기 */
  holes?: [at: number, size: number][];
  /** 개구부가 아니라 형상에서 바로 빼낸 네모(위 귀에서): 끝에서의 길이와 깊이 */
  cope?: [long: number, deep: number];
  /** 끝의 단면(가늘어지는 기둥 — 네모만) */
  end?: ['rect', number, number];
  /** 적힌 수량(mm · m² · m³) */
  said?: Record<string, number>;
  /** 형상 없음 · 부품 둘로 나눔 */
  bare?: boolean;
  parts?: boolean;
  /** 다른 형상(파일의 항목 글을 짓는 함수). 축과 단면은 보지 않는다 */
  raw?: (add: (t: string) => string, L: (v: number) => string) => string;
}
/** 바깥 고리(반시계)와 구멍. 가운데가 원점이다. 필릿은 빼고 원은 n각으로 */
export function loopsOf(c: SectionRow, n = 128): P2[][] {
  const box = (w: number, h: number): P2[] => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  const ring = (r: number): P2[] => Array.from({ length: n }, (_, i): P2 => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)]);
  switch (c[0]) {
    case 'rect': return [box(c[1], c[2])];
    case 'round': return [ring(c[1] / 2)];
    case 'pipe': return [ring(c[1] / 2), ring(c[1] / 2 - c[2]).reverse()];
    case 'box': return [box(c[2], c[1]), box(c[2] - 2 * c[3], c[1] - 2 * c[3]).reverse()];
    case 'H': return ((h, b, s, f): P2[][] => [[[-b, -h], [b, -h], [b, f - h], [s, f - h], [s, h - f], [b, h - f], [b, h], [-b, h], [-b, h - f], [-s, h - f], [-s, f - h], [-b, f - h]]])(c[1] / 2, c[2] / 2, c[3] / 2, c[4]);
    case 'C': return ((h, b, s, f): P2[][] => [[[-b, -h], [b, -h], [b, f - h], [s - b, f - h], [s - b, h - f], [b, h - f], [b, h], [-b, h]]])(c[1] / 2, c[2] / 2, c[3], c[4]);
    case 'T': return ((h, b, s, f): P2[][] => [[[-s, -h], [s, -h], [s, h - f], [b, h - f], [b, h], [-b, h], [-b, h - f], [-s, h - f]]])(c[1] / 2, c[2] / 2, c[3] / 2, c[4]);
    case 'L': return ((h, b, t): P2[][] => [[[-b, -h], [b, -h], [b, t - h], [t - b, t - h], [t - b, h], [-b, h]]])(c[1] / 2, c[2] / 2, c[3]);
    default: return [c.slice(1) as P2[]];
  }
}
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => ((l) => a.map((v) => v / l) as V3)(Math.hypot(...a));
/** 단면의 x축(폭)과 y축(높이). 보는 y가 위쪽이다 */
export function axesOf({ d, beam, roll = 0 }: Pick<FrameRow, 'd' | 'beam' | 'roll'>): { x: V3; y: V3; z: V3 } {
  const z = unit(d ?? (beam ? [1, 0, 0] : [0, 0, 1]));
  const x = Math.abs(z[2]) > 0.999 ? ([1, 0, 0] as V3) : unit(cross([0, 0, 1], z));
  const [c, s] = [Math.cos((roll * Math.PI) / 180), Math.sin((roll * Math.PI) / 180)];
  const y = cross(z, x);
  const X = x.map((v, i) => v * c + y[i]! * s) as V3;
  return { x: X, y: cross(z, X), z };
}
export interface FrameOpts {
  unit?: 'mm' | 'm' | 'ft' | 'in';
  turn?: number;
  at?: V3;
}
export function frameIfc({ storeys, frames, walls = [], members = 0 }: { storeys: { name: string; z: number }[]; frames: FrameRow[]; walls?: { storey: number; p: P2; long: number; thick: number; high: number; turn?: number }[]; members?: number }, { unit: u = 'mm', turn = 0, at = [0, 0, 0] }: FrameOpts = {}): string {
  const lines: string[] = [];
  const add = (t: string): string => `#${lines.push(`#${lines.length + 1}=${t};`)}`;
  const k = { mm: 1, m: 1e-3, ft: 1 / 304.8, in: 1 / 25.4 }[u];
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
  const length = u === 'm' ? metre : u === 'mm' ? add('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)') : add(`IFCCONVERSIONBASEDUNIT(${add('IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0)')},.LENGTHUNIT.,'${u}',${add(`IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(${u === 'in' ? 0.0254 : 0.3048}),${metre})`)})`);
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${place([0, 0, 0])},$)`);
  const project = add(`IFCPROJECT(${id()},$,'P',$,$,$,$,(${ctx}),${add(`IFCUNITASSIGNMENT((${length},${add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)')},${add('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)')},${add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')}))`)})`);
  const a = (turn * Math.PI) / 180;
  const home = local('$', place(at, [0, 0, 1], [Math.cos(a), Math.sin(a), 0]));
  const building = add(`IFCBUILDING(${id()},$,'A',$,$,${home},$,$,.ELEMENT.,$,$,$)`);
  add(`IFCRELAGGREGATES(${id()},$,$,$,${project},(${building}))`);
  const floors = storeys.map((s) => ((p) => ({ p, z: s.z, id: add(`IFCBUILDINGSTOREY(${id()},$,${S(s.name)},$,$,${p},$,$,.ELEMENT.,${L(s.z)})`), kids: [] as string[] }))(local(home, place([0, 0, s.z]))));
  add(`IFCRELAGGREGATES(${id()},$,$,$,${building},(${floors.map((f) => f.id)}))`);
  const shape = (item: string, kind = 'SweptSolid'): string => add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${ctx},'Body','${kind}',(${item}))`)}))`);
  const line = (p: readonly P2[]): string => add(`IFCPOLYLINE((${[...p, p[0]!].map(pt)}))`);
  const outline = (p: P2[][], name = '$'): string => (p[1] ? add(`IFCARBITRARYPROFILEDEFWITHVOIDS(.AREA.,${name},${line(p[0]!)},(${p.slice(1).map(line)}))`) : add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,${name},${line(p[0]!)})`));
  const given = (c: SectionRow, name: string): string => {
    const head = `.AREA.,${name},$`;
    switch (c[0]) {
      case 'rect': return add(`IFCRECTANGLEPROFILEDEF(${head},${L(c[1])},${L(c[2])})`);
      case 'round': return add(`IFCCIRCLEPROFILEDEF(${head},${L(c[1] / 2)})`);
      case 'pipe': return add(`IFCCIRCLEHOLLOWPROFILEDEF(${head},${L(c[1] / 2)},${L(c[2])})`);
      case 'box': return add(`IFCRECTANGLEHOLLOWPROFILEDEF(${head},${L(c[2])},${L(c[1])},${L(c[3])},${L(c[3])},${L(2 * c[3])})`);
      case 'H': return add(`IFCISHAPEPROFILEDEF(${head},${L(c[2])},${L(c[1])},${L(c[3])},${L(c[4])},${c[5] ? L(c[5]) : '$'},$,$)`);
      case 'C': return add(`IFCUSHAPEPROFILEDEF(${head},${L(c[1])},${L(c[2])},${L(c[3])},${L(c[4])},${c[5] ? L(c[5]) : '$'},$,$)`);
      case 'T': return add(`IFCTSHAPEPROFILEDEF(${head},${L(c[1])},${L(c[2])},${L(c[3])},${L(c[4])},${c[5] ? L(c[5]) : '$'},$,$,$,$)`);
      case 'L': return add(`IFCLSHAPEPROFILEDEF(${head},${L(c[1])},${L(c[2])},${L(c[3])},$,$,$)`);
      default: return outline(loopsOf(c), name);
    }
  };
  const extrude = (profile: string, axis: string, h: number, end?: string): string => add(`IFCEXTRUDEDAREASOLID${end ? 'TAPERED' : ''}(${profile},${axis},${dir([0, 0, 1])},${L(h)}${end ? `,${end}` : ''})`);
  const mats = new Map<string, string>();
  const types = new Map<string, string>();
  const maps = new Map<string, string>();
  for (const f of frames) {
    const { x, z } = axesOf(f);
    const floor = floors[f.storey]!;
    const p = local(floor.p, place([f.p[0], f.p[1], f.p[2] - floor.z], z, x));
    /** 단면의 좌표(축이 z)에서 처음 from부터 long만큼 */
    const body = (from = 0, long = f.long): string => {
      if (f.raw) return f.raw(add, L);
      const name = S(f.profile);
      if (f.how === 'side') {
        const [, w, h] = f.cut as ['rect', number, number];
        // 축과 높이로 된 꼴을 폭 쪽으로 민다
        return extrude(outline([[[from, -h / 2], [from + long, -h / 2], [from + long, h / 2], [from, h / 2]]], name), place([-w / 2, 0, 0], [1, 0, 0], [0, 0, 1]), w);
      }
      if (f.how === 'mesh') {
        const loops = loopsOf(f.cut, 24);
        const face = (rings: V3[][]): string => add(`IFCFACE((${rings.map((r, i) => add(`IFCFACE${i ? '' : 'OUTER'}BOUND(${add(`IFCPOLYLOOP((${r.map(pt)}))`)},.T.)`))}))`);
        const lift = (at_: number, back: boolean): V3[][] => loops.map((l) => ((r) => (back ? r.reverse() : r))(l.map(([X, Y]): V3 => [X, Y, at_])));
        const sides = loops.flatMap((l) => l.map((q, i) => ((r) => face([[[...q, from], [...r, from], [...r, from + long], [...q, from + long]]]))(l[(i + 1) % l.length]!)));
        return add(`IFCFACETEDBREP(${add(`IFCCLOSEDSHELL((${[face(lift(from, true)), face(lift(from + long, false)), ...sides]}))`)})`);
      }
      const profile = f.how === 'outline' ? outline(loopsOf(f.cut), name) : given(f.cut, name);
      let solid = extrude(profile, place([0, 0, from]), long, f.end && given(f.end, name));
      for (const [end, slope] of f.miter ?? []) {
        // 폭(x)의 한쪽 끝은 그대로 두고 다른 쪽을 자른다
        const w = f.cut[0] === 'rect' ? f.cut[1] : (f.cut[2] as number);
        const plane = add(`IFCPLANE(${place([w / 2, 0, end > 0 ? from + long : from], unit([-slope, 0, end]), [0, 1, 0])})`);
        solid = add(`IFCBOOLEANCLIPPINGRESULT(.DIFFERENCE.,${solid},${add(`IFCHALFSPACESOLID(${plane},.F.)`)})`);
      }
      if (f.cope) {
        const [l, deep] = f.cope;
        const h = f.cut[0] === 'rect' ? f.cut[2] : (f.cut[1] as number);
        solid = add(`IFCBOOLEANRESULT(.DIFFERENCE.,${solid},${extrude(outline([[[-2000, h / 2 - deep], [2000, h / 2 - deep], [2000, h], [-2000, h]]]), place([0, 0, from + long - l]), l + 100)})`);
      }
      if (f.how !== 'mapped') return solid;
      const key = JSON.stringify([f.cut, long, from, f.miter, f.cope]);
      if (!maps.has(key)) maps.set(key, add(`IFCREPRESENTATIONMAP(${place([0, 0, 0])},${add(`IFCSHAPEREPRESENTATION(${ctx},'Body','SweptSolid',(${solid}))`)})`));
      return add(`IFCMAPPEDITEM(${maps.get(key)!},${add(`IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,${pt([0, 0, 0])},$,$)`)})`);
    };
    const cls = f.beam ? 'BEAM' : 'COLUMN';
    const own = add(`IFC${cls}(${id()},$,${S(`${f.beam ? '보' : '기둥'} ${floor.kids.length}`)},$,$,${p},${f.bare || f.parts ? '$' : shape(body())},$,$)`);
    floor.kids.push(own);
    if (f.parts) add(`IFCRELAGGREGATES(${id()},$,$,$,${own},(${[0, f.long / 2].map((s) => add(`IFCMEMBER(${id()},$,$,$,$,${p},${shape(body(s, f.long / 2))},$,$)`))}))`);
    for (const [s, size] of f.holes ?? []) {
      const hole = add(`IFCOPENINGELEMENT(${id()},$,$,$,$,${local(p, place([-2000, 0, s], [1, 0, 0], [0, 0, 1]))},${shape(extrude(outline(loopsOf(['rect', size, size])), place([0, 0, 0]), 4000))},$,.OPENING.)`);
      add(`IFCRELVOIDSELEMENT(${id()},$,$,$,${own},${hole})`);
    }
    if (f.type) {
      const key = `${cls} ${f.type}`;
      if (!types.has(key)) types.set(key, add(`IFC${cls}TYPE(${id()},$,${S(f.type)},$,$,$,$,$,$,.${cls}.)`));
      add(`IFCRELDEFINESBYTYPE(${id()},$,$,$,(${own}),${types.get(key)!})`);
    }
    if (f.material) {
      if (!mats.has(f.material)) mats.set(f.material, add(`IFCMATERIAL(${S(f.material)},$,$)`));
      add(`IFCRELASSOCIATESMATERIAL(${id()},$,$,$,(${own}),${mats.get(f.material)!})`);
    }
    if (f.reference) add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${own}),${add(`IFCPROPERTYSET(${id()},$,'Pset_${f.beam ? 'Beam' : 'Column'}Common',$,(${add(`IFCPROPERTYSINGLEVALUE('Reference',$,IFCIDENTIFIER(${S(f.reference)}),$)`)}))`)})`);
    if (f.said) add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${own}),${add(`IFCELEMENTQUANTITY(${id()},$,'Qto_${f.beam ? 'Beam' : 'Column'}BaseQuantities',$,$,(${Object.entries(f.said).map(([q, v]) => add(/Area/.test(q) ? `IFCQUANTITYAREA('${q}',$,$,${R(v)},$)` : /Volume/.test(q) ? `IFCQUANTITYVOLUME('${q}',$,$,${R(v)},$)` : `IFCQUANTITYLENGTH('${q}',$,$,${L(v)},$)`))}))`)})`);
  }
  const box = (w: number, d: number, h: number): string => shape(extrude(outline([[[0, 0], [w, 0], [w, d], [0, d]]]), place([0, 0, 0]), h));
  for (const w of walls) floors[w.storey]!.kids.push(add(`IFCWALL(${id()},$,$,$,$,${local(floors[w.storey]!.p, place([...w.p, 0], [0, 0, 1], [Math.cos(((w.turn ?? 0) * Math.PI) / 180), Math.sin(((w.turn ?? 0) * Math.PI) / 180), 0]))},${box(w.long, w.thick, w.high)},$,$)`));
  for (let i = 0; i < members; i++) floors[0]!.kids.push(add(`IFCMEMBER(${id()},$,$,$,$,${local(floors[0]!.p, place([-5000 - 500 * i, 0, 0]))},${box(60, 60, 2000)},$,$)`));
  for (const f of floors) if (f.kids.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${id()},$,$,$,(${f.kids}),${f.id})`);
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('a.ifc','2026-12-25T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}
