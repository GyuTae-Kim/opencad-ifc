/**
 * 입면도에서 보이는 면마다의 재료(110차, 순수 — DOM 없음): 벽 · 지붕 · 바닥판 · 기둥 · 보의 보이는 데를 재료마다의 해치로. 선은 beyond.ts, 땅은 facade.ts, 종이의 무늬와 범례와 DXF의 도면층은 층 평면에서 켜를 나눈 해치와 같다(sheet.ts · dxf.ts — PlanCut.fills의 mat).
 *
 * - 보이는 데: 이쪽을 보는 면을 평면마다 묶고, 그보다 가까운 것들(창문 · 난간 · 다른 부재 모두)이 가린 자리를 도형으로 뺀다. 화소로 어림하지 않는다. 땅 선의 밑도 뺀다
 * - 재료: 그 면에서 1 mm 들어간 데의 켜다. 재질이 하나뿐이면 그것이다. 켜가 여럿인 부재의 옆면(켜가 드러난 마구리)은 무엇으로 덮는지 알 수 없어 비우고, 재질이 적히지 않았거나 켜의 자리를 모르는 것도 비운다
 * - 결정(2026-12-27): 무늬는 재료의 이름에서 짐작하지 않는다(71차 · 83차와 같다). 재료마다 다른 해치를 이름의 차례로 주고 범례에 이름을 적는다. 문 · 창 · 유리벽 · 난간 · 가구에는 넣지 않는다
 * - 일의 양: 면마다 그 앞에 겹친 것들의 변의 수. 통째로 앞에 있는 것은 면마다가 아니라 그 그림자 하나로 가린다
 */
import type { DrawnLayers, ExpressId, LayerFold, LayerPlanes } from '../contracts';
import { patchesOf } from './areagauge';
import { hides, rimOf, type Sheet, sheetsOf } from './checkmath';
import { soup } from './ductgauge';
import { turned } from './layerdraw';
import { areaOf, loopsIn, outlineOf, segsOf, shadowIn, type Segs } from './planarea';
import { type CutElement, type CutOptions, cutSide, DRAWING_AXES, drawingSign, type Paced, type PlanCut, type PlanLine } from './plancut';
import { boxOf, Shelf, type Box } from './shelf';
import { normalOf, sideOf } from './stairtops';
import type { Frame } from './turnedcut';

/** 해치를 넣는 클래스 */
const BODY = /^Ifc(Wall|Slab|Roof|Column|Pile|Beam|Covering|Chimney|Footing|Stair|Ramp|BuildingElementPart)/;
/** 이보다 옆으로 선 면은 보이지 않는 것으로 본다(cos), 켜를 가로질러 보는 면(cos), 같은 깊이, 버리는 넓이(m²) */
const [EDGE, ACROSS, SAME, LEAST] = [0.02, 0.5, 1e-4, 1e-4];
/** 켜를 물어 보는 깊이들(m): 굽은 벽의 그물은 켜의 경계보다 조금 안쪽일 수 있다 */
const DEEP = [1e-3, 5e-3, 0.02];

/** 이쪽에서 본 요소: u가 도면의 오른쪽, v가 위, z가 보는 사람에게서 멀어지는 깊이 */
interface Seen {
  el: CutElement;
  sheets: Sheet[];
  box: Box;
  near: number;
  far: number;
  whole?: Segs;
}
/** 보이는 면 하나: 재료를 물어 볼 점(틀의 좌표, 깊이마다)과 면의 방향, 보이는 자리(도면의 m) */
export interface FacadeFace {
  id: ExpressId;
  layer: string;
  spots: readonly (readonly [number, number, number])[];
  n: readonly [number, number, number];
  segs: Segs;
}

/** 보이는 면들. elements와 cut은 도면을 자른 것 그대로(비스듬하면 틀로 옮긴 것), ground는 땅 선. lost는 도형을 셈하지 못한 면의 수 */
export function* facadeFaces(elements: readonly CutElement[], cut: CutOptions, ground: readonly PlanLine[]): Paced<{ faces: FacadeFace[]; lost: number }> {
  const axis = cut.axis ?? 1;
  const [ua, va] = DRAWING_AXES[axis]!;
  const [side, sign] = [cutSide(cut), drawingSign(cut)];
  const k = cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1;
  const seen: Seen[] = [];
  const shelf = new Shelf<number>();
  for (const el of elements) {
    if (el.empty || !el.bbox) continue;
    yield;
    const { P, T } = soup(el);
    const out = sideOf(P, T, el.meshes.every((m) => m.closed));
    const list: { tag: string; p: number[] }[] = [];
    const flat: number[] = [];
    let [near, far] = [Infinity, -Infinity];
    for (let t = 0; t + 2 < T.length; t += 3) {
      const n = normalOf(P, T[t]!, T[t + 1]!, T[t + 2]!);
      const facing = n[axis]! * side * (out || 1);
      if (Math.abs(facing) < EDGE * Math.hypot(...n) || (out && facing < 0)) continue;
      const p = [0, 1, 2].flatMap((i) => [P[T[t + i]! + ua]! * sign, P[T[t + i]! + va]!, side * (cut.z - P[T[t + i]! + axis]!)]);
      list.push({ tag: '', p });
      for (const v of p) flat.push(v);
      [near, far] = [Math.min(near, p[2]!, p[5]!, p[8]!), Math.max(far, p[2]!, p[5]!, p[8]!)];
    }
    if (!list.length) continue;
    const box = boxOf(flat.flatMap((v, i) => (i % 3 === 0 ? [v, flat[i + 1]!] : [])));
    shelf.add(box, seen.length);
    seen.push({ el, sheets: sheetsOf(list), box, near, far });
  }
  const wholeOf = (s: Seen): Segs => (s.whole ??= shadowIn(s.sheets.flatMap((x) => x.P), Array.from({ length: s.sheets.reduce((n, x) => n + x.P.length / 3, 0) }, (_, i) => i * 3)));
  // 땅 선의 밑
  const [su, sv] = [sign * (cut.shift[ua] ?? 0), cut.shift[va] ?? 0];
  const soil = ground.flatMap(({ points: p }) => {
    const l = p.map((v, i) => v * k - (i % 2 ? sv : su));
    const low = seen.reduce((m, s) => Math.min(m, s.box[1]), Infinity) - 1;
    const ring = [...l, l.at(-2)!, low, l[0]!, low];
    return low < Infinity ? ((s) => (areaOf(s) < 0 ? segsOf(Array.from({ length: ring.length }, (_, i) => ring[ring.length - 2 - (i - (i % 2)) + (i % 2)]!)) : s))(segsOf(ring)) : [];
  });
  const faces: FacadeFace[] = [];
  let lost = 0;
  for (const [i, own] of seen.entries()) {
    if (!BODY.test(own.el.layer)) continue;
    for (const [m, one] of own.sheets.entries()) {
      yield;
      const at = (x: number, y: number): number => one.plane[0] * x + one.plane[1] * y + one.plane[2];
      const h = [at(one.box[0], one.box[1]), at(one.box[2], one.box[1]), at(one.box[2], one.box[3]), at(one.box[0], one.box[3])];
      const [lo, hi] = [Math.min(h[0]!, h[1]!, h[2]!, h[3]!), Math.max(h[0]!, h[1]!, h[2]!, h[3]!)];
      const block: Segs = [...soil];
      const met = new Set<number>();
      shelf.some(one.box, (j) => (met.add(j), false));
      for (const j of met) {
        const o = seen[j]!;
        if (o.near >= hi + SAME) continue;
        if (j !== i && o.far < lo - SAME) for (const v of wholeOf(o)) block.push(v);
        else for (const [q, s] of o.sheets.entries()) if (s !== one) hides(s, one, one.box, j < i || (j === i && q < m), block);
      }
      const got = yield* outlineOf([rimOf(one), block], (has) => has(0) && !has(1));
      if (!got) lost++;
      if (!got?.length || !(areaOf(got) > LEAST)) continue;
      // 켜를 물을 점: 그 면의 가장 넓은 세모의 가운데
      let [best, spot] = [0, [0, 0]];
      for (let t = 0; t + 2 < one.T.length; t += 3) {
        const [a, b, c] = [one.T[t]!, one.T[t + 1]!, one.T[t + 2]!];
        const twice = Math.abs((one.P[b]! - one.P[a]!) * (one.P[c + 1]! - one.P[a + 1]!) - (one.P[b + 1]! - one.P[a + 1]!) * (one.P[c]! - one.P[a]!));
        if (twice > best) [best, spot] = [twice, [(one.P[a]! + one.P[b]! + one.P[c]!) / 3, (one.P[a + 1]! + one.P[b + 1]! + one.P[c + 1]!) / 3]];
      }
      const to = (u: number, v: number, z: number): [number, number, number] => ((p) => ((p[ua] = u), (p[va] = v), (p[axis] = z), p))([0, 0, 0] as [number, number, number]);
      const long = Math.hypot(one.plane[0], one.plane[1], 1);
      faces.push({
        id: own.el.id, layer: own.el.layer,
        // 면에 곧게 안으로
        spots: DEEP.map((d) => ((u, v, z) => to(u * sign, v, cut.z - side * z))(spot[0]! - (one.plane[0] * d) / long, spot[1]! - (one.plane[1] * d) / long, at(spot[0]!, spot[1]!) + d / long)),
        n: to((0 - one.plane[0] * sign) / long, (0 - one.plane[1]) / long, (0 - side) / long),
        segs: got.map((v, q) => v + (q % 2 ? sv : su)),
      });
    }
  }
  return { faces, lost };
}

const dot = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
/** 면이 어느 켜의 것인지. 켜를 가로질러 보는 면이거나 찾지 못하면 -1 */
function layerAt(cuts: LayerPlanes | LayerFold, { spots, n }: Pick<FacadeFace, 'spots' | 'n'>): number {
  if (!('rows' in cuts)) return Math.abs(dot(cuts.n, n)) < ACROSS ? -1 : cuts.at.filter((v) => v < dot(cuts.n, spots[0]!)).length;
  const last = cuts.rows[0]!.length / 2 - 2;
  for (const p of spots) {
    const [x, y] = [dot(cuts.x, p), dot(cuts.y, p)];
    for (let j = 0; j + 1 < cuts.rows.length; j++) {
      const [a, b] = [cuts.rows[j]!, cuts.rows[j + 1]!];
      for (let m = 0; m <= last; m++) {
        const q = [a[m * 2]!, a[m * 2 + 1]!, a[m * 2 + 2]!, a[m * 2 + 3]!, b[m * 2 + 2]!, b[m * 2 + 3]!, b[m * 2]!, b[m * 2 + 1]!];
        let inside = false;
        for (let i = 0, o = 6; i < 8; o = i, i += 2) if (q[i + 1]! > y !== q[o + 1]! > y && x < ((q[o]! - q[i]!) * (y - q[i + 1]!)) / (q[o + 1]! - q[i + 1]!) + q[i]!) inside = !inside;
        // 가운데 켜가 드러난 데는 마구리다
        if (inside) return m && m < last ? -1 : m;
      }
    }
  }
  return -1;
}
/** 보이는 면들을 재료마다의 해치로(도면의 단위 — toMetre). bare는 재료를 알 수 없어 비운 부재의 수 */
export function facadeFills(faces: readonly FacadeFace[], of: ReadonlyMap<ExpressId, DrawnLayers | null>, toMetre: number, F?: Frame): { fills: NonNullable<PlanCut['fills']>; bare: number } {
  const k = toMetre > 0 && Number.isFinite(toMetre) ? toMetre : 1;
  const fills = new Map<string, NonNullable<PlanCut['fills']>[number]>();
  const [bare, kept] = [new Set<ExpressId>(), new Set<ExpressId>()];
  for (const f of faces) {
    const own = of.get(f.id);
    const at = !own || own.why !== undefined ? -1 : own.cuts ? layerAt(F ? turned(own.cuts, F) : own.cuts, f) : own.parts.length === 1 ? 0 : -1;
    const part = own?.parts[at];
    if (!part || part.word) {
      bare.add(f.id);
      continue;
    }
    kept.add(f.id);
    const key = `${f.id} ${part.name}`;
    const fill = fills.get(key) ?? fills.set(key, { id: f.id, layer: f.layer, regions: [], mat: part.name }).get(key)!;
    for (const { loops } of patchesOf(loopsIn(f.segs))) fill.regions.push(loops.map((l) => l.map((v) => v / k)));
  }
  return { fills: [...fills.values()], bare: [...bare].filter((id) => !kept.has(id)).length };
}
