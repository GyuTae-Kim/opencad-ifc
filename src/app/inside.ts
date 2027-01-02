/** 점이 입체의 속인지, 그 점의 위아래에 무엇이 있는지(121차 — 136차에 surround.ts에서 옮김: 워커가 그 둘레의 것을 다 받지 않게, 순수) */
/** 점 (x, y)의 위아래로 그은 줄이 삼각형들과 만나는 높이들(낮은 것부터, 1 µm 안의 것은 하나로) */
export function plumb(P: Float64Array, x: number, y: number): number[] {
  const out: number[] = [];
  for (let o = 0; o + 8 < P.length; o += 9) {
    const [ax, ay, bx, by, cx, cy] = [P[o]!, P[o + 1]!, P[o + 3]!, P[o + 4]!, P[o + 6]!, P[o + 7]!];
    if ((ax < x && bx < x && cx < x) || (ax > x && bx > x && cx > x) || (ay < y && by < y && cy < y) || (ay > y && by > y && cy > y)) continue;
    const [u, v, w] = [(bx - x) * (cy - y) - (by - y) * (cx - x), (cx - x) * (ay - y) - (cy - y) * (ax - x), (ax - x) * (by - y) - (ay - y) * (bx - x)];
    const s = u + v + w;
    if (Math.abs(s) < 1e-12 || !((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0))) continue;
    out.push((P[o + 2]! * u + P[o + 5]! * v + P[o + 8]! * w) / s);
  }
  out.sort((a, b) => a - b);
  return out.filter((z, i) => !i || z - out[i - 1]! > 1e-6);
}
/** 점이 닫힌 입체의 속인지: 위로 그은 줄에서 위를 보는 면과 아래를 보는 면을 센다. 겹친 입체들의 속도 속이고, 그 줄에서 닫히지 않은 그물은 속이 없다 */
export function insideAt(P: Float64Array, x: number, y: number, z: number): boolean {
  let [all, above] = [0, 0];
  for (let o = 0; o + 8 < P.length; o += 9) {
    const [ax, ay, bx, by, cx, cy] = [P[o]!, P[o + 1]!, P[o + 3]!, P[o + 4]!, P[o + 6]!, P[o + 7]!];
    if ((ax < x && bx < x && cx < x) || (ax > x && bx > x && cx > x) || (ay < y && by < y && cy < y) || (ay > y && by > y && cy > y)) continue;
    const [u, v, w] = [(bx - x) * (cy - y) - (by - y) * (cx - x), (cx - x) * (ay - y) - (cy - y) * (ax - x), (ax - x) * (by - y) - (ay - y) * (bx - x)];
    const s = u + v + w;
    if (Math.abs(s) < 1e-12 || !((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0))) continue;
    all += Math.sign(s);
    if ((P[o + 2]! * u + P[o + 5]! * v + P[o + 8]! * w) / s > z) above += Math.sign(s);
  }
  return !all && above !== 0;
}
