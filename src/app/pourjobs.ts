/**
 * 콘크리트를 치는 구획(130차): 함께 칠 부재를 모으고 넣은 선으로 나눠 구획마다의 부피와 이음과 차의 수를 낸다(순수 — DOM 없음). 콘크리트 부재의 형상과 번호와 재료는 거푸집 넓이표(moldjobs.ts)가 물량 내역서(billjobs.ts)에서 모은 것을 그대로 쓴다.
 * 평면을 나누는 것은 pourplan.ts, 부피와 이음은 pourgauge.ts, 넣은 값은 pourbook.ts, 표와 그림은 poursheet.ts.
 *
 * - 콘크리트인지는 거푸집 넓이표에서 고른 것이다: 거푸집을 대는 재료만이고, 공장에서 만든 것과 벽돌과 강재는 자리만 차지한다. 켜로 된 벽과 바닥은 콘크리트인 켜만이다
 * - 겹친 자리의 차례: 형강 · 형재, 기초, 바닥판과 지붕판, 콘크리트 보, 기둥, 그 밖의 보, 콘크리트 벽, 그 밖의 벽, 계단, 그 밖. 물량 내역서와 다른 것은 둘이다: 보가 기둥보다 앞선다(기둥은 보의 밑까지 먼저 치고 머리는 바닥과 함께 친다 — 모두 더한 것은 같다).
 *   콘크리트 벽과 벽돌 벽이 겹쳐 그려진 자리는 콘크리트의 것이다: 물량 내역서는 어느 벽이 지나는지로 나누므로 그만큼 이쪽이 많을 수 있고, 적게 말하지는 않는다
 * - 벽과 기둥은 위층 바닥의 밑까지다: 바닥판이나 보와 겹쳐 그린 머리는 그것들의 것이다. 바닥판에 구멍을 내고 지나게 그린 기둥은 그려진 대로 기둥의 것이다
 * - 구획의 번호는 건물의 긴 쪽을 따라 왼쪽(아래)부터다. 치는 차례를 넣지 않으면 번호의 차례로 본다. 막음판은 먼저 치는 구획의 것이다
 * - 이음에서 기둥과 보의 면까지의 거리는 위에서 본 그림자 사이의 가장 가까운 거리다. 가로지르는 보는 그 수를 준다. 이음을 어디에 두어야 하는지는 말하지 않는다
 * - 높이로 나누기(133차): 묶음에 한 번에 칠 높이를 넣으면 그 묶음의 가장 낮은 데부터 수평으로 끊어 구획마다 단을 낸다. 단을 모두 더하면 그 구획이다. 차는 단마다 따로 부르는 것으로 세고, 한 번에 칠 양은 단마다 견준다. 굳기 전의 콘크리트가 거푸집을 미는 힘(측압)은 말하지 않는다
 * - 거푸집(131차)은 거푸집 넓이표가 세는 면을 구획으로 나눈 것이다(pourforms.ts). 돌려 쓰는 한 벌은 사람이 넣은 구획들 가운데 면의 갈래마다 가장 많이 드는 넓이이고, 어느 것을 돌려 쓰는지는 앱이 정하지 않는다
 * - 일의 양: 거푸집 넓이표를 모으는 일과, 부재의 수 × 이음의 토막의 수, 선에 걸친 부재마다 곁의 부재와 구획의 수. 선에 닿지 않는 부재는 모을 때 잰 부피 그대로다
 */
import type { ExpressId } from '../contracts';
import type { BillSolid } from './billjobs';
import { namedIn, plain, wordsOf } from './checkbook';
import { type Soup } from './clashgeom';
import type { Counted, CutHost } from './cutjobs';
import { pacer } from './dxf';
import type { JoineryFloor } from './joinery';
import { volumeOf } from './lapvolume';
import type { MoldsFound } from './moldjobs';
import { useOf } from './moldbook';
import { loopArea } from './beyond';
import { Cover, loopsIn, outlineOf, segsOf, type Segs, shadowIn } from './planarea';
import { fileOf, ownId, type Paced } from './plancut';
import { capOf, cutsFor, orderOf, type PourLineRow, type PourSet, trucksOf } from './pourbook';
import { addForm, besides, formOf, formSum, type FormSite, formSite, noForm, type PourForm, splitForms } from './pourforms';
import { gaugeDecks, gaugeJoints, gaugePours, type PourBody } from './pourgauge';
import { type P2, type PourCell, type PourPlan, planPours, spotIn } from './pourplan';
import { boxOf } from './shelf';
import type { TreeModel } from './tree';
import { turnOf } from './turns';

export type PourKind = BillSolid['kind'];
/** 콘크리트 부재 하나 */
export interface PourPart {
  id: ExpressId;
  kind: PourKind;
  mark: string;
  name: string;
  floor: JoineryFloor | null;
  stuffs: string[];
  words: string;
  /** 겹친 것을 뺀 콘크리트(m³). 형상을 재지 못했으면 물량 내역서의 것이다 */
  volume: number;
}
interface Mass {
  id: ExpressId;
  kind: PourKind;
  solids: readonly Soup[];
  /** 콘크리트 부재의 차례. 콘크리트가 아니면 −1 */
  part: number;
  /** 표의 부피 ÷ 형상의 부피(성기게 나눈 원) */
  scale: number;
  box: readonly [number, number, number, number, number, number];
}
/** 모은 것: 넣은 값이 바뀌어도 다시 모으지 않는다 */
export interface PourSite {
  parts: PourPart[];
  /** 겹친 자리를 갖는 차례로 */
  masses: Mass[];
  molds: MoldsFound;
  /** 치는 차례로 잰 거푸집 */
  forms: FormSite;
  floors: readonly JoineryFloor[];
  grids: { tag: string; points: number[] }[];
  /** 형상을 재지 못한 콘크리트 부재 */
  blind: ExpressId[];
  /** 물량 내역서의 콘크리트를 모두 더한 것(m³) */
  whole: number;
  mute: readonly string[];
}
export interface Pour {
  /** 묶음의 이름-번호 */
  name: string;
  group: number;
  no: number;
  cell: PourCell;
  /** 치는 차례(1부터) */
  turn: number;
  day?: string;
  /** 부재마다의 몫 */
  parts: { part: PourPart; volume: number }[];
  volume: number;
  order: number;
  trucks?: number;
  /** 한 번에 칠 양을 넘은 만큼(m³) */
  over?: number;
  /** 거푸집. 막음판은 들어 있지 않다 */
  form: PourForm;
  /** 먼저 쳐서 막음판을 대는 이음과 그 넓이 */
  stops: number;
  low: number;
  high: number;
  /** 높이로 나눠 치는 단들(133차). 밑의 것부터이고, 콘크리트가 없는 단은 없다 */
  lifts?: PourLift[];
}
export interface PourLift {
  /** 단의 차례(1부터)와 밑과 위(장면의 높이) */
  no: number;
  low: number;
  high: number;
  volume: number;
  order: number;
  trucks?: number;
  over?: number;
  form: PourForm;
  /** 밑의 단의 윗면에 이어 치는 넓이(m²) */
  joint: number;
}
/** 이음 하나: 한 선에서 같은 두 구획의 사이 */
export interface PourSeam {
  no: string;
  group: number;
  /** 두 구획(found.pours의 차례). 앞의 것을 먼저 친다 */
  between: [number, number];
  line: number;
  area: number;
  long: number;
  /** 가장 깊은 데의 높이 */
  deep: number;
  bits: { a: P2; b: P2; low: number; high: number }[];
  /** 가장 가까운 기둥과 그 면까지(m), 가로지르지 않는 가장 가까운 보 */
  post?: { far: number; name: string };
  beam?: { far: number; part: PourPart };
  crossed: PourPart[];
}
export interface PourGroup {
  name: string;
  outline: Segs;
  /** 부재의 수와 부피 */
  parts: PourPart[];
  volume: number;
  /** 나누지 못한 까닭: 둘레를 내지 못함 */
  broken?: true;
  lines: number[];
}
export interface PourSlip {
  /** 넣은 선의 차례 */
  line: number;
  group: number;
  /** 부재를 지나지 않음 · 다 가르지 못함 */
  why: 'out' | 'loose';
  long: number;
  at?: P2;
}
/** 구획들에 돌려 쓰는 거푸집 한 벌 */
export interface PourKit {
  name: string;
  /** 쓰는 차례로(found.pours의 차례) */
  pours: number[];
  /** 한 벌의 넓이: 면의 갈래마다 가장 많이 드는 구획의 것 */
  need: PourForm;
  /** 돌려 쓰며 댄 것을 모두 더한 것 */
  laid: PourForm;
  /** 앞의 구획보다 늦게 치지 않는 것: 떼어 옮길 수 없다 */
  early: number[];
}
export interface PoursFound {
  site: PourSite;
  set: PourSet;
  groups: PourGroup[];
  pours: Pour[];
  seams: PourSeam[];
  slips: PourSlip[];
  /** 어느 묶음에도 들지 않은 것 */
  free: PourPart[];
  /** 맞는 부재가 없는 묶음의 줄, 없는 묶음의 선 · 차례 · 날짜, 없는 축 */
  idle: string[];
  lostAxes: string[];
  cap?: number;
  kits: PourKit[];
  /** 묶음에 들지 않은 것의 거푸집과, 다른 묶음의 콘크리트와 옆으로 맞닿은 넓이(적어도) */
  spare: PourForm;
  beside: number;
  /** 평면에 함께 그릴 그림자: 그 묶음의 높이에 걸친 기둥이나, 그 묶음에 든 보 */
  shades(group: number, kind: 'column' | 'beam'): Segs[];
}
const RANKS: Readonly<Record<PourKind, number>> = { footing: 1, slab: 2, roof: 2, column: 3, beam: 4, wall: 5, stair: 6, other: 7, pile: 7, skin: 8 };
const WORDS: Readonly<Partial<Record<PourKind, RegExp>>> = {
  footing: /^(기초|footings?|foundations?|fundamente?|基礎|基础|フーチング)$/i,
  pile: /^(말뚝|파일|piles?|pfähle?|pfahl|杭|桩)$/i,
  slab: /^(바닥판|바닥|슬래브|슬라브|slabs?|decken?|bodenplatten?|床?スラブ|床|楼板|板)$/i,
  roof: /^(지붕판|지붕|roofs?|roof slabs?|dach|dächer|dachdecken?|屋根|屋根スラブ|屋面|屋面板)$/i,
  column: /^(기둥|columns?|stützen?|柱)$/i,
  beam: /^(보|beams?|balken|träger|unterzüge?|unterzug|梁)$/i,
  wall: /^(벽|벽체|walls?|wände|wand|壁|墙)$/i,
  stair: /^(계단|stairs?|treppen?|階段|楼梯)$/i,
};
/** 묶음의 「무엇」에 맞는지 */
const fits = (what: string, p: PourPart): boolean => what === '*' || wordsOf(what).some((w) => ((k) => (k ? WORDS[k]!.test(w) && k === p.kind : false))((Object.keys(WORDS) as PourKind[]).find((k) => WORDS[k]!.test(w))) || (!(Object.values(WORDS) as RegExp[]).some((r) => r.test(w)) && namedIn(w, p.words)));
const onFloor = (floor: string, p: PourPart): boolean => floor === '*' || wordsOf(floor).includes(plain(p.floor?.name ?? ''));

/** 콘크리트 부재들을 모은다. 그만두었거나 해석이 멈췄으면 null */
export async function pourSite(host: CutHost, stopped: () => boolean, counted: Counted): Promise<PourSite | null> {
  const bill = await counted.bill(stopped);
  const molds = bill && (await counted.molds(stopped));
  if (!bill || !molds || stopped()) return null;
  const { site, set } = molds;
  const made = (id: ExpressId): boolean => set.place !== false && !!bill.made?.has(id);
  // 부재마다의 콘크리트: 물량 내역서의 것
  const parts = new Map<ExpressId, PourPart>();
  const trees = [host.tree, ...(host.over?.names.length ? host.over.piercing(host.index.shift).map((f) => f.tree as TreeModel) : [])];
  const nameOf = (id: ExpressId): string => ((t, n) => (n < 0 ? '' : (t!.t.names[n] ?? '')))(trees[fileOf(id)], trees[fileOf(id)]?.nodeOf(ownId(id)) ?? -1);
  const kinds = new Map(bill.solids.map((s) => [s.id, s.kind]));
  for (const p of bill.parts) {
    if (p.group !== 'stuff' || useOf(set, p.word ? '' : p.stuff) !== 'form' || made(p.id)) continue;
    const own = parts.get(p.id) ?? { id: p.id, kind: kinds.get(p.id) ?? 'other', mark: p.mark, name: nameOf(p.id), floor: p.floor, stuffs: [], words: '', volume: 0 };
    own.volume += p.amounts.volume ?? 0;
    if (!p.word) own.stuffs.push(p.stuff);
    parts.set(p.id, own);
  }
  const list = [...parts.values()];
  for (const p of list) p.words = [p.name, p.mark, ...p.stuffs].join(' ');
  // 형상: 콘크리트인 켜만 자른 것은 거푸집 넓이표의 것이다
  const cut = new Map<ExpressId, readonly Soup[]>();
  site.ids.forEach((id, i) => (site.bodies[i]!.own || kinds.get(id) === 'pile') && cut.set(id, [...(cut.get(id) ?? []), ...site.bodies[i]!.solids]));
  const seat = new Map(list.map((p, i) => [p.id, i]));
  const told = new Map(bill.tables.frames.survey.kinds.flatMap((k) => k.items.map((x) => [x.id, x.shape.why ? 0 : x.shape.volume] as const)));
  const masses: Mass[] = [];
  const mass = (s: BillSolid, solids: readonly Soup[], part: number): void => {
    if (!solids.length) return;
    const box = solids.reduce((m, x) => m.map((v, k) => (k < 3 ? Math.min : Math.max)(v, x.box[k]!)), [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]) as unknown as Mass['box'];
    const is = part < 0 ? 0 : solids.reduce((v, x) => v + volumeOf(x.P), 0);
    masses.push({ id: s.id, kind: s.kind, solids, part, scale: is > 0 && told.get(s.id) ? told.get(s.id)! / is : 1, box });
  };
  for (const s of bill.solids) {
    const own = seat.get(s.id);
    const bulk = (l: readonly Soup[]): number => l.reduce((v, x) => v + volumeOf(x.P), 0);
    if (own !== undefined && cut.has(s.id)) {
      mass(s, cut.get(s.id)!, own);
      // 켜가 섞인 부재의 나머지 켜(단열재 · 마감)도 그 부재의 자리다
      if (bulk(cut.get(s.id)!) < bulk(s.solids) - 1e-6) mass(s, s.solids, -1);
      // 콘크리트가 아닌 것은 제 자리를 갖는다
    } else if (own === undefined) mass(s, s.solids, -1);
  }
  const turn = await turnOf(host, masses.map((m) => m.id));
  if (stopped()) return null;
  const lean = new Set(bill.solids.flatMap((s) => (s.lean ? [s.id] : [])));
  const rank = (m: Mass): number => (lean.has(m.id) ? 0 : m.kind === 'beam' && m.part >= 0 ? 2.5 : RANKS[m.kind] + (m.kind === 'wall' && m.part < 0 ? 0.5 : 0));
  masses.sort((a, b) => rank(a) - rank(b) || turn(a.id, b.id));
  const drawn = new Set(masses.map((m) => m.id));
  const whole = list.reduce((s, p) => s + p.volume, 0);
  // 부재마다의 몫은 이 차례로 다시 낸다: 보의 속에 든 기둥의 머리는 바닥과 함께 친다
  const shares = await pacer(() => !stopped())(gaugePours(masses.map((m) => ({ solids: m.solids, own: m.part >= 0 })), []));
  if (!shares) return null;
  masses.forEach((m, i) => m.part >= 0 && (list[m.part]!.volume = shares.whole[i]! * m.scale));
  const forms = await formSite(molds, stopped);
  if (!forms || stopped()) return null;
  return {
    parts: list, masses, molds, forms, floors: bill.floors, grids: (host.index.grids ?? []).flatMap((g) => g.axes.map((a) => ({ tag: a.tag, points: a.points }))),
    blind: list.flatMap((p) => (drawn.has(p.id) ? [] : [p.id])), whole, mute: molds.mute,
  };
}

/** 넣은 선을 장면의 점들로. 없는 축이면 null */
export function lineOf(row: PourLineRow, grids: PourSite['grids'], shift: ArrayLike<number>, box: readonly number[]): P2[] | null {
  if ('points' in row) return row.points.map(([x, y]): P2 => [x - shift[0]!, y - shift[1]!]);
  const own = grids.find((g) => plain(g.tag) === plain(row.axis));
  if (!own || own.points.length < 6) return null;
  const pts = Array.from({ length: own.points.length / 3 }, (_, i): [number, number] => [own.points[i * 3]!, own.points[i * 3 + 1]!]);
  const way = (i: number, j: number): [number, number] => ((l) => [(pts[j]![0] - pts[i]![0]) / l, (pts[j]![1] - pts[i]![1]) / l])(Math.hypot(pts[j]![0] - pts[i]![0], pts[j]![1] - pts[i]![1]) || 1);
  const far = Math.hypot(box[2]! - box[0]!, box[3]! - box[1]!) + Math.hypot(pts[0]![0] - (box[0]! + box[2]!) / 2, pts[0]![1] - (box[1]! + box[3]!) / 2) + 1;
  const [first, last] = [way(1, 0), way(pts.length - 2, pts.length - 1)];
  // 옮기는 쪽: 세로 축은 오른쪽(x가 커지는 쪽), 가로 축은 위(y가 커지는 쪽)가 더하기다
  const d = way(0, pts.length - 1);
  const flip = Math.abs(d[0]) < Math.abs(d[1]) ? (d[1] > 0 ? 1 : -1) : d[0] > 0 ? -1 : 1;
  const off = (row.off ?? 0) * flip;
  const aside = (i: number): [number, number] => {
    const [u, v] = [way(Math.max(0, i - 1), Math.max(1, i)), way(Math.min(i, pts.length - 2), Math.min(i + 1, pts.length - 1))];
    const n: [number, number] = [u[1] + v[1], 0 - u[0] - v[0]];
    const s = 2 / (n[0] * n[0] + n[1] * n[1] || 1);
    return [n[0] * s * off, n[1] * s * off];
  };
  return pts.map((p, i): P2 => {
    const [nx, ny] = aside(i);
    const [ex, ey] = i === 0 ? [first[0] * far, first[1] * far] : i === pts.length - 1 ? [last[0] * far, last[1] * far] : [0, 0];
    return [p[0] + nx + ex, p[1] + ny + ey];
  });
}
/** 토막과 그림자 사이의 거리. 걸치면 0 */
function farOf(a: P2, b: P2, segs: Segs): number {
  let best = Infinity;
  const point = (px: number, py: number, ax: number, ay: number, bx: number, by: number): number => {
    const [dx, dy] = [bx - ax, by - ay];
    const l = dx * dx + dy * dy;
    const t = l ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
    return Math.hypot(px - ax - dx * t, py - ay - dy * t);
  };
  const side = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  let odd = false;
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const [cx, cy, dx, dy] = [segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!];
    if (side(...a, ...b, cx, cy) * side(...a, ...b, dx, dy) < 0 && side(cx, cy, dx, dy, ...a) * side(cx, cy, dx, dy, ...b) < 0) return 0;
    best = Math.min(best, point(...a, cx, cy, dx, dy), point(...b, cx, cy, dx, dy), point(cx, cy, ...a, ...b), point(dx, dy, ...a, ...b));
    if (cy > a[1] !== dy > a[1] && a[0] < cx + ((dx - cx) * (a[1] - cy)) / (dy - cy)) odd = !odd;
  }
  return odd ? 0 : best;
}

/** 넣은 값으로 나눈다 */
export async function poursOf(site: PourSite, set: PourSet, shift: ArrayLike<number>, stopped: () => boolean): Promise<PoursFound | null> {
  return pacer(() => !stopped())(solved(site, set, shift));
}
/** 선에서 이만큼 안이면 걸친 것으로 보고 나눠 잰다(m) */
const NEAR = 1e-3;
const shadows = new WeakMap<Mass, Segs>();
const shadeOf = (m: Mass): Segs => shadows.get(m) ?? shadows.set(m, m.solids.flatMap((s) => shadowIn(s.P, Array.from({ length: s.P.length / 3 }, (_, k) => k * 3)))).get(m)!;

function* solved(site: PourSite, set: PourSet, shift: ArrayLike<number>): Paced<PoursFound> {
  const { parts, masses, grids } = site;
  /** 묶음마다의 밑과 위 */
  const reach: [number, number][] = [];
  const rows = set.groups ?? [];
  const names = [...new Map(rows.map((r) => [plain(r.name), r.name])).values()];
  const used = new Set<object>();
  const groupOf = parts.map((p) => ((r) => (r ? (used.add(r), names.findIndex((n) => plain(n) === plain(r.name))) : -1))(rows.find((r) => onFloor(r.floor, p) && fits(r.what, p))));
  const found: PoursFound = { site, set, groups: [], pours: [], seams: [], slips: [], free: [], idle: [], lostAxes: [], kits: [], spare: noForm(), beside: 0, shades: (g, kind) => ((l) => l.map(shadeOf))(reach[g] ? masses.filter((m) => m.kind === kind && (kind === 'column' || groupOf[m.part] === g) && m.box[5] > reach[g]![0] - 0.1 && m.box[2] < reach[g]![1] + 0.1) : []), ...((c) => (c === undefined ? {} : { cap: c }))(capOf(set)) };
  found.free = parts.filter((_, i) => groupOf[i]! < 0);
  for (const p of found.free) addForm(found.spare, formOf(site.forms, p.id));
  const seat = new Map(parts.map((p, i) => [p.id, i]));
  found.beside = besides(site.forms, ((ids) => (body) => groupOf[seat.get(ids[body]!) ?? -1] ?? -1)(site.molds.site.ids));
  found.idle.push(...rows.filter((r) => !used.has(r)).map((r) => [r.name, r.floor, r.what].join(' | ')));
  const known = (name: string): boolean => name === '*' || names.some((n) => plain(n) === plain(name));
  found.idle.push(...(set.lines ?? []).filter((l) => !known(l.group)).map((l) => l.group), ...(set.turns ?? []).filter((t) => !known(t.group)).map((t) => t.group), ...(set.lifts ?? []).filter((t) => !known(t.group)).map((t) => t.group));
  const lost = new Set<string>();
  const days = new Map((set.days ?? []).map((d) => [plain(d.pour), d]));
  for (const [g, name] of names.entries()) {
    yield;
    const inside = new Set(groupOf.flatMap((x, i) => (x === g ? [i] : [])));
    const own = masses.filter((m) => inside.has(m.part));
    const group: PourGroup = { name, outline: [], parts: [...inside].map((i) => parts[i]!), volume: [...inside].reduce((s, i) => s + parts[i]!.volume, 0), lines: [] };
    found.groups.push(group);
    if (!own.length) continue;
    const outline = yield* outlineOf([own.flatMap(shadeOf)], (has) => has(0));
    if (!outline?.length) {
      group.broken = true;
      continue;
    }
    group.outline = outline;
    const box = boxOf(outline);
    const lines = (set.lines ?? []).flatMap((row, line) => {
      if (row.group !== '*' && plain(row.group) !== plain(name)) return [];
      const points = lineOf(row, grids, shift, box);
      if (!points) return void ('axis' in row && lost.add(row.axis)), [];
      return [{ line, points }];
    });
    group.lines = lines.map((l) => l.line);
    const plan: PourPlan = yield* planPours(outline, lines.map((l) => l.points));
    for (const i of plan.out) if (set.lines![lines[i]!.line]!.group !== '*') found.slips.push({ line: lines[i]!.line, group: g, why: 'out', long: 0 });
    for (const i of new Set(plan.loose.map((l) => l.line))) ((l) => found.slips.push({ line: lines[i]!.line, group: g, why: 'loose', long: l.reduce((s, x) => s + Math.hypot(x.b[0] - x.a[0], x.b[1] - x.a[1]), 0), at: l[0]!.a }))(plan.loose.filter((l) => l.line === i));
    // 번호: 긴 쪽을 따라
    const wide = box[2] - box[0] >= box[3] - box[1] ? 0 : 1;
    const order = plan.cells.map((_, i) => i).sort((a, b) => ((p, q) => (Math.abs(p[wide]! - q[wide]!) > 0.5 ? p[wide]! - q[wide]! : p[1 - wide]! - q[1 - wide]!))(plan.cells[a]!.spot, plan.cells[b]!.spot));
    const noOf = new Map(order.map((c, i) => [c, i + 1]));
    const lo = own.reduce((m, x) => x.box.map((v, k) => (k < 3 ? Math.min : Math.max)(v, m[k]!)), [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
    reach[g] = [lo[2]!, lo[5]!];
    const near = masses.filter((m) => m.box.every((v, k) => (k < 3 ? v < lo[k + 3]! + 1e-3 : v > lo[k - 3]! - 1e-3)));
    const bodies: PourBody[] = near.map((m) => ({ solids: m.solids, own: inside.has(m.part) }));
    // 선에 닿지 않는 부재는 한 구획에 통째로 든다: 선에 걸친 것만 나눠 잰다
    const whole: (number | null)[] = own.map(() => null);
    const rooms = plan.cells.map((c) => new Cover(c.parts.flat().flatMap((l) => segsOf(l))));
    for (const [i, m] of own.entries()) {
      if (i % 64 === 63) yield;
      const shade = shadeOf(m);
      if (plan.bits.some((b) => Math.min(b.a[0], b.b[0]) < m.box[3] + NEAR && Math.max(b.a[0], b.b[0]) > m.box[0] - NEAR && Math.min(b.a[1], b.b[1]) < m.box[4] + NEAR && Math.max(b.a[1], b.b[1]) > m.box[1] - NEAR && farOf(b.a, b.b, shade) <= NEAR)) continue;
      const at = spotIn(loopsIn(shade).sort((p, q) => Math.abs(loopArea(q)) - Math.abs(loopArea(p))));
      const cell = rooms.findIndex((r) => r.has(...at));
      if (cell >= 0) whole[i] = cell;
    }
    const highs = (set.lifts?.find((t) => plain(t.group) === plain(name)) ?? set.lifts?.find((t) => t.group === '*'))?.highs;
    const cuts = highs ? cutsFor(highs, lo[2]!, lo[5]!) : [];
    // 높이로 나누면 모두 나눠 잰다
    if (cuts.length) whole.fill(null);
    const levels = [lo[2]!, ...cuts, lo[5]!];
    const torn = own.filter((_, i) => whole[i] === null);
    // 겹친 자리는 앞선 것이 가지므로, 걸친 부재의 몫을 바꾸는 것은 그보다 앞선 것뿐이다
    const rest = new Map(torn.map((m) => [m, near.indexOf(m)]));
    const beside = near.filter((m, i) => rest.has(m) || torn.some((t) => i < rest.get(t)! && m.box.every((v, k) => (k < 3 ? v < t.box[k + 3]! : v > t.box[k - 3]!))));
    const shares = torn.length ? yield* gaugePours(beside.map((m) => ({ solids: m.solids, own: inside.has(m.part) })), plan.cells, cuts) : null;
    const held = new Map(torn.map((m) => [m, shares!.parts[beside.indexOf(m)]!]));
    const forms = yield* splitForms(site.forms, new Set(torn.map((m) => m.id)), plan.bits, rooms, cuts);
    const decks = cuts.length ? yield* gaugeDecks(bodies, plan.cells, cuts) : [];
    /** 구획 c의 몫을 단마다 더한 것 */
    const stacked = (l: ArrayLike<number>, c: number): number => levels.slice(1).reduce((s, _, k) => s + l[c + k * plan.cells.length]!, 0);
    /** 구획 c에 든 부재의 몫(m³) */
    const share = (m: Mass, i: number, c: number): number => (whole[i] === null ? stacked(held.get(m)!, c) * m.scale : whole[i] === c ? parts[m.part]!.volume : 0);
    const first = found.pours.length;
    const said = set.turns?.find((t) => plain(t.group) === plain(name))?.order.filter((n) => n <= plan.cells.length) ?? [];
    const turns = [...said, ...order.map((_, i) => i + 1).filter((n) => !said.includes(n))];
    for (const c of order) {
      const no = noOf.get(c)!;
      const seats = own.flatMap((m, i) => ((volume) => (volume > 1e-7 ? [{ m, volume }] : []))(share(m, i, c)));
      const list = seats.map((x) => ({ part: parts[x.m.part]!, volume: x.volume }));
      const volume = list.reduce((s, x) => s + x.volume, 0);
      const form = own.reduce((f, m, i) => addForm(f, whole[i] === c ? formOf(site.forms, m.id) : whole[i] === null ? levels.slice(1).reduce((t, _, k) => addForm(t, forms.get(m.id)?.[c + k * plan.cells.length] ?? noForm()), noForm()) : noForm()), noForm());
      const lifts = !cuts.length ? undefined : levels.slice(1).flatMap((to, k): PourLift[] => {
        const at = c + k * plan.cells.length;
        const volume = own.reduce((s, m) => s + held.get(m)![at]! * m.scale, 0);
        const form = own.reduce((f, m) => addForm(f, forms.get(m.id)?.[at] ?? noForm()), noForm());
        const [trucks, bulk] = [trucksOf(volume, set), orderOf(volume, set)];
        return volume > 1e-7 || formSum(form) > 1e-4 ? [{ no: k + 1, low: levels[k]!, high: to, volume, order: bulk, ...(trucks === undefined ? {} : { trucks }), ...(found.cap !== undefined && bulk > found.cap * (1 + 1e-9) ? { over: bulk - found.cap } : {}), form, joint: k ? decks[k - 1]![c]! : 0 }] : [];
      });
      const title = plan.cells.length > 1 ? `${name}-${no}` : name;
      const day = (days.get(plain(title)) ?? days.get(plain(`${name}-${no}`)))?.day;
      const trucks = lifts && set.truck !== undefined ? lifts.reduce((s, l) => s + l.trucks!, 0) : trucksOf(volume, set);
      const bulk = orderOf(volume, set);
      // 단마다 따로 치면 한 번에 칠 양도 단마다 견준다
      const over = lifts ? lifts.reduce((m, l) => Math.max(m, l.over ?? 0), 0) : found.cap !== undefined && bulk > found.cap * (1 + 1e-9) ? bulk - found.cap : 0;
      found.pours.push({
        name: title, group: g, no, cell: plan.cells[c]!, turn: turns.indexOf(no) + 1, ...(day ? { day } : {}), parts: list, volume, order: bulk, ...(trucks === undefined ? {} : { trucks }),
        ...(over > 0 ? { over } : {}), form, stops: 0, ...(lifts ? { lifts } : {}), low: seats.reduce((m, x) => Math.min(m, x.m.box[2]), Infinity), high: seats.reduce((m, x) => Math.max(m, x.m.box[5]), -Infinity),
      });
    }
    // ───────── 이음 ─────────
    const joints = yield* gaugeJoints(bodies, plan.bits);
    const posts = masses.filter((m) => m.kind === 'column' && m.box[5] > lo[2]! - 0.1 && m.box[2] < lo[5]! + 0.1);
    const beams = own.filter((m) => m.kind === 'beam');
    const by = new Map<string, PourSeam>();
    for (const [i, b] of plan.bits.entries()) {
      const j = joints[i]!;
      if (!(j.area > 1e-6)) continue;
      yield;
      const pair = [b.left, b.right].map((c) => first + noOf.get(c)! - 1).sort((p, q) => found.pours[p]!.turn - found.pours[q]!.turn) as [number, number];
      const key = `${b.line} ${pair.join(' ')}`;
      const s: PourSeam = by.get(key) ?? { no: '', group: g, between: pair, line: lines[b.line]!.line, area: 0, long: 0, deep: 0, bits: [], crossed: [] };
      by.set(key, s);
      s.area += j.area;
      s.long += j.long;
      s.deep = Math.max(s.deep, j.high - j.low);
      s.bits.push({ a: b.a, b: b.b, low: j.low, high: j.high });
      for (const m of posts) ((far) => (!s.post || far < s.post.far) && (s.post = { far, name: m.part < 0 ? '' : parts[m.part]!.mark }))(farOf(b.a, b.b, shadeOf(m)));
      for (const m of beams) {
        const far = farOf(b.a, b.b, shadeOf(m));
        if (far <= 0) s.crossed.includes(parts[m.part]!) || s.crossed.push(parts[m.part]!);
        else if (!s.beam || far < s.beam.far) s.beam = { far, part: parts[m.part]! };
      }
    }
    for (const s of by.values()) {
      if (s.beam && s.crossed.includes(s.beam.part)) delete s.beam;
      s.no = `J${found.seams.push(s)}`;
      found.pours[s.between[0]]!.stops += s.area;
    }
  }
  found.lostAxes = [...lost];
  const titles = new Set(found.pours.flatMap((p) => [plain(p.name), plain(`${names[p.group]}-${p.no}`)]));
  found.idle.push(...(set.days ?? []).filter((d) => !titles.has(plain(d.pour))).map((d) => d.pour));
  for (const k of set.kits ?? []) {
    const own = k.pours.flatMap((name) => ((i) => (i < 0 ? (found.idle.push(name), []) : [i]))(found.pours.findIndex((p) => plain(p.name) === plain(name) || plain(`${names[p.group]}-${p.no}`) === plain(name))));
    const kit: PourKit = { name: k.name, pours: own, need: noForm(), laid: noForm(), early: [] };
    own.forEach((i, at) => {
      const [p, was] = [found.pours[i]!, found.pours[own[at - 1] ?? -1]];
      addForm(kit.laid, p.form);
      for (const key of ['side', 'soffit', 'rest'] as const) kit.need[key] = Math.max(kit.need[key], p.form[key]);
      if (was && (was.day && p.day ? p.day <= was.day : was.group === p.group && p.turn <= was.turn)) kit.early.push(i);
    });
    found.kits.push(kit);
  }
  return found;
}
