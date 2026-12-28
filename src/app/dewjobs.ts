/**
 * 결로 보기(113차)의 부위마다의 켜를 밖에서 안으로 놓고 셈한다(순수 — DOM 없음). 밖에 닿는 면과 그 뒤에 쌓인 부재는 열관류율 표(thermjobs.ts)가 잰 것이고, 셈은 dewgauge.ts, 넣은 값은 dewbook.ts, 표와 그림은 dewsheet.ts.
 *
 * - 밖의 공기에 닿는 벽 · 지붕 · 바닥만 본다. 땅과 난방하지 않는 방에 닿는 면, 벽면에 드러난 바닥판의 옆면과 기둥과 보는 켜를 곧게 지나는 셈이 맞지 않아 넣지 않고 그 넓이를 말한다
 * - 창 · 문 · 유리벽은 열관류율을 아는 것만 안쪽 표면을 따로 본다(120차 — dewpanes.ts). 천장에 난 창은 지붕의 표면 열저항을 쓴다
 * - 켜의 안팎: 벽은 형상에서 본 「첫 켜에서 끝 켜로 가는 방향」을 그 면의 안쪽 방향과, 바닥과 지붕은 어느 켜가 위인지를 부위와 견준다. 같은 종류의 벽이라도 거꾸로 그린 것은 다른 부위다.
 *   벽의 끝(켜와 나란한 면)은 그 벽의 부위에 넣는다. 켜를 쌓는 쪽이 파일에 적혀 있지 않으면 앞뒤로 같은 켜가 아닌 한 셈하지 않는다
 * - 셈하지 않는 부위: 켜를 모르는 것, 바람이 지난다고 적힌 공기층(IsVentilated)이 든 것, 샛기둥(부품으로 든 기둥이나 보나 IfcMember)이 든 것. 값이 하나라도 비면 무엇이 비었는지 말한다
 * - 일의 양: 면의 수, 그리고 부위마다 점의 수 × 달
 */
import type { ExpressId } from '../contracts';
import type { CutHost } from './cutjobs';
import { climates, type Climate, type DewSet } from './dewbook';
import { type Face, faceOf, isPane, type PaneKind, paneKinds, type PanePart, panesOf, type PaneWhat } from './dewpanes';
import { momentOf, spotsOf, yearOf, type Moment, type Skin, type Spot, type YearDew } from './dewgauge';
import { fileOf, ownId } from './plancut';
import { plainStuff, solve, type Layer, type Part, type ThermSet } from './thermbook';
import type { ThermFace } from './thermgauge';
import type { ThermsFound } from './thermjobs';
import type { TreeModel } from './tree';
import { uiText } from './screen';

type V3 = [number, number, number];
/** 셈하지 못한 까닭. 이름이 있으면 그 재료들이다 */
export type Lack = 'layers' | 'side' | 'flow' | 'stud' | 'lambda' | 'damp' | 'both' | 'thin' | 'gap' | 'film' | 'air' | 'value';
/** 이 셈이 맞지 않는 것(값을 넣어도 셈하지 않는다) */
export const NEVER: readonly Lack[] = ['layers', 'side', 'flow', 'stud'];
export interface DewPart {
  /** 같은 부위의 열쇠(두 판을 견줄 때도) */
  key: string;
  name: string;
  part: Part;
  /** 밖에서 안으로. 안팎을 모르면 적힌 차례다 */
  layers: Layer[] | null;
  area: number;
  ids: ExpressId[];
  /** 층마다의 면(아홉 수씩). 벽의 삼각형은 밖을 본다 */
  faces: { level: number; P: number[] }[];
  lacks: { why: Lack; names: string[] }[];
  solved?: DewSolved;
}
export interface DewSolved {
  skin: Skin;
  spots: Spot[];
  airs: Climate[];
  /** 때마다(한 때면 하나) */
  moments: Moment[];
  year?: YearDew;
  /** 안쪽 표면이 이슬점에 가장 가까운(또는 가장 많이 넘은) 때 */
  worst: number;
  /** 안쪽 표면에 맺히는 때들과 켜 사이에 맺히는 때들 */
  skinWet: number[];
  innerWet: number[];
}
/** 밖에 닿는 창과 문과 유리벽의 한 번호에서 볼 것 하나(120차) */
export interface DewPane extends Pick<PaneKind, 'part' | 'mark'> {
  what: PaneWhat;
  u?: number;
  area: number;
  ids: ExpressId[];
  levels: number[];
  lacks: DewPart['lacks'];
  face?: Face;
}
export interface DewsFound {
  therms: ThermsFound;
  set: DewSet;
  parts: DewPart[];
  panes: DewPane[];
  lights: PaneKind[];
  monthly: boolean;
  /** 넣지 않은 면의 넓이: 땅과 난방하지 않는 방에 닿는 것, 값을 넣지 않은 창과 문과 유리벽, 드러난 바닥판과 기둥과 보 */
  left: { other: number; open: number; edge: number };
}

/** 앞뒤로 같은 켜인지: 켜를 쌓는 쪽을 몰라도 된다 */
export const even = (l: readonly Layer[]): boolean => l.every((x, i) => ((o) => plainStuff(x.name) === plainStuff(o.name) && Math.abs(x.thick - o.thick) < 1e-6)(l[l.length - 1 - i]!));
/** 면의 안쪽 방향: 벽의 삼각형은 밖을 보고, 지붕은 위가 · 바닥은 아래가 밖이다 */
function inwardOf(part: Part, P: readonly number[]): V3 | null {
  if (part === 'roof') return [0, 0, -1];
  if (part === 'floor') return [0, 0, 1];
  const n: V3 = [0, 0, 0];
  for (let o = 0; o + 8 < P.length; o += 9) {
    const [ux, uy, uz, vx, vy, vz] = [P[o + 3]! - P[o]!, P[o + 4]! - P[o + 1]!, P[o + 5]! - P[o + 2]!, P[o + 6]! - P[o]!, P[o + 7]! - P[o + 1]!, P[o + 8]! - P[o + 2]!];
    (n[0] -= uy * vz - uz * vy), (n[1] -= uz * vx - ux * vz), (n[2] -= ux * vy - uy * vx);
  }
  const l = Math.hypot(...n);
  return l > 0 ? [n[0] / l, n[1] / l, n[2] / l] : null;
}

/** 요소에 부품으로 샛기둥이 들었는지 묻는 것 */
export function studsIn(host: Pick<CutHost, 'tree' | 'over' | 'index'>): (id: ExpressId) => boolean {
  const trees = [host.tree, ...(host.over?.names.length ? host.over.piercing(host.index.shift).map((f) => f.tree as TreeModel) : [])];
  const studs = new Map<ExpressId, boolean>();
  return (id) => {
    const known = studs.get(id);
    if (known !== undefined) return known;
    const t = trees[fileOf(id)];
    const n = t?.nodeOf(ownId(id)) ?? -1;
    const made = n >= 0 && t!.subtreeIds(n).some((k) => k !== ownId(id) && /^Ifc(Member|Column|Beam)/.test(t!.className(t!.nodeOf(k))));
    studs.set(id, made);
    return made;
  };
}

/** 밖에 닿는 창과 문과 유리벽의 한 번호. told는 파일에 적힌 열관류율, flat이면 지붕에 난 것 */
interface Glazed extends Pick<DewPane, 'part' | 'mark' | 'area' | 'ids' | 'levels'> {
  part: PanePart;
  told?: number;
  flat: boolean;
}
/** 부위들을 모은다. 넣은 값은 보지 않는다 */
export function dewParts(host: Pick<CutHost, 'tree' | 'over' | 'index'>, therms: ThermsFound): Pick<DewsFound, 'parts' | 'left'> & { glazed: Glazed[] } {
  const { pieces, holes, glasses, said } = therms.parts;
  const framed = studsIn(host);
  /** 굽은 벽은 방향을 본 자리에서 가장 가까운 바깥 면과 견준 것이 온 벽의 답이다: 1이면 첫 켜가 밖, −1이면 안. 정하지 못하면 0 */
  const bends = new Map<number, number>();
  const bentWay = (x: number): number => {
    const known = bends.get(x);
    if (known !== undefined) return known;
    const { way, spot } = pieces[x]!;
    let [near, sign] = [Infinity, 0];
    for (const { part, P, stack, body } of therms.found.faces) {
      if (part !== 'wall' || !(stack ?? [body]).includes(x)) continue;
      for (let o = 0; o + 8 < P.length; o += 9) {
        const far = Math.hypot(...[0, 1, 2].map((k) => (P[o + k]! + P[o + 3 + k]! + P[o + 6 + k]!) / 3 - spot![k]!));
        const n = far < near ? inwardOf('wall', P.slice(o, o + 9)) : null;
        if (n) (near = far), (sign = ((d) => (Math.abs(d) < 0.5 ? 0 : Math.sign(d)))(n[0] * way![0] + n[1] * way![1] + n[2] * way![2]));
      }
    }
    bends.set(x, sign);
    return sign;
  };
  const left = { other: 0, open: 0, edge: 0 };
  const lights = new Map<string, Glazed>();
  const by = new Map<string, DewPart>();
  const put = (own: DewPart, f: ThermFace): void => {
    own.area += f.area;
    for (const x of f.stack ?? [f.body]) if (x >= 0 && !own.ids.includes(pieces[x]!.id)) own.ids.push(pieces[x]!.id);
    const face = own.faces.find((x) => x.level === f.level) ?? own.faces[own.faces.push({ level: f.level, P: [] }) - 1]!;
    for (const v of f.P) face.P.push(v);
  };
  /** 벽의 끝처럼 켜와 나란한 면: 같은 벽의 다른 면에서 안팎을 안 뒤에 그 부위에 넣는다 */
  const ends: ThermFace[] = [];
  const known = new Map<number, DewPart>();
  for (const f of therms.found.faces) {
    if (f.cold !== 'air') {
      left.other += f.area;
      continue;
    }
    if (isPane(f.part)) {
      const h = f.part === 'glass' ? undefined : holes[f.body]!;
      const [id, flat] = [h ? h.id : glasses[f.body]!.id, !!h && Math.abs(h.dir[2]) > 0.5];
      const told = said.get(id)?.u;
      const [part, mark] = h ? [h.door ? ('door' as const) : ('window' as const), h.mark] : ['glass' as const, uiText('유리벽')];
      const key = [part, mark, told ?? '', flat].join(' ');
      const own = lights.get(key) ?? { part, mark, flat, ...(told === undefined ? {} : { told }), area: 0, ids: [], levels: [] };
      lights.set(key, own);
      own.area += f.area;
      own.ids.push(id);
      if (!own.levels.includes(f.level)) own.levels.push(f.level);
      continue;
    }
    if (f.part === 'edge') {
      left.edge += f.area;
      continue;
    }
    const stack = f.stack ?? [f.body];
    const inward = inwardOf(f.part, f.P);
    const lacks = new Set<Lack>(f.stack ? [] : ['layers']);
    let along = false;
    const layers = stack.flatMap((x): Layer[] => {
      if (x < 0) return [{ name: '', thick: -x, air: true }];
      const { layers: own, way, spot, id } = pieces[x]!;
      if (framed(id)) lacks.add('stud');
      if (!own?.length || own.some((l) => !Number.isFinite(l.thick))) {
        lacks.add('layers');
        return [];
      }
      if (own.some((l) => l.flow)) lacks.add('flow');
      if (own.length < 2 || even(own)) return own;
      const d = spot ? bentWay(x) : way && inward ? way[0] * inward[0] + way[1] * inward[1] + way[2] * inward[2] : 0;
      if (!way || (spot && !d)) lacks.add('side');
      else if (Math.abs(d) < 0.5) along = true;
      return d < 0 ? [...own].reverse() : own;
    });
    if (along) {
      ends.push(f);
      continue;
    }
    const name = stack.map((x) => (x < 0 ? `${uiText('공기층')} ${Math.round(-x * 1000)}` : pieces[x]!.mark)).join(' + ');
    const key = JSON.stringify([f.part, name, [...lacks].sort(), lacks.has('layers') ? null : layers.map((l) => [l.air ? 'air' : l.bare ? 'bare' : plainStuff(l.name), Math.round(l.thick * 1e5)])]);
    let own = by.get(key);
    if (!own) by.set(key, (own = { key, name, part: f.part, layers: lacks.has('layers') ? null : layers, area: 0, ids: [], faces: [], lacks: [...lacks].map((why) => ({ why, names: [] })) }));
    put(own, f);
    if (!known.has(f.body) || known.get(f.body)!.lacks.length) known.set(f.body, own);
  }
  for (const f of ends) ((own) => (own ? put(own, f) : (left.edge += f.area)))(known.get(f.body));
  // 번호가 같은데 켜의 차례가 다른 것(거꾸로 그린 벽)은 넓은 것부터 번호를 붙인다
  const list = [...by.values()].sort((a, b) => b.area - a.area);
  const twins = new Map<string, number>();
  for (const p of list) twins.set(`${p.part} ${p.name}`, (twins.get(`${p.part} ${p.name}`) ?? 0) + 1);
  const nth = new Map<string, number>();
  for (const p of list) {
    const k = `${p.part} ${p.name}`;
    nth.set(k, (nth.get(k) ?? 0) + 1);
    if (twins.get(k)! > 1) p.name = `${p.name} (${nth.get(k)})`;
  }
  return { parts: list, left, glazed: [...lights.values()] };
}

/** 재료의 μ: 넣은 것, 없으면 파일의 것. 마를 때와 습할 때가 1 % 넘게 다르면 고르게 한다 */
export function dampOf(name: string, set: DewSet, damp: ThermsFound['parts']['damp']): number | 'none' | 'both' {
  if (set.mu && Object.hasOwn(set.mu, name)) return set.mu[name]!;
  const { dry, wet } = damp.get(name) ?? {};
  if (dry !== undefined && wet !== undefined && Math.abs(dry - wet) > 0.01 * Math.max(dry, wet)) return 'both';
  return dry ?? wet ?? 'none';
}

/** 부위 하나의 켜들을 열저항과 sd로. 모르는 것이 있으면 그것들 */
export function skinOf(part: Pick<DewPart, 'part' | 'layers'>, set: DewSet, therm: ThermSet, known: ReadonlyMap<string, number>, damp: ThermsFound['parts']['damp']): { skin: Skin; lacks: DewPart['lacks'] } {
  const by = new Map<Lack, Set<string>>();
  const lack = (why: Lack, name = ''): number => ((by.get(why) ?? by.set(why, new Set()).get(why)!).add(name), 0);
  const side = part.part === 'roof' || part.part === 'floor' ? part.part : 'wall';
  const film = (k: 'air' | typeof side): number => therm.film?.[k] ?? lack('film', k);
  const sheets = (part.layers ?? []).flatMap((l) => {
    if (l.air) return l.thick > 0 ? [{ r: therm.gap ?? lack('gap'), sd: set.gap ?? lack('gap') }] : [];
    const name = l.bare ? '' : plainStuff(l.name);
    const own = !l.bare && set.sd && Object.hasOwn(set.sd, name) ? set.sd[name] : undefined;
    const k = l.bare ? undefined : therm.lambda && Object.hasOwn(therm.lambda, name) ? therm.lambda[name] : known.get(name);
    const r = !(l.thick > 0) ? 0 : k === undefined ? lack('lambda', name) : l.thick / k;
    if (own !== undefined) return [{ r, sd: own }];
    // 두께가 없는 막은 μ로 셈할 수 없다
    if (!(l.thick > 0)) return [{ r, sd: lack('thin', name) }];
    const mu = l.bare ? 'none' : dampOf(name, set, damp);
    return [{ r, sd: typeof mu === 'number' ? mu * l.thick : lack(mu === 'both' ? 'both' : 'damp', name) }];
  });
  return { skin: { sheets, rse: film('air'), rsi: film(side) }, lacks: [...by].map(([why, names]) => ({ why, names: [...names] })) };
}

/** 부위 하나를 셈한다 */
export function solveDew(skin: Skin, { list, monthly }: NonNullable<ReturnType<typeof climates>>): DewSolved {
  const spots = spotsOf(skin);
  const year = monthly ? yearOf(skin, spots, list) : undefined;
  const moments: Moment[] = year?.months ?? list.map((a) => momentOf(skin, spots, a));
  const over = (m: Moment): number => m.dew - m.t.at(-1)!;
  const worst = moments.reduce((w, m, i) => (over(m) > over(moments[w]!) ? i : w), 0);
  const inner = (m: Moment, i: number): boolean => (year ? year.months[i]!.gain > 1e-6 : m.rate.some((v) => v > 0));
  return { skin, spots, airs: list, moments, ...(year ? { year } : {}), worst, skinWet: moments.flatMap((m, i) => (m.wet ? [i] : [])), innerWet: moments.flatMap((m, i) => (inner(m, i) ? [i] : [])) };
}

/** 넣은 값으로 셈한다 */
export function dewsOf(host: Pick<CutHost, 'tree' | 'over' | 'index'>, therms: ThermsFound, set: DewSet): DewsFound {
  const { parts, left, glazed } = dewParts(host, therms);
  const air = climates(set);
  const panes = glazed.flatMap(({ told, flat, ...p }): DewPane[] => {
    const list = panesOf(set, p, solve(null, { key: p.mark, part: p.part, cold: 'air' }, therms.set, therms.parts.known, told).u);
    if (!list.length) left.open += p.area;
    const film = therms.set.film?.[flat ? 'roof' : 'wall'];
    return list.map(({ what, u }) => {
      const lacks: DewPart['lacks'] = [...(u === undefined ? [{ why: 'value' as const, names: [] }] : []), ...(film === undefined ? [{ why: 'film' as const, names: [flat ? 'roof' : 'wall'] }] : []), ...(air ? [] : [{ why: 'air' as const, names: [] }])];
      return { ...p, what, ...(u === undefined ? {} : { u }), lacks, ...(lacks.length ? {} : { face: faceOf(air!.list.map((a) => a.ti - (a.ti - a.te) * film! * u!), air!.list.map((a) => a.ti), air!.list.map((a) => a.hi)) }) };
    });
  });
  return {
    therms, set, left, panes, lights: paneKinds(glazed), monthly: air?.monthly ?? false,
    parts: parts.map((p) => {
      if (p.lacks.length) return p;
      const { skin, lacks } = skinOf(p, set, therms.set, therms.parts.known, therms.parts.damp);
      const all = [...lacks, ...(air ? [] : [{ why: 'air' as const, names: [] }])];
      return all.length ? { ...p, lacks: all } : { ...p, solved: solveDew(skin, air!) };
    }),
  };
}

/** 물이 있는 자리: 켜와 켜 사이(at의 앞과 at)거나 켜 at의 속 */
export interface Place {
  at: number;
  inside: boolean;
  value: number;
}
/** 점마다의 값을 자리마다 더한다. 두 끝(표면)은 뺀다 */
export function placesOf(spots: readonly Spot[], values: readonly number[]): Place[] {
  const by = new Map<string, Place>();
  spots.forEach(({ sheet, share }, i) => {
    const v = values[i]!;
    if (!(v > 0) || !i || i === spots.length - 1) return;
    const key = `${sheet} ${share > 0}`;
    (by.get(key) ?? by.set(key, { at: sheet, inside: share > 0, value: 0 }).get(key)!).value += v;
  });
  return [...by.values()].sort((a, b) => a.at - b.at || Number(a.inside) - Number(b.inside));
}
