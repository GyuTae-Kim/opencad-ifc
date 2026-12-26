/**
 * 층 평면에 나가는 길을 그린다(96차, 순수 — DOM 없음): 이 층의 방마다 가장 먼 자리에서 나가는 데까지의 꺾은선과 거리. 앱은 「나가는 길 넣기」를 켰을 때만 부른다(dxf.ts). 길은 walkjobs.ts가 셈한 것이라 나가는 길의 표(walksheet.ts)와 같다.
 *
 * - 거리는 가장 먼 자리의 곁에, 되도록 어느 길에도 걸치지 않게 적는다. 벽과 가구의 선, 방의 글, 치수, 다른 번호에 겹치지 않는 가까운 빈자리다(joinerymarks.ts seater). 자리가 없으면 줄이고, 그래도 없으면 길만 그리고 센다
 * - 나가는 데마다 테두리를 두른 이름(「나감 1」 — 99차)을 곁에 적는다. 표의 것과 같다. 자리가 없으면 적지 않고 센다
 * - 넣은 한계를 넘은 방의 거리에는 「!」를 붙인다
 * - 선은 방의 글과 치수와 번호의 자리를 비우고 굵게 그린다. 화살촉은 나가는 데에 가장 가까운, 글에 가리지 않은 끝에 둔다. 여러 방의 길이 한 복도에서 겹치는 것은 그대로 둔다
 */
import type { ExpressId } from '../contracts';
import { inBox } from './climbmarks';
import { cleared, spotsOf } from './clouds';
import { seater, type MarkCounts } from './joinerymarks';
import type { CutOptions, Paced, PlanCut, PlanLine } from './plancut';
import type { Lettering } from './roomtext';
import { boxOf, Shelf, type Box } from './shelf';
import { intoFrame, type Frame } from './turnedcut';
import type { WalkRoom } from './walkjobs';
import type { P2 } from './walkmath';

/** 길이 있는 방들과, 적을 거리의 글 */
export interface WayMarkSource {
  rooms: readonly WalkRoom[];
  text: (r: WalkRoom) => string;
  /** 층마다의 나가는 데와 이름, 길이 거기로 드는 쪽(라디안) */
  gates?: readonly { rooms: readonly WalkRoom[]; id: ExpressId; at: P2; name: string; from: number }[];
}
/** 거리를 적을 자리: 가장 먼 자리에서 떨어진 거리(글자 크기의 배)와 쪽 */
const RINGS = [3, 4, 5.2, 6.6, 8.4, 11];
const bare = (x: number, y: number, wide: number, high: number): PlanLine => ((a, b) => ({ points: [x - a, y - b, x + a, y - b, x + a, y + b, x - a, y + b], closed: true }))(wide / 2 + high * 0.2, high * 0.7);

export function* wayMarks(plan: PlanCut, cut: CutOptions, F: Frame | undefined, { rooms, text, gates = [] }: WayMarkSource, own: (id: ExpressId) => boolean): Paced<(pen: Lettering, laid: Pick<PlanCut, 'rooms' | 'grids' | 'dims' | 'inner' | 'tags' | 'signs'>) => Paced<{ signs: NonNullable<PlanCut['signs']>; counts: MarkCounts }>> {
  const k = cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1;
  const shift = [cut.shift[0] ?? 0, cut.shift[1] ?? 0];
  const into = (p: P2): P2 => (F ? (intoFrame(F, [...p, 0]).slice(0, 2) as P2) : p);
  const mine = rooms.filter((r) => own(r.room.id));
  const list = mine.filter((r) => r.first).map((r) => ({ r, points: r.first!.points.map(into) }));
  const place = yield* seater(plan, cut, () => undefined, [], bare);
  return function* (pen, laid) {
    const { among, put } = place(pen, laid);
    const words = spotsOf(laid, k);
    const signs: NonNullable<PlanCut['signs']> = [];
    const back = (p: readonly number[]): number[] => p.map((v, i) => (v + shift[i % 2]!) / k);
    let tight = 0;
    const paths = new Shelf<Box>();
    const legs = ({ points }: (typeof list)[number]): Box[] => points.slice(1).map((q, i): Box => [...points[i]!, ...q]);
    for (const x of list) for (const s of legs(x)) paths.add(boxOf(s), s);
    for (const { r, points } of list) {
      yield;
      const { id } = r.room;
      const [[x, y], next] = [points[0]!, points[1] ?? points[0]!];
      const s = pen.size;
      const run = cleared([{ points: back(points.flat()), closed: false }], words, k);
      const h = 0.35;
      /** 토막의 끝에 둘 화살촉 */
      const tipOf = (p: readonly number[]): number[] => {
        const [ax, ay, bx, by] = p.slice(-4) as [number, number, number, number];
        const l = Math.hypot(bx - ax, by - ay) || 1;
        const [ux, uy] = [((bx - ax) / l) * 0.3 * s, ((by - ay) / l) * 0.3 * s];
        return [bx, by, bx - ux - uy * h, by - uy + ux * h, bx - ux + uy * h, by - uy - ux * h];
      };
      const tips = run.map((l) => tipOf(l.points.map((v, i) => v * k - shift[i % 2]!))).reverse();
      const tip = tips.find((p) => ((b) => !words.some((w) => w[0] < b[2] && w[2] > b[0] && w[1] < b[3] && w[3] > b[1]))(boxOf(p))) ?? tips[0] ?? tipOf(points.flat());
      const lines: PlanLine[] = [
        ...run,
        { points: back(Array.from({ length: 12 }, (_, i) => [x + 0.1 * s * Math.cos((i * Math.PI) / 6), y + 0.1 * s * Math.sin((i * Math.PI) / 6)]).flat()), closed: true },
        { points: back(tip), closed: true },
      ];
      const said = text(r);
      // 길이 나가는 쪽의 반대쪽부터
      const from = Math.atan2(y - next[1], x - next[0]);
      const spots = RINGS.flatMap((far) => [0, 1, -1, 2, -2, 3, -3, 4].map((n): P2 => [x + far * 0.2 * s * Math.cos(from + (n * Math.PI) / 4), y + far * 0.2 * s * Math.sin(from + (n * Math.PI) / 4)]));
      // 어느 길에도 걸치지 않는 자리, 없으면 제 길에만 걸치지 않는 자리
      const spot: Box = [x - 0.12 * s, y - 0.12 * s, x + 0.12 * s, y + 0.12 * s];
      const off = (box: Box): boolean => box[0] > spot[2] || box[2] < spot[0] || box[1] > spot[3] || box[3] < spot[1];
      const seat = among(said, spots, (box) => off(box) && !paths.some(box, (p) => inBox(p, box))) ?? among(said, spots, (box) => off(box) && !legs({ r, points }).some((p) => inBox(p, box)));
      if (!seat) tight++;
      signs.push({ id, layer: 'A-EGRS', bold: true, lines, texts: seat ? put({ id, mark: said, layer: 'A-EGRS' }, seat).texts : [] });
    }
    // 이 층의 방들이 쓰는 나가는 데의 이름
    let unnamed = 0;
    const turn = F ? ((a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]))(into([0, 0]), into([1, 0])) : 0;
    for (const g of gates) {
      if (!g.rooms.some((r) => own(r.room.id))) continue;
      const [x, y] = into(g.at);
      const s = pen.size;
      const spots = [2.6, ...RINGS].flatMap((far) => [0, 1, -1, 2, -2, 3, -3, 4].map((n): P2 => [x + far * 0.2 * s * Math.cos(g.from + turn + (n * Math.PI) / 4), y + far * 0.2 * s * Math.sin(g.from + turn + (n * Math.PI) / 4)]));
      const seat = among(g.name, spots, (box) => !paths.some(box, (p) => inBox(p, box))) ?? among(g.name, spots, () => true);
      if (seat) signs.push(put({ id: g.id, mark: g.name, layer: 'A-EGRS' }, seat));
      else unnamed++;
    }
    return { signs, counts: { said: list.length, tight, unseen: mine.length - list.length, ...(unnamed ? { unnamed } : {}) } };
  };
}
