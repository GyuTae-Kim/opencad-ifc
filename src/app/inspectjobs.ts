/**
 * 현장 점검(103차)에서 볼 부재를 모으고, 앞에 적은 표시를 이 판의 부재에 잇는다(순수 — DOM 없음). 표시와 틀은 inspectbook.ts, 표는 inspectsheet.ts, 막대는 inspectbar.ts.
 *
 * - 부재: 골조와 마감과 문과 창. 도면의 번호표(벽 83차 · 기둥과 보 86차 · 바닥 88차 · 창호 80차 · 계단 92차)와 같은 번호다. 부품으로 나뉜 것은 전체 하나로 세고, 같은 자리에 두 번 적은 것은 하나만 센다. 숨기기와 격리와 상관없다. 설비와 가구, 철근과 볼트, 겹친 파일의 부재는 넣지 않는다
 * - 부재의 열쇠는 GlobalId다. 다시 내보내 파일의 번호가 바뀌어도 이어진다. 비었거나 한 파일에서 겹치면 자리(5 cm)까지 붙여 가린다
 * - 바뀐 부재: 적을 때의 꼴(상자 · 겉넓이 · 부피 · 형식 · 재료)과 지금 것을 견준다. 합격한 부재가 바뀌었으면 「다시 볼 것」이다. 앱은 앞의 합격을 지우지 않는다
 * - 결정(2026-12-26): 크기는 2 mm, 자리는 5 mm, 겉넓이는 20 cm²와 만분의 1을 넘게 다르면 바뀐 것으로 본다. 화면의 좌표는 원점에서 100 m쯤 떨어지면 0.01 mm까지, 삼각형으로 나눈 둥근 면은 내보내는 프로그램마다 조금씩 다르다.
 *   적은 부재의 반 넘게(셋 이상) 같은 쪽으로 같은 만큼 옮겨졌으면 모형 전체를 옮긴 것이라 그만큼을 빼고 본다. 모형을 돌린 것은 가리지 않는다: 모두 다시 볼 것이 된다
 * - 구획으로 나눈 부재(104차): 구획이 모두 합격이어야 그 부재가 합격이다. 구획 하나라도 고칠 것이면 고칠 것이고, 온 부재에 고칠 것이라고 적은 것도 그대로 남는다. 바뀐 것은 부재의 꼴로 본다: 앱은 어느 구획이 바뀌었는지 모른다
 * - 일의 양: 부재의 수, 꼴을 잴 때 표시한 부재의 삼각형의 수
 */
import type { ColorByResult, ExpressId, ModelIndexData, WallFact } from '../contracts';
import { BUILD, NONE, SMALL } from './billjobs';
import { finish, measure, trianglesOf } from './clashgeom';
import { floorsBy, type Counted, type CutHost } from './cutjobs';
import { homeOf, isBare, verdictOf, type Face, type Mark, type Marks, type Sig } from './inspectbook';
import type { JoineryFloor } from './joinery';
import { unfinished } from './mend';
import { nearAxes } from './pass';
import type { PartKind } from './planbook';
import type { PlanFound } from './planjobs';
import type { Day } from './plandays';
import { fileOf } from './plancut';

export interface InspectElement {
  id: ExpressId;
  key: string;
  mark: string;
  name: string;
  cls: string;
  kind: PartKind;
  floor: JoineryFloor | null;
  type: string;
  stuff: string;
}
export interface InspectSite {
  elements: InspectElement[];
  byKey: ReadonlyMap<string, InspectElement>;
  floors: readonly JoineryFloor[];
  /** 부재나 그 부품에서 부재로 */
  of(id: ExpressId): InspectElement | undefined;
  /** 화면에 그리는 것들 */
  drawn(e: InspectElement): readonly ExpressId[];
  sig(e: InspectElement): Sig | undefined;
  /** 가까운 축의 이름(없으면 빈 글). 글자인 축이 먼저다: A · 1 */
  spot(e: InspectElement): string;
  /** GlobalId가 비었거나 겹쳐 자리로 가린 부재의 수 */
  shared: number;
}

const KIND: readonly (readonly [RegExp, PartKind])[] = [[/^IfcFooting/, 'footing'], [/^Ifc(Pile|DeepFoundation|CaissonFoundation)/, 'pile'], [/^IfcColumn/, 'column'], [/^IfcBeam/, 'beam'], [/^Ifc(Wall|CurtainWall)/, 'wall'], [/^IfcSlab/, 'slab'], [/^IfcRoof/, 'roof'], [/^Ifc(Stair|Ramp)/, 'stair'], [/^IfcCovering/, 'skin'], [/^Ifc(Door|Window)/, 'opening']];
const layersText = (fact: { layers?: WallFact['layers']; materials: readonly string[] }): string => (fact.layers?.length ? fact.layers.map((l) => `${l.name} ${Number((l.thick * 1e3).toPrecision(5))}`).join(' + ') : [...fact.materials].join(' + '));

/** 점검할 부재들. 그만두었거나 해석이 멈췄으면 null */
export async function inspectSite(host: CutHost, stopped: () => boolean, counted: Counted): Promise<InspectSite | null> {
  const { tree, builder, client, index } = host;
  const walls = await counted.walls(stopped);
  const decks = walls && (await counted.decks(stopped));
  const frames = decks && (await counted.frames(stopped));
  const stairs = frames && (await counted.stairs(stopped));
  const joinery = stairs && (await counted.joinery(stopped));
  if (!joinery || stopped()) return null;
  const stuffs = await client.query<ColorByResult>({ q: 'colorBy', path: { material: 'name' } }).catch(() => null);
  if (!stuffs || stopped()) return null;
  const stuffOf = new Map<ExpressId, string>(stuffs.groups.flatMap((g) => (g.label && g.label !== '\u0000' ? Array.from(g.ids, (id): [number, string] => [id, g.label]) : [])));
  const typeOf = new Map<ExpressId, string>(index.types.flatMap((t) => Array.from(t.instances, (id): [number, string] => [id, t.name])));
  const floorOf = floorsBy(host, undefined);
  const elements: InspectElement[] = [];
  const owner = new Map<ExpressId, InspectElement>();
  const drawn = (id: ExpressId): readonly ExpressId[] => ((n) => (n >= 0 ? tree.subtreeIds(n) : [id]))(tree.nodeOf(id));
  const add = (id: ExpressId, mark: string, kind: PartKind, stuff?: string): void => {
    const n = tree.nodeOf(id);
    if (fileOf(id) || n < 0 || owner.has(id)) return;
    const cls = tree.className(n);
    const e: InspectElement = { id, key: '', mark, name: tree.t.names[n] || '', cls, kind, floor: floorOf(id), type: typeOf.get(id) ?? '', stuff: stuff || stuffOf.get(id) || '' };
    elements.push(e);
    for (const p of drawn(id)) if (!owner.has(p)) owner.set(p, e);
  };
  for (const s of stairs.stairs) add(s.id, s.mark, 'stair');
  for (const k of walls.survey.kinds) for (const w of k.items) add(w.id, k.mark, 'wall', layersText(w.fact));
  for (const k of decks.survey.kinds) for (const d of k.items) add(d.id, k.mark, k.skin ? 'skin' : k.role === 'roof' ? 'roof' : 'slab', layersText(d.fact));
  for (const k of frames.survey.kinds) for (const f of k.items) add(f.id, k.mark, k.beam ? 'beam' : 'column', layersText({ materials: f.fact.materials }));
  for (const [id, { kind }] of joinery.survey.of) add(id, kind.mark, 'opening');
  // 표에 없는 것(기초 · 난간 · 형재): 전체가 먼저다. 표가 두 번 적힌 것으로 본 것은 넣지 않는다
  const twins = new Set<ExpressId>([...walls.survey.gone, ...decks.owner.values(), ...frames.owner.values(), ...joinery.owner.values()]);
  const seen = new Set<ExpressId>();
  for (let n = 0; n < tree.t.ids.length; n++) {
    const id = tree.t.ids[n]!;
    const cls = tree.className(n);
    if (!id || seen.has(id) || owner.has(id) || NONE.test(cls) || !BUILD.test(cls)) continue;
    const parts = drawn(id);
    for (const p of parts) seen.add(p);
    if (twins.has(id) || SMALL.test(cls) || !parts.some((p) => builder.products.get(p)?.meshes.length)) continue;
    add(id, cls, KIND.find(([r]) => r.test(cls))?.[1] ?? 'other');
  }

  const guids = elements.length ? await client.query<string[]>({ q: 'guids', ids: Uint32Array.from(elements, (e) => e.id) }).catch(() => null) : [];
  if (!guids || stopped()) return null;
  const times = new Map<string, number>();
  for (const g of guids) times.set(g, (times.get(g) ?? 0) + 1);
  const meshes = new Map(builder.meshes.map((m) => [m.id, m]));
  const late = unfinished(builder);
  const known = new Map<InspectElement, Sig | undefined>();
  const sig = (e: InspectElement): Sig | undefined => {
    if (known.has(e)) return known.get(e);
    const parts = drawn(e.id);
    const ids = new Set(parts.flatMap((p) => builder.products.get(p)?.meshes ?? []));
    const was = parts.some((p) => late.has(p));
    // 덜 만든 것은 그 사이 바뀌었을 수 있어 지금의 그물에서 찾고, 아직 덜 만들었으면 기억하지 않는다
    const rough = was && ((now) => parts.some((p) => now.has(p)))(unfinished(builder));
    const out = sigIn(e, was ? builder.meshes.filter((m) => ids.has(m.id)) : [...ids].flatMap((m) => meshes.get(m) ?? []), index.shift, rough);
    if (!rough) known.set(e, out);
    return out;
  };
  const byKey = new Map<string, InspectElement>();
  let shared = 0;
  elements.forEach((e, i) => {
    const g = guids[i] ?? '';
    let key = g;
    if (!g || times.get(g)! > 1) {
      shared++;
      const b = sig(e)?.box;
      key = `${g}@${b ? [0, 1, 2].map((k) => (Math.round((b[k]! + b[k + 3]!) * 10) * 5) / 100).join(',') : e.name}`;
      for (let n = 2; byKey.has(key); n++) key = `${key.replace(/#\d+$/, '')}#${n}`;
    }
    e.key = key;
    byKey.set(key, e);
  });
  const axes = (index.grids ?? []).flatMap((g) => g.axes.map(({ tag, points }) => ({ tag, points })));
  return {
    elements, byKey, floors: floorOf.all, shared, sig,
    of: (id) => owner.get(id),
    drawn: (e) => drawn(e.id),
    spot: (e) => {
      const b = axes.length ? sig(e)?.box : undefined;
      if (!b) return '';
      return nearAxes(axes, [0, 1, 2].map((k) => (b[k]! + b[k + 3]!) / 2 - index.shift[k]!)).map((a) => a.tag).sort((p, q) => Number(/^\d/.test(p)) - Number(/^\d/.test(q)) || (p < q ? -1 : 1)).join(' · ');
    },
  };
}
export const faceOf = (e: InspectElement): Face => ({ mark: e.mark, name: e.name, kind: e.kind, floor: e.floor?.name ?? '' });

/** 화면의 형상에서 잰 꼴(모형 좌표). 형상이 없으면 undefined. 구멍이 덜 뚫린 것(rough)은 넓이와 부피를 0으로 적는다: 다 만든 뒤의 것과 견주면 점검한 뒤 모양이 바뀌었다고 한다(132차) */
function sigIn({ type, stuff }: InspectElement, meshes: Parameters<typeof trianglesOf>[0][], shift: ModelIndexData['shift'], rough = false): Sig | undefined {
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  let [area, volume] = [0, 0];
  for (const m of meshes) {
    const P = finish(trianglesOf(m));
    if (!P.length) continue;
    for (let i = 0; i < P.length; i++) ((k) => ((b[k] = Math.min(b[k]!, P[i]!)), (b[k + 3] = Math.max(b[k + 3]!, P[i]!))))(i % 3);
    const got = measure(P);
    area += got.area;
    volume += Math.abs(got.vol);
  }
  const round = (v: number, n: number): number => Number(v.toFixed(n));
  return Number.isFinite(b[0]) ? { box: b.map((v, k) => round(v + shift[k % 3]!, 4)), area: rough ? 0 : round(area, 5), volume: rough ? 0 : round(volume, 6), type, stuff } : undefined;
}

export type Change = { what: 'moved'; by: number } | { what: 'size' | 'shape' | 'type' | 'stuff' };
type V3 = [number, number, number];
const SIZE = 2e-3;
const PLACE = 5e-3;
const wide = (s: Sig): V3 => [0, 1, 2].map((k) => s.box[k + 3]! - s.box[k]!) as V3;
const mid = (s: Sig): V3 => [0, 1, 2].map((k) => (s.box[k]! + s.box[k + 3]!) / 2) as V3;
const sameSize = (a: Sig, b: Sig): boolean => ((p, q) => p.every((v, k) => Math.abs(v - q[k]!) <= SIZE))(wide(a), wide(b));
/** 적을 때와 달라진 것들. whole은 모형 전체가 옮겨진 만큼 */
export function changesIn(was: Sig, now: Sig, whole: Readonly<V3> = [0, 0, 0]): Change[] {
  const out: Change[] = [];
  // 한쪽이라도 덜 만든 것이면(넓이가 0) 꼴과 자리는 견주지 않는다
  if (was.area && now.area) {
    if (!sameSize(was, now)) out.push({ what: 'size' });
    else {
      const [a, b] = [mid(was), mid(now)];
      const by = Math.hypot(...([0, 1, 2].map((k) => b[k]! - a[k]! - whole[k]!) as V3));
      if (by > PLACE) out.push({ what: 'moved', by });
      if (Math.abs(was.area - now.area) > 2e-3 + 1e-4 * was.area || Math.abs(was.volume - now.volume) > 2e-4 + 1e-4 * was.volume) out.push({ what: 'shape' });
    }
  }
  if (was.type !== now.type) out.push({ what: 'type' });
  // 재료를 알 수 없던 것과는 견주지 않는다
  if (was.stuff !== now.stuff && was.stuff && now.stuff) out.push({ what: 'stuff' });
  return out;
}
/** 적은 부재의 반 넘게(셋 이상) 같은 만큼 옮겨졌으면 그만큼 */
export function wholeMove(pairs: readonly (readonly [was: Sig, now: Sig])[]): V3 | null {
  const by = new Map<string, V3[]>();
  let n = 0;
  for (const [a, b] of pairs) {
    if (!sameSize(a, b)) continue;
    n++;
    const d = ((p, q) => [0, 1, 2].map((k) => q[k]! - p[k]!) as V3)(mid(a), mid(b));
    // 칸의 가에 걸린 것이 둘로 갈리지 않게 이웃한 칸에도 넣는다
    const cell = d.map((v) => Math.floor(v / (2 * SIZE)));
    for (const i of [0, 1]) for (const j of [0, 1]) for (const k of [0, 1]) ((key) => by.get(key)?.push(d) ?? by.set(key, [d]))([cell[0]! + i, cell[1]! + j, cell[2]! + k].join());
  }
  const best = [...by.values()].reduce<V3[]>((m, l) => (l.length > m.length ? l : m), []);
  if (best.length < 3 || best.length * 2 <= n) return null;
  const move = [0, 1, 2].map((k) => best.map((d) => d[k]!).sort((a, b) => a - b)[best.length >> 1]!) as V3;
  return Math.hypot(...move) > PLACE ? move : null;
}

/** 아직 · 합격 · 고칠 것 · 다시 볼 것(합격한 뒤에 바뀐 것) */
export const STATES = ['none', 'again', 'fix', 'ok'] as const;
export type State = (typeof STATES)[number];
export interface Standing {
  state: State;
  mark?: Mark;
  changes: Change[];
}
/** 구획 하나의 결과 */
export interface Piece extends Standing {
  mark: Mark;
}
/** 부재의 결과. 구획으로 나눴으면 state는 모두를 아우른 것이고 own은 온 부재에 적은 것이다 */
export interface Whole extends Standing {
  own: Standing;
  pieces: readonly Piece[];
}
/** 여럿을 아우른 결과: 앞의 것이 하나라도 있으면 그것 */
const WORST: readonly State[] = ['fix', 'again', 'none', 'ok'];
/** 표시들을 이 판의 부재에 이은 것 */
export class Stand {
  readonly whole: V3 | null;
  private readonly known = new Map<string, { mark: Mark | undefined; beat: number; got: Whole }>();
  constructor(readonly site: InspectSite, readonly marks: Marks) {
    this.whole = wholeMove([...marks.of.values()].flatMap((m) => {
      const e = m.sig && site.byKey.get(homeOf(m));
      const now = e && site.sig(e);
      return now ? [[m.sig!, now] as const] : [];
    }));
  }
  of(e: InspectElement): Whole {
    const { marks } = this;
    const [mark, beat] = [marks.of.get(e.key), marks.beat(e.key)];
    const old = this.known.get(e.key);
    if (old && old.mark === mark && old.beat === beat) return old.got;
    const own = this.stand(e, mark);
    const pieces = marks.parts(e.key).map((m): Piece => ({ ...this.stand(e, m), mark: m }));
    const states = new Set([...pieces.map((p) => p.state), ...(own.state === 'fix' ? [own.state] : [])]);
    const got: Whole = { ...own, own, pieces, ...(pieces.length ? { state: WORST.find((s) => states.has(s))! } : {}) };
    this.known.set(e.key, { mark, beat, got });
    return got;
  }
  /** 온 부재(key가 없거나 그 부재의 것)나 구획 하나의 결과 */
  at(e: InspectElement, key?: string): Standing {
    const { own, pieces } = this.of(e);
    return pieces.find((p) => p.mark.key === key) ?? own;
  }
  private stand(e: InspectElement, mark: Mark | undefined): Standing {
    const verdict = verdictOf(mark);
    const now = verdict && mark!.sig ? this.site.sig(e) : undefined;
    const changes = now ? changesIn(mark!.sig!, now, this.moved(mark!)) : [];
    return { state: !verdict ? 'none' : verdict === 'fix' ? 'fix' : changes.length ? 'again' : 'ok', ...(mark && !isBare(mark) ? { mark } : {}), changes };
  }
  /** 모형이 옮겨진 뒤에 적은 것은 이미 지금 자리의 것이다 */
  private moved(m: Mark): V3 {
    const { whole } = this;
    if (!whole) return [0, 0, 0];
    const e = this.site.byKey.get(homeOf(m))!;
    const [a, b] = [mid(m.sig!), mid(this.site.sig(e)!)];
    return Math.hypot(...([0, 1, 2].map((k) => b[k]! - a[k]!) as V3)) <= PLACE ? [0, 0, 0] : whole;
  }
  /** 이 판에 없는 부재의 표시들(비운 것은 빼고) */
  gone(): Mark[] {
    return [...this.marks.of.values()].filter((m) => !this.site.byKey.has(homeOf(m)) && !isBare(m));
  }
  count(list: readonly InspectElement[] = this.site.elements): Record<State, number> {
    const out: Record<State, number> = { none: 0, again: 0, fix: 0, ok: 0 };
    for (const e of list) out[this.of(e).state]++;
    return out;
  }
}
/** 더 봐야 하는 것 */
export const isLeft = (s: State): boolean => s === 'none' || s === 'again';

/** 그날까지 세우는 일이 모두 끝나는데 아직 보지 않은 부재들: 일이 여럿이면 마지막 일이 끝나는 날이다. 그날까지 헐린 것은 뺀다 */
export function overdue(plan: PlanFound, stand: Stand, day: Day): { e: InspectElement; end: Day; tasks: string[] }[] {
  const by = new Map<InspectElement, { end: Day; tasks: Set<string>; open: boolean; down: boolean }>();
  const names = new Map<ExpressId, string[]>();
  for (const t of plan.plan.tasks) if (t.job === 'build' && t.end !== undefined) for (const id of plan.of.get(t.id) ?? []) names.get(id)?.push(t.name) ?? names.set(id, [t.name]);
  for (const [id, life] of plan.lives) {
    const e = fileOf(id) ? undefined : stand.site.of(id);
    if (!e || (!life.up && !life.vague)) continue;
    const own = by.get(e) ?? { end: -Infinity, tasks: new Set<string>(), open: false, down: false };
    by.set(e, own);
    if (life.up) own.end = Math.max(own.end, life.up.to);
    // 날을 모르는 일이 섞여 있으면 끝났다고 하지 않는다
    if (life.vague) own.open = true;
    if (life.down && life.down.to <= day && (!life.up || life.down.to >= life.up.to)) own.down = true;
    for (const n of names.get(id) ?? []) own.tasks.add(n);
  }
  return [...by].flatMap(([e, { end, tasks, open, down }]) => (!open && !down && end <= day && isLeft(stand.of(e).state) ? [{ e, end, tasks: [...tasks] }] : [])).sort((a, b) => a.end - b.end);
}
