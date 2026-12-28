/**
 * 어떤 자리의 둘레에 무엇이 있는지 묻는 데(121차 — 바닥 위로 드러난 가는 관과 비워 둘 자리가 함께 쓴다, 순수 — DOM 없음): 처음 연 파일과 보이는 겹친 파일의 모든 요소를 갈래와 함께 모아, 상자에 걸친 것과 그 삼각형을 준다.
 *
 * - 방과 개구부는 넣지 않는다. 숨기기 · 격리와 상관없다
 * - 갈래: 바닥(바닥판 · 지붕 · 경사로 · 계단 · 땅 · 깐 마감) · 천장 · 벽(벽 · 유리벽 · 기둥 · 판) · 보 · 문 · 창 · 가구 · 관(관과 이음쇠와 보온) · 그 밖. 천장은 바닥 · 지붕 · 천장 종류표(88차)가 정한 것이다
 * - 형상이 없는 벽은 어디를 막는지 모른다: 층마다 그 수를 준다
 * - 일의 양: 요소마다 한 번. 삼각형은 물을 때 처음 한 번만 펴고, 많은 것은 평면의 칸에 한 번 나눠 담는다
 */
import type { ExpressId } from '../contracts';
import { floorsBy, type Counted, type CutHost } from './cutjobs';
import { soup } from './ductgauge';
import { pacer } from './dxf';
import type { JoineryFloor } from './joinery';
import { fileOf, ownId, drawnId, planElements, type CutElement, type Paced } from './plancut';
import { type Box, Seats } from './shelf';
import type { TreeModel } from './tree';
import { countBare } from './walkjobs';

export type Role = 'floor' | 'ceiling' | 'wall' | 'beam' | 'door' | 'window' | 'soft' | 'run' | 'etc';
export interface Thing {
  id: ExpressId;
  cls: string;
  role: Role;
  el: CutElement;
  /** 장면의 상자(m) */
  box: ArrayLike<number>;
  /** 문과 창의 부품이면 그 문이나 창 */
  of: ExpressId;
}
const ROLES: readonly (readonly [RegExp, Role])[] = [
  [/^Ifc(Slab|Roof|Ramp|Stair|Pavement|Course|Site|Geographic|Earthworks|Footing)/, 'floor'],
  [/^Ifc(Wall|CurtainWall|Column|Pile|Chimney|Plate|ShadingDevice)/, 'wall'],
  [/^Ifc(Beam|Member)/, 'beam'],
  [/^Ifc(Furni|SystemFurniture)/, 'soft'],
  [/^Ifc(PipeSegment|PipeFitting|DuctSegment|DuctFitting|CableSegment|CableFitting|CableCarrier|FlowSegment|FlowFitting)/, 'run'],
];

/** 삼각형이 이보다 많으면 자리마다 나눠 담는다 */
const MANY = 256;
/** 공간의 틀: 부품의 위로 올라가다 여기서 그친다 */
const SPATIAL = /^Ifc(Project|Site|Building|BuildingStorey|Space|SpatialZone|Facility|FacilityPart|Bridge|Road|Railway|MarineFacility)$/;

/** 클래스만으로 본 갈래 */
export const roleOf = (cls: string): Role | undefined => ROLES.find(([r]) => r.test(cls))?.[1];

export class Surround {
  private readonly seats: Seats;
  private readonly soups = new Map<Thing, Float64Array>();
  private readonly parts = new Map<Thing, Seats>();
  constructor(
    readonly things: readonly Thing[],
    readonly trees: readonly TreeModel[],
    readonly floorOf: ReturnType<typeof floorsBy>,
    /** 형상이 없는 벽과 기둥이 든 층마다의 수 */
    readonly blind: readonly { floor: JoineryFloor | null; count: number }[],
    readonly mute: readonly string[],
  ) {
    this.seats = new Seats(things.map(({ box: b }) => [b[0]!, b[1]!, b[3]!, b[4]!]));
  }
  /** 상자(장면 m — 낮은 x · y · z, 높은 x · y · z)에 걸친 것들 */
  at(b: readonly [number, number, number, number, number, number]): Thing[] {
    return this.seats.at([b[0], b[1], b[3], b[4]]).map((i) => this.things[i]!).filter(({ box }) => box[2]! <= b[5] && box[5]! >= b[2]);
  }
  /** 삼각형마다 아홉 수(장면 m) */
  soup(t: Thing): Float64Array {
    const known = this.soups.get(t);
    if (known) return known;
    const { P, T } = soup(t.el);
    const out = new Float64Array(T.length * 3);
    T.forEach((o, i) => out.set(P.subarray(o, o + 3), i * 3));
    this.soups.set(t, out);
    return out;
  }
  /** 평면의 상자에 걸친 삼각형들. 삼각형이 많은 것(대지 · 큰 바닥)은 한 번 나눠 담고 그 곁의 것만 준다: 위아래로는 자르지 않으므로 그 속의 점에서 위로 그은 줄이 만나는 것은 다 있다 */
  local(t: Thing, box: Readonly<Box>): Float64Array {
    const P = this.soup(t);
    const n = P.length / 9;
    if (n <= MANY) return P;
    const seats = this.parts.get(t) ?? new Seats(Array.from({ length: n }, (_, i): Box => ((o) => [Math.min(P[o]!, P[o + 3]!, P[o + 6]!), Math.min(P[o + 1]!, P[o + 4]!, P[o + 7]!), Math.max(P[o]!, P[o + 3]!, P[o + 6]!), Math.max(P[o + 1]!, P[o + 4]!, P[o + 7]!)])(i * 9)));
    this.parts.set(t, seats);
    const own = seats.at([box[0], box[1], box[2], box[3]]);
    const out = new Float64Array(own.length * 9);
    own.forEach((i, k) => out.set(P.subarray(i * 9, i * 9 + 9), k * 9));
    return out;
  }
  nodeOf(id: ExpressId): [TreeModel, number] {
    const t = this.trees[fileOf(id)]!;
    return [t, t.nodeOf(ownId(id))];
  }
  /** 요소와 그것을 이루는 부품들 */
  partsOf(id: ExpressId): Set<ExpressId> {
    const [t, n] = this.nodeOf(id);
    return new Set(n < 0 ? [id] : t.subtreeIds(n).map((x) => drawnId(fileOf(id), x)));
  }
  /** 요소를 품은 가장 위의 묶음(공간의 틀 밑에서). hold면 거기까지 올라가지 않는다 */
  wholeOf(id: ExpressId, hold: (id: ExpressId) => boolean = () => false): ExpressId {
    const [t, n] = this.nodeOf(id);
    let top = n;
    for (let k = n < 0 ? -1 : t.t.parent[n]!; k >= 0 && !SPATIAL.test(t.className(k)) && !hold(drawnId(fileOf(id), t.t.ids[k]!)); k = t.t.parent[k]!) top = k;
    return top < 0 ? id : drawnId(fileOf(id), t.t.ids[top]!);
  }
  whom(id: ExpressId): { name: string; cls: string } {
    const [t, n] = this.nodeOf(id);
    return n < 0 ? { name: '', cls: '' } : { name: t.t.names[n] ?? '', cls: t.className(n) };
  }
}

/** 모은다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function surroundings(host: CutHost, stopped: () => boolean, counted: Counted): Promise<Surround | null> {
  const { index, tree, builder } = host;
  const over = host.over?.names.length ? host.over : undefined;
  const decks = await counted.decks(stopped);
  if (!decks || stopped()) return null;
  const trees: TreeModel[] = [tree, ...(over?.piercing(index.shift) ?? []).map((f) => f.tree as TreeModel)];
  const className = (id: ExpressId): string => ((t) => ((n) => (n >= 0 ? t.className(n) : ''))(t.nodeOf(ownId(id))))(trees[fileOf(id)]!);
  const scene = over ? over.scene(builder) : builder;
  const things: Thing[] = [];
  const gather = function* (): Paced<true> {
    for (const el of planElements(scene.products, scene.meshes, () => true, className)) {
      if (el.empty || !el.bbox) continue;
      yield;
      const { id, layer: cls, bbox: box } = el;
      const t = trees[fileOf(id)]!;
      let [role, of]: [Role | undefined, ExpressId] = [undefined, id];
      // 벽을 이룬 켜의 부품은 벽이고, 문을 이룬 부품은 문이다
      for (let n = t.nodeOf(ownId(id)); n >= 0; n = t.t.parent[n]!) {
        const own = t.className(n);
        if (n !== t.nodeOf(ownId(id)) && SPATIAL.test(own)) break;
        const whole = /^Ifc(Door|Window)/.exec(own);
        if (whole) [role, of] = [whole[1] === 'Door' ? 'door' : 'window', drawnId(fileOf(id), t.t.ids[n]!)];
        role ??= roleOf(own);
      }
      const deck = ((d) => (d === undefined ? undefined : decks.survey.of.get(d)?.role))(decks.owner.get(id));
      things.push({ id, cls, el, box, of, role: role === 'door' || role === 'window' ? role : deck === 'ceiling' ? 'ceiling' : deck ? 'floor' : (role ?? 'etc') });
    }
    return true;
  };
  if (!(await pacer(() => !stopped())(gather()))) return null;
  const floorOf = floorsBy(host, over);
  return new Surround(things, trees, floorOf, [...countBare(trees, scene.products, /^Ifc(Wall|Column)/, floorOf).values()], decks.mute);
}

/** 점 (x, y)의 위아래로 그은 줄이 삼각형들과 만나는 높이들(낮은 것부터, 1 µm 안의 것은 하나로) */
export function plumb(P: Float64Array, x: number, y: number): number[] {
  const out: number[] = [];
  for (let o = 0; o + 8 < P.length; o += 9) {
    const [ax, ay, bx, by, cx, cy] = [P[o]!, P[o + 1]!, P[o + 3]!, P[o + 4]!, P[o + 6]!, P[o + 7]!];
    if ((ax < x && bx < x && cx < x) || (ax > x && bx > x && cx > x) || (ay < y && by < y && cy < y) || (ay > y && by > y && cy > y)) continue;
    const [u, v, w] = [(bx - x) * (cy - y) - (by - y) * (cx - x), (cx - x) * (ay - y) - (cy - y) * (ax - x), (ax - x) * (by - y) - (ay - y) * (bx - x)];
    const s = u + v + w;
    if (Math.abs(s) < 1e-12 || !((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0))) continue;
    out.push((P[o + 2]! * u + P[o + 5]! * v + P[o + 8]! * w) / s);
  }
  out.sort((a, b) => a - b);
  return out.filter((z, i) => !i || z - out[i - 1]! > 1e-6);
}
/** 점이 닫힌 입체의 속인지: 위로 그은 줄에서 위를 보는 면과 아래를 보는 면을 센다. 겹친 입체들의 속도 속이고, 그 줄에서 닫히지 않은 그물은 속이 없다 */
export function insideAt(P: Float64Array, x: number, y: number, z: number): boolean {
  let [all, above] = [0, 0];
  for (let o = 0; o + 8 < P.length; o += 9) {
    const [ax, ay, bx, by, cx, cy] = [P[o]!, P[o + 1]!, P[o + 3]!, P[o + 4]!, P[o + 6]!, P[o + 7]!];
    if ((ax < x && bx < x && cx < x) || (ax > x && bx > x && cx > x) || (ay < y && by < y && cy < y) || (ay > y && by > y && cy > y)) continue;
    const [u, v, w] = [(bx - x) * (cy - y) - (by - y) * (cx - x), (cx - x) * (ay - y) - (cy - y) * (ax - x), (ax - x) * (by - y) - (ay - y) * (bx - x)];
    const s = u + v + w;
    if (Math.abs(s) < 1e-12 || !((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0))) continue;
    all += Math.sign(s);
    if ((P[o + 2]! * u + P[o + 5]! * v + P[o + 8]! * w) / s > z) above += Math.sign(s);
  }
  return !all && above !== 0;
}
