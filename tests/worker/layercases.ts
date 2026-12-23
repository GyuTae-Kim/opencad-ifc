/**
 * 재질의 켜로 나눈 물량(56차)을 견줄 무작위 벽·슬래브와 그 답. 답은 앱의 자르기를 쓰지 않는다: 켜와 파낸 상자들의 경계로 나눈 칸을 하나씩 더한다(모두 상자라 정확하다).
 * 끝을 비스듬히 자른 벽은 켜 안에서 길이가 곧게 변하므로 두 끝의 평균으로 더한다
 */
import type { El, Mat } from './solidifc';

type V3 = [number, number, number];
export interface LayerCase {
  el: Omit<El, 'g'>;
  /** 재질마다의 부피(m³) · 넓은 쪽 면(m²) · 두께(mm). 공기층도 이름으로 */
  want: Map<string, { volume: number; area: number; thick: number }>;
  /** 어떤 꼴이었는지 */
  kind: string;
}

/** 0 이상 1 미만의 수를 차례로 내는 것(씨앗이 같으면 같은 차례) */
export function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAMES = ['콘크리트', '단열재', '석고보드', '벽돌', '합판'];

export function layerCase(r: () => number): LayerCase {
  const int = (lo: number, hi: number, by = 1): number => lo + Math.floor(r() * ((hi - lo) / by + 1)) * by;
  const slab = r() < 0.35;
  const n = int(2, 5);
  const list: [name: string, thick: number, air?: 'T' | 'U'][] = Array.from({ length: n }, () => [NAMES[int(0, 4)]!, r() < 0.08 ? 0 : int(10, 200, 5), r() < 0.15 ? 'U' : undefined]);
  if (r() < 0.3) list[int(0, n - 1)]![2] = 'T';
  if (list.every((l) => !l[1])) list[0]![1] = 100;
  const T = list.reduce((s, l) => s + l[1], 0);
  const [X, Z] = [int(1500, 5000, 10), int(1500, 4000, 10)];
  // 비스듬히 자른 두 끝(두께 방향으로 갈수록 안으로)
  const [a, b] = !slab && r() < 0.35 ? [int(0, T), int(0, T)] : [0, 0];
  /** 파낸 상자: [x0, x1, t0, t1, z0, z1] — 두께 방향으로 다 뚫거나, 한쪽에서 조금 판다 */
  const holes = Array.from({ length: X - a - b < 300 ? 0 : int(0, 3) }, () => {
    const z = int(100, Z - 700, 10);
    const [w, h] = [int(100, Math.min(600, X - a - b - 100), 10), int(100, 600, 10)];
    // 비스듬한 끝을 넘지 않는 자리
    const x = int(a + 20, X - b - w - 20, 10);
    const deep = r() < 0.4 ? T : r() < 0.5 ? list.slice(0, int(1, n)).reduce((s, l) => s + l[1], 0) || T : int(5, T, 5);
    const far = r() < 0.5;
    return [x, x + w, far ? T - deep : 0, far ? T : deep, z, z + h] as const;
  });
  const cut = (k: 0 | 2 | 4, more: number[] = []): number[] => [...new Set([...holes.flatMap((h) => [h[k]!, h[k + 1]!]), ...more])].sort((p, q) => p - q);
  const [xs, zs] = [cut(0), cut(4)];
  /** 두께의 자리 t에서 파인 넓이(mm²) */
  const gone = (t: number): number => {
    let s = 0;
    for (let i = 0; i + 1 < xs.length; i++)
      for (let k = 0; k + 1 < zs.length; k++) {
        const [x, z] = [(xs[i]! + xs[i + 1]!) / 2, (zs[k]! + zs[k + 1]!) / 2];
        if (holes.some((h) => x > h[0] && x < h[1] && t > h[2] && t < h[3] && z > h[4] && z < h[5])) s += (xs[i + 1]! - xs[i]!) * (zs[k + 1]! - zs[k]!);
      }
    return s;
  };
  const left = (t: number): number => (X - ((a + b) * t) / T) * Z;
  const want: LayerCase['want'] = new Map();
  let at = 0;
  for (const [name, t, air] of list) {
    const key = air === 'T' ? '공기층' : name;
    const w = want.get(key) ?? { volume: 0, area: 0, thick: 0 };
    want.set(key, w);
    const ts = cut(2, [at, at + t]).filter((v) => v >= at && v <= at + t);
    for (let i = 0; i + 1 < ts.length; i++) w.volume += ((left(ts[i]!) + left(ts[i + 1]!)) / 2 - gone((ts[i]! + ts[i + 1]!) / 2)) * (ts[i + 1]! - ts[i]!) * 1e-9;
    const face = (v: number, d: number): number => (v + d < 0 || v + d > T ? 0 : (left(v) - gone(v + d)) * 1e-6);
    w.area += t ? Math.max(face(at, 0.01), face(at + t, -0.01)) : Math.max(face(at, 0.01), face(at, -0.01));
    w.thick += t;
    at += t;
  }
  // 두께의 차례를 뒤집어 적는다(NEGATIVE): 첫 켜가 y가 큰 쪽
  const back = r() < 0.5;
  const line = int(-300, 300, 5);
  const shift = int(-300, 300, 5);
  // 벽은 두께가 y, 슬래브는 z. 벽체의 y는 shift에서 shift + T까지
  const put = (t0: number, t1: number): number => (back ? T - t1 : t0) + shift;
  const box = (h: readonly number[]): [V3, V3] => (slab ? [[h[1]! - h[0]!, h[5]! - h[4]!, h[3]! - h[2]!], [h[0]!, h[4]!, put(h[2]!, h[3]!)]] : [[h[1]! - h[0]!, h[3]! - h[2]!, h[5]! - h[4]!], [h[0]!, put(h[2]!, h[3]!), h[4]!]]);
  const start = back ? shift + T : shift;
  const axis: Mat = { layers: list, use: slab ? [3, back ? -1 : 1, 0] : [2, back ? -1 : 1, start - line] };
  const y = (t: number): number => (back ? T - t : t) + shift;
  const down = slab && back;
  const ring: [number, number][] = [[a * 0, y(0)], [X, y(0)], [X - b, y(T)], [a, y(T)]];
  const mapped = r() < 0.25;
  // 사상으로 넣을 때는 거울(y를 뒤집음)과 배율을 거친 뒤 같은 자리에 오도록 거꾸로 적는다. 켜와 기준선은 사상을 거치지 않는다
  const [mirror, scale] = mapped ? [r() < 0.5, [1, 0.5, 2][int(0, 2)]!] : [false, 1];
  const by = (v: number): number => v / scale;
  const flat = ring.map(([x, v]): [number, number] => [by(x), by(mirror ? -v : v)]);
  // 슬래브의 켜는 돌출의 바탕 평면에서 시작한다: 아래로 뻗은 돌출이면 Position의 z가 아래라 켜는 늘 양의 쪽이다
  if (slab) axis.use = [3, 1, 0];
  return {
    kind: `${slab ? (down ? '아래로 뻗은 슬래브' : '슬래브') : a || b ? '끝을 깎은 벽' : '벽'}${holes.length ? ' · 파임' : ''}${back ? ' · 거꾸로' : ''}${mirror ? ' · 거울' : mapped ? ' · 사상' : ''}`,
    want,
    el: {
      cls: slab ? 'IFCSLAB' : 'IFCWALL',
      items: slab ? [{ box: [by(X), by(Z), by(T)], at: [0, by(mirror ? -Z : 0), by(shift)], ...(down ? { down: true } : {}) }] : [{ poly: back !== mirror ? flat.reverse() : flat, h: by(Z) }],
      cuts: holes.map(box),
      mat: axis,
      ...(slab ? {} : { line: [[0, line], [X, line]] as [number, number][] }),
      ...(mapped ? { map: { scale, mirror } } : {}),
      at: r() < 0.3 ? [int(1e8, 3e8), int(4e8, 6e8), int(0, 9000)] : [int(-9000, 9000), int(-9000, 9000), 0],
      turn: r() < 0.2 ? int(0, 3) * 90 : int(0, 3599) / 10,
      ...(r() < 0.2 ? { tilt: int(-400, 400) / 10 } : {}),
    },
  };
}
