/**
 * 구멍 요청의 셈(48차): 크기를 아는 벽(켜·구멍·떨어진 두 장)과 요청 상자를 아무 자세로나 놓고, 벽의 좌표에서 구간으로 따로 셈한 답과 견준다.
 */
import type { Mesh3d } from 'opencad-viewer3d';
import { describe, expect, it } from 'vitest';
import { finish, shapeOf } from '../../src/app/clashgeom';
import { fitOf, passesOf, plotsOf, sizeAlone, type Plot } from '../../src/app/passgeom';
import { BOX, box, holed, mesh, pipe, plain, type P3, type Turn } from './solids';

const shape = (m: Mesh3d | Mesh3d[]) => finish(shapeOf([m].flat()));
const plots = (ask: Mesh3d | Mesh3d[], wall: Mesh3d | Mesh3d[], cut = false): Plot[] => finish(plotsOf(shape(ask), shape(wall), cut));
const mm = (m: number): number => Math.round(m * 1e4) / 10 + 0;
const told = (list: readonly Plot[]): string[] => list.map((x) => [x.doubt ?? x.state, x.t ? mm(x.t) : '', mm(x.deep), ...[x.w, x.h].map(mm).sort((a, b) => a - b)].join(' ').replace(/ +/g, ' ')).sort();

function dice(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** 아무 방향으로나 돌리고 옮긴 자세 */
function anyTurn(roll: () => number): Turn {
  const unit = (v: number[]): number[] => v.map((x) => x / Math.hypot(...v));
  const cross = (a: number[], b: number[]): number[] => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
  const x = unit([roll() - 0.5, roll() - 0.5, roll() - 0.5]);
  const z = unit(cross(x, [roll() - 0.5, roll() - 0.5, roll() - 0.5]));
  const y = cross(z, x);
  const o = [roll() * 40 - 20, roll() * 40 - 20, roll() * 12];
  return (p) => [0, 1, 2].map((k) => o[k]! + p[0] * x[k]! + p[1] * y[k]! + p[2] * z[k]!) as P3;
}

type Rect = [x0: number, x1: number, z0: number, z1: number];
interface Layer {
  a: number;
  b: number;
  hole: Rect | null;
}
const [L, H] = [4, 3];
const layerMesh = ({ a, b, hole }: Layer, to: Turn): Mesh3d => {
  const up: Turn = ([x, y, z]) => to([x, y + a, z]);
  return hole ? holed(L, b - a, H, [hole], up) : box([0, 0, 0], [L, b - a, H], up);
};

/** 벽의 좌표에서 따로 셈한 답: 줄마다 「꼴 두께」 */
function answer(layers: readonly Layer[], [x0, x1, z0, z1]: Rect, y0: number, y1: number): string[] {
  const NEAR = 0.003;
  const over = x0 < 0 || x1 > L || z0 < 0 || z1 > H;
  const flesh = ({ hole: q }: Layer): 'solid' | 'clear' | 'mixed' => (!q || x1 <= q[0] || x0 >= q[1] || z1 <= q[2] || z0 >= q[3] ? 'solid' : x0 >= q[0] && x1 <= q[1] && z0 >= q[2] && z1 <= q[3] ? 'clear' : 'mixed');
  const sheets: Layer[][] = [];
  for (const l of layers) {
    const last = sheets.at(-1);
    if (last && l.a - last.at(-1)!.b <= NEAR) last.push(l);
    else sheets.push([l]);
  }
  const out: string[] = [];
  let [edge, part, inHole] = [false, false, false];
  for (const s of sheets) {
    const [a, b] = [s[0]!.a, s.at(-1)!.b];
    // 그 자리에 살이 있는 켜가 이어진 데마다 따로 본다: 사이의 켜에 구멍이 났으면 떨어진 두 장과 같다. 살이 하나도 없으면 구멍 하나다
    const groups: Layer[][] = [];
    s.forEach((l, i) => flesh(l) !== 'clear' && (i && flesh(s[i - 1]!) !== 'clear' ? groups.at(-1)!.push(l) : groups.push([l])));
    for (const g of groups) {
      const [p, q] = [g[0]!, g.at(-1)!];
      if (y0 <= p.a + NEAR && y1 >= q.b - NEAR) {
        if (over) edge = true;
        else out.push(`${flesh(p) === 'solid' && flesh(q) === 'solid' ? 'none' : 'short'} ${mm(q.b - p.a)}`);
      } else if (g.some((l) => Math.min(l.b, y1) - Math.max(l.a, y0) > NEAR)) part = true;
    }
    if (!groups.length && y0 <= a + NEAR && y1 >= b - NEAR) out.push(`hole ${mm(b - a)}`);
    else if (Math.min(b, y1) - Math.max(a, y0) > NEAR) inHole = true;
  }
  if (edge) out.push('edge');
  else if (part || (inHole && !out.length)) out.push('part');
  return out.sort();
}

/** 켜 하나에서 넷(사이는 맞닿음 · 1~2 mm · 떨어진 두 장)과, 몇 켜에만 난 구멍 */
function anyWall(roll: () => number): { layers: Layer[]; hole: Rect } {
  const layers: Layer[] = [];
  let y = 0;
  for (let n = 1 + Math.floor(roll() * 4); n; n--) {
    const t = 0.02 + roll() * 0.2;
    layers.push({ a: y, b: y + t, hole: null });
    const gap = roll();
    y += t + (gap < 0.5 ? 0 : gap < 0.6 ? 0.001 : gap < 0.7 ? 0.002 : 0.02 + roll() * 0.1);
  }
  const hole: Rect = [1 + roll(), 0, 0.8 + roll() * 0.5, 0];
  hole[1] = hole[0] + 0.3 + roll() * 0.4;
  hole[3] = hole[2] + 0.3 + roll() * 0.4;
  if (roll() < 0.6) for (const l of layers) if (roll() < 0.6) l.hole = hole;
  return { layers, hole };
}
/** 깊이의 두 끝: 겉면 · 밖 · 켜의 경계 · 켜 속에서 고른다 */
function anyReach(roll: () => number, layers: readonly Layer[]): [number, number] {
  const ends = [layers[0]!.a, layers[0]!.a - 0.05, layers.at(-1)!.b, layers.at(-1)!.b + 0.05, layers[0]!.a, layers.at(-1)!.b, ...layers.flatMap((l) => [l.a, l.b, (l.a + l.b) / 2])];
  return [ends[Math.floor(roll() * ends.length)]!, ends[Math.floor(roll() * ends.length)]!].sort((a, b) => a - b) as [number, number];
}

describe('구멍 요청과 부재', () => {
  it('켜로 나뉘거나 떨어진 두 장인 벽을 아무 자세로나 놓아도, 다 지나는지와 이미 난 구멍이 따로 셈한 것과 같다', () => {
    const roll = dice(48);
    const seen = new Map<string, number>();
    let count = 0;
    for (let i = 0; i < 400; i++) {
      const to = i % 5 ? anyTurn(roll) : plain;
      const { layers, hole } = anyWall(roll);
      // 요청의 자리: 구멍 안 · 구멍에 걸침 · 아무 데나 · 벽의 윗변에 걸침
      const [w, h] = [0.1 + roll() * 0.5, 0.1 + roll() * 0.5];
      const spot = roll();
      const r: Rect =
        spot < 0.35
          ? [hole[0] + 0.02, hole[1] - 0.03, hole[2] + 0.02, hole[3] - 0.03]
          : spot < 0.65
            ? [hole[0] + 0.15, hole[0] + 0.15 + w + 0.6, hole[2] + 0.05, hole[2] + 0.05 + h]
            : spot < 0.9
              ? [2.8, 2.8 + w, 0.3, 0.3 + h]
              : [0.2, 0.2 + w, H - h / 2, H + h / 2];
      const [p, q] = anyReach(roll, layers);
      if (q - p < 0.015) continue;
      const got = plots(box([r[0], p, r[2]], [r[1] - r[0], q - p, r[3] - r[2]], to), layers.map((l) => layerMesh(l, to)), layers.some((l) => l.hole));
      const want = answer(layers, r, p, q);
      const size = [r[1] - r[0], r[3] - r[2]].map(mm).sort((a, b) => a - b);
      const note = JSON.stringify({ i, layers, r, p, q });
      expect(got.map((x) => [x.doubt ?? x.state, x.t ? mm(x.t) : ''].join(' ').trim()).sort(), note).toEqual(want);
      for (const x of got) {
        expect(Math.abs(x.deep - (q - p)), note).toBeLessThan(1e-4);
        [x.w, x.h].sort((a, b) => a - b).forEach((v, k) => expect(Math.abs(mm(v) - size[k]!), note).toBeLessThan(0.3));
      }
      count++;
      for (const x of want.length ? want : ['없음']) seen.set(x.split(' ')[0]!, (seen.get(x.split(' ')[0]!) ?? 0) + 1);
    }
    expect([count, Object.fromEntries([...seen].sort())]).toEqual([328, { edge: 13, hole: 34, none: 111, part: 177, short: 18, 없음: 31 }]);
  });

  it('둥근 요청·비스듬한 요청·기둥·좁은 살', () => {
    const wall = box([0, 0, 0], [4, 0.2, 3]);
    expect(told(plots(pipe(1.2, 1.2, 0.1, -0.05, 0.25), wall))).toEqual(['none 200 300 200 200']);
    expect(plots(pipe(1.2, 1.2, 0.1, -0.05, 0.25), wall)[0]!.dia).toBeCloseTo(0.2, 5);
    expect(told(plots(pipe(1.2, 1.2, 0.1, -0.05, 0.15), wall))).toEqual(['part 200 200 200']);
    // 30° 비스듬히 든 상자: 두 면을 다 지나고 깊이는 상자의 길이다
    const [c, s] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
    const lean = plots(box([-0.2, -0.4, 1], [0.4, 0.8, 0.3], ([x, y, z]) => [1.5 + x * c - y * s, 0.1 + x * s + y * c, z]), wall);
    expect([told(lean), Math.round(lean[0]!.angle * 10) / 10]).toEqual([['none 200 800 300 461.9'], 30]);
    // 기둥보다 넓은 요청은 기둥의 옆면으로 지난다(두 면이 다 요청 안이다)
    const post = box([0, 0, 0], [0.4, 0.4, 3]);
    expect(told(plots(box([0.1, 0, 1], [0.2, 0.4, 0.3]), post))).toEqual(['none 400 400 200 300']);
    expect(told(plots(box([-0.1, 0, 1], [0.6, 0.4, 0.3]), post))).toEqual(['none 400 600 300 400']);
    // 두 구멍 사이의 좁은 살을 덮는 요청은 벽의 두께로 보고, 절반 깊이면 다 지나지 않은 것이다(살의 옆면으로는 다 지난다)
    const pier = holed(4, 0.2, 3, [[0.95, 1.15, 0.9, 1.4], [1.25, 1.45, 0.9, 1.4]]);
    expect(told(plots(box([1, 0, 1], [0.4, 0.2, 0.3]), pier, true))).toEqual(['short 200 200 300 400']);
    expect(told(plots(box([1, 0, 1], [0.4, 0.1, 0.3]), pier, true))).toEqual(['part 100 300 400']);
    // 닿기만 한 것과 떨어진 것
    expect([plots(box([1, 0.2, 1], [0.4, 0.2, 0.4]), wall), plots(box([1, 1, 1], [0.4, 0.2, 0.4]), wall)]).toEqual([[], []]);
  });

  it('굽은 벽은 확실하지 않음으로, 다 지나지 않으면 그렇다고 한다', () => {
    const pts: P3[] = [];
    const n = 24;
    for (let i = 0; i <= n; i++) for (const r of [3, 3.2]) for (const z of [0, 3]) pts.push([r * Math.cos((Math.PI * i) / n), r * Math.sin((Math.PI * i) / n), z]);
    const faces: number[][] = [[0, 2, 3, 1], [n * 4, n * 4 + 1, n * 4 + 3, n * 4 + 2]];
    for (let i = 0; i < n; i++) {
      const [o, p] = [i * 4, i * 4 + 4];
      faces.push([o, o + 1, p + 1, p], [o + 2, p + 2, p + 3, o + 3], [o, p, p + 2, o + 2], [o + 1, o + 3, p + 3, p + 1]);
    }
    const arc = mesh(pts, faces);
    expect(told(plots(box([-0.6, 2.7, 1], [1.2, 0.7, 0.4]), arc))).toEqual(['curved 700 400 1200']);
    expect(told(plots(box([-0.6, 2.7, 1], [1.2, 0.4, 0.4]), arc))).toEqual(['part 400 400 1200']);
  });

  it('부재 없이도 크기를 안다: 둥근 요청은 지름과 길이, 상자는 넓은 면과 깊이', () => {
    const size = (m: Mesh3d): number[] => {
      const x = finish(sizeAlone(shape(m), 'away'));
      return [x.dia, x.w, x.h, x.deep].map(mm);
    };
    expect(size(pipe(1, 1, 0.2, 0, 0.1))).toEqual([400, 400, 400, 100]);
    expect(size(pipe(1, 1, 0.05, 0, 0.6))).toEqual([100, 100, 100, 600]);
    expect(size(box([1, 0, 1], [0.4, 0.2, 0.3]))).toEqual([0, 400, 300, 200]);
  });
});

describe('관의 기둥과 요청', () => {
  it('비스듬한 관이 요청 안에 드는지가 점을 찍어 본 것과 같다', () => {
    // 51차: 400개에서 줄이며, 전에 나온 갈래 58가지(답 × 기운 쪽·요청의 자리·짧은 요청·굵기·두께) 가운데 「건너뜀」 셋을 뺀 모두를 덮는 씨를 골랐다
    const roll = dice(80);
    const seen: Record<string, number> = {};
    let skipped = 0;
    for (let i = 0; i < 90; i++) {
      const to = anyTurn(roll);
      const t = 0.1 + roll() * 0.3;
      const wall = [box([0, 0, 0], [L, t / 2, H], to), box([0, t / 2, 0], [L, t / 2, H], to)];
      const [r, c] = [0.02 + roll() * 0.08, [1.5 + roll(), 1.2 + roll() * 0.5]];
      const D = roll() < 0.4 ? [0, 0] : [roll() * 1.2 - 0.6, roll() * 1.2 - 0.6];
      // 축에 수직인 단면이 둥근 관: 벽의 좌표에서 y로 1 가는 동안 D만큼 옆으로 간다
      const d = [D[0]!, 1, D[1]!].map((v) => v / Math.hypot(D[0]!, 1, D[1]!));
      const e1 = [d[1]!, -d[0]!, 0].map((v) => v / Math.hypot(d[1]!, d[0]!));
      const e2 = [d[1]! * e1[2]! - d[2]! * e1[1]!, d[2]! * e1[0]! - d[0]! * e1[2]!, d[0]! * e1[1]! - d[1]! * e1[0]!];
      const at = (a: number, b: number, s: number): P3 => [c[0]! + e1[0]! * a + e2[0]! * b + d[0]! * s, t / 2 + e1[1]! * a + e2[1]! * b + d[1]! * s, c[1]! + e1[2]! * a + e2[2]! * b + d[2]! * s];
      const tube = pipe(0, 0, r, -1.5, 1.5, 48, ([a, s, b]) => to(at(a, b, s)));
      const ask: Rect = [c[0]! - 0.05 - roll() * 0.3, c[0]! + 0.05 + roll() * 0.3, c[1]! - 0.05 - roll() * 0.3, c[1]! + 0.05 + roll() * 0.3];
      const by = roll() < 0.5 ? 0 : roll() < 0.5 ? r + 0.3 : 1;
      const [y0, y1] = roll() < 0.8 ? [-0.02, t + 0.02] : [-0.02, t * 0.7];
      const a: Rect = [ask[0] + by, ask[1] + by, ask[2], ask[3]];
      // 두 면 사이의 관에 점을 찍는다
      let [deepest, out] = [-Infinity, -Infinity];
      for (let k = 0; k < 48; k++)
        for (let j = 0; j <= 20; j++)
          for (const f of [0, 0.5, 1]) {
            const w = (2 * Math.PI * k) / 48;
            const [u, v] = [r * f * Math.cos(w), r * f * Math.sin(w)];
            const y = (t * j) / 20;
            const s = (y - t / 2 - e1[1]! * u - e2[1]! * v) / d[1]!;
            const [x, , z] = at(u, v, s);
            const far = Math.max(a[0] - x, x - a[1], a[2] - z, z - a[3], y0 - y, y - y1);
            out = Math.max(out, far);
            deepest = Math.max(deepest, -far);
          }
      const bars = finish(passesOf(shape(tube), shape(wall), false)).bars;
      expect(bars).toHaveLength(1);
      const got = finish(fitOf(bars[0]!, shape(box([a[0], y0, a[2]], [a[1] - a[0], y1 - y0, a[3] - a[2]], to))));
      const want = out < 0.0025 ? 'in' : out > 0.0035 && deepest > 0.01 ? 'off' : deepest < -0.01 ? null : undefined;
      if (want === undefined) {
        skipped++;
        continue;
      }
      expect(got, JSON.stringify({ i, r, D, a, t, y0, y1, out, deepest })).toBe(want);
      seen[String(want)] = (seen[String(want)] ?? 0) + 1;
    }
    expect([seen, skipped]).toEqual([{ in: 24, off: 23, null: 38 }, 5]);
  });

  it('볼록하지 않은 요청과 닫히지 않은 요청', () => {
    const wall = box([0, 0, 0], [4, 0.2, 3]);
    const bar = (p: Mesh3d) => finish(passesOf(shape(p), shape(wall), false)).bars[0]!;
    // ㄱ자 요청(두 팔 0.2 m)
    const [x, z] = [[1, 1.6, 1.6, 1.2, 1.2, 1], [1, 1, 1.2, 1.2, 1.6, 1.6]];
    const pts = [0, 0.2].flatMap((y) => x!.map((v, i): P3 => [v, y, z![i]!]));
    const ell = mesh(pts, [[0, 1, 2, 3], [0, 3, 4, 5], [6, 9, 8, 7], [6, 11, 10, 9], ...[0, 1, 2, 3, 4, 5].map((i) => [i, i + 6, ((i + 1) % 6) + 6, (i + 1) % 6])]);
    const fit = (p: Mesh3d, ask: Mesh3d) => finish(fitOf(bar(p), shape(ask)));
    expect([fit(pipe(1.1, 1.4, 0.05, -1, 1), ell), fit(pipe(1.5, 1.1, 0.05, -1, 1), ell), fit(pipe(1.2, 1.25, 0.05, -1, 1), ell), fit(pipe(1.5, 1.5, 0.05, -1, 1), ell)]).toEqual(['in', 'in', 'off', null]);
    // 모서리만 요청 안에 있는 관: 꼭짓점이 모두 안이어도 오목한 데로 나가면 벗어난 것이다
    expect(fit(box([1.05, -1, 1.05], [0.5, 2, 0.5]), ell)).toBe('off');
    expect(fit(pipe(1.1, 1.4, 0.05, -1, 1), box([1, 0, 1], [0.4, 0.2, 0.6], plain, { closed: false }, BOX.slice(1)))).toBe('unsure');
  });
});

describe('47차 셈에서 고친 것', () => {
  it('켜로 나뉜 벽을 지나는 관도 같은 셈과 맞는다: 켜의 경계나 켜 속에서 끝난 관·짧은 조각까지', () => {
    // 51차: 300개에서 줄였다. 갈래(답 × 켜의 수·틈·구멍 난 켜·끝의 자리)는 129가지에서 134가지가 되었다
    const roll = dice(857);
    const seen: Record<string, number> = {};
    let count = 0;
    for (let i = 0; i < 150; i++) {
      const to = i % 5 ? anyTurn(roll) : plain;
      const { layers, hole } = anyWall(roll);
      const [p, q] = anyReach(roll, layers);
      if (q - p < 0.015) continue;
      const r = 0.02 + roll() * 0.06;
      // 구멍 가운데 · 구멍 옆면에 걸침 · 구멍 밖
      const [x, z] = [[(hole[0] + hole[1]) / 2, hole[0] + r / 4, 3][i % 3]!, (hole[2] + hole[3]) / 2];
      const got = finish(passesOf(shape(pipe(x, z, r, p, q, 24, to)), shape(layers.map((l) => layerMesh(l, to))), layers.some((l) => l.hole)));
      const want = answer(layers, [x - r, x + r, z - r, z + r], p, q).filter((w) => w !== 'part');
      // 두께는 글로 견주지 않는다: 312.7501 mm는 좌표의 끝자리에 따라 312.7이나 312.8로 적힌다
      const note = JSON.stringify({ i, layers, p, q, x, z, r });
      const own = got.list.map((w) => ({ s: w.doubt ?? w.state, t: w.t * 1000 })).sort((a, b) => (a.s < b.s ? -1 : a.s > b.s ? 1 : a.t - b.t));
      const told = want.map((w) => w.split(' ')).map(([s, t]) => ({ s: s!, t: Number(t) })).sort((a, b) => (a.s < b.s ? -1 : a.s > b.s ? 1 : a.t - b.t));
      expect(own.map((w) => w.s), note).toEqual(told.map((w) => w.s));
      own.forEach((w, k) => expect(Math.abs(w.t - told[k]!.t), note).toBeLessThan(0.06));
      count++;
      for (const w of want.length ? want : ['없음']) seen[w.split(' ')[0]!] = (seen[w.split(' ')[0]!] ?? 0) + 1;
    }
    expect([count, seen]).toEqual([126, { hole: 12, none: 51, short: 14, 없음: 66 }]);
  });
  const layer = (y: number, t: number, to: Turn): Mesh3d => box([0, y, 0], [4, t, 3], to);
  it('켜의 경계에서 끝난 관은 어느 쪽에서 들어왔든 속에서 끝난 것이다', () => {
    const flip: Turn = ([x, y, z]) => [4 - x, 0.17 - y, z];
    for (const to of [plain, flip])
      for (const list of [[0, 1, 2], [2, 1, 0]]) {
        const wall = list.map((i) => layer([0, 0.1, 0.15][i]!, [0.1, 0.05, 0.02][i]!, to));
        const run = (a: number, b: number) => finish(passesOf(shape(pipe(1, 1, 0.03, a, b, 32, to)), shape(wall), false));
        for (const [a, b] of [[-0.9, 0.15], [-0.9, 0.1], [0.1, 0.9], [0.15, 0.9]] as const) expect([run(a, b).list, run(a, b).miss]).toEqual([[], 'end']);
        expect(run(-0.9, 0.9).list.map((x) => [x.state, mm(x.t)])).toEqual([['none', 170]]);
      }
  });
  it('두 구멍 사이의 좁은 살을 덮은, 벽 두께만 한 덕트 토막은 살의 옆이 아니라 벽의 두께로 지난다', () => {
    const pier = holed(4, 0.18, 3, [[0.9, 1.02, 0.9, 1.4], [1.09, 1.3, 0.9, 1.4]]);
    const [x, ...more] = finish(passesOf(shape(box([1, 0, 1], [0.1, 0.18, 0.08])), shape(pier), true)).list;
    expect([more.length, x!.state, mm(x!.t), mm(x!.w), mm(x!.h), mm(Math.abs(x!.n[1]))]).toEqual([0, 'short', 180, 100, 80, 1000]);
  });
});
