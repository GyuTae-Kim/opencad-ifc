/**
 * 크레인 여러 대로 나눈 것의 표와 그림과 글(129차, 순수 — DOM 없음): 크레인마다의 자리와 맡은 것, 함께 서 있는 두 대가 서로 닿을 수 있는지, 부재마다 어느 크레인이 드는지, 어느 자리에서도 들지 못하는 까닭, 층마다의 평면. 나누는 셈은 liftcrew.ts, 모으는 것은 liftjobs.ts, 나머지 표는 liftsheet.ts.
 *
 * - 평면에서는 크레인마다 번호를 하나씩 주고 부재의 무게 중심에 그 번호를 적는다: 색이 없어도 읽힌다. ×는 들 크레인이 없는 것, ?는 무게를 모르는 것
 * - 몇 대보다 적게는 안 된다는 말은 적어도 드는 수가 고른 수와 같을 때만 한다
 */
import type { ExpressId } from '../contracts';
import { DIM } from './chains';
import { fmtCount, fmtNum } from './format';
import type { KindCell } from './kindcell';
import type { LiftTry, V3 } from './liftgauge';
import type { LiftCrew, LiftMissed, LiftPiece, LiftsFound } from './liftjobs';
import type { SweepPair } from './liftcrew';
import type { PairState } from './liftmeet';
import type { Seated } from './liftplace';
import { loopsIn, type Segs } from './planarea';
import { clipSegments, type PlanCut } from './plancut';
import { clipped, PlanTags } from './plantags';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { type Box, boxOf, Shelf } from './shelf';
import type { Table } from './thermsheet';

type P2 = readonly [number, number];
/** 수를 적는 법과 이름들(liftsheet.ts LiftBoard) */
export interface CrewPen {
  long(v: number | undefined): string;
  heavy(kg: number | undefined): string;
  unit: { long: string; heavy: string };
  shift: readonly [number, number, number];
  name(p: LiftPiece): string;
  load(p: LiftPiece): number;
  seat(s: Seated | undefined): string;
  /** 길이 막힌 까닭 */
  stuck(t: LiftTry): string;
}
/** 들지 못하는 까닭 */
export function missText({ why, need, have, seat, try: t }: LiftMissed, pen: CrewPen): string {
  const u = uiText;
  const { long, heavy } = pen.unit;
  if (why === 'kg') return `${u('쓸 수 있는 정격을 넘음')} · ${pen.heavy(need)} ${heavy} > ${pen.heavy(have)} ${heavy}`;
  if (why === 'high') return `${u('모자란 후크의 높이')} ${pen.long(need! - have!)} ${long}`;
  if (why === 'reach') return `${u('놓을 수 있는 데에 반경이 맞는 자리가 없음')}${need === undefined ? '' : ` · ${u('모자란 반경')} ${pen.long(need)} ${long}`}`;
  if (why === 'seat') return `${u('반경이 맞는 자리에 크레인을 놓을 수 없음')} · ${pen.seat({ why: seat ?? 'out' })}`;
  return [u('붐의 길이 막힘'), t ? pen.stuck(t) : ''].filter(Boolean).join(' · ');
}
const numbers = (l: readonly string[]): string => l.slice(0, 12).join(', ') + (l.length > 12 ? ` +${fmtCount(l.length - 12)}` : '');
/** 셈한 뒤에 할 말들 */
export function crewTell(crew: LiftCrew): string[] {
  const { mates, missed, total, least, apart, pairs } = crew;
  const n = fmtCount;
  if (!mates.length) return ['놓을 수 있는 데에서 들 수 있는 것이 없어 나누지 못했습니다.'];
  const [near, flip] = [pairsIn(pairs, 'touch'), pairsIn(pairs, 'turn')];
  return [
    missed.length ? `크레인 ${n(mates.length)}대로 나누면 들 것 ${n(total)}개 가운데 ${n(total - missed.length)}개를 듭니다. 나머지를 들 자리는 찾지 못했습니다.` : `크레인 ${n(mates.length)}대로 나누면 들 것 ${n(total)}개를 모두 듭니다.`,
    least >= mates.length ? (mates.length > 1 ? `이 크레인들로는 ${n(mates.length)}대보다 적게 되지 않습니다.` : '') : least > 1 ? `적어도 ${n(least)}대는 있어야 합니다. 그 사이의 수로 되는 자리는 찾지 못했지만 없다는 뜻은 아닙니다.` : '한 대로 이만큼 드는 자리는 찾지 못했지만 없다는 뜻은 아닙니다.',
    least > 1 ? `${uiText('어느 둘도 한 자리에서 함께 들 수 없는 것:')} ${numbers(apart.map((p) => p.no))}` : '',
    ((k) => (k ? `먼저 놓은 크레인과 자리가 겹쳐 남은 것이 ${n(k)}개 있습니다. 차례로 쓰면 들 수 있습니다.` : ''))(missed.filter((m) => m.why === 'seat' && m.seat === 'crane').length),
    near ? `함께 서 있으면 붐이 서로 닿을 수 있는 두 대가 ${n(near)}쌍 있습니다.` : '',
    flip ? TURN(flip) : '',
  ].filter(Boolean);
}
/** 표의 앞에 적을 것 */
export function crewNotes({ crew, set, cranes, pairs }: LiftsFound, pen: CrewPen): string[] {
  const u = uiText;
  const many = cranes.filter((c) => c.post.charts.length).length > 1;
  const turns = '크레인을 차례로 쓰는 것으로 보아 서로 겹치는지와 닿는지는 보지 않았습니다.';
  const close = '함께 서 있는 크레인끼리는 차지하는 크기와 뒤로 도는 데가 겹치는지를 보고, 붐과 매단 것은 맡은 것을 드는 동안의 반경으로 견주었습니다. 붐의 치수와 이미 선 것과 들어 올리는 데를 넣으면 높이와 도는 쪽까지 봅니다. 닿을 수 있다고 한 두 대는 함께 돌리지 않아야 합니다.';
  const turned = '닿지 않는다고 한 것은 표에 적힌 쪽으로 돌고, 온 길로 되돌아오고, 다음 것을 집으러 갈 때는 좁은 쪽으로 돌 때입니다. 수평 붐은 쉬고 있어도 한 바퀴를 도는 것으로 보았습니다.';
  const above = '꼭대기 높이를 넣지 않은 크레인은 붐 위로 솟은 머리와 붐을 매단 줄을 보지 않았습니다. 그 크레인의 위로 다른 크레인이 지나가면 머리와 줄의 높이만큼 더 떨어져 있어야 합니다.';
  const post = '꼭대기 높이를 넣지 않은 크레인은 기둥과 차체가 끝없이 높은 것으로 보아, 차지하는 크기의 안(넣지 않았으면 도는 가운데)에 다른 크레인의 붐이나 매단 것이 위로든 밑으로든 이르면 닿을 수 있는 것으로 보았습니다. 꼭대기 높이를 넣으면 그 높이까지만 봅니다.';
  const tops = '꼭대기 높이를 넣은 크레인은 기둥과 차체를 그 높이까지로 보고, 붐을 매단 줄은 꼭대기에서 붐의 끝까지 곧게 이은 것으로 보아 그 줄과 붐의 사이는 지나지 못하는 것으로 했습니다. 꼭대기 높이가 붐의 밑 점보다 낮으면 붐의 밑 점까지로 보았습니다.';
  const all = [...(pairs ?? []), ...(crew?.pairs ?? [])];
  const split = all.some((p) => p.state === 'path' || p.state === 'turn' || p.state === 'high');
  const headless = all.some((p) => p.headless);
  return [
    ...(crew ? [
      `${u('크레인 나누기는 놓을 수 있는 데를 나눠 보며 고른 것이고, 고른 자리에 놓고 처음부터 다시 재었습니다. 같은 크레인을 몇 대든 쓸 수 있는 것으로 보았고, 가장 적은 수라고는 할 수 없습니다. 나눈 칸:')} ${pen.long(crew.step)} ${pen.unit.long}`,
      u('한 부재를 두 대로 함께 드는 것은 보지 않았습니다.'),
      ...(crew.looked ? [] : [u('나눈 크레인의 붐이 이미 선 것에 닿는지는 보지 않았습니다.')]),
    ] : []),
    ...(crew || many ? [u(set.stand === 'turns' ? turns : crew || set.stand === 'together' ? close : '넣은 크레인끼리 차지하는 데가 겹치는지와 붐이 서로 닿는지는 보지 않았습니다.')] : []),
    ...(split ? [u(turned)] : []),
    ...(split && headless ? [u(above)] : []),
    ...(headless && (split || all.some((p) => p.rest)) ? [u(post)] : []),
    ...(all.some((p) => p.state && p.state !== 'far') && (set.bodies ?? []).some((b) => b.top !== undefined) ? [u(tops)] : []),
    ...(crew && many && !set.stand ? [u('넣은 크레인끼리 차지하는 데가 겹치는지와 붐이 서로 닿는지는 보지 않았습니다.')] : []),
  ];
}
/** 두 대의 붐과 매단 것이 닿는지(132차 — liftmeet.ts) */
export const PAIR_WORDS: Readonly<Record<PairState, string>> = { far: '멀어서 닿지 않음', high: '높이가 달라 닿지 않음', path: '적힌 쪽으로 돌면 닿지 않음', turn: '도는 쪽을 바꾸면 닿지 않음', touch: '서로 닿을 수 있음' };
/** 닿지 않는다고 한 쌍에서 보지 않은 것 */
function unseenIn({ state, over, bare, headless }: SweepPair): string {
  const is = state ?? (over > 0 ? 'touch' : 'far');
  if (is === 'touch') return '';
  return [
    ...(bare?.body ? [`${uiText('기둥과 차체의 굵기(가운데만 봄):')} ${bare.body.join(', ')}`] : []), ...(bare?.tail ? [`${uiText('뒤로 도는 데:')} ${bare.tail.join(', ')}`] : []),
    ...(is === 'far' || !headless ? [] : [`${uiText('붐 위의 머리와 줄:')} ${headless.join(', ')}`]),
  ].join(' · ');
}
/** 그런 쌍의 수 */
export const pairsIn = (pairs: readonly SweepPair[] | null | undefined, state: PairState): number => pairs?.filter((p) => p.state === state).length ?? 0;
export const TURN = (n: number): string => `도는 쪽을 바꾸면 붐이 서로 닿지 않는 두 대가 ${fmtCount(n)}쌍 있습니다. 바꿀 것을 표에 적었습니다.`;
/** 함께 서 있는 두 대의 표 */
export function pairTable(pairs: readonly SweepPair[], mark: string, pen: CrewPen): Table[] {
  const u = uiText;
  const m = ` (${pen.unit.long})`;
  return pairs.length ? [{
    mark, count: u(`모두 ${fmtCount(pairs.length)}쌍`),
    heads: [u('크레인'), u('다른 크레인'), u('사이의 거리') + m, u('반경의 합이 넘는 만큼') + m, u('답'), u('보지 않은 것'), u('닿을 수 있는 동안 드는 것'), u('반대쪽으로 돌릴 것')],
    rows: [...pairs].sort((a, b) => b.over - a.over).map((p) => [p.one, p.two, pen.long(p.far), p.over > 0 ? pen.long(p.over) : '', `${u(PAIR_WORDS[p.state ?? (p.over > 0 ? 'touch' : 'far')])}${p.rest ? ` · ${u('쉬고 있을 때도')}` : ''}`, unseenIn(p), p.ones.length || p.twos.length ? [[p.one, p.ones], [p.two, p.twos]].flatMap(([c, l]) => (l!.length ? [`${c as string}: ${numbers(l as string[])}`] : [])).join(' · ') : '', [...new Set((p.flips ?? []).map((f) => f.crane))].map((c) => `${c}: ${numbers(p.flips!.flatMap((f) => (f.crane === c ? [f.no] : [])))}`).join(' · ')]),
  }] : [];
}
export function crewTables({ crew, set }: LiftsFound, pen: CrewPen): Table[] {
  if (!crew) return [];
  const u = uiText;
  const [m, t] = [` (${pen.unit.long})`, ` (${pen.unit.heavy})`];
  const { mates, missed, least, pairs } = crew;
  const most = (l: readonly number[]): number | undefined => (l.length ? l.reduce((a, b) => Math.max(a, b)) : undefined);
  const far = (x: LiftTry): number => Math.max(x.put, x.pick ?? 0);
  const all = mates.flatMap((mate) => mate.own.map((o) => ({ mate, ...o })));
  const rank = (p: LiftPiece): number => Number(p.no.slice(1));
  return [
    ...(mates.length ? [{
      mark: u('크레인 나누기'), count: u(`크레인 ${fmtCount(mates.length)}대 · 적어도 ${fmtCount(least)}대`),
      heads: [u('크레인'), u('쓴 크레인'), u('놓을 데'), 'X' + m, 'Y' + m, u('놓인 높이') + m, u('긴 쪽의 각 (°)'), u('맡은 것'), u('이 크레인만 들 수 있는 것'), u('맡은 것 가운데 가장 무거운 것') + t, u('맡은 것 가운데 가장 먼 반경') + m, u('가장 많이 쓴 몫 (%)'), u('맡은 것의 번호')],
      rows: mates.map((c, i) => [`${i + 1}. ${c.name}`, c.crane, c.zone.name, pen.long(c.post.at[0] + pen.shift[0]), pen.long(c.post.at[1] + pen.shift[1]), pen.long(c.post.z + pen.shift[2]), c.angle === undefined ? '' : fmtNum(Number(((c.angle * 180) / Math.PI).toFixed(1))), fmtCount(c.own.length), fmtCount(c.only), pen.heavy(most(c.own.map((o) => pen.load(o.piece)))), pen.long(most(c.own.map((o) => far(o.try)))), ((v) => (v === undefined ? '' : fmtNum(Number((v * 100).toFixed(1)))))(most(c.own.flatMap((o) => (o.try.share === undefined ? [] : [o.try.share])))), c.own.map((o) => o.piece.no).join(', ')]),
    }] : []),
    ...pairTable(pairs ?? [], u('나눈 크레인끼리'), pen),
    ...(missed.length ? [{
      mark: u('들 크레인이 없는 것'), count: u(`모두 ${fmtCount(missed.length)}개`),
      heads: [u('번호'), u('층'), u('이름'), u('매다는 것까지') + t, u('까닭')],
      rows: missed.map((x) => [x.piece.no, x.piece.floor?.name ?? '', pen.name(x.piece), pen.heavy(pen.load(x.piece)), missText(x, pen)]),
    }] : []),
    ...(all.length ? [{
      mark: u('부재마다 들 크레인'), count: u(`모두 ${fmtCount(all.length)}개`),
      heads: [u('번호'), u('층'), u('이름'), u('매다는 것까지') + t, u('크레인'), u('정격 표'), u('들어 올리는 데'), u('들어 올리는 데의 반경') + m, u('내려놓는 데의 반경') + m, u('정격') + t, u('쓴 몫 (%)'), u('붐의 가장 좁은 여유') + m],
      rows: all.sort((a, b) => rank(a.piece) - rank(b.piece)).map(({ mate, piece: p, try: x }) => [p.no, p.floor?.name ?? '', pen.name(p), pen.heavy(pen.load(p)), mate.name, x.chart, set.noYard ? '' : (x.yard ?? ''), pen.long(x.pick), pen.long(x.put), pen.heavy(x.rated), x.share === undefined ? '' : fmtNum(Number((x.share * 100).toFixed(1))), x.look && Number.isFinite(x.look.path.clear) ? pen.long(Math.max(0, x.look.path.clear)) : '']),
    }] : []),
  ];
}
/** CSV의 줄 끝에 더할 칸들의 이름과, 부재 하나의 칸들 */
export const crewHeads = (pen: CrewPen): string[] => ((u) => [u('크레인'), `X (${pen.unit.long})`, `Y (${pen.unit.long})`, u('정격 표'), `${u('들어 올리는 데의 반경')} (${pen.unit.long})`, `${u('내려놓는 데의 반경')} (${pen.unit.long})`, `${u('정격')} (${pen.unit.heavy})`, u('쓴 몫 (%)'), u('까닭')].map((s) => `${u('나누기')}: ${s}`))(uiText);
export function crewCells({ mates, missed }: LiftCrew, piece: LiftPiece, len: (v: number | undefined) => number | null, kg: (v: number | undefined) => number | null, pen: CrewPen): (string | number | null)[] {
  const mate = mates.find((c) => c.own.some((o) => o.piece === piece));
  const x = mate?.own.find((o) => o.piece === piece)!.try;
  const miss = missed.find((v) => v.piece === piece);
  if (!mate || !x) return ['', null, null, '', null, null, null, null, miss ? missText(miss, pen) : uiText('무게를 모름')];
  return [mate.name, len(mate.post.at[0] + pen.shift[0]), len(mate.post.at[1] + pen.shift[1]), x.chart, len(x.pick), len(x.put), kg(x.rated), x.share === undefined ? null : Number((x.share * 100).toFixed(1)), ''];
}
/** 두 판을 견줄 때의 한 줄 */
export const crewTotal = ({ mates, missed, total, least }: LiftCrew): { key: string; name: string; text: string } => ({
  key: 'crew', name: uiText('크레인 나누기'), text: [uiText(`크레인 ${fmtCount(mates.length)}대 · 적어도 ${fmtCount(least)}대`), `${fmtCount(total - missed.length)} / ${fmtCount(total)}`, ...mates.map((m) => `${m.name} ${fmtCount(m.own.length)}`)].join(' · '),
});

export interface CrewArt {
  id: ExpressId;
  layer: string;
  crew: LiftCrew;
  /** 이 층의 들 것들과 그 윤곽 */
  pieces: readonly { piece: LiftPiece; segs: Segs }[];
  walls: readonly Segs[];
  zones: readonly { name: string; ring: readonly P2[] }[];
}
/** 한 층의 평면: 크레인마다 번호를 주고 부재마다 들 크레인의 번호를 적는다 */
export function crewPlan({ id, layer, crew, pieces, walls, zones }: CrewArt, pen: Lettering): KindCell['art'] {
  const t = DIM * pen.size;
  const { mates, missed } = crew;
  const numberOf = (p: LiftPiece): string => ((k) => (k >= 0 ? String(k + 1) : missed.some((x) => x.piece === p) ? '×' : '?'))(mates.findIndex((m) => m.own.some((o) => o.piece === p)));
  const reach = (k: number): number => mates[k]!.own.reduce((m, o) => Math.max(m, o.try.put, o.try.pick ?? 0), 0);
  const [x0, y0, x1, y1] = boxOf([...pieces.flatMap((p) => [...p.segs, p.piece.cg[0], p.piece.cg[1]]), ...zones.flatMap((z) => z.ring.flat()), ...mates.flatMap((m) => [...m.post.at])]);
  const pad = 6 * t;
  const own = new Set(pieces.map((p) => numberOf(p.piece)));
  const legend = [...mates.map((m, i) => `${i + 1}  ${m.name} · ${uiText('맡은 것')} ${fmtCount(m.own.length)}`), ...(own.has('×') ? [`×  ${uiText('들 크레인이 없는 것')}`] : []), ...(own.has('?') ? [`?  ${uiText('무게를 모름')}`] : []), uiText('원은 크레인마다 맡은 것 가운데 가장 먼 반경')];
  return {
    wide: Math.max(x1 - x0 + 2 * pad, (1 + legend.reduce((m, s) => Math.max(m, pen.wide(s)), 0)) * t), high: y1 - y0 + 2 * pad, below: (1.7 * legend.length + 0.4) * t, over: 0,
    draw: (sheet, x, base, room): void => {
      const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base + pad - y0];
      type Sign = NonNullable<PlanCut['signs']>[number];
      const frame: Box = [x0 + dx - pad, y0 + dy - pad, x1 + dx + pad, y1 + dy + pad];
      const under = (l: readonly Segs[], on: string): Sign => ({ id, layer: on, lines: l.flatMap((s) => loopsIn(s).flatMap((p) => clipped(p, dx, dy, frame))), texts: [] });
      const thin: Sign = { id, layer, lines: [], texts: [] };
      const bold: Sign = { id, layer, lines: [], texts: [], bold: true };
      const tags = new PlanTags(thin, frame, pen, t);
      const edges = new Shelf<Segs>(4 * t);
      for (const { segs } of pieces) for (let i = 0; i + 3 < segs.length; i += 4) ((e) => edges.add([Math.min(e[0], e[2]), Math.min(e[1], e[3]), Math.max(e[0], e[2]), Math.max(e[1], e[3])], e))([segs[i]! + dx, segs[i + 1]! + dy, segs[i + 2]! + dx, segs[i + 3]! + dy] as [number, number, number, number]);
      const circle = ([cx, cy]: P2, r: number, n: number): number[] => Array.from({ length: n }, (_, k) => [cx + r * Math.cos((k * 2 * Math.PI) / n), cy + r * Math.sin((k * 2 * Math.PI) / n)]).flat();
      for (const m of mates) ((a, b) => tags.block([a - t, b - t, a + t, b + t]))(m.post.at[0] + dx, m.post.at[1] + dy);
      // 부재마다 들 크레인의 번호. 겹치면 옆에 적고 지시선을 긋는다. 들 크레인이 없는 것부터
      for (const { piece } of [...pieces].sort((a, b) => Number(numberOf(b.piece) === '×') - Number(numberOf(a.piece) === '×'))) {
        const at: P2 = [piece.cg[0] + dx, piece.cg[1] + dy];
        const text = numberOf(piece);
        const [w, tall] = [(pen.wide(text) * t) / 2 + 0.15 * t, 0.65 * t];
        /** 그 자리의 글에 부재의 변이 지나지 않는지: 보와 기둥은 글자보다 좁다 */
        const clean = ([a, b]: P2): boolean => ((box: Box) => !edges.some(box, (e) => clipSegments(e, box).length > 0))([a - w, b - tall, a + w, b + tall]);
        const spots = [[0, 0], ...[1.3, 1.8, 2.4].flatMap((r) => [[0, 1], [0, -1], [1, 0], [-1, 0], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]].map(([a, b]) => [a! * r, b! * r]))].map(([p, q]): P2 => [at[0] + p! * t, at[1] + q! * t]);
        const spot = spots.find((p) => clean(p) && tags.free(text, p)) ?? spots.find((p) => tags.free(text, p));
        if (!spot) tags.put(text, at, spots, true);
        else if (tags.put(text, spot, [spot], true) && spot !== spots[0]) thin.lines.push({ points: [...at, ...((l) => [spot[0] + ((at[0] - spot[0]) / l) * 0.6 * t, spot[1] + ((at[1] - spot[1]) / l) * 0.6 * t])(Math.hypot(at[0] - spot[0], at[1] - spot[1]))], closed: false });
      }
      for (const z of zones) {
        thin.lines.push({ points: z.ring.flatMap(([p, q]) => [p + dx, q + dy]), closed: true });
        ((at) => tags.put(z.name, at, [[0, 0], [0, 1.6], [0, -1.6], [0, 3.2], [0, -3.2]].map(([p, q]): P2 => [at[0] + p! * t, at[1] + q! * t]), false))(z.ring.reduce<P2>((m, p) => [m[0] + p[0] / z.ring.length, m[1] + p[1] / z.ring.length], [dx, dy]));
      }
      mates.forEach((m, k) => {
        const c: P2 = [m.post.at[0] + dx, m.post.at[1] + dy];
        bold.lines.push({ points: circle(c, 0.7 * t, 24), closed: true });
        for (const [a, b] of [[1, 0], [0, 1]] as const) bold.lines.push({ points: [c[0] - a * 1.1 * t, c[1] - b * 1.1 * t, c[0] + a * 1.1 * t, c[1] + b * 1.1 * t], closed: false });
        if (m.body && m.angle !== undefined) {
          const [p, q, a, b] = [Math.cos(m.angle), Math.sin(m.angle), m.body.long / 2, m.body.wide / 2];
          bold.lines.push({ points: [[a, b], [0 - a, b], [0 - a, 0 - b], [a, 0 - b]].flatMap(([v, w]) => [c[0] + v! * p - w! * q, c[1] + v! * q + w! * p]), closed: true });
        }
        if (m.body?.tail) thin.lines.push({ points: circle(c, m.body.tail, 48), closed: true });
        thin.lines.push(...clipped(circle(c, reach(k), 96), 0, 0, frame));
        const text = `${k + 1}. ${m.name}`;
        tags.put(text, c, [[0, 2], [0, -2], [0, 3.4], [0, -3.4], [0, 5], [0, -5]].map(([p, q]): P2 => [c[0] + p! * t, c[1] + q! * t]), true);
      });
      legend.forEach((text, i) => void thin.texts.push({ text, x: x + 0.5 * t + (pen.wide(text) * t) / 2, y: base - (1.1 + 1.7 * i) * t, height: t, width: pen.wide(text) * t, left: true }));
      sheet.signs!.push(under(walls, 'IfcWall'), under(pieces.map((p) => p.segs).filter((s) => s.length), 'IfcBuildingElementProxy'), thin, bold);
    },
  };
}
/** 모형에 얹을, 차지하는 크기의 네모(두 점씩) */
export function bodyLines(m: LiftCrew['mates'][number]): V3[] {
  if (!m.body || m.angle === undefined) return [];
  const [p, q, a, b] = [Math.cos(m.angle), Math.sin(m.angle), m.body.long / 2, m.body.wide / 2];
  const at = [[a, b], [0 - a, b], [0 - a, 0 - b], [a, 0 - b]].map(([v, w]): V3 => [m.post.at[0] + v! * p - w! * q, m.post.at[1] + v! * q + w! * p, m.post.z + 0.05]);
  return at.flatMap((v, i) => [v, at[(i + 1) % 4]!]);
}
