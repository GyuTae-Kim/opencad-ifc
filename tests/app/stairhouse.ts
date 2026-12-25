/** 계단 상세도(92차)의 시험이 쓰는 작은 IFC: 계단을 옆에서 본 톱니꼴이나 위에서 본 판으로 짓는다(mm). 답은 시험이 그 표에서 따로 셈한다 */
import { CutTool, type P2 } from './areaifc';

/** 위에서 본 고리를 z에서 h만큼 세운 것이나, 옆에서 본 고리(가로는 dir을 따라, 세로는 높이)를 오른쪽으로 wide만큼 민 것 */
export type Solid = { ring: readonly P2[]; voids?: readonly (readonly P2[])[]; z: number; h: number } | { side: readonly P2[]; at: P2; dir: number; wide: number };
export interface Piece {
  cls: string;
  name?: string;
  solids?: readonly Solid[];
  /** 갈래(PredefinedType)와, 계단의 오르는 부분에 적는 네 값(단의 수 · 디딤판의 수 · 단 높이 · 단 너비) */
  pt?: string;
  said?: readonly (number | null)[];
  props?: Readonly<Record<string, number>>;
}
export interface StairSite {
  storeys: readonly { name: string; z: number }[];
  stairs: readonly (Piece & { storey?: number; parts?: readonly Piece[] })[];
  blocks?: readonly (Piece & { storey?: number })[];
}
export interface SiteOpts {
  unit?: 'mm' | 'm' | 'ft';
  turn?: number;
  at?: readonly [number, number, number];
}
export const box = (x: number, y: number, w: number, d: number): P2[] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];

/** 콘크리트 계단의 옆모습: 첫 단의 앞에서 시작해 단 n개를 오른다. flush면 마지막 단의 윗면까지(윗면이 위 바닥과 같다). nose는 챌면이 뒤로 기운 만큼, waist는 밑판의 두께(연직), foot은 바닥 밑으로 묻힌 깊이 */
export function saw(n: number, rise: number, going: number, { z = 0, nose = 0, waist = 180, foot = 0, first = rise, last = going }: { z?: number; nose?: number; waist?: number; foot?: number; first?: number; last?: number } = {}): P2[] {
  const out: P2[] = [[nose, z - foot]];
  let h = z;
  for (let i = 0; i < n; i++) {
    h += i ? rise : first;
    out.push([i * going, h]);
    out.push([(i < n - 1 ? (i + 1) * going : (n - 1) * going + last) + (i < n - 1 ? nose : 0), h]);
  }
  const end = (n - 1) * going + last;
  return [...out, [end, h - waist - rise], [going, z - foot]];
}

export function stairIfc({ storeys, stairs, blocks = [] }: StairSite, { unit = 'mm', turn = 0, at = [0, 0, 0] }: SiteOpts = {}): string {
  const t = new CutTool({ mm: 1, m: 1e-3, ft: 1 / 304.8 }[unit]);
  const { add, id, text, local, place, L, R } = t;
  const metre = add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)');
  const length = unit === 'm' ? metre : unit === 'mm' ? add('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)') : add(`IFCCONVERSIONBASEDUNIT(${add('IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0)')},.LENGTHUNIT.,'ft',${add(`IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.3048),${metre})`)})`);
  t.ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${place([0, 0, 0])},$)`);
  const project = add(`IFCPROJECT(${id()},$,'P',$,$,$,$,(${t.ctx}),${add(`IFCUNITASSIGNMENT((${length},${add('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')}))`)})`);
  const a = (turn * Math.PI) / 180;
  const home = local('$', place(at, [Math.cos(a), Math.sin(a), 0]));
  const hall = add(`IFCBUILDING(${id()},$,'A',$,$,${home},$,$,.ELEMENT.,$,$,$)`);
  add(`IFCRELAGGREGATES(${id()},$,$,$,${project},(${hall}))`);
  const floors = storeys.map((s) => ({ own: add(`IFCBUILDINGSTOREY(${id()},$,${text(s.name)},$,$,${local(home, place([0, 0, s.z]))},$,$,.ELEMENT.,${L(s.z)})`), kids: [] as string[] }));
  add(`IFCRELAGGREGATES(${id()},$,$,$,${hall},(${floors.map((f) => f.own)}))`);
  const solid = (s: Solid): string => {
    if ('ring' in s) return t.prism([s.ring, ...(s.voids ?? [])], s.z, s.h);
    const d = (s.dir * Math.PI) / 180;
    const [x, y] = [Math.cos(d), Math.sin(d)];
    const line = add(`IFCPOLYLINE((${[...s.side, s.side[0]!].map(t.point)}))`);
    return add(`IFCEXTRUDEDAREASOLID(${add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${line})`)},${add(`IFCAXIS2PLACEMENT3D(${t.point([...s.at, 0])},${t.way([y, 0 - x, 0])},${t.way([x, y, 0])})`)},${t.way([0, 0, 1])},${L(s.wide)})`);
  };
  const made = (p: Piece): string => {
    const items = (p.solids ?? []).map(solid);
    const shape = items.length ? add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${t.ctx},'Body','SweptSolid',(${items}))`)}))`) : '$';
    const kind = p.pt ? `.${p.pt}.` : '$';
    const [n, m, h, g] = p.said ?? [];
    const tail = p.cls === 'STAIRFLIGHT' ? `$,${n ?? '$'},${m ?? '$'},${h ? L(h) : '$'},${g ? L(g) : '$'},${kind}` : `$,${kind}`;
    const own = add(`IFC${p.cls}(${id()},$,${text(p.name ?? '')},$,$,${local(home, place([0, 0, 0]))},${shape},${tail})`);
    if (p.props) add(`IFCRELDEFINESBYPROPERTIES(${id()},$,$,$,(${own}),${add(`IFCPROPERTYSET(${id()},$,'Pset_${p.cls === 'STAIRFLIGHT' ? 'StairFlight' : 'Stair'}Common',$,(${Object.entries(p.props).map(([k, v]) => add(`IFCPROPERTYSINGLEVALUE('${k}',$,${/^Number/.test(k) ? `IFCCOUNTMEASURE(${R(v)})` : `IFCPOSITIVELENGTHMEASURE(${L(v)})`},$)`))}))`)})`);
    return own;
  };
  for (const s of stairs) {
    const own = made(s);
    floors[s.storey ?? 0]!.kids.push(own);
    if (s.parts?.length) add(`IFCRELAGGREGATES(${id()},$,$,$,${own},(${s.parts.map(made)}))`);
  }
  for (const b of blocks) floors[b.storey ?? 0]!.kids.push(made(b));
  for (const f of floors) if (f.kids.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${id()},$,$,$,(${f.kids}),${f.own})`);
  return t.file();
}
