/**
 * 공정표의 표(102차, 순수 — DOM 없음): 일마다의 막대 그림, 주마다의 부재와 물량과 금액, 살펴볼 것들. 셈은 planjobs.ts, 칸은 kindcell.ts, 칸을 늘어놓는 것은 joinerysheet.ts layCells.
 *
 * - 막대: 세우는 일은 속이 빈 막대, 철거는 빗금, 부재를 세우지 않는 일은 가운데 선, 마일스톤은 마름모다. 세로줄은 월요일(자리가 없으면 달의 첫날)이다
 * - 하는 일이 없는 주는 적지 않는다. 합계는 적은 수를 더한 것이다. 금액은 주마다 물량 내역서와 같은 단가와 끝수로 셈한다
 * - 살펴볼 것이 없으면 그 표를 두지 않는다. 앱은 어느 것이 틀렸다고 하지 않고, 무엇을 보고 그렇게 말하는지를 머리에 적는다
 */
import type { ExpressId } from '../contracts';
import { billRows, costOf, unitsOf, type BillPart, type Ledger, type Units } from './bill';
import { DIM } from './chains';
import { fmtCount, fmtNum } from './format';
import { layCells, widthFor, wrapped, type Cell, type Room } from './joinerysheet';
import { kindCell } from './kindcell';
import { money, sumOf, type Cash } from './money';
import { FLAWS, KIND_WORDS, KINDS, type Job, type Task } from './planbook';
import { calendarsOf, hasRest, restText, type Calendar } from './plancal';
import { dayText, weekOf, type Day, type Tie } from './plandays';
import type { Floating, PlanElement, PlanFound } from './planjobs';
import type { Paced, PlanCut, PlanLine } from './plancut';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { plaque } from './climbmarks';

export const JOB_WORDS: Readonly<Record<Job, string>> = { build: '세움', remove: '철거', none: '부재 없음' };
export const TIE_NAMES: Readonly<Record<Tie, string>> = { FS: '끝난 뒤 시작', SS: '시작한 뒤 시작', FF: '끝난 뒤 끝', SF: '시작한 뒤 끝' };
const LAYER = 'IfcTask';
/** 하는 일과 비고를 꺾는 너비, 막대 그림에서 일의 이름을 꺾는 너비(글자 높이의 배수) */
const REMARK = 34;
const NAME = 26;
const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const five = (v: number): number => Number(v.toPrecision(5));

/** 살펴볼 것의 표 하나 */
export interface Trouble {
  key: 'backward' | 'floating' | 'free' | 'shared' | 'undone' | 'empty' | 'flaw';
  title: string;
  count: string;
  heads: string[];
  rows: { cells: string[]; ids: ExpressId[]; task?: Task; start?: Day; end?: Day; count?: number; floor?: string }[];
}
export interface WeekRow {
  day: Day;
  tasks: string;
  built: number;
  removed: number;
  concrete: number;
  mold: number;
  cost?: number;
  sum?: number;
  ids: ExpressId[];
}

/** 콘크리트를 치는 날 하나(130차 — pourjobs.ts): 구획의 이름들과 부피(m³) */
export interface PourDay {
  day: string;
  names: string[];
  volume: number;
  trucks?: number;
}
export class PlanBoard {
  readonly units: Units;
  readonly weeks: WeekRow[];
  readonly total: { built: number; removed: number; concrete: number; mold: number; cost?: number };
  /** 날을 모르거나 어느 일에도 없어 싣지 못한 것 */
  readonly left: { concrete: number; mold: number; count: number };
  readonly troubles: Trouble[];
  readonly priced: boolean;
  private readonly cash: Cash;
  private readonly k: number;
  /** 일마다의 달력(104차) */
  private readonly calOf: (t: Task) => Calendar | undefined;
  constructor(readonly found: PlanFound, private readonly unit: { name: string; toMetre: number }, private readonly ledger: Ledger = {}, private readonly files: readonly string[] = [], readonly pours: readonly PourDay[] = []) {
    const k = (this.k = this.unit.toMetre > 0 && Number.isFinite(this.unit.toMetre) ? this.unit.toMetre : 1);
    this.units = unitsOf(found.site.bill, k);
    this.calOf = calendarsOf(found.plan);
    this.cash = ledger.cash ?? {};
    const costs = found.weeks.map((w) => this.costIn(w.parts));
    this.priced = costs.some((c) => c !== undefined);
    let sum = 0;
    this.weeks = found.weeks.map((w, i): WeekRow => {
      if (this.priced) sum = sumOf([sum, costs[i] ?? 0]);
      return { day: w.day, tasks: w.tasks.map((t) => t.name).join(' · '), built: w.built.length, removed: w.removed.length, concrete: this.volume(w.concrete), mold: this.area(w.mold), ...(this.priced ? { cost: costs[i] ?? 0, sum } : {}), ids: [...w.built, ...w.removed] };
    });
    const add = (key: 'built' | 'removed' | 'concrete' | 'mold'): number => Number(this.weeks.reduce((s, w) => s + w[key], 0).toFixed(9));
    this.total = { built: add('built'), removed: add('removed'), concrete: add('concrete'), mold: add('mold'), ...(this.priced ? { cost: sum } : {}) };
    const { free, loose } = found;
    this.left = { concrete: this.volume(loose.concrete + free.reduce((s, e) => s + e.concrete, 0)), mold: this.area(loose.mold + free.reduce((s, e) => s + e.mold, 0)), count: loose.built.length + free.length };
    this.troubles = this.look();
  }
  private volume(v: number): number {
    return five(v / this.units.volume.toSI);
  }
  private area(v: number): number {
    return five(v / this.units.area.toSI);
  }
  private costIn(parts: readonly BillPart[]): number | undefined {
    if (!parts.length) return undefined;
    const { sum, priced } = costOf(billRows({ parts: [...parts], density: this.found.site.bill.density, floors: this.found.site.bill.floors }, this.units, { ...this.ledger, floors: false }));
    return priced ? sum : undefined;
  }
  /** 부재 하나의 이름 */
  private markOf(id: ExpressId): string {
    return this.found.site.at.get(id)?.mark ?? `#${id}`;
  }
  /** 번호마다 몇 개인지 */
  private marks(ids: Iterable<ExpressId>): string {
    const by = new Map<string, number>();
    for (const id of ids) ((m) => by.set(m, (by.get(m) ?? 0) + 1))(this.markOf(id));
    return [...by].sort(([a], [b]) => natural.compare(a, b)).map(([m, n]) => (n > 1 ? `${m} ×${fmtCount(n)}` : m)).join(' · ');
  }
  /** 앞선 일과의 관계의 글 */
  static tie(tie: Tie, lag?: number | null): string {
    return ((n) => `${uiText(TIE_NAMES[tie])}${lag ? ` (${uiText(lag > 0 ? `지연 ${n}일` : `앞당김 ${n}일`)})` : ''}`)(fmtNum(Number(Math.abs(lag ?? 0).toFixed(2))));
  }

  private look(): Trouble[] {
    const { found } = this;
    const u = uiText;
    const out: Trouble[] = [];
    const put = (t: Trouble): void => void (t.rows.length && out.push(t));
    const floorOf = (e: PlanElement | undefined): string => e?.floor?.name ?? u('층 없음');
    put({ key: 'backward', title: u('앞선 일보다 먼저 하는 일'), count: u(`모두 ${fmtCount(found.backward.length)}개`), heads: [u('일'), u('시작'), u('끝'), u('이른 날 수'), u('앞뒤 관계'), u('앞선 일')], rows: found.backward.map((b) => ({ cells: [b.task.name, dayText(b.task.start!), dayText(b.task.end!), fmtCount(b.days), PlanBoard.tie(b.tie, b.lag), `${b.before.name} (${dayText(b.before.start!)} ~ ${dayText(b.before.end!)})`], ids: [...(found.of.get(b.task.id) ?? [])], task: b.task, start: b.task.start!, end: b.task.end!, count: b.days })) });
    // 같은 번호가 같은 층에서 같은 날 뜨면 한 줄이다
    const groups = new Map<string, Floating[]>();
    for (const f of found.floating) ((key) => (groups.get(key) ?? groups.set(key, []).get(key)!).push(f))(JSON.stringify([this.markOf(f.id), floorOf(found.site.at.get(f.id)), f.from, f.to, f.bare]));
    put({
      key: 'floating', title: u('받치는 것보다 먼저 서는 부재'), count: u(`부재 ${fmtCount(found.floating.length)}개`), heads: [u('부재'), u('층'), u('개수'), u('이날부터'), u('이날까지'), u('그날 없는 받치는 것')],
      rows: [...groups.values()].map((l) => ({ cells: [this.markOf(l[0]!.id), floorOf(found.site.at.get(l[0]!.id)), fmtCount(l.length), dayText(l[0]!.from), l[0]!.to === undefined ? u('끝까지') : dayText(l[0]!.to), `${l[0]!.bare ? '' : `${u('일부만 있음')}: `}${this.marks(new Set(l.flatMap((f) => f.need)))}`], ids: l.map((f) => f.id), start: l[0]!.from, ...(l[0]!.to === undefined ? {} : { end: l[0]!.to }), count: l.length, floor: floorOf(found.site.at.get(l[0]!.id)) })),
    });
    const free = new Map<string, PlanElement[]>();
    const rank = new Map(found.site.floors.map((f, i) => [f.key, i]));
    for (const e of [...found.free].sort((a, b) => (rank.get(a.floor?.key ?? '') ?? Infinity) - (rank.get(b.floor?.key ?? '') ?? Infinity) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind))) ((key) => (free.get(key) ?? free.set(key, []).get(key)!).push(e))(`${e.floor?.key ?? ''} ${e.kind}`);
    if (found.plan.tasks.length) put({ key: 'free', title: u('어느 일에도 들지 않은 부재'), count: u(`부재 ${fmtCount(found.free.length)}개`), heads: [u('층'), u('부재의 갈래'), u('개수'), u('번호')], rows: [...free.values()].map((l) => ({ cells: [floorOf(l[0]), u(KIND_WORDS[l[0]!.kind]), fmtCount(l.length), this.marks(l.map((e) => e.id))], ids: l.map((e) => e.id), count: l.length, floor: floorOf(l[0]) })) });
    const shared = new Map<string, { tasks: Task[]; ids: ExpressId[] }>();
    for (const { id, tasks } of found.shared) ((key) => (shared.get(key) ?? shared.set(key, { tasks, ids: [] }).get(key)!).ids.push(id))(tasks.map((t) => t.id).join('\n'));
    put({ key: 'shared', title: u('두 일 이상에 든 부재'), count: u(`부재 ${fmtCount(found.shared.length)}개`), heads: [u('일'), u('개수'), u('번호')], rows: [...shared.values()].map((s) => ({ cells: [s.tasks.map((t) => t.name).join(' · '), fmtCount(s.ids.length), this.marks(s.ids)], ids: s.ids, count: s.ids.length })) });
    if (found.undone.length) put({ key: 'undone', title: u('세우기를 마치기 전에 철거하는 부재'), count: u(`부재 ${fmtCount(found.undone.length)}개`), heads: [u('개수'), u('번호')], rows: [{ cells: [fmtCount(found.undone.length), this.marks(found.undone)], ids: found.undone, count: found.undone.length }] });
    put({ key: 'empty', title: u('부재가 없는 일'), count: u(`모두 ${fmtCount(found.empty.length)}개`), heads: [u('일'), u('시작'), u('끝')], rows: found.empty.map((t) => ({ cells: [t.name, t.start === undefined ? '-' : dayText(t.start), t.end === undefined ? '-' : dayText(t.end)], ids: [], task: t, ...(t.start === undefined ? {} : { start: t.start }), ...(t.end === undefined ? {} : { end: t.end }) })) });
    put({ key: 'flaw', title: u('날짜를 쓸 수 없는 일'), count: u(`모두 ${fmtCount(found.flaws.length)}개`), heads: [u('일'), u('까닭'), u('개수')], rows: found.flaws.map(({ task: t, flaw }) => ({ cells: [t.name, u(FLAWS[flaw]), fmtCount(found.of.get(t.id)?.length ?? 0)], ids: [...(found.of.get(t.id) ?? [])], task: t, count: found.of.get(t.id)?.length ?? 0 })) });
    return out;
  }

  notes(): string[] {
    const { found, units } = this;
    const u = uiText;
    const n = fmtCount;
    const { plan } = found;
    return [
      u(plan.from === 'file' ? '일정: 파일에 든 일(IfcTask)' : plan.from === 'csv' ? '일정: CSV에서 읽은 일' : '일정: 이 앱에서 넣은 일') + (plan.name ? ` (${plan.name})` : ''),
      ...(found.range ? [u(`${dayText(found.range.from)}부터 ${dayText(found.range.to)}까지, 일 ${n(plan.tasks.length)}개입니다. 끝나는 날도 일하는 날이고, 주는 월요일부터입니다. 하는 일이 없는 주는 적지 않았습니다.`)] : []),
      ...(plan.rest ? [`${u('쉬는 날:')} ${restText(plan.rest)}`] : []),
      ...(plan.calendars ?? []).flatMap((c) => ((l) => (l.length ? [`${u('달력')} ${c.name}: ${hasRest(c) ? restText(c) : u('쉬는 날 없음')} — ${l.map((t) => t.name).join(' · ')}`] : []))(plan.tasks.filter((t) => t.cal === c.name))),
      u(plan.spread ? (found.rested ? '물량과 금액은 쉬는 날을 뺀 일하는 날에 고르게 나눠 실었습니다. 부재의 수는 일이 끝나는 주에 셌습니다.' : '물량과 금액은 일하는 날(쉬는 날까지 달력의 날)에 고르게 나눠 실었습니다. 부재의 수는 일이 끝나는 주에 셌습니다.') : '부재와 물량과 금액은 그 부재의 일이 끝나는 주에 실었습니다. 한 부재에 세우는 일이 여럿이면 마지막에 끝나는 일입니다.'),
      u('콘크리트와 거푸집은 거푸집 넓이표에서 거푸집을 대는 재료의 것이고, 금액은 물량 내역서에 넣은 단가로 셈했습니다. 철거하는 부재의 물량은 넣지 않았습니다.'),
      ...(this.left.count ? [u(`어느 일에도 들지 않았거나 날을 모르는 부재 ${n(this.left.count)}개는 싣지 못했습니다: 콘크리트 ${fmtNum(this.left.concrete)} ${units.volume.symbol}, 거푸집 ${fmtNum(this.left.mold)} ${units.area.symbol}`)] : []),
      ...(found.floating.length || found.unheld ? [u('받치는 것은 형상에서 밑면이나 옆면이 닿은 부재입니다(틈 10 mm까지). 부재의 일이 끝난 날에 받치는 부재의 일이 아직 시작하지 않은 것만 적었고, 동바리와 가설재는 모릅니다. 구조를 셈한 것이 아닙니다.')] : []),
      ...(found.unheld ? [u(`밑에 닿은 것을 찾지 못한 부재 ${n(found.unheld)}개는 보지 못했습니다. 기초처럼 땅에 놓인 것이 여기 듭니다.`)] : []),
      ...(found.unsure ? [u(`날짜나 지연을 알 수 없어 앞뒤를 견주지 못한 것이 ${n(found.unsure)}개 있습니다.`)] : []),
      ...(found.weekend.length ? [`${u(found.rested ? '쉬는 날에 시작하거나 끝나는 일:' : '토요일이나 일요일에 시작하거나 끝나는 일:')} ${found.weekend.map((t) => t.name).join(' · ')}`] : []),
      ...(found.resting.length ? [`${u('쉬는 날에만 하는 일:')} ${found.resting.map((t) => t.name).join(' · ')}`] : []),
      ...(found.missing ? [u(`골라서 이은 부재 가운데 ${n(found.missing)}개는 이 파일에 없습니다.`)] : []),
      ...(this.files.length ? [`${u('함께 센 겹친 파일:')} ${this.files.join(' · ')}`] : []),
    ];
  }

  private cells(pen: Lettering, { w: wide, h: high }: Room): Cell[] {
    const id = this.found.site.elements[0]!.id;
    const t = DIM * pen.size;
    const most = Math.max(4, Math.floor(Math.min(high, 400 * t) / t / 1.75 - 8));
    const more = (mark: string): string => ((tail) => (mark.endsWith(tail) ? mark : mark + tail))(` ${uiText('(이어서)')}`);
    const out: Cell[] = this.bars(pen, wide, most);
    const table = (mark: string, count: string, heads: readonly string[], list: readonly string[][]): void => {
      // 처음과 끝의 긴 글은 꺾어 밑의 줄에 잇는다
      const rows = list.flatMap((words) => {
        const [first, last] = [wrapped(words[0]!, NAME, pen.wide), words.length > 1 && words.at(-1) ? wrapped(words.at(-1)!, REMARK, pen.wide) : ['']];
        return Array.from({ length: Math.max(first.length, last.length) }, (_, i) => [first[i] ?? '', ...words.slice(1, -1).map((w) => (i ? '' : w)), ...(words.length > 1 ? [last[i] ?? ''] : [])]);
      });
      for (let i = 0; i < rows.length; i += most) out.push(kindCell({ id, layer: LAYER, plate: (...at) => plaque(...at), art: null, rows: [], mark: i ? more(mark) : mark, count: i ? '' : count, heads, fold: 11, lines: rows.slice(i, i + most).map((words) => ({ words })) }, pen));
    };
    const { total, priced } = this;
    if (this.weeks.length) {
      const line = (name: string, r: Pick<WeekRow, 'built' | 'removed' | 'concrete' | 'mold' | 'cost' | 'sum'>, last: string): string[] => [name, fmtCount(r.built), fmtNum(r.concrete), fmtNum(r.mold), ...(total.removed ? [fmtCount(r.removed)] : []), ...(priced ? [money(r.cost ?? 0, this.cash), r.sum === undefined ? '' : money(r.sum, this.cash)] : []), last];
      table(uiText('주마다의 물량'), uiText(`모두 ${fmtCount(this.weeks.length)}주`), this.weekHeads(), [...this.weeks.map((w) => line(this.weekName(w.day), w, w.tasks)), line(uiText('합계'), total, '')]);
    }
    if (this.pours.length) table(uiText('콘크리트를 치는 날'), uiText(`모두 ${fmtCount(this.pours.length)}일`), [uiText('날짜'), `${uiText('콘크리트')} (${this.units.volume.symbol})`, uiText('차의 수'), uiText('구획')], this.pours.map((p) => [p.day, fmtNum(this.volume(p.volume)), p.trucks === undefined ? '' : fmtCount(p.trucks), p.names.join(' · ')]));
    for (const x of this.troubles) table(x.title, x.count, x.heads, x.rows.map((r) => r.cells));
    return out;
  }
  /** 주의 이름. 해가 바뀌는 주는 끝나는 날에도 해를 적는다 */
  weekName(day: Day): string {
    const [a, b] = [dayText(day), dayText(day + 6)];
    return `${a} ~ ${a.slice(0, 4) === b.slice(0, 4) ? b.slice(5) : b}`;
  }
  weekHeads(): string[] {
    const { volume, area } = this.units;
    return [uiText('주'), uiText('끝나는 부재'), `${uiText('콘크리트')} (${volume.symbol})`, `${uiText('거푸집')} (${area.symbol})`, ...(this.total.removed ? [uiText('철거하는 부재')] : []), ...(this.priced ? [uiText('금액'), uiText('금액의 누계')] : []), uiText('하는 일')];
  }

  /** 일마다의 막대 그림 */
  private bars(pen: Lettering, wide: number, most: number): Cell[] {
    const { range, plan, site } = this.found;
    if (!range) return [];
    const id = site.elements[0]!.id;
    const t = DIM * pen.size;
    const pad = 0.6 * t;
    const len = (s: string): number => pen.wide(s) * t;
    const flawed = new Set(this.found.flaws.map((f) => f.task));
    const tasks = plan.tasks.filter((x) => !flawed.has(x)).map((x) => ({ x, name: wrapped(x.name, NAME, pen.wide), when: (x.start === x.end ? dayText(x.start!) : `${dayText(x.start!)} ~ ${dayText(x.end!)}`) + ((cal) => (cal && !x.point ? ` (${uiText(`${fmtCount(cal.works(x.start!, x.end!))}일`)})` : ''))(this.calOf(x)) }));
    const left = tasks.reduce((m, r) => r.name.reduce((k, s) => Math.max(k, len(s)), m), 6 * t) + 1.2 * t;
    const mid = tasks.reduce((m, r) => Math.max(m, len(r.when)), 0) + 1.2 * t;
    const [from, to] = [weekOf(range.from), weekOf(range.to) + 7];
    // 용지의 너비를 채운다. 끝없는 자리(DXF · 한 장)에서는 하루가 글자 하나의 폭이고 적어도 60자, 많아야 240자다
    const span = Number.isFinite(wide) ? Math.max(20 * t, wide - left - mid - 2 * pad) : Math.min(240, Math.max(60, to - from)) * t;
    const step = span / (to - from);
    // 세로줄: 월요일마다, 자리가 없으면 달의 첫날마다, 그것도 없으면 해마다
    const marks: { day: Day; text: string }[] = [];
    const monthly = step * 7 < 2.6 * t;
    const yearly = monthly && step * 30 < 4.4 * t;
    for (let d = from; d < to; d += monthly ? 1 : 7) {
      const s = dayText(d);
      if (yearly ? s.endsWith('-01-01') : !monthly || s.endsWith('-01')) marks.push({ day: d, text: yearly ? s.slice(0, 4) : monthly ? s.slice(0, 7) : s.slice(5) });
      // 달과 해만 적을 때는 다음 달로 건너뛴다
      if (monthly && !yearly && s.endsWith('-01')) d += 26;
      else if (yearly && s.endsWith('-01-01')) d += 363;
    }
    const out: Cell[] = [];
    let i = 0;
    while (i < tasks.length) {
      let [j, lines] = [i, 0];
      while (j < tasks.length && (j === i || lines + tasks[j]!.name.length <= most)) lines += tasks[j++]!.name.length;
      const rows = tasks.slice(i, j);
      const mark = uiText('일정') + (i ? ` ${uiText('(이어서)')}` : '');
      const count = i ? '' : uiText(`일 ${fmtCount(plan.tasks.length)}개`);
      const w = left + mid + span + 2 * pad;
      out.push({
        key: 'bars', w, head: 2.4 * t, tall: 0, drop: 0, foot: (lines + 1.4) * 1.75 * t + 2 * pad, marked: false, alone: true,
        put: (sheet, x, top, _base, _floor, low) => {
          const sign: NonNullable<PlanCut['signs']>[number] = { id, layer: LAYER, lines: [], texts: [] };
          const line = (points: number[], closed = false): void => void sign.lines.push({ points, closed } satisfies PlanLine);
          const text = (s: string, at: number, y: number): void => void sign.texts.push({ text: s, x: at + len(s) / 2, y, height: t, width: len(s), left: true });
          line([x, low, x + w, low, x + w, top, x, top], true);
          const cut = top - 2.4 * t;
          line([x, cut, x + w, cut]);
          sign.lines.push(plaque(x + pad + len(mark) / 2 + 0.8 * t, cut + 1.2 * t, len(mark), t));
          text(mark, x + pad + 0.8 * t, cut + 1.2 * t);
          if (count) text(count, x + w - pad - len(count), cut + 1.2 * t);
          const x0 = x + pad + left + mid;
          const at = (d: Day): number => x0 + (d - from) * step;
          let y = cut - pad;
          const floor = y - (lines + 1.2) * 1.75 * t;
          text(uiText('일'), x + pad, y - 0.875 * t);
          text(uiText('날짜'), x + pad + left, y - 0.875 * t);
          let free = -Infinity;
          for (const m of marks) {
            const mx = at(m.day);
            line([mx, y - 1.75 * t, mx, floor]);
            if (mx < free || mx + len(m.text) > x0 + span) continue;
            text(m.text, mx, y - 0.875 * t);
            free = mx + len(m.text) + 0.5 * t;
          }
          y -= 1.75 * t;
          line([x + pad, y, x0 + span, y]);
          for (const { x: task, name, when } of rows) {
            const tall = name.length * 1.75 * t;
            name.forEach((s, k) => text(s, x + pad, y - (k + 0.5) * 1.75 * t));
            text(when, x + pad + left, y - 0.875 * t);
            const [a, b, c] = [at(task.start!), at(task.end! + 1), y - tall / 2];
            const h = 0.45 * t;
            if (task.point) line([a, c, a + h, c + h, a + 2 * h, c, a + h, c - h], true);
            else if (task.job === 'none') line([a, c, b, c]), line([a, c - h, a, c + h]), line([b, c - h, b, c + h]);
            else {
              line([a, c - h, b, c - h, b, c + h, a, c + h], true);
              if (task.job === 'remove') for (let s = a; s < b - 1e-9; s += Math.max(2 * h, (b - a) / 200)) ((e) => line([s, c - h, e, c - h + (e - s)]))(Math.min(b, s + 2 * h));
            }
            y -= tall;
            line([x + pad, y, x0 + span, y]);
          }
          sheet.signs!.push(sign);
        },
      });
      i = j;
    }
    return out;
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    return layCells(this.cells(pen, room), { id: this.found.site.elements[0]!.id, layer: LAYER, notes: this.notes() }, this.k, pen, room);
  }
  /** CSV: 주마다, 일마다, 살펴볼 것마다 한 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { volume, area } = this.units;
    const { found } = this;
    const names = new Map(found.plan.tasks.map((t) => [t.id, t.name]));
    const flawed = new Set(found.flaws.map((f) => f.task));
    const day = (d: Day | undefined): string => (d === undefined ? '' : dayText(d));
    const named = found.plan.tasks.some((t) => t.cal !== undefined);
    return [
      [u('구분'), u('이름'), u('층'), u('시작'), u('끝'), u('하는 일'), u('개수'), `${u('콘크리트')} (${volume.symbol})`, `${u('거푸집')} (${area.symbol})`, u('철거하는 부재'), u('금액'), u('금액의 누계'), u('비고'), ...(found.rested ? [u('일하는 날의 수')] : []), ...(named ? [u('달력')] : [])],
      ...this.weeks.map((w) => [u('주'), this.weekName(w.day), '', dayText(w.day), dayText(w.day + 6), '', w.built, w.concrete, w.mold, w.removed || null, w.cost ?? null, w.sum ?? null, w.tasks]),
      ...(this.weeks.length ? [[u('합계'), '', '', '', '', '', this.total.built, this.total.concrete, this.total.mold, this.total.removed || null, this.total.cost ?? null, null, '']] : []),
      ...found.plan.tasks.map((t) => {
        const ids = found.of.get(t.id) ?? [];
        const sum = (key: 'concrete' | 'mold'): number => ids.reduce((s, id) => s + (found.site.at.get(id)?.[key] ?? 0), 0);
        return [u('일'), t.name, '', day(t.start), day(t.end), u(JOB_WORDS[t.job]), ids.length, t.job === 'build' ? this.volume(sum('concrete')) : null, t.job === 'build' ? this.area(sum('mold')) : null, null, null, null, t.before.map((b) => `${names.get(b.id) ?? b.id} ${PlanBoard.tie(b.tie, b.lag)}`).join(' · '), ...(found.rested ? [flawed.has(t) || t.point ? null : (this.calOf(t)?.works(t.start!, t.end!) ?? null)] : []), ...(named ? [t.cal ?? ''] : [])];
      }),
      ...this.pours.map((p) => [u('콘크리트를 치는 날'), p.names.join(' · '), '', p.day, p.day, '', p.names.length, this.volume(p.volume), null, null, null, null, p.trucks === undefined ? '' : u(`차 ${fmtCount(p.trucks)}대`)]),
      ...this.troubles.flatMap((x) => x.rows.map((r) => [x.title, r.task?.name ?? r.cells[0]!, r.floor ?? '', day(r.start), day(r.end), '', r.count ?? null, null, null, null, null, null, r.cells.slice(1).join(' · ')])),
    ];
  }
}
