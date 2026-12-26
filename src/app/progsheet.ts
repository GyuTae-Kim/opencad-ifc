/**
 * 기성 내역서와 진도의 표(110차, 순수 — DOM 없음): 공종과 층의 금액, 층과 재료마다의 전체 · 지난번까지 · 이번 · 누계 · 남은 것, 날마다의 누계 그래프, 층마다의 평면, 일정과 견준 것, 바뀐 부재. 셈은 progjobs.ts, 칸은 kindcell.ts와 thermsheet.ts tableCells.
 *
 * - 어느 규격의 기성 서식도 아니다. 앱은 표시한 대로 셈할 뿐 정말 했는지는 모른다고 종이에 적는다
 * - 재료마다 한 줄이다: 단가를 매긴 것(m³ · m² · t …)이고, 단가가 없으면 물량 내역서의 첫째 양이다. CSV에는 잰 것을 모두 적는다
 * - 합 앞의 「≥」: 단가가 없거나 양을 재지 못한 것이 그 칸에 들어 있다. 무엇인지는 비고와 그 밑의 줄에 적는다
 * - %는 금액의 몫이고, 금액이 하나도 없으면 마친 부재의 수다. 0.1 %까지 버려 적는다: 덜 한 것을 100 %로 적지 않는다
 * - 마감한 회차를 다시 뽑으면 떠 둔 값을 그대로 적는다(111차 — progpaper.ts): 다시 셈하지 않는다. 층의 평면과 부재마다의 목록은 없다
 * - 평면은 벽과 기둥처럼 선 부재의 자리에 상태마다의 무늬를 넣은 것이고, 용지에 들게 줄인 그림이라 축척이 없다. 많이 한 것일수록 짙고, 빗금의 쪽과 사이도 달라 흑백에서도 갈린다. 그 층에 나온 상태의 뜻을 그림 밑에 적는다(110차 검토). 바닥판과 보는 표와 모형에서 본다
 */
import type { ModelIndexData } from '../contracts';
import { patchesOf } from './areagauge';
import type { Skip } from './bill';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { fmtCount, fmtNum } from './format';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import { money, priceText } from './money';
import { dayOf, dayText, type Day } from './plandays';
import { loopsIn } from './planarea';
import type { Paced, PlanCut, PlanLine } from './plancut';
import type { Closing } from './progbook';
import { minus, type Pace, type ProgElement, type ProgFound, type ProgLine, type State, STATES, type Sums, sumsOf } from './progjobs';
import { type Sheet, type SheetLine, sheetOf, sheetOfPast } from './progpaper';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { boxOf, type Box } from './shelf';
import { tableCells, type Table } from './thermsheet';
import { BillBoard } from './billsheet';
import { ServiceBoard } from './servicesheet';

const LAYER = 'IfcTask';
export const STATE_WORDS: Readonly<Record<State, string>> = { done: '지난번까지 마친 것', now: '이번에 마친 것', part: '일부만 한 것', left: '남은 부재' };
const PACE_WORDS: Readonly<Record<Pace, string>> = { late: '늦음', over: '늦게 마침', early: '이르게 마침', right: '제날에 마침', doing: '하는 중', ahead: '시작하는 날 전에 함', wait: '시작 전' };
const SKIPPED: Readonly<Record<Skip, string>> = { price: '값 없음', measure: '재지 못함', density: '밀도 없음', currency: '화폐가 다름' };
/** 상태마다의 무늬: 종이에서의 짙기, DXF의 색(3D의 막대와 같은 파랑 · 초록 · 노랑), 빗금의 쪽과 사이(글자 높이의 배수). 남은 부재는 비운다 */
const LOOKS: Readonly<Record<Exclude<State, 'left'>, { tone: number; color: number; slope?: 1 | -1; gap?: number }>> = { done: { tone: 0.42, color: 150 }, now: { tone: 0.76, color: 112, slope: 1, gap: 0.4 }, part: { tone: 0.94, color: 40, slope: -1, gap: 0.8 } };
/** 평면을 줄여 보는 배수들 */
const FOLDS = [1, 2, 4, 5, 10, 20, 40, 100, 200];
/** 한 줄에 적을 이름의 수 */
const NAMES = 24;
const pct = (part: number, all: number): string => (all ? `${fmtNum(Math.floor((part / all) * 1000 + 1e-6) / 10)} %` : '-');

/** 도형(바깥 고리와 구멍들)에 든 45° 빗금의 토막들. 사이의 배수마다 그어 이웃한 도형과 이어진다 */
export function strokesIn(region: readonly (readonly number[])[], slope: 1 | -1, gap: number): number[][] {
  const at = (l: readonly number[], i: number): [number, number] => [l[i % l.length]!, l[(i + 1) % l.length]!];
  const over = (x: number, y: number): number => (y - slope * x) / (gap * Math.SQRT2);
  const [lo, hi] = region.flatMap((l) => l.flatMap((_, i) => (i % 2 ? [] : [over(...at(l, i))]))).reduce<[number, number]>((m, v) => [Math.min(m[0], v), Math.max(m[1], v)], [Infinity, -Infinity]);
  const out: number[][] = [];
  for (let k = Math.ceil(lo); k <= hi; k++) {
    const met: [number, number][] = [];
    for (const l of region)
      for (let i = 0; i < l.length; i += 2) {
        const [p, q] = [at(l, i), at(l, i + 2)];
        const [a, b] = [over(...p), over(...q)];
        if (a < k !== b < k) met.push([p[0] + ((q[0] - p[0]) * (k - a)) / (b - a), p[1] + ((q[1] - p[1]) * (k - a)) / (b - a)]);
      }
    met.sort((p, q) => p[0] - q[0]);
    for (let i = 0; i + 1 < met.length; i += 2) if (met[i + 1]![0] - met[i]![0] > 1e-9) out.push([...met[i]!, ...met[i + 1]!]);
  }
  return out;
}

/** 적은 때(UTC의 글)가 이 기기에서 며칠인지 */
const hereDay = (at: string): Day => ((d) => dayOf(d.getFullYear(), d.getMonth() + 1, d.getDate())!)(new Date(at));
/** 다시 뽑을 회차. site는 그림의 칸에 붙일 번호만 준다 */
export interface Past {
  closing: Closing;
  site: ProgFound['site'];
}
export class ProgBoard {
  readonly sheet: Sheet;
  readonly sums: Sums;
  readonly counts: Record<State, number>;
  /** 재료의 이름은 물량 내역서와 설비 물량표의 것이다 */
  private readonly bill: Pick<BillBoard | ServiceBoard, 'nameOf'>;
  private readonly pipes: Pick<BillBoard | ServiceBoard, 'nameOf'>;
  private readonly main: readonly SheetLine[];
  constructor(from: ProgFound | Past, private readonly unit: ModelIndexData['lengthUnit']) {
    const { site } = from;
    const ledger = { ...site.book, floors: true };
    this.bill = new BillBoard({ ...site.bill, parts: site.parts.filter((p) => !p.svc) }, unit, ledger);
    this.pipes = new ServiceBoard({ ...site.piped, parts: site.parts.filter((p) => p.svc) }, unit, ledger);
    this.sheet = 'closing' in from ? sheetOfPast(from.closing, site.elements[0]?.id ?? 0) : sheetOf(from, this.nameOf);
    this.main = this.sheet.lines.filter((l) => l.main);
    this.sums = sumsOf(this.sheet.lines);
    this.counts = { done: 0, now: 0, part: 0, left: 0 };
    for (const [, ...n] of this.sheet.floors) STATES.forEach((s, i) => (this.counts[s] += n[i]!));
  }
  get empty(): boolean {
    return !this.main.length;
  }
  nameOf = ({ row, name }: Pick<ProgLine, 'row' | 'name'>): string => (row ? (row.svc ? this.pipes : this.bill).nameOf(row) : (name ?? ''));
  private get cash() {
    return this.sheet.cash;
  }
  private say(v: number, least = false): string {
    return `${least ? '≥ ' : ''}${money(v, this.cash)}`;
  }
  private floor(name: string): string {
    return name || uiText('층 없음');
  }
  /** 지난번이 언제인지 */
  get since(): string {
    return this.sheet.since?.[1] ?? uiText('처음');
  }

  /** 금액의 줄 하나: 이름과 전체 · 지난번까지 · 이번 · 누계 · 남은 것 · 누계의 몫 */
  private amounts(name: string, lines: readonly SheetLine[]): string[] {
    const s = sumsOf(lines);
    const { least } = s;
    if (this.sheet.past?.bare) return [name, this.say(s.cum, least.cum)];
    return [name, this.say(s.total, least.total), this.say(s.prev, least.prev), this.say(minus(s.cum, s.prev), least.now), this.say(s.cum, least.cum), this.say(minus(s.total, s.cum), least.total), least.total ? '-' : pct(s.cum, s.total)];
  }
  private remark(l: SheetLine): string {
    return [
      ...(l.gone ? [uiText('이 모형에 이제 없음')] : []),
      // 단가를 하나도 넣지 않은 표에서 줄마다 「값 없음」이라고 되풀이하지 않는다
      ...(this.sheet.priced ? l.skips.map((k) => uiText(SKIPPED[k])) : []),
      ...(l.short ? [uiText('재지 못한 부재가 있음')] : []),
      ...(l.cost?.prevless ? [uiText('지난번에는 금액이 없었음')] : []),
    ].join(' · ');
  }
  tables(): Table[] {
    const u = uiText;
    const n = fmtCount;
    const { sheet, main } = this;
    const { priced, tasks, changed, missing, floors: people, past } = sheet;
    const floors = [...new Set(main.map((l) => l.floor))];
    const trades = [...new Set(main.map((l) => l.trade))].sort((a, b) => Number(!a) - Number(!b) || (a < b ? -1 : 1));
    const traded = trades.some(Boolean);
    const heads = (whole: string, rest: string): string[] => (past?.bare ? [u('누계')] : [u(whole), u('지난번까지'), u('이번'), u('누계'), u(rest), u('누계의 몫')]);
    const q = (v: number): string => fmtNum(v);
    const span = past?.bare ? dayText(sheet.day) : `${this.since} ~ ${dayText(sheet.day)}`;
    const total = people.reduce((s, [, ...c]) => s + c.reduce((a, v) => a + v, 0), 0);
    return [
      ...(priced ? [{ mark: u('기성 금액'), count: span, heads: [traded ? u('공종이나 층') : u('층'), ...heads('전체 금액', '남은 금액')], rows: [
        ...(traded ? trades.map((t) => this.amounts(t || u('공종 없음'), main.filter((l) => l.trade === t))) : []),
        ...(traded && floors.length < 2 ? [] : floors.map((f) => this.amounts(this.floor(f), main.filter((l) => l.floor === f)))),
        this.amounts(u('합계'), main),
      ] }] : []),
      ...(people.length ? [{ mark: u('층마다의 부재'), count: u(`모두 ${n(total)}개`), heads: [u('층'), u('부재'), ...STATES.map((s) => u(STATE_WORDS[s]))], rows: [...people.map(([f, ...c]) => [this.floor(f), n(c.reduce((a, v) => a + v, 0)), ...c.map((v) => n(v))]), ...(people.length > 1 ? [[u('합계'), n(total), ...STATES.map((s) => n(this.counts[s]))]] : [])] }] : []),
      {
        mark: u('층과 재료마다'), count: span,
        heads: [u('재료'), u('층'), ...(traded ? [u('공종')] : []), u('단위'), ...heads('전체 양', '남은 양'), ...(priced ? [...(past?.bare ? [] : [u('단가'), u('이번 금액')]), u('누계 금액')] : []), u('비고')],
        rows: main.map((l) => {
          const cum = l.cost ? money(l.cost.cum, this.cash) : '';
          const first = [l.name, this.floor(l.floor), ...(traded ? [l.trade || u('공종 없음')] : []), l.unit || u('개')];
          if (past?.bare) return [...first, q(l.cum), ...(priced ? [cum] : []), ''];
          return [...first, q(l.total), q(l.prev), q(minus(l.cum, l.prev)), q(l.cum), q(minus(l.total, l.cum)), pct(l.cum, l.total), ...(priced ? [l.cost?.per ? `${priceText(l.cost.price, this.cash)}/${l.cost.per}` : l.cost && !l.gone ? priceText(l.cost.price, this.cash) : '', l.cost ? money(minus(l.cost.cum, l.cost.prev), this.cash) : '', cum] : []), this.remark(l)];
        }),
      },
      ...(tasks?.length ? [{ mark: u('일정과 견준 것'), count: u(`일 ${n(tasks.length)}개`), heads: [u('일'), u('계획의 시작'), u('계획의 끝'), u('부재'), u('마친 것'), u('일부만 한 것'), u('표시가 없는 것'), u('마지막으로 마친 날'), u('견준 것')], rows: tasks.map(([name, start, end, count, done, some, none, last, pace, days]) => [name, dayText(start), dayText(end), n(count), n(done), n(some), n(none), last === null ? '-' : dayText(last), paceText({ pace, days })]) }] : []),
      ...(changed.length ? [{ mark: u('적은 뒤에 양이 바뀐 부재'), count: u(`모두 ${n(changed.length)}개`), heads: [u('번호'), u('층'), u('이름')], rows: changed.map(([mark, floor, name]) => [mark, this.floor(floor), name]) }] : []),
      ...(missing.length ? [{ mark: u('이 모형에 없는 부재의 표시'), count: u(`모두 ${n(missing.reduce((s, m) => s + m[2], 0))}개`), heads: [u('번호'), u('층'), u('개수')], rows: missing.map(([name, floor, count]) => [name, this.floor(floor), n(count)]) }] : []),
    ];
  }
  notes(): string[] {
    const u = uiText;
    const n = fmtCount;
    const { sheet, main } = this;
    const { past, since, told, live, priced } = sheet;
    const list = (names: readonly string[]): string => ((l) => l.slice(0, NAMES).join(' · ') + (l.length > NAMES ? ` … (${n(l.length)})` : ''))([...new Set(names)]);
    const names = (lines: readonly SheetLine[]): string => list(lines.map((l) => l.name));
    const bare = priced ? main.filter((l) => !l.cost && (l.total || l.prev || (past?.bare && l.cum))) : [];
    const short = main.filter((l) => l.short);
    return [
      ...(past ? [u(`${past.name}를 마감할 때(${dayText(hereDay(past.at))})의 양과 금액을 그대로 다시 적은 것입니다. 그 뒤에 고친 표시와 바뀐 모형과 단가는 들지 않았습니다.`), u(past.bare ? '이 회차는 마감할 때 누계만 떠 두어 전체와 지난번까지의 양은 적지 못했습니다.' : '층의 평면과 부재마다의 목록은 떠 두지 않아 없습니다.')] : []),
      u('사용자가 모형에 표시한 대로 셈한 것입니다. 정말 했는지는 앱이 모릅니다. 어느 규격의 기성 서식도 아닙니다.'),
      ...(past?.bare ? [] : [u('양은 물량 내역서와 같은 것에 부재마다의 누계 %를 곱한 것입니다. 이번은 누계에서 지난번까지를 뺀 것이고, 줄었으면 음수입니다.')]),
      ...(told.services ? [u(`배관과 덕트와 기구 같은 설비 ${n(told.services)}개의 양은 설비 물량표와 같은 것입니다.`)] : []),
      ...(told.both ? [u(`물량 내역서와 설비 물량표에 모두 있는 것(관을 덮은 보온) ${n(told.both)}개는 한쪽에서만 셌습니다.`)] : []),
      ...(since?.[0] === 'round' ? [u('지난번까지는 마감할 때의 양과 금액입니다. 마감한 뒤에 고친 표시와 바뀐 모형과 단가의 차이는 이번에 들었습니다.')] : since ? [u('지난번까지는 그날까지로 적은 표시로 지금 셈한 것입니다. 이미 낸 금액과 다를 수 있습니다.')] : []),
      ...(priced ? [u('금액은 물량 내역서와 설비 물량표에 넣은 단가와 할증으로 층마다 셈했습니다. 경비와 부가세는 넣지 않았습니다.')] : [u('단가를 넣지 않아 금액이 없습니다. 단가는 「물량 내역서 저장」과 「설비 물량표 저장」에서 넣습니다.')]),
      ...(bare.length ? [`${u('≥ 금액을 넣지 못한 재료:')} ${names(bare)}`] : []),
      ...(short.length ? [`${u('≥ 재지 못한 부재가 있는 재료:')} ${names(short)}`] : []),
      ...(told.unmeasured.length ? [`${u('양을 하나도 재지 못해 넣지 못한 재료:')} ${list(told.unmeasured)}`] : []),
      ...(told.lost ? [u(`부재에 이제 없는 재료에 적은 표시 ${n(told.lost)}개는 셈하지 않았습니다.`)] : []),
      ...(told.far ? [u(`겹친 파일의 요소 ${n(told.far)}개는 표시할 수 없어 전체에도 넣지 않았습니다.`)] : []),
      ...(live?.prints.size ? [u('층의 평면에는 벽과 기둥처럼 선 부재만 있습니다. 용지에 들게 줄인 그림이라 축척이 없습니다.')] : []),
    ];
  }
  private get id(): number {
    return this.sheet.id;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const put = (mark: string, count: string, art: KindCell['art'], rows: readonly string[] = []): Cell => kindCell({ id: this.id, layer: LAYER, plate: (...at) => plaque(...at), mark, count, rows, heads: [], lines: [], art }, pen);
    const { curve, live } = this.sheet;
    return [
      ...tableCells(this.tables(), { id: this.id, layer: LAYER }, pen, room),
      ...((art) => (art ? [put(uiText('날마다의 누계'), '', art, [uiText(curve.by === 'cost' ? '금액의 몫입니다.' : '부재의 수의 몫입니다.'), ...(curve.plan.length ? [uiText('파선은 일정에 든 부재를 그 일이 끝나는 날에 모두 한 것으로 놓은 것입니다.')] : [])])] : []))(this.graph(pen, room)),
      ...(live?.floors ?? []).flatMap((f): Cell[] => {
        const list = live!.prints.get(f.key);
        if (!list?.length) return [];
        let out!: Cell;
        for (const by of FOLDS) {
          out = put(f.name, '', this.plan(list, pen, by));
          if (out.w <= room.w && out.head + out.tall + out.foot <= room.h) break;
        }
        return [out];
      }),
    ];
  }
  /** 한 층의 선 부재들: 상태마다의 무늬와, 그 밑에 나온 상태의 뜻 */
  private plan(list: readonly { e: ProgElement; segs: readonly number[] }[], pen: Lettering, by: number): KindCell['art'] {
    const pad = DIM * pen.size;
    const { states } = this.sheet.live!;
    const [x0, y0, x1, y1] = list.map((p) => boxOf(p.segs)).reduce<Box>((m, b) => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    const t = pad;
    // 뜻을 적은 줄들: 그림의 너비에 드는 만큼 한 줄에
    const words = STATES.filter((s) => list.some((p) => states.get(p.e) === s)).map((s) => ({ s, text: uiText(STATE_WORDS[s]) })).map((w) => ({ ...w, long: pen.wide(w.text) * t }));
    const wide = words.reduce((m, w) => Math.max(m, 2.8 * t + w.long), Math.max((x1 - x0) / by + 2 * pad, 24 * t));
    let [col, row] = [0, 0];
    const keys = words.map((w) => {
      const full = 2.8 * t + w.long;
      if (col && col + full > wide) [col, row] = [0, row + 1];
      const own = { ...w, x: col, row };
      col += full + 1.4 * t;
      return own;
    });
    /** 도형 하나의 무늬(그림의 m) */
    const paint = (sheet: PlanCut, id: number, s: State, regions: number[][][]): void => {
      if (s === 'left') return;
      const { tone, color, slope, gap } = LOOKS[s];
      (sheet.fills ??= []).push({ id, layer: 'IfcWall', regions, mat: uiText(STATE_WORDS[s]), look: { tone, color, strokes: slope ? regions.flatMap((r) => strokesIn(r, slope, gap! * t)) : [] } });
    };
    return {
      wide, high: (y1 - y0) / by + 2 * pad, below: (1.7 * (row + 1) + 0.2) * t, over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0) / by) / 2, base + pad];
        const go = (l: readonly number[]): number[] => l.map((v, i) => (i % 2 ? (v - y0) / by + dy : (v - x0) / by + dx));
        const rim: NonNullable<PlanCut['signs']>[number] = { id: this.id, layer: 'IfcWall', lines: [], texts: [] };
        for (const { e, segs } of list) {
          const loops = loopsIn(segs);
          rim.lines.push(...loops.map((l): PlanLine => ({ points: go(l), closed: true })));
          paint(sheet, e.id, states.get(e)!, patchesOf(loops).map((p) => p.loops.map(go)));
        }
        const key: typeof rim = { id: this.id, layer: LAYER, lines: [], texts: [] };
        for (const { s, text, long, x: at, row: down } of keys) {
          const [u, v] = [x + at, base - (0.7 + 1.7 * down) * t];
          const chip = [u, v - 0.6 * t, u + 2.2 * t, v - 0.6 * t, u + 2.2 * t, v + 0.6 * t, u, v + 0.6 * t];
          paint(sheet, this.id, s, [[chip]]);
          key.lines.push({ points: chip, closed: true });
          key.texts.push({ text, x: u + 2.8 * t + long / 2, y: v, height: t, width: long, left: true });
        }
        sheet.signs!.push(rim, key);
      },
    };
  }
  /** 날마다의 누계: 한 것은 굵은 계단, 일정은 가는 선 */
  private graph(pen: Lettering, { w }: Room): KindCell['art'] {
    const { curve: { real, plan }, day: until } = this.sheet;
    const all = [...real, ...plan];
    if (!all.length) return null;
    const t = DIM * pen.size;
    const from = all.reduce((m, p) => Math.min(m, p.day), Infinity) - 1;
    const to = Math.max(all.reduce((m, p) => Math.max(m, p.day), -Infinity), until) + 1;
    const [left, high] = [5 * t, 16 * t];
    const wide = Math.min(Number.isFinite(w) ? w - left - 4 * t : 70 * t, 70 * t);
    /** 세로줄: 하루부터 해까지, 글이 겹치지 않는 가장 촘촘한 것 */
    const step = [1, 7, 14, 30, 61, 91, 182, 365, 730, 1826, 3652].find((d) => (wide * d) / (to - from) > 6.5 * t) ?? 7305;
    const [low, top] = [real, plan].flat().reduce<[number, number]>((m, p) => [Math.min(m[0], p.v), Math.max(m[1], p.v)], [0, 1]);
    return {
      wide: left + wide + 3.5 * t, high, below: 2.6 * t, over: 1.6 * t,
      draw: (sheet, x, base, room): void => {
        const x0 = x + (room - left - wide - 3.5 * t) / 2 + left;
        const at = (day: Day, v: number): [number, number] => [x0 + ((day - from) / (to - from)) * wide, base + ((v - low) / (top - low)) * high];
        const thin: NonNullable<PlanCut['signs']>[number] = { id: this.id, layer: LAYER, lines: [], texts: [] };
        const bold: typeof thin = { id: this.id, layer: LAYER, lines: [], texts: [], bold: true };
        const text = (s: string, cx: number, y: number): void => void thin.texts.push({ text: s, x: cx, y, height: t, width: pen.wide(s) * t });
        for (const v of [0, 0.25, 0.5, 0.75, 1]) {
          thin.lines.push({ points: [...at(from, v), ...at(to, v)], closed: false });
          text(`${v * 100} %`, x0 - 2.6 * t, at(from, v)[1]);
        }
        for (let d = from + 1; d <= to; d += step) {
          thin.lines.push({ points: [...at(d, low), ...at(d, top)], closed: false });
          text(dayText(d), at(d, low)[0], base - 1.8 * t);
        }
        const stairs = (list: typeof real, end: Day): number[] => {
          const p: number[] = [...at(Math.min(from, list[0]!.day), 0)];
          let v = 0;
          for (const s of list) (p.push(...at(s.day, v), ...at(s.day, s.v)), (v = s.v));
          return [...p, ...at(Math.max(end, list.at(-1)!.day), v)];
        };
        if (plan.length) (sheet.overhead ??= []).push({ id: this.id, layer: LAYER, lines: [{ points: stairs(plan, to), closed: false }] });
        if (real.length) bold.lines.push({ points: stairs(real, until), closed: false });
        text([...(real.length ? [uiText('굵은 선은 한 것')] : []), ...(plan.length ? [uiText('파선은 일정')] : [])].join(' · '), x0 + wide / 2, base + high + 0.9 * t);
        sheet.signs!.push(thin, ...(bold.lines.length ? [bold] : []));
      },
    };
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    const k = this.unit.toMetre > 0 && Number.isFinite(this.unit.toMetre) ? this.unit.toMetre : 1;
    return layCells(this.cells(pen, room), { id: this.id, layer: LAYER, notes: this.notes() }, k, pen, room);
  }
  /** CSV: 층과 재료와 잰 것마다, 부재마다, 일마다, 날마다의 누계 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { lines, tasks, curve, live, past } = this.sheet;
    type Line = (string | number | null)[];
    const heads = [u('구분'), u('층'), u('공종'), u('재료'), u('단위'), u('전체 양'), u('지난번까지'), u('이번'), u('누계'), u('남은 양'), `${u('누계의 몫')} (%)`, u('단가'), u('단가의 단위'), u('전체 금액'), u('지난번까지 금액'), u('이번 금액'), u('누계 금액'), u('번호'), u('이름'), 'GlobalId', u('상태'), u('일'), u('시작'), u('끝'), u('부재'), u('마친 것'), u('표시가 없는 것'), u('비고')];
    const none = (n: number): null[] => Array.from({ length: n }, () => null);
    const share = (a: number, b: number): number | null => (b ? Math.floor((a / b) * 1000 + 1e-6) / 10 : null);
    const known = (v: number): number | null => (past?.bare ? null : v);
    return [
      heads,
      ...lines.map((l): Line => [u('층과 재료마다'), l.floor, l.trade, l.name, l.unit || u('개'), known(l.total), known(l.prev), known(minus(l.cum, l.prev)), l.cum, known(minus(l.total, l.cum)), share(l.cum, l.total), ...(l.cost ? [l.gone || past?.bare ? null : l.cost.price, l.cost.per, known(l.cost.total), known(l.cost.prev), known(minus(l.cost.cum, l.cost.prev)), l.cost.cum] : none(6)), ...none(10), this.remark(l)]),
      ...(live?.elements ?? []).map((e): Line => [u('부재마다'), e.floor?.name ?? '', '', '', '', ...none(12), e.mark, e.name, e.key, u(STATE_WORDS[live!.states.get(e)!]), ...none(6), e.systems?.length ? `${u('계통')}: ${e.systems.map((x) => x || u('이름 없는 계통')).join(' / ')}` : '']),
      ...(tasks ?? []).map(([name, start, end, count, done, , left, , pace, days]): Line => [u('일마다'), '', '', '', '', ...none(16), name, dayText(start), dayText(end), count, done, left, paceText({ pace, days })]),
      ...curve.real.map((p): Line => [u('날마다의 누계'), '', '', '', '%', null, null, null, Math.round(p.v * 1e4) / 100, null, null, ...none(11), dayText(p.day), ...none(4), '']),
    ];
  }
}
/** 일정과 견준 말 */
export const paceText = ({ pace, days }: { pace: Pace; days: number }): string => (days ? `${uiText(PACE_WORDS[pace])} (${uiText(`${fmtCount(days)}일`)})` : uiText(PACE_WORDS[pace]));
