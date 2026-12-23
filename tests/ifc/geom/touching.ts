/**
 * 개구부끼리 겹치거나 맞닿은 벽과 바닥판(57차): 꼴마다 만든 개구부와 그 답. 답은 앱의 자르기를 쓰지 않는다.
 * 부피는 두께의 자리마다 개구부 단면의 합집합을 넣고 빼기(포함·배제)로 더하고, 모두 상자면 겉넓이도 좌표의 칸을 하나씩 세어 더한다.
 */
import { product } from './helpers';

export type P2 = [number, number];
/** 벽면(x, z)에서 본 볼록한 단면(반시계, mm)과 두께 방향의 두 끝 */
export interface Hole {
  ring: P2[];
  y: [number, number];
}
export interface Wall {
  long: number;
  thick: number;
  high: number;
  holes: Hole[];
}

export const rect = (x0: number, x1: number, z0: number, z1: number): P2[] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];
/** 원을 n토막 낸 다각형. 네 끝점은 반올림 없이 */
export const round = (cx: number, cz: number, r: number, n = 24): P2[] =>
  Array.from({ length: n }, (_, i): P2 => {
    const a = (i * 2 * Math.PI) / n;
    return (i * 4) % n === 0 ? [cx + [r, 0, -r, 0][(i * 4) / n]!, cz + [0, r, 0, -r][(i * 4) / n]!] : [cx + r * Math.cos(a), cz + r * Math.sin(a)];
  });

export const area = (p: readonly P2[]): number => {
  let s = 0;
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length]!;
    s += (a[0] - p[0]![0]) * (b[1] - p[0]![1]) - (a[1] - p[0]![1]) * (b[0] - p[0]![0]);
  });
  return s / 2;
};
/** 볼록한 a를 볼록한 b(반시계)의 변마다 자른다 */
export function meet(a: P2[], b: readonly P2[]): P2[] {
  let q = a;
  b.forEach((u, i) => {
    const v = b[(i + 1) % b.length]!;
    const left = (p: P2): number => (v[0] - u[0]) * (p[1] - u[1]) - (v[1] - u[1]) * (p[0] - u[0]);
    q = q.flatMap((s, k) => {
      const t = q[(k + 1) % q.length]!;
      const [x, y] = [left(s), left(t)];
      const cut: P2[] = (x > 0 && y < 0) || (x < 0 && y > 0) ? [[s[0] + ((t[0] - s[0]) * x) / (x - y), s[1] + ((t[1] - s[1]) * x) / (x - y)]] : [];
      return x >= 0 ? [s, ...cut] : cut;
    });
  });
  return q;
}
/** 개구부 단면들의 합집합 가운데 벽면에 든 넓이 */
function union(list: readonly P2[][], face: P2[], from = 0, sign = 1): number {
  let s = 0;
  for (let k = from; k < list.length; k++) {
    const q = meet(face, list[k]!);
    if (q.length >= 3) s += sign * area(q) + union(list, q, k + 1, -sign);
  }
  return s;
}
const cuts = (list: readonly number[], lo: number, hi: number): number[] => [...new Set([lo, hi, ...list])].filter((v) => v >= lo && v <= hi).sort((a, b) => a - b);

/** 남은 부피(m³) */
export function volumeLeft({ long, thick, high, holes }: Wall): number {
  const ys = cuts(holes.flatMap((h) => h.y), 0, thick);
  let gone = 0;
  for (let i = 0; i + 1 < ys.length; i++) {
    const y = (ys[i]! + ys[i + 1]!) / 2;
    gone += union(holes.filter((h) => h.y[0] < y && h.y[1] > y).map((h) => h.ring), rect(0, long, 0, high)) * (ys[i + 1]! - ys[i]!);
  }
  return (long * thick * high - gone) * 1e-9;
}
/** 남은 겉넓이(m²). 개구부가 모두 축에 나란한 상자일 때만 */
export function skinLeft({ long, thick, high, holes }: Wall): number {
  const box = holes.map((h) => [h.ring[0]![0], h.ring[2]![0], ...h.y, h.ring[0]![1], h.ring[2]![1]]);
  const at = [long, thick, high].map((v, k) => cuts(box.flatMap((b) => [b[k * 2]!, b[k * 2 + 1]!]), 0, v));
  const mass = (c: readonly number[]): number =>
    c.some((n, k) => n < 0 || n + 1 >= at[k]!.length) || box.some((b) => c.every((n, k) => (at[k]![n]! + at[k]![n + 1]!) / 2 > b[k * 2]! && (at[k]![n]! + at[k]![n + 1]!) / 2 < b[k * 2 + 1]!)) ? 0 : 1;
  let s = 0;
  for (let i = 0; i + 1 < at[0]!.length; i++)
    for (let j = 0; j + 1 < at[1]!.length; j++)
      for (let l = 0; l + 1 < at[2]!.length; l++) {
        const c = [i, j, l];
        if (!mass(c)) continue;
        const d = c.map((n, k) => at[k]![n + 1]! - at[k]![n]!);
        for (let k = 0; k < 3; k++) for (const step of [-1, 1]) if (!mass(c.map((n, q) => (q === k ? n + step : n)))) s += (d[0]! * d[1]! * d[2]!) / d[k]!;
      }
  return s * 1e-6;
}

export interface Put {
  /** 파일의 길이 단위(m로) */
  unit: number;
  /** 요소를 z축으로 돌린 각(라디안)과 자리(mm) */
  turn: number;
  at: [number, number, number];
  /** 벽의 단면을 두께 쪽으로 민 것(바닥판의 샤프트와 같은 꼴). 아니면 평면을 위로 민 벽 */
  through: boolean;
  /** 개구부의 자리를 벽에 매지 않고 건물 좌표로 적는다(되돌려 셈하면서 반올림이 섞인다) */
  loose: boolean;
}

/** 벽 #100과 개구부들의 IFC 글 */
export function wallText({ long, thick, high, holes }: Wall, { unit, turn, at, through, loose }: Put): string {
  const k = 1e-3 / unit;
  let id = 1000;
  const lines: string[] = [];
  const add = (t: string): string => `#${lines.push(`#${++id}=${t};`) && id}`;
  const real = (v: number): string => {
    const s = String(Number(v.toPrecision(15))).toUpperCase();
    return s.includes('.') ? s : s.includes('E') ? s.replace('E', '.E') : `${s}.`;
  };
  const point = (p: readonly number[]): string => add(`IFCCARTESIANPOINT((${p.map((v) => real(v * k))}))`);
  const way = (p: readonly number[]): string => add(`IFCDIRECTION((${p.map(real)}))`);
  const swept = (ring: readonly P2[], frame: string, depth: number): string =>
    add(`IFCEXTRUDEDAREASOLID(${add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${add(`IFCPOLYLINE((${[...ring, ring[0]!].map(point)}))`)})`)},${frame},#2,${real(depth * k)})`);
  /** 벽면의 단면을 y0에서 두께 쪽으로 민다(단면의 세로는 아래로) */
  const across = (ring: readonly P2[], y0: number, y1: number): string => swept(ring.map(([x, z]) => [x, -z]), add(`IFCAXIS2PLACEMENT3D(${point([0, y0, 0])},#8,#3)`), y1 - y0);
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const seat = (p: readonly number[], to = '$'): string => add(`IFCLOCALPLACEMENT(${to},${add(`IFCAXIS2PLACEMENT3D(${point(p)},$,${to === '$' ? way([c, s, 0]) : '$'})`)})`);
  const home = seat(at);
  const item = through
    ? across(rect(0, long, 0, high), 0, thick)
    : swept(
        [
          [0, 0],
          [long, 0],
          [long, thick],
          [0, thick],
        ],
        '#4',
        high,
      );
  holes.forEach(({ ring, y }, i) => {
    // 개구부마다 원점이 다르다
    const [x0, z0] = [130 * (i + 1), 70 * i];
    const body = add(`IFCSHAPEREPRESENTATION(#6,'Body','SweptSolid',(${across(ring.map(([x, z]) => [x - x0, z - z0]), ...y)}))`);
    const place = loose ? seat([at[0] + c * x0, at[1] + s * x0, at[2] + z0]) : seat([x0, 0, z0], home);
    const hole = add(`IFCOPENINGELEMENT('o${i}',$,'O',$,$,${place},${add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${body}))`)},$,$)`);
    add(`IFCRELVOIDSELEMENT('v${i}',$,$,$,#100,${hole})`);
  });
  return product(lines.join('\n'), item, { cls: 'IFCWALL', placement: home });
}

/** 꼴의 이름 → 무작위로 만든 개구부들(차례도 섞는다) */
export const SHAPES: Record<string, (r: Dice) => Hole[]> = {
  '한 개구부가 다른 개구부 안에 통째로 듦': (r) => boxes(r, (b) => [b, { ...inside(r, b), y: r.pick([b.y, r.part()]) }]),
  '모서리나 띠로 겹침': (r) => boxes(r, (b) => [b, r.pick([shift(b, 90, 110), { ...b, x: [b.x[0] - 200, b.x[1] + 200], z: [b.z[0] + 60, b.z[1] - 60] }])]),
  '한 면에서 맞닿음': (r) => boxes(r, (b) => [b, r.pick([{ ...b, x: [b.x[1], b.x[1] + 330] }, { ...b, z: [b.z[1], b.z[1] + 270] }, { ...b, x: [b.x[1], b.x[1] + 330], z: [b.z[0] + 50, b.z[1] + 130] }])]),
  '변에서만 맞닿음': (r) => boxes(r, (b) => [b, { ...b, x: [b.x[1], b.x[1] + 330], z: [b.z[1], b.z[1] + 270] }]),
  '같은 자리의 둘': (r) => boxes(r, (b) => [b, { ...b, y: r.pick([b.y, r.part()]) }]),
  '앞뒤에서 파서 속에서 맞닿음': (r) => boxes(r, (b) => [{ ...b, y: [0, 130] }, { ...r.pick([b, inside(r, b), shift(b, 90, 110)]), y: [130, 300] }]),
  '셋이 이어짐': (r) =>
    boxes(r, (b) => {
      const o = r.pick([0, 0, 40]);
      return [b, { ...b, x: [b.x[1] - o, b.x[1] + 400] }, { ...b, x: [b.x[1] + 400 - o, b.x[1] + 700], z: [b.z[0] + r.pick([0, 50]), b.z[1] + r.pick([0, 100])] }];
    }),
  '넷이 한곳에서': (r) => boxes(r, (b) => [b, shift(b, 90, 110), { ...b, x: [b.x[0] - 100, b.x[0] + 90], z: [b.z[0] + 110, b.z[1] + 100], y: r.deep() }, { ...b, x: [b.x[1], b.x[1] + 100], z: [b.z[0], b.z[0] + 110] }]),
  '네모와 원: 아치 · 모서리 · 속 · 접함': (r) => {
    const [x, z, w, y] = [r.int(1500, 2400), r.int(1100, 1600), r.int(400, 1000), r.deep()];
    const n = r.pick([12, 24]);
    return r.pick<Hole[]>([
      [{ ring: rect(x - w / 2, x + w / 2, 0, z), y }, { ring: round(x, z, w / 2, n), y }],
      [{ ring: rect(x, x + w, 0, z), y }, { ring: round(x, z, 300, n), y }],
      [{ ring: rect(x - 500, x + 500, z - 500, z + 500), y }, { ring: round(x, z, r.pick([200, 500]), n), y: r.pick([y, r.part()]) }],
      [{ ring: rect(x + 300, x + 300 + w, z - 400, z + 350), y }, { ring: round(x, z, 300, n), y }],
    ]);
  },
  '원과 원: 같은 중심 · 접함 · 겹침': (r) => {
    const [x, z, y, n] = [r.int(1500, 2400), r.int(1100, 1600), r.deep(), r.pick([12, 24])];
    return [{ ring: round(x, z, 300, n), y }, { ring: r.pick([round(x, z, 300, n), round(x, z, 200, n), round(x + 500, z, 200, n), round(x + 300, z, 250, n)]), y: r.pick([y, r.part()]) }];
  },
  '원 넷이 서로 접함': (r) => {
    const [x, z, q, y, n] = [r.int(1500, 2400), r.int(1100, 1600), r.int(100, 400), r.deep(), r.pick([12, 24])];
    return [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ].map(([a, b]) => ({ ring: round(x + a! * q, z + b! * q, q, n), y }));
  },
  '아치 문 위의 고창과 옆의 구멍': (r) => {
    const [x, z, w, y] = [r.int(1500, 2400), r.int(1100, 1500), r.int(400, 1000), r.deep()];
    const top = z + r.pick([0, 100, w / 2]);
    return [
      { ring: rect(x - w / 2, x + w / 2, 0, z), y },
      { ring: round(x, z, w / 2, 12), y },
      { ring: rect(x - w / 2, x + w / 2, top, z + w / 2 + 200), y },
      { ring: round(x + r.pick([0, w / 2]), r.pick([300, z]), 60, 12), y: r.pick([y, r.part()]) },
    ];
  },
};

interface Block {
  x: [number, number];
  z: [number, number];
  y: [number, number];
}
export interface Dice {
  int(lo: number, hi: number): number;
  pick<T>(l: readonly T[]): T;
  /** 두께 300을 다 뚫는 두 끝 · 한쪽에서 파다 만 두 끝 */
  deep(): [number, number];
  part(): [number, number];
}
/** 10 mm 자리의 무작위 */
export function dice(rnd: () => number): Dice {
  const int = (lo: number, hi: number): number => lo + Math.floor((rnd() * (hi - lo + 10)) / 10) * 10;
  const pick = <T>(l: readonly T[]): T => l[Math.floor(rnd() * l.length)]!;
  return {
    int,
    pick,
    deep: () => pick([[0, 300], [-50, 350], [-100, 300], [0, 330]] as [number, number][]),
    part: () => (rnd() < 0.5 ? [pick([0, -50]), int(20, 280)] : [int(20, 280), pick([300, 350])]),
  };
}
const shift = (b: Block, dx: number, dz: number): Block => ({ ...b, x: [b.x[0] + dx, b.x[1] + dx], z: [b.z[0] + dz, b.z[1] + dz] });
const inside = (r: Dice, b: Block): Block => ({ ...b, x: [b.x[0] + r.pick([0, 70]), b.x[1] - r.pick([0, 120])], z: [b.z[0] + r.pick([0, 60]), b.z[1] - r.pick([0, 90])] });
function boxes(r: Dice, make: (b: Block) => Block[]): Hole[] {
  const [x, z] = [r.int(600, 1500), r.pick([0, r.int(200, 800)])];
  const list = make({ x: [x, x + r.int(400, 900)], z: [z, z + r.int(400, 900)], y: r.pick([r.deep(), r.deep(), r.part()]) });
  return (r.pick([false, true]) ? list.reverse() : list).map((b) => ({ ring: rect(...b.x, ...b.z), y: b.y }));
}
