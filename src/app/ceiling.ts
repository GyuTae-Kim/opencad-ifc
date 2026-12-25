/**
 * 층 평면에 절단 높이 위의 설비(78차, 순수 — DOM 없음): 천장의 덕트 · 배관 · 전등처럼 층 평면이 자르는 높이보다 위에 있는 설비 요소를 위에서 본 겉선으로. 앱은 「천장 설비 그리기」를 켰을 때만 부른다(dxf.ts drawCut).
 *
 * - 무엇이 설비인지는 클래스가 정한다: IfcDistributionElement와 그 아래(워커 plansymbols.ts). 이름이나 계통은 보지 않는다. 단열재(IfcCovering)와 행거처럼 다른 클래스로 적은 것은 넣지 않는다
 * - 어느 층의 것인지는 든 층이 정한다. 높이의 위쪽 끝은 없다. 자른 평면에 걸친 것(입상관에서 꺾여 천장으로 가는 덕트)은 평면 위의 부분만 본다
 * - 위에서 내려다본다. 위층 바닥판 · 보 · 벽은 가리지 않고 설비끼리만 가린다. 위의 것은 실선이고 그 밑을 지나는 것은 가려진 데가 파선이다. 덕트 밑의 전등이 말없이 사라지지 않는다
 *   (Autodesk Revit 도움말 「Specify Hidden Line Settings for Duct」를 읽음: 엇갈린 덕트와 관은 보는 쪽에서 먼 것의 선을 가려진 선의 꼴로 바꾼다)
 * - 가려진 선은 다른 설비에 가려진 것만이다: 제 몸에 가려진 선(덕트의 밑면)은 그리지 않는다. 요소를 혼자 본 겉선에서 함께 본 겉선을 뺀다
 * - 잘린 단면선과 겹치는 겉선(곧게 선 입상관)과, 먼저 그은 선과 꼭 겹치는 가려진 선은 두 번 긋지 않는다
 * - 일의 양: 함께 보는 한 번(beyond.ts), 요소마다 혼자 보는 한 번, 모서리마다 그 자리에 놓인 선의 수
 */
import { beyondSteps, Levels } from './beyond';
import { joinSegments, joinTol, type CutElement, type CutOptions, type PlanCut, type PlanLine } from './plancut';

type Ceiling = NonNullable<PlanCut['ceiling']>;

/** 같은 선으로 보는 거리와 그을 만한 가장 짧은 길이(m) */
const SAME = 1e-4;
const SHORT = 1e-3;

/** 선의 토막들(x0, y0, x1, y1 차례) */
const segsOf = (lines: readonly PlanLine[]): number[] =>
  lines.flatMap(({ points: p, closed }) => {
    const out: number[] = [];
    for (let i = 0; i + 3 < p.length; i += 2) out.push(p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!);
    if (closed) out.push(p[p.length - 2]!, p[p.length - 1]!, p[0]!, p[1]!);
    return out;
  });

/** 이미 그은 선들. box는 담을 것 모두의 범위(도면 좌표), k는 도면 단위의 m 배율 */
class Strokes {
  private readonly segs: number[] = [];
  private readonly at: Levels;
  constructor(
    private readonly box: readonly number[],
    private readonly k: number,
    count: number,
  ) {
    this.at = new Levels(0, 0, Math.max((box[2]! - box[0]!) * k, (box[3]! - box[1]!) * k, 1e-3), count);
  }
  /** 토막을 m로(격자의 칸과 허용 오차가 m다) */
  private metre(seg: readonly number[], i: number): [number, number, number, number] {
    return [0, 1, 2, 3].map((j) => (seg[i + j]! - this.box[j % 2]!) * this.k) as [number, number, number, number];
  }
  add(seg: readonly number[]): void {
    for (let i = 0; i + 3 < seg.length; i += 4) {
      const [x0, y0, x1, y1] = this.metre(seg, i);
      this.at.add(this.segs.length / 4, Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1));
      this.segs.push(x0, y0, x1, y1);
    }
  }
  /** 토막들에서 이미 그은 선과 겹치지 않는 데만 */
  rest(seg: readonly number[]): number[] {
    const out: number[] = [];
    for (let i = 0; i + 3 < seg.length; i += 4) {
      const [x0, y0, x1, y1] = this.metre(seg, i);
      const [dx, dy] = [x1 - x0, y1 - y0];
      const len = Math.hypot(dx, dy);
      if (!(len > SAME)) continue;
      const lists: (readonly number[])[] = [];
      this.at.along(x0, y0, x1, y1, lists);
      const cover: [number, number][] = [];
      for (const n of new Set(lists.flat())) {
        const [a0, b0, a1, b1] = [0, 1, 2, 3].map((j) => this.segs[n * 4 + j]!) as [number, number, number, number];
        const [ou, ov] = [a1 - a0, b1 - b0];
        const ol = Math.hypot(ou, ov);
        // 짧은 쪽의 두 끝이 긴 쪽의 직선에 놓였는지
        const off = ol > len ? Math.max(Math.abs(ou * (y0 - b0) - ov * (x0 - a0)), Math.abs(ou * (y1 - b0) - ov * (x1 - a0))) / ol : Math.max(Math.abs(dx * (b0 - y0) - dy * (a0 - x0)), Math.abs(dx * (b1 - y0) - dy * (a1 - x0))) / len;
        if (off > SAME) continue;
        const [s, t] = [[a0, b0], [a1, b1]].map(([x, y]) => ((x! - x0) * dx + (y! - y0) * dy) / (len * len)) as [number, number];
        cover.push([Math.min(s, t) - SAME / len, Math.max(s, t) + SAME / len]);
      }
      cover.sort((x, y) => x[0] - y[0]);
      const at = (t: number, j: number): number => (t === 0 ? seg[i + j]! : t === 1 ? seg[i + 2 + j]! : seg[i + j]! + (seg[i + 2 + j]! - seg[i + j]!) * t);
      let from = 0;
      const put = (to: number): void => void ((to - from) * len > SHORT && out.push(at(from, 0), at(from, 1), at(to, 0), at(to, 1)));
      for (const [s, t] of cover) {
        if (s > from) put(Math.min(s, 1));
        from = Math.max(from, t);
        if (from >= 1) break;
      }
      if (from < 1) put(1);
    }
    return out;
  }
}

/** elements(층 평면에 그리는 설비 요소들 — 도면을 돌렸으면 틀로 옮긴 것)에서 절단 평면 위의 겉선. drawn은 단면선. same은 겉선이 다른 설비와 꼭 겹쳐 따로 보이지 않는 요소의 수 */
export function* ceilingSteps(elements: readonly CutElement[], cut: CutOptions, drawn: PlanCut['elements']): Generator<undefined, { ceiling: Ceiling; same: number }, undefined> {
  const list = elements.filter((e) => !e.empty && e.bbox && e.bbox[5]! > cut.z + SAME);
  if (!list.length) return { ceiling: [], same: 0 };
  const k = cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1;
  const top = list.reduce((m, e) => Math.max(m, e.bbox![5]!), cut.z);
  // 맨 위의 것보다 1 m 위에서 절단 평면까지 내려다본다
  const view: CutOptions = { ...cut, z: top + 1, side: 1, depth: top + 1 - cut.z, grids: undefined };
  const seen = new Map((yield* beyondSteps(list, view)).beyond.map((e) => [e.id, segsOf(e.lines)]));
  const alone = new Map<number, number[]>();
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  const grow = (seg: readonly number[]): void => seg.forEach((v, i) => ((box[i % 2] = Math.min(box[i % 2]!, v)), (box[2 + (i % 2)] = Math.max(box[2 + (i % 2)]!, v))));
  let count = 0;
  for (const e of list) {
    const own = segsOf((yield* beyondSteps([e], view)).beyond[0]?.lines ?? []);
    alone.set(e.id, own);
    grow(own);
    count += own.length / 4;
    yield;
  }
  if (!count) return { ceiling: [], same: 0 };
  const ids = new Set(list.map((e) => e.id));
  const cuts = new Map(drawn.filter((e) => ids.has(e.id)).map((e) => [e.id, segsOf(e.lines)]));
  for (const seg of cuts.values()) grow(seg);
  const [sliced, all] = [new Strokes(box, k, count), new Strokes(box, k, count)];
  for (const seg of cuts.values()) sliced.add(seg), all.add(seg);
  for (const seg of seen.values()) all.add(seg);
  const joined = (seg: readonly number[]): PlanLine[] => joinSegments(seg, joinTol(seg));
  const ceiling: Ceiling = [];
  let same = 0;
  for (const e of list) {
    yield;
    const lines = joined(sliced.rest(seen.get(e.id) ?? []));
    const hid = all.rest(alone.get(e.id)!);
    all.add(hid);
    const under = joined(hid);
    if (lines.length || under.length) ceiling.push({ id: e.id, layer: e.layer, lines, under });
    else if (!cuts.has(e.id)) same++;
  }
  return { ceiling, same };
}
