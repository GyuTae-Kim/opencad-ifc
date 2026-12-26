/**
 * 방화구획도(106차)에 쓸 것을 모은다(순수 — DOM 없음): 처음 연 파일과 보이는 겹친 파일의 방 · 벽 · 바닥판 · 문과 창 · 빈 개구부 · 설비가 지나는 자리와, 거기 적힌 등급. 구획을 짓고 뚫린 데를 찾는 것은 firegauge.ts, 등급의 글을 읽는 것은 firebook.ts, 표와 그림은 firesheet.ts.
 *
 * - 다른 표처럼 숨기기 · 격리와 상관없다. 건물 밖의 공간이라고 적힌 방(EXTERNAL)은 넣지 않는다
 * - 켜마다 부품으로 나뉜 벽과 유리벽의 판은 그 온 벽의 등급을 쓴다. 문과 창은 창호표(joinery.ts)의 자리와 폭이다
 * - 개구부 없이 벽의 형상에만 파인 통로는 방 마감표의 셈(roomgauge.ts)이 찾은 것이다. 폭이 0.5 m보다 좁은 것은 찾지 못한다
 * - 설비가 지나는 자리는 구멍 도면(holejobs.ts)의 것이다. 방화 댐퍼가 그 자리에서 0.3 m 안에 있거나, 자리를 담은 개구부에 등급이나 보호한 것이라고 적혔거나, 이름이 채움인 것이 거기 있으면 막은 것으로 본다. 정말 막혔는지는 파일이 말하지 않는다
 * - 일의 양: 방과 벽과 문의 수. 설비가 지나는 자리를 찾는 셈은 구멍 도면과 나눠 쓴다
 */
import type { ExpressId, FireFacts } from '../contracts';
import { RoomGroups } from './areagroups';
import { floorsBy, type Counted, type CutHost } from './cutjobs';
import { pacer } from './dxf';
import { plainRating, readRating, type FireSet } from './firebook';
import { gaugeFire, type FireHole, type FireRoom, type FireSolid, type FireSolved, type P2, type Rated } from './firegauge';
import type { JoineryFloor } from './joinery';
import { drawnId, fileOf, ownId, planElements, type CutElement } from './plancut';
import { areaOf } from './planarea';
import { bareOf, type RoomIn } from './roomgauge';
import type { TreeModel } from './tree';
import { baseOf, doorOf } from './walkjobs';

/** 모은 것: 등급은 글만 들고 있다. 글을 읽는 법이 바뀌어도 다시 모으지 않는다 */
export interface FireSite {
  rooms: readonly { room: RoomIn; segs: number[]; lo: number; hi: number; area: number }[];
  solids: readonly FireSolid[];
  holes: readonly FireHole[];
  /** 적힌 등급의 글마다 그것이 적힌 요소의 수 */
  texts: ReadonlyMap<string, number>;
  floors: readonly JoineryFloor[];
  /** 요소의 이름과 클래스 */
  whom(id: ExpressId): { name: string; cls: string };
  boxOf(id: ExpressId): ArrayLike<number> | undefined;
  /** 파일의 방화구획(IfcZone — 107차 · IfcSpatialZone — 108차)에 든 방과 그 이름 */
  zoned: ReadonlyMap<ExpressId, string>;
  /** 방을 가리키지 않아 읽지 못한 방화구획의 공간 구역의 수 */
  blind: number;
  /** 형상이 없어 넣지 못한 방의 수, 밖의 공간이라 넣지 않은 방의 수 */
  bare: number;
  outside: number;
  /** 설비가 지나는 자리를 찾지 못했는지 */
  dry: boolean;
  mute: readonly string[];
}
export interface FireFound {
  site: FireSite;
  solved: FireSolved;
  set: FireSet;
  names: ReadonlyMap<ExpressId, string>;
}

const KINDS: readonly (readonly [RegExp, FireSolid['kind']])[] = [[/^Ifc(Wall|CurtainWall)/, 'wall'], [/^Ifc(Slab|Roof)/, 'slab'], [/^Ifc(Column|Pile)/, 'post'], [/^IfcBeam/, 'beam'], [/^Ifc(Door|Window)/, 'leaf']];
const kindOf = (cls: string): FireSolid['kind'] | undefined => KINDS.find(([r]) => r.test(cls))?.[1];
/** 댐퍼와 채움을 찾는 거리(m) */
const BY = 0.3;
const HOLD = 0.05;
const within = (b: ArrayLike<number>, p: readonly number[], by: number): boolean => [0, 1, 2].every((k) => p[k]! >= b[k]! - by && p[k]! <= b[k + 3]! + by);
const boxOf3 = (P: readonly number[]): number[] => P.reduce<number[]>((b, v, i) => ((b[i % 3] = Math.min(b[i % 3]!, v)), (b[3 + (i % 3)] = Math.max(b[3 + (i % 3)]!, v)), b), [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);

/** 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function fireSite(host: CutHost, stopped: () => boolean, counted: Counted): Promise<FireSite | null> {
  const { builder, client, index, tree } = host;
  const over = host.over?.names.length ? host.over : undefined;
  const got = await counted.shelled(stopped);
  if (!got || stopped()) return null;
  const { found, around } = got;
  const files = [{ client: client as Pick<CutHost['client'], 'query'>, tree }, ...(over?.piercing(index.shift) ?? []).map((f) => ({ client: f.client as unknown as Pick<CutHost['client'], 'query'>, tree: f.tree as TreeModel }))];
  const facts = await Promise.all(files.map((f) => f.client.query<FireFacts>({ q: 'fire' }).catch(() => null)));
  if (!facts[0] || stopped()) return null;
  const said = new Map(facts.flatMap((l, f) => (l?.said ?? []).map((x) => [drawnId(f, x.id), x] as const)));
  const nodeOf = (id: ExpressId): [TreeModel, number] => ((t) => [t, t.nodeOf(ownId(id))])(files[fileOf(id)]!.tree);
  /** 온 요소: 켜와 판에서 그 벽으로. 갈래를 아는 가장 가까운 것 */
  const wholeOf = (id: ExpressId): { id: ExpressId; kind?: FireSolid['kind'] | undefined } => {
    const [t, own] = nodeOf(id);
    for (let n = own; n >= 0; n = t.t.parent[n]!) {
      const kind = kindOf(t.className(n));
      if (kind) return { id: drawnId(fileOf(id), t.t.ids[n]!), kind };
    }
    return { id };
  };
  const rated = (id: ExpressId): Pick<Rated, 'text'> => ((r) => (r ? { text: r } : {}))(said.get(id)?.rating);
  const scene = over ? over.scene(builder) : builder;
  const rooms = new Set(found.rooms.map((r) => r.id));
  const owned = new Map<ExpressId, ReturnType<typeof wholeOf>>();
  const all = planElements(scene.products, scene.meshes, (id) => {
    if (rooms.has(id)) return false;
    const whole = around.owner.has(id) ? { id: around.owner.get(id)!, kind: 'leaf' as const } : wholeOf(id);
    owned.set(id, whole);
    return whole.kind !== undefined;
  }, () => '').filter((e) => e.bbox && !e.empty);
  // 한 요소의 부품들은 한 형상으로
  const merged = new Map<ExpressId, CutElement>();
  for (const e of all) {
    const { id } = owned.get(e.id)!;
    const was = merged.get(id);
    merged.set(id, was ? { ...was, meshes: [...was.meshes, ...e.meshes], bbox: Array.from(e.bbox!, (v, k) => (k < 3 ? Math.min : Math.max)(v, was.bbox![k]!)) } : { ...e, id });
  }
  const kinds = new Map([...owned.values()].map((w) => [w.id, w.kind!]));
  const solids = [...merged.values()].map((el): FireSolid => ((s) => ({ id: el.id, kind: kinds.get(el.id)!, el, ...rated(el.id), ...(s?.line === undefined ? {} : { line: s.line }) }))(said.get(el.id)));

  const boxes = [...said].flatMap(([id, x]) => (x.damper || x.stop ? ((b) => (b ? [{ box: b, damper: x.damper }] : []))(scene.products.get(id)?.bbox) : []));
  const told = facts.flatMap((l, f) => (l?.holes ?? []).map((h) => ({ ...h, id: drawnId(f, h.id), host: h.host ? drawnId(f, h.host) : 0, box: boxOf3(h.points) })));
  /** 자리가 막혔다고 적혔는지 */
  const sealAt = (p: readonly number[], box?: readonly number[]): FireHole['sealed'] => {
    if (boxes.some((b) => (b.damper ? within(b.box, p, BY) : false))) return 'damper';
    if (told.some((h) => (h.guard === true || (h.rating && readRating(h.rating, {}) !== 0)) && (box ? h.box.every((v, k) => Math.abs(v - box[k]!) < 1e-3) : within(h.box, p, 5e-3)))) return 'guard';
    return boxes.some((b) => !b.damper && (within(b.box, p, HOLD) || (box !== undefined && [0, 1, 2].every((k) => b.box[k]! < box[k + 3]! && b.box[k + 3]! > box[k]!)))) ? 'stop' : undefined;
  };
  const holes: FireHole[] = [];
  for (const [id, { kind, one }] of found.survey.of) {
    const d = doorOf(id, kind.mark, one);
    if (d) holes.push({ id, kind: kind.door ? 'door' : 'window', at: [...d.c, (d.z + d.top) / 2], n: d.n, half: d.half, z: [d.z, d.top], ...rated(id) });
  }
  const shapes = new Map(solids.map((s) => [s.id, s.el]));
  for (const h of told) {
    if (!h.host) continue;
    const seal = sealAt([0, 1, 2].map((k) => (h.box[k]! + h.box[k + 3]!) / 2), h.box);
    for (const { n, mid, ring } of bareOf({ points: h.points, wall: shapes.get(wholeOf(h.host).id) ?? null, empty: true })) {
      const l = Math.hypot(n[0], n[1]);
      if (l < 0.9) continue;
      const way: P2 = [n[0] / l, n[1] / l];
      const u = ring.map((p) => p[1] * way[0] - p[0] * way[1]);
      const w = u.reduce((m, v) => Math.max(m, v), -Infinity) - u.reduce((m, v) => Math.min(m, v), Infinity);
      holes.push({ id: h.id, kind: 'hole', at: [...mid], n: way, half: w / 2, z: [h.box[2]!, h.box[5]!], host: h.host, size: [w, h.box[5]! - h.box[2]!], ...(seal ? { sealed: seal } : {}) });
    }
  }
  // 벽의 형상에만 파인 통로
  for (const { faces } of around.shells.values())
    for (const f of faces)
      for (const o of f.holes) {
        if (!o.past || !o.pass) continue;
        const [s, t] = [0, 1].map((k) => [o.ring.reduce((m, p) => Math.min(m, p[k]!), Infinity), o.ring.reduce((m, p) => Math.max(m, p[k]!), -Infinity)]) as [P2, P2];
        const go = (a: number, b: number): [number, number, number] => [0, 1, 2].map((k) => f.u[k]! * a + f.v[k]! * b + f.n[k]! * (f.at + f.off)) as [number, number, number];
        const l = Math.hypot(f.n[0], f.n[1]);
        const [low, high] = [go(s[0], t[0])[2], go(s[0], t[1])[2]];
        holes.push({ id: f.walls[0] ?? 0, kind: 'hole', at: go((s[0] + s[1]) / 2, (t[0] + t[1]) / 2), n: [f.n[0] / l, f.n[1] / l], half: (s[1] - s[0]) / 2, z: [low, high], size: [s[1] - s[0], high - low] });
      }
  const runs = await counted.holes(stopped).catch((e: unknown) => (stopped() ? null : Promise.reject(e)));
  if (stopped()) return null;
  for (const x of runs?.r.list ?? []) {
    const flat = Math.abs(x.n[2]!) > 0.7;
    const l = Math.hypot(x.n[0]!, x.n[1]!);
    const [run, part] = [runs!.whom(x.run), runs!.whom(x.part)];
    const seal = said.get(run.id)?.damper ? 'damper' : sealAt(x.at);
    holes.push({ id: run.id, kind: 'pass', at: [x.at[0]!, x.at[1]!, x.at[2]!], n: flat || !(l > 0) ? [1, 0] : [x.n[0]! / l, x.n[1]! / l], half: x.w / 2, z: [x.at[2]! - x.h / 2, x.at[2]! + x.h / 2], host: part.id, size: [x.w, x.h], ...(flat ? { flat: true as const } : {}), ...(seal ? { sealed: seal } : {}) });
  }

  const inside = found.rooms.filter((r) => !r.fact.outside);
  const kept = inside.flatMap((room) => {
    const segs = room.shape?.bbox ? baseOf(room.shape) : [];
    return segs.length ? [{ room, segs, lo: room.shape!.bbox![2]!, hi: room.shape!.bbox![5]!, area: found.gauges.get(room.id)?.floor || Math.abs(areaOf(segs)) }] : [];
  });
  const texts = new Map<string, number>();
  for (const s of [...solids, ...holes.filter((h) => h.kind === 'door' || h.kind === 'window')]) if (s.text && !('el' in s && s.kind === 'leaf')) ((k) => texts.set(k, (texts.get(k) ?? 0) + 1))(plainRating(s.text));
  return {
    rooms: kept,
    solids,
    holes,
    texts,
    floors: floorsBy(host, over).all,
    whom: (id) => (id ? ((t, n) => (n >= 0 ? { name: t.label(n), cls: t.className(n) } : { name: `#${ownId(id)}`, cls: '' }))(...nodeOf(id)) : { name: '', cls: '' }),
    zoned: new Map(facts.flatMap((l, f) => (l?.zones ?? []).flatMap((z) => z.rooms.map((r) => [drawnId(f, r), z.name] as const)))),
    blind: facts.reduce((n, l) => n + (l?.blind ?? 0), 0),
    boxOf: (id) => scene.products.get(id)?.bbox ?? shapes.get(id)?.bbox ?? undefined,
    bare: inside.length - kept.length,
    outside: found.rooms.length - inside.length,
    dry: !runs,
    mute: [...new Set([...found.mute, ...(over ? over.names.filter((_, i) => !facts[i + 1]) : [])])],
  };
}

/** 사용자가 방에 붙인 구획의 이름들. 넓이의 묶음(91차)처럼 이 브라우저에 둔다. 붙인 것이 없으면 파일의 방화구획(IfcZone)에 적힌 이름이다(107차) */
export const fireGroups = (host: CutHost, site: FireSite): Promise<RoomGroups> => RoomGroups.of(host, site.rooms.map(({ room, area }) => ({ id: room.id, floor: room.floor?.name ?? '', number: room.fact.number, name: room.fact.name, area })), 'opencad-ifc.firerooms', site.zoned);

/** 글을 읽고 구획을 짓는다. 도형을 셈하지 못했거나 그만두었으면 null */
export async function fireOf(site: FireSite, set: FireSet, names: ReadonlyMap<ExpressId, string>, stopped: () => boolean): Promise<FireFound | null> {
  const read = <T extends Rated>(x: T): T => ((min) => (min === undefined ? x : { ...x, min }))(x.text === undefined ? undefined : readRating(x.text, set));
  const rooms = site.rooms.map(({ room, ...r }): FireRoom => ((name) => ({ id: room.id, ...r, ...(name ? { name } : {}) }))(names.get(room.id)));
  const solved = await pacer(() => !stopped())(gaugeFire({ rooms, solids: site.solids.map(read), holes: site.holes.map(read) }, { wall: set.wall, leaf: set.leaf, slabs: set.slabs }));
  return solved && { site, solved, set, names };
}
