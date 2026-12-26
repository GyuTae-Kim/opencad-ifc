/**
 * 물량 내역서로 내는 견적(99차 — money.ts · bill.ts · billprices.ts · pricelist.ts · billsheet.ts · tablediff.ts billDiff). 양은 손으로 적은 몫들이고 답은 손셈이다. 형상에서 재는 것은 bill.test.ts, 창의 칸들은 planmore.test.ts.
 * 적힌 글만으로 다시 셈해 맞는지 보는 무작위 견줌은 저장소에 넣지 않았다
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { billRows, costIn, heftOff, unitsOf, type BillPart, type Ledger, type Price } from '../../src/app/bill';
import { bookIn, keepPrices, readPrices, storedOf, type PriceBook } from '../../src/app/billprices';
import { BillBoard } from '../../src/app/billsheet';
import type { BillFound } from '../../src/app/billjobs';
import { csvCell, toCsv } from '../../src/app/csv';
import type { JoineryFloor } from '../../src/app/joinery';
import { BOARD_PEN } from '../../src/app/joinerysheet';
import { amountOf, cashOf, money, priceText, signOf, sumOf, wasted, withTax } from '../../src/app/money';
import { toEnd } from '../../src/app/plancut';
import { alike, guesses, packList, parseList, textOf, unitIn } from '../../src/app/pricelist';
import { formOf, listOf } from '../../src/app/setform';
import { billDiff } from '../../src/app/tablediff';

const M3 = { symbol: 'm³', toSI: 1 };
const M2 = { symbol: 'm²', toSI: 1 };
const FT3 = { symbol: 'ft³', toSI: 0.028316846592 };
const [F1, F2] = ['1층', '2층'].map((name, i): JoineryFloor => ({ key: String(i + 1), name, z: i * 3 }) as JoineryFloor);
let next = 1;
const part = (stuff: string, amounts: BillPart['amounts'], more: Partial<BillPart> = {}): BillPart => ({ id: next++, mark: 'WT1', floor: F1!, group: 'stuff', stuff, amounts, miss: [], ...more });
const foundOf = (parts: BillPart[], more: Partial<BillFound> = {}): BillFound => ({ parts, solids: [], given: [], floors: [F1!, F2!], density: new Map(), area: M2, volume: M3, whole: 0, air: 0, bars: false, twins: 0, out: [], again: [], mute: [], tables: {} as BillFound['tables'], ...more });
const key = (name: string, group = 'stuff'): string => JSON.stringify([group, name]);
const book = (prices: Record<string, Price>, more: Partial<PriceBook> = {}): PriceBook => ({ prices: new Map(Object.entries(prices).map(([k, p]) => [k.startsWith('[') ? k : key(k), p])), floors: false, ...more });
const unit = { name: 'mm', toMetre: 1e-3 };
const metric = unitsOf({ area: M2, volume: M3 }, 1e-3);
const boardOf = (found: BillFound, own: Ledger): BillBoard => new BillBoard(found, unit, own);
/** CSV의 칸을 이름으로 */
const table = (b: BillBoard): Record<string, string | number | null>[] => (([head, ...rows]) => rows.map((r) => Object.fromEntries(head!.map((h, i) => [String(h), r[i] ?? null]))))(b.csv());

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
});
afterEach(() => vi.unstubAllGlobals());

it('돈은 적은 수의 글 그대로 곱하고 더한다. 끝수는 부호를 떼고 처리하고, 기호는 앞에 글은 뒤에 적는다', () => {
  // 이진수로는 1.005 × 100 = 100.49999…, 0.1 + 0.2 = 0.30000000000000004
  expect([amountOf(1.005, 100, { digits: 0 }), amountOf(100, 1.005, { digits: 1 }), sumOf([0.1, 0.2]), sumOf([]), sumOf([1e-7, 1])]).toEqual([101, 100.5, 0.3, 0, 1.0000001]);
  const at = (v: number): number[] => (['near', 'up', 'down'] as const).map((round) => amountOf(v, 1, { digits: 0, round }));
  expect([at(2.5), at(-2.5), at(2.4), at(-0.4), amountOf(3, 7, { digits: 0, round: 'up' })]).toEqual([[3, 3, 2], [-3, -3, -2], [2, 3, 2], [0, -1, 0], 21]);
  // 할증도 바꿀 단위도 없으면 적은 양 그대로, 작은 양은 유효 숫자 다섯 자리까지
  expect([wasted(12.3462345, 0), wasted(25.224, 1), wasted(0.00123456, 5), wasted(100, -2), wasted(353.147, 5, FT3.toSI)]).toEqual([12.3462345, 25.476, 0.0012963, 98, 10.5]);
  // 부가세는 경비를 더한 값에: 1000.5 × 5% = 50.025, (1000.5 + 50.03) × 10% = 105.053
  expect([withTax(1000.5, { extra: 5, vat: 10 }), withTax(100)]).toEqual([{ extra: 50.03, vat: 105.05, total: 1155.58 }, { extra: 0, vat: 0, total: 100 }]);
  expect([money(1234.5), money(-1234.5, { sign: '₩', digits: 0 }), money(5, { sign: 'CHF', digits: 2 }), money(5, { sign: '원' }), priceText(1234.5678, { sign: '$' }), signOf('krw'), signOf('SEK')]).toEqual(['1,234.5', '-₩1,235', '5.00 CHF', '5원', '$1,234.5678', '₩', 'SEK']);
  expect(cashOf({ sign: ' ₩ ', digits: 9, round: 'moon', extra: -1, vat: 10 })).toEqual({ sign: '₩', vat: 10 });
});

describe('장부로 매기기', () => {
  const found = foundOf([
    part('콘크리트', { volume: 10 }),
    part('콘크리트', { volume: 5.5 }, { floor: F2!, mark: 'F1' }),
    part('석고보드', { volume: 0.2, area: 20 }),
    part('강재', { volume: 0.1, length: 12 }, { heft: { kg: 785, net: true, volume: 0.1 } }),
    part('철근', { volume: 0.05 }, { heft: { kg: 500, net: false, volume: 0.05 } }),
    part('유리', { volume: 0.01 }),
    part('몰탈', { volume: 2 }, { miss: ['area'] }),
    part('고철', { volume: 1 }),
    part('페인트', { area: 30 }, { group: 'finish' }),
    part('타일', {}, { miss: ['volume'] }),
    part('타일', { volume: 0.3 }),
  ]);
  const own = book({
    콘크리트: { by: 'volume', price: 95_000, waste: 1, trade: '골조' },
    석고보드: { by: 'area', price: 4200.5, waste: 5, trade: '마감' },
    강재: { by: 'weight', price: 1_200_000, waste: 0, per: { symbol: 't', toSI: 1000 }, density: 7850, trade: '골조' },
    철근: { by: 'volume', waste: 0, density: 7850 },
    유리: { by: 'weight', price: 5, waste: 0 },
    몰탈: { by: 'area', price: 9, waste: 0 },
    고철: { by: 'volume', price: -300, waste: 0, trade: '골조' },
    페인트: { by: 'area', price: 3, waste: 0, cur: '$', trade: '마감' },
    타일: { by: 'volume', price: 1000, waste: 0 },
  }, { cash: { sign: '₩', digits: 0 } });

  it('금액은 할증한 양 × 단가이고, 매기지 못한 재료는 까닭과 함께 합계에서 뺀다', () => {
    const rows = billRows(found, metric, own);
    const of = (name: string) => rows.find((r) => r.stuff === name)!;
    // 15.5 × 1.01 = 15.655, 20 × 1.05 = 21 × 4200.5, 785 kg = 0.785 t, 방에 적힌 페인트도 재료의 이름으로 찾는다
    expect(['콘크리트', '석고보드', '강재', '고철', '타일'].map((n) => ((c) => [c.with, c.per.symbol, c.amount])(costIn(of(n))!))).toEqual([[15.655, 'm³', 1_487_225], [21, 'm²', 88_211], [0.785, 't', 942_000], [1, 'm³', -300], [0.3, 'm³', 300]]);
    expect(Object.fromEntries(rows.flatMap((r) => (r.skip ? [[r.stuff, r.skip]] : [])))).toEqual({ 철근: 'price', 유리: 'density', 몰탈: 'measure', 페인트: 'currency' });
    // 밀도를 몰라 매기지 못한 재료의 단가가 화폐도 다르면 둘 다 말한다(100차)
    const twice = boardOf(found, { ...own, prices: new Map([...own.prices, [key('유리'), { by: 'weight', price: 5, waste: 0, cur: '$' }]]) });
    expect([twice.counts.skips, table(twice).find((r) => r['재료'] === '유리')!['금액']]).toEqual([{ price: 1, measure: 1, density: 1, currency: 2 }, '밀도 없음 · 화폐가 다름']);
    // 재지 못한 요소가 있는 재료, 파일에 적힌 무게가 다른 재료(0.05 × 7850 = 392.5)
    expect([of('타일').short, of('강재').heft, heftOff(of('강재')), heftOff(of('철근'))]).toEqual([1, { count: 1, kg: 785, is: 785 }, false, true]);
  });

  it('금액의 모음이 표의 맨 앞에 있고, 공종과 층의 합과 경비와 부가세가 적힌 금액을 더한 것과 같다', () => {
    const full = boardOf(found, { ...own, floors: true, trades: true, cash: { sign: '₩', digits: 0, extra: 5, vat: 10 } });
    // 층마다: 10.1 × 95,000 + 5.555 × 95,000
    const sum = 959_500 + 527_725 + 942_000 - 300 + 88_211 + 300;
    expect(full.counts).toMatchObject({ priced: 5, bare: 4, sum, extra: 125_872, vat: 264_331, total: sum + 125_872 + 264_331, skips: { price: 1, measure: 1, density: 1, currency: 1 }, short: 1, heavy: 1 });
    const rows = table(full);
    const sums = rows.filter((r) => /금액|경비|부가세/.test(String(r['구분']))).map((r) => [r['구분'], r['재료'] || r['층'], r['금액']]).filter((r) => r[2] !== null);
    expect(sums).toEqual([['공종마다의 금액', '골조', 2_428_925], ['공종마다의 금액', '마감', 88_211], ['공종마다의 금액', '공종 없음', 300], ['층마다의 금액', '1층', sum - 527_725], ['층마다의 금액', '2층', 527_725], ['금액 합계', '', sum], ['경비 5%', '', 125_872], ['부가세 10%', '', 264_331], ['모두 더한 금액', '', full.counts.total]]);
    const [page] = toEnd(full.lay(BOARD_PEN, { w: full.width(BOARD_PEN), h: Infinity }))!;
    const words = page!.signs![0]!.texts.map((t) => t.text);
    const at = (w: string): number => words.findIndex((t) => t.startsWith(w));
    // 합계에 넣지 않은 것의 이름까지 첫 재료보다 앞이다
    expect([at('공종마다의 금액') < at('층마다의 금액'), at('층마다의 금액') < at('합계에 넣지 않음 - 단가를 넣지 않은 것 1가지: 철근'), at('합계에 넣지 않음 - 단가의 화폐가 다른 것 1가지: 페인트') < at('소계: 골조'), at('금액이 모자랄 수 있음') > 0]).toEqual([true, true, true, true]);
    expect(words).toEqual(expect.arrayContaining(['₩1,200,000/t', '0.785 t', '₩4,200.5/m²', '-₩300/m³', '밀도 없음', '재지 못함', '화폐가 다름', '값 없음', '모두 더한 금액']));
    // 층마다 나누지 않으면 온 양에서 한 번만 셈한다
    expect(boardOf(found, own).counts).toMatchObject({ sum: 1_487_225 + 942_000 - 300 + 88_211 + 300, extra: 0, vat: 0 });
  });

  it('단위가 다른 파일에서는 양을 단가의 단위로 바꿔 곱하고 그 단위를 적는다', () => {
    const feet = { ...found, volume: FT3 };
    const same = boardOf(feet, { ...own, prices: new Map([[key('콘크리트'), { by: 'volume', price: 95_000, waste: 1, per: M3 }]]) });
    const line = table(same).find((r) => r['재료'] === '콘크리트' && r['구분'] === '재료')!;
    expect([line['단위'], line['양'], line['할증한 양'], line['단가의 단위'], line['금액']]).toEqual(['ft³', 547.38, 15.655, 'm³', 1_487_225]);
    // 단위를 적지 않은 옛 단가는 연 파일의 단위로 본다
    expect(costIn(billRows(feet, unitsOf(feet, 1), book({ 고철: { by: 'volume', price: 1, waste: 0 } })).find((r) => r.stuff === '고철')!)!.per.symbol).toBe('ft³');
  });

  it('이은 이름은 장부의 줄 하나를 쓰고, 아니라고 한 것은 다시 묻지 않는다', () => {
    const names = [part('C30 콘크리트', { volume: 1 }), part('콘크리트 C27', { volume: 1 }), part('석고 보드', { area: 1 })];
    const ledger = book({ '콘크리트 C30': { by: 'volume', price: 10, waste: 0 }, 석고보드: { by: 'area', price: 20, waste: 0 } }, { alias: new Map() });
    const rows = () => billRows(foundOf(names), metric, ledger);
    const asked = () => guesses(rows(), ledger).map((g) => [g.row.stuff, g.name]);
    expect([asked(), rows().every((r) => r.skip === 'price')]).toEqual([[['C30 콘크리트', '콘크리트 C30'], ['석고 보드', '석고보드']], true]);
    ledger.alias!.set(key('C30 콘크리트'), key('콘크리트 C30')).set(key('석고 보드'), '');
    expect([asked(), rows().map((r) => [r.stuff, costIn(r)?.amount])]).toEqual([[], [['C30 콘크리트', 10], ['석고 보드', undefined], ['콘크리트 C27', undefined]]]);
  });
});

it('두 판의 금액의 차는 줄마다의 차를 더한 것이고, 더해진 재료와 빠진 재료의 금액이 들어 있다', () => {
  const side = (name: string, volume: number, cost?: number) => ({ key: name, name, amounts: [['부피 (m³)', volume]] as [string, number][], cost });
  const { changes } = billDiff([side('가', 12, 120), side('나', 5, 50), side('다', 1), side('마', 2, 20)], [side('가', 10, 100), side('나', 5, 50), side('라', 3, 33.5), side('마', 2)], { sign: '₩' });
  expect(changes.map((c) => `${c.what} | ${c.how}`)).toEqual(['가 | 부피 (m³): 10 → 12 (+2) · 금액: ₩100 → ₩120 (+₩20)', '다 | 더해진 것', '마 | 금액: (없음) → ₩20 (+₩20)', '라 | 빠진 것 · 금액: -₩33.5', '금액 합계 | ₩183.5 → ₩190 (+₩6.5)']);
});

describe('장부를 주고받기', () => {
  const door = '["joinery","여닫이",true,900,2100]';
  const own = book({ '콘크리트, "C30"': { by: 'volume', price: 1200.5, waste: 3, per: M3, cur: '₩', density: 2400, trade: '골조' }, 강재: { by: 'weight', price: -3, waste: 0, per: { symbol: 't', toSI: 1000 } }, 모래: { by: 'volume', waste: 0, density: 1600 }, [door]: { by: 'count', price: 5, waste: 0, per: { symbol: '', toSI: 1 } } });

  it('CSV로 내보내고 다시 읽으면 같은 장부다', () => {
    expect(new Map(parseList(toCsv(packList(own.prices, metric)))!.lines)).toEqual(own.prices);
  });

  it('표 프로그램이 저장한 꼴을 읽고, 읽지 못한 줄은 몇째 줄이 왜인지 말한다', () => {
    const text = '\ufeff재료;단가의 단위;단가;밀도(kg/m³)\r\n벽돌;㎥;"1,200";\r\n"단열\n재";M2;7.5;30\r\n\r\n철판;ton;1;\r\n;m3;1;\r\n유리;m2;1,2;\r\n방수;;;-1\r\n';
    const { lines, bad } = parseList(text)!;
    expect(lines).toEqual([[key('벽돌'), { by: 'volume', price: 1200, waste: 0, per: M3 }], [key('단열 재'), { by: 'area', price: 7.5, waste: 0, per: M2, density: 30 }]]);
    expect(bad.map((b) => b.why)).toEqual(['단가의 단위를 읽지 못함', '재료의 이름이 없음', '수를 읽지 못함', '쓸 수 없는 수']);
    expect([parseList('a,b\n1,2'), parseList(''), unitIn('제곱미터'), unitIn('㎏')?.[0], unitIn('EA')?.[0]]).toEqual([null, null, undefined, 'weight', 'count']);
    // 한국어 엑셀이 저장한 옛 부호의 「재료」
    expect(textOf(new Uint8Array([0xc0, 0xe7, 0xb7, 0xe1]).buffer, 'ko')).toBe('재료');
    expect(parseList(`재료,단가,단가의 단위\n${csvCell('=1+1')},1,m`)!.lines[0]![0]).toBe(key('=1+1'));
  });

  it('비슷한 이름은 적는 법과 글자 조금이 다른 것이고, 수가 다르면 다른 재료다', () => {
    const yes = [['콘크리트 C30', 'c30콘크리트'], ['ＧＬＡＳＳ wool', 'Glass-Wool'], ['Plasterboard', 'Plaster board'], ['Gypsum board 12.5', 'Gypsum boards 12.5']];
    const no = [['콘크리트 C24', '콘크리트 C27'], ['H-200x100', 'H-200x200'], ['벽돌', '벽지'], ['콘크리트', '철근콘크리트'], ['Steel', 'Stone']];
    expect([yes.filter(([a, b]) => !alike(a!, b!)), no.filter(([a, b]) => alike(a!, b!))]).toEqual([[], []]);
  });

  it('브라우저와 묶음의 틀에 그대로 담기고, 99차 전에 적은 것도 읽는다', () => {
    const full: PriceBook = { ...own, floors: true, trades: true, alias: new Map([[key('가'), key('강재')], [key('나'), '']]), cash: { sign: '₩', digits: 0, vat: 10 } };
    expect([keepPrices(full), readPrices()]).toEqual([true, full]);
    expect(formOf(JSON.parse(JSON.stringify({ name: '가', plans: 'all', sides: [], cuts: [], tables: ['bill'], ticks: [], prices: listOf(full) })))!.prices).toEqual(listOf(full));
    const old = { prices: [[key('벽돌'), 'volume', 100, 5], [key('달'), 'moon', 1, 0], [key('해'), 'area', '1', 0]], floors: false };
    expect([bookIn(old), storedOf(bookIn(old)), bookIn(null)]).toEqual([{ prices: new Map([[key('벽돌'), { by: 'volume', price: 100, waste: 5 }]]), floors: false }, { prices: [[key('벽돌'), 'volume', 100, 5]], floors: false }, { prices: new Map(), floors: false }]);
  });
});
