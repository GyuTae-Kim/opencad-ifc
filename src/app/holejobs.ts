/**
 * 구멍 도면(100차)에 쓸 자리들을 모은다(순수 — DOM 없음): 처음 연 파일과 보이는 겹친 파일에서 설비가 벽 · 바닥 · 보의 두 면을 다 지나는 자리(47차 pass.ts)와, 그림에 그릴 벽 · 기둥 · 바닥판 · 보, 격자, 계통. 앱은 구멍 도면을 고를 때만 받는다.
 * 여유를 더하고 묶고 재는 것은 holegauge.ts, 종이에 놓는 것은 holesheet.ts.
 *
 * - 창호표처럼 숨기기 · 격리와 상관없다. 화면에 보이는 겹친 파일만 본다
 * - 보온(IfcCovering이 IfcRelCoversBldgElements로 덮은 설비 — 명세 「IfcRelCoversBldgElements」)도 관과 같은 셈으로 본다: 보온이 부재의 두 면을 다 지나면 그 바깥이 구멍의 크기이고, 지나지 않으면 관만이고 그렇다고 말한다
 * - 꼭 같은 자리에 두 번 적은 구멍은 하나로 센다: 같은 벽을 구조 파일과 건축 파일이 저마다 적었거나 같은 관이 두 파일에 든 것이다. 가운데와 두께가 5 mm 안에서 같을 때만이다(나란히 붙은 두 벽은 벽마다 하나다)
 * - 결정(2026-12-26) 바닥판의 구멍이 어느 층의 것인지: 판의 윗면이 층 높이에서 0.6 m 안에 있는 가장 가까운 층이다. 바닥판을 아래층에 적는 프로그램이 있어, 든 층을 따르면 아래층 도면에 위층 바닥의 구멍이 나온다. 그런 층이 없으면 든 층이다
 * - 일의 양: 관통 자리를 찾는 셈(pass.ts)과, 자리의 수 × 그 곁의 자리의 수
 */
import type { ExpressId, ServiceFact } from '../contracts';
import { TIE, TIED } from '../contracts';
import { inTurns, named, type ClashFile } from './clash';
import { floorsBy, type CutHost } from './cutjobs';
import type { HoleKind } from './holebook';
import type { JoineryFloor } from './joinery';
import { askTies, findPasses, type PassResult, type PassRow, type Site } from './pass';
import { drawnId, fileOf, planElements, type CutElement } from './plancut';

/** 관의 자리 하나에서 더 아는 것: 덮은 보온의 두께(m)와, 보온이 이 부재를 지나지 않는지 */
export interface Wrap {
  thick?: number;
  stops?: true;
}
export interface HolesFound {
  /** 자리들(보온과 겹친 것을 합친 것). list의 차례가 묶은 구멍이 가리키는 번호다 */
  r: PassResult;
  wraps: ReadonlyMap<PassRow, Wrap>;
  /** 요소의 도면 번호 · 이름 · 클래스 */
  whom(e: number): { id: ExpressId; name: string; cls: string };
  /** 부재의 형상을 이루는 도면 번호들 */
  own(e: number): readonly ExpressId[];
  floorOf(x: PassRow, slab: boolean): JoineryFloor | null;
  systems: ReadonlyMap<ExpressId, readonly string[]>;
  /** 설비의 갈래(모르면 없다). 이음쇠와 밸브도 저마다의 갈래다 */
  kinds: ReadonlyMap<ExpressId, HoleKind>;
  /** 부재와 설비의 GlobalId(물을 수 없으면 빈 글) */
  guids: ReadonlyMap<ExpressId, string>;
  axes: Site['axes'];
  /** 그림에 그릴 벽 · 기둥 · 바닥판 · 보 등 */
  solids: readonly CutElement[];
  /** 같은 자리에 두 번 적혀 세지 않은 구멍의 수 */
  twins: number;
  shift: readonly number[];
  mute: readonly string[];
}

/** 같은 자리로 보는 거리(m) */
const SAME = 5e-3;
/** 바닥판의 윗면과 층 높이가 이 안이면 그 층의 바닥이다 */
const NEAR = 0.6;
const DRAWN = /^Ifc(Wall|Column|Slab|Beam|Member|Footing|Roof|Pile|BuildingElement|Stair|Ramp|Plate|CurtainWall|Covering|BuiltElement|DeepFoundation)/;

/** 보온의 자리를 덮은 관의 자리에 합친다. tops는 [파일, 보온]마다 덮은 관 */
function wrapped(r: PassResult, over: ReadonlyMap<string, ExpressId>): { list: PassRow[]; wraps: Map<PassRow, Wrap> } {
  const wraps = new Map<PassRow, Wrap>();
  if (!over.size) return { list: r.list, wraps };
  const key = (e: number): string => `${r.file[e]!} ${r.id[e]!}`;
  const host = (e: number): ExpressId | undefined => over.get(key(e));
  const clad = new Set([...over].map(([k, id]) => `${k.split(' ')[0]!} ${id}`));
  const list: PassRow[] = r.list.filter((x) => host(x.run) === undefined);
  const by = new Map<string, number[]>();
  list.forEach((x, i) => [x.run, x.also].forEach((e) => e >= 0 && ((k) => by.get(k)?.push(i) ?? by.set(k, [i]))(`${x.part} ${key(e)}`)));
  const met = new Set<number>();
  for (const x of r.list) {
    const id = host(x.run);
    if (id === undefined) continue;
    const far = (i: number): number => Math.hypot(...list[i]!.at.map((v, k) => v - x.at[k]!));
    const i = (by.get(`${x.part} ${r.file[x.run]!} ${id}`) ?? []).filter((i) => !met.has(i) && far(i) < Math.max(x.w, x.h)).sort((a, b) => far(a) - far(b))[0];
    // 관은 지나지 않고 보온만 지난 자리는 그대로 둔다
    if (i === undefined) {
      list.push(x);
      continue;
    }
    met.add(i);
    const pipe = list[i]!;
    const thick = pipe.dia && x.dia ? (x.dia - pipe.dia) / 2 : Math.min(x.w - pipe.w, x.h - pipe.h) / 2;
    if (thick < 5e-4) continue;
    const { run, also, doubt } = pipe;
    list[i] = { ...x, run, also, ...(doubt ? { doubt, state: 'unsure' as const } : {}) };
    wraps.set(list[i]!, { thick });
  }
  list.forEach((x, i) => !met.has(i) && clad.has(key(x.run)) && wraps.set(x, { stops: true }));
  return { list, wraps };
}

/** 같은 자리에 두 번 적힌 것을 뺀다. 앞 파일의 부재에 난 것이 남는다 */
function single(r: PassResult, list: readonly PassRow[]): PassRow[] {
  const by = new Map<string, PassRow[]>();
  const cell = (x: PassRow, d: readonly number[]): string => x.at.map((v, k) => Math.round(v / 0.05) + d[k]!).join();
  const steps = [-1, 0, 1].flatMap((a) => [-1, 0, 1].flatMap((b) => [-1, 0, 1].map((c) => [a, b, c])));
  const files = (x: PassRow): [number, number] => [r.file[x.part]!, r.file[x.run]!];
  const kept = new Set<PassRow>();
  for (const x of [...list].sort((a, b) => files(a)[0] - files(b)[0] || files(a)[1] - files(b)[1])) {
    const [p, q] = files(x);
    const twin = steps.some((d) => by.get(cell(x, d))?.some((y) => ((f) => f[0] !== p || f[1] !== q)(files(y)) && (y.part === x.part || files(y)[0] !== p) && (y.run === x.run || files(y)[1] !== q) && Math.hypot(...y.at.map((v, k) => v - x.at[k]!)) <= SAME && Math.abs(y.t - x.t) <= SAME && Math.abs(y.n.reduce((s, v, k) => s + v * x.n[k]!, 0)) > 0.9998 && Math.abs(y.w - x.w) <= SAME && Math.abs(y.h - x.h) <= SAME));
    if (twin) continue;
    kept.add(x);
    ((k) => by.get(k)?.push(x) ?? by.set(k, [x]))(cell(x, [0, 0, 0]));
  }
  return list.filter((x) => kept.has(x));
}

/** 여유를 고를 갈래: 관이면 그 갈래, 이음쇠 · 밸브 · 기구면 클래스에서 */
const kindOf = ({ kind, cls }: Pick<ServiceFact, 'kind' | 'cls'>): HoleKind | undefined => (kind === 'pipe' || kind === 'duct' ? kind : kind === 'carrier' || kind === 'cable' || /^IfcCable/.test(cls) ? 'cable' : /^Ifc(Duct|Damper|AirTerminal)/.test(cls) ? 'duct' : /^Ifc(Pipe|Valve)/.test(cls) ? 'pipe' : undefined);

/** 처음 연 파일과 보이는 겹친 파일에서 모두 찾는다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function holesIn(host: CutHost, stopped: () => boolean): Promise<HolesFound | null> {
  const { builder, client, index, tree } = host;
  const over = host.over?.names.length ? host.over : undefined;
  const files: ClashFile[] = [
    { k: 0, name: '', client: client as ClashFile['client'], tree, meshes: builder.meshes, box: (id) => builder.products.get(id)?.bbox, failed: 0, place: () => ({ index }) },
    ...(over?.piercing(index.shift) ?? []),
  ];
  const got = await askTies(files, stopped);
  if (!got?.tied[0]) return null;
  const cover = new Map<string, ExpressId>();
  got.tied.forEach((t, f) => {
    const kinds = got.kinds[f]!;
    for (let i = 0; i + 2 < (t?.pairs.length ?? 0); i += 3) {
      const [on, id, why] = t!.pairs.subarray(i, i + 3) as unknown as [number, number, number];
      if (why !== TIED.cover || !((kinds.get(on) ?? 0) & TIE.MEP) || !((kinds.get(id) ?? 0) & TIE.COVER)) continue;
      cover.set(`${f} ${id}`, on);
      kinds.set(id, TIE.MEP);
    }
  });
  const all = await inTurns(findPasses(files, got.parts, got.tied, got.kinds, { files: 'all', classes: ['@mep', '@built'] }, () => undefined), () => undefined, stopped);
  if (!all) return null;
  const { list, wraps } = wrapped(all, cover);
  const once = single(all, list);
  const [own, more] = await Promise.all([client.services({ stopped }).catch(() => null), over ? over.services({ stopped }) : []]);
  if (stopped()) return null;
  const systems = new Map([own, ...more].flatMap((l, f) => (l?.services ?? []).map((s) => [drawnId(f, s.id), s.systems.filter((n) => n.trim())] as const)));

  const kinds = new Map([own, ...more].flatMap((l, f) => (l?.services ?? []).flatMap((s) => ((k) => (k ? [[drawnId(f, s.id), k] as const] : []))(kindOf(s)))));
  const id = (e: number): ExpressId => drawnId(all.files[all.file[e]!]!.k, all.id[e]!);
  const guids = new Map<ExpressId, string>();
  const asked = [...new Set(once.flatMap((x) => [x.part, x.run, x.also, x.ask].filter((e) => e >= 0)))];
  for (const [f, { client: ask }] of files.entries()) {
    const list = asked.filter((e) => all.file[e] === f);
    const names = list.length ? await ask.query<string[]>({ q: 'guids', ids: Uint32Array.from(list, (e) => all.id[e]!) }).catch((): string[] => []) : [];
    list.forEach((e, i) => guids.set(id(e), names[i] ?? ''));
  }
  if (stopped()) return null;

  const floorOf = floorsBy(host, over);
  const scene = over ? over.scene(builder) : builder;
  const className = (id: ExpressId): string => (fileOf(id) ? over!.className(id) : ((n) => (n >= 0 ? tree.className(n) : ''))(tree.nodeOf(id)));
  const solids = planElements(scene.products, scene.meshes, (id) => DRAWN.test(className(id)), className);
  const site = [index.grids ?? [], ...(over?.piercing(index.shift) ?? []).map((f) => f.place!().index.grids ?? [])];
  const axes = site.find((g) => g.some((x) => x.axes.some((a) => a.tag.trim()))) ?? [];
  return {
    r: { ...all, list: once },
    wraps,
    whom: (e) => ((x) => ({ id: id(e), name: x.name, cls: x.cls }))(named(all, e)),
    own: (e) => all.own(e).map((p) => drawnId(all.files[all.file[e]!]!.k, p)),
    floorOf: (x, slab) => {
      const own = floorOf(id(x.part));
      const list = floorOf.all.filter((f) => Number.isFinite(f.z) && (!own?.house || f.house === own.house)).sort((a, b) => a.z - b.z);
      if (slab) {
        // 두께 가운데에서 판의 윗면까지
        const top = x.at[2] + (x.t / 2) * Math.abs(x.n[2]);
        const best = list.reduce<JoineryFloor | null>((m, f) => (Math.abs(f.z - top) <= NEAR && (!m || Math.abs(f.z - top) < Math.abs(m.z - top)) ? f : m), null);
        if (best) return best;
      }
      // 여러 층을 지나는 벽: 자리가 위층의 바닥을 넘었으면 그 층이다
      const next = own && list.find((f) => f.z > own.z + SAME);
      return !own || (next && x.at[2] >= next.z) ? (list.filter((f) => f.z <= x.at[2]).at(-1) ?? own ?? list[0] ?? null) : own;
    },
    systems,
    kinds,
    guids,
    axes: axes.flatMap((g) => g.axes.map(({ tag, points }) => ({ tag, points }))),
    solids,
    twins: list.length - once.length,
    shift: index.shift,
    mute: over ? over.names.filter((_, i) => !got.tied[i + 1]) : [],
  };
}
