/**
 * 붐의 길을 옆에서 본 그림과 모형에 얹을 선(128차, 순수 — DOM 없음): 붐이 이미 선 것에 가장 가까이 지나는 각에서 건물을 세로로 자르고, 그때의 붐과 줄과 매단 부재와 모자란 여유를 놓는다. 길은 liftpath.ts, 무엇이 섰는지는 liftstage.ts, 표는 liftsheet.ts.
 *
 * - 그림의 가로는 도는 가운데에서의 거리, 세로는 크레인이 놓인 데에서의 높이다. 자른 것은 그때 이미 선 것만이다
 * - 매단 부재는 어느 쪽으로 돌아 있을지 모르므로 가장 넓은 폭의 네모로, 넘어갈 때의 높이에 그린다
 */
import type { ExpressId } from '../contracts';
import { DIM } from './chains';
import { plain } from './checkbook';
import type { KindCell } from './kindcell';
import type { LiftPost, LiftTry, LiftYard, V3 } from './liftgauge';
import type { LiftPiece } from './liftjobs';
import { halfOf, type Path } from './liftpath';
import type { SwingDesk } from './liftstage';
import { sliceAt } from './liftswing';
import { clipSegments, type PlanCut } from './plancut';
import { PlanTags } from './plantags';
import type { Lettering } from './roomtext';
import type { Box } from './shelf';

type P2 = readonly [number, number];
type Sign = NonNullable<PlanCut['signs']>[number];

export interface SideAsk {
  id: ExpressId;
  layer: string;
  desk: SwingDesk;
  piece: LiftPiece;
  post: LiftPost;
  chart: string;
  path: Path & { boom: { th: number; r: number } };
  /** 그림에 적을 글: 가장 가까운 것 · 여유 · 반경 · 매단 것 */
  words: { who: string; gap: string; /** 자른 면의 밖이면 여유의 뒤에 */ aside: string; radius: string; piece: string };
}
/** 옆에서 본 그림 */
export function sideArt({ id, layer, desk, piece, post, chart, path, words }: SideAsk, pen: Lettering): KindCell['art'] {
  const t = DIM * pen.size;
  const size = desk.booms.get(plain(chart))!;
  const ends = desk.ends(post, chart, path.boom)!;
  const { th, r } = path.boom;
  const along = ([x, y, z]: V3): P2 => [(x - post.at[0]) * Math.cos(th) + (y - post.at[1]) * Math.sin(th), z - post.z];
  const [foot, tip] = ends.map(along) as [P2, P2];
  const { girth } = desk.hold(piece);
  const tall = piece.top - piece.low;
  const load = path.high ? ([r - girth.wide, path.high.z - post.z, r + girth.wide, path.high.z - post.z + tall] as const) : null;
  const spot = path.spot ? along(path.spot) : null;
  // 도는 각의 밖에 있는 것은 자른 면에 없다: 붐에서 옆으로 떨어진 것이라고 적고 붐까지의 선을 긋지 않는다
  const side = path.spot ? Math.abs((path.spot[1] - post.at[1]) * Math.cos(th) - (path.spot[0] - post.at[0]) * Math.sin(th)) > 0.05 : false;
  const cuts = sliceAt(desk.standing(piece), post.at, th).map((v, i) => (i % 2 ? v - post.z : v));
  const ground = cuts.reduce((m, v, i) => (i % 2 ? Math.min(m, v) : m), 0);
  const near: Box = [Math.min(foot[0], 0) - 1.5, Math.max(ground, -6) - 0.5, Math.max(tip[0], foot[0], load?.[2] ?? 0, r) + 2, Math.max(tip[1], foot[1], load?.[3] ?? 0) + 1.5];
  // 가장 가까운 것이 붐에서 멀면 그것까지 담는다(133차 — 가위표와 붐까지의 선이 칸 밖으로 나갔다)
  const box: Box = spot ? [Math.min(near[0], spot[0] - 1), Math.min(near[1], spot[1] - 1), Math.max(near[2], spot[0] + 1), Math.max(near[3], spot[1] + 1)] : near;
  const pad = 3 * t;
  const [wide, high] = [box[2] - box[0] + 2 * pad, box[3] - box[1] + 2 * pad];
  return {
    wide, high, below: 0, over: 0,
    draw: (sheet, x, base, room): void => {
      const [dx, dy] = [x + (room - wide) / 2 + pad - box[0], base + pad - box[1]];
      const at = ([p, q]: P2): P2 => [p + dx, q + dy];
      const thin: Sign = { id, layer, lines: [], texts: [] };
      const bold: Sign = { id, layer, lines: [], texts: [], bold: true };
      const built: Sign = { id, layer: 'IfcBuildingElementProxy', lines: [], texts: [] };
      const line = (to: Sign, a: P2, b: P2): void => void to.lines.push({ points: [...at(a), ...at(b)], closed: false });
      const inside = clipSegments(cuts, box);
      for (let i = 0; i + 3 < inside.length; i += 4) if (Math.hypot(inside[i + 2]! - inside[i]!, inside[i + 3]! - inside[i + 1]!) > 1e-3) line(built, [inside[i]!, inside[i + 1]!], [inside[i + 2]!, inside[i + 3]!]);
      const ring = (c: P2, k: number): void => void thin.lines.push({ points: Array.from({ length: 16 }, (_, i) => [at(c)[0] + k * Math.cos((i * Math.PI) / 8), at(c)[1] + k * Math.sin((i * Math.PI) / 8)]).flat(), closed: true });
      // 바닥과 도는 가운데, 붐의 두 겉
      line(thin, [box[0], 0], [Math.max(3, foot[0] + 2), 0]);
      line(thin, [0, 0], [0, foot[1]]);
      const long = Math.hypot(tip[0] - foot[0], tip[1] - foot[1]) || 1;
      const n: P2 = [((foot[1] - tip[1]) / long) * halfOf(size), ((tip[0] - foot[0]) / long) * halfOf(size)];
      bold.lines.push({ points: ([[foot, 1], [tip, 1], [tip, -1], [foot, -1]] as const).flatMap(([p, k]) => [...at([p[0] + k * n[0], p[1] + k * n[1]])]), closed: true });
      ring(foot, 0.3 * t);
      const frame: Box = [x + (room - wide) / 2, base, x + (room + wide) / 2, base + high];
      const tags = new PlanTags(thin, frame, pen, t);
      for (let k = 0; k <= 8; k++) ((p) => tags.block([p[0] - 0.5 * t, p[1] - 0.5 * t, p[0] + 0.5 * t, p[1] + 0.5 * t]))(at([foot[0] + ((tip[0] - foot[0]) * k) / 8, foot[1] + ((tip[1] - foot[1]) * k) / 8]));
      const around = (p: P2): P2[] => [[0, 1.6], [0, -1.6], [0, 3.2], [0, -3.2]].map(([a, b]): P2 => [p[0] + a! * t, p[1] + b! * t]);
      const beside = (text: string, p: P2): P2[] => ((w) => [[w, 0], [0 - w, 0], [w, 1.6 * t], [0 - w, 1.6 * t], [w, -1.6 * t], [0 - w, -1.6 * t], [w, 3.2 * t], [0 - w, 3.2 * t]].map(([a, b]): P2 => [p[0] + a!, p[1] + b!]))((pen.wide(text) * t) / 2 + t);
      const say = (text: string, p: P2, spots: readonly P2[]): void => void (text && tags.put(text, p, spots, true));
      const hang: P2 = [r, size.flat ? size.foot : tip[1]];
      if (load) {
        line(thin, hang, [r, load[3]]);
        bold.lines.push({ points: [...at([load[0], load[1]]), ...at([load[2], load[1]]), ...at([load[2], load[3]]), ...at([load[0], load[3]])], closed: true });
      }
      if (spot) {
        // 가장 가까운 데의 가위표와, 붐의 선까지
        const k = Math.min(1, Math.max(0, ((spot[0] - foot[0]) * (tip[0] - foot[0]) + (spot[1] - foot[1]) * (tip[1] - foot[1])) / long ** 2));
        const s = 0.5 * t;
        const c = at(spot);
        for (const w of [1, -1]) bold.lines.push({ points: [c[0] - s, c[1] - s * w, c[0] + s, c[1] + s * w], closed: false });
        if (!side) line(thin, spot, [foot[0] + (tip[0] - foot[0]) * k, foot[1] + (tip[1] - foot[1]) * k]);
        const gap = side ? `${words.gap} ${words.aside}` : words.gap;
        say(words.who, c, beside(words.who, c));
        say(gap, c, [...beside(gap, c), ...around(c)]);
      }
      say(words.radius, at([r / 2, 0]), around(at([r / 2, 0])).reverse());
      if (load) ((p) => say(words.piece, p, [...around(p), ...beside(words.piece, p)]))(at([r, load[1]]));
      sheet.signs!.push(built, thin, bold);
    },
  };
}

/** 모형에 얹을 선(두 점씩): 들어 올릴 때와 놓을 때와 가장 가까이 지날 때의 붐, 붐의 끝이 지나는 호, 줄, 가장 가까운 데의 가위표 */
export function pathLines(desk: SwingDesk, piece: LiftPiece, post: LiftPost, { chart, look }: LiftTry, yard: LiftYard | undefined): V3[] {
  const out: V3[] = [];
  const line = (a: V3, b: V3): void => void out.push(a, b);
  if (!look) return out;
  const { path } = look;
  const aim = (x: number, y: number): { th: number; r: number } => ({ th: Math.atan2(y - post.at[1], x - post.at[0]), r: Math.hypot(x - post.at[0], y - post.at[1]) });
  const put = aim(piece.cg[0], piece.cg[1]);
  const pick = yard && path.way ? aim((yard.box[0] + yard.box[2]) / 2, (yard.box[1] + yard.box[3]) / 2) : null;
  const z = path.high?.z ?? piece.top + 2;
  const hook = ({ th, r }: { th: number; r: number }, to: number): V3 => [post.at[0] + Math.cos(th) * r, post.at[1] + Math.sin(th) * r, to];
  for (const at of [pick, put, path.boom]) {
    const ends = at && desk.ends(post, chart, at);
    if (!ends) continue;
    line(...ends);
    line([ends[1][0], ends[1][1], desk.booms.get(plain(chart))!.flat ? post.z + desk.booms.get(plain(chart))!.foot : ends[1][2]], hook(at, z));
  }
  if (pick) {
    const way = path.way as 1 | -1;
    const turn = ((((put.th - pick.th) * way) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const n = Math.max(1, Math.ceil(turn / (Math.PI / 36)));
    const at = (k: number): V3 => hook({ th: pick.th + (way * turn * k) / n, r: path.at }, z);
    line(hook(pick, post.z), hook(pick, z));
    line(hook(pick, z), at(0));
    for (let k = 1; k <= n; k++) line(at(k - 1), at(k));
    line(at(n), hook(put, z));
  }
  line(hook(put, z), [...piece.cg]);
  if (path.spot) {
    const [x, y, h] = path.spot;
    for (const [a, b, c] of [[0.4, 0.4, 0.4], [-0.4, 0.4, 0.4], [0.4, -0.4, 0.4], [-0.4, -0.4, 0.4]] as const) line([x - a, y - b, h - c], [x + a, y + b, h + c]);
  }
  return out;
}
