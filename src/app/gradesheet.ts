/**
 * 땅고르기의 표와 그림(134차, 순수 — DOM 없음): 구역마다 깎는 흙과 돋우는 흙, 걷는 겉흙과 남는 흙과 차의 수, 깎는 데와 돋우는 데를 나눠 칠한 평면. 터파기의 표(digsheet.ts)에 함께 놓인다. 셈하는 것은 gradejobs.ts.
 *
 * - 깎기와 돋우기는 서로 지우지 않고 따로 적는다. 남는 흙은 깎은 흙에서 돋우는 데 드는 흙을 뺀 것이고 겉흙은 넣지 않는다
 * - 종이에서는 깎는 데에 빗금을, 돋우는 데에 점처럼 옅은 바탕과 반대로 누운 빗금을 넣는다: 흑백으로 뽑아도 갈린다
 */
import { DIM } from './chains';
import { strokesIn } from './progsheet';
import type { OrderWhy } from './digorder';
import type { DigBoard } from './digsheet';
import { fmtCount, fmtNum } from './format';
import type { GradeFound } from './gradejobs';
import type { KindCell } from './kindcell';
import { Cover, loopsIn, segsOf, type Segs } from './planarea';
import type { PlanCut } from './plancut';
import { clipped, PlanTags } from './plantags';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { type Box, boxOf } from './shelf';
import type { Table } from './thermsheet';

const LAYER = 'IfcSlab';
type Sign = NonNullable<PlanCut['signs']>[number];
type Lines = Sign['lines'];
/** 높이 차를 적는 글이 칸보다 이만큼(글자 높이의 배수)은 좁아야 적는다 */
const ROOM = 3.6;

/** 셈한 것이 있는 땅고르기: 까닭이 있어 셈하지 못했으면 null */
export const gradeIn = (g: GradeFound | undefined): GradeFound | null => (g && !g.missing.length && !g.lost && !g.lap && !g.none && !g.broken ? g : null);
/** 부호를 붙인 높이 차: 돋우면 +, 깎으면 −(1 cm까지) */
export const signed = (v: number, unit: number): string => ((n) => `${n > 0 ? '+' : ''}${fmtNum(n)}`)(Number((v / unit).toFixed(2)) || 0);

export function gradeTables(b: DigBoard, g: GradeFound): Table[] {
  const u = uiText;
  const { unit } = b;
  const { set, site: { shift } } = b.found;
  const [q, m, a] = [` (${unit.cube})`, ` (${unit.long})`, ` (${unit.long}²)`];
  const sides = g.cutSide || g.fillSide || set.shave || set.bank;
  // 차례를 정해 한 번만 셌을 때만 두 쪽을 더한다
  const { order, spare } = b.found;
  const both = order && !order.why && spare !== undefined && g.spare !== undefined ? spare + g.spare : undefined;
  const sum = (name: string, v: number | undefined, note = ''): string[][] => (v === undefined ? [] : [[name, b.cube(v), note]]);
  const spot = (name: string, at: GradeFound['deepest']): string[][] => (at ? [[name, `${b.long(at.by)} ${unit.long}`, `X ${b.long(at.at[0] + shift[0])} · Y ${b.long(at.at[1] + shift[1])}`]] : []);
  return [
    {
      mark: u('땅고르기: 구역마다'), count: `${u('깎는 흙')} ${b.cube(g.cut)} · ${u('돋우는 흙')} ${b.cube(g.fill)} ${unit.cube}`, heads: [u('구역'), u('계획 땅의 높이') + m, u('넓이') + a, u('깎는 흙') + q, u('돋우는 흙') + q],
      rows: [...g.zones.map((z) => [z.name, b.high(z.z), b.area(z.area), b.cube(z.cut), b.cube(z.fill)]), ...(sides ? [[u('구역 밖의 비탈'), '', '', b.cube(g.cutSide), b.cube(g.fillSide)]] : []), [u('합계'), '', '', b.cube(g.cut), b.cube(g.fill)]],
    },
    {
      mark: u('땅고르기: 겉흙과 남는 흙'), count: '', heads: [u('무엇'), u('부피') + q, u('비고')],
      rows: [
        ...sum(u('걷어 내는 겉흙'), g.strip, [`${u('손대는 넓이')} ${b.area(g.worked)} ${unit.long}²`, ...(g.stripHaul === undefined ? [] : [`${u('모두 내가면')} ${b.cube(g.stripHaul)} ${unit.cube}`]), ...(g.stripTrucks === undefined ? [] : [u(`덤프트럭 ${fmtCount(g.stripTrucks)}대`)])].join(' · ')),
        ...sum(u('깎는 흙'), g.cut, u('제자리의 부피')), ...sum(u('돋우는 흙'), g.fill, u('다진 뒤의 부피')), ...sum(u('돋우는 데 드는 흙'), g.need, set.pack === undefined ? '' : `${u('제자리의 부피')} · ÷ ${fmtNum(set.pack)}`),
        ...(g.spare === undefined ? [] : [[u(g.spare < 0 ? '모자라는 흙' : '남는 흙'), b.cube(Math.abs(g.spare)), u('제자리의 부피')]]),
        ...(g.haul === undefined ? [] : [[u(g.spare! < 0 ? '모자라서 들여올 흙' : '내갈 흙'), b.cube(g.haul), [`${u('부풀음까지')} · × ${fmtNum(set.swell!)}`, ...(g.trucks === undefined ? [] : [u(`덤프트럭 ${fmtCount(g.trucks)}대`)])].join(' · ')]]),
        ...(both === undefined ? [] : [[u(both < 0 ? '구덩이까지 더해 모자라는 흙' : '구덩이까지 더해 남는 흙'), b.cube(Math.abs(both)), u('제자리의 부피')]]),
      ],
    },
    ...((rows) => (rows.length ? [{ mark: u('땅고르기: 높이 차와 경계'), count: '', heads: [u('무엇'), u('답'), u('비고')], rows }] : []))([
      ...spot(u('가장 깊이 깎는 데'), g.deepest), ...spot(u('가장 높이 돋우는 데'), g.highest),
      ...(g.over ? [[u('대지의 경계'), b.clashTold(g.over), g.over.over ? `${u('걸린 넓이')} ${b.area(g.over.area)} ${unit.long}²` : '']] : []),
      ...(g.pit > 0.05 ? [[u('구덩이와 겹친 넓이'), `${b.area(g.pit)} ${unit.long}²`, u('두 쪽에 다 센 흙이 있음')]] : []),
    ]),
  ];
}
const ORDER_WHY: Readonly<Record<OrderWhy, string>> = { lack: '구덩이나 땅고르기를 다 셈하지 못함', edge: '구덩이의 윗가가 계획 땅의 한 구역 안에 들지 않음', soils: '지금 땅이 기울었는데 흙의 켜가 둘 이상임', slope: '지금 땅이 기울었을 때는 먼저 고르는 차례만 셈함' };
/** 땅고르기와 구덩이를 어느 차례로 셌는지(135차) */
export function orderTold(b: DigBoard, g: GradeFound): string[] {
  const u = uiText;
  const { order, pit } = b.found;
  if (!pit) return [];
  const no = order?.why ? [`${u('정한 차례로는 셈하지 못했습니다:')} ${u(ORDER_WHY[order.why])}`] : [];
  if (order && !order.why) {
    if (order.by === 'grade') return [`${u('먼저 고르고 그 땅에서 파는 것으로 셌습니다. 겹친 데의 흙은 한 번만 들어 있어 두 쪽을 그대로 더할 수 있습니다. 구덩이의 깊이와 켜와 되메우는 높이는 고른 뒤의 땅에서 잰 것입니다. 구덩이가 든 구역:')} ${order.zone!}`];
    return [
      `${u('먼저 파서 되메운 뒤 고르는 것으로 셌습니다. 겹친 데의 흙은 한 번만 들어 있어 두 쪽을 그대로 더할 수 있습니다. 구덩이를 팔 때 이미 나온 흙은 깎는 흙과 겉흙에서 뺐습니다. 뺀 흙:')} ${u('깎는 흙')} ${b.cube(order.cut!)} · ${u('걷어 내는 겉흙')} ${b.cube(order.strip!)} ${b.unit.cube}`,
      u('되메우는 것은 고른 뒤의 땅과 겉흙을 걷은 땅 가운데 낮은 데까지입니다. 돋우는 흙에서는 이미 선 기초와 벽의 부피를 빼지 않았습니다.'),
    ];
  }
  return [g.pit > 0.05 ? `${u('땅고르기와 구덩이는 저마다 지금 땅에서 셌습니다. 겹친 데의 흙은 두 쪽에 다 들어 있으니 그대로 더하지 마세요. 땅고르기와 구덩이의 차례를 정하면 한 번만 셉니다. 겹친 넓이:')} ${b.area(g.pit)} ${b.unit.long}²` : u('땅고르기와 구덩이는 저마다 지금 땅에서 셌고, 서로 겹치지 않습니다.'), ...no];
}
/** 표의 머리에 적는 글 */
export function gradeNotes(b: DigBoard, g: GradeFound): string[] {
  const u = uiText;
  const { unit, found: { set } } = b;
  const square = (v: number): string => `${b.area(v)} ${unit.long}²`;
  return [
    u('땅고르기의 깎는 흙과 돋우는 흙은 지금 땅과 계획 땅 사이를 저마다 센 것이고 서로 지우지 않았습니다. 겉흙은 손대는 데 모두에서 넣은 두께로 걷고, 깎기와 돋우기는 걷은 뒤의 땅에서 셌습니다. 걷은 겉흙은 돋우는 데 쓰지 않는 것으로 보았습니다.'),
    u('계획 땅은 구역마다 높이 하나입니다. 기운 계획 땅은 아직 셈하지 않습니다. 구역 밖은 넣은 비탈로 지금 땅과 이었고, 이웃한 구역 사이의 높이 차는 곧게 선 것으로 보았습니다.'),
    ...(g.drawn && g.plot.length && (set.zones ?? []).some((z) => !z.ring) ? [u('대지의 둘레를 넣지 않아 모형의 대지(IfcSite)의 바깥 가를 둘레로 보았습니다.')] : []),
    ...(g.blind.area ? [`${u('땅의 높이를 모르는 데가 있어 그 몫은 세지 않았습니다. 적은 값은 온 것이 아닙니다:')} ${square(g.blind.area)}`] : []),
    ...(g.blind.long ? [`${u('비탈이 땅의 높이를 아는 데의 끝에 닿아 그 밖은 세지 않았습니다. 적은 값은 온 것이 아닙니다. 닿은 길이:')} ${b.long(g.blind.long)} ${unit.long}`] : []),
    ...orderTold(b, g),
    u('비탈이 무너지지 않는지, 옹벽이 드는지, 물이 어디로 흐르는지는 보지 않았습니다.'),
  ];
}
/** 칸 간격마다의 자리(장면)와 지금 땅과 계획 땅. 줄은 파일의 좌표의 배수에 놓는다 */
export function* gradeGrid(b: DigBoard, g: GradeFound): Generator<{ x: number; y: number; now: number; plan: number }> {
  const { set, site: { shift } } = b.found;
  if (!set.grid || !g.edge.length) return;
  const [x0, y0, x1, y1] = boxOf(g.edge);
  const cover = new Cover(g.edge);
  const from = (v: number, by: number): number => Math.ceil((v + by) / set.grid! - 1e-9);
  for (let j = from(y0, shift[1]); j * set.grid - shift[1] <= y1; j++) for (let i = from(x0, shift[0]); i * set.grid - shift[0] <= x1; i++) {
    const [x, y] = [i * set.grid - shift[0], j * set.grid - shift[1]];
    if (!cover.has(x, y)) continue;
    const [now, plan] = [b.groundAt(x, y), g.at(x, y)];
    if (!Number.isNaN(now) && !Number.isNaN(plan)) yield { x, y, now, plan };
  }
}
/** 칸이 글자보다 좁아 높이 차를 적지 않는지 */
export const tight = (b: DigBoard, pen: Lettering): boolean => b.found.set.grid !== undefined && b.found.set.grid < ROOM * DIM * pen.size;

/** 땅고르기의 평면 */
export function gradePlan(b: DigBoard, g: GradeFound, pen: Lettering, dashes: (p: readonly number[], on: number) => Lines, chain: (p: readonly number[], t: number) => Lines): KindCell['art'] {
  const id = b.anchor;
  const t = DIM * pen.size;
  const [x0, y0, x1, y1] = boxOf([...g.edge, ...g.zones.flatMap((z) => z.rim)]);
  const pad = 4 * t;
  const mesh = b.meshLines();
  const legend: [string, 'cut' | 'fill' | 'zone' | 'turn' | 'edge' | 'plot' | 'mesh' | 'hit'][] = [['깎는 데', 'cut'], ['돋우는 데', 'fill'], ['계획 땅의 구역', 'zone'], ...(g.turn.length ? [['깎기와 돋우기가 바뀌는 선', 'turn'] as [string, 'turn']] : []), ['손대는 데의 가', 'edge'], ...(g.plot.length ? [['대지의 경계', 'plot'] as [string, 'plot']] : []), ...(mesh.length ? [['점을 이은 세모', 'mesh'] as [string, 'mesh']] : []), ...(g.over?.over ? [['경계를 넘는 데', 'hit'] as [string, 'hit']] : [])];
  const said = legend.map(([text, kind]) => [uiText(text), kind] as const);
  return {
    wide: Math.max(x1 - x0 + 2 * pad, (3.6 + said.reduce((m, [s]) => Math.max(m, pen.wide(s)), 0)) * t), high: y1 - y0 + 2 * pad, below: (1.7 * said.length + 0.4) * t, over: 0,
    draw: (sheet, x, base, room): void => {
      const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base + pad - y0];
      const frame: Box = [x0 + dx - pad, y0 + dy - pad, x1 + dx + pad, y1 + dy + pad];
      const go = ([p, q]: readonly number[]): [number, number] => [p! + dx, q! + dy];
      const rings = (segs: Segs): Lines => loopsIn(segs).flatMap((p) => clipped(p, dx, dy, frame));
      const lines = (segs: Segs): Lines => Array.from({ length: segs.length / 4 }, (_, i) => clipped([segs[i * 4]!, segs[i * 4 + 1]!, segs[i * 4 + 2]!, segs[i * 4 + 3]!], dx, dy, frame).slice(0, 1)).flat();
      const thin: Sign = { id, layer: LAYER, lines: rings(g.edge), texts: [] };
      const faint: Sign = { id, layer: 'IfcSite', lines: [...(g.plot.length ? rings(g.plot).flatMap((l) => chain(l.points, t)) : []), ...lines(mesh).flatMap((l) => dashes(l.points, 0.25 * t))], texts: [] };
      const bold: Sign = { id, layer: LAYER, lines: [...g.zones.flatMap((z) => rings(z.rim)), ...lines(g.turn).flatMap((l) => dashes(l.points, 0.6 * t))], texts: [], bold: true };
      const paint = (segs: Segs, kind: 'cut' | 'fill'): void => {
        for (const loops of grouped(segs)) paintOn(loops.map((l) => l.map((v, i) => v + (i % 2 ? dy : dx))), kind);
      };
      const paintOn = (loops: number[][], kind: 'cut' | 'fill'): void => {
        const strokes = strokesIn(loops, kind === 'cut' ? 1 : -1, (kind === 'cut' ? 0.8 : 1.8) * t);
        (sheet.fills ??= []).push({ id, layer: LAYER, regions: [loops], mat: uiText(kind === 'cut' ? '깎는 데' : '돋우는 데'), look: { tone: kind === 'cut' ? 0.86 : 0.96, color: kind === 'cut' ? 30 : 150, strokes } });
        for (const points of strokes) faint.lines.push({ points, closed: false });
      };
      // 넘는 데는 굵은 빗금을 촘촘히: 구역의 굵은 가와 갈린다
      const hit = (loops: number[][], room: Box = frame): void => {
        for (const l of loops) bold.lines.push(...clipped(l, 0, 0, room));
        for (const k of [1, -1] as const) for (const l of strokesIn(loops, k, 0.45 * t)) bold.lines.push(...clipped(l, 0, 0, room).slice(0, 1));
      };
      paint(g.cutIn, 'cut');
      paint(g.fillIn, 'fill');
      const tags = new PlanTags(thin, frame, pen, t);
      const near = (at: readonly [number, number]): [number, number][] => [[0, 0], ...[1.8, 3.4, 5, 6.6].flatMap((r) => [[0, r], [0, -r], [1.6 * r, 0], [-1.6 * r, 0], [1.3 * r, 0.8 * r], [-1.3 * r, -0.8 * r]])].map(([p, q]) => [at[0] + p! * t, at[1] + q! * t]);
      for (const z of g.zones) {
        const loop = loopsIn(z.rim).reduce<number[]>((m, l) => (l.length > 0 && span(l) > span(m) ? l : m), []);
        if (!loop.length) continue;
        const o = boxOf(loop);
        const at = go([(o[0] + o[2]) / 2, (o[1] + o[3]) / 2]);
        tags.put(`${z.name} ${b.high(z.z)}`, at, near(at), true);
      }
      for (const s of [g.deepest, g.highest]) if (s) {
        const at = go(s.at);
        for (const k of [1, -1]) bold.lines.push({ points: [at[0] - 0.5 * t, at[1] - 0.5 * t * k, at[0] + 0.5 * t, at[1] + 0.5 * t * k], closed: false });
        tags.put(signed(s === g.deepest ? 0 - s.by : s.by, b.unit.m), at, near(at).slice(1), true);
      }
      if (!tight(b, pen)) for (const p of gradeGrid(b, g)) {
        const at = go([p.x, p.y]);
        tags.put(signed(p.plan - p.now, b.unit.m), at, [[at[0], at[1]]], false);
      }
      if (g.over?.over) hit(loopsIn(g.over.spot).map((l) => l.map((v, i) => v + (i % 2 ? dy : dx))));
      said.forEach(([text, kind], i) => {
        const y = base - (1.1 + 1.7 * i) * t;
        const line = [x, y, x + 2.4 * t, y];
        const box = [x, y - 0.6 * t, x + 2.4 * t, y - 0.6 * t, x + 2.4 * t, y + 0.6 * t, x, y + 0.6 * t];
        if (kind === 'cut' || kind === 'fill') paintOn([box], kind);
        else if (kind === 'turn') bold.lines.push(...dashes(line, 0.6 * t));
        else if (kind === 'plot') faint.lines.push(...chain(line, 0.35 * t));
        else if (kind === 'mesh') faint.lines.push(...dashes(line, 0.25 * t));
        else if (kind === 'hit') hit([box], boxOf(box));
        else (kind === 'zone' ? bold : thin).lines.push({ points: line, closed: false });
        thin.texts.push({ text, x: x + 3.2 * t + (pen.wide(text) * t) / 2, y, height: t, width: pen.wide(text) * t, left: true });
      });
      sheet.signs!.push(faint, thin, bold);
    },
  };
}
const span = (l: readonly number[]): number => ((o) => (l.length ? (o[2] - o[0]) * (o[3] - o[1]) : -1))(l.length ? boxOf(l) : [0, 0, 0, 0]);
/** 바깥 고리마다 그 속의 구멍들 */
function grouped(segs: Segs): number[][][] {
  const loops = loopsIn(segs);
  const area = (l: readonly number[]): number => ((s) => s.reduce((m, _, i) => (i % 4 ? m : m + (s[i]! - s[0]!) * (s[i + 3]! - s[1]!) - (s[i + 2]! - s[0]!) * (s[i + 1]! - s[1]!)), 0))(segsOf(l));
  const outer = loops.filter((l) => area(l) > 0).map((l) => ({ all: [l], cover: new Cover(segsOf(l)) }));
  for (const l of loops) if (area(l) < 0) outer.find((o) => o.cover.has((l[0]! + l[2]!) / 2, (l[1]! + l[3]!) / 2))?.all.push(l);
  return outer.map((o) => o.all);
}
/** CSV의 줄: 구분 · 무엇 · 위의 높이 · 밑의 높이 · 비탈 · 부피 · 넓이 · 넘는 거리 · 남는 거리 · 차의 수 */
export function gradeCsv(g: GradeFound, to: { high: (z: number) => number | null; q: (v: number) => number; sq: (v: number) => number; len: (v: number) => number | null }): (string | number | null)[][] {
  const u = uiText;
  const [kind, { high, q, sq, len }] = [u('땅고르기'), to];
  const row = (what: string, z: number | null, volume: number | null, area: number | null, trucks: number | null = null): (string | number | null)[] => [kind, what, null, z, null, volume, area, null, null, trucks];
  const sum = (what: string, v: number | undefined, trucks?: number): (string | number | null)[][] => (v === undefined ? [] : [row(what, null, q(v), null, trucks ?? null)]);
  return [
    ...g.zones.flatMap((z) => [row(`${z.name}: ${u('깎는 흙')}`, high(z.z), q(z.cut), sq(z.area)), row(`${z.name}: ${u('돋우는 흙')}`, high(z.z), q(z.fill), sq(z.area))]),
    row(`${u('구역 밖의 비탈')}: ${u('깎는 흙')}`, null, q(g.cutSide), null), row(`${u('구역 밖의 비탈')}: ${u('돋우는 흙')}`, null, q(g.fillSide), null),
    ...sum(u('깎는 흙'), g.cut), ...sum(u('돋우는 흙'), g.fill), row(u('걷어 내는 겉흙'), null, q(g.strip), sq(g.worked), g.stripTrucks ?? null), ...sum(u('돋우는 데 드는 흙'), g.need),
    ...(g.spare === undefined ? [] : sum(u(g.spare < 0 ? '모자라서 들여올 흙' : '내갈 흙'), g.haul ?? Math.abs(g.spare), g.trucks)),
    ...(g.over ? [[kind, u('대지의 경계'), null, null, null, null, g.over.over ? sq(g.over.area) : null, g.over.over ? len(g.over.over) : null, g.over.over ? null : len(g.over.room), null]] : []),
    ...(g.blind.area ? [row(u('땅의 높이를 모르는 넓이'), null, null, sq(g.blind.area))] : []), ...(g.pit > 0.05 ? [row(u('구덩이와 겹친 넓이'), null, null, sq(g.pit))] : []),
  ];
}
