/** 겹친 파일의 자리 맞추기의 셈(44차 — align.ts). 답은 같은 식을 정수(BigInt, 1e-15 m)로 따로 셈한 것과, 자세를 알고 만든 점들이다 */
import type { Mesh3d } from 'opencad-viewer3d';
import { describe, expect, it } from 'vitest';
import { fitMaps, fitPoints, frameOf, into, otherCrs, POINT_SLACK, seated, seatedBox, type Box, type Fit, type Misfit, type P3, type Pose, type Seat } from '../../src/app/align';
import type { ModelIndexData } from '../../src/contracts';

/** 되풀이되는 난수(mulberry32) */
function random(seed: number): (lo: number, hi: number) => number {
  let a = seed;
  return (lo, hi) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return lo + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * (hi - lo);
  };
}
const ONE = 10n ** 15n;
/** 배정밀도 수를 1e-15 단위의 정수로(큰 수의 정수 자리와 소수 자리를 나눠 옮긴다) */
const big = (v: number): bigint => BigInt(Math.trunc(v)) * ONE + BigInt(Math.round((v - Math.trunc(v)) * 1e15));
const mul = (a: bigint, b: bigint): bigint => (a * b) / ONE;
/** X = R(x + d − c) + c + t를 정수로 */
function exact(x: readonly number[], pose: Pose, seat: Seat): bigint[] {
  const rad = (pose.turn * Math.PI) / 180;
  const quarter = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], '-90': [0, -1] }[pose.turn as 0];
  const [c, s] = (quarter ?? [Math.cos(rad), Math.sin(rad)]).map(big) as [bigint, bigint];
  const o = (pose.origin ? seat.zero : seat.mid).map(big);
  const p = x.map((v, k) => big(v) + big(seat.d[k]!) - o[k]!);
  const r = [mul(c, p[0]!) - mul(s, p[1]!), mul(s, p[0]!) + mul(c, p[1]!), p[2]!];
  return r.map((v, k) => v + o[k]! + big(pose.move[k]!));
}
const off = (got: readonly number[], want: readonly bigint[]): number => Math.max(...got.map((v, k) => Math.abs(Number(big(v) - want[k]!) / 1e15)));

/** 그물의 점 하나를 뷰어와 같은 법으로 놓는다: 행렬 · (원점 + 점) */
function drawn(m: { origin?: P3; matrix?: ArrayLike<number> }, p: readonly number[]): P3 {
  const q = p.map((v, k) => v + (m.origin?.[k] ?? 0));
  const t = m.matrix;
  return (t ? [0, 1, 2].map((k) => t[k]! * q[0]! + t[k + 4]! * q[1]! + t[k + 8]! * q[2]! + t[k + 12]!) : q) as P3;
}
const fitted = (r: Fit | Misfit | null): Fit => {
  if (!r || !('pose' in r)) throw new Error(`맞추지 않음: ${JSON.stringify(r)}`);
  return r;
};

/** 모형의 원점에서 수천 km까지 떨어진 두 파일의 자리와 자세 */
function* cases(n: number, seed: number): Generator<{ seat: Seat; pose: Pose; r: ReturnType<typeof random> }> {
  const r = random(seed);
  for (let i = 0; i < n; i++) {
    const far = i % 3 === 0 ? 0 : i % 3 === 1 ? 5e4 : 5e6;
    const first = [0, 1, 2].map((k) => Math.round(r(-far, far) / (k === 2 ? 1e4 : 1))) as P3;
    const own = first.map((v) => v + Math.round(r(-200, 200))) as P3;
    const d = own.map((v, k) => v - first[k]!) as P3;
    const seat: Seat = { d, mid: d.map((v) => v + r(-30, 30)) as P3, zero: first.map((v) => -v) as P3 };
    const turn = i % 5 === 0 ? [0, 90, 180, -90][(i / 5) % 4]! : i % 7 === 0 ? r(-0.01, 0.01) : r(-180, 180);
    yield { seat, pose: { move: [r(-far - 50, far + 50), r(-far - 50, far + 50), r(-20, 20)], turn, origin: i % 2 === 1 }, r };
  }
}

describe('자세', () => {
  it('비스듬한 각과 수천 km 떨어진 좌표에서도 점이 1e-7 m 안에 놓이고, 뒤집히거나 크기가 바뀌지 않는다', () => {
    let worst = 0;
    for (const { seat, pose, r } of cases(400, 44)) {
      const f = frameOf(pose, seat);
      const [a, b] = [0, 1].map(() => [r(-60, 60), r(-60, 60), r(-10, 10)]) as [P3, P3];
      worst = Math.max(worst, off(into(f, a), exact(a, pose, seat)), off(into(f, b), exact(b, pose, seat)));
      // 그물: 원점이 있는 것, 행렬이 있는 것(형상을 나눠 쓰는 요소 — 돌린 문), 둘 다 있는 것
      const [c, s] = [Math.cos(0.7), Math.sin(0.7)];
      const matrix = Float64Array.from(Float32Array.of(c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 12.5, -3.25, 1.5, 1));
      for (const m of [{}, { origin: [4, 5, 6] as P3 }, { matrix }, { matrix, origin: [1, 2, 3] as P3 }]) worst = Math.max(worst, off(drawn({ ...m, ...seated(m, f) }, a), exact(drawn(m, a), pose, seat)));
      expect([f.c ** 2 + f.s ** 2, Math.hypot(...into(f, a).map((v, k) => v - into(f, b)[k]!))].map((v) => Number(v.toFixed(7)))).toEqual([1, Number(Math.hypot(...a.map((v, k) => v - b[k]!)).toFixed(7))]);
    }
    expect(worst).toBeLessThan(1e-7);
  });

  it('돌린 요소의 상자는 꼭짓점에서 다시 재고, 90°의 배수는 축에 나란한 채 그대로다', () => {
    const wall: Box = [0, 0, 0, 10, 0.2, 3];
    const points = Float32Array.from([0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [i & 1 ? 10 : 0, i & 2 ? 0.2 : 0, i & 4 ? 3 : 0]));
    const seat: Seat = { d: [0, 0, 0], mid: [5, 0.1, 1.5], zero: [0, 0, 0] };
    const box = (turn: number): number[] => {
      const f = frameOf({ move: [100, 0, 1], turn, origin: false }, seat);
      return seatedBox(wall, f, () => [{ id: 'a', positions: points, ...seated({}, f) } as Mesh3d]).map((v) => Number(v.toFixed(6)));
    };
    expect(box(90)).toEqual([104.9, -4.9, 1, 105.1, 5.1, 4]);
    expect(box(-180)).toEqual([100, 0, 1, 110, 0.2, 4]);
    // 45°의 벽은 (10 + 0.2)·cos 45° 폭이다
    const w = 10.2 * Math.SQRT1_2;
    expect(box(45)).toEqual([105 - w / 2, 0.1 - w / 2, 1, 105 + w / 2, 0.1 + w / 2, 4].map((v) => Number(v.toFixed(6))));
  });
});

describe('점으로 맞추기', () => {
  it('한 점은 옮기기만 하고, 두 점은 다른 꼭짓점까지 같은 자리에 놓는다(이미 옮겨 둔 파일에서도)', () => {
    for (const { seat, pose: truth, r } of cases(300, 7)) {
      const now: Pose | null = r(0, 1) < 0.5 ? null : { move: [r(-9, 9), r(-9, 9), r(-9, 9)], turn: r(-180, 180), origin: r(0, 1) < 0.5 };
      const [was, goal] = [frameOf(now, seat), frameOf(truth, seat)];
      const pts = Array.from({ length: 6 }, () => [r(-40, 40), r(-40, 40), r(-5, 5)] as P3);
      if (Math.hypot(pts[0]![0] - pts[1]![0], pts[0]![1] - pts[1]![1]) < 1) continue;
      const own = pts.map((p) => into(was, p));
      const to = pts.map((p) => into(goal, p));
      const one = fitted(fitPoints(own.slice(0, 1), to.slice(0, 1), now, seat));
      expect(one.pose.turn).toBe(now?.turn ?? 0);
      expect(Math.hypot(...into(frameOf(one.pose, seat), pts[0]!).map((v, k) => v - to[0]![k]!))).toBeLessThan(1e-6);
      const two = fitted(fitPoints(own.slice(0, 2), to.slice(0, 2), now, seat));
      // 0.1° 안쪽의 각은 90°의 배수로 맞춘다. 그때도 남은 어긋남을 준다
      const tidy = Math.abs(truth.turn) < 0.1 && truth.turn !== 0;
      const f = frameOf(two.pose, seat);
      for (const [i, p] of pts.entries()) expect(Math.hypot(...into(f, p).map((v, k) => v - to[i]![k]!)), `${i}째 점`).toBeLessThan(tidy ? 0.02 : 1e-6);
      expect(two.left).toBeLessThan(tidy ? 0.0031 : 1e-6);
    }
  });

  it('mm로 반올림한 두 파일은 맞추고 남은 어긋남을 주며, 90°로 돌린 파일은 각이 꼭 90°다', () => {
    const r = random(3);
    const mm = (p: readonly number[]): P3 => p.map((v) => Math.round(v * 1000) / 1000) as P3;
    const seat: Seat = { d: [0, 0, 0], mid: [3, 4, 0], zero: [0, 0, 0] };
    let most = 0;
    for (let i = 0; i < 200; i++) {
      const truth: Pose = { move: [r(-50, 50), r(-50, 50), r(-3, 3)], turn: i % 2 ? 90 : r(5, 85), origin: false };
      const [p, q] = [0, 9].map((x) => [r(-4, 4) + x, r(-4, 4), r(0, 6)]) as [P3, P3];
      const f = frameOf(truth, seat);
      const got = fitted(fitPoints([p, q].map(mm), [p, q].map((x) => mm(into(f, x))), null, seat));
      if (i % 2) expect(got.pose.turn).toBe(90);
      else expect(Math.abs(got.pose.turn - truth.turn)).toBeLessThan(0.1);
      most = Math.max(most, got.left);
    }
    expect(most).toBeGreaterThan(0.0003);
    expect(most).toBeLessThan(POINT_SLACK);
  });

  it('두 점의 사이가 다르거나(높이만 달라도), 수평으로 겹친 두 점이면 맞추지 않고 잰 값을 준다', () => {
    const seat: Seat = { d: [0, 0, 0], mid: [0, 0, 0], zero: [0, 0, 0] };
    const o: P3 = [0, 0, 0];
    expect(fitPoints([o, [3, 4, 1]], [o, [5.006, 0, 1]], null, seat)).toEqual({ why: 'apart', own: [5, 1], to: [5.006, 1] });
    expect(fitPoints([o, [3, 4, 1]], [o, [5, 0, 1.2]], null, seat)).toEqual({ why: 'apart', own: [5, 1], to: [5, 1.2] });
    expect(fitPoints([o, [0, 0.02, 3]], [o, [0.02, 0, 3]], null, seat)).toMatchObject({ why: 'short' });
    // 3D 길이가 같아도 기운 쪽이 다르면 수직축으로만 돌려서는 맞지 않는다
    expect(fitPoints([o, [5, 0, 0]], [o, [4, 0, 3]], null, seat)).toEqual({ why: 'apart', own: [5, 0], to: [4, 3] });
    const near = fitted(fitPoints([o, [3, 4, 1]], [o, [0, 5.004, 1]], null, seat));
    expect([near.left, near.pose.move].map((v) => JSON.stringify(v))).toEqual([expect.stringMatching(/^0\.00[34]/), '[0,0,0]']);
  });
});

describe('지도 좌표로 맞추기', () => {
  type MapOf = NonNullable<ModelIndexData['map']>;
  /** 배율 k(지도 단위 / m), 돌림, 동·북·높이(m) */
  const map = (turn: number, e: number, n: number, h: number, unit = 1, scale = 1, crs?: string): MapOf => {
    const [c, s, k] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180), scale / unit];
    return { unit: 'u', toMetre: unit, digits: 3, rows: [[k * c, -k * s, 0, e / unit], [k * s, k * c, 0, n / unit], [0, 0, k, h / unit]], ...(crs ? { crs } : {}) };
  };
  const on = (m: MapOf, p: readonly number[]): number[] => m.rows.map((r) => (r[0] * p[0]! + r[1] * p[1]! + r[2] * p[2]! + r[3]) * m.toMetre);

  it('겹친 파일의 점이 첫 모형의 지도에서도 같은 지도 좌표에 놓인다', () => {
    let worst = 0;
    for (const { seat, r } of cases(200, 11)) {
      const [a, b] = [0, 1].map((i) => map(r(-180, 180), r(1e5, 1e6), r(1e5, 5e6), r(-50, 500), [1, 0.3048, 1000][Math.floor(r(0, 3))], i || 1)) as [MapOf, MapOf];
      const own: Box = [seat.mid[0] - seat.d[0] - 40, seat.mid[1] - seat.d[1] - 30, -3, seat.mid[0] - seat.d[0] + 40, seat.mid[1] - seat.d[1] + 30, 20];
      const got = fitted(fitMaps(a, b, seat, own));
      const f = frameOf(got.pose, seat);
      const p: P3 = [r(own[0], own[3]), r(own[1], own[4]), r(own[2], own[5])];
      const [x, y] = [on(a, into(f, p)), on(b, p)];
      worst = Math.max(worst, got.left, Math.hypot(...x.map((v, k) => v - y[k]!)));
    }
    expect(worst).toBeLessThan(1e-5);
  });

  it('배율이 다르면 크기를 바꾸지 않고 가운데를 맞춘 뒤 벌어진 만큼을 주고, 좌표계의 이름이 다르면 맞추지 않는다', () => {
    const seat: Seat = { d: [0, 0, 0], mid: [50, 0, 0], zero: [0, 0, 0] };
    const own: Box = [0, 0, 0, 100, 0, 0];
    const [a, b] = [map(0, 2e5, 5e5, 0), map(0, 2e5, 5e5, 0, 1, 0.9996)];
    const got = fitted(fitMaps(a, b, seat, own));
    // 100 m의 0.04 %를 두 끝에 나눈 20 mm. 가운데는 50 m의 0.04 %만큼 옮긴다
    expect([got.left, got.pose.move[0], got.pose.turn].map((v) => Number(v.toFixed(4)))).toEqual([0.02, -0.02, 0]);
    const [k, m, n] = ['EPSG:5186', 'epsg 5186', 'EPSG:5187'].map((crs) => ({ ...a, crs }));
    expect([otherCrs(k!, m!), otherCrs(k!, a), otherCrs(k!, n!), fitMaps(k!, n!, seat, own), fitMaps(k!, m!, seat, own)?.left]).toEqual([false, false, true, null, 0]);
  });
});
