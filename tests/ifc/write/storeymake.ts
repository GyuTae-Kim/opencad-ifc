/**
 * 같은 층 묶기(60차 — storeys.ts) 시험이 함께 쓰는 것: 층·건물·관계를 적은 표에서 IFC를 만들고, 같은 표에서 답(어느 층이 묶이는지, 요소마다의 층과 자리)을 낸다.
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
  /** 층의 배치: 제 높이(기본) / 건물 높이 그대로(높이는 요소의 배치가 싣는다) / 없음 / 벽과 함께 씀 */
  seat?: 'own' | 'flat' | 'none' | 'shared';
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
  /** IFC4의 세트 묶음 하나로 적는다 */
  bundled?: boolean;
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
    for (const f of h.floors) {
      const { said = 0, seat: how = 'own', at = [0, 0], turn = 0, kind = 'ELEMENT', walls = 1, rooms = 0, sets = [] } = f;
      const own = how === 'own' || how === 'shared';
      const here = own ? times(on, rot(turn, [...at, f.z])) : on;
      const p = how === 'none' ? '' : own ? place(under, [...at, f.z], turn) : place(under, [0, 0, 0]);
      const up = own ? 0 : f.z;
      const [id, g] = root('IFCBUILDINGSTOREY', `${q(f.name)},${q(f.note ?? null)},$,${p || '$'},${f.shape ? box() : '$'},$,${kind ? `.${kind}.` : '$'},${said === null ? '$' : L(f.z + said)}`);
      const fact: FloorFact = { guid: g, key: (f.name ?? '').normalize('NFC').trim().toLowerCase(), name: f.name ?? '', z: 0, said: NaN, kind: f.off ? '?' : (kind ?? 'ELEMENT'), house: f.off ? null : h.name === null ? null : h.name.trim().toLowerCase(), shape: !!f.shape, odd: !!f.odd, sets: new Map(sets), texts: [f.note ?? '', said === null ? '' : 'E'], links: [] };
      const inHouse = h.name !== null && !f.off;
      /** 앱이 Elevation을 재는 곳: 배치가 있는 건물의 높이, 아니면 0 */
      const ground = inHouse && !h.bare ? on[11]! : 0;
      const group = inHouse ? h : null;
      heights.push({ fact, group, ground, own: how === 'none' ? null : how === 'flat' ? on[11]! : on[11]! + f.z, said: said === null ? NaN : ground + f.z + said });
      facts.push(fact);
      out.floors.push(fact);
      const has: string[] = [];
      for (let i = 0; i < walls; i++) has.push(put(p || under, here, up, g, '', how === 'own' || how === 'flat'));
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
        const deep: FloorFact = { guid: gp, key: f.inner.toLowerCase(), name: f.inner, z: 0, said: 0, kind: '-', house: null, shape: false, odd: false, sets: new Map(), texts: ['', 'E'], links: [] };
        heights.push({ fact: deep, group, ground, own: on[11]! + f.z + 1500, said: ground + f.z + 1500 });
        out.floors.push(deep);
        link('IFCRELCONTAINEDINSPATIALSTRUCTURE', `(${put(q0, times(here, rot(0, [0, 0, up + 1500])), 0, gp, '')}),${part}`);
        inside.push(part);
      }
      if (inside.length) link('IFCRELAGGREGATES', `${id},(${inside})`);
      for (const [name, mm] of sets) link('IFCRELDEFINESBYPROPERTIES', `(${id}),${spec.bundled && schema !== 'IFC2X3' ? `IFCPROPERTYSETDEFINITIONSET((${pset(name, mm)}))` : pset(name, mm)}`);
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
  for (const { fact, group, own, said } of heights) Object.assign(fact, { said, z: own !== null && (carries.has(group) || Number.isNaN(said)) ? own : said });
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
  /** 내용이 달라 빠지는 세트, 건물 이름이 다른데 묶는 층, 글이 빠지는 층, 층이 남지 않는 건물(더하는 파일마다) */
  drops: number[];
  houses: number[];
  texts: number[];
  empty: number[];
  /** 층의 높이를 처음 연 파일의 좌표로 */
  counts: [number, number][];
}
/** 표에서 바로 낸 답. 모든 짝을 하나하나 견준다 */
export function answer(files: readonly Made[], seats: readonly MergeSeat[]): Answer {
  const a: Answer = { to: new Map(), why: new Map(), left: new Map(), drops: [], houses: [], texts: [], empty: [], counts: [] };
  const lift = (f: FloorFact, dz: number): FloorFact => ({ ...f, z: f.z + dz, said: f.said + dz, sets: new Map(f.sets), links: [...f.links] });
  for (const f of files[0]!.floors) a.left.set(f.guid, lift(f, 0));
  for (const [i, file] of files.slice(1).entries()) {
    const mine = file.floors.map((f) => lift(f, seats[i]!.at[2] * 1000));
    const theirs = [...a.left.values()];
    const fits = (s: FloorFact, b: FloorFact): boolean => s.key === b.key && s.kind === b.kind && !['-', '?'].includes(s.kind) && close(s.z, b.z) && (Number.isNaN(s.said) || Number.isNaN(b.said) || close(s.said, b.said)) && (b.house !== null || s.house === null);
    const alike = (s: FloorFact, b: FloorFact): boolean => fits(s, b) && !!s.house && s.house === b.house;
    const pair = (s: FloorFact, ok: typeof fits): FloorFact | undefined => {
      const to = theirs.filter((b) => ok(s, b));
      return to.length === 1 && mine.filter((x) => ok(x, to[0]!)).length === 1 ? to[0] : undefined;
    };
    const chosen = new Map(mine.filter((s) => s.key).map((s) => [s, pair(s, fits) ?? pair(s, alike)]));
    const taken = new Set([...chosen.values()]);
    const [before, gone] = [a.to.size, new Set<string>()];
    let [drops, houses, texts] = [0, 0, 0];
    for (const s of mine) {
      const same = theirs.filter((b) => b.key === s.key);
      const some = (ok: (b: FloorFact) => boolean): boolean => same.some(ok);
      const to = chosen.get(s);
      const level = (b: FloorFact): boolean => b.kind === s.kind && close(b.z, s.z);
      const said = (b: FloorFact): boolean => level(b) && (Number.isNaN(s.said) || Number.isNaN(b.said) || close(s.said, b.said));
      const why: Why | '' = !s.key ? 'apartBlank' : !same.length ? 'apartNew' : ['-', '?'].includes(s.kind) || !some((b) => b.kind === s.kind) ? 'apartPart' : Number.isNaN(s.z) || same.every((b) => Number.isNaN(b.z)) ? 'apartHigh' : !some(level) ? 'apartLevel' : !some(said) ? 'apartSaid' : !some((b) => fits(s, b)) ? 'apartHouse' : !to ? (some((b) => fits(s, b) && !(s.house && b.house && s.house !== b.house && taken.has(b))) ? 'apartTwice' : 'apartHouse') : s.shape ? 'apartShape' : s.odd ? 'apartLink' : '';
      if (why || !to) {
        a.why.set(s.guid, why || 'apartTwice');
        continue;
      }
      a.to.set(s.guid, to.guid);
      gone.add(s.guid);
      if (s.house && to.house && s.house !== to.house) houses++;
      if (s.texts.some((t, k) => t && t !== to.texts[k])) texts++;
    }
    // 묶은 뒤의 세트와 관계
    for (const s of mine) {
      const to = a.left.get(a.to.get(s.guid) ?? '');
      if (!to) {
        a.left.set(s.guid, s);
        continue;
      }
      for (const [name, mm] of s.sets) {
        const had = to.sets.get(name);
        if (had === undefined) to.sets.set(name, mm);
        else if (had !== mm) drops++;
      }
      to.links.push(...s.links);
    }
    a.drops.push(drops);
    a.houses.push(houses);
    a.texts.push(texts);
    a.empty.push(file.houses.filter((h) => h.floors.length && h.floors.every((g) => gone.has(g))).length);
    a.counts.push([a.to.size - before, mine.length - (a.to.size - before)]);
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
