/**
 * 관통 자리의 셈(47차): 크기를 아는 벽·슬래브와 관을 아무 자세로나 놓고, 손으로 셈한 자리·크기·각과 견준다.
 */
import type { Mesh3d } from 'opencad-viewer3d';
import { describe, expect, it } from 'vitest';
import { clashOf, finish, shapeOf } from '../../src/app/clashgeom';
import { boxOf, hull, passesOf, type P2, type Pass } from '../../src/app/passgeom';
import { box, holed, mesh, pipe, type P3, type Turn } from './solids';

const shape = (m: Mesh3d | Mesh3d[]) => finish(shapeOf([m].flat()));
const run = (pipes: Mesh3d | Mesh3d[], part: Mesh3d | Mesh3d[], cut = false) => finish(passesOf(shape(pipes), shape(part), cut));
/** 하나만 지난 것 */
const one = (pipes: Mesh3d | Mesh3d[], part: Mesh3d | Mesh3d[], cut = false): Pass => {
  const { list } = run(pipes, part, cut);
  expect(list).toHaveLength(1);
  return list[0]!;
};
const said = (p: Pass): string => (p.doubt ? `${p.state} ${p.doubt}` : p.state);
const mm = (m: number): number => Math.round(m * 1e4) / 10;

/** 씨가 정해진 무작위: 0~1 */
function dice(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const dot = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const mix = (o: readonly number[], ...parts: [number, readonly number[]][]): P3 => [0, 1, 2].map((k) => parts.reduce((s, [f, v]) => s + f * v[k]!, o[k]!)) as P3;
const unit = (v: readonly number[]): P3 => v.map((x) => x / Math.hypot(...v)) as P3;
const cross = (a: readonly number[], b: readonly number[]): P3 => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
/** 세 축(x, y, z)의 새 방향과 옮긴 자리 */
interface Pose {
  x: P3;
  y: P3;
  z: P3;
  o: P3;
}
const to = (f: Pose): Turn => (p) => mix(f.o, [p[0], f.x], [p[1], f.y], [p[2], f.z]);
/** 아무 방향으로나 돌린 자세 */
function anyPose(roll: () => number, o: P3): Pose {
  const x = unit([roll() - 0.5, roll() - 0.5, roll() - 0.5]);
  const z = unit(cross(x, [roll() - 0.5, roll() - 0.5, roll() - 0.5]));
  return { x, y: cross(z, x), z, o };
}
/** d를 y축으로 삼은 자세(둘레로 roll 라디안 돌린다. z는 up에 가깝게) */
function along(d: P3, up: P3, roll: number, o: P3): Pose {
  const z0 = unit(mix(up, [-dot(up, d), d]));
  const x0 = cross(d, z0);
  return { y: d, x: mix([0, 0, 0], [Math.cos(roll), x0], [Math.sin(roll), z0]), z: mix([0, 0, 0], [-Math.sin(roll), x0], [Math.cos(roll), z0]), o };
}
/** 면 위의 가로와 세로를 손으로: 기운 각이 45°보다 서 있으면 벽(가로는 수평, 세로는 위), 누웠으면 바닥(모형의 X쪽과 Y쪽) */
function sides(n: P3): [P3, P3] {
  if (Math.abs(n[2]) > Math.cos(Math.PI / 4)) return [unit(mix([1, 0, 0], [-n[0], n])), unit(cross(n, mix([1, 0, 0], [-n[0], n])))];
  const u = unit([-n[1], n[0], 0]);
  return [u, unit(mix([0, 0, 1], [-n[2], n]))];
}

const L = 4;
const H = 3;
/** 벽(길이 4 m·높이 3 m)을 지나는 관 하나를 아무렇게나 */
function shot(roll: () => number, flat: boolean) {
  const t = 0.08 + roll() * 0.4;
  const o: P3 = [roll() * 40 - 20, roll() * 40 - 20, roll() * 12];
  const f = flat ? (roll() < 0.5 ? { ...along([0, 0, 1], [0, 1, 0], roll() * 6.28, o) } : to0(roll() * 360, o)) : anyPose(roll, o);
  const [lean, way] = [roll() < 0.3 ? 0 : roll() * 0.7, roll() * 2 * Math.PI];
  const d = mix([0, 0, 0], [Math.sin(lean) * Math.cos(way), f.x], [Math.cos(lean), f.y], [Math.sin(lean) * Math.sin(way), f.z]);
  const c: P3 = [1 + roll() * 2, t / 2, 1 + roll()];
  const at = to(f)(c);
  const p = along(d, Math.abs(d[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1], roll() < 0.5 ? 0 : roll() * 1.5, at);
  return { t, f, lean, d, at, p, wall: box([0, 0, 0], [L, t, H], to(f)) };
}
const to0 = (deg: number, o: P3): Pose => {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  return { x: [c, s, 0], y: [-s, c, 0], z: [0, 0, 1], o };
};

describe('손셈과 견주기', () => {
  it('아무 자세의 벽·바닥을 지나는 둥근 관과 네모 덕트: 자리·두께·각·크기', () => {
    const roll = dice(20261223);
    let n = 0;
    for (let i = 0; i < 160; i++) {
      const { t, f, lean, d, at, p, wall } = shot(roll, i % 2 === 0);
      const round = i % 4 < 2;
      const [r, w, h] = [0.01 + roll() * 0.14, 0.05 + roll() * 0.5, 0.05 + roll() * 0.3];
      const tube = round ? pipe(0, 0, r, -0.9 - roll(), 0.9 + roll(), 24, to(p)) : box([-w / 2, -1.5, -h / 2], [w, 3, h], to(p));
      const got = one(tube, wall);
      const tag = `${i}번 ${round ? '둥근' : '네모'}`;
      expect([said(got), mm(got.t)], tag).toEqual(['none', mm(t)]);
      expect(Math.hypot(...got.at.map((v, k) => v - at[k]!)), tag).toBeLessThan(1e-4);
      expect(got.angle, tag).toBeCloseTo((lean * 180) / Math.PI, 2);
      // 면의 가로·세로로 기운 만큼
      const [u, v] = sides(f.y);
      const cos = Math.abs(dot(d, f.y));
      if (round) {
        expect([got.dia, got.w, got.h], tag).toEqual([2 * r, 2 * r * Math.hypot(1, dot(d, u) / cos), 2 * r * Math.hypot(1, dot(d, v) / cos)].map((x) => expect.closeTo(x, 4)));
      } else {
        // 네모를 축을 따라 면에 내린 평행사변형을 아주 조금씩 돌려 가며 감싼 네모 가운데 가장 작은 것
        const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => {
          const q = mix([0, 0, 0], [(x! * w) / 2, p.x], [(z! * h) / 2, p.z]);
          const on = mix(q, [-dot(q, f.y) / dot(d, f.y), d]);
          return [dot(on, u), dot(on, v)];
        });
        let best = [Infinity, 0, 0];
        for (let a = 0; a < Math.PI / 2; a += 1e-3) {
          const [c, s] = [Math.cos(a), Math.sin(a)];
          const [x, y] = [corners.map((q) => q[0]! * c + q[1]! * s), corners.map((q) => q[1]! * c - q[0]! * s)];
          const [bw, bh] = [Math.max(...x) - Math.min(...x), Math.max(...y) - Math.min(...y)];
          if (bw * bh < best[0]!) best = [bw * bh, ...(c >= s ? [bw, bh] : [bh, bw])];
        }
        expect(got.dia, tag).toBe(0);
        expect(got.w * got.h, tag).toBeLessThanOrEqual(best[0]! * 1.0001);
        // 비스듬한 평행사변형은 두 네모의 넓이가 거의 같을 수 있어, 크기는 뚜렷할 때만 견준다
        if (!lean) expect([got.w, got.h].sort(), tag).toEqual([w, h].sort().map((x) => expect.closeTo(x, 4)));
      }
      const slip = Math.hypot(...got.slip);
      expect(slip, tag).toBeCloseTo(t * Math.tan(lean), 4);
      n++;
    }
    expect(n).toBe(160);
  });

  it('원점에서 1 km까지 떨어진 모형의 둥근 관도 둥글고, 여덟모보다 성긴 것은 둥글지 않다(좌표가 Float32라 끊긴다)', () => {
    const roll = dice(49);
    const seen: Record<string, number> = {};
    for (let i = 0; i < 120; i++) {
      const { t, d, at, p } = shot(roll, true);
      const far: P3 = [0, 1, 2].map((k) => (k < 2 ? (roll() - 0.5) * 1900 : 0)) as P3;
      const go = (turn: Turn): Turn => (q) => mix(far, [1, turn(q)]);
      const [r, sides] = [0.01 + roll() * roll() * 0.4, [24, 24, 24, 8, 64, 6, 4, 5][i % 8]!];
      // 벽은 관에 곧게 세운다: 자세는 관의 것으로
      const got = one(pipe(0, 0, r, -0.9 - roll(), 0.9 + roll(), sides, go(to(p))), box([-2, -t / 2, -2], [4, t, 4], go(to(p))));
      const tag = `${i}번 ${sides}모 r${r} ${at} ${d}`;
      seen[sides] = (seen[sides] ?? 0) + 1;
      if (sides < 8) expect(got.dia, tag).toBe(0);
      else expect([got.dia, got.w, got.h, got.turn], tag).toEqual([2 * r, 2 * r, 2 * r, 0].map((x) => expect.closeTo(x, 3)));
    }
    expect(seen).toEqual({ 24: 45, 8: 15, 64: 15, 6: 15, 4: 15, 5: 15 });
  });

  it('지나지 않은 꼴: 끝만 박힘·나란히 묻힘·벽을 따라 두 끝면을 지남·모서리를 스침·앞에서 멈춤·옆을 지남', () => {
    const roll = dice(47);
    const count: Record<string, number> = {};
    for (let i = 0; i < 160; i++) {
      const { t, f, wall } = shot(roll, i % 2 === 0);
      const [x, z, r] = [1 + roll() * 2, 1 + roll(), 0.01 + (roll() * t) / 3];
      const kind = ['끝만', '묻힘', '따라감', '모서리', '앞에서', '옆'][i % 6]!;
      const deep = kind === '끝만' ? t * (0.2 + roll() * 0.6) : -0.05;
      const tube =
        kind === '끝만' || kind === '앞에서'
          ? pipe(x, z, r, -1, deep, 24, to(f))
          : kind === '묻힘'
            ? box([0.5, t / 2 - r, z], [3, 2 * r, 2 * r], to(f))
            : kind === '따라감'
              ? box([-1, t / 2 - r, z], [L + 2, 2 * r, 2 * r], to(f))
              : box([x, -1, kind === '모서리' ? H - 0.05 : H + 0.05], [0.4, 2 + t, 0.3], to(f));
      const got = run(tube, wall);
      expect([got.list.map(said), got.miss], `${i}번 ${kind}`).toEqual([[], { 끝만: 'end', 묻힘: 'along', 따라감: 'along', 모서리: 'edge', 앞에서: null, 옆: null }[kind]]);
      count[kind] = (count[kind] ?? 0) + 1;
    }
    expect(Object.values(count).reduce((a, b) => a + b)).toBe(160);
  });

  it('있는 구멍: 여유와, 작거나 비껴 있어 걸리는 것', () => {
    const roll = dice(9);
    const count = { hole: 0, short: 0, none: 0 };
    for (let i = 0; i < 90; i++) {
      const { t, f } = shot(roll, i % 2 === 0);
      const [x, z, w, h] = [1.5 + roll(), 1 + roll(), 0.2 + roll() * 0.4, 0.2 + roll() * 0.4];
      const wall = holed(L, t, H, [[x, x + w, z, z + h], [0.2, 0.6, 0.5, 2.5]], to(f));
      const [pw, ph] = [w * (0.3 + roll() * 0.7), h * (0.3 + roll() * 0.7)];
      const [px, pz] = [x + (w - pw) / 2 + (roll() - 0.5) * 0.2, z + (h - ph) / 2 + (roll() - 0.5) * 0.2];
      // 네 쪽의 여유(음수면 걸린 만큼). 0에 가까운 것은 반올림이 가르므로 뺀다
      const free = [px - x, x + w - px - pw, pz - z, z + h - pz - ph];
      const least = Math.min(...free);
      if (Math.abs(least) < 0.005) continue;
      const got = one(box([px, -1, pz], [pw, 2 + t, ph], to(f)), wall);
      expect(said(got), `${i}번 ${mm(least)}`).toBe(least > 0 ? 'hole' : 'short');
      if (least > 0) expect(got.gap, `${i}번`).toBeCloseTo(least, 4);
      // 한쪽으로만 걸렸으면 겹친 데는 네모 막대라, 드는 공의 지름은 그 세 변 가운데 가장 짧은 것이다
      else if (free.filter((v) => v < 0).length === 1) expect(got.depth, `${i}번`).toBeCloseTo(Math.min(-least, t, free.indexOf(least) < 2 ? ph : pw), 4);
      else expect(got.depth, `${i}번`).toBeGreaterThan(0.003);
      count[got.state as 'hole']++;
      // 구멍이 없는 데를 지난 것
      expect(said(one(box([3.2, -1, 0.3], [0.2, 2 + t, 0.2], to(f)), wall))).toBe('none');
      count.none++;
    }
    expect(count).toEqual({ hole: 32, short: 49, none: 81 });
  });
});

describe('가를 수 없는 것과 특별한 꼴', () => {
  const WALL = box([0, 0, 0], [L, 0.2, H]);
  const ring = (n: number, r0: number, r1: number): Mesh3d => {
    // 바닥에 선 둥근 벽의 넷째 쪽(0°~90°)을 n토막으로
    const pts: P3[] = [];
    for (let i = 0; i <= n; i++) for (const r of [r0, r1]) for (const z of [0, H]) pts.push([r * Math.cos((Math.PI * i) / 2 / n), r * Math.sin((Math.PI * i) / 2 / n), z]);
    const faces = [[0, 1, 3, 2], [4 * n, 4 * n + 2, 4 * n + 3, 4 * n + 1]];
    for (let i = 0; i < n; i++) {
      const [a, b] = [4 * i, 4 * i + 4];
      faces.push([a, b, b + 1, a + 1], [a + 2, a + 3, b + 3, b + 2], [a, a + 2, b + 2, b], [a + 1, b + 1, b + 3, a + 3]);
    }
    return mesh(pts, faces);
  };

  it('굽은 벽·쐐기꼴 벽은 확실하지 않음이고, 크기는 관에 수직인 단면으로 적는다', () => {
    const q = Math.SQRT1_2;
    const got = one(pipe(0, 1.5, 0.05, 2, 4, 24, to({ x: [-q, q, 0], y: [q, q, 0], z: [0, 0, 1], o: [0, 0, 0] })), ring(40, 3, 3.2));
    expect([said(got), mm(got.dia), got.t]).toEqual(['unsure curved', 100, 0]);
    expect(Math.hypot(got.at[0], got.at[1])).toBeCloseTo(3.1, 2);
    // 두 면 사이 대신 축이 벽을 뚫고 지난 길이(66차 — 지나는 켜를 찾는 데 쓴다)
    expect(got.long).toBeCloseTo(0.2, 4);
    const wedge = mesh([[0, 0, 0], [L, 0, 0], [L, 0.2, 0], [0, 0.4, 0], [0, 0, H], [L, 0, H], [L, 0.2, H], [0, 0.4, H]], [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]);
    expect(said(one(pipe(2, 1.5, 0.05, -1, 1), wedge))).toBe('unsure curved');
  });
  it('굽은 관, 두 다리가 함께 지나는 관, 끝이 면에 비스듬히 걸친 관', () => {
    // 벽 안에서 옆으로 50 mm 비켜 가는 네모 관
    const bend = mesh([[1, -1, 1], [1.1, -1, 1], [1.1, -1, 1.1], [1, -1, 1.1], [1, 0.05, 1], [1.1, 0.05, 1], [1.1, 0.05, 1.1], [1, 0.05, 1.1], [1.05, 0.15, 1], [1.15, 0.15, 1], [1.15, 0.15, 1.1], [1.05, 0.15, 1.1], [1.05, 1, 1], [1.15, 1, 1], [1.15, 1, 1.1], [1.05, 1, 1.1]], [[0, 1, 2, 3], ...[0, 4, 8].flatMap((o) => [0, 1, 2, 3].map((i) => [o + i, o + 4 + i, o + 4 + ((i + 1) % 4), o + ((i + 1) % 4)])), [12, 15, 14, 13]]);
    expect(said(one(bend, WALL))).toBe('unsure bent');
    expect(said(one([pipe(1, 1, 0.05, -1, 1), pipe(1.5, 1, 0.05, -1, 1)], WALL))).toBe('unsure split');
    // 축은 면에 곧고 끝만 45°로 잘려 나는 면에 걸친다
    const cut = pipe(1, 1, 0.05, -1, 0.2, 24, (p) => (p[1] > 0 ? [p[0], 0.2 + (p[0] - 1), p[2]] : p));
    expect(said(one(cut, WALL))).toBe('unsure bent');
  });
  it('면만 있는 벽과, 바닥까지 트인 문 자리', () => {
    expect(said(one(pipe(1, 1, 0.05, -1, 1), box([0, 0, 0], [L, 0.2, H], undefined, { closed: false }, [[0, 1, 5, 4], [2, 6, 7, 3]])))).toBe('unsure open');
    // 면이 둘러싸지 않아, 파일에 개구부가 적힌 벽일 때만 확실하지 않음으로 준다(계단꼴 벽의 낮은 데 위를 지나는 것과 가르지 못한다)
    const wall = holed(L, 0.2, H, [[1, 2, 0, 2.1]]);
    const tube = pipe(1.5, 1, 0.05, -1, 1);
    expect([run(tube, wall).list, said(one(tube, wall, true)), one(tube, wall, true).gap]).toEqual([[], 'unsure brim', expect.closeTo(0.45, 3)]);
    // 벽 위를 스치는 것과 벽 옆을 지나는 것은 개구부가 있어도 아니다
    expect([run(box([3, -1, H - 0.05], [0.4, 2, 0.3]), wall, true).miss, run(pipe(L + 0.2, 1, 0.05, -1, 1), wall, true).list]).toEqual(['edge', []]);
  });
  it('벽 속을 따라가며 문 자리를 건너면 문 옆의 좁은 살도 뚫은 것으로 세지 않는다', () => {
    const wall = holed(L, 0.2, H, [[2.9, 3.8, 0, 2.1]]);
    expect(run(box([-1, 0.07, 0.3], [L + 2, 0.06, 0.06]), wall)).toEqual({ list: [], bars: [], ends: [], miss: 'along' });
  });
  it('넓은 두 면이 아닌 것: 기초 보를 길게 가로지르면 확실하지 않음, 방을 두른 벽 안에 선 관은 아무것도 아니다', () => {
    const beam = box([0, 0, 0], [6, 1, 0.5]);
    expect(said(one(pipe(3, 0.25, 0.05, -1, 2), beam))).toBe('unsure thick');
    expect(said(one(pipe(3, 0.25, 0.05, -1, 2), box([0, 0, 0], [6, 0.5, 0.5])))).toBe('none');
    // 한 덩어리로 적은 네 벽(높이 3 m)의 한가운데에 선 관: 벽의 윗면과 아랫면이 둘러싸지만 살의 폭은 0.2 m다
    const room = holed(5, 3, 4, [[0.2, 4.8, 0.2, 3.8]], (p) => [p[0], -p[2], p[1]]);
    expect(run(pipe(2, 2, 0.05, -0.5, 3.5, 24, (p) => [p[0], -p[2], p[1]]), room)).toEqual({ list: [], bars: [], ends: [], miss: null });
  });
  it('켜와 떨어진 두 장, 움푹한 자리', () => {
    const tube = pipe(1, 1, 0.05, -1, 1);
    const slab = (y: number, t: number): Mesh3d => box([0, y, 0], [L, t, H]);
    expect(run(tube, [slab(0, 0.1), slab(0.1, 0.05), slab(0.15, 0.02)]).list.map((x) => mm(x.t))).toEqual([170]);
    expect(run(tube, [slab(0, 0.1), slab(0.15, 0.3)]).list.map((x) => mm(x.t)).sort()).toEqual([100, 300]);
    // 앞면에서 80 mm 들어간 칸을 지나면 남은 두께만 뚫는다
    const niche = [holed(L, 0.08, H, [[0.5, 1.5, 0.5, 1.5]]), slab(0.08, 0.12)];
    expect(run(tube, niche).list.map((x) => mm(x.t))).toEqual([120]);
    // 두 켜에 걸쳐 통째로 묻힌 짧은 관: 앞 켜에서는 나오기만, 뒤 켜에는 들기만 한다
    for (const gap of [0, 0.001, 0.002]) expect(run(pipe(1, 1, 0.02, 0.05, 0.15), [slab(0, 0.1), slab(0.1 + gap, 0.1)])).toEqual({ list: [], bars: [], ends: [], miss: 'along' });
  });
  it('속 빈 얇은 덕트도 덩어리로 보아 구멍이 없다고 한다', () => {
    const duct = [box([1, -1, 1], [0.4, 2, 0.3]), box([1.001, -1, 1.001], [0.398, 2, 0.298], undefined, {}, [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]])];
    const got = one(duct, WALL);
    expect([said(got), mm(got.w), mm(got.h)]).toEqual(['none', 400, 300]);
    // 간섭 찾기에서는 판과 벽이 겹친 데가 판 두께만큼 얇아 최소 깊이에 못 미친다
    expect(finish(clashOf(shape(duct), shape(WALL), 0.003))).toBeNull();
  });
  it('속에서 마주 보는 두 관은 저마다 끝이 박힌 것으로 나오고, 같은 두 면을 적는다', () => {
    const [a, b] = [run(pipe(1, 1, 0.05, -1, 0.1), WALL), run(pipe(1, 1, 0.05, 0.1, 1), WALL)];
    expect([a.miss, b.miss, a.list.length + b.list.length]).toEqual(['end', 'end', 0]);
    expect([a, b].map(({ ends: [x] }) => [mm(x!.a), mm(x!.b), mm(x!.to), x!.pass.at.map(mm)])).toEqual([[...[a.ends[0]!.a, a.ends[0]!.b].map(mm), mm(a.ends[0]!.to), [1000, 100, 1000]], [...[a.ends[0]!.a, a.ends[0]!.b].map(mm), mm(a.ends[0]!.to), [1000, 100, 1000]]]);
    expect(a.ends[0]!.way).toBe(-b.ends[0]!.way);
  });
});

describe('평면의 셈', () => {
  it('가장 작은 네모는 가로에 가까운 변을 폭으로 삼고 돌아간 각을 준다', () => {
    const [c, s] = [Math.cos(0.3), Math.sin(0.3)];
    const P = hull([[0, 0], [4, 0], [4, 1], [0, 1], [2, 0.5]].map(([x, y]): P2 => [x! * c - y! * s, x! * s + y! * c]));
    const got = boxOf(P);
    expect([P.length, got.w, got.h, got.turn]).toEqual([4, expect.closeTo(4, 9), expect.closeTo(1, 9), expect.closeTo((0.3 * 180) / Math.PI, 9)]);
  });
});
