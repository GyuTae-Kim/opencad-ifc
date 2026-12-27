/**
 * 앞 판의 모형을 도면 묶음 곁에 연다(90차, 순수 — DOM 없음): 두 판을 견준 목록(compare.ts)과, 지금 모형의 자리에 놓은 앞 판의 형상. 같은 도면과 표를 앞 판에서도 만들어 선과 줄끼리 견준다(clouds.ts · tablediff.ts). 도면 묶음에서 앞 판을 고를 때만 받는다.
 *
 * - 짝: 「비교」 탭처럼 GlobalId로 맞춘다. 내보낼 때마다 GlobalId를 새로 붙인 파일이라 거의 맞지 않으면 클래스와 형상과 자리가 같은 것, 자리가 같은 것, 이름이 같은 것, 형상이 같은 가장 가까운 것의
 *   차례로 맞춘다. GlobalId가 대부분 맞는 파일에서는 형상과 자리가 꼭 같은 것만 그렇게 맞춘다: 나머지는 정말 새로 그린 것이다. 그래도 거의 맞지 않으면 다른 모형으로 보고 견주지 않는다
 * - 모형 전체가 함께 옮겨진 파일은 앞 판을 그만큼 옮겨 놓는다(수직축으로 돌린 것까지). 동마다 따로 옮겨졌으면 옮겨진 그대로 견준다
 * - 숨긴 것과 숨긴 클래스는 앞 판에서도 뺀다. 고른 것이나 찾은 것만 보는 중이면 그 짝과, 빠진 것만 본다. 겹친 파일은 두 판에 똑같이 함께 자른다
 * - 형상은 두 모형의 것을 함께 든다. 창을 닫으면 버린다
 * - 일의 양: 앞 판을 한 번 읽고 형상을 만드는 일과, 두 판을 견주는 일
 */
import type { ElementDigest, ExpressId, ModelIndexData } from '../contracts';
import { into, seated, seatedBox, type Frame } from './align';
import { openErrorText, type ModelClient } from './client';
import { revised, type Changed } from './clouds';
import { BLOCKS, compareModels, sideOf, STATES, wholeDiffs, type Diff, type Row, type Side } from './compare';
import { Counted, sheetPicks, type CutHost, type CutView, type SheetPick } from './cutjobs';
import { DrawFiles } from './drawfiles';
import { pacer, type Drawing, type DxfJob } from './dxf';
import { elevationsOf } from './elevation';
import { fmtLength } from './format';
import { gridsOn } from './gridlayer';
import { mend, settled } from './mend';
import { SceneBuilder } from './scene';
import { uiText } from './screen';
import { TreeModel } from './tree';
import { Visibility } from './visibility';
import { carryPoint, spin } from './wholemove';

/** 앞 판과 견준 것 */
export interface Revision {
  /** 앞 판의 파일 이름 */
  name: string;
  rows: readonly Row[];
  /** 지금 모형의 자리에 놓은 앞 판과, 그 종류를 세는 곳 */
  host: CutHost;
  counted: Counted;
  changed: Changed;
  /** 지금 번호에서 앞 판의 번호로 */
  pairs: ReadonlyMap<ExpressId, ExpressId>;
  /** 목록에 적을 것: 함께 옮겨진 것과 짝을 맞춘 법 */
  notes: readonly string[];
  dispose(): void;
}
/** 읽을 앞 판과, 그것을 읽을 손님 */
export interface Past {
  name: string;
  bytes: () => Promise<ArrayBuffer>;
  client: () => ModelClient;
}
/** 두 판의 짝을 거의 맞추지 못했다 */
export class Strangers extends Error {}

const CHUNK = 400;
/** GlobalId가 맞는 것이 작은 쪽의 이만큼도 안 되면 다시 내보내 GlobalId가 바뀐 파일로 보고, 짝을 맞춘 뒤에도 형상이 있는 것의 짝이 이만큼도 안 되면 다른 모형으로 본다 */
const MOST = 0.5;
const FEW = 0.1;

/** GlobalId가 맞지 않는 것끼리 짝을 맞춰, 앞 판의 GlobalId를 지금 것으로 바꾼 것(맨 위 주석). met은 그렇게 맞춘 수 */
export async function rekeyed(now: Side, old: Side, stopped: () => boolean): Promise<{ side: Side; met: number }> {
  const [has, had] = [new Set(now.guids), new Set(old.guids)];
  const lone = (guids: readonly string[], other: ReadonlySet<string>): number[] => guids.flatMap((g, i) => (g && other.has(g) ? [] : [i]));
  const [a, b] = [lone(now.guids, had), lone(old.guids, has)];
  if (!a.length || !b.length) return { side: old, met: 0 };
  const strangers = now.guids.length - a.length < MOST * Math.min(now.guids.length, old.guids.length);
  const read = async (s: Side, at: readonly number[]): Promise<ElementDigest[]> => {
    const out: ElementDigest[] = [];
    for (let i = 0; i < at.length && !stopped(); i += CHUNK) out.push(...(await s.query<ElementDigest[]>({ q: 'digest', ids: Uint32Array.from(at.slice(i, i + CHUNK), (j) => s.ids[j]!) })));
    return out;
  };
  const [x, y] = [await read(now, a), await read(old, b)];
  if (stopped()) return { side: old, met: 0 };
  const guids = [...old.guids];
  const [used, done] = [new Set<number>(), new Set<number>()];
  const join = (i: number, j: number): void => void (used.add(i), done.add(j), (guids[b[j]!] = now.guids[a[i]!]!));
  const spot = (d: ElementDigest, digits: number): string => (d.at ? d.at.map((v, k) => (v + 0).toFixed(k < 9 ? 4 : digits)).join() : '');
  const kinds: ((d: ElementDigest) => string)[] = [
    (d) => (d.shape && d.shape !== '?' ? `${d.cls} ${d.shape} ${spot(d, 3)} ${d.name}` : ''),
    (d) => (d.shape && d.shape !== '?' ? `${d.cls} ${d.shape} ${spot(d, 3)}` : ''),
    ...(strangers ? [(d: ElementDigest) => (d.at ? `${d.cls} ${d.name} ${spot(d, 2)}` : ''), (d: ElementDigest) => (d.name ? `${d.cls} ${d.name}` : d.shape ? '' : d.cls)] : []),
  ];
  for (const [n, key] of kinds.entries()) {
    const by = new Map<string, number[]>();
    const many = new Map<string, number>();
    y.forEach((d, j) => ((k) => k && !done.has(j) && (by.get(k)?.push(j) ?? by.set(k, [j])))(key(d)));
    x.forEach((d, i) => ((k) => k && !used.has(i) && many.set(k, (many.get(k) ?? 0) + 1))(key(d)));
    x.forEach((d, i) => {
      const k = key(d);
      const list = !k || used.has(i) ? undefined : by.get(k);
      // 자리까지 같은 것은 어느 것끼리 맞춰도 같다. 자리를 보지 않는 열쇠는 하나씩일 때만
      if (list?.length && (n < 2 || (list.length === 1 && many.get(k) === 1))) join(i, list.shift()!);
    });
  }
  if (strangers) {
    // 형상이 같은 가장 가까운 것
    const by = new Map<string, number[]>();
    y.forEach((d, j) => d.at && d.shape && !done.has(j) && ((k) => by.get(k)?.push(j) ?? by.set(k, [j]))(`${d.cls} ${d.shape} ${d.storey?.[1] ?? ''}`));
    const pairs = x.flatMap((d, i) => (d.at && d.shape && !used.has(i) ? (by.get(`${d.cls} ${d.shape} ${d.storey?.[1] ?? ''}`) ?? []).map((j) => ({ i, j, far: Math.hypot(...[9, 10, 11].map((k) => d.at![k]! - y[j]!.at![k]!)) })) : []));
    for (const { i, j } of pairs.sort((p, q) => p.far - q.far)) if (!used.has(i) && !done.has(j)) join(i, j);
  }
  return { side: { ...old, guids }, met: done.size };
}

/** 앞 판을 열어 견준다. host는 지금 모형, narrow면 고른 것이나 찾은 것만 보는 중. 그만두었으면 null */
export async function openRevision(now: CutHost & { client: ModelClient }, past: Past, narrow: boolean, tell: (f: number) => void, stopped: () => boolean): Promise<Revision | null> {
  const client = past.client();
  const drop = (): null => (client.dispose(), null);
  try {
    const b = new SceneBuilder(1);
    const bytes = await past.bytes();
    if (stopped()) return drop();
    const { index: d } = await client.open(1, past.name, bytes, { geometry: true }, { onBatch: (x) => void b.add(x), onProgress: (_, f) => tell(f * 0.6) }).done;
    if (stopped() || !d) return drop();
    // 시간 한도에 걸린 벽이 한쪽만 다 뚫리면 바뀌지 않은 벽에 구름을 두른다(113차)
    await Promise.all([settled(now.builder), mend(client, b, { stopped })]);
    if (stopped()) return drop();
    const length = (m: number): string => fmtLength(m, now.index.lengthUnit);
    const [mine, own] = [await sideOf(now.client, now.index), await sideOf(client, d)];
    const { side, met } = await rekeyed(mine, own, stopped);
    const r = stopped() ? null : await compareModels(mine, side, length, (f) => tell(0.6 + f * 0.4), stopped);
    if (!r || stopped()) return drop();
    const guid = new Map(side.guids.map((g, j) => [g, side.ids[j]!]));
    const pairs = new Map(mine.guids.flatMap((g, i): [ExpressId, ExpressId][] => (g && guid.has(g) ? [[mine.ids[i]!, guid.get(g)!]] : [])));
    const shaped = (s: Pick<SceneBuilder, 'products'>): ExpressId[] => [...s.products].flatMap(([id, p]) => (p.meshes.length ? [id] : []));
    const [solid, solids] = [shaped(now.builder), shaped(b)];
    if (r.strangers || solid.filter((id) => pairs.has(id)).length < FEW * Math.min(solid.length, solids.length)) throw new Strangers();
    const m = r.whole && !r.whole.motion.still ? r.whole.motion : null;
    const [c, s, tilt] = m ? spin(m.r, 1, 0, 0) : [1, 0, 0];
    if (Math.abs(tilt) > 1e-9 || (m && Math.abs(spin(m.r, 0, 0, 1)[2] - 1) > 1e-9)) throw new Strangers();
    const shift = now.index.shift;
    const o = m ? carryPoint(m, ...d.shift) : d.shift;
    const f: Frame = { c, s, at: [o[0] - shift[0], o[1] - shift[1], o[2] - shift[2]] };
    const rise = m ? carryPoint(m, 0, 0, 0)[2] : 0;
    const host = seat(now, d, client, b, f, rise, past.name);
    // 숨긴 것과 격리한 것을 앞 판에도
    const { vis } = host;
    vis.hiddenClasses.clear();
    const off = new Set([...now.vis.hiddenClasses].map((x) => now.index.classes.find((k) => k.cls === x)?.name));
    for (const k of d.classes) if (off.has(k.name)) vis.hiddenClasses.add(k.cls);
    for (const id of now.vis.hidden) if (pairs.has(id)) vis.hidden.add(pairs.get(id)!);
    const lost = r.rows.flatMap((x) => (x.was ? [x.was] : []));
    if (narrow && now.vis.isolated) vis.isolated = new Set([...[...now.vis.isolated].flatMap((id) => pairs.get(id) ?? []), ...lost]);
    const why = r.parts?.filter((p) => !p.motion.still) ?? [];
    return {
      name: past.name,
      rows: r.rows,
      host,
      counted: new Counted(host),
      changed: { ...changedOf(r.rows, pairs), fills: fillsOf(r.rows, pairs, now.builder, host.builder) },
      pairs,
      notes: [
        ...(m ? [`${uiText('모형 전체가 함께 옮겨진 것은 빼고 견주었습니다:')} ${wholeDiffs(m, length).map(said).join(' · ')}`] : []),
        ...why.map((p) => `${uiText('따로 옮겨진 동은 그 이동을 빼고 견주었습니다:')} ${uiText(BLOCKS[p.cls])} ${p.name} · ${wholeDiffs(p.motion, length).map(said).join(' · ')}`),
        ...(met ? [uiText('GlobalId가 다른 요소는 형상과 자리와 이름으로 짝을 맞췄습니다.')] : []),
        ...(r.unpaired.now || r.unpaired.old ? [uiText('GlobalId가 겹치거나 비어 견주지 못한 요소가 있습니다.')] : []),
      ],
      dispose: () => client.dispose(),
    };
  } catch (e) {
    drop();
    if (stopped()) return null;
    throw e;
  }
}

/** 고른 앞 판을 읽어 견준다(96차에 app.ts에서 옮김). 견줄 수 없으면 그 까닭 */
export async function readPast(now: Parameters<typeof openRevision>[0], narrow: boolean, past: Past, tell: (f: number) => void, stopped: () => boolean): Promise<Revision | { why: string } | null> {
  if (!/\.(ifc|ifczip)$/i.test(past.name)) return { why: '.ifc·.ifczip 파일만 열 수 있습니다.' };
  try {
    return await openRevision(now, past, narrow, tell, stopped);
  } catch (e) {
    return { why: e instanceof Strangers ? '두 파일에서 같은 요소를 거의 찾지 못했습니다. 이 모형의 앞 판인지 확인해 주세요.' : openErrorText(e) };
  }
}

/** 앞 판의 장면 · 층 · 격자 · 워커의 답을 f만큼 옮겨 지금 모형의 장면에 놓은 것 */
function seat(now: CutHost, d: ModelIndexData, client: ModelClient, b: SceneBuilder, f: Frame, rise: number, name: string): CutHost {
  const tree = new TreeModel(d.tree, d.classes);
  const meshes = b.meshes.map((m) => ({ ...m, ...seated(m, f) }));
  const by = new Map(meshes.map((m) => [m.id, m]));
  const products = new Map([...b.products].map(([id, p]) => [id, { ...p, bbox: Float32Array.from(seatedBox(p.bbox, f, () => p.meshes.flatMap((x) => by.get(x) ?? []))) }]));
  const index: ModelIndexData = {
    ...d,
    shift: now.index.shift,
    lengthUnit: now.index.lengthUnit,
    storeys: d.storeys.map((s) => ({ ...s, elevation: s.elevation + rise })),
    ...(d.grids ? { grids: d.grids.map((g) => ({ ...g, axes: g.axes.map((a) => ({ ...a, points: a.points.flatMap((_, k) => (k % 3 ? [] : into(f, a.points.slice(k, k + 3)))) })) })) } : {}),
  };
  const files = new DrawFiles(index, { files: [{ name, tree, client, index: d, raw: { meshes: b.meshes, boxes: new Map() }, at: f, rise, meshes, parts: new Map(), rooms: true, grids: false, gone: () => false }], far: [], storey: null, xray: false });
  const need = async <T>(list: Promise<(T | null)[]>): Promise<T> => {
    const [one] = await list;
    if (!one) throw new Error('past');
    return one;
  };
  return {
    index,
    tree,
    builder: { products, meshes, failed: b.failed } as unknown as SceneBuilder,
    vis: new Visibility(tree),
    client: {
      planSymbols: async (ids) => (await files.symbols(ids, 1)) ?? Promise.reject(new Error('past')),
      layers: (ids, watch) => files.layers(ids, 1, watch ?? {}),
      joinery: () => need(files.joinery()),
      rooms: () => need(files.rooms()),
      walls: (watch) => need(files.walls(watch ?? {})),
      frames: (watch) => need(files.frames(watch ?? {})),
      decks: (watch) => need(files.decks(watch ?? {})),
      stairs: () => need(files.stairs()),
      services: (watch) => need(files.services(watch ?? {})),
      densities: () => need(files.densities()),
      weights: () => need(files.weights()),
      measure: (ids, watch) => files.measure(ids, 1, watch ?? {}),
      solids: (ids, watch) => files.solids(ids, 1, watch ?? {}),
      // 요소의 갈래와 관계(100차 구멍 도면): 자리가 들지 않은 답이라 옮길 것이 없다
      query: (q) => client.query(q),
    },
    ...(now.over ? { over: now.over } : {}),
  };
}

/** 함께 달라진 벽에 끼운 문과 창: 그 상자의 가운데가 벽의 상자에 든다. 일의 양: 달라진 문과 창 × 달라진 다른 것 */
function fillsOf(rows: readonly Row[], pairs: ReadonlyMap<ExpressId, ExpressId>, now: Pick<SceneBuilder, 'products'>, was: Pick<SceneBuilder, 'products'>): Changed['fills'] {
  const list = rows.flatMap((r, row) => {
    const boxes = [now.products.get(r.id), was.products.get(r.was ?? pairs.get(r.id) ?? -1)].map((p) => (p?.meshes.length ? p.bbox : undefined));
    return r.group || !boxes.some(Boolean) ? [] : [{ row, boxes, fit: /^Ifc(Door|Window)/.test(r.cls), wall: /^Ifc(Wall|Slab|Roof|Plate|Member|CurtainWall)/.test(r.cls) }];
  });
  const walls = list.filter((x) => x.wall);
  return list.filter((x) => x.fit).flatMap(({ row, boxes }) => {
    const host = walls.find((w) => boxes.some((b, i) => b && w.boxes[i] && [0, 1, 2].every((k) => ((m) => m >= w.boxes[i]![k]! - 0.01 && m <= w.boxes[i]![k + 3]! + 0.01)((b[k]! + b[k + 3]!) / 2))));
    return host ? [{ row, host: host.row, boxes: boxes.flatMap((b) => b ?? []) }] : [];
  });
}
/** 목록의 줄을 요소마다 */
export function changedOf(rows: readonly Row[], pairs: ReadonlyMap<ExpressId, ExpressId>): Omit<Changed, 'fills'> {
  const out = { shape: { now: new Map<ExpressId, number>(), was: new Map<ExpressId, number>() }, any: { now: new Map<ExpressId, number>(), was: new Map<ExpressId, number>() }, gone: new Set<number>(), moved: new Set<number>(), storeys: [] as [number, string][] };
  rows.forEach((r, i) => {
    if (r.group) return;
    const old = r.was ?? pairs.get(r.id);
    const drawn = r.state !== 'changed' || r.diffs.some((d) => d.kind === 'place' || d.kind === 'shape' || d.kind === 'axes');
    for (const set of [out.any, ...(drawn ? [out.shape] : [])]) {
      if (r.id) set.now.set(r.id, i);
      if (old) set.was.set(old, i);
    }
    if (r.state === 'removed') out.gone.add(i);
    if (r.diffs.some((d) => d.kind === 'place') && !r.diffs.some((d) => d.kind === 'shape')) out.moved.add(i);
    if (r.cls === 'IfcBuildingStorey' && r.id) out.storeys.push([i, r.name]);
  });
  return out;
}

/** 달라진 칸 하나를 한 줄로 */
export function said(d: Diff): string {
  const name = [d.word && uiText(d.word), d.name].filter(Boolean).join(' ');
  return `${name}${d.before === null && !d.after ? '' : ': '}${d.before === null ? d.after : `${d.before || uiText('(없음)')} → ${d.after || uiText('(없음)')}`}`;
}
/** 줄 하나가 무엇이 어떻게 달라졌는지 */
export const howOf = (r: Row): string => (r.state === 'changed' ? r.diffs.map(said).join(' · ') : uiText(STATES[r.state]));

/** 앞 판에서 만든 같은 도면을 견줘 구름을 얹는 것 */
export interface PastSet {
  rev: Revision;
  /** 쪽이 될 도면 가운데 i째 것 d에. ceiling이면 천장 설비도 그린 도면이다. 그만두었으면 null */
  lay(i: number, d: Drawing, ceiling: boolean, stopped: () => boolean): Promise<Drawing | null>;
}
/** 쪽이 될 도면들(picks — 지금 모형의 것)마다 앞 판의 짝을 찾아 둔다: 층 평면은 짝인 층의 것, 입면도는 같은 쪽에서 같은 각으로 본 것, 단면은 같은 자리를 자른 것이다. 앞 판에 없던 층이면 짝이 없다 */
export function pastSet(rev: Revision, now: CutHost, view: CutView, picks: readonly SheetPick[]): PastSet {
  const { host, counted } = rev;
  const { index, tree } = host;
  // 격자는 앞 판의 것으로: 번호가 판마다 다르다
  const section = (job: DxfJob): DxfJob => ({ ...job, cut: { ...job.cut, grids: job.cut.grids?.length ? (index.grids ?? []) : [] } });
  /** 지금 모형에서 격자를 감춘 층이면 앞 판의 것에서도 뺀다 */
  const shown = (old: ModelIndexData['storeys'][number]): boolean => now.index.storeys.some((s) => rev.pairs.get(s.id) === old.id && view.grids(s).length > 0);
  const was = { ...view, planned: null, grids: (s: ModelIndexData['storeys'][number]) => (shown(s) ? gridsOn(index.grids ?? [], index.storeys, s, tree) : []) };
  const flat = sheetPicks(host, was, null, false, counted).picks;
  const turn = picks.find((p) => p.job.face)?.turn;
  const faces = turn === undefined ? [] : elevationsOf(host, { turn, exact: true, narrow: view.narrow, index: now.index }, counted).picks;
  let face = 0;
  const pairs = picks.map((p): SheetPick | null => {
    if (p.job.face) return faces[face++] ?? null;
    if (!p.job.symbols) return sheetPicks(host, was, section(p.job), false, counted).picks.find((o) => !o.job.symbols) ?? null;
    const old = flat.find((o) => o.storey !== undefined && o.storey === rev.pairs.get(p.storey!)) ?? flat.find((o) => o.floor !== undefined && Math.abs(o.floor - p.floor!) < 1e-3 && ![...rev.pairs.values()].includes(o.storey!));
    return old ?? null;
  });
  return {
    rev,
    async lay(i, d, ceiling, stopped) {
      // 앞 판의 도면은 견줄 때만 쓰고 버린다: 층이 많은 건물에서 두 벌을 모두 들고 있지 않는다
      const was = (await pairs[i]?.draw(false, stopped, ceiling)) ?? null;
      if (stopped()) return null;
      return pacer(() => !stopped())(revised(d, was, rev.changed));
    },
  };
}
