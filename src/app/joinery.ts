/**
 * 문과 창을 재고 종류로 묶어 번호를 매긴다(80차, 순수 — DOM 없음): 창호표(joinerysheet.ts)와 층 평면의 번호(joinerymarks.ts)가 같은 답을 쓴다. 앱은 그것을 고를 때만 받는다.
 * 파일에 적힌 것은 워커(src/ifc/model/joinery.ts)가, 모을 요소와 층은 cutjobs.ts가 준다.
 *
 * - 크기는 형상에서 잰 개구부의 폭 × 높이다(명세의 OverallWidth · OverallHeight도 개구부의 크기다). 개구부가 없거나(커튼월 속의 문) 다른 것과 함께 쓰면 문틀 · 창틀의 바깥이고, 형상이 없으면 파일에 적힌 크기다.
 *   어느 것인지 늘 함께 적는다. 파일에 적힌 크기가 잰 것과 1 mm 넘게 다르면 잰 것을 적고 다르다고 말한다.
 *   네모가 아닌 것(아치 · 둥근 창 · 세모 · 기운 윗변 — 81차)의 크기는 앞에서 본 상자의 것이라, 그렇다고 말하고 양옆의 곧은 변의 길이를 함께 준다(sides)
 * - 앞에서 본 틀: 명세대로 폭은 배치의 X, 높이는 Z이고 +Y를 바라본다(문짝이 열려 나가는 쪽). 배치의 축이 형상과 맞지 않는 파일(모두 원점에 놓고 형상을 돌려 적은 것)이 있어, 가장 넓은 면의 방향으로 확인한다:
 *   그 면이 배치의 앞과 10° 안이면 그 면에 맞추고, 아니면 배치의 틀로 잰 상자가 면의 틀로 잰 것의 1.5배를 넘거나 앞뒤로 더 두꺼울 때 면의 틀을 쓴다. 그때는 어느 쪽이 앞인지 모르므로 여는 선을 그리지 않는다
 * - 결정(2026-12-25): 한 종류는 문인지 창인지 · 타입의 이름 · 크기(0.5 mm 안) · 무엇을 잰 크기인지 · 여는 방식이 같은 것이다. 타입 객체가 아니라 이름으로 묶는다: 요소마다 타입 객체를 하나씩 적는 파일이 있다.
 *   이름이 같아도 타입 객체가 다르고 앞에서 본 모양도 다르면 다른 종류다(이름에 크기만 적은 외여닫이문과 유리문). 타입이 없으면 앞에서 본 모양까지 같아야 한다. 벽의 두께에 따라 문틀의 깊이만 다른 것은 한 종류다
 * - 결정(2026-12-25): 왼쪽 문과 오른쪽 문은 한 종류이고 수를 따로 센다. 여는 방식이 적혀 있지 않으면 어느 쪽이 왼쪽인지 말하지 않고, 앞에서 본 모양이 거울처럼 뒤집힌 것의 수만 센다
 * - 번호: 요소의 Tag가 종류마다 하나로 맞고(빈 것이 없고 두 종류가 나눠 쓰지 않고), 그런 요소가 둘 넘는 종류가 하나라도 있으면 그것을 쓴다. 종류마다 요소가 하나뿐이면 Tag가 종류의 번호인지 요소의 일련번호인지
 *   알 수 없다. 아니면 큰 것부터 문은 D1, 창은 W1로 매기고, 파일의 어느 Tag와 같은 번호는 건너뛴다. 문과 창은 따로 본다
 * - 두 파일이 꼭 같은 자리(1 mm)에 적은 것은 앞 파일의 것만 센다
 * - 일의 양: 요소마다 삼각형의 수, 종류마다 (요소의 수) × (모양의 수)
 */
import type { ExpressId, Joinery } from '../contracts';
import { hullOf, soup } from './ductgauge';
import type { CutElement, Paced } from './plancut';
import type { Frame } from './turnedcut';

type V3 = [number, number, number];
type P2 = [number, number];
const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const cross = (a: ArrayLike<number>, b: ArrayLike<number>): V3 => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
const unit = (a: ArrayLike<number>): V3 => {
  const l = Math.hypot(a[0]!, a[1]!, a[2]!) || 1;
  return [a[0]! / l, a[1]! / l, a[2]! / l];
};

/** 요소가 든 층: 층마다 하나인 열쇠와 이름, 바닥의 높이(장면 z) */
export interface JoineryFloor {
  key: string;
  name: string;
  z: number;
  /** 건물의 이름(건물이 여럿일 때만 — 82차) */
  house?: string;
}
/** 문이나 창 하나: 파일에 적힌 것(축과 개구부는 처음 연 파일의 장면 좌표)과 그 형상(부품까지), 든 층 */
export interface Fitting {
  /** 도면의 번호(plancut.ts drawnId) */
  id: ExpressId;
  said: Joinery;
  shape: CutElement | null;
  floor: JoineryFloor | null;
}
/** 무엇을 잰 크기인지: 개구부 · 틀의 바깥 · 파일에 적힌 것 · 모름 */
export type SizedBy = 'opening' | 'frame' | 'file' | '';
/** 잰 것 하나 */
export interface Gauged extends Fitting {
  /** 앞에서 본 틀(행마다 폭 · 보는 쪽 · 위의 단위 벡터)과, 배치에서 얻어 앞뒤를 아는지 */
  frame: Frame;
  sure: boolean;
  by: SizedBy;
  w: number;
  h: number;
  /** 틀의 좌표에서 크기를 잰 네모와 형상의 상자: 왼쪽 · 아래 · 오른쪽 · 위, 상자는 그 뒤에 앞 · 뒤 */
  sized: readonly [number, number, number, number];
  box: readonly [number, number, number, number, number, number] | null;
  /** 크기를 잰 것이 네모가 아니면(81차) 앞에서 본 왼쪽과 오른쪽의 곧은 변의 길이 */
  sides?: readonly [number, number];
  /** 바닥에서 밑까지(m). 층을 모르면 없다 */
  sill?: number;
  hand: 'left' | 'right' | '';
  /** 앞에서 본 모양(맨 아래 lookOf) */
  look: readonly number[] | null;
}
/** 한 종류 */
export interface JoineryKind {
  mark: string;
  door: boolean;
  type: string;
  by: SizedBy;
  w: number;
  h: number;
  /** 여는 방식(왼쪽 · 오른쪽을 뺀 열거 값)과 창짝의 방식들 */
  operation: string;
  panels: readonly string[];
  items: readonly Gauged[];
  /** 그림이 될 것 */
  face: Gauged;
  left: number;
  right: number;
  /** 여는 방식이 적혀 있지 않고 그림과 좌우가 반대인 것, 그림과 모양이 다른 것의 수 */
  flipped: number;
  odd: number;
  /** 잰 것과 다른, 파일에 적힌 크기들 */
  told: readonly (readonly [number, number])[];
}
export interface JoinerySurvey {
  /** 번호의 차례(문 먼저) */
  kinds: readonly JoineryKind[];
  /** 요소마다의 종류와 잰 것 */
  of: ReadonlyMap<ExpressId, { kind: JoineryKind; one: Gauged }>;
  /** 층들(낮은 것부터) */
  floors: readonly JoineryFloor[];
  /** 번호를 파일의 Tag에서 얻었는지. 문이나 창이 없으면 없다 */
  tagged: { door?: boolean; window?: boolean };
  /** 앞 파일의 것과 같은 자리라 세지 않은 수 */
  twins: number;
}

/** 같은 크기로 보는 차이와 적힌 크기가 다르다고 보는 차이(m), 앞에서 본 모양이 같다고 보는 차이(폭과 높이에 견준 비) */
const SAME = 5e-4;
const OFF = 1e-3;
const ALIKE = 3e-4;

type Box6 = [number, number, number, number, number, number];
/** 점들(xyz 차례)을 틀에서 본 상자: 왼쪽 · 아래 · 오른쪽 · 위 · 앞 · 뒤 */
function spanOf(P: ArrayLike<number>, F: Frame): Box6 {
  const b: Box6 = [Infinity, Infinity, -Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i + 2 < P.length; i += 3) {
    const [x, y, z] = F.map((f) => f[0]! * P[i]! + f[1]! * P[i + 1]! + f[2]! * P[i + 2]!) as V3;
    b[0] = Math.min(b[0], x), b[2] = Math.max(b[2], x), b[1] = Math.min(b[1], z), b[3] = Math.max(b[3], z), b[4] = Math.min(b[4], y), b[5] = Math.max(b[5], y);
  }
  return b;
}
/** 네모가 아니라고 보는, 볼록한 둘레가 상자에서 비운 넓이의 비와, 곧게 섰다고 보는 변의 기울기(원호를 720토막으로 나눈 첫 토막은 0.0044다) */
const HOLLOW = 1e-3;
const UPRIGHT = 2e-3;
/** 앞에서 본 점들의 볼록한 둘레(반시계). 상자를 다 채우면(네모면) null */
export function ringOf(points: P2[], [x0, y0, x1, y1]: readonly number[]): P2[] | null {
  const ring = hullOf(points, 1e-6);
  const area = ring.reduce((s, [x, y], i) => ((q) => s + (x * q[1] - q[0] * y) / 2)(ring[(i + 1) % ring.length]!), 0);
  return area < (1 - HOLLOW) * (x1! - x0!) * (y1! - y0!) ? ring : null;
}
/** 둘레에서 왼쪽(내려가는)과 오른쪽(올라가는)의 곧게 선 변의 길이 */
function sidesOf(ring: readonly P2[]): [number, number] {
  const out: [number, number] = [0, 0];
  ring.forEach(([x, y], i) => {
    const q = ring[(i + 1) % ring.length]!;
    if (Math.abs(q[0] - x) <= UPRIGHT * Math.abs(q[1] - y)) out[q[1] > y ? 1 : 0] += Math.abs(q[1] - y);
  });
  return out;
}

/** 앞을 보는 방향 n(단위 벡터)에서 틀: 위는 그 면을 따라 가장 가파르게 올라가는 쪽 */
function facing(n: Readonly<V3>, side: ArrayLike<number>): Frame {
  // 눕힌 창(지붕창)은 위가 없다: 폭의 방향을 받는다
  const x = Math.hypot(n[0], n[1]) < 0.02 ? unit(cross(cross(n, side), n)) : unit(cross(n, [0, 0, 1]));
  return [x, [...n], cross(x, n)];
}

/** 삼각형들에서 가장 넓은 방향과, 그것과 직각인 것 가운데 가장 넓은 방향 */
function broadest(P: Float64Array, T: readonly number[]): [V3, V3] | null {
  const by = new Map<string, V3>();
  for (let i = 0; i + 2 < T.length; i += 3) {
    const [a, b, c] = [T[i]!, T[i + 1]!, T[i + 2]!];
    const n = cross([P[b]! - P[a]!, P[b + 1]! - P[a + 1]!, P[b + 2]! - P[a + 2]!], [P[c]! - P[a]!, P[c + 1]! - P[a + 1]!, P[c + 2]! - P[a + 2]!]);
    const l = Math.hypot(...n);
    if (!(l > 1e-12)) continue;
    const big = [0, 1, 2].reduce((m, k) => (Math.abs(n[k]!) > Math.abs(n[m]!) + l * 1e-6 ? k : m), 0);
    const s = Math.sign(n[big]!);
    const key = n.map((v) => Math.round((v * s * 1000) / l)).join();
    const sum = by.get(key);
    if (sum) for (let k = 0; k < 3; k++) sum[k]! += n[k]! * s;
    else by.set(key, n.map((v) => v * s) as V3);
  }
  const list = [...by.values()].sort((a, b) => Math.hypot(...b) - Math.hypot(...a));
  if (!list.length) return null;
  const n = unit(list[0]!);
  return [n, unit(list.find((v) => Math.abs(dot(unit(v), n)) < 0.02) ?? cross(n, Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]))];
}

/** 앞에서 본 틀(맨 위 주석) */
function frameOf(said: Joinery, P: Float64Array, T: readonly number[]): { frame: Frame; sure: boolean } {
  const wide = broadest(P, T);
  const a = said.axes;
  const own: Frame | null = a && [0, 3, 6].every((i) => Math.abs(Math.hypot(a[i]!, a[i + 1]!, a[i + 2]!) - 1) < 1e-3) ? [a.slice(0, 3), a.slice(3, 6), a.slice(6, 9)].map((v) => unit(v)) : null;
  if (!wide) return { frame: own ?? facing([0, 1, 0], [1, 0, 0]), sure: !!own };
  const [n, side] = wide;
  const bulk = (F: Frame): [volume: number, x: number, y: number, z: number] => {
    const b = spanOf(P, F);
    const [x, z, y] = [b[2] - b[0], b[3] - b[1], b[5] - b[4]];
    return [x * (y + SAME) * z, x, y, z];
  };
  // 세운 것은 가장 넓은 면이 보는 쪽의 수평선이 폭이다. 배치가 있으면 그 앞뒤를 따른다
  const toward = own && dot(own[1]!, n) < 0 ? (n.map((v) => -v) as V3) : n;
  const plain = facing(toward, side);
  if (!own) return { frame: plain, sure: false };
  const [vol, x, y, z] = bulk(own);
  if (Math.abs(dot(own[1]!, n)) > 0.985) {
    // 형상을 조금 돌려 적은 것: 배치의 앞을 면에 맞춘다
    const up = unit(cross(cross(toward, own[2]!), toward));
    const near: Frame = [cross(toward, up), [...toward], up];
    return { frame: bulk(near)[0] < vol * 0.999 ? near : own, sure: true };
  }
  const near = (p: number, q: number): boolean => p > 0 && Math.abs(p - q) <= 0.1 * p;
  const told = near(said.width, x) && near(said.height, z);
  const swapped = said.width > 0 && Math.abs(said.width - y) < Math.abs(said.width - x);
  return vol <= 1.5 * bulk(plain)[0] && (told || (y <= 2.5 * Math.min(x, z) && !swapped)) ? { frame: own, sure: true } : { frame: plain, sure: false };
}

/**
 * 앞에서 본 모양을 말하는 수들: 폭과 높이(m), 그리고 폭과 높이를 1로 볼 때 앞뒤로 보이는 면을 모두 앞에 비춘 넓이와 그 가운데, 가로 · 세로로 퍼진 정도. 넓이의 적분이라 삼각형을 나눈 법이나 점의 차례와 상관없고, 앞뒤 깊이만 다르면 같다.
 * 좌우를 뒤집은 것은 넷째(FLIPS)와 여덟째의 부호가 반대다
 */
function lookOf(P: Float64Array, T: readonly number[], F: Frame, b: Box6): number[] {
  const [mid, low, w, h] = [(b[0] + b[2]) / 2, b[1], b[2] - b[0], b[3] - b[1]];
  if (!(w > 0) || !(h > 0)) return [w, h];
  const [X, , Z] = F as [number[], number[], number[]];
  let [s, su, sv, uu, vv, uv] = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i + 2 < T.length; i += 3) {
    const [u0, v0, u1, v1, u2, v2] = [0, 1, 2].flatMap((k) => {
      const j = T[i + k]!;
      return [(P[j]! * X[0]! + P[j + 1]! * X[1]! + P[j + 2]! * X[2]! - mid) / w, (P[j]! * Z[0]! + P[j + 1]! * Z[1]! + P[j + 2]! * Z[2]! - low) / h];
    }) as [number, number, number, number, number, number];
    const a = Math.abs((u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0)) / 2;
    const [u, v] = [u0 + u1 + u2, v0 + v1 + v2];
    s += a;
    su += (a * u) / 3;
    sv += (a * v) / 3;
    uu += (a * (u0 * u0 + u1 * u1 + u2 * u2 + u * u)) / 12;
    vv += (a * (v0 * v0 + v1 * v1 + v2 * v2 + v * v)) / 12;
    uv += (a * (u0 * v0 + u1 * v1 + u2 * v2 + u * v)) / 12;
  }
  return s > 0 ? [w, h, s, su / s, sv / s, uu / s, vv / s, uv / s] : [w, h];
}
const FLIPS = [3, 7];
/** 두 모양이 같은지. flip이 -1이면 한쪽을 좌우로 뒤집어 본다. blur는 그물의 자리가 거친 만큼(m) */
const sameLook = (a: readonly number[] | null, b: readonly number[] | null, flip: 1 | -1, blur: number): boolean =>
  a === b || (!!a && !!b && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]! * (FLIPS.includes(i) ? flip : 1)) <= (i < 2 ? Math.max(SAME, blur) : Math.max(ALIKE, blur / Math.min(a[0]!, a[1]!)) * (i === 2 ? Math.max(1, v) : 1))));

/** 왼쪽 · 오른쪽을 뺀 여는 방식과, 어느 쪽인지. 창은 창짝이 하나일 때만 */
function handOf({ door, operation, panels }: Joinery): { operation: string; panels: readonly string[]; hand: Gauged['hand'] } {
  const none = /^(NOTDEFINED|USERDEFINED)?$/;
  const side = (s: string | undefined): Gauged['hand'] => (s === 'LEFT' ? 'left' : s === 'RIGHT' ? 'right' : '');
  if (door) {
    const [, base = operation, way] = /^(.*)_(LEFT|RIGHT)$/.exec(operation) ?? [];
    return { operation: none.test(base) ? '' : base, panels, hand: side(way) };
  }
  const [, base = '', way] = panels.length === 1 ? (/^(.*)(LEFT|RIGHT)HAND$/.exec(panels[0]!) ?? []) : [];
  return { operation: none.test(operation) ? '' : operation, panels: base ? [base] : panels, hand: side(way) };
}

/** 하나를 잰다 */
export function gaugeJoinery(f: Fitting): Gauged {
  const { said, shape, floor } = f;
  const { P, T } = shape ? soup(shape) : { P: Float64Array.from(said.opening ?? []), T: [] };
  const { frame, sure } = frameOf(said, P, T);
  const hole = said.opening?.length ? spanOf(said.opening, frame) : null;
  const box = shape && P.length ? spanOf(P, frame) : null;
  // 둥근 데가 있는 틀은 그리는 그물보다 잘게 나눠 잰 점까지 나간다
  const rim = !hole && box && said.rim?.length ? spanOf(said.rim, frame) : null;
  const b = hole ?? (rim ? (box!.map((v, i) => ([2, 3, 5].includes(i) ? Math.max : Math.min)(v, rim[i]!)) as Box6) : box);
  const Q = hole ? said.opening! : P;
  const [X, , Z] = frame as [number[], number[], number[]];
  const ring = b && ringOf(Array.from({ length: Q.length / 3 }, (_, i): P2 => ((p) => [dot(X, p), dot(Z, p)])(Q.slice(i * 3, i * 3 + 3))), b);
  const low = (Q: ArrayLike<number>): number => {
    let z = Infinity;
    for (let i = 2; i < Q.length; i += 3) z = Math.min(z, Q[i]!);
    return z;
  };
  return {
    ...f,
    frame,
    sure,
    by: hole ? 'opening' : box ? 'frame' : said.width > 0 && said.height > 0 ? 'file' : '',
    w: b ? b[2] - b[0] : said.width,
    h: b ? b[3] - b[1] : said.height,
    sized: b ? [b[0], b[1], b[2], b[3]] : [0, 0, said.width, said.height],
    box,
    ...(ring ? { sides: sidesOf(ring) } : {}),
    ...(b && floor && Number.isFinite(floor.z) ? { sill: (hole || !said.rim?.length ? low(Q) : Math.min(low(P), low(said.rim))) - floor.z } : {}),
    hand: handOf(said).hand,
    look: box && lookOf(P, T, frame, box),
  };
}

/** 가까운 것끼리: 차례로 놓아 이웃한 것과의 사이가 near를 넘는 데서 나눈다 */
function parted<T>(list: readonly T[], at: (v: T) => number, near: number): T[][] {
  const out: T[][] = [];
  let last = -Infinity;
  for (const v of [...list].sort((a, b) => at(a) - at(b))) {
    if (at(v) - last > near) out.push([]);
    out[out.length - 1]!.push(v);
    last = at(v);
  }
  return out;
}
const middle = (l: readonly number[]): number => [...l].sort((a, b) => a - b)[l.length >> 1]!;
const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** 앞 파일의 것과 꼭 같은 자리에 놓인 것을 뺀다 */
function lone(list: readonly Fitting[], fileOf: (id: ExpressId) => number): Fitting[] {
  if (!list.some((f) => fileOf(f.id))) return [...list];
  const cells = new Map<string, Fitting[]>();
  const at = (f: Fitting): number[] => [0, 1, 2].map((i) => Math.floor((f.shape!.bbox![i]! + f.shape!.bbox![i + 3]!) / 0.2));
  return list.filter((f) => {
    if (!f.shape?.bbox) return true;
    const [x, y, z] = at(f) as V3;
    for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) for (const k of [-1, 0, 1])
      if (cells.get(`${x + i},${y + j},${z + k}`)?.some((o) => fileOf(o.id) < fileOf(f.id) && o.said.door === f.said.door && [0, 1, 2, 3, 4, 5].every((n) => Math.abs(o.shape!.bbox![n]! - f.shape!.bbox![n]!) <= OFF))) return false;
    const key = `${x},${y},${z}`;
    cells.get(key)?.push(f) ?? cells.set(key, [f]);
    return true;
  });
}

/** 번호를 매긴다: Tag가 종류마다 하나로 맞으면 그것을, 아니면 앞 글에 차례를 */
function numbered(kinds: JoineryKind[], letter: string, used: ReadonlySet<string>): boolean {
  const tags = kinds.map((k) => new Set(k.items.map((i) => i.said.tag)));
  const fits = tags.every((t) => t.size === 1 && !t.has('')) && new Set(tags.map((t) => [...t][0])).size === kinds.length && kinds.some((k) => k.items.length > 1);
  if (fits) {
    kinds.forEach((k, i) => (k.mark = [...tags[i]!][0]!));
    kinds.sort((a, b) => natural.compare(a.mark, b.mark));
  } else {
    let n = 0;
    for (const k of kinds) {
      do k.mark = `${letter}${++n}`;
      while (used.has(k.mark));
    }
  }
  return fits;
}

/** 같은 타입 객체를 쓰는 모양끼리 묶는다(타입 객체 없이 이름만 적은 것은 서로 같은 타입이다). 일의 양: 모양의 수 × 묶음의 수 */
function related<L extends { items: readonly Gauged[] }>(looks: readonly L[]): L[][] {
  const out: { types: Set<string>; list: L[] }[] = [];
  for (const l of looks) {
    const types = new Set(l.items.map(({ id, said }) => (said.typeId ? `${id - said.id}:${said.typeId}` : '')));
    const met = out.filter((o) => [...types].some((t) => o.types.has(t)));
    const own = met[0] ?? { types: new Set<string>(), list: [] };
    if (!met.length) out.push(own);
    for (const m of met.slice(1)) {
      own.list.push(...m.list);
      m.types.forEach((t) => own.types.add(t));
      out.splice(out.indexOf(m), 1);
    }
    own.list.push(l);
    types.forEach((t) => own.types.add(t));
  }
  return out.map((o) => o.list);
}

/** 모든 문과 창을 재고 묶는다. fileOf는 번호가 든 파일의 차례(plancut.ts) */
export function* surveyJoinery(all: readonly Fitting[], fileOf: (id: ExpressId) => number): Paced<JoinerySurvey> {
  const list = lone(all, fileOf);
  const groups = new Map<string, Gauged[]>();
  let reach = 0;
  for (const f of list) {
    yield;
    const g = gaugeJoinery(f);
    for (const v of f.shape?.bbox ? Array.from(f.shape.bbox) : []) reach = Math.max(reach, Math.abs(v));
    const { operation, panels } = handOf(f.said);
    const key = JSON.stringify([f.said.door, f.said.type, g.by, operation, panels]);
    groups.get(key)?.push(g) ?? groups.set(key, [g]);
  }
  // 장면의 원점에서 먼 층은 그물의 자리가 거칠다
  const blur = 4 * reach * 2 ** -21;
  const kinds: JoineryKind[] = [];
  for (const same of groups.values()) {
    yield;
    for (const sized of parted(same, (g) => g.w, Math.max(SAME, blur)).flatMap((l) => parted(l, (g) => g.h, Math.max(SAME, blur)))) {
      /** 앞에서 본 모양이 같은 것끼리. 뒤집힌 것도 함께 */
      const looks: { look: Gauged['look']; sure: boolean; items: Gauged[]; flipped: Set<Gauged> }[] = [];
      for (const g of sized.sort((a, b) => Number(b.sure) - Number(a.sure) || a.id - b.id)) {
        const met = looks.find((l) => sameLook(l.look, g.look, 1, blur) || sameLook(l.look, g.look, -1, blur));
        if (!met) looks.push({ look: g.look, sure: g.sure, items: [g], flipped: new Set() });
        else {
          met.items.push(g);
          // 앞뒤를 모르는 것은 뒤에서 본 것일 수 있다
          if (met.sure && g.sure && !sameLook(met.look, g.look, 1, blur)) met.flipped.add(g);
        }
      }
      const { door, type } = sized[0]!.said;
      for (const part of type ? related(looks) : looks.map((l) => [l])) {
        // 그림은 형상이 있는 것 가운데 가장 많은 모양에서
        const most = part.reduce((m, l) => (!m.look || (l.look && l.items.length > m.items.length) ? l : m));
        const items = part.flatMap((l) => l.items);
        const count = (hand: Gauged['hand']): number => items.filter((g) => g.hand === hand).length;
        const [left, right] = [count('left'), count('right')];
        const side = right > left ? 'right' : left ? 'left' : '';
        const more = most.flipped.size > most.items.length / 2;
        const face = most.items.find((g) => g.hand === side && (side || most.flipped.has(g) === more)) ?? most.items[0]!;
        const told: [number, number][] = [];
        for (const { said, by, w, h } of items) if (by !== 'file' && ((said.width && Math.abs(said.width - w) > OFF + blur) || (said.height && Math.abs(said.height - h) > OFF + blur)) && !told.some(([p, q]) => Math.abs(p - said.width) < SAME && Math.abs(q - said.height) < SAME)) told.push([said.width, said.height]);
        kinds.push({
          mark: '',
          door,
          type,
          by: sized[0]!.by,
          w: middle(items.map((g) => g.w)),
          h: middle(items.map((g) => g.h)),
          ...(({ operation, panels }) => ({ operation, panels }))(handOf(sized[0]!.said)),
          items,
          face,
          left,
          right,
          flipped: left + right ? 0 : more ? most.items.length - most.flipped.size : most.flipped.size,
          odd: items.length - most.items.length - part.reduce((n, l) => n + (l.look ? 0 : l === most ? 0 : l.items.length), 0),
          told,
        });
      }
    }
  }
  // 그물의 반올림이 차례를 정하지 않게 1 mm로
  const mm = (v: number): number => Math.round(v * 1e3);
  kinds.sort((a, b) => Number(b.door) - Number(a.door) || mm(b.w) - mm(a.w) || mm(b.h) - mm(a.h) || natural.compare(a.type, b.type) || natural.compare(a.operation, b.operation) || a.items[0]!.id - b.items[0]!.id);
  const used = new Set(list.map((f) => f.said.tag));
  const [doors, windows] = [true, false].map((d) => kinds.filter((k) => k.door === d)) as [JoineryKind[], JoineryKind[]];
  const tagged = { ...(doors.length ? { door: numbered(doors, 'D', used) } : {}), ...(windows.length ? { window: numbered(windows, 'W', used) } : {}) };
  const sorted = [...doors, ...windows];
  const floors = new Map(list.flatMap((f) => (f.floor ? [[f.floor.key, f.floor] as const] : [])));
  return {
    kinds: sorted,
    of: new Map(sorted.flatMap((kind) => kind.items.map((one) => [one.id, { kind, one }] as const))),
    floors: [...floors.values()].sort((a, b) => a.z - b.z),
    tagged,
    twins: all.length - list.length,
  };
}
