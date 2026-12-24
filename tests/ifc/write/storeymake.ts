/**
 * 같은 층(60차)과 건물·대지(63차) 묶기(storeys.ts) 시험이 함께 쓰는 것: 층·건물·관계를 적은 표에서 IFC를 만들고, 같은 표에서 답(어느 층이 묶이는지, 요소마다의 층과 자리)을 낸다.
 * 사람이 고른 짝(61차)은 [더하는 파일의 층, 앞 파일의 층]의 GlobalId로 적고, 답도 그것까지 넣어 낸다.
 * 합친 파일은 앱의 파서와 행렬을 쓰지 않는 읽개로 본다. 길이는 mm로 적고 파일마다 단위를 바꾼다
 */
import type { MergeRank, MergeSeat } from '../../../src/contracts';
import { PER } from '../../app/house';
import { plainArgs, plainSaid, type Plain } from './plainstep';

export type V = [number, number, number];
/** 층 하나 */
export interface Floor {
  /** null이면 이름을 적지 않는다 */
  name: string | null;
  /** 건물에서 잰 높이 */
  z: number;
  /** 적힌 높이가 z와 다른 만큼. null이면 Elevation이 없다 */
  said?: number | null;
  /** 층의 배치: 제 높이(기본) / 건물 높이 그대로(높이는 요소의 배치가 싣는다) / 없음 / 벽과 함께 씀 / 제 높이이되 바로 앞 층의 배치에 놓음 */
  seat?: 'own' | 'flat' | 'none' | 'shared' | 'over';
  /** 층 배치의 평면 자리와 돌린 각 */
  at?: [number, number];
  turn?: number;
  kind?: 'ELEMENT' | 'PARTIAL' | null;
  /** 벽의 수, 실의 수(실마다 벽 하나) */
  walls?: number;
  rooms?: number;
  /** 층 안의 층(벽 하나) */
  inner?: string;
  /** 속성 세트: 이름과 길이(mm) */
  sets?: [string, number][];
  note?: string;
  /** 층에 형상이 있다 */
  shape?: boolean;
  /** 옮길 줄 모르는 관계 */
  odd?: boolean;
  /** 아무 데도 이어지지 않은 층 */
  off?: boolean;
  /** 층에 단 재질(두께 mm) */
  stuff?: number;
}
/** 건물과 대지가 함께 갖는 것(63차) */
export interface Hall {
  /** 놓인 자리(mm)와 돌린 각: 처음 연 파일의 모형 좌표로 적으면, 파일의 좌표계와 맞춘 자리(Spec.seat)를 거꾸로 넣어 만든다 */
  spot?: V;
  turn?: number;
  /** 배치가 없다 */
  bare?: boolean;
  kind?: 'ELEMENT' | 'PARTIAL' | 'COMPLEX' | null;
  /** 바로 담긴 벽의 수 */
  walls?: number;
  sets?: [string, number][];
  stuff?: number;
  note?: string;
  /** 적힌 기준 높이(mm)와 주소(빈 글이면 칸이 모두 빈 주소) */
  datum?: number;
  address?: string;
  shape?: boolean;
  odd?: boolean;
  off?: boolean;
  /** 분류가 아닌 관계들(문서·계통·참조)을 단다 */
  tags?: boolean;
}
export interface Land extends Hall {
  name: string | null;
  /** 위도와 경도(초) */
  geo?: [number, number];
}
export interface House extends Hall {
  /** null이면 건물 없이 프로젝트에 바로 붙은 층들 */
  name: string | null;
  z: number;
  floors: Floor[];
  /** 든 대지의 차례(기본 0, null이면 프로젝트에 바로)와, 그 대지의 배치에 놓이는지 */
  land?: number | null;
  over?: boolean;
  /** 앞의 어느 건물 안의 건물인지 */
  inside?: number;
}
export interface Spec {
  /** GlobalId의 앞 글자(0~3) */
  mark: number;
  schema?: 'IFC2X3' | 'IFC4' | 'IFC4X3_ADD2';
  unit?: keyof typeof PER;
  site?: boolean;
  /** 모형 전체의 자리와 돌린 각 */
  move?: V;
  spin?: number;
  /** 형상 문맥의 좌표계 */
  wcs?: V;
  /** 대지들(기본은 「대지」 하나) */
  lands?: Land[];
  /** 겹친 자리(건물·대지의 spot을 적을 때 쓴다) */
  seat?: MergeSeat;
  houses: House[];
  /** 층 여럿을 한 번에 가리키는 관계(분류·모음·세트 하나씩). 세트에는 프로젝트도 넣는다 */
  shared?: boolean;
  /** IFC4의 세트 묶음으로 적는다: 세트마다 하나 / 층의 세트를 모두 한 묶음에 */
  bundled?: boolean | 'whole';
  /** 그 관계들이 건물과 대지도 가리킨다 */
  broad?: boolean;
  /** 건물마다 첫 층과 둘째 층을 서로 잇는 관계 */
  tied?: boolean;
}

/** 재질을 세트와 나란히 적는 이름 */
const STUFF = '재질';
/** 시험의 행렬: 3×4(행 우선) */
type M = readonly number[];
const I: M = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const times = (a: M, b: M): number[] => Array.from({ length: 12 }, (_, i) => [0, 1, 2].reduce((n, k) => n + a[(i >> 2) * 4 + k]! * b[k * 4 + (i % 4)]!, i % 4 === 3 ? a[i]! : 0));
const rot = (deg: number, at: readonly number[]): M => {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  return [c, -s, 0, at[0]!, s, c, 0, at[1]!, 0, 0, 1, at[2] ?? 0];
};
/** 강체 행렬을 거꾸로 */
const undo = (m: M): M => {
  const back = (i: number): number => -(m[i]! * m[3]! + m[4 + i]! * m[7]! + m[8 + i]! * m[11]!);
  return [m[0]!, m[4]!, m[8]!, back(0), m[1]!, m[5]!, m[9]!, back(1), m[2]!, m[6]!, m[10]!, back(2)];
};

/** 만든 층·건물·대지의 기록(높이와 자리는 파일의 모형 좌표 mm) */
export interface FloorFact {
  rank: MergeRank;
  guid: string;
  key: string;
  name: string;
  z: number;
  said: number;
  kind: string;
  /** 든 건물(건물이면 대지)의 이름과 GlobalId */
  house: string | null;
  hall: string;
  /** 바로 위: 프로젝트면 'P', 이어지지 않았으면 빈 글 */
  parent: string;
  /** 건물·대지: 놓인 평면의 자리와 적힌 위도·경도(초) */
  spot?: [number, number];
  geo?: [number, number];
  shape: boolean;
  odd: boolean;
  sets: Map<string, number>;
  texts: string[];
  /** 이 층을 가리키는 관계의 이름들 */
  links: string[];
  /** 층 목록의 높이를 다시 셈할 것: 배치의 높이, 적힌 높이(건물에서), 건물의 높이(배치가 없으면 0에 떠 있다), 바깥 층 */
  own: number;
  rise: number;
  ground: number;
  afloat?: boolean;
  outer?: string;
  /** 한 관계에 묶여 함께 다녀야 하는 세트들, 서로 이어진 층 */
  bound?: string[];
  tied?: string;
  /** 이 층이 된 층들의 견줄 것(사람이 묶은 것까지) */
  faces?: Pick<FloorFact, 'key' | 'kind' | 'z' | 'said' | 'house' | 'hall' | 'spot' | 'geo'>[];
}
export interface WallFact {
  name: string;
  /** 든 곳: 층의 GlobalId, 실이면 실의 이름까지 */
  floor: string;
  room: string;
  at: M;
  /** 그 층만 쓰는 배치에 놓였다 */
  rides: boolean;
}
export interface Made {
  text: string;
  spec: Spec;
  floors: FloorFact[];
  /** 대지와 건물들 */
  halls: FloorFact[];
  walls: WallFact[];
}

export function make(spec: Spec): Made {
  const { mark, schema = 'IFC4', unit = 'mm', site = true, move = [0, 0, 0], spin = 0, wcs = [0, 0, 0] } = spec;
  const lines: string[] = [];
  let [n, serial] = [100, 1];
  const add = (t: string): string => (lines.push(`#${n}=${t};`), `#${n++}`);
  const guid = (): string => `${mark}${String(serial++).padStart(21, '0')}`;
  const real = (v: number): string => (Number.isInteger(v) ? `${v}.` : String(v));
  const L = (v: number): string => real(Number((v / PER[unit]).toPrecision(15)));
  const q = (s: string | null): string => (s === null ? '$' : `'${s.replace(/'/g, "''")}'`);
  const pt = (p: readonly number[]): string => add(`IFCCARTESIANPOINT((${p.map(L)}))`);
  const dir = (p: readonly number[]): string => add(`IFCDIRECTION((${p.map(real)}))`);
  const axis = (at: readonly number[], deg = 0): string => add(`IFCAXIS2PLACEMENT3D(${pt(at)},${deg ? dir([0, 0, 1]) : '$'},${deg ? dir([Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180), 0]) : '$'})`);
  const place = (rel: string, at: readonly number[], deg = 0): string => add(`IFCLOCALPLACEMENT(${rel},${axis(at, deg)})`);
  const root = (cls: string, rest: string): [string, string] => {
    const g = guid();
    return [add(`${cls}('${g}',$,${rest})`), g];
  };
  const link = (cls: string, rest: string, name = '$'): string => root(cls, `${name},$,${rest}`)[0];

  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,${axis(wcs)},$)`);
  const metre = (prefix: string): string => add(`IFCSIUNIT(*,.LENGTHUNIT.,${prefix},.METRE.)`);
  const length = unit === 'ft' || unit === 'in' ? add(`IFCCONVERSIONBASEDUNIT(${add('IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0)')},.LENGTHUNIT.,'${unit === 'in' ? 'INCH' : 'FOOT'}',${add(`IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(${PER[unit] / 1000}),${metre('$')})`)})`) : metre(unit === 'm' ? '$' : unit === 'cm' ? '.CENTI.' : '.MILLI.');
  const [project] = root('IFCPROJECT', `'P',$,$,$,$,(${ctx}),${add(`IFCUNITASSIGNMENT((${length}))`)}`);
  const whole = times(rot(0, wcs), rot(spin, move));
  const base = spin || move.some(Boolean) ? place('$', move, spin) : '$';
  const box = (): string => add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${ctx},'Body','SweptSolid',(${add(`IFCEXTRUDEDAREASOLID(${add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${add(`IFCAXIS2PLACEMENT2D(${pt([0, 0])},$)`)},${L(1000)},${L(200)})`)},${axis([0, 0, 0])},${dir([0, 0, 1])},${L(2700)})`)}))`)}))`);
  const wall = (rel: string, at: V, deg = 0): string => root('IFCWALL', `'w${mark}-${lines.length}',$,$,${place(rel, at, deg)},${box()},$${schema === 'IFC2X3' ? '' : ',$'}`)[0];

  const out: Made = { text: '', spec, floors: [], halls: [], walls: [] };
  const [all, facts]: [string[], FloorFact[]] = [[], []];
  const heights: { fact: FloorFact; group: House | null; ground: number; own: number | null; said: number }[] = [];
  let step = 0;
  /** 배치 rel에 놓인 벽 하나(그 배치의 자리 on) */
  const put = (rel: string, on: M, up: number, floor: string, room: string, rides = false): string => {
    const at: V = [500 + 1700 * ((step * 7) % 11), 300 + 900 * (step % 5), up];
    const deg = step++ % 3 ? 0 : 25;
    const id = wall(rel, at, deg);
    out.walls.push({ name: /'(w[^']*)'/.exec(lines.at(-1)!)![1]!, floor, room, at: times(on, rot(deg, at)), rides });
    return id;
  };
  const pset = (name: string, mm: number): string => root('IFCPROPERTYSET', `'${name}',$,(${add(`IFCPROPERTYSINGLEVALUE('폭',$,IFCLENGTHMEASURE(${L(mm)}),$)`)})`)[0];
  /** 이름을 적은 관계 하나(합친 파일에서 이름으로 찾는다) */
  const tagged = (fact: FloorFact, cls: string, rest: string): void => {
    const name = `r${mark}-${lines.length}`;
    link(cls, rest, `'${name}'`);
    fact.links.push(name);
  };
  const material = (fact: FloorFact, id: string, mm: number): void => {
    link('IFCRELASSOCIATESMATERIAL', `(${id}),${add(`IFCMATERIAL('m${mm}'${schema === 'IFC2X3' ? '' : ',$,$'})`)}`);
    fact.sets.set(STUFF, mm);
  };
  const strange = (id: string): string => link('IFCRELDEFINESBYTYPE', `(${id}),${root('IFCWALLTYPE', "'형식',$,$,$,$,$,$,.NOTDEFINED.")[0]}`);

  /** 만든 대지나 건물: 번호, 배치와 그 자리, 기록 */
  interface Node {
    id: string;
    p: string;
    here: M;
    fact: FloorFact | null;
    /** 위로 올라가도 프로젝트에 닿지 않는다 */
    loose: boolean;
  }
  const top: Node = { id: project, p: base, here: whole, fact: null, loose: false };
  const angles = (sec: number): string => `(${[Math.floor(sec / 3600), Math.floor(sec / 60) % 60, Math.floor(sec) % 60, Math.round((sec % 1) * 1e6)]})`;
  /** 대지나 건물 하나. on은 그것이 놓일 배치, up은 그것이 드는 곳, old는 spot이 없을 때의 자리 */
  const hall = (rank: 'site' | 'building', x: (Land | House) & { name: string | null }, on: Node, up: Node, old: V): Node => {
    const { spot, turn = 0, bare, kind = 'ELEMENT', walls = 0, sets = [], stuff, note, datum, address } = x;
    const local = spot ? times(undo(times(seatOf(spec.seat ?? { c: 1, s: 0, at: [0, 0, 0] }), on.here)), rot(turn, spot)) : rot(0, old);
    const deg = spot ? (Math.atan2(local[4]!, local[0]!) * 180) / Math.PI : 0;
    const [p, here] = bare ? ['', whole] : [place(on.p, [local[3]!, local[7]!, local[11]!], deg), times(on.here, local)];
    const said = (v: number | undefined): string => (v === undefined ? '$' : L(v));
    const geo = 'geo' in x ? x.geo : undefined;
    const where = address === undefined ? '$' : add(`IFCPOSTALADDRESS($,$,$,$,$,$,${address ? q(address) : '$'},$,$,$)`);
    const [id, g] = root(rank === 'site' ? 'IFCSITE' : 'IFCBUILDING', `${q(x.name || null)},${q(note ?? null)},$,${p || '$'},${x.shape ? box() : '$'},$,${kind ? `.${kind}.` : '$'},${rank === 'site' ? `${geo ? geo.map(angles) : '$,$'},${said(datum)},$,${where}` : `${said(datum)},$,${where}`}`);
    const outer = up.fact;
    // 바깥으로 올라가며 처음 만나는 대지
    const land = outer?.rank === 'site' ? outer : outer && { key: outer.house, guid: outer.hall };
    const nested = outer?.rank === rank;
    const loose = !!x.off || up.loose;
    const at = [here[3]!, here[7]!, here[11]!].map((v) => (bare ? NaN : v));
    const fact: FloorFact = { rank, guid: g, key: (x.name ?? '').normalize('NFC').trim().toLowerCase(), name: x.name || '', z: at[2]!, said: datum ?? NaN, kind: nested && !x.off ? '-' : loose ? '?' : (kind ?? 'ELEMENT'), house: x.off || rank === 'site' ? null : (land?.key ?? null), hall: x.off || rank === 'site' ? '' : (land?.guid ?? ''), parent: x.off ? '' : (outer?.guid ?? 'P'), spot: [at[0]!, at[1]!], geo: geo ?? [NaN, NaN], shape: !!x.shape, odd: !!x.odd, sets: new Map(sets), texts: [note ?? '', datum === undefined ? '' : String(datum), ...(geo ?? ['', '']).map(String), address ?? ''], links: [], own: at[2]!, rise: NaN, ground: 0 };
    out.halls.push(fact);
    if (!x.off) link('IFCRELAGGREGATES', `${up.id},(${id})`);
    const has = Array.from({ length: walls }, () => put(p || base, here, 0, g, '', !!p));
    if (has.length) link('IFCRELCONTAINEDINSPATIALSTRUCTURE', `(${has}),${id}`);
    if (spec.bundled === 'whole' && schema !== 'IFC2X3' && sets.length) {
      fact.bound = sets.map(([name]) => name);
      link('IFCRELDEFINESBYPROPERTIES', `(${id}),IFCPROPERTYSETDEFINITIONSET((${sets.map(([name, mm]) => pset(name, mm))}))`);
    } else for (const [name, mm] of sets) link('IFCRELDEFINESBYPROPERTIES', `(${id}),${spec.bundled && schema !== 'IFC2X3' ? `IFCPROPERTYSETDEFINITIONSET((${pset(name, mm)}))` : pset(name, mm)}`);
    if (stuff) material(fact, id, stuff);
    if (x.odd) strange(id);
    if (x.tags) {
      tagged(fact, 'IFCRELASSOCIATESDOCUMENT', `(${id}),${add(`IFCDOCUMENTREFERENCE($,'D-1','도면'${schema === 'IFC2X3' ? '' : ',$,$'})`)}`);
      tagged(fact, 'IFCRELSERVICESBUILDINGS', `${root('IFCSYSTEM', "'계통',$,$")[0]},(${id})`);
      if (has.length) tagged(fact, 'IFCRELREFERENCEDINSPATIALSTRUCTURE', `(${has[0]}),${id}`);
    }
    if (spec.broad) {
      all.push(id);
      facts.push(fact);
    }
    return { id, p, here, fact, loose };
  };
  const lands = (spec.lands ?? (site ? [{ name: '대지' }] : [])).map((x) => hall('site', x, top, top, [0, 0, 0]));
  const blocks: Node[] = [];

  for (const h of spec.houses) {
    const land = lands[h.land === null ? -1 : (h.land ?? 0)] ?? top;
    const outer = h.inside === undefined ? null : blocks[h.inside]!;
    const node = h.name === null ? null : hall('building', h, outer?.p ? outer : h.over && land.p ? land : top, outer ?? land, [0, 0, h.z]);
    blocks.push(node ?? top);
    const house = node && [node.id, node.fact!.guid];
    // 배치가 없는 건물의 층은 모형 전체의 자리에 바로 놓인다
    const [under, on] = node ? [node.p || base, node.here] : [base, times(whole, rot(0, [0, 0, 0]))];
    const mine: string[] = [];
    let last: { p: string; here: M; z: number; id: string; fact: FloorFact } | null = null;
    for (const f of h.floors) {
      const { said = 0, seat: how = 'own', at = [0, 0], turn = 0, kind = 'ELEMENT', walls = 1, rooms = 0, sets = [] } = f;
      const own = how === 'own' || how === 'shared' || how === 'over';
      const below: typeof last = how === 'over' && last?.p ? last : null;
      const here: M = own ? times(below?.here ?? on, rot(turn, [...at, f.z - (below?.z ?? 0)])) : on;
      const p: string = how === 'none' ? '' : own ? place(below?.p ?? under, [...at, f.z - (below?.z ?? 0)], turn) : place(under, [0, 0, 0]);
      const up = own ? 0 : f.z;
      const [id, g] = root('IFCBUILDINGSTOREY', `${q(f.name)},${q(f.note ?? null)},$,${p || '$'},${f.shape ? box() : '$'},$,${kind ? `.${kind}.` : '$'},${said === null ? '$' : L(f.z + said)}`);
      const inHouse = h.name !== null && !f.off;
      const fact: FloorFact = { rank: 'storey', guid: g, key: (f.name ?? '').normalize('NFC').trim().toLowerCase(), name: f.name ?? '', z: 0, said: NaN, kind: f.off || node?.loose ? '?' : (kind ?? 'ELEMENT'), house: inHouse ? h.name!.trim().toLowerCase() : null, hall: inHouse ? house![1]! : '', parent: f.off ? '' : (house?.[1] ?? 'P'), shape: !!f.shape, odd: !!f.odd, sets: new Map(sets), texts: [f.note ?? '', said === null ? '' : 'E'], links: [], own: NaN, rise: NaN, ground: 0 };
      /** 앱이 Elevation을 재는 곳: 배치가 있는 건물의 높이, 아니면 0 */
      const ground = inHouse && !h.bare ? on[11]! : 0;
      const group = inHouse ? h : null;
      heights.push({ fact, group, ground, own: how === 'none' ? null : how === 'flat' ? on[11]! : on[11]! + f.z, said: said === null ? NaN : ground + f.z + said });
      facts.push(fact);
      out.floors.push(fact);
      const has: string[] = [];
      for (let i = 0; i < walls; i++) has.push(put(p || under, here, up, g, '', how !== 'none' && how !== 'shared'));
      if (how === 'shared') {
        // 층의 배치를 함께 쓰는 벽
        const w = root('IFCWALL', `'s${mark}-${lines.length}',$,$,${p},${box()},$${schema === 'IFC2X3' ? '' : ',$'}`)[0];
        out.walls.push({ name: /'(s[^']*)'/.exec(lines.at(-1)!)![1]!, floor: g, room: '', at: here, rides: false });
        has.push(w);
      }
      if (has.length) link('IFCRELCONTAINEDINSPATIALSTRUCTURE', `(${has}),${id}`);
      const inside: string[] = [];
      for (let i = 0; i < rooms; i++) {
        const name = `실 ${mark}-${lines.length}`;
        const corner = place(p || under, [100, 200, up]);
        const [space] = root('IFCSPACE', `'${name}',$,$,${corner},$,$,.ELEMENT.,.INTERNAL.,$`);
        link('IFCRELCONTAINEDINSPATIALSTRUCTURE', `(${put(corner, times(here, rot(0, [100, 200, up])), 0, g, name)}),${space}`);
        inside.push(space);
      }
      if (f.inner) {
        const q0 = place(p || under, [0, 0, up + 1500]);
        const [part, gp] = root('IFCBUILDINGSTOREY', `${q(f.inner)},$,$,${q0},$,$,.PARTIAL.,${L(f.z + 1500)}`);
        const deep: FloorFact = { rank: 'storey', guid: gp, key: f.inner.toLowerCase(), name: f.inner, z: 0, said: 0, kind: '-', house: null, hall: fact.hall, parent: g, shape: false, odd: false, sets: new Map(), texts: ['', 'E'], links: [], own: NaN, rise: NaN, ground: 0, outer: g };
        heights.push({ fact: deep, group, ground, own: on[11]! + f.z + 1500, said: ground + f.z + 1500 });
        out.floors.push(deep);
        link('IFCRELCONTAINEDINSPATIALSTRUCTURE', `(${put(q0, times(here, rot(0, [0, 0, up + 1500])), 0, gp, '')}),${part}`);
        inside.push(part);
      }
      if (inside.length) link('IFCRELAGGREGATES', `${id},(${inside})`);
      if (spec.bundled === 'whole' && schema !== 'IFC2X3' && sets.length) {
        fact.bound = sets.map(([name]) => name);
        link('IFCRELDEFINESBYPROPERTIES', `(${id}),IFCPROPERTYSETDEFINITIONSET((${sets.map(([name, mm]) => pset(name, mm))}))`);
      } else for (const [name, mm] of sets) link('IFCRELDEFINESBYPROPERTIES', `(${id}),${spec.bundled && schema !== 'IFC2X3' ? `IFCPROPERTYSETDEFINITIONSET((${pset(name, mm)}))` : pset(name, mm)}`);
      if (f.odd) strange(id);
      if (f.stuff) material(fact, id, f.stuff);
      // 층 하나를 가리키는 관계들
      const tag = (cls: string, rest: string): void => tagged(fact, cls, rest);
      if (has.length && step % 2) {
        tag('IFCRELREFERENCEDINSPATIALSTRUCTURE', `(${has[0]}),${id}`);
        tag('IFCRELASSIGNSTOPRODUCT', `(${has[0]}),$,${id}`);
      }
      if (step % 3 === 0) tag('IFCRELSERVICESBUILDINGS', `${root('IFCSYSTEM', "'계통',$,$")[0]},(${id})`);
      if (spec.tied && last && h.floors[1] === f) {
        const name = `r${mark}-${lines.length}`;
        link('IFCRELASSIGNSTOPRODUCT', `(${id}),$,${last.id}`, `'${name}'`);
        fact.links.push(name);
        last.fact.links.push(name);
        [fact.tied, last.fact.tied] = [last.fact.guid, g];
      }
      last = { p, here, z: own ? f.z : 0, id, fact };
      if (!f.off) mine.push(id);
      all.push(id);
    }
    if (mine.length) link('IFCRELAGGREGATES', `${house?.[0] ?? project},(${mine})`);
  }
  // 앱의 층 높이: 층 배치가 하나라도 건물 높이와 다르면 배치의 높이, 아니면 건물 + Elevation
  const carries = new Set(heights.filter((h) => h.own !== null && Math.abs(h.own - h.ground) > 1e-3).map((h) => h.group));
  for (const { fact, group, ground, own, said } of heights) Object.assign(fact, { said, z: own !== null && (carries.has(group) || Number.isNaN(said)) ? own : said, own: own ?? NaN, rise: said - ground, ground, afloat: !group || !!group.bare });
  if (spec.shared && all.length) {
    const name = `r${mark}-all`;
    const ref = schema === 'IFC2X3' ? "IFCCLASSIFICATIONREFERENCE($,'A','a',$)" : "IFCCLASSIFICATIONREFERENCE($,'A','a',$,$,$)";
    link('IFCRELASSOCIATESCLASSIFICATION', `(${all}),${add(ref)}`, `'${name}c'`);
    link('IFCRELASSIGNSTOGROUP', `(${all}),$,${root('IFCGROUP', "'모음',$,$")[0]}`, `'${name}g'`);
    link('IFCRELDEFINESBYPROPERTIES', `(${[project, ...all]}),${pset(`함께${mark % 2}`, 700 + mark)}`);
    for (const f of facts) {
      f.links.push(`${name}c`, `${name}g`);
      f.sets.set(`함께${mark % 2}`, 700 + mark);
    }
  }
  out.text = `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('a.ifc','2026-12-23T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('${schema}'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
  return out;
}

// ───────────────────────── 답 ─────────────────────────

/** 맞춘 자리 T(m)를 mm 행렬로 */
export const seatOf = ({ c, s, at }: MergeSeat): M => [c, -s, 0, at[0] * 1000, s, c, 0, at[1] * 1000, 0, 0, 1, at[2] * 1000];
const close = (a: number, b: number): boolean => Math.abs(a - b) <= 5;
export type Why = 'apartNew' | 'apartLevel' | 'apartSaid' | 'apartTwice' | 'apartBlank' | 'apartHigh' | 'apartPart' | 'apartHouse' | 'apartShape' | 'apartLink' | 'apartPick';
export interface Answer {
  /** 더한 층(건물·대지) → 남는 층(GlobalId) */
  to: Map<string, string>;
  why: Map<string, Why>;
  /** 남은 층마다의 세트와 관계 */
  left: Map<string, FloorFact>;
  /** 파일마다: 묶은 층과 따로 둔 층의 수(건물·대지는 halls), 창이 말할 수(내용이 달라 빠지는 세트, 건물 이름이 다른데 묶는 층, 글이 빠지는 층, 층이 남지 않는 건물, 직접 짝지은 층 …. 건물·대지의 것은 앞에 「건물 」을 붙인다) */
  counts: [number, number][];
  halls: [number, number][];
  says: Record<string, number>[];
  /** 사람이 짝지을 수 있는 층: 구조 때문에 못 하는 까닭이나, 고른 층과 묶지 못했는지. 저절로 맞는 짝이 있는 건물·대지에는 「(권함)」을 붙인다 */
  loose: Map<string, string>[];
  /** 합친 파일의 층 목록이 말할 높이(mm) */
  levels: Map<string, number>;
}
/** 층 목록의 높이: 층 배치가 하나라도 건물 높이와 다르면 배치의 높이, 아니면 건물 + Elevation */
const listed = (list: readonly FloorFact[]): Map<string, number> => {
  const carries = new Set(list.filter((f) => Math.abs(f.own - f.ground) > 1e-3).map((f) => f.hall));
  return new Map(list.map((f) => [f.guid, !Number.isNaN(f.own) && (carries.has(f.hall) || Number.isNaN(f.rise)) ? f.own : f.ground + f.rise]));
};
const same = (a: number, b: number): boolean => close(a, b) || (Number.isNaN(a) && Number.isNaN(b));
/** 둘 다 적혔는데 다르지 않은지 */
const agree = (a: number, b: number, slack = 5): boolean => Number.isNaN(a) || Number.isNaN(b) || Math.abs(a - b) <= slack;
type Face = NonNullable<FloorFact['faces']>[number];
/** 표에서 바로 낸 답(README 「합치기」의 차례대로: 대지, 건물, 층). 모든 짝을 하나하나 견준다. picks의 빈 글은 묶지 않기로 고른 것이다 */
export function answer(files: readonly Made[], seats: readonly MergeSeat[], picks: ReadonlyMap<string, string> = new Map(), join: readonly MergeRank[] = ['storey']): Answer {
  const a: Answer = { to: new Map(), why: new Map(), left: new Map(), counts: [], halls: [], says: [], loose: [], levels: new Map() };
  const face = ({ key, kind, z, said, house, hall, spot, geo }: FloorFact): Face => ({ key, kind, z, said, house, hall, spot, geo });
  const lift = (f: FloorFact, seat: MergeSeat): FloorFact => {
    const dz = seat.at[2] * 1000;
    const out: FloorFact = { ...f, z: f.z + dz, own: f.own + dz, sets: new Map(f.sets), links: [...f.links] };
    if (f.rank === 'storey') Object.assign(out, { said: f.said + dz, ground: f.afloat ? 0 : f.ground + dz });
    // 적힌 기준 높이는 해발이라 자리를 옮겨도 그대로다
    else out.spot = [3, 7].map((i) => times(seatOf(seat), rot(0, [...f.spot!, 0]))[i]!) as [number, number];
    return Object.assign(out, { faces: [face(out)] });
  };
  const here: MergeSeat = { c: 1, s: 0, at: [0, 0, 0] };
  for (const f of [...files[0]!.halls, ...files[0]!.floors]) a.left.set(f.guid, lift(f, here));
  /** 지금까지 합친 파일을 다시 열면 층 목록이 말할 높이 */
  const list = (): Map<string, number> => listed([...a.left.values()].filter((s) => s.rank === 'storey'));
  a.levels = list();
  for (const [i, file] of files.slice(1).entries()) {
    const all = [...file.halls, ...file.floors].map((f) => lift(f, seats[i]!));
    const before = [...a.left.values()];
    const says: Record<string, number> = {};
    const joined = new Map<FloorFact, FloorFact>();
    const wish = new Map<FloorFact, FloorFact>();
    const failed = new Set<FloorFact>();
    /** 저절로 맞는 짝이 있는 것(묶지 않기로 골랐어도) */
    const offered = new Set<FloorFact>();
    const firsts = new Map(all.map((s) => [s.guid, { ...s }]));
    const shut = (f: Face): boolean => ['-', '?'].includes(f.kind);
    const stuck = (s: FloorFact): 'inner' | 'loose' | 'shape' | 'link' | null => (s.kind === '-' ? 'inner' : s.kind === '?' ? 'loose' : s.shape ? 'shape' : s.odd ? 'link' : null);

    for (const rank of ['site', 'building', 'storey'] as const) {
      if (!join.includes(rank)) continue;
      const [mine, theirs] = [all.filter((s) => s.rank === rank), before.filter((s) => s.rank === rank)];
      const say = (code: string, n = 1): void => {
        const key = rank === 'storey' ? code : `건물 ${code}`;
        if (n) says[key] = (says[key] ?? 0) + n;
      };
      // 든 건물이 묶였으면 남는 건물의 층이다. 묶지 않기로 고른 건물의 층은 저절로 묶이지 않는다
      const [settled, shunned] = [new Set<string>(), new Set<string>()];
      for (const s of mine) {
        const to = a.to.get(s.hall);
        if (to) {
          Object.assign(s, { hall: to, house: a.left.get(to)!.key });
          s.faces = [face(s)];
        } else if (join.includes(rank === 'storey' ? 'building' : 'site') && picks.get(s.hall) === '') shunned.add(s.guid);
      }
      for (const [s, to] of joined) if (s.rank !== rank) settled.add(to.guid);
      // 이름이 빈 층은 사람이 묶은 것이라도 뒤의 층을 끌어오지 않는다
      const level = (s: Face, b: Face): boolean => !!s.key && s.key === b.key && s.kind === b.kind && !shut(s) && close(s.z, b.z) && (rank === 'storey' || (close(s.spot![0], b.spot![0]) && close(s.spot![1], b.spot![1])));
      const written = (s: Face, b: Face): boolean => agree(s.said, b.said) && (rank === 'storey' || (agree(s.geo![0], b.geo![0], 1) && agree(s.geo![1], b.geo![1], 1)));
      const housed = (s: Face, b: Face): boolean => (settled.has(s.hall) || settled.has(b.hall) ? s.hall === b.hall : b.house !== null || s.house === null);
      const fits = (s: Face, b: Face): boolean => level(s, b) && written(s, b) && housed(s, b);
      const alike = (s: Face, b: Face): boolean => fits(s, b) && !!s.house && s.house === b.house;
      const pair = (s: FloorFact, ok: typeof fits): FloorFact | undefined => {
        const able = (x: FloorFact, b: Face): boolean => !shunned.has(x.guid) && ok(x, b);
        const to = theirs.filter((b) => b.faces!.some((x) => able(s, x)));
        return to.length === 1 && to[0]!.faces!.every((f) => !able(s, f) || mine.filter((x) => able(x, f)).length === 1) ? to[0] : undefined;
      };
      const auto = new Map(mine.filter((s) => s.key).map((s) => [s, pair(s, fits) ?? pair(s, (x, b) => fits(x, b) && settled.has(x.hall)) ?? pair(s, alike)]));
      const taken = new Set([...auto.values()]);

      /** 함께 옮길 수 없는 것이 있으면 묶지 않는다: 한 묶음의 세트가 일부만 겹치거나, 서로 이어진 층이 한 층이 될 때 */
      const tie = (s: FloorFact, to: FloorFact): boolean => {
        const met = (s.bound ?? []).filter((name) => to.sets.has(name)).length;
        if ((met && met < s.bound!.length) || [...joined].some(([x, t]) => t === to && x.guid === s.tied)) return false;
        joined.set(s, to);
        for (const [name, mm] of s.sets) {
          const had = to.sets.get(name);
          if (had === undefined) to.sets.set(name, mm);
          else if (had !== mm) say('groupSet');
        }
        for (const l of s.links) if (!to.links.includes(l)) to.links.push(l);
        return true;
      };
      for (const s of mine) {
        let to = picks.get(s.guid);
        while (to && a.to.has(to)) to = a.to.get(to);
        const at = theirs.find((b) => b.guid === to);
        if (at && !shut(at) && !stuck(s)) wish.set(s, at);
      }
      const able = (s: FloorFact): boolean => !!auto.get(s) && !s.shape && !s.odd;
      const free = (s: FloorFact): void => {
        if (picks.get(s.guid) === '' || tie(s, auto.get(s)!)) offered.add(s);
      };
      for (const s of mine) if (able(s) && !wish.has(s)) free(s);
      for (const s of mine) if (wish.has(s) && !tie(s, wish.get(s)!)) failed.add(s);
      for (const s of mine)
        if (able(s) && wish.has(s)) {
          if (failed.has(s)) free(s);
          else offered.add(s);
        }

      for (const s of mine) {
        const to = joined.get(s);
        if (to) {
          a.to.set(s.guid, to.guid);
          if (wish.get(s) === to) say('groupPick');
          if (!close(s.z, to.z) || (rank !== 'storey' && !(close(s.spot![0], to.spot![0]) && close(s.spot![1], to.spot![1])))) say('groupLevel');
          if (s.house && to.house && s.house !== to.house) say('groupHouse');
          if (s.house !== null && to.house === null) say('groupBare');
          if (s.texts.some((t, k) => t && t !== to.texts[k]) || s.kind !== to.kind || (rank === 'storey' && !written(s, to))) say('groupText');
          continue;
        }
        const near = theirs.filter((b) => b.faces!.some((x) => x.key === s.key));
        const any = (ok: (b: Face) => boolean): boolean => near.some((b) => b.faces!.some((x) => x.key === s.key && ok(x)));
        const mayFit = (b: Face): boolean => fits(s, b) && !shunned.has(s.guid);
        const why: Why = !s.key ? 'apartBlank' : !near.length ? 'apartNew' : shut(s) || !any((b) => b.kind === s.kind) ? 'apartPart' : Number.isNaN(s.z) || !any((b) => !Number.isNaN(b.z)) ? 'apartHigh' : !any((b) => level(s, b)) ? 'apartLevel' : !any((b) => level(s, b) && written(s, b)) ? 'apartSaid' : !any(mayFit) ? 'apartHouse' : !auto.get(s) ? (near.some((b) => b.faces!.some((x) => mayFit(x) && !(s.house && x.house && s.house !== x.house && taken.has(b)))) ? 'apartTwice' : 'apartHouse') : s.shape ? 'apartShape' : s.odd || picks.get(s.guid) !== '' ? 'apartLink' : 'apartPick';
        a.why.set(s.guid, why);
        say(why);
      }
      // 바깥 것이 모두 묶여 빈 건물(대지)
      if (rank !== 'site')
        for (const h of file.halls.filter((x) => x.rank === (rank === 'storey' ? 'building' : 'site') && !a.to.has(x.guid))) {
          const kids = mine.filter((s) => s.parent === h.guid);
          if (kids.length && kids.every((s) => joined.has(s))) say('groupEmpty');
        }
      const got: [number, number] = [mine.filter((s) => joined.has(s)).length, mine.filter((s) => !joined.has(s)).length];
      if (rank === 'storey') a.counts[i] = got;
      else a.halls[i] = [(a.halls[i]?.[0] ?? 0) + got[0], (a.halls[i]?.[1] ?? 0) + got[1]];
    }
    // 뒤에 오는 파일에서는 사람이 묶은 층의 이름과 높이로도 찾는다
    for (const [s, to] of joined) if (wish.get(s) === to) to.faces!.push(...s.faces!);

    /** 겹쳐 본 자리에서 건물의 0 높이. 배치가 없는 건물은 파일과 함께 옮겨졌다 */
    const zero = (house: FloorFact): number => (Number.isNaN(house.own) ? seats[i]!.at[2] * 1000 : house.own);
    let rises = 0;
    for (const s of all) {
      if (joined.has(s)) continue;
      a.left.set(s.guid, s);
      if (s.rank !== 'storey') continue;
      // 층 안의 층은 바깥 층이 묶인 층의 건물로 간다
      const outer = joined.get(all.find((x) => x.guid === s.outer)!);
      const house = a.to.get(firsts.get(s.guid)!.hall);
      if (outer) Object.assign(s, { hall: outer.hall, ground: outer.ground });
      else if (house) Object.assign(s, { hall: house, ground: Number.isNaN(a.left.get(house)!.own) ? 0 : a.left.get(house)!.own });
      if (!house || Number.isNaN(s.rise)) continue;
      // 건물이 묶인 층의 Elevation은 남는 건물에서 다시 잰다
      const rise = zero(firsts.get(firsts.get(s.guid)!.hall)!) + s.rise - s.ground;
      if (Math.abs(rise - s.rise) > 1e-3) {
        s.rise = rise;
        rises++;
      }
    }
    if (rises) says['groupRise'] = rises;
    // 위아래로 옮긴 파일(65차): 배치가 없는 건물은 옮긴 자리를 배치로 받고, 건물이 없는 층은 Elevation을 옮긴 만큼 다시 적는다
    const up = seats[i]!.at[2] * 1000;
    if (Math.abs(up) > 1e-3) {
      const mine = all.filter((s) => s.rank === 'storey' && !joined.has(s));
      const halls = file.halls.filter((h) => h.rank === 'building' && Number.isNaN(h.own) && !a.to.has(h.guid) && mine.some((s) => firsts.get(s.guid)!.hall === h.guid && !Number.isNaN(s.rise)));
      for (const h of halls) {
        const now = a.left.get(h.guid)!;
        Object.assign(now, { own: up, z: up, spot: [seats[i]!.at[0] * 1000, seats[i]!.at[1] * 1000] });
        now.faces = [face(now)];
        for (const s of mine) if (s.hall === h.guid) s.ground = up;
      }
      if (halls.length) says['liftHall'] = halls.length;
      const free = mine.filter((s) => !firsts.get(s.guid)!.hall);
      let n = 0;
      for (const s of free) {
        const rise = s.rise + up - s.ground;
        if (!(Math.abs(rise - s.rise) > 1e-3)) continue;
        s.rise = rise;
        n++;
      }
      if (n) says['liftRise'] = n;
    }
    // 앞에 담은 층은 이 파일을 더하기 전에 다시 연 높이에서, 이 파일의 층은 겹쳐 본 높이에서 달라졌는지. 건물 없이 붙은 층은 파일이 달라도 한데 읽힌다
    const was = a.levels;
    a.levels = list();
    for (const [g, z] of a.levels)
      if (!same(z, firsts.get(g)?.z ?? was.get(g)!)) {
        const code = a.left.get(g)!.hall ? 'groupShift' : 'storey';
        says[code] = (says[code] ?? 0) + 1;
      }
    const hall = (s: FloorFact): boolean => s.rank !== 'storey';
    a.loose.push(new Map(all.filter((s) => join.includes(s.rank) && (hall(s) || !joined.has(s) || failed.has(s) || wish.get(s) === joined.get(s))).map((s) => [s.guid, `${stuck(s) ?? (failed.has(s) ? 'failed' : joined.has(s) ? 'picked' : 'free')}${hall(s) && offered.has(s) ? '(권함)' : ''}`])));
    a.says.push(says);
  }
  return a;
}

// ───────────────────────── 합친 파일 읽기 ─────────────────────────

/** 글 읽개로 본 요소·층·관계. 자리는 mm */
export function read(list: readonly Plain[], unit: keyof typeof PER) {
  const by = new Map(list.map((p) => [p.id, p]));
  const memo = new Map<number, string[]>();
  const args = (id: number): string[] => memo.get(id) ?? (memo.set(id, plainArgs(by.get(id)!)), memo.get(id)!);
  const ref = (t: string | undefined): number => (t?.[0] === '#' ? Number(t.slice(1)) : 0);
  const refs = (t: string): number[] => (t.match(/#\d+/g) ?? []).map((r) => Number(r.slice(1)));
  const nums = (id: number): number[] => args(id)[0]!.slice(1, -1).split(',').map(Number);
  const k = PER[unit];
  const unitV = (v: number[]): number[] => v.map((x) => x / Math.hypot(...v));
  const cross = (a: number[], b: number[]): number[] => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
  const axis = (id: number): M => {
    const [p, zz, xx] = args(id);
    const o = nums(ref(p)).map((v) => v * k);
    const z = ref(zz) ? unitV(nums(ref(zz))) : [0, 0, 1];
    const x0 = ref(xx) ? nums(ref(xx)) : [1, 0, 0];
    const d = x0.reduce((n, v, i) => n + v * z[i]!, 0);
    const x = unitV(x0.map((v, i) => v - d * z[i]!));
    const y = cross(z, x);
    return [x[0]!, y[0]!, z[0]!, o[0]!, x[1]!, y[1]!, z[1]!, o[1]!, x[2]!, y[2]!, z[2]!, o[2]!];
  };
  const world = (id: number): M => (id ? times(world(ref(args(id)[0])), axis(ref(args(id)[1]))) : I);
  const of = (cls: string): Plain[] => list.filter((p) => p.type === cls);
  const guid = (id: number): string => args(id)[0]!.slice(1, -1);
  const name = (id: number): string => (args(id)[2] === '$' ? '' : plainSaid(args(id)[2]!));
  const wcs = axis(ref(args(of('IFCGEOMETRICREPRESENTATIONCONTEXT')[0]!.id)[4]));
  /** 아이 → 부모들 */
  const up = new Map<number, number[]>();
  const tie = (kids: number[], parent: number): void => kids.forEach((c) => up.set(c, [...(up.get(c) ?? []), parent]));
  for (const r of of('IFCRELAGGREGATES')) tie(refs(args(r.id)[5]!), ref(args(r.id)[4]));
  for (const r of of('IFCRELCONTAINEDINSPATIALSTRUCTURE')) tie(refs(args(r.id)[4]!), ref(args(r.id)[5]));
  const places = ['IFCSITE', 'IFCBUILDING', 'IFCBUILDINGSTOREY'].flatMap(of).map((p) => ({ id: p.id, storey: p.type === 'IFCBUILDINGSTOREY', guid: guid(p.id), name: name(p.id), up: up.get(p.id) ?? [], sets: new Map<string, number[]>(), links: [] as string[], rise: p.type === 'IFCBUILDINGSTOREY' && args(p.id)[9] !== '$' ? Number(args(p.id)[9]) * k : NaN }));
  const [floors, halls] = [places.filter((p) => p.storey), places.filter((p) => !p.storey)];
  const floorBy = new Map(places.map((f) => [f.id, f]));
  for (const r of of('IFCRELDEFINESBYPROPERTIES'))
    for (const f of refs(args(r.id)[4]!))
      for (const s of refs(args(r.id)[5]!)) {
        const mm = Number(/IFCLENGTHMEASURE\(([^)]*)\)/.exec(by.get(refs(args(s)[4]!)[0]!)!.text)![1]) * k;
        const sets = floorBy.get(f)?.sets;
        sets?.set(name(s), [...(sets.get(name(s)) ?? []), mm]);
      }
  for (const r of of('IFCRELASSOCIATESMATERIAL')) for (const f of refs(args(r.id)[4]!)) floorBy.get(f)?.sets.set(STUFF, [...(floorBy.get(f)!.sets.get(STUFF) ?? []), Number(plainSaid(args(ref(args(r.id)[5]))[0]!).slice(1))]);
  for (const p of list) if (/^IFCREL/.test(p.type) && /^'r\d-/.test(args(p.id)[2]!)) for (const r of p.refs) floorBy.get(r)?.links.push(name(p.id));
  const walls = of('IFCWALL').map((p) => {
    const parents = up.get(p.id) ?? [];
    const room = by.get(parents[0]!)?.type === 'IFCSPACE' ? parents[0]! : 0;
    const floor = room ? up.get(room)![0]! : parents[0]!;
    return { name: name(p.id), parents: parents.length, room: room ? name(room) : '', floor: guid(floor), at: times(wcs, world(ref(args(p.id)[5]))) };
  });
  /** 바로 위의 GlobalId들(프로젝트는 'P') */
  const parents = (p: { up: number[] }): string[] => p.up.map((id) => (by.get(id)!.type === 'IFCPROJECT' ? 'P' : guid(id)));
  return { floors, halls, walls, parents, seatOf: (g: string): number => ref(args(places.find((p) => p.guid === g)!.id)[5]), parentSeat: (wall: string): number => ref(args(ref(args(list.find((p) => p.type === 'IFCWALL' && name(p.id) === wall)!.id)[5]))[0]), world, wcs };
}
/** 요소의 자리 답: 그 파일의 모형 좌표에 맞춘 자리를 곱한 것 */
export const wantAt = (seat: MergeSeat | null, at: M): M => (seat ? times(seatOf(seat), at) : at);

// ───────────────────────── 무작위 ─────────────────────────

/** 갈래마다 나온 수 */
export type Tally = Record<string, number>;
const NAMES = ['1층', '1층', '2층', '2F', '옥탑'];
const odds = (r: () => number, p: number): boolean => r() < p;

/** 무작위로 지은 파일 표 */
export function deal(mark: number, r: () => number, schema: Spec['schema'], lift: number): Spec {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)]!;
  /** 이상한 층이 적은 파일(묶이는 층이 넉넉히 나오게) */
  const calm = odds(r, 0.6);
  const rare = <T>(usual: T, others: readonly T[], p: number): T => (odds(r, calm ? p / 6 : p) ? pick(others) : usual);
  const wcs: V | undefined = odds(r, 0.2) ? [1000, -500, 250] : undefined;
  const move: V | undefined = odds(r, 0.3) ? pick<V>([[312345678.25, 4123456789.5, 45678.125], [5000, 100, 0]]) : undefined;
  const datum = lift + (wcs?.[2] ?? 0) + (move?.[2] ?? 0);
  const floor = (name: string | null, z: number): Floor => ({
    name: name && pick([name, name, name, ` ${name} `, name.toLowerCase(), name.normalize('NFD')]),
    z: z + pick([0, 0, 0, 2]) + rare(0, [8], 0.2),
    said: rare<number | null>(0, [null, 1000], 0.3),
    seat: rare<Floor['seat']>('own', ['flat', 'none', 'shared'], 0.4),
    ...(odds(r, 0.3) ? { at: [250, -125] as [number, number] } : {}),
    ...(odds(r, 0.2) ? { turn: 90 * r() } : {}),
    kind: rare<Floor['kind']>('ELEMENT', [null, 'PARTIAL'], 0.3),
    walls: Math.floor(r() * 3),
    rooms: odds(r, 0.25) ? 1 : 0,
    ...(odds(r, 0.12) ? { inner: pick(['1층', '중층']) } : {}),
    ...(odds(r, 0.4) ? { sets: [['치수', pick([300, 300, 450])], ...(odds(r, 0.5) ? [[`세트${mark}`, 10] as [string, number]] : [])] as [string, number][] } : {}),
    ...(odds(r, 0.2) ? { note: pick(['설명', '다른 설명']) } : {}),
    ...(odds(r, 0.05) ? { shape: true } : {}),
    ...(odds(r, 0.05) ? { odd: true } : {}),
    ...(odds(r, 0.04) ? { off: true } : {}),
  });
  const flat = odds(r, 0.15);
  const house = (name: string | null): House => {
    const bare = name !== null && odds(r, 0.08);
    // 건물이 없거나 건물에 배치가 없으면 층이 높이를 다 싣는다
    const base = name === null || bare ? -datum : 0;
    const list = odds(r, 0.06) ? [] : NAMES.slice(0, 1 + Math.floor(r() * 5)).map((n, i) => floor(odds(r, 0.05) ? pick([null, ' ']) : n, (i < 2 ? 0 : i * 3000 - 3000) + base));
    // 같은 이름이 둘인 것은 가끔만
    const floors = odds(r, 0.85) ? list.filter((_, i) => i !== 1) : list;
    return { name, z: base ? 0 : rare(0, [500], 0.3) - datum, bare, floors: flat ? floors.map((f) => ({ ...f, seat: 'flat' as const })) : floors };
  };
  const names = pick<(string | null)[]>([['본관'], ['본관'], ['본관'], ['별관'], [''], ['본관', '별관'], [null], ['본관', null], []]);
  return { mark, schema, unit: pick(Object.keys(PER) as (keyof typeof PER)[]), site: odds(r, 0.8), move, ...(odds(r, 0.3) ? { spin: 360 * r() } : {}), wcs, houses: names.map(house), shared: odds(r, 0.25), bundled: odds(r, 0.3) };
}

/** 표에 대지와 건물의 자리와 붙은 것을 더한다(63차). 자리는 처음 연 파일의 모형 좌표로 적어, 단위·좌표계·맞춘 자리가 저마다 달라도 같은 자리가 나온다 */
export function dress(specs: readonly Spec[], seats: readonly MergeSeat[], r: () => number): void {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)]!;
  const spots: V[] = [[0, 0, 0], [12000, -3000, 0], [-40000, 7000, 0]];
  for (const [i, s] of specs.entries()) {
    const calm = odds(r, 0.6);
    const rare = (p: number): boolean => odds(r, calm ? p / 5 : p);
    s.seat = i ? seats[i - 1] : undefined;
    const up = (i ? seats[i - 1]!.at[2] * 1000 : 0) + (s.wcs?.[2] ?? 0) + (s.move?.[2] ?? 0);
    const extra = (at: V): Hall => ({
      spot: [at[0] + pick([0, 0, 0, 2]) + (rare(0.2) ? 9 : 0), at[1], at[2]],
      ...(odds(r, 0.3) ? { turn: 360 * r() } : {}),
      kind: rare(0.3) ? pick([null, 'PARTIAL', 'COMPLEX'] as const) : 'ELEMENT',
      walls: Math.floor(r() * 3),
      ...(odds(r, 0.4) ? { sets: [['치수', pick([300, 300, 450])], [`세트${s.mark}`, 10]] as [string, number][] } : {}),
      ...(odds(r, 0.3) ? { stuff: pick([300, 300, 450]) } : {}),
      ...(odds(r, 0.2) ? { note: pick(['설명', '다른 설명']) } : {}),
      ...(odds(r, 0.3) ? { datum: rare(0.5) ? 36000 : 35200 } : {}),
      ...(odds(r, 0.3) ? { address: pick(['가 1', '가 1', '나 2', '']) } : {}),
      ...(rare(0.15) ? { shape: true } : rare(0.1) ? { bare: true } : {}),
      ...(rare(0.12) ? { odd: true } : {}),
      ...(rare(0.06) ? { off: true } : {}),
      tags: odds(r, 0.4),
    });
    const land = (name: string): Land => ({ name, ...extra(pick(spots.slice(0, 2))), ...(odds(r, 0.4) ? { geo: rare(0.4) ? [135900, 457200] : [135000.5, 457200] } : {}) });
    s.lands = s.site ? (odds(r, 0.2) ? [land('대지'), land(pick(['대지', '부지']))] : [land(pick(['대지', '대지', '대지', '부지', '']))]) : [];
    for (const h of s.houses) {
      const { bare, ...more } = extra([...pick(spots).slice(0, 2), h.z + up] as V);
      if (h.name !== null) Object.assign(h, more, h.bare ? { shape: false } : {}, bare && !h.floors.length ? { bare } : {}, { land: odds(r, 0.12) ? null : Math.floor(r() * s.lands.length), over: odds(r, 0.5) });
    }
    if (s.houses[0]?.name && odds(r, 0.15)) s.houses.push({ ...s.houses[0], ...extra([0, 0, 0]), bare: false, off: false, name: 'A동', kind: 'PARTIAL', inside: 0, floors: s.houses[0].floors.slice(0, 1).map((f) => ({ ...f, name: 'A동 1층' })) });
    s.broad = odds(r, 0.5);
  }
}
