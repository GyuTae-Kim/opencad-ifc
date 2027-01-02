/**
 * 물량 내역서와 견적(93차 · 99차, 순수 — DOM 없음): 재료마다 부피 · 넓이 · 길이 · 무게 · 개수를 한 줄씩, 어느 표의 어느 번호에서 온 것인지와 함께 적는다. 모으는 것은 billjobs.ts, 더하고 매기는 것은 bill.ts, 돈의 셈은 money.ts, 장부는 billprices.ts, 쪽에 놓는 법은 방 마감표(roomsheet.ts)와 같다.
 *
 * - 설비 물량표(94차 — servicesheet.ts)도 같은 표다: 낱말과 머리의 글만 다르다(ListBoard)
 * - 축척이 없는 표다: 글자 2.5 mm, 넓으면 글 칸을 좁혀 꺾고, 그래도 넘치면 1.6 mm까지 줄인다. 줄이 넘치면 다음 장에 머리줄을 다시 적는다
 * - 단가를 하나라도 넣었을 때만 할증 · 단가 · 금액의 칸이 있다. 매기지 못한 재료에는 까닭(「값 없음」 …)을 적고 합에 넣지 않는다
 * - 금액의 모음을 표의 맨 앞에(99차): 공종마다, 층마다, 합계와 경비와 부가세, 그리고 합계에 넣지 않은 재료의 이름을 까닭마다. 공종마다 모으면 표도 공종의 차례이고 끝에 소계가 있다. 공종을 넣지 않은 재료는 「공종 없음」이다: 어느 소계에도 없는 금액이 없다
 * - 단가에는 단위를 함께 적고(₩95,000/m³), 할증한 양은 그 단위의 것이다. 적힌 글만으로 다시 셈해도 모든 금액과 합이 맞는다
 * - 끝에 서로 겹쳐 한쪽에서 뺀 부피를 번호의 짝마다 적는다. 표들의 부피를 그대로 더한 것에서 그만큼과 공기층을 빼면 이 표의 부피다
 */
import type { BillFound } from './billjobs';
import { billRows, costIn, costOf, heftOff, SKIPS, skipsOf, unitsOf, type BillLine, type BillRow, type Cost, type Group, type Ledger, type Measure, type Skip, type Units } from './bill';
import { DIM } from './chains';
import { sayer } from './footinch';
import { coordDecimals } from './dxf';
import { fmtCount, fmtNum } from './format';
import { moldName } from './moldname';
import { soilName } from './soilname';
import { inUnits, wrapped, type Room } from './joinerysheet';
import { money, priceText, sumOf, withTax, type Cash } from './money';
import type { Paced, PlanCut } from './plancut';
import type { Lettering } from './roomtext';
import { uiText } from './screen';

const KEYS = ['name', 'kind', 'total', 'from', 'waste', 'with', 'price', 'amount', 'note'] as const;
type Key = (typeof KEYS)[number];
/** 칸의 이름과, CSV에만 있는 것의 이름 */
export type TitleKey = Key | 'mark' | 'each';
const COSTS: ReadonlySet<Key> = new Set(['waste', 'with', 'price', 'amount']);
/** 꺾는 글 칸의 너비(글자 높이 1에 — 넓은 것부터) */
const WIDTHS: Partial<Record<Key, readonly [number, number]>> = { name: [24, 8], from: [40, 14], note: [26, 10] };
/** 재는 것의 이름(사전 열쇠) */
export const MEASURE_NAMES: Readonly<Record<Measure, string>> = { volume: '부피', area: '넓이', length: '길이', weight: '무게', count: '개수' };
/** 금액의 칸에 적을 까닭과, 합계에 넣지 않은 재료의 이름들 앞에 적을 말(사전 열쇠) */
const SKIPPED: Readonly<Record<Skip, string>> = { price: '값 없음', measure: '재지 못함', density: '밀도 없음', currency: '화폐가 다름' };
const skippedIn = (row: BillRow): string => skipsOf(row).map((k) => uiText(SKIPPED[k])).join(' · ');
const skipText = (skip: Skip, n: string): string => uiText(skip === 'price' ? `합계에 넣지 않음 - 단가를 넣지 않은 것 ${n}가지:` : skip === 'measure' ? `합계에 넣지 않음 - 단가를 매길 것을 재지 못한 것 ${n}가지:` : skip === 'density' ? `합계에 넣지 않음 - 무게에 매겼지만 밀도를 모르는 것 ${n}가지:` : `합계에 넣지 않음 - 단가의 화폐가 다른 것 ${n}가지:`);
/** 한 줄에 적을 이름의 수: 재료가 아주 많아도 줄 하나가 쪽을 넘지 않게 */
const NAMES = 24;
/** 줄의 갈래: 묶음의 이름, 재료의 줄, 층의 줄, 겹친 데, 합, 온 너비에 적는 말 */
interface Row {
  kind: 'head' | 'line' | 'floor' | 'lap' | 'total' | 'memo';
  cells: Partial<Record<Key, string>>;
  /** 어디서 온 것인지: 나누지 않을 토막들 */
  from?: string[];
  /** 층의 줄이 쪽의 처음에 오면 함께 적을 재는 것의 이름 */
  of?: string;
  row?: BillRow;
}
/** 표에서 센 것 */
export interface BillCounts {
  stuffs: number;
  /** 거푸집의 줄(101차) */
  molds: number;
  soils: number;
  joinery: number;
  /** 단가를 넣은 줄과 넣지 않은 재료의 수, 금액의 합 */
  priced: number;
  bare: number;
  sum: number;
  /** 경비와 부가세, 모두 더한 것(99차) */
  extra: number;
  vat: number;
  total: number;
  /** 합계에 넣지 않은 재료의 수를 까닭마다, 금액은 있지만 일부를 재지 못한 재료의 수 */
  skips: Readonly<Record<Skip, number>>;
  short: number;
  /** 파일에 적힌 무게가 부피 × 밀도와 다른 재료의 수 */
  heavy: number;
  /** 재지 못한 것이 있는 재료의 수 */
  missed: number;
}

/** 줄로 적을 것과 단위 */
export type ListFound = Pick<BillFound, 'parts' | 'density' | 'floors' | 'given' | 'area' | 'volume'>;
/** 품목마다 양을 줄로 적은 표. 만드는 동안 부르는 것(headOf · nameOf · noteOf · markOf)은 found와 units만 본다 */
export abstract class ListBoard<F extends ListFound = ListFound> {
  readonly rows: readonly BillRow[];
  readonly counts: BillCounts;
  readonly units: Units;
  /** 표의 오른쪽에 비워 둘 너비(글자 높이의 배 — 달라진 줄의 번호를 놓는다) */
  aside = 0;
  private readonly lines: Row[] = [];
  private readonly floors: boolean;
  /** 공종마다 모으는지 */
  private readonly trades: boolean;
  readonly cash: Cash;
  private readonly keys: readonly Key[];
  protected readonly say: (m: number) => string;
  private readonly k: number;
  constructor(
    protected readonly found: F,
    unit: { name: string; toMetre: number },
    ledger: Ledger = {},
    protected readonly files: readonly string[] = [],
  ) {
    const { cash = {}, floors = false } = ledger;
    this.cash = cash;
    this.floors = floors;
    const k = (this.k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1);
    const say = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (m) => say([m / k])[0]!;
    this.units = unitsOf(found, k);
    const rows = billRows(found, this.units, ledger);
    this.trades = !!ledger.trades && rows.some((r) => r.trade);
    // 공종의 이름의 차례로, 넣지 않은 것은 끝에
    const order = new Intl.Collator('ko', { numeric: true });
    this.rows = this.trades ? [...rows].sort((a, b) => Number(!a.trade) - Number(!b.trade) || order.compare(a.trade ?? '', b.trade ?? '')) : rows;
    const cost = { ...costOf(this.rows), ...withTax(costOf(this.rows).sum, cash) };
    const skipped = (k: Skip): number => (cost.priced ? this.rows.filter((r) => skipsOf(r).includes(k)).length : 0);
    this.counts = { stuffs: this.rows.filter((r) => r.group !== 'joinery' && r.group !== 'mold' && r.group !== 'soil').length, soils: this.rows.filter((r) => r.group === 'soil').length, molds: this.rows.filter((r) => r.group === 'mold').length, joinery: this.rows.filter((r) => r.group === 'joinery').length, ...cost, missed: this.rows.filter((r) => r.miss.length).length, skips: { price: skipped('price'), measure: skipped('measure'), density: skipped('density'), currency: skipped('currency') }, short: this.rows.filter((r) => r.short).length, heavy: this.rows.filter(heftOff).length };
    if (cost.priced) this.gather();
    let group: string | undefined;
    const close = (): void => {
      if (this.trades && cost.priced && group !== undefined) this.lines.push({ kind: 'total', cells: { name: uiText(`소계: ${group || uiText('공종 없음')}`), amount: money(this.sumIn((r) => (r.trade ?? '') === group), cash) } });
    };
    for (const row of this.rows) {
      const own = this.trades ? (row.trade ?? '') : row.group;
      if (own !== group) {
        close();
        this.lines.push({ kind: 'head', cells: { name: this.trades ? own || uiText('공종 없음') : this.headOf(row.group) } });
      }
      group = own;
      this.put(row);
    }
    close();
    if (found.given.length) {
      const { head, measure, at } = this.lapIn();
      this.lines.push({ kind: 'head', cells: { name: uiText(head) } });
      const { symbol, toSI } = this.units[measure];
      for (const g of this.given()) this.lines.push({ kind: 'lap', cells: { name: g.from, kind: `${uiText(MEASURE_NAMES[measure])} (${symbol})`, total: `-${fmtNum(Number((g.volume / toSI).toPrecision(5)))}` }, from: [at(g.to)] });
    }
    if (cost.priced) this.lines.push(...this.sums());
    this.keys = KEYS.filter((key) => (cost.priced || !COSTS.has(key)) && (key !== 'note' || this.lines.some((l) => l.cells.note)));
  }
  /** 두 번호가 겹치거나 닿아서 뺀 것의 머리와 CSV의 구분, 재는 것, 어디와 겹쳤는지의 글 */
  protected lapIn(): { head: string; csv: string; measure: 'volume' | 'area'; at: (to: string) => string } {
    return { head: '서로 겹쳐 한쪽에서 뺀 부피', csv: '겹쳐서 뺀 것', measure: 'volume', at: (to) => uiText(`${to}에 있는 자리`) };
  }
  /** 고른 재료들의 금액의 합 */
  private sumIn(of: (r: BillRow) => boolean): number {
    return sumOf(this.rows.flatMap((r) => (of(r) ? (costIn(r)?.amount ?? []) : [])));
  }
  /** 금액이 든 층들과 저마다의 합(층마다 나눴을 때만) */
  private get levels(): [name: string, amount: number][] {
    if (!this.floors) return [];
    const by = new Map<string, number[]>();
    const all = this.rows.flatMap((r) => ((c) => (c ? [c] : []))(costIn(r)));
    for (const c of all) for (const [f, x] of c.floors ?? [['', c]] as const) by.get(f)?.push(x.amount) ?? by.set(f, [x.amount]);
    return [...this.found.floors.map((f) => f.key), ''].flatMap((f) => ((l): [string, number][] => (l ? [[this.floorName(f), sumOf(l)]] : []))(by.get(f)));
  }
  /** 공종마다의 합(공종마다 모을 때만) */
  private get works(): [name: string, amount: number, note: string][] {
    return !this.trades ? [] : [...new Set(this.rows.map((r) => r.trade ?? ''))].map((t) => [t || uiText('공종 없음'), this.sumIn((r) => (r.trade ?? '') === t), this.without(this.rows.filter((r) => (r.trade ?? '') === t))]);
  }
  /** 합에 들지 않은 재료의 수. 단가를 넣지 않은 것뿐이면 그렇다고 한다 */
  private without(rows: readonly BillRow[]): string {
    const off = rows.filter((r) => r.skip);
    return !off.length ? '' : uiText(off.every((r) => r.skip === 'price') ? `값 없음 ${fmtCount(off.length)}가지는 넣지 않음` : `금액을 내지 못한 ${fmtCount(off.length)}가지는 넣지 않음`);
  }
  /** 합계와 경비와 부가세의 줄들 */
  private sums(): Row[] {
    const { cash, counts: c } = this;
    const line = (name: string, v: number, note = ''): Row => ({ kind: 'total', cells: { name, amount: money(v, cash), ...(note ? { note } : {}) } });
    return [line(uiText('금액 합계'), c.sum, this.without(this.rows)), ...this.taxes().map(([name, v]) => line(name, v))];
  }
  private taxes(): [name: string, v: number][] {
    const { cash, counts: c } = this;
    return cash.extra || cash.vat ? [...(cash.extra ? [[uiText(`경비 ${fmtNum(cash.extra)}%`), c.extra] as [string, number]] : []), ...(cash.vat ? [[uiText(`부가세 ${fmtNum(cash.vat)}%`), c.vat] as [string, number]] : []), [uiText('모두 더한 금액'), c.total]] : [];
  }
  /** 합계에 넣지 않은 것과, 넣었지만 모자랄 수 있는 것: 까닭과 재료의 이름들 */
  private leftOut(): [text: string, names: string[]][] {
    const of = (l: readonly BillRow[]): string[] => l.map((r) => this.nameOf(r));
    const short = this.rows.filter((r) => r.short);
    return [...SKIPS.flatMap((k): [string, string[]][] => ((l) => (l.length ? [[skipText(k, fmtCount(l.length)), of(l)]] : []))(this.rows.filter((r) => skipsOf(r).includes(k)))), ...(short.length ? [[uiText(`금액이 모자랄 수 있음 - 일부 요소를 재지 못한 것 ${fmtCount(short.length)}가지:`), of(short)] as [string, string[]]] : [])];
  }
  /** 금액의 모음: 표의 맨 앞에 */
  private gather(): void {
    const { cash } = this;
    const [works, levels] = [this.works, this.levels];
    const head = (name: string): void => void this.lines.push({ kind: 'head', cells: { name } });
    if (works.length) {
      head(uiText('공종마다의 금액'));
      for (const [name, amount, note] of works) this.lines.push({ kind: 'total', cells: { name, amount: money(amount, cash), ...(note ? { note } : {}) } });
    }
    if (levels.length) {
      head(uiText('층마다의 금액'));
      for (const [name, amount] of levels) this.lines.push({ kind: 'total', cells: { name, amount: money(amount, cash) } });
    }
    head(uiText('합계'));
    this.lines.push(...this.sums());
    for (const [text, names] of this.leftOut()) for (let i = 0; i < names.length; i += NAMES) this.lines.push({ kind: 'memo', cells: { name: `${i ? '' : `${text} `}${names.slice(i, i + NAMES).join(' · ')}` } });
  }
  /** 묶음의 이름(표와 CSV에서)과, 어디서 온 것인지의 이름 */
  protected abstract headOf(group: Group): string;
  protected abstract wordOf(group: Group): string;
  protected markOf(mark: string): string {
    return mark;
  }
  /** 온 데 하나와 그 값 */
  protected pairOf(mark: string, value: number): string {
    return `${this.markOf(mark)} ${fmtNum(value)}`;
  }
  /** 표의 머리에 적을 글들 */
  protected abstract notes(): string[];
  /** 금액을 어떻게 셈했는지: 받은 사람이 적힌 수로 다시 셈할 수 있게 */
  protected costNotes(): string[] {
    const { cash, counts: c } = this;
    if (!c.priced) return [];
    const unit = String(10 ** -(cash.digits ?? 2));
    const how = cash.round === 'up' ? uiText(`금액마다 ${unit}까지 올려 적고, 합계는 적은 금액을 더한 것입니다.`) : cash.round === 'down' ? uiText(`금액마다 ${unit}까지 버려 적고, 합계는 적은 금액을 더한 것입니다.`) : uiText(`금액마다 ${unit}까지 반올림해 적고, 합계는 적은 금액을 더한 것입니다.`);
    return [
      uiText('금액: 할증한 양에 단가를 곱한 것입니다. 단가와 할증률은 사용자가 넣은 것입니다.'),
      how,
      ...(this.floors ? [uiText('층마다 나눠 적으면 금액도 층마다 셈해 더합니다. 나누지 않은 표와 끝자리가 다를 수 있습니다.')] : []),
      ...(this.rows.some((r) => ((x) => x && x.price < 0)(costIn(r))) ? [uiText('음수인 단가는 공제입니다. 합계에서 뺍니다.')] : []),
      ...(cash.extra && cash.vat ? [uiText('부가세는 금액 합계에 경비를 더한 값에 매겼습니다.')] : []),
    ];
  }
  /** 무게의 합과, 밀도를 어디서 알았는지 */
  protected weightNotes(): string[] {
    const own = this.rows.filter((r) => r.density);
    const kg = Number(sumOf(own.map((r) => r.lines.find((l) => l.measure === 'weight')!.total)).toPrecision(12));
    const bare = this.rows.filter((r) => r.group === 'stuff' && !r.density && r.lines.some((l) => l.measure === 'volume')).length;
    return [
      uiText('무게: 밀도를 아는 재료만 부피에 곱했습니다. 밀도는 비고에 있고, 사용자가 넣은 것이거나 파일의 재질에 적힌 것입니다.'),
      uiText(`무게의 합 ${kg} kg(${sumOf([kg / 1000])} t)`) + (bare ? ` · ${uiText(`밀도를 모르는 재료 ${fmtCount(bare)}가지는 넣지 않음`)}` : ''),
    ];
  }
  /** CSV의 끝에 붙일 칸들: 머리와 줄마다의 것 */
  protected readonly extra?: { heads: readonly string[]; of(row: BillRow): (string | number | null)[] };
  /** 겹친 데를 뺀 쪽의 번호의 차례로 */
  private given(): BillFound['given'] {
    const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
    return [...this.found.given].sort((a, b) => order.compare(a.from, b.from) || order.compare(a.to, b.to));
  }
  /** 재료의 이름. 문과 창은 갈래와 타입과 크기 */
  nameOf({ group, stuff, word, size }: BillRow): string {
    if (group === 'mold') return moldName(stuff);
    if (group === 'soil') return soilName(stuff);
    if (!size) return word ? uiText(stuff) : stuff;
    const own = [stuff, `${this.say(size.w)} × ${this.say(size.h)}`].filter(Boolean).join(' ');
    return size.door ? uiText(`문: ${own}`) : uiText(`창: ${own}`);
  }
  /** 재는 것의 이름 */
  protected calledOf(measure: Measure): string {
    return uiText(MEASURE_NAMES[measure]);
  }
  kindOf(measure: Measure, { symbol } = this.units[measure]): string {
    return `${this.calledOf(measure)}${symbol && ` (${symbol})`}`;
  }
  /** 단가의 단위(개수면 「개」) */
  perOf({ per }: Pick<Cost, 'per'>): string {
    return per.symbol || uiText('개');
  }
  /** 무게에 쓴 밀도와, 파일에 적힌 무게(99차) */
  private heftOf(row: BillRow): string[] {
    const { density, heft } = row;
    const n = (v: number): string => fmtNum(Number(v.toPrecision(5)));
    return [
      ...(density ? [uiText(`밀도 ${n(density.v)} kg/m³`) + (density.told ? ` (${uiText(`파일에는 ${n(density.told)}`)})` : '')] : []),
      ...(!heft ? [] : heft.is === undefined ? [uiText(`파일에 적힌 무게 ${n(heft.kg)} kg(${fmtCount(heft.count)}개)`)] : heftOff(row) ? [uiText(`파일에 적힌 무게가 다름: ${fmtCount(heft.count)}개가 ${n(heft.kg)} kg, 부피 × 밀도는 ${n(heft.is)} kg`)] : []),
    ];
  }
  /** 재지 못한 것과 비고 */
  protected noteOf(row: BillRow): string {
    return [...this.missOf(row), ...this.heftOf(row)].join(' · ');
  }
  private missOf(row: BillRow): string[] {
    return row.miss.map(({ measure, marks }) => uiText(`${this.calledOf(measure)}: 재지 못한 것 ${fmtCount(marks.reduce((s, [, n]) => s + n, 0))}개(${marks.map(([m, n]) => (n > 1 ? `${this.markOf(m)} ×${n}` : this.markOf(m))).join(' · ')})`));
  }
  private put(row: BillRow): void {
    const note = this.noteOf(row);
    const { cash } = this;
    const blank = this.counts.priced > 0 && skippedIn(row);
    // 단가의 단위가 파일의 것과 다르면 할증한 양에도 단위를 적는다
    const own = ({ per }: Cost, m: Measure): string => (per.symbol === this.units[m].symbol ? '' : ` ${this.perOf({ per })}`);
    const cost = ({ cost: c, measure }: BillLine): Row['cells'] => (c ? { waste: `${fmtNum(c.waste)}%`, with: `${c.with}${own(c, measure)}`, price: `${priceText(c.price, cash)}/${this.perOf(c)}`, amount: money(c.amount, cash) } : {});
    if (!row.lines.length) this.lines.push({ kind: 'line', row, cells: { name: this.nameOf(row), note, ...(blank ? { amount: blank } : {}) } });
    row.lines.forEach((l, i) => {
      this.lines.push({ kind: 'line', row, cells: { name: i ? '' : this.nameOf(row), kind: this.kindOf(l.measure), total: String(l.total), ...cost(l), ...(blank && !i ? { amount: blank } : {}), ...(i ? {} : { note }) }, from: l.from.map((f) => this.pairOf(f.mark, f.value)) });
      if (!this.floors || !this.found.floors.length) return;
      for (const [key, v] of l.floors) this.lines.push({ kind: 'floor', row, of: this.kindOf(l.measure), cells: { name: this.floorName(key), total: String(v), ...((x) => (x ? { with: `${x.with}${own(l.cost!, l.measure)}`, amount: money(x.amount, cash) } : {}))(l.cost?.floors?.get(key)) }, from: l.from.flatMap((f) => ((q) => (q === undefined ? [] : [this.pairOf(f.mark, q)]))(f.floors.get(key))) });
    });
  }
  private floorName(key: string): string {
    return this.found.floors.find((f) => f.key === key)?.name ?? uiText('층 없음');
  }
  protected title(key: TitleKey): string {
    return uiText({ name: '재료', kind: '재는 것', total: '양', from: '어디서 온 것', waste: '할증', with: '할증한 양', price: '단가', amount: '금액', note: '비고', mark: '번호', each: '번호마다' }[key]);
  }
  /** 칸 하나의 글을 너비 안에 꺾은 줄들. 온 데는 번호와 값을 갈라놓지 않는다 */
  private fold(row: Row, key: Key, most: number, wide: (s: string) => number): string[] {
    // 수는 꺾지 않는다: 긴 금액이 두 줄로 갈리면 다른 수로 읽힌다(99차)
    if (key === 'total' || COSTS.has(key)) return row.cells[key] ? [row.cells[key]!] : [];
    if (key !== 'from') return row.cells[key] ? wrapped(`${row.kind === 'floor' && key === 'name' ? '· ' : ''}${row.cells[key]!}`, most, wide) : [];
    const out: string[] = [];
    const list = row.from ?? [];
    list.forEach((s, i) => {
      const text = i + 1 < list.length ? `${s} +` : s;
      const joined = out.length ? `${out[out.length - 1]!} ${text}` : text;
      if (out.length && wide(joined) <= most) out[out.length - 1] = joined;
      else for (const part of wrapped(text, most, wide)) out.push(part);
    });
    return out;
  }
  /** DXF 한 장의 너비(m) */
  width(pen: Lettering): number {
    return this.columns(pen, 1).reduce((n, w) => n + w, 0);
  }
  /** 칸의 너비들(m). loose는 글 칸을 넓게 두는 만큼(0 ~ 1) */
  private columns(pen: Lettering, loose: number): number[] {
    const t = DIM * pen.size;
    const body = this.lines.filter((r) => r.kind !== 'head' && r.kind !== 'memo');
    return this.keys.map((key) => {
      const most = ((w) => (w ? w[1] + (w[0] - w[1]) * loose : 12))(WIDTHS[key]);
      const rows = body.filter((r) => !(r.kind === 'total' && key === 'name'));
      return [...wrapped(this.title(key), most, pen.wide), ...rows.flatMap((r) => this.fold(r, key, most, pen.wide))].reduce((m, s) => Math.max(m, pen.wide(s)), 0) * t + 1.2 * t;
    });
  }

  /** 자리 room에 놓은 쪽들(파일의 길이 단위, 왼쪽 위가 원점). 칸이나 줄 하나가 들어가지 않으면 null */
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    let at = pen;
    let cols = this.columns(pen, 1);
    const wide = (): number => cols.reduce((n, w) => n + w, 0);
    const most = (): number => room.w - this.aside * DIM * at.size;
    for (const [size, loose] of [[1, 1], [1, 0.6], [1, 0.3], [1, 0], [0.8, 0.6], [0.8, 0], [0.64, 0.6], [0.64, 0]] as const) {
      if (size < (pen.least ?? 1)) return null;
      at = { ...pen, size: pen.size * size };
      cols = this.columns(at, loose);
      if (wide() <= most() + 1e-9) break;
    }
    if (wide() > most() + 1e-9) return null;
    const t = DIM * at.size;
    const step = 1.6 * t;
    const full = wide();
    const id = this.found.parts[0]!.id;
    const pages: PlanCut[] = [];
    type Sign = NonNullable<PlanCut['signs']>[number];
    let sign: Sign;
    let y = 0;
    /** 마지막에 놓은 줄의 위 */
    let last = 0;
    const page = (): void => {
      sign = { id, layer: 'IfcMaterial', lines: [], texts: [] };
      pages.push({ z: 0, axis: 1, at: 0, elements: [], bounds: null, signs: [sign], cells: [] });
      y = 0;
    };
    const text = (s: string, x: number, mid: number): void => void sign.texts.push({ text: s, x: x + (at.wide(s) * t) / 2, y: mid, height: t, width: at.wide(s) * t, left: true });
    const line = (...points: number[]): void => void sign.lines.push({ points, closed: false });
    const edges = cols.reduce((l, w) => [...l, l[l.length - 1]! + w], [0]);
    /** 줄 하나. title이면 칸의 이름들 */
    const put = (row: Row | 'title', named = ''): boolean => {
      const head = row !== 'title' && row.kind === 'head';
      const memo = row !== 'title' && row.kind === 'memo';
      const list = head ? [[row.cells.name!]] : memo ? [wrapped(row.cells.name!, (full - 1.2 * t) / t + 1e-9, at.wide)] : this.keys.map((key, i) => ((w) => (row === 'title' ? wrapped(this.title(key), w, at.wide) : key === 'name' && named ? wrapped(named, w, at.wide) : key === 'kind' && named && row.of ? wrapped(row.of, w, at.wide) : this.fold(row, key, row.kind === 'total' && key === 'name' ? 40 : w, at.wide)))((cols[i]! - 1.2 * t) / t + 1e-9));
      const high = list.reduce((m, c) => Math.max(m, c.length), 1) * step + 0.4 * t;
      if (-y + high > room.h) return false;
      const from = y - 0.2 * t - step / 2;
      last = y;
      list.forEach((c, i) => c.forEach((s, j) => {
        const key = this.keys[i]!;
        const free = cols[i]! - at.wide(s) * t;
        // 글 칸은 왼쪽에, 수는 오른쪽에 맞춘다
        text(s, edges[i]! + (head || memo || (row !== 'title' && (WIDTHS[key] || key === 'kind')) ? 0.6 * t : row === 'title' ? free / 2 : free - 0.6 * t), from - j * step);
      }));
      const to = y - high;
      const total = row !== 'title' && row.kind === 'total';
      const stops = head || memo ? [0, full] : total ? [0, ...edges.slice(this.keys.indexOf('amount'))] : edges;
      for (const x of new Set(stops)) line(x, y, x, to);
      line(0, to, full, to);
      y = to;
      return true;
    };
    const top = (): boolean => (line(0, y, full, y), put('title'));
    page();
    const notes = this.notes().flatMap((r) => wrapped(r, Math.max(full, Math.min(room.w, 60 * t)) / t, at.wide));
    notes.forEach((s, i) => text(s, 0, -(0.5 + 1.6 * i) * t));
    y = -(notes.length * 1.6 + 0.6) * t;
    if (!top()) return null;
    let group: Row | null = null;
    for (const [i, row] of this.lines.entries()) {
      if (i % 64 === 63) yield;
      if (row.kind === 'head') group = row;
      // 묶음의 이름만 쪽의 끝에 남지 않게 다음 줄까지 본다
      if ((row.kind === 'head' && -y + 5 * step > room.h) || !put(row)) {
        page();
        const more = row.kind !== 'head' && row.kind !== 'total' && row.kind !== 'memo' && group;
        // 재료의 가운데에서 쪽이 바뀌면 이름을 다시 적는다
        const named = !row.row ? '' : row.kind === 'floor' ? `${this.nameOf(row.row)} · ${row.cells.name!}` : row.kind === 'line' && !row.cells.name ? this.nameOf(row.row) : '';
        if (!top() || (more && !put({ kind: 'head', cells: { name: `${group!.cells.name!} ${uiText('(이어서)')}` } })) || !put(row, named)) return null;
      }
      if (!row.row) continue;
      const cells = pages.at(-1)!.cells!;
      const same = cells.at(-1);
      if (same?.key === row.row.key) same.box[1] = y;
      else cells.push({ key: row.row.key, box: [0, y, full, last] });
    }
    return pages.map((p) => inUnits(p, this.k));
  }

  /** CSV의 줄들: 재료마다의 합, 그 층마다와 번호마다의 양, 겹쳐서 뺀 것, 금액의 합 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const out: (string | number | null)[][] = [[u('구분'), this.title('name'), u('재는 것'), u('단위'), u('양'), this.title('mark'), u('층'), this.title('from'), `${u('할증')} (%)`, u('할증한 양'), u('단가'), u('금액'), u('비고'), u('단가의 단위'), u('화폐'), u('공종'), `${u('밀도')} (kg/m³)`, ...(this.extra?.heads.map(u) ?? [])]];
    const { cash } = this;
    const four = (row: BillRow, c?: Cost): (string | number | null)[] => [c ? this.perOf(c) : '', c ? (cash.sign ?? '') : '', row.trade ?? '', row.density ? Number(row.density.v.toPrecision(12)) : null];
    const priced = this.counts.priced > 0;
    for (const row of this.rows) {
      const name = this.nameOf(row);
      const note = this.noteOf(row);
      const more = this.extra?.of(row) ?? [];
      if (!row.lines.length) out.push([this.wordOf(row.group), name, '', '', null, '', '', '', null, null, null, priced && row.skip ? skippedIn(row) : null, note, ...four(row), ...more]);
      row.lines.forEach((l, i) => {
        const [kind, unit] = [this.calledOf(l.measure), l.measure === 'count' ? u('개') : this.units[l.measure].symbol];
        const { cost } = l;
        out.push([this.wordOf(row.group), name, kind, unit, l.total, '', '', l.from.map((f) => this.pairOf(f.mark, f.value)).join(' + '), cost?.waste ?? null, cost?.with ?? null, cost?.price ?? null, cost?.amount ?? (priced && !i && row.skip ? skippedIn(row) : null), i ? '' : note, ...four(row, cost), ...more]);
        for (const [key, v] of l.floors) ((x) => out.push([u('층마다'), name, kind, unit, v, '', this.floorName(key), '', x ? cost!.waste : null, x?.with ?? null, x ? cost!.price : null, x?.amount ?? null, '', ...four(row, x && cost), ...more]))(cost?.floors?.get(key));
        for (const f of l.from) for (const [key, v] of f.floors) out.push([this.title('each'), name, kind, unit, v, this.markOf(f.mark), this.floorName(key), '', null, null, null, null, '', ...four(row), ...more]);
      });
    }
    const { csv, measure, at } = this.lapIn();
    const { symbol, toSI } = this.units[measure];
    for (const g of this.given()) out.push([u(csv), '', u(MEASURE_NAMES[measure]), symbol, -Number((g.volume / toSI).toPrecision(5)), g.from, '', at(g.to), null, null, null, null, '']);
    if (priced) {
      const sum = (what: string, name: string, floor: string, amount: number, note = ''): number => out.push([what, name, '', '', null, '', floor, '', null, null, null, amount, note, ...(cash.sign ? ['', cash.sign] : [])]);
      for (const [name, amount] of this.works) sum(u('공종마다의 금액'), name, '', amount);
      for (const [name, amount] of this.levels) sum(u('층마다의 금액'), '', name, amount);
      for (const [text, names] of this.leftOut()) out.push([text, names.join(' · ')]);
      sum(u('금액 합계'), '', '', this.counts.sum, this.without(this.rows));
      for (const [name, v] of this.taxes()) sum(name, '', '', v);
    }
    return out;
  }
}

/** 물량 내역서 */
export class BillBoard extends ListBoard<BillFound> {
  protected headOf(group: Group): string {
    return uiText({ stuff: '요소의 재료', mold: '거푸집을 대는 넓이', soil: '터파기와 되메우기', finish: '방에 적힌 마감', joinery: '문과 창' }[group as 'stuff']);
  }
  protected wordOf(group: Group): string {
    return uiText({ stuff: '재료', mold: '거푸집', soil: '흙', finish: '방에 적힌 마감', joinery: '문과 창' }[group as 'stuff']);
  }
  protected notes(): string[] {
    const { found, units } = this;
    const { symbol, toSI } = units.volume;
    const v = (x: number): string => `${fmtNum(Number((x / toSI).toPrecision(5)))} ${symbol}`;
    const lap = found.given.reduce((s, g) => s + g.volume, 0);
    return [
      uiText('양은 벽 종류표, 바닥·지붕·천장 종류표, 기둥·보 일람표, 창호표, 방 마감표가 형상에서 잰 값을 재료마다 모은 것이고, 번호도 그 표들의 것입니다. 그 표들에 없는 것(기초, 계단, 난간, 형재)은 따로 재어 계단의 번호나 IFC 클래스의 이름으로 적었습니다.'),
      uiText('켜가 있는 벽과 바닥은 부피를 켜의 두께의 비로 나누고, 넓이는 켜마다 개구부를 뺀 넓이를 더했습니다. 같은 재료의 켜가 둘이면 넓이가 두 번 들어갑니다.'),
      uiText('서로 파고든 자리는 한 번만 셌습니다. 앞선 것이 그 자리를 갖습니다: 형강·형재·판재·난간, 기초, 바닥판, 기둥, 보, 벽, 계단, 그 밖, 마감.'),
      ...(found.whole > 0 ? [uiText(`표들의 부피를 더한 것 ${v(found.whole)}에서 겹친 데 ${v(lap)}와 공기층 ${v(found.air)}를 뺀 것이 이 표의 부피입니다.`)] : []),
      ...(this.rows.some((r) => r.group === 'finish') ? [uiText('방에 적힌 마감: 파일의 방마다 글로 적힌 마감에 그 방의 넓이나 걸레받이 길이를 붙인 것입니다.')] : []),
      ...(this.rows.some((r) => r.lines.some((l) => l.measure === 'weight')) ? [...this.weightNotes()] : []),
      ...(this.counts.molds ? [uiText('거푸집을 대는 넓이는 거푸집 넓이표와 같은 값입니다. 무엇을 넣고 뺐는지는 그 표에 있습니다.')] : []),
      this.counts.molds ? uiText('철근, 이음, 못처럼 형상에 없는 것은 세지 않았습니다. 양에는 할증이 들어 있지 않습니다.') : uiText('거푸집, 철근, 이음, 못처럼 형상에 없는 것은 세지 않았습니다. 양에는 할증이 들어 있지 않습니다.'),
      ...(found.dry ? [uiText('「물량 내역서에도 적기」를 켰지만 터파기를 셈하지 못해 흙의 줄을 넣지 못했습니다. 「터파기와 되메우기」의 창에서 빈 값을 넣어 주세요.')] : []),
      ...(this.counts.soils ? [`${uiText('흙의 줄은 터파기와 되메우기의 표에서 셈한 것입니다. 파내는 흙은 제자리의 부피, 되메우기는 다진 뒤의 부피이고, 내가거나 들여올 흙은 부풀음을 넣었으면 부풀음까지입니다.')} ${uiText(found.landed ? '지금 땅' : '지금 땅의 높이')}: ${found.groundAt ?? ''}`] : []),
      ...(found.soilSaid ? [uiText(found.soilSaid)] : []),
      ...(found.bars ? [uiText('모형에 그린 철근과 볼트의 부피는 콘크리트에서 빼지 않았습니다.')] : []),
      ...this.costNotes(),
      ...(this.files.length ? [`${uiText('함께 센 겹친 파일:')} ${this.files.join(' · ')}`] : []),
    ];
  }
}
