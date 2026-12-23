/**
 * 속 빈 설비의 깊이를 살의 두께와 상관없이 한 잣대로 잰다(순수, DOM 없음 — 52차). 겹쳤는지는 이미 정해진 뒤이고(clash.ts), 여기서는 깊이와 그 자리만 다시 잰다.
 *
 * 51차까지는 살이 최소 깊이보다 얇은 것만 속을 메워 쟀다. 그래서 같은 벽을 뚫어도 판 0.8 mm 덕트는 벽의 두께, 살 5 mm 관은 살의 두께가 깊이로 적혔다.
 * - 메우는 것은 설비뿐이다. 부재는 있는 그대로 둔다: H형강의 두 날개 사이나 ㄷ자 벽의 안쪽은 살이 아니다
 * - 입체마다 메운다: 관 둘로 된 요소에서 두 관 사이는 속이 아니다. 판 넉 장으로 나눠 만든 덕트처럼 입체마다는 메울 것이 없으면 통째로 본다
 * - 상대가 살을 뚫고 겉까지 나온 것만 메운다. 전선관 속의 전선이나 소켓에 끼운 관이 안쪽에서 살에 조금 파고든 것은 파고든 만큼이 깊이다. 속까지 메우면 속에 든 것의 굵기가 깊이로 적힌다
 */
import { boxGap2, clashOf, corner, inside, measure, shapeOf, soup, treeOf, type Hit, type Shape } from './clashgeom';
import { gapOf } from './gapgeom';
import { outside, prism, sidesOf, spineOf, type V3 } from './passgeom';
import { capped } from './shellcap';

/** 살이 이만큼(m)도 남지 않게 파고들었으면 겉까지 나온 것으로 본다(좌표의 반올림, 둥근 면을 나눈 다각형의 어긋남). 살이 얇으면 그 두께의 4분의 1 */
const LEFT = 1e-3;
/** 트레이처럼 고리가 없는 것은 살이 메운 것의 이만큼보다 얇을 때만 속이 빈 것이다: ㄱ자로 생긴 기기의 안쪽은 속이 아니다 */
const SLIM = 1 / 3;

/** 입체 하나(통째로 메웠으면 요소 전체). full은 속을 메운 것, skin은 그 겉에 정말 있는 면이다(트인 끝을 막은 것과 트레이의 위쪽은 없다) */
interface Part {
  own: Shape;
  hollow: { full: Shape; skin: Shape } | null;
}

const boxed = (list: readonly { box: Float64Array }[]): Float64Array => Float64Array.from({ length: 6 }, (_, k) => list.reduce((m, x) => (k < 3 ? Math.min(m, x.box[k]!) : Math.max(m, x.box[k]!)), k < 3 ? Infinity : -Infinity));
/** 입체들을 한 형상으로 */
function whole(list: readonly Shape[]): Shape {
  if (list.length === 1) return list[0]!;
  const sum = (of: (s: Shape) => number): number => list.reduce((n, s) => n + of(s), 0);
  return { solids: list.flatMap((s) => s.solids), sheet: null, box: boxed(list), tris: sum((s) => s.tris), vol: sum((s) => s.vol), area: sum((s) => s.area), tree: null };
}
/** 삼각형들(아홉 수씩)을 안팎이 없는 면으로 */
function facing(P: Float64Array): Shape {
  const s = soup(P);
  return { solids: [], sheet: { ...s, rim: new Float64Array(0), rimTree: null }, box: s.box, tris: s.n, vol: 0, area: 0, tree: null };
}
const thick = (s: Shape): number => (2 * s.vol) / s.area;
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** 끝에 살의 고리가 있거나 속이 닫힌 것은 고리를 떼어 메우고(shellcap.ts), 아니면 끝까지 같은 단면의 볼록 껍질로 뽑는다(트레이, 판으로 나눠 만든 덕트, 그물이 어긋난 관) */
function* fill(s: Shape): Generator<void, Part['hollow']> {
  const got = s.solids.length === 1 ? yield* capped(s.solids[0]!) : null;
  const spine = spineOf(s);
  const hull = spine && (yield* prism({ n: spine.d, u: spine.u, v: spine.v }, spine.P, spine.lo, spine.hi, [0, 0]));
  if (got) {
    const full = yield* shapeOf([{ id: 'full', positions: got.P as unknown as Float32Array, color: [1, 1, 1, 1], closed: true }]);
    // 메운 것이 껍질과 같으면 껍질을 쓴다: 좌표의 반올림으로 울퉁불퉁한 그물보다 깊이를 꼭 맞게 잰다
    return { full: hull && Math.abs(hull.vol - full.vol) < full.vol * 1e-3 ? hull : full, skin: facing(got.P.slice(0, got.skin * 9)) };
  }
  if (!hull || hull.vol <= s.vol * 1.2 || thick(s) > thick(hull) * SLIM) return null;
  const { d, u, v } = spine;
  const S = sidesOf(spine.P);
  const skin: number[] = [];
  for (const { n, P, N } of s.solids)
    for (let t = 0; t < n; t++) {
      if (!(t & 0xfff)) yield;
      // 옆면 가운데 껍질 위에 놓인 것
      if (Math.abs(dot(d, corner(N, t * 3))) < 0.3 && [0, 3, 6].every((o) => outside(S, [dot(u, corner(P, t * 9 + o)), dot(v, corner(P, t * 9 + o))]) > -1e-4)) for (let q = 0; q < 9; q++) skin.push(P[t * 9 + q]!);
    }
  return { full: hull, skin: facing(Float64Array.from(skin)) };
}

/** 덩이들과, 메울 수 있는 것을 모두 메운 요소(메울 것이 없으면 요소 그대로) */
interface Filled {
  list: readonly Part[];
  all: Shape;
}
const known = new WeakMap<Shape, Filled>();
/** 닫히지 않은 면이 있는 요소는 속을 알 수 없어 그대로 둔다 */
function* filled(s: Shape): Generator<void, Filled> {
  const had = known.get(s);
  if (had) return had;
  let list: Part[] = [];
  for (const x of s.sheet ? [] : s.solids) {
    const own: Shape = s.solids.length === 1 ? s : { solids: [x], sheet: null, box: x.box, tris: x.n, vol: x.vol, area: measure(x.P).area, tree: null };
    list.push({ own, hollow: yield* fill(own) });
  }
  if (list.length > 1 && list.every((x) => !x.hollow)) {
    const hollow = yield* fill(s);
    if (hollow) list = [{ own: s, hollow }];
  }
  const got = { list, all: list.some((x) => x.hollow) ? whole(list.map((x) => x.hollow?.full ?? x.own)) : s };
  known.set(s, got);
  return got;
}

/** 상대가 겉까지 나왔는지: 겉의 면에 닿았거나, 겉이 통째로 상대의 속에 묻혔다 */
function* pierced(own: Shape, skin: Shape, other: Shape): Generator<void, boolean> {
  const near = Math.min(LEFT, thick(own) / 4);
  if (!skin.tris || boxGap2(skin.box, 0, other.box, 0) >= near * near) return false;
  if (yield* gapOf(skin, other, near)) return true;
  const p = corner(skin.sheet!.P, 0);
  for (const s of other.solids) {
    if (p.some((v, k) => v < s.box[k]! || v > s.box[k + 3]!)) continue;
    yield* treeOf(s);
    if (inside(s, p)) return true;
  }
  return false;
}
/** 상대가 뚫고 나온 덩이만 메운 요소. 하나도 없으면 요소 그대로. 상자가 상대와 떨어진 덩이는 깊이에 들지 않아 뺀다 */
function* opened(s: Shape, list: readonly Part[], other: Shape): Generator<void, Shape> {
  const out: Shape[] = [];
  let some = false;
  for (const { own, hollow } of list) {
    if (boxGap2(own.box, 0, other.box, 0) > 0) continue;
    const full = hollow && (yield* pierced(own, hollow.skin, other));
    some ||= !!full;
    out.push(full ? hollow.full : own);
  }
  return some ? whole(out) : s;
}

/**
 * 겹친 두 요소의 깊이를 속이 찬 것으로 다시 잰다. a·b가 설비인지(ma·mb)와 이미 잰 것(hit)을 받고, 메울 것이 없으면 null이다.
 * hit이 살끼리 겹친 것(plain)이면 메운 것은 그것을 품으므로 더 얕을 수 없다
 */
export function* solidly(a: Shape, b: Shape, ma: boolean, mb: boolean, least: number, hit: Hit, plain: boolean): Generator<void, Hit | null> {
  const A = ma ? yield* filled(a) : null;
  const B = mb ? yield* filled(b) : null;
  const x = A && A.all !== a ? yield* opened(a, A.list, B?.all ?? b) : a;
  const y = B && B.all !== b ? yield* opened(b, B.list, A?.all ?? a) : b;
  if (x === a && y === b) return null;
  const got = yield* clashOf(x, y, least);
  return got && !(plain && got.depth < hit.depth) ? { depth: got.depth, at: got.at, rough: got.rough } : null;
}
