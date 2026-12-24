/**
 * 간섭으로 찾은 짝의 겹친 부피와, 켜로 된 요소에서는 어느 켜와 얼마나 겹쳤는지(62차 — 간섭 탭이 쓸 때 받는다. 화면은 clashview.ts, 글과 CSV 칸은 laptext.ts).
 *
 * - 셈은 속성 칸·일람표의 겹친 부피와 같은 것(lapvolume.ts)이고, 켜의 자리는 재질마다 나눈 부피와 같은 것이다: 요소의 형상과 켜의 경계를 그 파일의 모델 워커가 준다(질의 solids).
 *   다른 파일의 요소끼리도 견주므로 화면 쪽에서 첫 모형의 장면 좌표로 옮겨 셈한다
 * - 두 쪽이 모두 켜로 되었으면 저마다의 켜를 따로 적는다. 어느 쪽이든 켜마다의 것을 더하면 짝의 부피다
 * - 관통 자리에는 부피 대신 두 면 사이에 있는 켜의 이름과 두께를 적는다(CrossedLayers)
 * - 부피를 비운 요소(열린 면, 겹친 입체)가 낀 짝은 부피를 적지 않고 까닭을 적는다. 부피는 있는데 켜의 자리를 정하지 못했으면 부피만 적고 켜의 까닭을 적는다
 */
import type { LapSolid, LayerFold } from '../contracts';
import { inTurns, type ClashRow, type Members, type Place } from './clash';
import { Cancelled, type Watch } from './client';
import type { LayerText, PairLap, PartLap } from './laptext';
import { thickText } from './laptext';
import { type Body, type Cuts, lapVolumes, type LapPair, type Lump, moveCuts, wallsOf } from './lapvolume';

/** 파일을 읽던 기능이 멈춰 형상을 받지 못했다(사전 열쇠) */
export const NO_ANSWER = '해석 기능이 멈춘 파일';

type V3 = [number, number, number];
export type Into = Place['into'];

/** 요소의 형상을 첫 모형의 장면 좌표로. 원점은 그대로 요소 가까이에 둔다 */
function bodyOf(s: LapSolid, into: Into): Body & { box: Float64Array } {
  const zero = into?.([0, 0, 0]) ?? [0, 0, 0];
  const axes = [0, 1, 2].map((k) => into && into([0, 1, 2].map((j) => +(j === k))).map((v, j) => v - zero[j]!));
  const turn = (x: number, y: number, z: number): V3 => (into ? ([0, 1, 2].map((j) => x * axes[0]![j]! + y * axes[1]![j]! + z * axes[2]![j]!) as V3) : [x, y, z]);
  const box = Float64Array.of(Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity);
  const solids = s.solids.map((from): Lump => {
    const P = new Float64Array(from.length);
    const own = box.slice().fill(Infinity, 0, 3).fill(-Infinity, 3);
    for (let i = 0; i < P.length; i += 3) {
      const p = turn(from[i]!, from[i + 1]!, from[i + 2]!);
      for (let k = 0; k < 3; k++) {
        P[i + k] = p[k]!;
        own[k] = Math.min(own[k]!, p[k]!);
        own[k + 3] = Math.max(own[k + 3]!, p[k]!);
      }
    }
    for (let k = 0; k < 3; k++) {
      box[k] = Math.min(box[k]!, own[k]!);
      box[k + 3] = Math.max(box[k + 3]!, own[k + 3]!);
    }
    return { n: P.length / 9, P, box: own, tree: null };
  });
  const at = turn(...s.at).map((v, k) => v + zero[k]!) as V3;
  const { cuts } = s;
  const turned = cuts && ('rows' in cuts ? { ...cuts, x: turn(...cuts.x), y: turn(...cuts.y) } : { ...cuts, n: turn(...cuts.n) });
  return { shape: { solids, box }, at, box: box.map((v, k) => v + at[k % 3]!), ...(turned ? { cuts: turned } : {}), ...(s.of ? { of: s.of } : {}) };
}

/** 두 요소의 겹친 부피와 켜마다의 것 */
function* pairLap(a: LapSolid, b: LapSolid, bodies: readonly [ReturnType<typeof bodyOf>, ReturnType<typeof bodyOf>] | null): Generator<void, PairLap> {
  if (!bodies) return { why: [a.why ?? null, b.why ?? null], sides: [null, null] };
  // 두 요소 가까이에서 셈한다(먼 좌표에서도 자릿수를 잃지 않게)
  const zero = bodies[0].at;
  const near = bodies.map((x) => ({ ...x, at: x.at.map((v, k) => v - zero[k]!) as V3 }));
  const boxes = Float64Array.from(bodies.flatMap((x) => Array.from(x.box, (v, k) => v - zero[k % 3]!)));
  let got: LapPair | null = null;
  yield* lapVolumes(2, boxes, function* (i) { return near[i]!; }, { kin: () => 2, pair: (p) => void (got = p) });
  const { volume, cells } = (got as LapPair | null) ?? { volume: 0, cells: [] };
  const side = (s: LapSolid, of: 's' | 't'): PairLap['sides'][0] => {
    if (s.loose) return s.loose;
    if (!s.parts) return null;
    const sums = s.parts.map((p): PartLap => ({ ...p, volume: 0 }));
    const on = new Set<number>();
    for (const c of cells) {
      sums[c[of]]!.volume += c.volume;
      on.add(c[of]);
    }
    return sums.filter((_, i) => on.has(i));
  };
  return { volume, sides: [side(a, 's'), side(b, 't')] };
}

/** 쥐고 있을 형상의 삼각형 수와, 한 번에 물을 짝의 수 */
const KEEP = 300_000;
const BATCH = 24;

/** 짝들의 겹친 부피를 차례로 셈해 하나씩 넘긴다(메모리가 모자라 셈하지 못했으면 null). intos는 파일마다 첫 모형의 장면 좌표로 옮기는 일. 그만두면 false */
export async function measurePairs(r: Members, intos: readonly Into[], rows: readonly Pick<ClashRow, 'a' | 'b'>[], each: (x: number, lap: PairLap | null) => void, progress: (f: number) => void, stopped: () => boolean): Promise<boolean> {
  /** 요소 번호 → 받은 형상(오래 안 쓴 것부터 버린다) */
  const held = new Map<number, { solid: LapSolid; into: Into; body: ReturnType<typeof bodyOf> | null; tris: number }>();
  const bodyIn = (x: { solid: LapSolid; into: Into; body: ReturnType<typeof bodyOf> | null }): ReturnType<typeof bodyOf> | null => (x.solid.why ? null : (x.body ??= bodyOf(x.solid, x.into)));
  let tris = 0;
  for (let i = 0; i < rows.length; i += BATCH) {
    const now = rows.slice(i, i + BATCH);
    const wanted = new Set(now.flatMap((x) => [x.a, x.b]));
    for (const e of wanted) {
      const old = held.get(e);
      if (!old) continue;
      held.delete(e);
      held.set(e, old);
    }
    for (const [f, { client }] of r.files.entries()) {
      const list = [...wanted].filter((e) => r.file[e] === f && !held.has(e));
      if (!list.length) continue;
      const got = await client.solids(Uint32Array.from(list, (e) => r.id[e]!), { stopped }).catch((e: unknown) => (e instanceof Cancelled ? null : list.map((): LapSolid => ({ why: NO_ANSWER, solids: [], at: [0, 0, 0] }))));
      if (!got || stopped()) return false;
      list.forEach((e, k) => {
        const solid = got[k]!;
        const size = solid.solids.reduce((n, p) => n + p.length / 9, 0);
        held.set(e, { solid, into: intos[f], body: null, tris: size });
        tris += size;
      });
    }
    for (const [k, x] of now.entries()) {
      const [a, b] = [held.get(x.a)!, held.get(x.b)!];
      try {
        const [p, q] = [bodyIn(a), bodyIn(b)];
        const lap = await inTurns(pairLap(a.solid, b.solid, p && q && [p, q]), () => undefined, stopped);
        if (!lap || stopped()) return false;
        each(i + k, lap);
      } catch (e) {
        if (!(e instanceof RangeError)) throw e;
        each(i + k, null);
      }
      progress((i + k + 1) / rows.length);
    }
    for (const [e, x] of held) {
      if (tris <= KEEP) break;
      held.delete(e);
      tris -= x.tris;
    }
  }
  return true;
}

// ───────────────────────── 관통 자리 ─────────────────────────

/** 부재의 두 면 사이: 두께 가운데의 점과 면의 방향, 두 면 사이(모르면 0). 나란한 두 면이 없으면 축이 부재를 뚫고 지난 길이가 long이다. 첫 모형의 장면 좌표(m) */
export interface Crossing {
  part: number;
  at: readonly number[];
  n: readonly number[];
  t: number;
  long?: number;
}
/** 부재의 켜와 그 자리(첫 모형의 장면 좌표). 켜가 하나면 자리가 없다 */
interface Laid {
  parts: { name: string; word?: true; thick?: number }[];
  cuts?: Cuts;
}
/** 지나는 두 면이 켜의 면과 나란하지 않아(또는 두 면이 없어) 어느 켜들을 지나는지 말할 수 없다 */
export const ASKEW = '지나는 두 면이 켜와 나란하지 않음';

/** 관통 자리마다 두 면 사이에 있는 켜들(62차). 켜의 자리는 겹친 부피와 같은 답에서 읽고, 형상은 쥐지 않는다 */
export class CrossedLayers {
  private readonly known = new Map<number, Laid | string | null>();
  constructor(
    private readonly r: Members,
    private readonly intos: readonly Into[],
  ) {}

  /** 켜로 되지 않은 부재면 null, 켜의 자리를 모르면 까닭. 그만두면 통째로 null이고, 읽은 부재는 다음에 다시 묻지 않는다 */
  async of(list: readonly Crossing[], { stopped = () => false, progress }: Watch = {}): Promise<(LayerText[] | string | null)[] | null> {
    const { r, known } = this;
    const wanted = [...new Set(list.map((x) => x.part))].filter((e) => !known.has(e));
    let done = 0;
    for (const [f, { client }] of r.files.entries()) {
      const own = wanted.filter((e) => r.file[e] === f);
      for (let i = 0; i < own.length; i += BATCH) {
        const now = own.slice(i, i + BATCH);
        const got = await client.solids(Uint32Array.from(now, (e) => r.id[e]!), { stopped, progress: (part) => progress?.((done + part * now.length) / wanted.length) }).catch(() => null);
        if (stopped()) return null;
        now.forEach((e, k) => known.set(e, laidOf(got?.[k], this.intos[f])));
        progress?.((done += now.length) / wanted.length);
      }
    }
    return list.map((x) => crossed(known.get(x.part) ?? null, x));
  }
}
function laidOf(s: LapSolid | undefined, into: Into): Laid | string | null {
  if (!s || s.loose || !s.parts || s.of) return s?.loose ?? null;
  const { at, cuts } = bodyOf({ ...s, solids: [] }, into);
  return { parts: s.parts, ...(cuts ? { cuts: moveCuts(cuts, at as V3) } : {}) };
}
/** 두 면 사이에 0.1 mm 넘게 든 켜들 */
function crossed(l: Laid | string | null, x: Crossing): LayerText[] | string | null {
  if (!l || typeof l === 'string') return l;
  let { parts } = l;
  if (l.cuts && 'rows' in l.cuts) {
    const on = alongFold(l.cuts, x);
    if (!on) return ASKEW;
    parts = parts.filter((_, k) => on[k]! > 1e-4);
  } else if (l.cuts) {
    const { n, at } = l.cuts;
    if (!x.t || Math.abs(dot(n, x.n)) < 0.9999) return ASKEW;
    const mid = dot(n, x.at);
    parts = parts.filter((_, k) => Math.min(at[k] ?? Infinity, mid + x.t / 2) - Math.max(at[k - 1] ?? -Infinity, mid - x.t / 2) > 1e-4);
  }
  return parts.map(({ name, word, thick }) => ({ name, ...(word ? { word } : {}), ...(thick === undefined ? {} : { thick: thickText(thick) }) }));
}
/** 두 면 사이의 선이 굽거나 꺾인 벽의 켜마다 지나는 길이. 두 면이 그 자리의 켜와 나란하지 않으면 null이다. 나란한 두 면이 없는 곳(굽은 벽을 다 뚫은 관)은 축이 지난 길이로 본다 */
function alongFold(fold: LayerFold, { at, n, t, long = 0 }: Crossing): number[] | null {
  const half = (t || long) / 2;
  if (!half) return null;
  const { seams, ribs } = wallsOf(fold);
  const on = fold.rows[0]!.slice(2).filter((_, i) => i & 1).map(() => 0);
  for (const [j, seam] of seams.entries())
    for (const m of on.keys()) {
      let [lo, hi] = [-half, half];
      for (const [side, way] of [[seam[m], 1], [seam[m + 1], -1], [ribs[j]![m], 1], [ribs[j + 1]![m], -1]] as const) {
        if (!side) continue;
        const [h, by] = [way * (dot(side.n, at) - side.c), way * dot(side.n, n)];
        if (Math.abs(by) < 1e-9) {
          if (h < 0) hi = -Infinity;
        } else if (by > 0) lo = Math.max(lo, -h / by);
        else hi = Math.min(hi, -h / by);
      }
      if (hi - lo <= 1e-5) continue;
      // 원호를 나눈 토막의 두 면은 서로 1° 남짓까지 어긋날 수 있다
      if (t && Math.abs(dot((seam[m] ?? seam[m + 1])!.n, n)) < 0.999) return null;
      on[m]! += hi - lo;
    }
  return on;
}
const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
