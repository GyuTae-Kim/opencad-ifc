/**
 * 거푸집 넓이표(101차)에 쓸 콘크리트 부재를 모아 잰다(순수 — DOM 없음): 물량 내역서(billjobs.ts)가 이미 잰 벽 · 바닥판 · 기둥 · 보 · 계단 · 기초의 형상과 번호와 재료를 그대로 쓴다. 셈은 moldgauge.ts, 표는 moldsheet.ts. 앱은 그것을 고를 때만 받는다.
 *
 * - 콘크리트인지는 재료의 이름으로 보고(moldbook.ts), 겹친 파일의 콘크리트도 함께 본다. 콘크리트로 고르지 않은 것(강구조 · 벽돌 · 설비)은 닿아 있어도 빼지 않는다
 * - 켜로 된 벽과 바닥은 콘크리트인 켜만 잘라 그 겉을 잰다: 단열재와 마감은 거푸집을 뗀 뒤에 붙인다. 켜의 자리를 알 수 없거나 굽은 벽이면 온 두께의 겉으로 재고 그 수를 말한다
 * - 파일에 공장이나 현장 밖에서 만든다고 적힌 부재(102차 — AssemblyPlace)는 재료가 거푸집을 댈 콘크리트여도 닿은 데만 뺀다. 창에서 끌 수 있다
 * - 겹쳐 그린 면을 누가 세는지의 차례는 물량 내역서와 같다: 기초, 바닥판, 기둥, 보, 벽, 계단, 그 밖
 * - 말뚝은 닿은 데를 빼는 데만 쓴다: 땅에 박거나 구멍에 붓는 것이라 거푸집이 없다
 * - 일의 양: 물량 내역서를 모으는 일과, 켜를 자르는 형상의 수, moldgauge.ts의 셈
 */
import type { Mesh3d } from 'opencad-viewer3d';
import type { DrawnLayers, ExpressId } from '../contracts';
import type { BillPart } from './bill';
import type { BillFound, BillSolid, Given } from './billjobs';
import { type Soup, trianglesOf } from './clashgeom';
import { floorsBy, type Counted, type CutHost } from './cutjobs';
import { pacer } from './dxf';
import type { JoineryFloor } from './joinery';
import { type MoldSet, useBy, useOf, type MoldUse } from './moldbook';
import { gaugeMolds, lumpOf, type MoldBody, type MoldGauge, type MoldRule, type Painted } from './moldgauge';
import { moldCode, type Member } from './moldname';
import { fileOf, ownId, type Paced } from './plancut';
import { cutShape } from './solidcut';

/** 재료 하나를 어떻게 보는지. name이 빈 글이면 재료가 적히지 않은 것이다 */
export interface MoldStuff {
  name: string;
  use: MoldUse;
  /** 이름만 보고 안 것 */
  auto: MoldUse;
  count: number;
}
/** 모은 콘크리트: 부재마다의 형상과 규칙. 규칙의 값만 바뀌면 다시 모으지 않는다 */
export interface MoldSite {
  ids: ExpressId[];
  bodies: MoldBody[];
  members: Member[];
  /** 온 두께로 잰 것과 말뚝의 수, 형상이 닫혀 있지 않아 재지 못한 부재 */
  thick: number;
  piles: number;
  /** 거푸집을 댈 재료인데 다른 데서 만든다고 적힌 것의 수(규칙을 껐어도) */
  made: number;
  blind: ExpressId[];
}
export interface MoldsFound {
  parts: BillPart[];
  given: Given[];
  floors: readonly JoineryFloor[];
  density: ReadonlyMap<string, number>;
  area: BillFound['area'];
  volume: BillFound['volume'];
  stuffs: MoldStuff[];
  set: MoldSet;
  rule: MoldRule;
  site: MoldSite;
  gauges: readonly (MoldGauge | null)[];
  /** 모두 더한 것(m²) */
  sums: { faces: number; top: number; tilted: number; touch: number; shared: number; ground: number; filled: number; skipped: number; holes: number; joints: number; joined: number; bare: number };
  twins: number;
  mute: readonly string[];
}
/** 형상을 한 번에 받는 수 */
const MOST = 64;

/** 재료의 이름들과, 그것을 어떻게 볼지 */
export function stuffsIn({ parts }: Pick<BillFound, 'parts'>, set: MoldSet): MoldStuff[] {
  const by = new Map<string, Set<ExpressId>>();
  for (const p of parts) if (p.group === 'stuff') ((k) => (by.get(k) ?? by.set(k, new Set()).get(k)!).add(p.id))(p.word ? '' : p.stuff);
  const rank = { form: 0, touch: 1, none: 2 } as const;
  return [...by].map(([name, ids]) => ({ name, use: useOf(set, name), auto: useBy(name), count: ids.size })).sort((a, b) => rank[a.auto] - rank[b.auto] || Number(!a.name) - Number(!b.name) || b.count - a.count || a.name.localeCompare(b.name));
}

const memberOf = ({ kind }: Pick<BillSolid, 'kind'>): Member => (kind === 'pile' || kind === 'skin' ? 'other' : kind);
const RANKS: Readonly<Record<BillSolid['kind'], number>> = { footing: 1, slab: 2, roof: 2, column: 3, beam: 4, wall: 5, stair: 6, other: 7, pile: 7, skin: 8 };

/** 켜의 경계 사이만 남긴 입체들. 자를 수 없으면 null */
function* between(solids: readonly Soup[], cuts: NonNullable<DrawnLayers['cuts']>, from: number, to: number): Paced<Soup[] | null> {
  if ('rows' in cuts) return null;
  const { n, at } = cuts;
  const planes = [...(to < at.length ? [{ normal: n, offset: at[to]! }] : []), ...(from > 0 ? [{ normal: n.map((v) => 0 - v), offset: 0 - at[from - 1]! }] : [])];
  const out: Soup[] = [];
  for (const s of solids) {
    const origin = [0, 1, 2].map((k) => Math.round(s.P[k]!)) as [number, number, number];
    const mesh: Mesh3d = { id: '', color: [0, 0, 0, 1], origin, positions: Float32Array.from(s.P, (v, i) => v - origin[i % 3]!), closed: true };
    const got = yield* cutShape([{ ...mesh, indices: Uint32Array.from({ length: s.n * 3 }, (_, i) => i) }], planes) as Paced<{ meshes: Mesh3d[]; open: boolean }>;
    if (got.open) return null;
    for (const m of got.meshes) out.push(lumpOf(yield* trianglesOf(m) as Paced<Float64Array>));
  }
  return out;
}

/** 콘크리트 부재들의 형상. 그만두었으면 null */
async function siteOf(host: CutHost, bill: BillFound, set: MoldSet, stopped: () => boolean): Promise<MoldSite | null> {
  const run = pacer(() => !stopped());
  const over = host.over?.names.length ? host.over : undefined;
  const uses = new Map<ExpressId, Set<MoldUse>>();
  for (const p of bill.parts) if (p.group === 'stuff') (uses.get(p.id) ?? uses.set(p.id, new Set()).get(p.id)!).add(useOf(set, p.word ? '' : p.stuff));
  // 다른 데서 만든다고 적힌 것
  const away = [...uses].filter(([id, u]) => bill.made?.has(id) && u.has('form'));
  if (set.place !== false) for (const [id, u] of away) uses.set(id, new Set([...u].map((x) => (x === 'form' ? 'touch' : x))));
  const useIn = (id: ExpressId, stuff: string): MoldUse => ((u) => (u === 'form' && set.place !== false && bill.made?.has(id) ? 'touch' : u))(useOf(set, stuff));
  const bare = new Set(bill.parts.flatMap((p) => (p.word ? [p.id] : [])));
  const wanted = bill.solids.filter((s) => {
    const u = uses.get(s.id);
    // 단면이 얇은 형강은 재료가 적히지 않은 것을 콘크리트로 골랐어도 아니다
    return u && (u.has('form') || u.has('touch')) && !(s.lean && bare.has(s.id));
  });
  // 콘크리트와 다른 재료가 켜로 섞인 것: 켜의 자리를 묻는다
  const mixed = wanted.filter((s) => (uses.get(s.id)?.size ?? 0) > 1).map((s) => s.id);
  const layers = new Map<ExpressId, DrawnLayers>();
  for (let file = 0; file <= (over?.names.length ?? 0); file++) {
    const own = mixed.filter((id) => fileOf(id) === file);
    for (let i = 0; i < own.length; i += MOST) {
      const ids = own.slice(i, i + MOST);
      const got = await (file ? over!.layers(Uint32Array.from(ids, ownId), file, { stopped }) : host.client.layers(Uint32Array.from(ids), { stopped })).catch((): (DrawnLayers | null)[] => []);
      if (stopped()) return null;
      ids.forEach((id, k) => got[k] && layers.set(id, got[k]!));
    }
  }
  const site: MoldSite = { ids: [], bodies: [], members: [], thick: 0, piles: 0, made: away.length, blind: [] };
  const put = (s: BillSolid, solids: readonly Soup[], own: boolean): void => {
    if (!solids.length) return;
    site.ids.push(s.id);
    site.members.push(memberOf(s));
    site.bodies.push({ solids, rank: RANKS[s.kind], own, ...(s.kind === 'footing' ? { footing: true } : {}) });
  };
  for (const s of wanted) {
    const own = uses.get(s.id)!;
    if (s.kind === 'pile') {
      site.piles++;
      put(s, s.solids, false);
      continue;
    }
    const l = layers.get(s.id);
    if (own.size > 1) {
      const slots = (l?.parts ?? []).map((p) => useIn(s.id, p.word ? '' : p.name.normalize('NFC').replace(/\s+/g, ' ').trim()));
      const cuts = l?.cuts;
      let done = !!cuts && !('rows' in cuts) && slots.length === cuts.at.length + 1;
      for (const use of done ? (['form', 'touch'] as const) : []) {
        const solids: Soup[] = [];
        for (let i = 0; i < slots.length && done; i++) {
          if (slots[i] !== use || (i && slots[i - 1] === use)) continue;
          let to = i;
          while (slots[to + 1] === use) to++;
          const got = await run(between(s.solids, cuts!, i, to));
          if (stopped()) return null;
          if (got) solids.push(...got);
          else done = false;
        }
        if (done) put(s, solids, use === 'form');
      }
      if (done) continue;
      site.thick++;
    }
    put(s, s.solids, own.has('form'));
  }
  const drawn = new Set(site.ids);
  for (const [id, u] of uses) if (u.has('form') && !drawn.has(id)) site.blind.push(id);
  return site;
}

/** 물량 내역서에서 모은 것으로 거푸집을 잰다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function moldsIn(host: CutHost, stopped: () => boolean, counted: Counted, set: MoldSet, was?: MoldsFound | null): Promise<MoldsFound | null> {
  const bill = await counted.bill(stopped);
  if (!bill) return null;
  // 콘크리트로 볼 재료가 그대로면 형상을 다시 모으지 않는다
  const same = was && JSON.stringify([was.set.uses ?? {}, was.set.place]) === JSON.stringify([set.uses ?? {}, set.place]);
  const site = same ? was.site : await siteOf(host, bill, set, stopped);
  if (!site) return null;
  const levels = floorsBy(host, host.over).all.map((f) => f.z).filter(Number.isFinite);
  const low = levels.reduce((m, z) => Math.min(m, z), Infinity);
  const floor = Number.isFinite(low) ? low : site.bodies.flatMap((b) => b.solids.map((s) => s.box[2]!)).reduce((m, z) => Math.min(m, z), Infinity);
  const rule: MoldRule = { ...(set.steep === undefined ? {} : { steep: set.steep }), ...(set.high === undefined ? {} : { high: set.high }), ...(set.hole === undefined ? {} : { hole: set.hole }), ...(set.joint === undefined ? {} : { joint: set.joint }), floor, ground: set.ground === undefined ? floor : set.ground - (host.index.shift[2] ?? 0) };
  const gauges = await pacer(() => !stopped())(gaugeMolds(site.bodies, rule));
  if (!gauges || stopped()) return null;

  const about = new Map<ExpressId, BillPart>();
  for (const p of bill.parts) if (p.group === 'stuff' && !about.has(p.id)) about.set(p.id, p);
  const parts: BillPart[] = [];
  const given = new Map<string, Given>();
  const sums: MoldsFound['sums'] = { faces: 0, top: 0, tilted: 0, touch: 0, shared: 0, ground: 0, filled: 0, skipped: 0, holes: 0, joints: 0, joined: 0, bare: 0 };
  gauges.forEach((g, i) => {
    if (!g) return;
    const { id, mark, floor } = about.get(site.ids[i]!)!;
    for (const f of g.faces) {
      if (f.face === 'ground') sums.ground += f.area;
      if (f.face === 'ground' && set.soil !== 'in') continue;
      sums.faces += f.area;
      parts.push({ id, mark, floor, group: 'mold', stuff: moldCode(site.members[i]!, f), amounts: { area: f.area }, miss: [] });
    }
    for (const [to, area] of g.touch) {
      sums.touch += area;
      // 끝이 스친 자리(1 cm²까지)는 짝의 목록에 적지 않는다
      if (area < 1e-4) continue;
      const other = about.get(site.ids[to]!)!.mark;
      const one = given.get(`${mark} > ${other}`) ?? { from: mark, to: other, volume: 0 };
      given.set(`${mark} > ${other}`, one);
      one.volume += area;
    }
    sums.top += g.top;
    sums.tilted += g.tilted;
    sums.shared += g.shared;
    sums.filled += g.holes.filled;
    sums.skipped += g.holes.skipped;
    sums.holes += g.holes.count;
    sums.joints += g.joints.count;
    sums.joined += g.joints.area;
    sums.bare += g.bare;
  });
  for (const id of site.blind) ((p) => parts.push({ id, mark: p.mark, floor: p.floor, group: 'mold', stuff: moldCode('other', { face: 'side', bend: '', high: false }), amounts: {}, miss: ['area'] }))(about.get(id)!);
  const { floors, area, volume, twins, mute } = bill;
  return { parts, given: [...given.values()], floors, density: new Map(), area, volume, stuffs: stuffsIn(bill, set), set, rule, site, gauges, sums, twins, mute };
}
/** 세는 면을 화면에 칠할 삼각형으로(장면 좌표). only가 있으면 그 요소들만 */
export async function moldPaint({ site, rule, set }: MoldsFound, stopped: () => boolean, put: (id: ExpressId, of: Parameters<Painted>[1], P: number[]) => void, only?: ReadonlySet<ExpressId>): Promise<boolean> {
  const bodies = only ? site.bodies.map((b, i) => (only.has(site.ids[i]!) ? b : { ...b, own: false })) : site.bodies;
  // 앞선 부재가 갖는 겹친 면은 그 부재를 칠하지 않아도 이 부재의 것이 아니다
  const got = await pacer(() => !stopped())(gaugeMolds(bodies, rule, (i, of, P) => void ((of.face !== 'ground' || set.soil === 'in') && put(site.ids[i]!, of, P)), site.bodies));
  return !!got;
}
