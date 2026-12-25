/**
 * 로고 그림을 검은 데의 테두리로 바꾼다(95차 표제란, 순수 — DOM 없음). 그림을 읽는 것은 titlepanel.ts, 적는 것은 sheet.ts.
 *
 * - 결정(2026-12-26): 색과 회색을 버리고 검은 데와 흰 데로만 적는다. 도면은 색을 쓰지 않고(sheet.ts), 테두리로 적으면 PDF와 DXF에 같은 그림이 들어간다(DXF의 배치에는 그림 파일을 담을 수 없고 가리키기만 한다)
 * - 검은 데: 종이(흰색)보다 어두운 정도를 두 무리로 가르는 자리(오쓰의 방법 — 두 무리 사이의 퍼짐이 가장 큰 데)보다 어두운 데다. 투명한 데는 흰색이다
 * - 테두리는 점 네 개마다 어두운 정도가 그 자리와 같아지는 데를 이어 긋는다(마칭 스퀘어). 그래서 그림의 점보다 매끄럽다. 점 하나 반보다 작은 얼룩은 버린다
 * - 일의 양: 점의 수. 부르는 쪽이 그림을 SIZE 안으로 줄여 준다
 */
import { simplify } from './plancut';
import type { Logo } from './sheet';

/** 그림을 줄이는 크기(점) */
export const SIZE = [480, 160] as const;
/** 이보다 옅으면 종이와 가를 수 없는 그림이다(0 ~ 255) */
const FAINT = 24;
const SPECK = 1.5;
/** 네 귀(왼쪽 위 8 · 오른쪽 위 4 · 오른쪽 아래 2 · 왼쪽 아래 1) 가운데 어두운 것마다, 테두리가 들어오는 변과 나가는 변(위 0 · 오른쪽 1 · 아래 2 · 왼쪽 3). 어두운 데가 늘 같은 쪽이다 */
const WAYS: readonly (readonly (readonly [number, number])[])[] = [[], [[3, 2]], [[2, 1]], [[3, 1]], [[1, 0]], [[3, 2], [1, 0]], [[2, 0]], [[3, 0]], [[0, 3]], [[0, 2]], [[0, 3], [2, 1]], [[0, 1]], [[1, 3]], [[1, 2]], [[2, 3]], []];

/** 어두운 정도를 두 무리로 가르는 값: 두 무리의 평균의 가운데. 흐린 가장자리에서 테두리가 어느 쪽으로도 밀리지 않는다 */
function split(dark: Uint8Array): number {
  const count = new Float64Array(256);
  for (const v of dark) count[v]!++;
  let [n, sum] = [0, 0];
  const all = count.reduce((s, c, v) => s + c * v, 0);
  let [best, line] = [-1, 0];
  for (let v = 0; v < 255; v++) {
    n += count[v]!;
    sum += count[v]! * v;
    const m = dark.length - n;
    if (!n || !m) continue;
    const [low, high] = [sum / n, (all - sum) / m];
    const gap = n * m * (low - high) ** 2;
    if (gap > best) [best, line] = [gap, (low + high) / 2];
  }
  return line;
}

/** rgba는 점마다 네 값(0 ~ 255). 종이와 가를 만한 데가 없으면 null */
export function traceLogo(rgba: ArrayLike<number>, w: number, h: number): Logo | null {
  // 바깥에 흰 테를 한 줄 두른다: 그림의 끝까지 검어도 테두리가 닫힌다
  const [W, H] = [w + 2, h + 2];
  const dark = new Uint8Array(W * H);
  let most = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const v = Math.round((255 - (0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!)) * (rgba[i + 3]! / 255));
      dark[(y + 1) * W + x + 1] = v;
      most = Math.max(most, v);
    }
  if (most < FAINT) return null;
  const line = split(dark);
  const next = new Map<number, number>();
  const spot = new Map<number, [number, number]>();
  for (let y = 0; y + 1 < H; y++)
    for (let x = 0; x + 1 < W; x++) {
      const at = [y * W + x, y * W + x + 1, (y + 1) * W + x + 1, (y + 1) * W + x];
      const v = at.map((i) => dark[i]!);
      const kind = v.reduce((s, d, k) => s + (d > line ? 8 >> k : 0), 0);
      /** 변의 번호와 테두리가 지나는 점 */
      const side = (k: number): number => {
        const key = k === 0 ? at[0]! * 2 : k === 1 ? at[1]! * 2 + 1 : k === 2 ? at[3]! * 2 : at[0]! * 2 + 1;
        const [a, b] = k === 0 ? [v[0]!, v[1]!] : k === 1 ? [v[1]!, v[2]!] : k === 2 ? [v[3]!, v[2]!] : [v[0]!, v[3]!];
        const t = (line - a) / (b - a);
        // 점의 가운데가 (x + 0.5, y + 0.5)이고 두른 테만큼 뺀다
        spot.set(key, [x - 0.5 + (k === 0 || k === 2 ? t : k === 1 ? 1 : 0), y - 0.5 + (k === 1 || k === 3 ? t : k === 2 ? 1 : 0)]);
        return key;
      };
      for (const [a, b] of WAYS[kind]!) next.set(side(a), side(b));
    }
  const rings: number[][] = [];
  while (next.size) {
    const [first] = next.keys();
    const ring: [number, number][] = [];
    let k = first!;
    for (let to = next.get(k); to !== undefined; to = next.get(k)) {
      ring.push(spot.get(k)!);
      next.delete(k);
      k = to;
    }
    const area = ring.reduce((s, [x, y], i) => ((q) => s + x * q[1] - q[0] * y)(ring[(i + 1) % ring.length]!), 0) / 2;
    if (Math.abs(area) < SPECK) continue;
    const plain = simplify(ring, true, 0.08);
    if (plain) rings.push(plain.points.map((n) => Math.round(n * 100) / 100));
  }
  if (!rings.length) return null;
  // 그림의 빈 가장자리는 떼어 낸다
  const box = rings.flat().reduce((b, n, i) => ((b[i % 2] = Math.min(b[i % 2]!, n)), (b[2 + (i % 2)] = Math.max(b[2 + (i % 2)]!, n)), b), [Infinity, Infinity, -Infinity, -Infinity]);
  const tidy = (n: number): number => Math.round(n * 100) / 100;
  return { w: tidy(box[2]! - box[0]!), h: tidy(box[3]! - box[1]!), rings: rings.map((r) => r.map((n, i) => tidy(n - box[i % 2]!))) };
}
