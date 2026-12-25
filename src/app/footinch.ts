/**
 * 도면의 치수를 글로(76차, 순수 — DOM 없음). 길이 단위가 피트인 파일은 북미의 건축 도면처럼 피트-인치와 분수로(`14'-7 5/8"`), 그 밖의 파일은 전처럼 그 단위의 소수로 적는다.
 *
 * - 꼴: 피트와 인치 사이는 줄표, 인치가 0이어도 적고(`7'-0"`), 1피트보다 짧으면 인치만 적는다(`7 5/8"`). 층의 높이는 늘 피트부터 적는다(`+0'-6"`).
 *   (LibreTexts 「Fundamentals - Drawings and Specifications」 1장을 읽음: 줄표와 0인치. 1피트보다 짧은 것은 검색 요지)
 * - 결정(2026-12-25): 분수는 1/32인치까지다. 합판처럼 32분의 몇 인치인 두께를 그대로 적을 수 있고, 반올림해도 0.4 mm 안이다. 1/64부터는 종이에서 읽기 어렵다
 * - 결정(2026-12-25): 1/32인치로 떨어지지 않는 값은 가장 가까운 값을 적고 앞에 `~`를 붙인다. 떨어진다고 보는 것은 적은 값이 잰 값과 0.1 mm(그물의 float32가 보장하는 자리) 안일 때다.
 *   미터법으로 지은 벽을 피트 파일로 내보내면 대개 떨어지지 않는다: 반올림한 값을 정확한 값처럼 적지 않는다
 * - 한 줄의 값들은 함께 적는다: 0.1 mm씩 벗어난 것이 여럿이면 적은 그대로 더한 값이 전체와 달라진다. `~`가 없는 값들의 합이 잰 합에서 반 눈금 넘게 벌어지면 많이 벗어난 것부터(똑같이 벗어난 것은 함께) `~`를 붙인다
 * - 이어진 치수의 합(86차): 저마다 반올림하면 더한 것이 전체와 한두 눈금 어긋난다. 전체는 전체대로 반올림하고, 남거나 모자란 눈금만큼의 칸을 한 눈금씩 옮겨 적는다(evened). 옮긴 것도 잰 값에서 한 눈금 안이다.
 *   결정(2026-12-25): 긴 칸부터 옮긴다 — 같은 눈금이면 긴 칸이 가장 적게 틀리고, 창호표와 벽 종류표에도 적힌 문의 폭과 벽의 두께는 그대로 남는다. 길이가 같은 칸이 여럿이면 고르게 띄워 옮긴다.
 *   피트 파일에서는 `~`를 붙인 칸만 옮긴다. 층 높이의 줄은 곁에 층마다의 높이도 적으므로 적은 높이의 차이를 그대로 적는다(climber): 이것도 더하면 전체다
 * - 인치 파일의 값이 1/32인치로 떨어지면(적을 소수 자리에서 반올림한 것보다 가까울 때) 소수를 자르지 않는다(`4.8125`, 86차). 세 자리로 자르면 같은 두께가 4.812와 4.813으로 갈리고 더한 값도 어긋난다
 * - 미터법 파일(87차): 저마다 반올림해 적은 것을 더해 전체가 되면 그대로 둔다. 0.1 mm로 떨어지게 지은 건물은 늘 그렇다. 비스듬한 벽이나 인치로 지은 건물처럼 어긋나는 줄만 같은 규칙으로 옮겨 적고, 전체의 글은 바꾸지 않는다.
 *   층 높이의 줄도 어긋날 때만 적은 높이의 차이로 적는다
 * - 장면의 원점에서 먼 층은 그물의 자리가 거칠다. 그만큼 눈금도 거칠게 한다(1/16, 1/8 …)
 */

/** 한 줄에 놓인 값들(파일의 단위) → 글들. 그 전체를 주면 전체의 글을 맨 끝에 더한다 */
export type Say = (row: readonly number[], total?: number) => string[];

/** 1인치를 나누는 가장 잔 눈금 */
export const FINEST = 32;
/** 잰 값의 정밀도(m) */
const SURE = 1e-4;

/** 길이 단위가 피트인지(국제 피트와 미국 측량 피트) */
export const isFoot = (toMetre: number): boolean => Math.abs(toMetre / 0.3048 - 1) < 1e-4;

/** 미터법으로 보는 단위인지(75차 — 종이의 축척 목록과 눈금 막대, 86차 — 이어진 치수의 합). 모르는 배율도 미터법 */
export const measured = (toMetre: number): boolean => ![0.0254, 0.3048, 0.9144, 1609.344].some((v) => Math.abs(toMetre / v - 1) < 1e-4);

/** 반올림. 꼭 가운데에 놓인 값이 셈하는 차례(칸을 더한 것과 전체를 잰 것)에 따라 갈리지 않게 조금 위로 */
const near = (v: number): number => Math.floor(v + 0.5 + 1e-6);

/** 눈금으로 잰 값들을 정수로: 더하면 그 합을 반올림한 것과 같다(맨 위 주석). fixed는 옮기지 않을 것, n은 저마다 반올림한 것, rest는 옮길 눈금의 수 */
function evened(at: readonly number[], fixed: (i: number) => boolean = () => false, n = at.map(near), rest = near(at.reduce((s, v, i) => s + v - n[i]!, 0))): number[] {
  const side = Math.sign(rest);
  /** 그쪽으로 벗어난 만큼. 옮겨도 한 눈금 안에 남는 것은 이미 그쪽으로 벗어난 것이다 */
  const lean = (i: number): number => (at[i]! - n[i]!) * side;
  // 거의 떨어지는 것(반의 반 눈금 안)은 다른 것이 없을 때만, 많이 벗어난 것부터
  const rank = (i: number): number => (lean(i) >= 0.25 ? Infinity : Math.round(lean(i) * 50));
  const list = rest ? at.map((_, i) => i).filter((i) => !fixed(i) && lean(i) > 0).sort((a, b) => (rank(a) === rank(b) ? 0 : rank(b) - rank(a)) || n[b]! - n[a]! || a - b) : [];
  for (let i = 0, left = Math.abs(rest); left > 0 && i < list.length; ) {
    let end = i + 1;
    while (end < list.length && rank(list[end]!) === rank(list[i]!) && n[list[end]!] === n[list[i]!]) end++;
    const some = Math.min(left, end - i);
    const picks = Array.from({ length: some }, (_, j) => list[i + Math.floor(((j + 0.5) * (end - i)) / some)]!);
    for (const j of picks) n[j]! += side;
    left -= some;
    i = end;
  }
  return n;
}

/** 피트가 아닌 단위의 값들을 적을 수로(맨 위 주석). whole이면 row의 마지막은 앞의 것들의 합이다 */
function decimals(row: readonly number[], toMetre: number, digits: number, whole = false): number[] {
  const parts = 10 ** digits;
  if (Math.abs(toMetre / 0.0254 - 1) < 1e-4 && digits >= 3 && row.every((v) => Math.abs(v - near(v * FINEST) / FINEST) <= 0.5 / parts)) return row.map((v) => near(v * FINEST) / FINEST);
  const at = row.map((v) => v * parts);
  return (whole ? [...evened(at.slice(0, -1)), near(at[at.length - 1]!)] : evened(at)).map((n) => n / parts);
}
/** 미터법 파일의 값들을 눈금(10^-digits)의 수로, 전체와 함께(맨 위 주석). 더해서 전체가 되지 않는 줄은 row를 고쳐 적는 fix에 맡긴다 */
function metric(row: readonly number[], total: number | undefined, digits: number, fix: (n: number[], all: number) => number[]): number[] {
  const parts = 10 ** digits;
  // 저마다의 글은 전처럼 toFixed가 정한다
  const seen = (v: number): number => Math.round(Number(v.toFixed(digits)) * parts);
  const n = row.map(seen);
  const all = seen(total ?? row.reduce((s, v) => s + v, 0));
  const out = n.reduce((s, v) => s + v, 0) === all ? [...n, all] : fix(n, all);
  return (total === undefined ? out.slice(0, n.length) : out).map((v) => v / parts);
}
/** 1/32인치까지 떨어지는 소수의 자리(1/32 = 0.03125) */
const plain = (v: number, digits: number): string => String(Number(v.toFixed(Math.max(5, digits))));

/** 눈금의 수 n(0 이상)을 피트-인치로. lead면 1피트보다 짧아도 피트부터 */
function written(n: number, parts: number, lead: boolean): string {
  const feet = Math.floor(n / (12 * parts));
  const inch = Math.floor(n / parts) % 12;
  let [a, b] = [n % parts, parts];
  while (a && a % 2 === 0) [a, b] = [a / 2, b / 2];
  const front = feet || lead ? `${feet}'-` : '';
  return `${front}${[...(inch || front || !a ? [inch] : []), ...(a ? [`${a}/${b}`] : [])].join(' ')}"`;
}

/** 값들(피트)을 눈금의 수로. rough는 떨어지지 않는 것(맨 위 주석). sure는 잰 값의 정밀도(m) */
function graded(row: readonly number[], toMetre: number, sure: number): { parts: number; n: number[]; rough: boolean[] } {
  let parts = FINEST;
  while (parts > 1 && toMetre / 12 / parts / 4 < sure) parts /= 2;
  const at = row.map((v) => v * 12 * parts);
  const n = at.map(near);
  const off = at.map((v, i) => v - n[i]!);
  const rough = off.map((v) => (Math.abs(v) * toMetre) / 12 / parts > sure);
  let rest = off.reduce((s, v, i) => (rough[i] ? s : s + v), 0);
  while (Math.abs(rest) >= 0.5) {
    const side = Math.sign(rest);
    const most = off.reduce((m, v, i) => (rough[i] ? m : Math.max(m, v * side)), 0);
    // 똑같은 칸들이 어떤 것은 붙고 어떤 것은 붙지 않으면 다른 값으로 읽힌다
    off.forEach((v, i) => {
      if (rough[i] || v * side < most - 0.02) return;
      rough[i] = true;
      rest -= v;
    });
  }
  return { parts, n: evened(at, (i) => !rough[i]), rough };
}

/** 표의 CSV에 적을 길이(파일의 단위): 인치 파일은 표에 적은 글과 같은 수, 피트 파일도 소수로 적는다 */
export const lengthNumber = (v: number, toMetre: number, digits: number): number => (measured(toMetre) || isFoot(toMetre) ? Number(v.toFixed(digits)) : decimals([v], toMetre, digits)[0]!);

/** 치수를 적는 함수. digits는 피트가 아닌 파일의 소수 자리, sure는 잰 값의 정밀도(m) */
export function sayer(toMetre: number, digits: number, sure = SURE): Say {
  if (measured(toMetre)) return (row, total) => metric(row, total, digits, (n, all) => [...evened(row.map((v) => v * 10 ** digits), undefined, n, all - n.reduce((s, v) => s + v, 0)), all]).map(String);
  if (!isFoot(toMetre)) return (row, total) => decimals([...row, ...(total === undefined ? [] : [total])], toMetre, digits, total !== undefined).map((v) => plain(v, digits));
  const say = (row: readonly number[]): string[] => {
    const { parts, n, rough } = graded(row, toMetre, Math.max(sure, SURE));
    return n.map((v, i) => `${rough[i] ? '~' : ''}${written(Math.abs(v), parts, false)}`);
  };
  return (row, total) => [...say(row), ...(total === undefined ? [] : say([total]))];
}

/** 층 사이의 치수를 적는 함수(맨 위 주석): 맨 아래의 높이 from(파일의 단위)에서 쌓아 올린 높이를 sayAt이 적는 대로 적었을 때의 차이. from이 높이들이면 쌓지 않고 그것을 쓴다(꼭 반 눈금인 높이도 곁에 적은 것과 같게) */
export function climber(toMetre: number, digits: number, from: number | readonly number[]): Say {
  /** 층마다의 높이 */
  const climb = (row: readonly number[]): readonly number[] => {
    if (typeof from !== 'number') return from;
    let at = from;
    return [from, ...row.map((v) => (at += v))];
  };
  if (measured(toMetre)) {
    const seen = (v: number): number => Math.round(Number(v.toFixed(digits)) * 10 ** digits);
    return (row, total) =>
      metric(row, total, digits, () => {
        const heights = climb(row).map(seen);
        return [...row.map((_, i) => heights[i + 1]! - heights[i]!), heights[row.length]! - heights[0]!];
      }).map(String);
  }
  const foot = isFoot(toMetre);
  const seen = (v: number): number => (foot ? near(v * 12 * FINEST) : decimals([v], toMetre, digits)[0]!);
  return (row, total) => {
    const heights = climb(row).map(seen);
    const list = row.map((v, i) => [heights[i + 1]! - heights[i]!, v]);
    return [...list, ...(total === undefined ? [] : [[heights[row.length]! - heights[0]!, total]])].map(([n, v]) => (foot ? `${Math.abs(n! / 12 / FINEST - v!) * toMetre > SURE ? '~' : ''}${written(n!, FINEST, false)}` : plain(n!, digits)));
  };
}

/** 높이나 자리 하나(부호와 함께). plus면 0보다 큰 값에 +, 0에 ±를 붙인다 */
export function sayAt(v: number, toMetre: number, digits: number, plus = false): string {
  if (!isFoot(toMetre)) {
    const s = measured(toMetre) ? String(Number(v.toFixed(digits))) : plain(lengthNumber(v, toMetre, digits), digits);
    return !plus ? s : s === '0' ? '±0' : `${v > 0 ? '+' : ''}${s}`;
  }
  const { parts, n: [n], rough: [rough] } = graded([v], toMetre, SURE);
  return `${rough ? '~' : ''}${n! < 0 ? '-' : plus ? (n ? '+' : rough ? '' : '±') : ''}${written(Math.abs(n!), parts, true)}`;
}

/** 가장 가까운 값을 적은 글인지(층의 이름 뒤에 적은 높이까지) */
export const isRough = (text: string): boolean => /(^| )~[-+]?(\d+'-)?[\d /]+"$/.test(text);
