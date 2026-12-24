/**
 * 켜로 된 요소를 지나는 것들(62차)의 시험이 쓰는 모형과 그 답. 만든 쪽의 표(켜의 이름·두께·차례, 상자의 크기)에서 파일과 답을 따로 낸다: 답은 켜마다 잘라 둔 기둥의 단면을 더한 것이다(lapcases.ts).
 * 모두 벽 하나의 좌표(x 길이 · y 두께 · z 높이, mm)로 적고, 파일에 적을 때 함께 돌리고 기울인다
 */
import { random } from '../worker/layercases';
import type { El, Mat } from '../worker/solidifc';
import { rect, type P2 } from '../ifc/geom/touching';
import type { Part, Prism } from './lapcases';

type V3 = [number, number, number];
/** 켜: 이름(null이면 재질 없음)과 두께(mm). 공기층이면 셋째가 T */
export type Layer = [name: string | null, thick: number, air?: 'T'];
export const named = ([name, , air]: Layer): string => (air ? '공기층' : (name ?? '재질이 적히지 않은 켜'));

/** 답의 재질: 재질이 적히지 않은 켜는 무엇인지 모른다 */
const stuff = (l: Layer): string | null => (l[0] === null && !l[2] ? null : named(l));

/** 벽: 켜를 y0부터 쌓는다. back이면 거꾸로 — y0가 가장 큰 쪽이고 첫 켜가 거기서 작은 쪽으로 간다. holes는 두께를 다 뚫은 개구부 [x0, x1, z0, z1] */
export interface WallSpec {
  long: number;
  high: number;
  y0: number;
  back?: boolean;
  list: Layer[];
  /** 기준선의 y */
  line?: number;
  holes?: [number, number, number, number][];
  /** 바닥판이면 켜를 z로 쌓는다(z0 = y0, 두께 방향이 높이) */
  slab?: boolean;
}
/** 벽 하나를 답을 낼 기둥과 파일에 적을 요소로. 자리의 번호는 적힌 차례의 두께 있는 켜다 */
export function wall({ long, high, y0, back, list, line = 0, holes = [], slab }: WallSpec): { part: Part; el: Omit<El, 'g'> } {
  const thick = list.reduce((s, l) => s + l[1], 0);
  const [lo, hi] = back ? [y0 - thick, y0] : [y0, y0 + thick];
  const solid = list.filter((l) => l[1] > 0);
  const order = back ? [...solid].reverse() : solid;
  const at: number[] = [];
  order.reduce((y, l) => (at.push(y + l[1]), y + l[1]), lo);
  at.pop();
  const face = (x0: number, x1: number, z0: number, z1: number): Prism => (slab ? { ring: rect(x0, x1, z0, z1), z: [lo, hi] } : { ring: rect(x0, x1, lo, hi), z: [z0, z1] });
  // 개구부는 x에서 서로 떨어져 있다
  const prisms: Prism[] = [];
  let x = 0;
  for (const [x0, x1, z0, z1] of holes) {
    prisms.push(face(x, x0, 0, high), face(x0, x1, 0, z0), face(x0, x1, z1, high));
    x = x1;
  }
  prisms.push(face(x, long, 0, high));
  const mat: Mat = { layers: list.map(([n, t, air]) => [n, t, ...(air ? [air] : [])] as [string | null, number, 'T'?]), use: slab ? [3, 1, 0] : [2, back ? -1 : 1, y0 - line] };
  return {
    part: { prisms, mat: null, layers: { way: slab ? 'z' : [0, 1], at, mat: order.map(stuff) } },
    el: slab
      ? { cls: 'IFCSLAB', items: [{ box: [long, high, thick], at: [0, 0, lo] }], cuts: holes.map(([a, b, c, d]) => [[b - a, d - c, thick], [a, c, lo]]), mat }
      : { cls: 'IFCWALL', items: [{ box: [long, thick, high], at: [0, lo, 0] }], cuts: holes.map(([a, b, c, d]) => [[b - a, thick, d - c], [a, lo, c]]), mat, line: [[0, line], [long, line]] },
  };
}
/** 답의 자리 번호 → 파일에 적힌 차례의 이름과 두께. 거꾸로 쌓은 벽은 답의 자리도 거꾸로다 */
export const slotsOf = ({ list, back }: WallSpec): { name: string; thick: number }[] => {
  const solid = list.filter((l) => l[1] > 0).map((l) => ({ name: named(l), thick: l[1] }));
  return back ? solid.reverse() : solid;
};

/** 기둥 하나(평면의 다각형을 z로 민 것)를 요소로 */
export const prism = (cls: string, ring: P2[], z: [number, number], mat?: Mat): Omit<El, 'g'> => ({ cls, items: [{ poly: ring, h: z[1] - z[0], at: [0, 0, z[0]] }], ...(mat ? { mat } : {}) });
export const turned = (ring: P2[], deg: number, [cx, cy]: P2): P2[] => {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  return ring.map(([x, y]) => [cx + c * (x - cx) - s * (y - cy), cy + s * (x - cx) + c * (y - cy)]);
};

export interface Scene {
  parts: Part[];
  /** 요소마다의 켜(답의 자리 차례). 켜로 되지 않았으면 null */
  slots: ({ name: string; thick: number }[] | null)[];
  /** 답의 자리 차례가 파일에 적힌 켜의 차례와 거꾸로인지 */
  back: boolean[];
  els: Omit<El, 'g'>[];
  /** 지나는 것마다의 갈래 */
  kinds: string[];
  /** 모두에게 주는 배치 */
  pose: Pick<El, 'at' | 'turn' | 'tilt'>;
}
const NAMES = ['콘크리트', '단열재', '석고보드', '벽돌', null] as const;

/** 켜로 된 벽(또는 바닥판) 하나와 그것을 지나는 것 여럿, 가끔 켜로 된 다른 벽 */
export function layerScene(seed: number): Scene {
  const r = random(seed * 7919 + 5);
  const int = (lo: number, hi: number, by = 1): number => lo + Math.floor(r() * (Math.floor((hi - lo) / by) + 1)) * by;
  const layers = (): Layer[] => {
    const list = Array.from({ length: int(2, 5) }, (): Layer => {
      const [name, thick] = [NAMES[int(0, 9) % 5]!, r() < 0.08 ? 0 : int(10, 200, 5)];
      return r() < 0.12 ? [name, thick, 'T'] : [name, thick];
    });
    if (list.filter((l) => l[1]).length < 2) list.push(['콘크리트', 150], ['석고보드', 25]);
    return list;
  };
  const slab = r() < 0.25;
  const spec: WallSpec = { long: 6000, high: int(2400, 3600, 100), y0: int(-300, 300, 5), back: !slab && r() < 0.5, list: layers(), line: int(-300, 300, 5), slab };
  if (r() < 0.4) spec.holes = [[2000, 2000 + int(300, 900, 50), 700, 1600]];
  const thick = spec.list.reduce((s, l) => s + l[1], 0);
  const lo = spec.back ? spec.y0 - thick : spec.y0;
  const order = slotsOf(spec);
  /** 낮은 쪽부터의 켜의 경계 */
  const at = order.reduce((a, l) => [...a, a.at(-1)! + l.thick], [lo]);
  const main = wall(spec);
  const out: Scene = { parts: [main.part], slots: [order], back: [!!spec.back], els: [main.el], kinds: [slab ? '바닥판' : '벽'], pose: { at: [int(-9000, 9000), int(-9000, 9000), int(0, 3000)], turn: r() < 0.3 ? int(0, 3) * 90 : int(0, 3599) / 10, ...(r() < 0.3 ? { tilt: int(-400, 400) / 10 } : {}) } };
  const n = order.length;
  const bars = int(2, 5);
  for (let i = 0; i < bars; i++) {
    // 자리마다 떨어뜨려 놓는다: 겹치지 않게가 아니라 저마다 벽과의 짝을 보게
    const x = 300 + i * 1050;
    const [w, z] = [int(60, 400, 10), int(200, spec.high - 700, 10)];
    const tall = int(60, 400, 10);
    const way = int(0, 5);
    const mat = ['강', '콘크리트', '단열재'][int(0, 2)]!;
    const k = int(0, n - 1);
    let [y0, y1, kind] = [lo - 200, at[n]! + 200, '다 지남'];
    if (way === 1) [y1, kind] = [(at[k]! + at[k + 1]!) / 2, k === n - 1 ? '마지막 켜 속에서 끝남' : '켜 속에서 끝남'];
    else if (way === 2) [y0, kind] = [at[n - 1]!, '마감까지만'];
    else if (way === 3) [y0, y1, kind] = [at[k]! + order[k]!.thick * 0.2, at[k + 1]! - order[k]!.thick * 0.3, '한 켜 속에 묻힘'];
    else if (way === 4) [y1, kind] = [at[k]!, k ? '경계면까지' : '벽 밖에서 맞닿음'];
    else if (way === 5) [y0, y1, kind] = [at[k]!, at[k + 1]!, '한 켜를 꼭 채움'];
    if (slab) {
      const ring = turned(rect(x, x + w, z, z + tall), r() < 0.5 ? 0 : int(5, 85), [x, z]);
      out.parts.push({ prisms: [{ ring, z: [y0, y1] }], mat });
      out.els.push(prism('IFCBUILDINGELEMENTPROXY', ring, [y0, y1], mat));
    } else {
      const lean = way === 0 && r() < 0.5 ? int(-50, 50) : 0;
      // 비스듬하면 두 끝이 벽 밖에 있게 길게
      const long = lean ? 900 : 0;
      const ring = turned(rect(x, x + w, y0 - long, y1 + long), lean, [x + w / 2, (y0 + y1) / 2]);
      out.parts.push({ prisms: [{ ring, z: [z, z + tall] }], mat });
      out.els.push(prism('IFCBUILDINGELEMENTPROXY', ring, [z, z + tall], mat));
      if (lean) kind = '비스듬히 지남';
    }
    out.slots.push(null);
    out.back.push(false);
    out.kinds.push(kind);
  }
  if (!slab && r() < 0.5) {
    // 기울이면 돌린 벽의 기울기가 따로 놀아 함께 기울지 않는다
    delete out.pose.tilt;
    // 직각으로 만나는 켜 벽: x에서 자르는 켜. 자신의 좌표에서 만들어 90도 돌린다(x' = −y + 옮김)
    const other: WallSpec = { long: int(600, 3000, 50), high: spec.high - int(0, 500, 100), y0: int(-50, 50, 5), back: r() < 0.5, list: layers(), line: int(-100, 100, 5) };
    const w = wall(other);
    const [sx, sy] = [int(400, 5600, 10), lo + int(-other.long + 10, thick - 10, 5)];
    const spin = ([x, y]: P2): P2 => [sx - y, sy + x];
    const { layers: own } = w.part;
    const total = own!.at;
    out.parts.push({ prisms: w.part.prisms.map((p) => ({ ring: p.ring.map(spin), z: p.z })), mat: null, layers: { way: [1, 0], at: total.map((y) => sx - y).reverse(), mat: [...own!.mat].reverse() } });
    out.slots.push([...slotsOf(other)].reverse());
    out.back.push(!other.back);
    out.els.push({ ...w.el, at: [sx, sy, 0], turn: 90 });
    out.kinds.push('켜로 된 벽');
  }
  return out;
}

const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** 요소들을 모형에 놓는다: 저마다의 자리(o)를 함께 돌리고 기울인다. far는 더 옮길 만큼(측량 좌표) */
export function placed(s: Pick<Scene, 'els' | 'pose'>, first: number, far: V3 = [0, 0, 0]): El[] {
  const [a, b] = [((s.pose.turn ?? 0) * Math.PI) / 180, ((s.pose.tilt ?? 0) * Math.PI) / 180];
  const X: V3 = [Math.cos(a), Math.sin(a), 0];
  const Z: V3 = [Math.sin(a) * Math.sin(b), -Math.cos(a) * Math.sin(b), Math.cos(b)];
  const Y = cross(Z, X);
  return s.els.map((e, i): El => {
    const o = e.at ?? [0, 0, 0];
    const at = [0, 1, 2].map((k) => (s.pose.at?.[k] ?? 0) + far[k]! + X[k]! * o[0]! + Y[k]! * o[1]! + Z[k]! * o[2]!) as V3;
    return { ...e, g: first + i, at, turn: (e.turn ?? 0) + (s.pose.turn ?? 0), ...(s.pose.tilt ? { tilt: s.pose.tilt } : {}) };
  });
}
