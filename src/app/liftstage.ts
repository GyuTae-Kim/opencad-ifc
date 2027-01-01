/**
 * 부재를 들 때 무엇이 이미 섰는지와, 그것에 닿지 않고 집어 돌려 내려놓을 수 있는지(128차, 순수 — DOM 없음). 길과 거리는 liftpath.ts · liftswing.ts, 부재와 무게는 liftjobs.ts, 넣은 값은 liftbook.ts.
 *
 * - 차례: 넣은 차례(층 | 이름이나 종류 — 먼저 서는 것부터)나 공정표의 날짜(102차)로 안다. 부재는 처음 맞는 줄에 든다. 어느 줄에도(일에도) 들지 않은 것은 처음부터 서 있는 것으로 보고 수를 말한다
 * - 들 부재보다 먼저 마친 것은 선 것, 나중에 시작하는 것은 아직 없는 것이다. 같은 줄이거나 기간이 겹치면 어느 쪽인지 모르므로 선 것으로 본다. 다만 들 부재의 바로 위에 놓인 것은 나중에 설 수밖에 없어, 내려놓는 길을 막는 것으로 보지 않는다
 * - 크레인이 놓인 높이까지의 것(포장 · 지하)은 바닥으로 보아 붐과 견주지 않는다: 붐의 밑 점은 늘 바닥 가까이 있다
 * - 들 부재와 그것에 든 것, 같은 자리에 두 번 적힌 것은 막는 것이 아니다
 * - 내려놓는 길: 놓을 자리에서 곧게 위로 본 그림자에 이미 선 것이 5 mm 넘게 들면 막힌 것이다. 놓일 높이에서도 겹쳐 그렸거나 맞물린 것은 견주지 않고 그렇다고 말한다(joined)
 * - 들어 올리는 데: 쌓아 두는 곳(점이면 그 점)에서 여유 안에, 크레인이 놓인 높이보다 여유만큼 넘게 올라온 것이 이미 서 있으면 막힌 것이다. 그보다 낮은 것은 바닥으로 본다
 * - 이미 선 것은 모형에 있는 것뿐이다: 비계, 가설물, 전선, 이웃 건물, 대지의 형상(IfcSite)은 보지 않는다
 */
import type { ExpressId } from '../contracts';
import { bodyAt } from './areajobs';
import { plain, wordsOf } from './checkbook';
import type { Counted, CutHost } from './cutjobs';
import { soup } from './ductgauge';
import type { LiftSet, RateChart } from './liftbook';
import { type LiftPost, type LiftTry, type LiftYard, type P2, ratedAt, type V3 } from './liftgauge';
import type { LiftPiece, LiftSite } from './liftjobs';
import { type BoomSize, type Burden, spotAround, spotOf, type Swing, swingOf } from './liftpath';
import { type Crowd, crowdOf, type Stood } from './liftswing';
import { areaOf, lengthOf, outlineOf, type Segs, segsOf, shadowIn } from './planarea';
import { type CutElement, type Paced, toEnd } from './plancut';

/** 서는 때: 차례의 번호나 날. 철거하는 것은 없어지는 때까지 */
export interface Stage {
  from: number;
  to: number;
  gone?: number;
}
const BEFORE: Stage = { from: -Infinity, to: -Infinity };
/** 이미 섰는지: 선 것 · 어느 쪽인지 모르는 것 · 아직 없거나 이미 없어진 것 */
export type Stands = 'up' | 'same' | 'no';
export const standsFor = (piece: Stage, x: Stage): Stands => ((x.gone ?? Infinity) < piece.from || x.from > piece.to ? 'no' : x.to < piece.from ? 'up' : 'same');

export interface Stages {
  at: ReadonlyMap<ExpressId, Stage>;
  /** 차례에 들지 않아 처음부터 선 것으로 본 것의 수 */
  loose: number;
  /** 맞는 것이 없는 줄들 */
  idle: string[];
  /** 공정표에 날짜가 있는 일이 없다 */
  bare?: true;
}
/** 차례를 읽는다. 그만두었거나 해석이 멈췄으면 null */
export async function stagesOf(host: CutHost, site: LiftSite, set: LiftSet, fits: (words: readonly string[], own: string, cls: string) => boolean, stopped: () => boolean, counted: Counted): Promise<Stages | null> {
  const at = new Map<ExpressId, Stage>();
  const idle: string[] = [];
  if (!set.order?.length) {
    const plan = await (await import('./plandlg')).planNow(host, counted, stopped);
    if (!plan || stopped()) return null;
    // 묶음에 이은 일은 그 아래의 것도. 저마다 이은 것이 있으면 그것이다
    for (const own of [false, true]) for (const [id, { up, down, vague }] of plan.lives) {
      if (!up && !vague && !down) continue;
      const stage: Stage = { ...(up ?? (vague ? { from: -Infinity, to: Infinity } : BEFORE)), ...(down && down.to >= (up?.to ?? -Infinity) ? { gone: down.to } : {}) };
      for (const x of own ? [id] : site.kin(id)) if (site.boxes.has(x)) at.set(x, stage);
    }
    return { at, loose: [...site.boxes.keys()].filter((id) => !at.has(id)).length, idle, ...(plan.range ? {} : { bare: true as const }) };
  }
  const rows = set.order.map((r) => ({ text: r.what === '*' ? r.floor : `${r.floor} | ${r.what}`, floors: wordsOf(r.floor), whats: r.what.trim() === '*' ? ['*'] : wordsOf(r.what), any: r.floor.trim() === '*', used: false }));
  const groups = rows.some((r) => r.whats[0] !== '*') ? await groupsIn(host, site) : new Map<ExpressId, string>();
  if (stopped()) return null;
  const text = new Map<ExpressId, string>();
  for (const u of [...site.units.whole, ...site.units.apart]) for (const id of u.leaves) text.set(id, [text.get(id) ?? '', u.words].join(' '));
  for (const id of site.boxes.keys()) {
    const floor = plain(site.floorOf(id)?.name ?? '');
    const own = plain([text.get(id) ?? '', site.nameOf(id), ...(site.facts.get(id)?.words ?? []), groups.get(id) ?? ''].join(' '));
    const k = rows.findIndex((r) => (r.any || r.floors.some((w) => floor.includes(w))) && fits(r.whats, own, site.classOf(id)));
    if (k < 0) continue;
    rows[k]!.used = true;
    at.set(id, { from: k, to: k });
  }
  return { at, loose: site.boxes.size - at.size, idle: rows.filter((r) => !r.used).map((r) => r.text) };
}
/** 구역(IfcZone · IfcGroup)의 이름. 처음 연 파일의 것이다 */
async function groupsIn(host: CutHost, site: LiftSite): Promise<Map<ExpressId, string>> {
  const out = new Map<ExpressId, string>();
  for (const { id } of await host.client.query<{ id: ExpressId }[]>({ q: 'groups' }).catch((): { id: ExpressId }[] => [])) {
    const name = (await host.client.query<{ name?: string }>({ q: 'element', id }).catch(() => null))?.name ?? '';
    if (name) for (const m of await host.client.query<ExpressId[]>({ q: 'members', id }).catch((): ExpressId[] => [])) for (const x of site.kin(m)) out.set(x, `${out.get(x) ?? ''} ${name}`);
  }
  return out;
}

/** 평면 한쪽(값이 0 이상)만 남긴 세모들 */
function clipped(P: Float64Array, side: (x: number, y: number, z: number) => number): number[] {
  const out: number[] = [];
  for (let o = 0; o + 8 < P.length; o += 9) {
    const at = [0, 3, 6].map((i) => [P[o + i]!, P[o + i + 1]!, P[o + i + 2]!] as const);
    const s = at.map(([x, y, z]) => side(x, y, z));
    const ring: (readonly number[])[] = [];
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      const [p, q, a, b] = [at[i]!, at[j]!, s[i]!, s[j]!];
      if (a >= 0) ring.push(p);
      if (a >= 0 !== b >= 0) ((k) => ring.push([0, 1, 2].map((n) => p[n]! + (q[n]! - p[n]!) * k)))(a / (a - b));
    }
    for (let i = 1; i + 1 < ring.length; i++) for (const p of [ring[0]!, ring[i]!, ring[i + 1]!]) for (const v of p) out.push(v);
  }
  return out;
}
/** 높이 z0에서 z1까지의 부분을 위에서 본 그림자 */
function shade(P: Float64Array, z0: number, z1 = Infinity): Segs {
  const low = clipped(P, (_, __, z) => z - z0);
  const cut = z1 < Infinity ? clipped(Float64Array.from(low), (_, __, z) => z1 - z) : low;
  return shadowIn(cut, Array.from({ length: cut.length / 3 }, (_, i) => 3 * i));
}
/** 높이 z에서 자른 면: 위아래로 지나가는 기둥은 그 높이에 옆면뿐이라 그림자가 없다 */
function section(el: CutElement | undefined, z: number): Segs {
  const out: Segs = [];
  for (const region of el ? bodyAt(el, z).regions : []) region.forEach((ring, k) => {
    const own = segsOf(ring);
    if (areaOf(own) > 0 === !k) for (const v of own) out.push(v);
    else for (let i = 0; i + 3 < own.length; i += 4) out.push(own[i + 2]!, own[i + 3]!, own[i]!, own[i + 1]!);
  });
  return out;
}
/** 이보다 얕게 든 것은 맞닿은 것이다(m) */
const TOUCH = 5e-3;
/** 크레인이 놓인 높이보다 이만큼까지 높은 것은 바닥이다(liftplace.ts와 같다) */
export const FLOOR = 0.05;
/** 높이에서 맞닿은 것으로 보는 차이 */
const SEAT = 0.02;
/** 두 그림자가 겹친 데의 폭이 TOUCH를 넘는지. 셈하지 못하면 겹친 것으로 본다 */
function* meets(a: Segs, b: Segs): Paced<boolean> {
  if (!a.length || !b.length) return false;
  const both = yield* outlineOf([a, b], (has) => has(0) && has(1));
  return !both || (both.length > 0 && (2 * areaOf(both)) / lengthOf(both) > TOUCH);
}
const near = (a: ArrayLike<number>, b: ArrayLike<number>, by: number): boolean => a[0]! < b[3]! - by && b[0]! < a[3]! - by && a[1]! < b[4]! - by && b[1]! < a[4]! - by;

/** 들 부재의 꼴: 무게 중심에서 가장 먼 데 · 가장 좁은 쪽의 반 · 어느 쪽으로 얼마나 나왔는지 */
export interface Girth {
  wide: number;
  slim: number;
  toward: (x: number, y: number) => number;
}
export function girthOf(parts: readonly Float64Array[], [cx, cy]: P2): Girth {
  const pts: P2[] = [];
  let wide = 0;
  for (const P of parts) for (let o = 0; o + 2 < P.length; o += 3) {
    const [x, y] = [P[o]! - cx, P[o + 1]! - cy];
    wide = Math.max(wide, Math.hypot(x, y));
    pts.push([x, y]);
  }
  // 감싼 볼록한 고리: 가장 좁은 쪽은 그 변 가운데 하나를 향한다
  const turn = (o: P2, a: P2, b: P2): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const sorted = [...pts].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const half = (l: readonly P2[]): P2[] => l.reduce<P2[]>((out, p) => {
    while (out.length > 1 && turn(out.at(-2)!, out.at(-1)!, p) <= 1e-12) out.pop();
    out.push(p);
    return out;
  }, []).slice(0, -1);
  const ring = [...half(sorted), ...half([...sorted].reverse())];
  const slim = ring.length < 3 ? 0 : ring.reduce((m, p, i) => ((q) => ((l) => (l > 1e-9 ? Math.min(m, Math.max(0, (p[0] * q[1] - p[1] * q[0]) / l)) : m))(Math.hypot(q[0] - p[0], q[1] - p[1])))(ring[(i + 1) % ring.length]!), wide);
  return { wide, slim, toward: (x, y) => ring.reduce((m, p) => Math.max(m, p[0] * x + p[1] * y), 0) };
}

/** 길을 본 것에 더하는 것: 놓을 자리의 위나 들어 올리는 데에 이미 선 것 */
export type BlockWhy = 'above' | 'yard';
export interface Look extends Swing {
  block?: { why: BlockWhy; who: ExpressId };
}
/** 들 것 하나에 한 번만 셈하는 것 */
interface Held {
  girth: Girth;
  key: string;
  above?: ExpressId;
  joined: ExpressId[];
  /** 들 것에 든 것들 */
  own: ReadonlySet<ExpressId>;
}
/** 붐과 이미 선 것을 보는 책상: 넣은 값마다 하나를 두고, 부재와 크레인마다 물어본다 */
export class SwingDesk {
  private readonly byKey = new Map<string, Stood[]>();
  private readonly crowds = new Map<string, Crowd>();
  private readonly held = new Map<ExpressId, Held>();
  private readonly yards = new Map<string, ExpressId[]>();
  private readonly solid = new Map<ExpressId, CutElement>();
  readonly booms: ReadonlyMap<string, BoomSize>;
  constructor(private readonly site: LiftSite, private readonly set: LiftSet, readonly stages: Stages, private readonly gone: ReadonlySet<ExpressId>) {
    this.booms = new Map((set.booms ?? []).map((b) => [plain(b.name), b]));
    for (const e of site.elements) if (site.boxes.has(e.id)) this.solid.set(e.id, e);
  }
  tris(id: ExpressId): Float64Array {
    const { tris } = this.site;
    return tris.get(id) ?? tris.set(id, ((e) => (e ? (({ P, T }) => Float64Array.from({ length: T.length * 3 }, (_, i) => P[T[(i / 3) | 0]! + (i % 3)]!))(soup(e)) : new Float64Array()))(this.solid.get(id))).get(id)!;
  }
  /** 들 것이 서는 때 */
  stage(piece: LiftPiece): Stage {
    const all = this.leaves(piece).flatMap((id) => ((s) => (s ? [s] : []))(this.stages.at.get(id)));
    return all.length ? { from: all.reduce((m, s) => Math.min(m, s.from), Infinity), to: all.reduce((m, s) => Math.max(m, s.to), -Infinity) } : { from: -Infinity, to: Infinity };
  }
  /** 차례를 모르는 들 것인지 */
  loose(piece: LiftPiece): boolean {
    return !this.leaves(piece).some((id) => this.stages.at.has(id));
  }
  private readonly own = new Map<ExpressId, ExpressId[]>();
  private leaves(piece: LiftPiece): ExpressId[] {
    return this.own.get(piece.id) ?? this.own.set(piece.id, this.site.kin(piece.id).filter((id) => this.site.boxes.has(id))).get(piece.id)!;
  }
  /** 그때 선 것들(들 것 스스로는 뺀다) */
  standing(piece: LiftPiece): Stood[] {
    const s = this.stage(piece);
    const key = `${s.from} ${s.to}`;
    const all = this.byKey.get(key) ?? this.byKey.set(key, [...this.site.boxes].flatMap(([id, box]): Stood[] => (this.gone.has(id) || standsFor(s, this.stages.at.get(id) ?? BEFORE) === 'no' ? [] : [{ id, box, tris: () => this.tris(id) }]))).get(key)!;
    const own = new Set(this.leaves(piece));
    return all.filter((x) => !own.has(x.id));
  }
  /** 그 자리의 크레인에서 본 것들 */
  private crowd(key: string, axis: P2, z: number): Crowd {
    const at = `${key} ${axis.join(' ')} ${z}`;
    // 놓을 자리를 찾는 동안은 크레인의 자리가 많다
    if (this.crowds.size > 32) this.crowds.clear();
    // 크레인이 놓인 높이까지의 것은 크레인이 딛고 선 바닥이다
    return this.crowds.get(at) ?? this.crowds.set(at, crowdOf(this.byKey.get(key)!.filter((s) => s.box[5]! > z + FLOOR), axis)).get(at)!;
  }
  hold(piece: LiftPiece): Held {
    const was = this.held.get(piece.id);
    if (was) return was;
    const stage = this.stage(piece);
    const all = this.standing(piece);
    const ids = this.leaves(piece);
    const parts = ids.map((id) => this.tris(id));
    const box = ids.map((id) => this.site.boxes.get(id)!).reduce<number[]>((m, b) => m.map((v, k) => (k < 3 ? Math.min : Math.max)(v, b[k]!)), [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
    const mine = parts.flatMap((P) => shade(P, -Infinity));
    const held: Held = { girth: girthOf(parts, [piece.cg[0], piece.cg[1]]), key: `${stage.from} ${stage.to}`, joined: [], own: new Set(ids) };
    for (const x of all) {
      if (x.box[5]! <= piece.low + SEAT || !near(box, x.box, TOUCH)) continue;
      const P = x.tris();
      if (!toEnd(meets(mine, shade(P, piece.low + SEAT)))) continue;
      // 놓일 높이에서 이미 겹친 것은 맞물리거나 겹쳐 그린 것이다
      if (x.box[2]! < piece.top - SEAT && (toEnd(meets(mine, shade(P, piece.low + SEAT, piece.top - SEAT))) || toEnd(meets(mine, section(this.solid.get(x.id), (piece.low + piece.top) / 2))))) held.joined.push(x.id);
      else if (held.above === undefined && standsFor(stage, this.stages.at.get(x.id) ?? BEFORE) === 'up') held.above = x.id;
    }
    this.held.set(piece.id, held);
    return held;
  }
  /** 들어 올리는 데에 이미 선 것 */
  private inYard(piece: LiftPiece, key: string, yard: LiftYard, z: number): ExpressId | undefined {
    const at = `${key} ${yard.name} ${z}`;
    if (!this.yards.has(at)) {
      const room = this.set.room!;
      const b = [yard.box[0] - room, yard.box[1] - room, -Infinity, yard.box[2] + room, yard.box[3] + room, Infinity];
      const inside = (P: Float64Array): number[] => ([[0, 1], [1, 1], [0, -1], [1, -1]] as const).reduce<number[]>((Q, [k, way]) => clipped(Float64Array.from(Q), (x, y) => way * ([x, y][k]! - b[way > 0 ? k : k + 3]!)), [...P]);
      this.yards.set(at, this.byKey.get(key)!.filter((x) => x.box[5]! > z + room && near(b, x.box, -1e-9) && inside(x.tris()).some((v, i) => i % 3 === 2 && v > z + room)).map((x) => x.id));
    }
    return this.yards.get(at)!.find((id) => !this.leaves(piece).includes(id));
  }
  /** 그 크레인과 표와 쌓아 두는 곳으로 들 수 있다고 한 것을, 길까지 본다. 그 표의 붐을 넣지 않았으면 그대로 */
  look(piece: LiftPiece, post: LiftPost, chart: RateChart, yard: LiftYard | null, was: LiftTry, load: number): LiftTry {
    const boom = this.booms.get(plain(chart.name));
    if (!boom) return was;
    const { set } = this;
    const held = this.hold(piece);
    const [dx, dy] = [post.at[0] - piece.cg[0], post.at[1] - piece.cg[1]];
    const far = Math.hypot(dx, dy) || 1;
    const burden: Burden = { wide: held.girth.wide + piece.slack, slim: held.girth.slim, inward: held.girth.toward(dx / far, dy / far), tall: piece.top - piece.low, low: piece.low };
    const most = Math.max(was.put, was.pick ?? 0);
    const swing = swingOf({
      boom, z: post.z, pick: yard && spotOf(post.at, yard.box), put: spotAround(post.at, [piece.cg[0], piece.cg[1]], piece.slack), load: burden,
      rule: { room: set.room!, clear: set.clear, sling: set.sling }, crowd: this.crowd(held.key, post.at, post.z), skip: held.own, stops: chart.rows.map((r) => r.r).filter((r) => r < most),
      highAt: (r0, r1) => ((g) => (g.why || g.kg * (1 + 1e-9) < load ? null : (g.high ?? Infinity)))(ratedAt(chart, r0, r1)),
    });
    const stuck = held.above ?? (yard ? this.inYard(piece, held.key, yard, post.z) : undefined);
    const look: Look = { ...swing, ...(stuck === undefined ? {} : { ok: false, block: { why: held.above === undefined ? 'yard' : 'above', who: stuck } }) };
    return { ...was, look, state: look.ok ? was.state : 'hit' };
  }
  /** 붐의 두 끝(장면) */
  ends(post: LiftPost, chart: string, { th, r }: { th: number; r: number }): [V3, V3] | null {
    const b = this.booms.get(plain(chart));
    if (!b) return null;
    const at = (x: number, z: number): V3 => [post.at[0] + Math.cos(th) * x, post.at[1] + Math.sin(th) * x, post.z + z];
    return b.flat ? [at(b.ahead, b.foot), at(b.long, b.foot)] : [at(b.ahead, b.foot), at(r, b.foot + Math.sqrt(Math.max(0, b.long ** 2 - (r - b.ahead) ** 2)))];
  }
}
