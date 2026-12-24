/**
 * 같은 층 묶기(60차 — storeys.ts) 시험이 함께 쓰는 것: 층·건물·관계를 적은 표에서 IFC를 만들고, 같은 표에서 답(어느 층이 묶이는지, 요소마다의 층과 자리)을 낸다.
 * 사람이 고른 짝(61차)은 [더하는 파일의 층, 앞 파일의 층]의 GlobalId로 적고, 답도 그것까지 넣어 낸다.
 * 합친 파일은 앱의 파서와 행렬을 쓰지 않는 읽개로 본다. 길이는 mm로 적고 파일마다 단위를 바꾼다
 */
import type { MergeSeat } from '../../../src/contracts';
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
}
export interface House {
  /** null이면 건물 없이 프로젝트에 바로 붙은 층들 */
  name: string | null;
  z: number;
  /** 건물에 배치가 없다 */
  bare?: boolean;
  floors: Floor[];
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
  houses: House[];
  /** 층 여럿을 한 번에 가리키는 관계(분류·모음·세트 하나씩). 세트에는 프로젝트도 넣는다 */
  shared?: boolean;
  /** IFC4의 세트 묶음으로 적는다: 세트마다 하나 / 층의 세트를 모두 한 묶음에 */
  bundled?: boolean | 'whole';
  /** 건물마다 첫 층과 둘째 층을 서로 잇는 관계 */
  tied?: boolean;
}

/** 시험의 행렬: 3×4(행 우선) */
type M = readonly number[];
const I: M = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const times = (a: M, b: M): number[] => Array.from({ length: 12 }, (_, i) => [0, 1, 2].reduce((n, k) => n + a[(i >> 2) * 4 + k]! * b[k * 4 + (i % 4)]!, i % 4 === 3 ? a[i]! : 0));
const rot = (deg: number, at: readonly number[]): M => {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  return [c, -s, 0, at[0]!, s, c, 0, at[1]!, 0, 0, 1, at[2] ?? 0];
};

/** 만든 층의 기록(높이와 자리는 파일의 모형 좌표 mm) */
export interface FloorFact {
  guid: string;
  key: string;
  name: string;
  z: number;
  said: number;
  kind: string;
  house: string | null;
  shape: boolean;
  odd: boolean;
  sets: Map<string, number>;
  texts: string[];
  /** 이 층을 가리키는 관계의 이름들 */
  links: string[];
  /** 층 목록의 높이를 다시 셈할 것: 배치의 높이, 적힌 높이(건물에서), 건물의 높이와 이름표, 바깥 층 */
  own: number;
  rise: number;
  ground: number;
  hall: string;
  outer?: string;
  /** 한 관계에 묶여 함께 다녀야 하는 세트들, 서로 이어진 층 */
  bound?: string[];
  tied?: string;
  /** 이 층이 된 층들의 견줄 것(사람이 묶은 것까지) */
  faces?: Pick<FloorFact, 'key' | 'kind' | 'z' | 'said' | 'house'>[];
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
  walls: WallFact[];
  houses: { guid: string; name: string; floors: string[] }[];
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
  const land = site ? root('IFCSITE', `'대지',$,$,${place(base, [0, 0, 0])},$,$,.ELEMENT.,$,$,$,$,$`)[0] : project;
  if (site) link('IFCRELAGGREGATES', `${project},(${land})`);
  const box = (): string => add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${ctx},'Body','SweptSolid',(${add(`IFCEXTRUDEDAREASOLID(${add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${add(`IFCAXIS2PLACEMENT2D(${pt([0, 0])},$)`)},${L(1000)},${L(200)})`)},${axis([0, 0, 0])},${dir([0, 0, 1])},${L(2700)})`)}))`)}))`);
  const wall = (rel: string, at: V, deg = 0): string => root('IFCWALL', `'w${mark}-${lines.length}',$,$,${place(rel, at, deg)},${box()},$${schema === 'IFC2X3' ? '' : ',$'}`)[0];

  const out: Made = { text: '', spec, floors: [], walls: [], houses: [] };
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

  for (const h of spec.houses) {
    const tall = h.name === null || h.bare ? 0 : h.z;
    const seat = h.name === null ? base : h.bare ? '' : place(base, [0, 0, h.z]);
    const house = h.name === null ? null : root('IFCBUILDING', `${q(h.name || null)},$,$,${seat || '$'},$,$,.ELEMENT.,$,$,$`);
    // 배치가 없는 건물의 층은 모형 전체의 자리에 바로 놓인다
    const [under, on] = [seat || base, times(whole, rot(0, [0, 0, tall]))];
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
      const fact: FloorFact = { guid: g, key: (f.name ?? '').normalize('NFC').trim().toLowerCase(), name: f.name ?? '', z: 0, said: NaN, kind: f.off ? '?' : (kind ?? 'ELEMENT'), house: f.off ? null : h.name === null ? null : h.name.trim().toLowerCase(), shape: !!f.shape, odd: !!f.odd, sets: new Map(sets), texts: [f.note ?? '', said === null ? '' : 'E'], links: [], own: NaN, rise: NaN, ground: 0, hall: '' };
      const inHouse = h.name !== null && !f.off;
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
        const deep: FloorFact = { guid: gp, key: f.inner.toLowerCase(), name: f.inner, z: 0, said: 0, kind: '-', house: null, shape: false, odd: false, sets: new Map(), texts: ['', 'E'], links: [], own: NaN, rise: NaN, ground: 0, hall: '', outer: g };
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
      if (f.odd) link('IFCRELASSOCIATESMATERIAL', `(${id}),${add(`IFCMATERIAL('m'${schema === 'IFC2X3' ? '' : ',$,$'})`)}`);
      // 층 하나를 가리키는 관계들
      const tag = (cls: string, rest: string): void => {
        const name = `r${mark}-${lines.length}`;
        link(cls, rest, `'${name}'`);
        fact.links.push(name);
      };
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
    if (house) {
      link('IFCRELAGGREGATES', `${land},(${house[0]})`);
      if (mine.length) link('IFCRELAGGREGATES', `${house[0]},(${mine})`);
      out.houses.push({ guid: house[1], name: h.name!, floors: facts.slice(-h.floors.length || facts.length).filter((_, i) => !h.floors[i]!.off).map((x) => x.guid) });
    } else if (mine.length) link('IFCRELAGGREGATES', `${project},(${mine})`);
  }
  // 앱의 층 높이: 층 배치가 하나라도 건물 높이와 다르면 배치의 높이, 아니면 건물 + Elevation
  const carries = new Set(heights.filter((h) => h.own !== null && Math.abs(h.own - h.ground) > 1e-3).map((h) => h.group));
  for (const { fact, group, ground, own, said } of heights) Object.assign(fact, { said, z: own !== null && (carries.has(group) || Number.isNaN(said)) ? own : said, own: own ?? NaN, rise: said - ground, ground, hall: group ? `${mark} ${spec.houses.indexOf(group)}${group.bare ? ' 배치 없음' : ''}` : '' });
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
export type Why = 'apartNew' | 'apartLevel' | 'apartSaid' | 'apartTwice' | 'apartBlank' | 'apartHigh' | 'apartPart' | 'apartHouse' | 'apartShape' | 'apartLink';
export interface Answer {
  /** 더한 층 → 남는 층(GlobalId) */
  to: Map<string, string>;
  why: Map<string, Why>;
  /** 남은 층마다의 세트와 관계 */
  left: Map<string, FloorFact>;
  /** 파일마다: 묶은 층과 따로 둔 층의 수, 창이 말할 수(내용이 달라 빠지는 세트, 건물 이름이 다른데 묶는 층, 글이 빠지는 층, 층이 남지 않는 건물, 직접 짝지은 층 …) */
  counts: [number, number][];
  says: Record<string, number>[];
  /** 사람이 짝지을 수 있는 층: 구조 때문에 못 하는 까닭이나, 고른 층과 묶지 못했는지 */
  loose: Map<string, 'inner' | 'loose' | 'shape' | 'link' | 'failed' | 'free' | 'picked'>[];
  /** 합친 파일의 층 목록이 말할 높이(mm) */
  levels: Map<string, number>;
}
/** 층 목록의 높이: 층 배치가 하나라도 건물 높이와 다르면 배치의 높이, 아니면 건물 + Elevation */
const listed = (list: readonly FloorFact[]): Map<string, number> => {
  const carries = new Set(list.filter((f) => Math.abs(f.own - f.ground) > 1e-3).map((f) => f.hall));
  return new Map(list.map((f) => [f.guid, !Number.isNaN(f.own) && (carries.has(f.hall) || Number.isNaN(f.rise)) ? f.own : f.ground + f.rise]));
};
const same = (a: number, b: number): boolean => close(a, b) || (Number.isNaN(a) && Number.isNaN(b));
/** 표에서 바로 낸 답. 모든 짝을 하나하나 견준다 */
export function answer(files: readonly Made[], seats: readonly MergeSeat[], picks: ReadonlyMap<string, string> = new Map()): Answer {
  const a: Answer = { to: new Map(), why: new Map(), left: new Map(), counts: [], says: [], loose: [], levels: new Map() };
  const lift = (f: FloorFact, dz: number): FloorFact => {
    const { key, kind, house } = f;
    const [z, said] = [f.z + dz, f.said + dz];
    // 배치가 없는 건물은 옮겨도 0에 있다
    return { ...f, z, said, own: f.own + dz, ground: f.hall && !f.hall.endsWith('없음') ? f.ground + dz : 0, sets: new Map(f.sets), links: [...f.links], faces: [{ key, kind, z, said, house }] };
  };
  for (const f of files[0]!.floors) a.left.set(f.guid, lift(f, 0));
  for (const [i, file] of files.slice(1).entries()) {
    const mine = file.floors.map((f) => lift(f, seats[i]!.at[2] * 1000));
    const theirs = [...a.left.values()];
    const was = listed([...theirs, ...mine]);
    type Face = NonNullable<FloorFact['faces']>[number];
    const says: Record<string, number> = {};
    const say = (code: string, n = 1): void => void (n && (says[code] = (says[code] ?? 0) + n));
    // 이름이 빈 층은 사람이 묶은 것이라도 뒤의 층을 끌어오지 않는다
    const level = (s: Face, b: Face): boolean => !!s.key && s.key === b.key && s.kind === b.kind && !['-', '?'].includes(s.kind) && close(s.z, b.z);
    const written = (s: Face, b: Face): boolean => Number.isNaN(s.said) || Number.isNaN(b.said) || close(s.said, b.said);
    const fits = (s: Face, b: Face): boolean => level(s, b) && written(s, b) && (b.house !== null || s.house === null);
    const alike = (s: Face, b: Face): boolean => fits(s, b) && !!s.house && s.house === b.house;
    /** 남는 층 b의 견줄 것 가운데 하나라도 맞는지 */
    const some = (s: FloorFact, b: FloorFact, ok: typeof fits): boolean => b.faces!.some((x) => ok(s, x));
    const pair = (s: FloorFact, ok: typeof fits): FloorFact | undefined => {
      const to = theirs.filter((b) => some(s, b, ok));
      return to.length === 1 && to[0]!.faces!.every((f) => !ok(s, f) || mine.filter((x) => ok(x, f)).length === 1) ? to[0] : undefined;
    };
    const auto = new Map(mine.filter((s) => s.key).map((s) => [s, pair(s, fits) ?? pair(s, alike)]));
    const taken = new Set([...auto.values()]);
    const stuck = (s: FloorFact): 'inner' | 'loose' | 'shape' | 'link' | null => (s.kind === '-' ? 'inner' : s.kind === '?' ? 'loose' : s.shape ? 'shape' : s.odd ? 'link' : null);

    const joined = new Map<FloorFact, FloorFact>();
    /** 함께 옮길 수 없는 것이 있으면 묶지 않는다: 한 묶음의 세트가 일부만 겹치거나, 서로 이어진 층이 한 층이 될 때 */
    const join = (s: FloorFact, to: FloorFact): boolean => {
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
    const wish = new Map<FloorFact, FloorFact>();
    for (const s of mine) {
      let to = picks.get(s.guid);
      while (to && a.to.has(to)) to = a.to.get(to);
      const at = theirs.find((b) => b.guid === to);
      if (at && !['-', '?'].includes(at.kind) && !stuck(s)) wish.set(s, at);
    }
    const failed = new Set<FloorFact>();
    const able = (s: FloorFact): boolean => !!auto.get(s) && !s.shape && !s.odd;
    for (const s of mine) if (able(s) && !wish.has(s)) join(s, auto.get(s)!);
    for (const [s, to] of wish) if (!join(s, to)) failed.add(s);
    for (const s of mine) if (able(s) && failed.has(s)) join(s, auto.get(s)!);

    for (const s of mine) {
      const to = joined.get(s);
      if (to) {
        a.to.set(s.guid, to.guid);
        if (wish.get(s) === to) say('groupPick');
        if (!close(s.z, to.z)) say('groupLevel');
        if (s.house && to.house && s.house !== to.house) say('groupHouse');
        if (s.house !== null && to.house === null) say('groupBare');
        if (s.texts.some((t, k) => t && t !== to.texts[k]) || s.kind !== to.kind || !written(s, to)) say('groupText');
        continue;
      }
      const near = theirs.filter((b) => b.faces!.some((x) => x.key === s.key));
      const any = (ok: (b: Face) => boolean): boolean => near.some((b) => b.faces!.some((x) => x.key === s.key && ok(x)));
      const why: Why = !s.key ? 'apartBlank' : !near.length ? 'apartNew' : ['-', '?'].includes(s.kind) || !any((b) => b.kind === s.kind) ? 'apartPart' : Number.isNaN(s.z) || !any((b) => !Number.isNaN(b.z)) ? 'apartHigh' : !any((b) => level(s, b)) ? 'apartLevel' : !any((b) => level(s, b) && written(s, b)) ? 'apartSaid' : !any((b) => fits(s, b)) ? 'apartHouse' : !auto.get(s) ? (near.some((b) => b.faces!.some((x) => fits(s, x) && !(s.house && x.house && s.house !== x.house && taken.has(b)))) ? 'apartTwice' : 'apartHouse') : s.shape ? 'apartShape' : 'apartLink';
      a.why.set(s.guid, why);
      say(why);
      a.left.set(s.guid, s);
    }
    // 뒤에 오는 파일에서는 사람이 묶은 층의 이름과 높이로도 찾는다
    for (const [s, to] of joined) if (wish.get(s) === to) to.faces!.push(...s.faces!);
    say('groupEmpty', file.houses.filter((h) => h.floors.length && h.floors.every((g) => a.to.has(g))).length);
    // 층 안의 층은 바깥 층이 묶인 층의 건물로 간다
    for (const s of mine) {
      const to = joined.get(mine.find((x) => x.guid === s.outer)!);
      if (to && !joined.has(s)) Object.assign(s, { hall: to.hall, ground: to.ground });
    }
    a.levels = listed([...a.left.values()]);
    if (joined.size) say('groupShift', [...a.levels].filter(([g, z]) => !same(z, was.get(g)!)).length);
    a.loose.push(new Map(mine.filter((s) => !joined.has(s) || failed.has(s) || wish.get(s) === joined.get(s)).map((s) => [s.guid, stuck(s) ?? (failed.has(s) ? 'failed' : wish.has(s) ? 'picked' : 'free')])));
    a.says.push(says);
    a.counts.push([joined.size, mine.length - joined.size]);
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
  const contained = of('IFCRELCONTAINEDINSPATIALSTRUCTURE');
  for (const r of contained) tie(refs(args(r.id)[4]!), ref(args(r.id)[5]));
  const floors = of('IFCBUILDINGSTOREY').map((p) => ({ id: p.id, guid: guid(p.id), name: name(p.id), up: up.get(p.id) ?? [], sets: new Map<string, number[]>(), links: [] as string[] }));
  const floorBy = new Map(floors.map((f) => [f.id, f]));
  for (const r of of('IFCRELDEFINESBYPROPERTIES'))
    for (const f of refs(args(r.id)[4]!))
      for (const s of refs(args(r.id)[5]!)) {
        const mm = Number(/IFCLENGTHMEASURE\(([^)]*)\)/.exec(by.get(refs(args(s)[4]!)[0]!)!.text)![1]) * k;
        const sets = floorBy.get(f)?.sets;
        sets?.set(name(s), [...(sets.get(name(s)) ?? []), mm]);
      }
  for (const p of list) if (/^IFCREL/.test(p.type) && /^'r\d-/.test(args(p.id)[2]!)) for (const r of p.refs) floorBy.get(r)?.links.push(name(p.id));
  const walls = of('IFCWALL').map((p) => {
    const parents = up.get(p.id) ?? [];
    const room = by.get(parents[0]!)?.type === 'IFCSPACE' ? parents[0]! : 0;
    const floor = room ? up.get(room)![0]! : parents[0]!;
    return { name: name(p.id), parents: parents.length, room: room ? name(room) : '', floor: guid(floor), at: times(wcs, world(ref(args(p.id)[5]))) };
  });
  return { floors, walls, seatOf: (g: string): number => ref(args(list.find((p) => p.type === 'IFCBUILDINGSTOREY' && guid(p.id) === g)!.id)[5]), parentSeat: (wall: string): number => ref(args(ref(args(list.find((p) => p.type === 'IFCWALL' && name(p.id) === wall)!.id)[5]))[0]), world, wcs };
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
