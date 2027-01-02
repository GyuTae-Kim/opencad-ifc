/**
 * 날마다 서 있는 비계와 안쪽 비계의 표 · 그래프 · CSV의 줄(132차, 순수 — DOM 없음). 셈은 scafdays.ts · scafrooms.ts, 나머지 비계의 표는 scafsheet.ts.
 *
 * - 그래프는 날을 가로로, 서 있는 넓이(안쪽의 부피)를 세로로 둔 계단 꼴이다. 가장 많이 선 높이에 점선을 긋고 그 값과 첫 날을 적는다. 축에는 달의 첫 날을 적는다
 * - 날을 몰라 적게 센 것이 있으면 가장 많은 때와 넓이 × 날수의 앞에 「적어도」를 붙인다
 */
import type { ExpressId } from '../contracts';
import { DIM } from './chains';
import { fmtCount, fmtNum } from './format';
import type { KindCell } from './kindcell';
import type { PlanCut } from './plancut';
import { dayOf, dayText, type Day } from './plandays';
import type { PourUnit } from './pourbook';
import type { Lettering } from './roomtext';
import type { LoadKey, ScafDays, ScafPhase, ScafSpell, Span } from './scafdays';
import type { ScafRoom, ScafRooms, RoomWhy } from './scafrooms';
import { uiText } from './screen';
import type { Table } from './thermsheet';

/** 표가 수를 적는 법 */
export interface ScafPen {
  unit: PourUnit;
  long(v: number): string;
  area(v: number): string;
  at(v: number): string;
}
const ROOM_WHY: Readonly<Record<RoomWhy, string>> = { low: '비울 높이보다 낮음', narrow: '두 줄을 놓을 사이가 없음', shape: '방의 형상을 잴 수 없음' };
export const WAY_WORDS = { full: '방을 가득 채움', wall: '벽을 따라 두 줄' } as const;
/** 부피(m³ · ft³): 모자라지 않게 올린다 */
export const cubic = (v: number, { m }: PourUnit): string => fmtNum(Math.ceil((v / m ** 3) * 100 - 0.01) / 100);
export const untilText = (d: Day | undefined): string => (d === undefined || !Number.isFinite(d) ? uiText('모름') : dayText(d));
const spanText = (l: readonly Span[]): string => l.map(([a, b]) => `${dayText(a)} – ${untilText(b)}`).join(', ');
export const tierName = ({ tier: { floors } }: Pick<ScafPhase, 'tier'>): string => [...new Set(floors.map((f) => f.name))].join(' · ');
/** 그 몫이 서 있는 날의 수 */
const longOf = (l: readonly Span[]): string => (l.some(([, b]) => !Number.isFinite(b)) ? '' : fmtCount(l.reduce((n, [a, b]) => n + b - a + 1, 0)));
const used = (days: ScafDays, k: LoadKey): boolean => !!days.most[k];
const least = (days: ScafDays, text: string, k: LoadKey = 'area'): string => ((k === 'wall' || k === 'bulk' ? days.loose : days.least) ? `${uiText('적어도')} ${text}` : text);
/** 넓이 × 날수의 단위 */
const rentUnit = ({ long }: PourUnit, n: 2 | 3): string => uiText(n === 2 ? `${long}²·일` : `${long}³·일`);
const phaseSays = (p: ScafPhase): string => [
  ...(p.blank ? [uiText(p.own.length ? '세우는 날이 빈 것이 있음' : '세우는 날을 넣지 않음')] : []), ...(p.open ? [uiText('허는 날을 모름')] : []),
  ...(p.more ? [uiText('위층의 비계가 서 있어 적은 날보다 더 서 있음')] : []), ...(p.by === 'plan' && p.own.length ? [uiText('공정표의 날')] : []),
].join(' · ');
/** 가장 많이 선 날들. 다른 것이 바뀌어 나뉜 날들도 이어졌으면 하나로 */
function peakDays(all: readonly ScafSpell[], most = 4): string {
  const l: { from: Day; to: Day | undefined }[] = [];
  for (const { from, to } of all) ((last) => (last?.to === from - 1 ? (last.to = to) : l.push({ from, to })))(l.at(-1));
  return l.slice(0, most).map((s) => (s.to === undefined ? `${dayText(s.from)} –` : s.to === s.from ? dayText(s.from) : `${dayText(s.from)} – ${dayText(s.to)}`)).join(', ') + (l.length > most ? ` +${fmtCount(l.length - most)}` : '');
}

/** 창에서 셈한 뒤에 할 말들 */
export function dayTell(days: ScafDays | undefined, rooms: ScafRooms | undefined, pen: ScafPen): string[] {
  const { long } = pen.unit;
  const area = days?.most.area;
  return [
    ...(days && area ? [`${uiText('비계가 가장 많이 서는 때:')} ${peakDays(area.spells)} · ${least(days, `${pen.area(area.v)} ${long}²`)}`, `${uiText('빌리는 넓이 × 날수:')} ${least(days, `${pen.area(days.rent.area)} ${rentUnit(pen.unit, 2)}`)}`] : []),
    ...(days?.least || days?.loose ? [lacks(days, rooms)] : []),
    ...(days?.idle.length ? [`${uiText('맞는 층이나 동이나 일이 없는 것:')} ${days.idle.join(', ')}${days.idle.some((s) => s.includes(' | ')) ? ` (${uiText('비계의 동')}: ${days.lumps.join(', ')})` : ''}`] : []),
    ...(rooms?.lack ? ['천장에서 발판까지 비울 높이가 비어 안쪽 비계를 셈하지 않았습니다.'] : []),
    ...(rooms?.idle.length ? [`${uiText('맞는 방이 없는 말:')} ${rooms.idle.join(', ')}`] : []),
    ...((n) => (n ? [`안쪽 비계를 세울 수 없는 방이 ${fmtCount(n)}개 있습니다.`] : []))(rooms?.rooms.filter((r) => r.why).length ?? 0),
    ...(rooms?.shy ? [`넣은 높이보다 낮아 안쪽 비계를 세우지 않은 방이 ${fmtCount(rooms.shy)}개 있습니다.`] : []),
  ];
}
/** 날이 비어 적게 센 것들 */
function lacks(days: ScafDays, rooms: ScafRooms | undefined): string {
  const name = (p: ScafPhase): string => [...(days.lumps.length > 1 ? [p.lump] : []), tierName(p)].join(' ');
  const list = (title: string, l: readonly string[]): string[] => (l.length ? [`${uiText(title)} ${l.slice(0, 8).join(', ')}${l.length > 8 ? ` +${fmtCount(l.length - 8)}` : ''}`] : []);
  return [
    uiText('날이 비어 있어 가장 많은 때와 날수를 「적어도」로 적었습니다.'),
    ...list('세우는 날이 빈 층:', days.phases.filter((p) => p.blank).map(name)), ...list('허는 날을 모르는 층:', days.phases.filter((p) => p.open).map(name)),
    ...list('날이 빈 방:', (rooms?.rooms ?? []).filter((r) => !r.why && (r.blank || !r.spans.length || r.spans.some((s) => s[1] === Infinity))).map((r) => r.title)), ...list('날이 빈 일:', days.vague),
  ].join(' ');
}
/** 종이의 머리에 적을 것 */
export function dayNotes(days: ScafDays | undefined, rooms: ScafRooms | undefined): string[] {
  const u = uiText;
  return [
    ...(days ? [
      u('날마다의 비계는 층마다 더 올리는 몫으로 나눠 셌습니다. 한 층의 몫은 바로 위층의 바닥에서 더 올라가는 높이까지이고, 먼저 선 것은 다시 세지 않습니다. 세우는 날부터 허는 날까지 쉬는 날도 넣어 날마다 서 있는 것으로 보았습니다.'),
      u('한 면에서 위층의 비계가 서 있는 동안은 밑층의 것도 서 있는 것으로 셌습니다. 날은 넣은 것과 공정표의 것뿐이고 짐작하지 않았습니다. 구획마다 나눠 올리는 것은 보지 않았습니다.'),
      ...(days.least || days.loose ? [lacks(days, rooms)] : []),
    ] : []),
    ...(rooms?.rooms.length ? [u('안쪽 비계는 고른 방에서 바닥의 곳마다 천장까지의 높이를 재어, 천장에서 비울 높이를 뺀 데까지 셌습니다. 가득 채운 것은 벽에서 떼는 몫을 빼지 않은 부피이고, 벽을 따라 선 것은 벽에서 먼 줄의 길이에 칸마다 가장 높은 발판의 높이를 곱한 것입니다. 보와 설비에 걸리는 것은 보지 않았습니다.')] : []),
  ];
}
const KEYS: readonly (readonly [LoadKey, string, 1 | 2 | 3 | 0])[] = [['area', '바깥 비계의 넓이', 2], ['postLong', '바깥 비계의 기둥의 길이', 1], ['plankArea', '바깥 비계의 발판의 넓이', 2], ['wall', '안쪽 벽을 따라 선 비계의 넓이', 2], ['bulk', '안쪽을 가득 채운 비계의 부피', 3]];

export function dayTables(days: ScafDays | undefined, rooms: ScafRooms | undefined, pen: ScafPen): Table[] {
  const u = uiText;
  const { unit } = pen;
  const [m, a, c] = [` (${unit.long})`, ` (${unit.long}²)`, ` (${unit.long}³)`];
  const say = (k: LoadKey, v: number): string => (k === 'bulk' ? cubic(v, unit) : k === 'postLong' ? pen.long(v) : pen.area(v));
  const all = (n: number): string => u(`모두 ${fmtCount(n)}개`);
  const shown = days ? KEYS.filter(([k]) => used(days, k)) : [];
  const many = (days?.lumps.length ?? 0) > 1;
  const top = days?.most.area?.v ?? 0;
  return [
    ...(days?.spells.length ? [{
      mark: u('가장 많이 드는 때와 빌리는 양'), count: '', heads: [u('무엇'), u('가장 많이 선 양'), u('그 날들'), u('양 × 서 있는 날수')],
      rows: shown.map(([k, name, n]) => [u(name), least(days, `${say(k, days.most[k]!.v)} ${unit.long}${n === 2 ? '²' : n === 3 ? '³' : ''}`, k), peakDays(days.most[k]!.spells), k === 'area' || k === 'wall' || k === 'bulk' ? least(days, `${say(k, days.rent[k])} ${rentUnit(unit, k === 'bulk' ? 3 : 2)}`, k) : '']),
    }, {
      mark: u('날마다 서 있는 비계'), count: all(days.spells.length),
      heads: [u('첫 날'), u('마지막 날'), u('날수'), ...shown.map(([k, name]) => u(name) + (k === 'postLong' ? m : k === 'bulk' ? c : a)), u('첫 날에 세우는 넓이') + a, u('그 앞날까지 서 있다가 헌 넓이') + a, ''],
      rows: days.spells.map((s) => [dayText(s.from), s.to === undefined ? '' : dayText(s.to), s.to === undefined ? '' : fmtCount(s.to - s.from + 1), ...shown.map(([k]) => say(k, s.load[k])), s.up.area ? pen.area(s.up.area) : '', s.down.area ? pen.area(s.down.area) : '', top > 0 && s.load.area >= top * (1 - 1e-9) ? u('가장 많음') : '']),
    }] : []),
    ...(days?.phases.length ? [{
      mark: u('층마다 세우고 헐 날'), count: all(days.phases.length),
      heads: [...(many ? [u('비계의 동')] : []), u('층'), u('서 있는 날'), u('날수'), u('더 올리는 넓이') + a, u('기둥의 길이') + m, `${u('넓이 × 서 있는 날수')} (${rentUnit(unit, 2)})`, u('비고')],
      rows: days.phases.map((p) => [...(many ? [p.lump] : []), tierName(p), spanText(p.own), longOf(p.own), pen.area(p.sum.area), pen.long(p.sum.postLong), pen.area(p.rent), phaseSays(p)]),
    }] : []),
    ...(rooms?.rooms.length ? [{
      mark: u('안쪽 비계'), count: all(rooms.rooms.length),
      heads: [u('방'), u('층'), u('꼴'), u('바닥 넓이') + a, u('천장까지의 높이') + m, u('비계의 단 수'), u('벽에서 먼 줄의 길이') + m, u('비계의 넓이') + a, u('비계의 부피') + c, u('서 있는 날'), u('비고')],
      rows: rooms.rooms.map((r) => [r.title, r.floor?.name ?? '', u(WAY_WORDS[r.way]), pen.area(r.size), r.why === 'shape' ? '' : heights(r, pen), r.why ? '' : fmtCount(r.lifts), r.why || r.long === undefined ? '' : pen.long(r.long), r.why || r.face === undefined ? '' : pen.area(r.face), r.why || r.bulk === undefined ? '' : cubic(r.bulk, unit), spanText(r.spans), roomSays(r, pen)]),
    }] : []),
  ];
}
const heights = (r: ScafRoom, pen: ScafPen): string => ((a, b) => (a === b ? a : `${a} – ${b}`))(pen.at(r.low), pen.at(r.high));
const roomSays = (r: ScafRoom, pen: ScafPen): string => [
  ...(r.why ? [uiText(ROOM_WHY[r.why])] : []), ...(r.bared ? [uiText('위에 아무것도 없어 방의 형상으로 잰 데가 있음')] : []),
  ...(!r.why && r.way === 'wall' && r.open > 0.05 ? [`${uiText('벽 없이 트인 변도 넣음:')} ${pen.long(r.open)} ${pen.unit.long}`] : []),
].join(' · ');

type Sign = NonNullable<PlanCut['signs']>[number];
/** 날마다 서 있는 양의 그래프들: 이름과 그림 */
export function dayCharts(days: ScafDays, pen: ScafPen, lettering: Lettering, id: ExpressId): { mark: string; art: KindCell['art'] }[] {
  const t = DIM * lettering.size;
  const { spells } = days;
  const last = spells.at(-1)!.from;
  const [from, to] = [spells[0]!.from, Math.max(last + 1, spells[0]!.from + 1)];
  const [WIDE, HIGH, LEFT] = [64 * t, 16 * t, 9 * t];
  const x = (d: Day): number => LEFT + ((d - from) / (to - from)) * WIDE;
  /** 달의 첫 날들: 좁으면 몇 달씩 건넌다 */
  const months: Day[] = [];
  for (let [y, k] = dayText(from).split('-').map(Number) as [number, number]; ; k++) {
    if (k > 12) ((k = 1), y++);
    const d = dayOf(y, k, 1);
    if (d === undefined || d > to) break;
    if (d >= from) months.push(d);
  }
  const every = Math.max(1, Math.ceil((months.length * 7.5 * t) / WIDE));
  const ticks = [from, ...months.filter((d, i) => i % every === 0 && x(d) - x(from) > 7.5 * t)];
  return KEYS.filter(([k]) => (k === 'area' || k === 'wall' || k === 'bulk') && used(days, k)).map(([k, name]) => ({
    mark: uiText(name),
    art: {
      wide: LEFT + WIDE + 6 * t, high: HIGH + 2.4 * t, below: 2.6 * t, over: 0,
      draw: (sheet, left, base): void => {
        const thin: Sign = { id, layer: 'IfcBuildingElementProxy', lines: [], texts: [] };
        const bold: Sign = { id, layer: 'IfcWall', lines: [], texts: [], bold: true };
        const most = days.most[k]!;
        const y = (v: number): number => base + (v / most.v) * HIGH;
        const text = (s: string, cx: number, cy: number): void => void thin.texts.push({ text: s, x: cx, y: cy, height: t, width: lettering.wide(s) * t });
        thin.lines.push({ points: [left + LEFT, base + HIGH + t, left + LEFT, base, left + LEFT + WIDE, base], closed: false });
        for (const d of ticks) (thin.lines.push({ points: [left + x(d), base, left + x(d), base - 0.5 * t], closed: false }), text(dayText(d), left + x(d), base - 1.4 * t));
        // 계단 꼴의 선
        const points: number[] = [left + x(from), y(0)];
        for (const s of spells) points.push(left + x(s.from), points.at(-1)!, left + x(s.from), y(s.load[k]));
        points.push(left + x(to), points.at(-1)!);
        bold.lines.push({ points, closed: false });
        // 가장 많이 선 높이의 점선과 그 값
        for (let d = 0; d < WIDE; d += 1.2 * t) thin.lines.push({ points: [left + LEFT + d, y(most.v), left + LEFT + Math.min(WIDE, d + 0.7 * t), y(most.v)], closed: false });
        const value = k === 'bulk' ? cubic(most.v, pen.unit) : pen.area(most.v);
        thin.texts.push({ text: value, x: left + LEFT - 0.6 * t - (lettering.wide(value) * t) / 2, y: y(most.v), height: t, width: lettering.wide(value) * t });
        thin.texts.push({ text: '0', x: left + LEFT - 1.1 * t, y: base + 0.4 * t, height: t, width: lettering.wide('0') * t });
        const says = `${uiText('가장 많음')} ${peakDays(most.spells, 1)}`;
        const cx = Math.min(LEFT + WIDE - (lettering.wide(says) * t) / 2, Math.max(LEFT + (lettering.wide(says) * t) / 2, x(most.spells[0]!.from)));
        text(says, left + cx, y(most.v) + 1.2 * t);
        sheet.signs!.push(thin, bold);
      },
    },
  }));
}
/** CSV에 더하는 칸의 이름들 */
export const dayHeads = ({ unit }: ScafPen): string[] => ((u) => [u('비계의 동'), u('층이나 방'), u('첫 날'), u('마지막 날'), u('날수'), `${u('넓이 × 서 있는 날수')} (${rentUnit(unit, 2)})`, `${u('비계의 부피')} (${unit.long}³)`, `${u('부피 × 서 있는 날수')} (${rentUnit(unit, 3)})`])(uiText);
type Row = (string | number | null)[];
/** CSV의 줄들. width는 앞의 칸의 수이고 area와 posts와 long과 told는 거기서의 자리다 */
export function dayRows(days: ScafDays | undefined, rooms: ScafRooms | undefined, { unit }: ScafPen, width: number, cols: { lifts: number; long: number; area: number; posts: number; postLong: number; plank: number; told: number }): Row[] {
  const u = uiText;
  const row = (kind: string, own: Partial<Record<keyof typeof cols, string | number | null>>, more: Row): Row => {
    const out: Row = new Array<null>(width).fill(null);
    out[0] = u(kind);
    for (const k of Object.keys(own) as (keyof typeof cols)[]) out[cols[k]] = own[k] ?? null;
    return [...out, ...more];
  };
  const num = (v: number, n: number): number => Number((v / unit.m ** n).toFixed(3));
  const end = (d: Day | undefined): string => (d === undefined || !Number.isFinite(d) ? '' : dayText(d));
  const count = (a: Day, b: Day | undefined): number | null => (b === undefined || !Number.isFinite(b) ? null : b - a + 1);
  const load = (s: ScafSpell['load']) => ({ area: num(s.area, 2), posts: s.posts, postLong: num(s.postLong, 1), plank: num(s.plankArea, 2) });
  return [
    ...(days?.spells ?? []).flatMap((s): Row[] => [
      row('날마다 서 있는 비계', { ...load(s.load), told: days!.most.area?.spells.includes(s) ? u('가장 많음') : '' }, [null, null, dayText(s.from), end(s.to), count(s.from, s.to), null, null, null]),
      ...(s.load.wall > 0 || s.load.bulk > 0 ? [row('날마다 서 있는 안쪽 비계', { area: num(s.load.wall, 2) }, [null, null, dayText(s.from), end(s.to), count(s.from, s.to), null, num(s.load.bulk, 3), null])] : []),
    ]),
    ...(days?.phases ?? []).map((p) => row('층마다 더 올리는 비계', { ...load({ ...p.sum, wall: 0, bulk: 0 }), told: phaseSays(p) }, [p.lump, tierName(p), p.own.length ? dayText(p.own[0]![0]) : '', p.own.length ? end(p.own.at(-1)![1]) : '', p.own.some(([, b]) => !Number.isFinite(b)) ? null : p.own.reduce((n, [a, b]) => n + b - a + 1, 0), num(p.rent, 2), null, null])),
    ...(days?.spells.length ? [row('빌리는 양의 합계', { told: days.least || days.loose ? u('적어도') : '' }, [null, null, null, null, null, num(days.rent.area + days.rent.wall, 2), null, num(days.rent.bulk, 3)])] : []),
    ...(rooms?.rooms ?? []).map((r) => row('안쪽 비계', { lifts: r.why ? null : r.lifts, long: r.why || r.long === undefined ? null : num(r.long, 1), area: r.why || r.face === undefined ? null : num(r.face, 2), told: [u(WAY_WORDS[r.way]), ...(r.why ? [u(ROOM_WHY[r.why])] : [])].join(' · ') }, [null, [r.floor?.name, r.title].filter(Boolean).join(' · '), r.spans.length ? dayText(r.spans[0]![0]) : '', r.spans.length ? end(r.spans.at(-1)![1]) : '', r.spans.length && r.spans.every(([, b]) => Number.isFinite(b)) ? r.spans.reduce((n, [a, b]) => n + b - a + 1, 0) : null, null, r.why || r.bulk === undefined ? null : num(r.bulk, 3), null])),
  ];
}
