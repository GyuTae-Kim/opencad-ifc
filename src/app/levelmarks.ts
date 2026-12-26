/**
 * 단면 DXF의 층 높이(73차, 순수 — DOM 없음): 세로로 자른 단면의 바깥에 층마다의 이름과 높이, 층 사이의 치수, 맨 아래층에서 맨 위층까지의 치수를 놓는다.
 * 앱은 메뉴의 「DXF에 치수 넣기」를 켰을 때만 부른다(dxf.ts cutDxf). 치수 줄의 꼴은 벽 치수와 같다(chains.ts).
 *
 * - 자리는 층 바닥의 모형 높이(층 목록 · 층 평면과 같은 셈 — 모델의 storeyHeights)이고, 도면의 세로 좌표가 모형의 높이라 그대로 놓인다. 도면에 그린 바닥판에서 재지 않는다
 * - 적는 값은 파일의 Elevation이다. 명세(IfcBuildingStorey)의 Elevation은 건물의 0.00에서 잰 높이라 모형의 높이와 기준이 다를 수 있으므로, 건물마다 기준 하나(datum)를 정해 모든 층에 같게 쓴다:
 *   그래서 두 층에 적은 값의 차이는 늘 도면에서 잰 거리와 같다. 기준은 1 m 넘게 떨어진 층이 둘 넘게 함께 가리키는 것이고(해발로 적은 파일도 적힌 값 그대로), 그런 것이 없으면
 *   명세의 뜻대로 건물의 배치다(단위를 잘못 적었거나 모두 0으로 둔 파일). 그 기준에서 어긋난 층은 놓인 자리의 높이를 적고 센다(moved)
 *   (IFC4.3 문서의 IfcBuildingStorey를 읽음: Elevation은 알리는 값이고 자리는 배치가 정한다. 마감 바닥인지 구조 바닥인지는 말하지 않는다. IFC4.3이 대신 쓰라는 Pset_BuildingStoreyCommon의 두 높이는 읽지 않는다)
 * - 결정(2026-12-25): 층의 높이에 그 층의 것이 없으면 놓지 않고 센다(unknown) — 틀린 높이를 적는 것이 가장 나쁘다. 벽 · 기둥 · 문 · 방의 밑이나 바닥판이 0.5 m 안에 있어야 하고(fits),
 *   설비만 든 층은 층의 자리에 걸치면 되고, 윗층의 바닥판만 든 층은 같은 높이에 바닥이 있는 다른 층이 없으면 된다. 요소가 하나도 없는 층(지붕층)은 건물이 한 줄이고 어긋난 층이 없고 다른 층과 1 m 넘게 떨어져 있고 그 높이에 다른 층의 바닥판이나 벽의 끝이 있을 때만 놓는다
 * - 자른 바닥판의 윗면이 층 높이와 1 mm 넘게 다르면(마감 두께) 그대로 두고 수와 가장 큰 차이를 말한다(off). 마감을 따로 그려 그 윗면이 맞으면 다르지 않다
 * - 결정(2026-12-25): 바닥판의 두께와 천장 아래의 높이는 줄로 놓지 않는다. 한 단면에 두께와 윗면이 다른 바닥판이 여럿 걸리는데(단차, 계단참, 발코니), 바깥의 줄은 어느 바닥판을 잰 것인지 보이지 못한다
 * - 어느 층을 놓는지: 이 단면에서 잘린 층과, 요소가 없는 데(트인 홀)를 지났지만 앞뒤로 요소가 있는 층. 너머로만 보이는 층은 다른 동일 수 있어 놓지 않고 센다(behind).
 *   아무 층도 자르지 않은 면(입면도)이면 보이는 쪽의 층 모두. 섹션 박스면 상자의 위아래 안에 든 층만
 * - 묶음: 도면의 가로에서 겹쳐 선 층들끼리 한 줄이다(stacks). 층의 높이가 다른 두 동이나 반 층씩 어긋난 건물을 한 줄에 섞으면 층 사이의 치수가 어느 동의 것도 아니게 된다.
 *   층의 높이가 같은 동은 한 줄로 합쳐 이름을 함께 적는다. 줄이 하나면 단면의 왼쪽, 둘이면 양쪽이고, 더 있으면 동 사이에 자리가 있을 때만 놓는다(없으면 센다 — crammed).
 *   건물이 다르면 줄마다 위에 건물의 이름을 적는다
 * - 맨 위층 위(76차): 파일에 지붕층이 없으면 맨 위층의 층고를 말하는 것이 없었다. 그 건물의 가장 높은 층 위에 자른 지붕 바닥판(IfcSlab · IfcRoof)이 있고, 평평한 윗면 하나가 그 층이 차지하는 너비의 반 넘게 덮고,
 *   그 위를 다시 덮는 것이 없으면 그 윗면의 높이를 「지붕 바닥판 윗면」이라고 적어 줄을 잇는다. 이것만은 층의 자리가 아니라 도면에서 잰 값이다. 기운 지붕처럼 높이를 하나로 말할 수 없으면 놓지 않고 센다(odd)
 * - 입면도의 지붕(85차): 자른 바닥판이 없으므로 지붕 바닥판(IfcSlab · IfcRoof)의 위를 보는 면에서 잰다. 평평하면 위와 같은 규칙으로 「지붕 바닥판 윗면」이고, 0.3 m 넘게 기울었으면 가장 높은 지붕의
 *   아래 끝을 「처마」, 위 끝을 「용마루」(한쪽으로만 기울었으면 「지붕의 높은 끝」)라고 적는다. 기운 지붕의 두 높이는 그 자리가 이 입면도에 보일 때만이다(뒤에 가려진 처마의 높이를 적으면 어느 것인지 알 수 없다).
 *   법의 처마 높이(지붕틀을 받치는 벽이나 깔도리의 위 끝)와는 다르다: 지붕의 윗면을 잰 값이다
 * - 이웃한 층이 가까우면(구조 바닥과 마감 바닥을 다른 층으로 적은 파일) 글을 위아래로 벌리고 꺾은 선으로 잇는다. 세모와 선의 첫머리는 늘 참된 높이에 있다
 * - 일의 양: 요소의 수, 도면의 선의 수 × 줄의 수, 줄마다 층의 수 × 바닥판 윗면의 수
 */
import type { ExpressId, StoreyHeight } from '../contracts';
import { TREE_SPATIAL } from '../contracts';
import { loopArea } from './beyond';
import { chainsOf, DIM, FIRST, GAP, spread } from './chains';
import { climber, sayAt } from './footinch';
import { soup } from './ductgauge';
import { cutSide, DRAWING_AXES, drawingSign, overlaps, type CutElement, type CutOptions, type PlanCut, type PlanLine } from './plancut';
import { PLAIN, type Lettering, type TextLine } from './roomtext';
import { uiText } from './screen';
import type { TreeModel } from './tree';

/** 그린 층 높이의 수와 층 사이 치수의 수, 적힌 높이가 놓인 자리와 다른 층(moved) · 바닥판의 윗면이 다른 층(off, 가장 큰 차이 most m) · 놓지 않은 층(unknown · behind) · 놓지 않은 동(crammed), 지붕 바닥판의 윗면을 적은 줄(roofs)과 적지 못한 줄(odd — 있을 때만) */
export interface LevelCounts {
  marks: number;
  values: number;
  moved: number;
  off: number;
  most: number;
  unknown: number;
  behind: number;
  crammed: number;
  roofs?: number;
  odd?: number;
  /** 입면도에 적은 처마와 용마루의 수(85차 — 있을 때만) */
  crests?: number;
}

/** 층 사이 치수(dims)와 층 높이 표시(tags — 세모와 선, 이름과 높이) */
export interface LevelMarks {
  dims: { layer: string; lines: PlanLine[]; texts: TextLine[] };
  tags: { layer: string; lines: PlanLine[]; texts: TextLine[] };
  counts: LevelCounts;
}

/** 요소가 어느 층에 들었는지(겹쳐 든 층이면 모두), 건물에 든 것인지(대지에 바로 든 지형 · 나무가 아닌지) */
export interface Floors {
  ids: readonly ExpressId[];
  of(id: ExpressId): ExpressId[];
  housed(id: ExpressId): boolean;
}
export function floorsOf(storeys: readonly { id: ExpressId }[], tree: TreeModel): Floors {
  const ids = storeys.map((s) => s.id);
  const known = new Set(ids);
  const over = (id: ExpressId): number[] => {
    const out: number[] = [];
    for (let n = tree.nodeOf(id); n >= 0; n = tree.t.parent[n]!) out.push(n);
    return out;
  };
  return {
    ids,
    of: (id) => over(id).flatMap((n) => (known.has(tree.t.ids[n]!) ? [tree.t.ids[n]!] : [])),
    housed: (id) => over(id).some((n) => tree.t.ids[n]! > 0 && tree.t.flags[n]! & TREE_SPATIAL && !/^Ifc(Site|Project)$/.test(tree.className(n))),
  };
}

export { spread } from './chains';

const LAYER = 'IfcBuildingStorey';
/** 도면의 것과 같은 높이로 보는 차이, 층의 바닥으로 보는 차이, 요소가 없는 층이 다른 층에서 떨어져야 하는 거리(m) */
const SAME = 1e-3;
/** 한 표시로 합치는 층들의 높이 차이(m) — 도면 좌표를 적는 자리 */
const HAIR = 1e-5;
const NEAR = 0.5;
/** 층의 바닥에서 이보다 낮은 바닥판은 지붕이 아니라 계단참이나 단이다(m) */
const ROOF = 1.8;
/** 이보다 높낮이가 크면 기운 지붕이고(m), 위를 보는 면으로 보는 법선의 세로 성분 */
const PITCH = 0.3;
const UPWARD = 0.02;
const APART = 1;
/** 바닥판(위아래 어디든)과, 바닥에 서는 것(밑)의 클래스 */
const FLAT = /^Ifc(Slab|Roof|Footing|Stair|Ramp)/;
const STANDS = /^Ifc(Wall|Column|CurtainWall|Door|Space|Furni)/;
/** 세모의 반 너비와 높이, 줄에서 글까지, 벌린 글까지 꺾은 길이(m) */
const [WING, RISE, STEM, SLANT] = [0.1, 0.17, 0.35, 0.2];

type P2 = [number, number];
/** 층에 든 요소의 위아래(모형 높이 m) */
interface Held {
  kind: 'flat' | 'stands' | '';
  lo: number;
  hi: number;
}

/**
 * 높이 p가 이 층의 바닥일 수 있는지(맨 위 주석): 2면 거기 바닥이나 벽이 있고, 1이면 윗층의 바닥판만 들어 어긋나지는 않는다.
 * next는 다음 층의 높이(모르면 Infinity), vague면 어디에도 적히지 않은 높이(건물의 0.00으로 본 것)라 바닥이 꼭 거기 있어야 한다
 */
function fits(own: readonly Held[], p: number, next: number, vague: boolean): 0 | 1 | 2 {
  const flats = own.filter((e) => e.kind === 'flat');
  const stands = own.filter((e) => e.kind === 'stands');
  const near = vague ? 5 * SAME : NEAR;
  if (stands.some((e) => Math.abs(e.lo - p) <= near) || flats.some((e) => e.lo <= p + near && e.hi >= p - near)) return 2;
  if (stands.length || vague || next === Infinity) return 0;
  if (flats.length) return flats.some((e) => e.lo <= next + NEAR && e.hi >= next - NEAR) ? 1 : 0;
  // 설비만 든 층
  return own.some((e) => e.lo <= next + NEAR && e.hi >= p - NEAR) ? 2 : 0;
}

/** 층 하나: 모형 높이 p(모르면 NaN)와 적을 값(m) */
interface Level {
  id: ExpressId;
  name: string;
  p: number;
  value: number;
  moved: boolean;
  house: ExpressId;
  hall: string;
  /** 요소가 하나도 없는 층 */
  bare: boolean;
}

/** 건물 하나의 층들의 높이와 적을 값(맨 위 주석) */
function levelsOf(list: readonly StoreyHeight[], held: ReadonlyMap<ExpressId, readonly Held[]>): Level[] {
  const zs = [...new Set(list.map((h) => h.z).filter(Number.isFinite))].sort((a, b) => a - b);
  const tall = zs.length > 1 ? zs.slice(1).reduce((m, z, i) => Math.max(m, z - zs[i]!), 0) : Infinity;
  // 층이 하나뿐인 건물은 견줄 다음 층이 없다
  const next = (p: number): number => zs.find((z) => z > p + NEAR) ?? (list.length > 1 ? p + tall : p + 5);
  const seen = list.map((h) => {
    const own = held.get(h.id) ?? [];
    const vague = !h.placed && Number.isNaN(h.said);
    const sure = (p: number): number => (Number.isFinite(p) ? (own.length ? fits(own, p, next(p), vague) : vague ? 0 : 2) : 0);
    const p = [h.z, h.said].find(sure) ?? NaN;
    return { h, bare: !own.length, p, weak: sure(p) === 1 };
  });
  // 윗층의 바닥판만 든 층이 바닥이 있는 다른 층과 같은 높이면, 높이를 잘못 적은 지붕층일 수 있다
  for (const s of seen) if (s.weak && seen.some((o) => !o.weak && !o.bare && Math.abs(o.p - s.p) < APART)) s.p = NaN;
  const broken = seen.some((s) => !s.bare && Number.isNaN(s.p));
  if (broken) for (const s of seen) if (s.bare) s.p = NaN;
  // 적힌 값의 기준마다, 그 기준을 가리키는 높이의 수. 1 m 안에 모인 층들은 하나로 센다: 단위를 잘못 적은 파일에서 높이가 비슷한 두 동의 층은 저절로 같은 기준을 가리킨다
  const bases: { at: number; n: number; last: number }[] = [];
  for (const { h, p } of seen.filter((s) => Number.isFinite(s.p - s.h.said)).sort((a, b) => a.p - b.p)) {
    const at = p - (h.said - h.base);
    const b = bases.find((x) => Math.abs(x.at - at) <= SAME);
    if (!b) bases.push({ at, n: 1, last: p });
    else if (p - b.last >= APART) (b.n++, (b.last = p));
  }
  const most = bases.reduce((m, b) => Math.max(m, b.n), 0);
  const best = bases.filter((b) => b.n === most);
  const datum = most > 1 && best.length === 1 ? best[0]!.at : list[0]!.base;
  return seen.map(({ h, p, bare }) => ({ id: h.id, name: h.name || `#${h.id}`, p, value: p - datum, moved: Number.isFinite(h.said) && Math.abs(p - (h.said - h.base) - datum) > SAME, house: h.house, hall: h.hall || (h.house ? `#${h.house}` : ''), bare }));
}

/** 도면에서 차지하는 네모(m) */
type Box = [x0: number, y0: number, x1: number, y1: number];
const grown = (b: Box | undefined, [x0, y0, x1, y1]: Box): Box => (b ? [Math.min(b[0], x0), Math.min(b[1], y0), Math.max(b[2], x1), Math.max(b[3], y1)] : [x0, y0, x1, y1]);

/** 겹쳐 선 층들의 묶음: 가로로 이어진 구간마다 거기 있는 층들 가운데 더 큰 묶음에 들지 않는 것. 처마나 발코니만큼(끝에서 1 m) 겹친 것은 겹친 것으로 보지 않는다 */
function stacks(list: readonly { level: Level; box: Box }[]): { levels: Level[]; at: number }[] {
  const ends = list.flatMap(({ level, box }) => {
    const d = Math.min(1, (box[2] - box[0]) / 4) - 1e-6;
    return [{ x: box[0] + d, on: true, level }, { x: box[2] - d, on: false, level }];
  });
  ends.sort((a, b) => a.x - b.x || Number(b.on) - Number(a.on));
  const out: { levels: Level[]; at: number }[] = [];
  const live = new Set<Level>();
  // 들어온 뒤 처음 나가는 자리에서만 묶음이 가장 크다
  ends.forEach(({ x, on, level }, i) => {
    if (on) return void live.add(level);
    if (ends[i - 1]!.on) out.push({ levels: [...live], at: (ends[i - 1]!.x + x) / 2 });
    live.delete(level);
  });
  return out;
}

/** 한 줄에 놓을 높이 하나와 거기 있는 층들 */
interface Row {
  p: number;
  value: number;
  /** 비었고 notes도 없으면 지붕 바닥판의 윗면 */
  levels: Set<Level>;
  /** 같은 높이의 처마 · 용마루(85차) */
  notes?: string[];
}
interface Column {
  rows: Row[];
  /** 도면의 가로에서 이 묶음이 선 자리 */
  at: number;
  /** 묶음의 층들이 차지하는 네모 */
  box: Box;
  /** 맨 위층 위의 지붕 바닥판 윗면들(높이를 하나로 말할 수 없으면 NaN). 합친 묶음이면 여럿 */
  roofs: number[];
  /** 기운 지붕의 처마와 용마루(85차) */
  crests: { p: number; name: string }[];
}

function rowsOf(levels: readonly Level[]): Row[] {
  const out: Row[] = [];
  for (const l of [...levels].sort((a, b) => a.p - b.p)) {
    const last = out[out.length - 1];
    if (last && l.p - last.p <= HAIR) last.levels.add(l);
    else out.push({ p: l.p, value: l.value, levels: new Set([l]) });
  }
  return out;
}

/** 다른 묶음의 이어진 한 토막과 높이와 값이 모두 같은 묶음은 거기에 합친다. 왼쪽부터 늘어놓는다 */
function merged(columns: readonly Column[]): Column[] {
  const out: Column[] = [];
  const same = (a: Row, b: Row | undefined): boolean => !!b && Math.abs(a.p - b.p) <= HAIR && Math.abs(a.value - b.value) <= HAIR;
  for (const c of [...columns].sort((a, b) => b.rows.length - a.rows.length)) {
    const first = (o: Column): number => o.rows.findIndex((r) => same(c.rows[0]!, r));
    const host = out.find((o) => first(o) >= 0 && c.rows.every((r, i) => same(r, o.rows[first(o) + i])));
    if (!host) {
      out.push(c);
      continue;
    }
    c.rows.forEach((r, i) => r.levels.forEach((l) => host.rows[first(host) + i]!.levels.add(l)));
    [host.at, host.box] = [Math.min(host.at, c.at), grown(host.box, c.box)];
    host.roofs.push(...c.roofs);
    host.crests.push(...c.crests);
  }
  return out.sort((a, b) => a.at - b.at);
}

/** 이름들(같은 이름은 한 번) */
const joined = (names: Iterable<string>): string => [...new Set(names)].filter(Boolean).join(' · ');

/** 세로로 자른 단면의 층 높이를 1:100 크기로 놓는다(levelSurvey) */
export const levelMarks = (plan: Parameters<typeof levelSurvey>[0] & Pick<PlanCut, 'grids'>, ...rest: Rest): LevelMarks => levelSurvey(plan, ...rest)(plan.grids);
type Rest = Parameters<typeof levelSurvey> extends [unknown, ...infer R] ? R : never;

/**
 * 세로로 자른 단면(plan)의 층 높이: 층의 높이와 묶음을 한 번 정하고, 격자와 글자의 크기를 받아 놓는 함수를 돌려준다(75차 — 종이에는 축척마다 다시 놓는다).
 * elements는 자른 요소들(cut의 틀), all은 숨긴 것까지 모든 요소의 장면 상자, fills는 켜로 나누기 전의 해치 영역, digits는 도면 좌표의 소수 자리(dxf.ts coordDecimals)
 */
export function levelSurvey(
  plan: Pick<PlanCut, 'elements' | 'beyond'>,
  fills: NonNullable<PlanCut['fills']>,
  elements: readonly CutElement[],
  all: Iterable<readonly [ExpressId, { bbox: ArrayLike<number> }]>,
  layer: (id: ExpressId) => string,
  heights: readonly StoreyHeight[],
  floors: Floors,
  cut: CutOptions,
  digits: number,
): (grids: PlanCut['grids'], pen?: Lettering) => LevelMarks {
  const k = cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1;
  const { clip } = cut;
  const up = cut.shift[2] ?? 0;
  let unknown = 0;

  // 층마다 든 요소들의 위아래와, 건물마다의 층 높이
  const held = new Map<ExpressId, Held[]>(floors.ids.map((id) => [id, []]));
  for (const [id, { bbox }] of all) {
    if (!(bbox[5]! >= bbox[2]!)) continue;
    const cls = layer(id);
    for (const s of floors.of(id)) held.get(s)!.push({ kind: FLAT.test(cls) ? 'flat' : STANDS.test(cls) ? 'stands' : '', lo: bbox[2]! + up, hi: bbox[5]! + up });
  }
  const houses = new Map<ExpressId, StoreyHeight[]>();
  for (const h of heights) houses.get(h.house)?.push(h) ?? houses.set(h.house, [h]);

  // 층마다 도면에서 차지하는 네모: 잘린 선, 자르지 않았으면 평면이 지나는 요소들의 상자
  const hollow = new Set(elements.filter((e) => e.empty).map((e) => e.id));
  const boxOf = (l: PlanLine): Box => l.points.reduce<Box>((b, v, i) => ((b[i % 2] = Math.min(b[i % 2]!, v * k)), (b[2 + (i % 2)] = Math.max(b[2 + (i % 2)]!, v * k)), b), [Infinity, Infinity, -Infinity, -Infinity]);
  const drawn = (list: PlanCut['beyond']): Map<ExpressId, Box> => {
    const m = new Map<ExpressId, Box>();
    for (const e of list ?? []) if (!hollow.has(e.id)) for (const s of floors.of(e.id)) for (const l of e.lines) m.set(s, grown(m.get(s), boxOf(l)));
    return m;
  };
  const past = drawn(plan.beyond);
  const shown = drawn(plan.elements);
  // 아무 층도 자르지 않은 면은 입면도다: 보이는 쪽에 요소가 있는 층 모두(커튼월에 가린 층까지)
  const facade = !shown.size;
  const axis = cut.axis!;
  const [ua, va] = DRAWING_AXES[axis]!;
  const far = cut.z - cutSide(cut) * (cut.depth ?? Infinity);
  const wide = new Map<ExpressId, number[]>();
  for (const { id, bbox: b, empty } of elements) {
    if (!b || empty || (clip && !overlaps(b, clip, ua, va)) || (facade && !(b[axis]! < Math.max(cut.z, far) && b[axis + 3]! > Math.min(cut.z, far)))) continue;
    for (const s of floors.of(id)) if (!shown.has(s)) wide.set(s, (wide.get(s) ?? [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]).map((v, i) => (i < 3 ? Math.min(v, b[i]!) : Math.max(v, b[i]!))));
  }
  for (const [s, b] of wide) {
    if (!facade && !(b[axis]! < cut.z && b[axis + 3]! > cut.z)) continue;
    const at = (v: number): number => (v + (cut.shift[ua] ?? 0)) * drawingSign(cut);
    const [p, q] = [at(clip ? Math.max(b[ua]!, clip[0]) : b[ua]!), at(clip ? Math.min(b[ua + 3]!, clip[2]) : b[ua + 3]!)];
    shown.set(s, [Math.min(p, q), b[va]! + up, Math.max(p, q), b[va + 3]! + up]);
  }
  const inBox = (p: number): boolean => Number.isFinite(p) && (!clip || (p >= clip[1] + up - SAME && p <= clip[3] + up + SAME));

  /** 장면의 가로 구간을 도면의 것으로(m) */
  const acrossOf = (a: number, b: number): [number, number] => ((p, q): [number, number] => [Math.min(p, q), Math.max(p, q)])(...([a, b].map((v) => (v + (cut.shift[ua] ?? 0)) * drawingSign(cut)) as [number, number]));
  // 자른 바닥판의 윗면(가로 변 가운데 속이 아래인 것)과, 자른 바닥판과 지붕이 차지하는 네모
  const tops: { y: number; x0: number; x1: number; slab: boolean; id: ExpressId }[] = [];
  const decks: { id: ExpressId; box: Box }[] = [];
  for (const e of fills) {
    if (!/^Ifc(Slab|Covering|Roof)/.test(e.layer)) continue;
    const slab = !/^IfcCovering/.test(e.layer);
    for (const [p] of e.regions) {
      const ccw = loopArea(p!) > 0;
      if (slab) decks.push({ id: e.id, box: boxOf({ points: p!, closed: true }) });
      for (let i = 0, j = p!.length - 2; i < p!.length; j = i, i += 2) {
        const [x0, y0, x1, y1] = [p![j]! * k, p![j + 1]! * k, p![i]! * k, p![i + 1]! * k];
        if (Math.abs(y1 - y0) <= SAME / 10 && Math.abs(x1 - x0) >= 0.3 && x1 < x0 === ccw) tops.push({ y: y1, x0: Math.min(x0, x1), x1: Math.max(x0, x1), slab, id: e.id });
      }
    }
  }
  /** 입면도의 지붕이 될 것들: 위를 보는 면의 가장 낮은 데와 높은 데, 한쪽으로만 기울었는지 */
  const pitched: { id: ExpressId; lo: number; hi: number; x: P2; one: boolean }[] = [];
  const crowns: { tops: typeof tops; decks: typeof decks } = { tops: [], decks: [] };
  /** 「입면도 저장」의 것만이다. 섹션 박스를 밖으로 벌려 저장한 면은 전과 같다 */
  const roofed = facade && !!cut.facade;
  if (roofed)
    for (const e of elements) {
      const { id, layer: cls, bbox: b, empty } = e;
      if (!b || empty || !/^Ifc(Slab|Roof)/.test(cls)) continue;
      const x = acrossOf(b[ua]!, b[ua + 3]!);
      crowns.decks.push({ id, box: [x[0], b[2]! + up, x[1], b[5]! + up] });
      const { P, T } = soup(e);
      let [lo, hi, way]: [number, number, number[] | null] = [Infinity, -Infinity, null];
      let one = true;
      for (let i = 0; i + 2 < T.length; i += 3) {
        const [p, q, r] = [T[i]!, T[i + 1]!, T[i + 2]!];
        const [a, c] = [q, r].map((o) => [P[o]! - P[p]!, P[o + 1]! - P[p + 1]!, P[o + 2]! - P[p + 2]!]) as [number[], number[]];
        const n: [number, number, number] = [a[1]! * c[2]! - a[2]! * c[1]!, a[2]! * c[0]! - a[0]! * c[2]!, a[0]! * c[1]! - a[1]! * c[0]!];
        const l = Math.hypot(...n);
        if (!(n[2]! > UPWARD * l) || !l) continue;
        const zs = [P[p + 2]!, P[q + 2]!, P[r + 2]!];
        [lo, hi] = [Math.min(lo, ...zs), Math.max(hi, ...zs)];
        way ??= n.map((v) => v / l);
        one &&= n.every((v, j) => Math.abs(v / l - way![j]!) < 0.01);
        if (Math.max(...zs) - Math.min(...zs) <= SAME / 10) {
          const us = [P[p + ua]!, P[q + ua]!, P[r + ua]!];
          const [x0, x1] = acrossOf(Math.min(...us), Math.max(...us));
          crowns.tops.push({ y: zs[0]! + up, x0, x1, slab: true, id });
        }
      }
      if (hi - lo >= PITCH) pitched.push({ id, lo: lo + up, hi: hi + up, x, one });
    }
  /** 가로 구간들이 [x0, x1]을 덮는 길이가 그 반이 넘는지 */
  const mostly = (list: readonly { x0: number; x1: number }[], x0: number, x1: number): boolean => {
    let [sum, at] = [0, x0];
    for (const s of [...list].sort((p, q) => p.x0 - q.x0)) (sum += Math.max(0, Math.min(s.x1, x1) - Math.max(s.x0, at))), (at = Math.max(at, s.x1));
    return sum > (x1 - x0) / 2;
  };
  /** 요소가 층 top의 건물에 든 것인지 */
  const inHouse = (top: Level) => (id: ExpressId): boolean => {
    const of = floors.of(id);
    return of.length ? of.some((s) => known.get(s)?.house === top.house) : floors.housed(id);
  };
  /** 도면에 그 요소의 그 높이가 보이는지 */
  const drawnAt = (id: ExpressId, y: number): boolean => !!plan.beyond?.some((e) => e.id === id && e.lines.some((l) => l.points.some((v, i) => i % 2 && Math.abs(v * k - y) <= SAME)));
  /** 맨 위층 위의 기운 지붕의 처마와 용마루(맨 위 주석) */
  const crestOver = (top: Level, box: Box): Column['crests'] => {
    const mine = inHouse(top);
    const over = (a: number, b: number): boolean => Math.min(b, box[2]) - Math.max(a, box[0]) >= 0.3;
    const peak = pitched.reduce((m, d) => (d.hi > top.p && over(...d.x) && mine(d.id) ? Math.max(m, d.hi) : m), -Infinity);
    // 맨 위층을 덮은 것이 평평한 지붕이면, 곁에 겹쳐 보이는 낮은 동의 기운 지붕이다
    if (crowns.decks.some((d) => d.box[3] > peak + NEAR && over(d.box[0], d.box[2]) && mine(d.id))) return [];
    // 가장 높은 지붕을 이루는 것들: 두 면을 바닥판 둘로 적은 박공지붕
    const main = pitched.filter((d) => Math.abs(d.hi - peak) <= 0.05 && mine(d.id));
    if (!main.some((d) => drawnAt(d.id, d.hi))) return [];
    const eaves = main.filter((d) => drawnAt(d.id, d.lo)).map((d) => d.lo);
    return [...eaves.map((p) => ({ p, name: '처마' })), { p: peak, name: main.length === 1 && main[0]!.one ? '지붕의 높은 끝' : '용마루' }].map((r) => ({ ...r, p: Math.round(r.p * 1e4) / 1e4 }));
  };
  /** 맨 위층(top — 도면에서 box를 차지한다) 위의 지붕 바닥판 윗면(맨 위 주석). 지붕이 없으면 null, 있으나 높이를 하나로 말할 수 없으면 NaN */
  const roofOver = (top: Level, box: Box, { tops, decks }: typeof crowns): number | null => {
    const mine = inHouse(top);
    const over = decks.filter((d) => d.box[3] > top.p + ROOF && Math.min(d.box[2], box[2]) - Math.max(d.box[0], box[0]) >= 0.3 && mine(d.id));
    if (!over.length) return null;
    const flat: { y: number; list: typeof tops }[] = [];
    for (const t of tops.filter((x) => x.slab && x.y > top.p + ROOF && mine(x.id)).sort((p, q) => p.y - q.y)) {
      const last = flat[flat.length - 1];
      if (last && t.y - last.y <= SAME) last.list.push(t);
      else flat.push({ y: t.y, list: [t] });
    }
    const full = flat.filter((f) => mostly(f.list, box[0], box[2]));
    // 그 위를 다시 덮는 것이 있으면(기운 지붕 밑의 천장 바닥판) 지붕이 아니다
    const roof = full.length === 1 && !mostly(over.filter((d) => d.box[3] > full[0]!.y + NEAR).map((d) => ({ x0: d.box[0], x1: d.box[2] })), box[0], box[2]) ? full[0]!.y : NaN;
    return Math.round(roof * 1e4) / 1e4;
  };

  const columns: Column[] = [];
  const known = new Map<ExpressId, Level>();
  for (const list of houses.values()) {
    const levels = levelsOf(list, held);
    for (const l of levels) known.set(l.id, l);
    const here = levels.filter((l) => shown.has(l.id));
    if (!here.length) continue;
    unknown += here.filter((l) => Number.isNaN(l.p)).length;
    const own = here.filter((l) => inBox(l.p));
    const sets = own.length ? stacks(own.map((level) => ({ level, box: shown.get(level.id)! }))) : [];
    const whole = here.reduce<Box | undefined>((b, l) => grown(b, shown.get(l.id)!), undefined)!;
    // 요소가 없는 층: 다른 층에 담은 것이라도 그 높이에 바닥판이나 벽의 끝이 있어야 한다
    const stood = (p: number): boolean => list.some((h) => held.get(h.id)!.some((e) => (e.kind === 'flat' ? e.lo <= p + NEAR && e.hi >= p - NEAR : e.kind === 'stands' && (Math.abs(e.lo - p) <= NEAR || Math.abs(e.hi - p) <= NEAR))));
    for (const l of levels) {
      if (!l.bare || !(Number.isNaN(l.p) || inBox(l.p))) continue;
      if (!sets.length) sets.push({ levels: [], at: (whole[0] + whole[2]) / 2 });
      if (sets.length > 1 || sets[0]!.levels.some((o) => Math.abs(o.p - l.p) < APART) || !(l.p >= whole[1] - NEAR && l.p <= whole[3] + NEAR) || !stood(l.p)) unknown++;
      else sets[0]!.levels.push(l);
    }
    // 그 건물에서 가장 높은 층이 있는 묶음에만 지붕을 잇는다: 위층을 숨긴 단면에서 위층의 바닥판을 지붕이라고 하지 않는다. 놓지 않은 빈 층은 층으로 보지 않는다
    const peak = levels.reduce((m, l) => (l.p > m && (!l.bare || sets.some((s) => s.levels.includes(l))) ? l.p : m), -Infinity);
    for (const { levels: set, at } of sets) {
      if (!set.length) continue;
      const box = set.reduce<Box | undefined>((b, l) => (shown.has(l.id) ? grown(b, shown.get(l.id)!) : b), undefined) ?? whole;
      const top = set.reduce((a, l) => (l.p > a.p ? l : a));
      const over = top.p >= peak - HAIR ? (shown.get(top.id) ?? box) : null;
      const crests = over && roofed ? crestOver(top, over) : [];
      const roof = over && !crests.length ? roofOver(top, over, roofed ? crowns : { tops, decks }) : null;
      columns.push({ rows: rowsOf(set), at, box, roofs: roof === null ? [] : [roof], crests });
    }
  }
  const list = merged(columns);
  let odd = 0;
  for (const c of list) {
    // 처마가 맨 위층의 바닥보다 낮을 수 있다
    const top = c.rows[c.rows.length - 1]!;
    for (const { p, name } of c.crests) {
      if (!inBox(p)) continue;
      const row = c.rows.find((r) => Math.abs(r.p - p) <= SAME);
      if (row) (row.notes ??= []).push(name);
      else c.rows.push({ p, value: top.value + p - top.p, levels: new Set(), notes: [name] });
    }
    c.rows.sort((a, b) => a.p - b.p);
    const left = c.roofs.filter((y, i, l) => !l.slice(0, i).some((o) => Math.abs(o - y) <= SAME) && !c.rows.some((r) => Math.abs(r.p - y) <= SAME));
    if (!left.length) continue;
    if (left.length === 1 && left[0]! > top.p && inBox(left[0]!)) {
      // 낮은 동의 평평한 지붕이 높은 동의 처마와 용마루 사이에 올 수 있다: 차례를 다시 맞춘다(108차 — 맨 끝에 두어 치수가 「-420」이 되었다)
      c.rows.push({ p: left[0]!, value: top.value + left[0]! - top.p, levels: new Set() });
      c.rows.sort((a, b) => a.p - b.p);
    } else if (left.some((y) => Number.isNaN(y) || inBox(y))) odd++;
  }
  const halls = new Set(list.flatMap((c) => c.rows.flatMap((r) => Array.from(r.levels, (l) => l.house))));

  const places = Math.max(0, digits - 1);
  const signed = (v: number): string => sayAt(v / k, k, places, true);
  const meets = (a: Box, b: Box): boolean => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  /** 건물에 든 것의 선들. 입면도에서 자른 것은 땅 선뿐이고, 건물의 양쪽으로 조금만 나가므로 그것도 비킨다 */
  const lines = [...plan.elements.filter((e) => cut.facade || floors.housed(e.id)), ...(plan.beyond ?? []).filter((e) => floors.housed(e.id))].flatMap((e) => e.lines);
  /** 선의 토막들이 차지하는 네모 */
  const eachBox = (see: (b: Box) => void): void => {
    for (const { points: p, closed } of lines)
      for (let i = closed ? 0 : 2; i < p.length; i += 2) {
        const j = (i || p.length) - 2;
        see([Math.min(p[i]!, p[j]!) * k, Math.min(p[i + 1]!, p[j + 1]!) * k, Math.max(p[i]!, p[j]!) * k, Math.max(p[i + 1]!, p[j + 1]!) * k]);
      }
  };
  return (grids, pen = PLAIN) => {
    const [dim, gap, first, wing, rise, stem, slope] = [DIM, GAP, FIRST, WING, RISE, STEM, SLANT].map((v) => v * pen.size) as [number, number, number, number, number, number, number];
    const out: LevelMarks = {
      dims: { layer: LAYER, lines: [], texts: [] },
      tags: { layer: LAYER, lines: [], texts: [] },
      counts: { marks: 0, values: 0, moved: 0, off: 0, most: 0, unknown, behind: 0, crammed: 0 },
    };
    const { counts } = out;
    /** 비켜 갈 것: 격자의 축선과 이름, 먼저 놓은 줄 */
    const grid: Box[] = (grids ?? []).flatMap((g) => [...[...g.lines, ...(g.leads ?? [])].map(boxOf), ...g.tags.map((t): Box => [(t.x - t.width / 2) * k, (t.y - t.height / 2) * k, (t.x + t.width / 2) * k, (t.y + t.height / 2) * k])]);
    const taken: Box[] = [];

    /** 묶음 하나를 side 쪽에 놓는다. outer면 단면의 바깥이라 늘 자리가 있고, 아니면 동 사이가 비어 있을 때만 */
    const put = ({ rows, box }: Column, side: -1 | 1, outer: boolean): boolean => {
      const ys = rows.map((r) => r.p);
      const at = spread(ys, dim * 1.6);
      const slant = at.some((y, i) => y !== ys[i]) ? slope : 0;
      const names = rows.map((r) => `${r.levels.size || r.notes ? joined([...Array.from(r.levels, (l) => l.name), ...(r.notes ?? []).map(uiText)]) : uiText('지붕 바닥판 윗면')} ${signed(r.value)}`);
      const title = halls.size > 1 && list.length > 1 ? joined(rows.flatMap((r) => Array.from(r.levels, (l) => l.hall))) : '';
      const wide = (s: string): number => pen.wide(s) * dim;
      const marks = ys.map((t) => ({ t, w: 0 }));
      const steps = climber(k, places, rows.map((r) => r.value / k));
      const chains = marks.length > 1 ? chainsOf({ n: [side, 0], u: [0, 1] }, marks, (row, total) => steps(row.map((v) => v / k), total! / k), pen) : null;
      // 줄에서 바깥으로: 치수 줄, 세모, 글
      // 바깥 줄의 값이 층의 표시와 나란하면(층이 둘이면 전체의 값이 가운데 층의 높이에 놓인다) 조금 더 띄운다(90차)
      const said: TextLine[] = [];
      chains?.draw(0, false, () => undefined, (l) => said.push(l));
      const close = said.some((l) => side * l.x + l.height / 2 > chains!.depth - gap * 1.5 && ys.some((y) => y + rise > l.y - l.width / 2 && y < l.y + l.width / 2));
      const head = chains ? chains.depth + (close ? 2 * gap : 0) : first;
      const text = head + stem + slant + gap / 2;
      const end = text + [...names, title].reduce((m, s) => Math.max(m, wide(s)), 0) + gap / 2;
      const [low, high] = [Math.min(chains?.lo ?? ys[0]!, at[0]!) - gap, Math.max(chains?.hi ?? ys[0]!, at[at.length - 1]! + dim * (title ? 3 : 1.5)) + gap];
      // 건물의 바깥 면(바깥쪽이 +)
      let base = -Infinity;
      if (outer) eachBox((b) => void (b[1] < high && b[3] > low && (base = Math.max(base, side > 0 ? b[2] : -b[0]))));
      base = Math.max(base, side > 0 ? box[2] : -box[0]);
      const band = (): Box => (side > 0 ? [base + gap, low, base + end, high] : [-base - end, low, -base - gap, high]);
      if (outer) while (grid.some((g) => meets(g, band()))) base += 0.25 * pen.size;
      else {
        let free = ![...grid, ...taken].some((g) => meets(g, band()));
        if (free) eachBox((b) => void (free &&= !meets(b, band())));
        if (!free) return false;
      }
      taken.push(band());
      const X = (w: number): number => (side * (base + w)) / k;
      const draw = (to: LevelMarks['dims'], closed: boolean, ...p: P2[]): void => void to.lines.push({ points: p.flatMap(([w, y]) => [X(w), y / k]), closed });
      for (const m of marks) m.w = base;
      chains?.draw(
        base,
        false,
        (...p) => void out.dims.lines.push({ points: p.flatMap(([x, y]) => [x / k, y / k]), closed: false }),
        (l) => void out.dims.texts.push({ ...l, x: l.x / k, y: l.y / k, height: l.height / k, width: l.width / k }),
      );
      const write = (s: string, y: number): void => void out.tags.texts.push({ text: s, x: X(text + wide(s) / 2), y: y / k, height: dim / k, width: wide(s) / k });
      rows.forEach(({ p }, i) => {
        const [y, long] = [at[i]!, text + wide(names[i]!) + gap / 2];
        draw(out.tags, true, [head + stem / 2 - wing, p + rise], [head + stem / 2 + wing, p + rise], [head + stem / 2, p]);
        draw(out.tags, false, [head, p], ...(y === p ? [] : [[head + stem, p], [head + stem + slope, y]] as P2[]), [long, y]);
        write(names[i]!, y + dim * 0.8);
      });
      if (title) write(title, at[at.length - 1]! + dim * 2.4);
      return true;
    };

    const placed = new Set<Row>();
    const order = list.map((c, i): [Column, number] => [c, i]).sort(([, i], [, j]) => Number(i > 0 && i < list.length - 1) - Number(j > 0 && j < list.length - 1));
    for (const [c, i] of order) {
      const ok = !i ? put(c, -1, true) : i === list.length - 1 ? put(c, 1, true) : put(c, -1, false) || put(c, 1, false);
      if (!ok) {
        counts.crammed++;
        continue;
      }
      for (const r of c.rows) {
        placed.add(r);
        const near = tops.filter((t) => t.x1 > c.box[0] && t.x0 < c.box[2] && Math.abs(t.y - r.p) <= NEAR);
        const miss = near.reduce((m, t) => (t.slab ? Math.min(m, Math.abs(t.y - r.p)) : m), Infinity);
        if (miss === Infinity || near.some((t) => Math.abs(t.y - r.p) <= SAME)) continue;
        counts.off++;
        // 그물이 float32라 0.1 mm까지만
        counts.most = Math.max(counts.most, Math.round(miss * 1e4) / 1e4);
      }
    }
    const roofs = [...placed].filter((r) => !r.levels.size && !r.notes).length;
    const crests = [...placed].reduce((n, r) => n + new Set(r.notes).size, 0);
    counts.marks = [...placed].filter((r) => r.levels.size).length;
    Object.assign(counts, { ...(roofs ? { roofs } : {}), ...(odd ? { odd } : {}), ...(crests ? { crests } : {}) });
    counts.values = out.dims.texts.length;
    counts.moved = new Set([...placed].flatMap((r) => [...r.levels].filter((l) => l.moved))).size;
    for (const id of past.keys()) {
      const l = known.get(id);
      if (l && !shown.has(id) && inBox(l.p) && ![...placed].some((r) => Math.abs(r.p - l.p) <= SAME)) counts.behind++;
    }
    return out;
  };
}
