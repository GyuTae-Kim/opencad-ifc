/**
 * 재료의 장부를 넣는 칸들(93차 billdlg.ts에서 옮김, 99차): 층마다 · 공종마다, 재료마다 단가 · 할증 · 밀도 · 공종, 화폐와 끝수와 경비 · 부가세, 장부를 표 프로그램과 주고받기. 물량 내역서와 설비 물량표의 창이 함께 쓴다. 나눠 받는다.
 * 기억하는 것은 billprices.ts, CSV와 비슷한 이름은 pricelist.ts, 금액은 bill.ts.
 *
 * - 쓰는 동안에도 셈하고, 잘못은 칸을 마칠 때 말한다. 고친 줄은 장부의 맨 뒤로 간다(오래전 것부터 버린다)
 * - 이름이 비슷한 재료가 장부에 있으면 같은 재료인지 묻는다. 스스로 잇지 않는다. 같다고 하면 장부의 줄 하나를 함께 쓰고, 표에서는 저마다의 이름으로 남는다
 * - 받은 장부가 이미 있는 줄과 다르면 바꿀지 묻는다. 묻는 동안에는 없던 줄도 넣지 않는다
 */
import type { ExpressId } from '../contracts';
import { entryKey, TON, type BillRow, type Measure, type Per, type Price } from './bill';
import { keepPrices, type PriceBook } from './billprices';
import type { BillCounts, ListBoard } from './billsheet';
import { csvBlob, exportName, toCsv } from './csv';
import { data, h } from './dom';
import { fmtCount, fmtNum, readErrorText, readNumber } from './format';
import { money, ROUNDS, signOf, type Cash, type Round } from './money';
import { fileOf } from './plancut';
import { guesses, nameIn, packList, parseList, sameLine, textOf, type ListRead } from './pricelist';
import { saveBlob } from './save';
import { screenLanguage, uiText } from './screen';

const HINT = '재료마다 단가를 매길 것(부피, 넓이 …)과 단가를 넣으면 금액을 셈합니다. 할증은 양에 더하는 몫(%)이고, 밀도를 넣으면 무게를 냅니다. 음수인 단가는 공제입니다. 재료의 이름마다 이 브라우저에만 저장하고, 같은 이름의 재료면 다른 파일에서도 씁니다. 단가와 밀도는 앱이 정하지 않습니다.';
const LOST = '장부를 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.';
const SIGNS = ['₩', '$', '€', '¥'];
const ROUND_WORDS: Readonly<Record<Round, string>> = { near: '반올림', up: '올림', down: '버림' };
/** 이보다 작은 밀도(kg/m³)는 g/cm³로 적은 것일 수 있다 */
const LIGHT = 10;

/** 금액을 넣은 뒤에 할 말들 */
export function costText(c: BillCounts, cash: Cash): string[] {
  if (!c.priced) return [];
  const n = fmtCount;
  return [
    cash.extra || cash.vat ? `금액 합계는 ${money(c.sum, cash)}이고, 경비와 부가세를 더하면 ${money(c.total, cash)}입니다.` : `금액 합계는 ${money(c.sum, cash)}입니다.`,
    ...(c.skips.density ? [`무게에 단가를 매겼지만 밀도를 모르는 것 ${n(c.skips.density)}가지는 합계에 넣지 않았습니다.`] : []),
    ...(c.skips.measure ? [`단가를 매길 것을 재지 못한 것 ${n(c.skips.measure)}가지는 합계에 넣지 않았습니다.`] : []),
    ...(c.skips.currency ? [`단가의 화폐가 다른 것 ${n(c.skips.currency)}가지는 합계에 넣지 않았습니다.`] : []),
    ...(c.short ? [`일부 요소를 재지 못해 금액이 모자랄 수 있는 것은 ${n(c.short)}가지입니다.`] : []),
  ];
}

export interface PanelAsk {
  /** 지금의 장부로 표를 다시 짓는다 */
  redo: () => ListBoard;
  show?: ((ids: readonly ExpressId[]) => void) | undefined;
  hint?: string;
  /** 파일의 화폐(IfcMonetaryUnit) */
  currency?: string | undefined;
}
export function pricePanel(first: ListBoard, book: PriceBook, { redo, show, hint = HINT, currency }: PanelAsk): HTMLElement {
  let board = first;
  const told = h('p', { class: 'note', role: 'status' });
  const keep = (): void => {
    if (!keepPrices(book)) told.textContent = LOST;
    board = redo();
    refresh();
  };
  const tick = (label: string, key: 'floors' | 'trades'): HTMLElement => {
    const el = h('input', { type: 'checkbox' });
    el.checked = !!book[key];
    el.addEventListener('change', () => {
      book[key] = el.checked;
      keep();
    });
    return h('label', { class: 'inline' }, el, h('span', {}, label));
  };
  /** Enter는 창의 저장이 아니라 이 칸을 마치는 것이다 */
  const field = (el: HTMLInputElement, apply: (done: boolean) => void): HTMLInputElement => {
    el.addEventListener('input', () => apply(false));
    el.addEventListener('change', () => apply(true));
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      apply(true);
    });
    return el;
  };
  /** 수 하나를 읽는다. 비었으면 undefined, 잘못이면 null */
  const number = (el: HTMLInputElement, mine: boolean, done: boolean, unit: string, wrong: (v: number) => string, more: (v: number) => string = () => ''): number | undefined | null => {
    const { v, note } = el.value.trim() ? readNumber(el.value, unit) : { v: undefined, note: '' };
    const bad = el.value.trim() && v === undefined ? note! : v === undefined ? '' : wrong(v);
    if (mine && (done || !bad)) {
      told.textContent = bad || note || (v === undefined ? '' : more(v));
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
    }
    return bad ? null : v;
  };
  const under = (least: number, text: string) => (v: number): string => (v < least ? text : '');
  const positive = under(0, '0 이상으로 넣어 주세요');

  const trades = h('datalist', { id: 'bill-trades' });
  /** 줄마다 다시 읽을 것: 고를 수 있는 단위들과 밀도의 옅은 글 */
  let fresh: (() => void)[] = [];
  /** 다시 지은 표의 줄들: 밀도를 넣으면 무게의 줄이 생긴다 */
  let rows = new Map<string, BillRow>();
  const unitsFor = (row: BillRow, entry: Price | undefined): { measure: Measure; per: Per; text: string }[] => {
    const own = row.lines.flatMap(({ measure, total }) => {
      const per = board.units[measure];
      return [per, ...(measure === 'weight' ? [TON] : [])].map((p) => ({ measure, per: p, text: `${board.kindOf(measure, p)}: ${fmtNum((total * per.toSI) / p.toSI)}` }));
    });
    // 밀도를 넣으면 무게에도 매길 수 있다
    if (row.group === 'stuff' && !row.word && row.lines.some((l) => l.measure === 'volume') && !own.some((x) => x.measure === 'weight')) for (const p of [board.units.weight, TON]) own.push({ measure: 'weight', per: p, text: `${board.kindOf('weight', p)}: -` });
    // 장부의 단위가 이 파일의 것과 다르거나, 매긴 것이 이 파일에 없어도 고른 것이 말없이 바뀌지 않게
    if (entry?.price !== undefined) {
      const per = entry.per ?? board.units[entry.by];
      const total = row.lines.find((l) => l.measure === entry.by)?.total;
      if (!own.some((u) => u.measure === entry.by && u.per.symbol === per.symbol)) own.push({ measure: entry.by, per, text: `${board.kindOf(entry.by, per)}: ${total === undefined ? '-' : fmtNum((total * board.units[entry.by].toSI) / per.toSI)}` });
    }
    return own;
  };
  const line = (row: BillRow, i: number): HTMLElement => {
    const entry = (): Price | undefined => ((k) => (k === undefined ? undefined : book.prices.get(k)))(entryKey(book, row.key));
    const was = entry();
    const name = data(board.nameOf(row));
    name.id = `bill-${i}`;
    const by = h('select', { 'aria-labelledby': `bill-${i} bill-by`, translate: 'no' });
    const input = (label: string, of: string, v: string | number | undefined, more: Record<string, string> = {}): HTMLInputElement => h('input', { type: 'text', autocomplete: 'off', value: v === undefined ? '' : String(v), placeholder: label, 'aria-labelledby': `bill-${i} ${of}`, ...more });
    const decimal = { inputmode: 'decimal' };
    const price = input('단가', 'bill-price', was?.price, decimal);
    const waste = input('할증 %', 'bill-waste', was?.waste || undefined, decimal);
    const density = input('밀도 kg/m³', 'bill-density', was?.density, decimal);
    const trade = input('공종', 'bill-trade', was?.trade, { list: 'bill-trades' });
    const valueOf = (measure: Measure, per: Per): string => (per.symbol === board.units[measure].symbol ? measure : `${measure} ${per.symbol}`);
    let units = unitsFor(row, was);
    const fill = (): void => {
      const now = by.value;
      const own = rows.get(row.key) ?? row;
      units = unitsFor(own, entry());
      by.replaceChildren(...units.map((u) => h('option', { value: valueOf(u.measure, u.per) }, u.text)));
      if (units.some((u) => valueOf(u.measure, u.per) === now)) by.value = now;
      const file = own.density;
      density.placeholder = file && !entry()?.density ? String(Number(file.v.toPrecision(6))) : '밀도 kg/m³';
    };
    fill();
    if (was?.price !== undefined) by.value = valueOf(was.by, was.per ?? board.units[was.by]);
    fresh.push(fill);
    const apply = (el: HTMLInputElement | null, done: boolean): void => {
      const p = number(price, el === price, done, '', () => '', (v) => (v < 0 ? '음수는 공제로 읽습니다. 합계에서 뺍니다.' : ''));
      const w = number(waste, el === waste, done, '%', under(-100, '-100 이상으로 넣어 주세요'));
      const d = number(density, el === density, done, 'kg/m³', (v) => (v > 0 ? '' : '0보다 크게 넣어 주세요'), (v) => (v < LIGHT ? `kg/m³로 읽었습니다. g/cm³로 적은 것이면 ${fmtNum(v * 1000)}을 넣어 주세요.` : ''));
      if (p === null || w === null || d === null) return;
      const at = units.find((u) => valueOf(u.measure, u.per) === by.value);
      const old = entry();
      const work = trade.value.trim();
      // 단가를 고치지 않았으면 넣을 때의 화폐를 그대로 둔다
      const kept = old?.price === p && old?.cur ? old.cur : book.cash?.sign;
      const now: Price | undefined = p === undefined && !w && d === undefined && !work ? undefined : { by: at?.measure ?? old?.by ?? 'volume', ...(p === undefined ? {} : { price: p }), waste: w ?? 0, ...(p !== undefined && at ? { per: at.per } : {}), ...(p !== undefined && kept ? { cur: kept } : {}), ...(d === undefined ? {} : { density: d }), ...(work ? { trade: work } : {}) };
      if (now && old && sameLine(now, old, board.units)) return;
      if (!now && !old) return;
      const key = entryKey(book, row.key) ?? row.key;
      // 고친 것이 맨 뒤로(오래전 것부터 버린다)
      book.prices.delete(key);
      if (now) book.prices.set(key, now);
      keep();
    };
    by.addEventListener('change', () => apply(null, true));
    for (const el of [price, waste, density, trade]) field(el, (done) => apply(el, done));
    const own = [...row.ids].filter((id) => !fileOf(id));
    const see = h('button', { type: 'button', 'aria-labelledby': `bill-${i} bill-see-${i}`, disabled: !own.length }, h('span', { id: `bill-see-${i}` }, '모형에서 보기'));
    see.addEventListener('click', () => show?.(own));
    if (!row.lines.length) by.disabled = price.disabled = waste.disabled = true;
    // 무게는 부피에서 낸다
    if (row.group !== 'stuff' || row.word || !row.lines.some((l) => l.measure === 'volume')) density.disabled = true;
    const alias = book.alias?.get(row.key);
    const linked = alias && entryKey(book, row.key) === alias;
    const part = h('button', { type: 'button', class: 'mini' }, '따로 넣기');
    part.addEventListener('click', () => {
      book.alias!.set(row.key, '');
      keep();
      paint();
      list.querySelector<HTMLElement>(`#bill-${i} ~ input`)?.focus({ preventScroll: true });
    });
    return h('div', { class: 'priced' }, name, ...(linked ? [h('p', { class: 'note linked' }, h('span', {}, '장부의 이 재료와 같은 줄을 씁니다:'), ' ', data(nameIn(alias).name), ' ', part)] : []), by, price, waste, ...(show ? [see] : []), density, trade);
  };

  const asked = h('div', { class: 'asked' });
  const list = h('div', { class: 'price-list' });
  const count = h('p', { class: 'note' });
  /** 이름이 비슷한 재료를 묻는 줄들 */
  const ask = (): void => {
    const all = guesses(board.rows, book);
    asked.replaceChildren(
      ...(all.length ? [h('p', { class: 'hint' }, '장부에 이름이 비슷한 재료가 있습니다. 같은 재료면 장부의 단가와 밀도를 함께 씁니다.')] : []),
      ...all.map(({ row, key, name }, i) => {
        const put = (to: string): HTMLButtonElement => {
          const b = h('button', { type: 'button', class: 'mini' }, to ? '같은 재료' : '다른 재료');
          b.setAttribute('aria-label', `${uiText(to ? '같은 재료' : '다른 재료')}: ${row.stuff} = ${name}`);
          b.addEventListener('click', () => {
            (book.alias ??= new Map()).set(row.key, to);
            keep();
            paint();
            (asked.querySelectorAll('button')[Math.min(i * 2, asked.querySelectorAll('button').length - 2)] ?? list.querySelector<HTMLElement>('input'))?.focus({ preventScroll: true });
          });
          return b;
        };
        return h('div', { class: 'ask' }, data(row.stuff), h('span', {}, '장부에는'), data(name), put(key), put(''));
      }),
    );
  };
  const paint = (): void => {
    fresh = [];
    list.replaceChildren(h('div', { class: 'priced heads' }, ...([['bill-by', '단가를 매길 것'], ['bill-price', '단가'], ['bill-waste', '할증 %'], ['bill-density', '밀도 kg/m³'], ['bill-trade', '공종']] as const).map(([id, text]) => h('span', { id }, text))), ...board.rows.map(line));
    ask();
    refresh();
  };
  const refresh = (): void => {
    rows = new Map(board.rows.map((r) => [r.key, r]));
    for (const f of fresh) f();
    trades.replaceChildren(...[...new Set([...book.prices.values()].flatMap((p) => p.trade ?? []))].map((t) => h('option', { value: t })));
    const here = new Set(board.rows.flatMap((r) => entryKey(book, r.key) ?? []));
    count.textContent = book.prices.size ? `장부에 든 것은 ${fmtCount(book.prices.size)}가지이고, 그 가운데 ${fmtCount(book.prices.size - here.size)}가지는 이 파일에 없습니다.` : '장부가 비어 있습니다.';
  };

  // 장부를 표 프로그램과 주고받는다
  const swap = h('p', { class: 'note', role: 'status' });
  const choose = h('div', { class: 'acts' });
  const out = h('button', { type: 'button', class: 'mini' }, '장부를 CSV로 내보내기');
  const into = h('button', { type: 'button', class: 'mini' }, 'CSV에서 장부 가져오기');
  const file = h('input', { type: 'file', accept: '.csv,.tsv,.txt,text/csv', hidden: true, 'aria-hidden': 'true', tabindex: -1 });
  const say = (...parts: (string | HTMLElement)[]): void => swap.replaceChildren(...parts.flatMap((p, i) => [...(i ? [' '] : []), typeof p === 'string' ? h('span', {}, p) : p]));
  out.addEventListener('click', () => {
    void saveBlob(csvBlob(toCsv(packList(book.prices, board.units))), exportName('opencad-ifc', 'price-list', 'csv')).then((r) => r.via !== 'cancelled' && say('장부를 CSV로 저장했습니다. 표 프로그램에서 고쳐 다시 가져올 수 있습니다.'));
  });
  const badText = ({ bad }: ListRead): (string | HTMLElement)[] => (bad.length ? [`읽지 못한 줄 ${fmtCount(bad.length)}개는 넣지 않았습니다.`, ...bad.slice(0, 5).flatMap(({ line: at, why }) => [`${fmtCount(at)}째 줄:`, why])] : []);
  const take = (got: ListRead, lines: ListRead['lines'], left: number): void => {
    for (const [key, p] of lines) ((at) => (book.prices.delete(at), book.prices.set(at, p)))(entryKey({ prices: book.prices }, key) ?? key);
    choose.replaceChildren();
    keep();
    paint();
    say(`장부에 ${fmtCount(lines.length)}가지를 넣었습니다.`, ...(left ? [`값이 다른 ${fmtCount(left)}가지는 그대로 두었습니다.`] : []), ...badText(got));
    into.focus({ preventScroll: true });
  };
  into.addEventListener('click', () => file.click());
  file.addEventListener('change', () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    choose.replaceChildren();
    f.arrayBuffer().then(
      (bytes) => {
        const got = parseList(textOf(bytes, screenLanguage()));
        if (!got) return say('재료의 장부로 읽을 수 없는 파일입니다. 「재료」와 「단가」의 칸이 있어야 합니다:', data(f.name));
        // 같은 재료가 두 번 적혔으면 뒤의 것이다
        const now = [...new Map(got.lines)].filter(([key, p]) => ((old) => !old || !sameLine(old, p, board.units))(book.prices.get(entryKey({ prices: book.prices }, key) ?? '')));
        const fresh = now.filter(([key]) => entryKey({ prices: book.prices }, key) === undefined);
        const other = now.length - fresh.length;
        if (!now.length) return say('장부와 다른 것이 없습니다.', ...badText(got));
        if (!other) return take(got, now, 0);
        const all = h('button', { type: 'button', class: 'mini' }, '가져온 값으로 바꾸기');
        const only = h('button', { type: 'button', class: 'mini' }, '없던 것만 넣기');
        all.addEventListener('click', () => take(got, now, 0));
        only.addEventListener('click', () => take(got, fresh, other));
        choose.replaceChildren(all, only);
        say(`이미 있는 재료 ${fmtCount(other)}가지의 값이 다릅니다. 어떻게 할까요?`, data(now.filter((x) => !fresh.includes(x)).slice(0, 8).map(([key]) => nameIn(key).name).join(' · ')));
        all.focus({ preventScroll: true });
      },
      (e: unknown) => say(readErrorText(e, false)),
    );
  });

  paint();
  return h('div', {},
    h('div', { class: 'checks' }, tick('층마다 나눠 적기', 'floors'), tick('공종마다 모으기', 'trades')),
    h('details', { class: 'groups' }, h('summary', {}, '단가, 할증, 밀도, 공종 넣기'), h('p', { class: 'hint' }, hint), asked, list, told, trades, count, h('div', { class: 'acts' }, out, into, file), swap, choose),
    cashPanel(book, currency, keep, field, (el, done) => number(el, true, done, '%', positive)),
  );
}

/** 화폐와 끝수, 경비율과 부가세율을 넣는 칸들 */
function cashPanel(book: PriceBook, currency: string | undefined, keep: () => void, field: (el: HTMLInputElement, apply: (done: boolean) => void) => HTMLInputElement, percent: (el: HTMLInputElement, done: boolean) => number | undefined | null): HTMLElement {
  const cash: Cash = (book.cash = { ...book.cash });
  const note = h('p', { class: 'note', role: 'status' });
  const swap = h('div', { class: 'acts' });
  const put = <K extends keyof Cash>(key: K, v: Cash[K] | undefined): void => {
    if (cash[key] === v) return;
    if (v === undefined) delete cash[key];
    else cash[key] = v;
    keep();
    foreign();
  };
  /** 다른 화폐로 넣은 단가가 있으면 말하고, 수는 그대로 두고 화폐만 바꿀 수 있게 한다 */
  const foreign = (): void => {
    const other = [...book.prices].filter(([, p]) => p.price !== undefined && p.cur && cash.sign && p.cur !== cash.sign);
    swap.replaceChildren();
    note.textContent = other.length ? `다른 화폐로 넣은 단가 ${fmtCount(other.length)}가지는 금액에 넣지 않습니다. 환율은 셈하지 않습니다.` : '';
    if (!other.length) return;
    const same = h('button', { type: 'button', class: 'mini' }, '수는 그대로 두고 화폐만 바꾸기');
    same.addEventListener('click', () => {
      for (const [key, p] of other) book.prices.set(key, { ...p, cur: cash.sign! });
      keep();
      foreign();
      sign.focus({ preventScroll: true });
    });
    swap.append(same);
  };
  const pick = (label: string, options: readonly (readonly [string, string])[], value: string): [HTMLSelectElement, HTMLElement] => {
    const el = h('select', { 'aria-label': label }, ...options.map(([v, text]) => h('option', { value: v }, text)));
    el.value = value;
    return [el, h('label', { class: 'field' }, h('span', {}, label), el)];
  };
  const [sign, signRow] = pick('화폐', [['', '적지 않음'], ...SIGNS.map((s) => [s, s] as const), ['own', '직접 넣기']], !cash.sign ? '' : SIGNS.includes(cash.sign) ? cash.sign : 'own');
  const own = field(h('input', { type: 'text', autocomplete: 'off', maxlength: 12, value: cash.sign && !SIGNS.includes(cash.sign) ? cash.sign : '', 'aria-label': '화폐의 이름이나 기호', placeholder: '화폐의 이름이나 기호' }), () => sign.value === 'own' && put('sign', own.value.trim() || undefined));
  const shown = (): void => void (own.hidden = sign.value !== 'own');
  sign.addEventListener('change', () => {
    shown();
    put('sign', sign.value === 'own' ? own.value.trim() || undefined : sign.value || undefined);
  });
  const [digits, digitsRow] = pick('소수 자릿수', [['', '0.01까지, 끝의 0은 떼기'], ['0', '0'], ['1', '1'], ['2', '2'], ['3', '3']], cash.digits === undefined ? '' : String(cash.digits));
  digits.addEventListener('change', () => put('digits', digits.value ? Number(digits.value) : undefined));
  const [round, roundRow] = pick('끝수', ROUNDS.map((r) => [r, ROUND_WORDS[r]] as const), cash.round ?? 'near');
  round.addEventListener('change', () => put('round', round.value === 'near' ? undefined : (round.value as Round)));
  const rate = (label: string, key: 'extra' | 'vat'): HTMLElement => {
    const el = field(h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: cash[key] ?? '', placeholder: '넣지 않음' }), (done) => {
      const v = percent(el, done);
      if (v !== null) put(key, v || undefined);
    });
    return h('label', { class: 'field' }, h('span', {}, label), h('span', { class: 'limit' }, el, data('%')));
  };
  const told = currency ? signOf(currency) : '';
  const use = h('button', { type: 'button', class: 'mini' }, '이 화폐 쓰기');
  use.addEventListener('click', () => {
    sign.value = SIGNS.includes(told) ? told : 'own';
    if (sign.value === 'own') own.value = told;
    shown();
    put('sign', told);
  });
  shown();
  foreign();
  return h('details', { class: 'groups' },
    h('summary', {}, '화폐, 끝수, 경비와 부가세'),
    h('p', { class: 'hint' }, '금액마다 끝수를 처리해 적고, 적은 금액을 더합니다. 경비는 금액 합계에, 부가세는 경비를 더한 값에 매깁니다. 이 브라우저에만 저장합니다.'),
    ...(currency ? [h('p', { class: 'note' }, h('span', {}, '파일에 적힌 화폐:'), ' ', data(currency), ' ', use)] : []),
    signRow, own, digitsRow, roundRow, rate('경비율', 'extra'), rate('부가세율', 'vat'), note, swap,
  );
}
