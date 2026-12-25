/**
 * 도면의 치수를 글로(76차, 순수 — DOM 없음). 길이 단위가 피트인 파일은 북미의 건축 도면처럼 피트-인치와 분수로(`14'-7 5/8"`), 그 밖의 파일은 전처럼 그 단위의 소수로 적는다.
 *
 * - 꼴: 피트와 인치 사이는 줄표, 인치가 0이어도 적고(`7'-0"`), 1피트보다 짧으면 인치만 적는다(`7 5/8"`). 층의 높이는 늘 피트부터 적는다(`+0'-6"`).
 *   (LibreTexts 「Fundamentals - Drawings and Specifications」 1장을 읽음: 줄표와 0인치. 1피트보다 짧은 것은 검색 요지)
 * - 결정(2026-12-25): 분수는 1/32인치까지다. 합판처럼 32분의 몇 인치인 두께를 그대로 적을 수 있고, 반올림해도 0.4 mm 안이다. 1/64부터는 종이에서 읽기 어렵다
 * - 결정(2026-12-25): 1/32인치로 떨어지지 않는 값은 가장 가까운 값을 적고 앞에 `~`를 붙인다. 떨어진다고 보는 것은 적은 값이 잰 값과 0.1 mm(그물의 float32가 보장하는 자리) 안일 때다.
 *   미터법으로 지은 벽을 피트 파일로 내보내면 대개 떨어지지 않는다: 반올림한 값을 정확한 값처럼 적지 않는다
 * - 한 줄의 값들은 함께 적는다: 0.1 mm씩 벗어난 것이 여럿이면 적은 그대로 더한 값이 전체와 달라진다. `~`가 없는 값들의 합이 잰 합에서 반 눈금 넘게 벌어지면 많이 벗어난 것부터(똑같이 벗어난 것은 함께) `~`를 붙인다
 * - 장면의 원점에서 먼 층은 그물의 자리가 거칠다. 그만큼 눈금도 거칠게 한다(1/16, 1/8 …)
 */

/** 한 줄에 놓인 값들(파일의 단위) → 글들 */
export type Say = (row: readonly number[]) => string[];

/** 1인치를 나누는 가장 잔 눈금 */
export const FINEST = 32;
/** 잰 값의 정밀도(m) */
const SURE = 1e-4;

/** 길이 단위가 피트인지(국제 피트와 미국 측량 피트) */
export const isFoot = (toMetre: number): boolean => Math.abs(toMetre / 0.3048 - 1) < 1e-4;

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
  const n = at.map(Math.round);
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
  return { parts, n, rough };
}

/** 치수를 적는 함수. digits는 피트가 아닌 파일의 소수 자리, sure는 잰 값의 정밀도(m) */
export function sayer(toMetre: number, digits: number, sure = SURE): Say {
  if (!isFoot(toMetre)) return (row) => row.map((v) => String(Number(v.toFixed(digits))));
  return (row) => {
    const { parts, n, rough } = graded(row, toMetre, Math.max(sure, SURE));
    return n.map((v, i) => `${rough[i] ? '~' : ''}${written(Math.abs(v), parts, false)}`);
  };
}

/** 높이나 자리 하나(부호와 함께). plus면 0보다 큰 값에 +, 0에 ±를 붙인다 */
export function sayAt(v: number, toMetre: number, digits: number, plus = false): string {
  if (!isFoot(toMetre)) {
    const s = String(Number(v.toFixed(digits)));
    return !plus ? s : s === '0' ? '±0' : `${v > 0 ? '+' : ''}${s}`;
  }
  const { parts, n: [n], rough: [rough] } = graded([v], toMetre, SURE);
  return `${rough ? '~' : ''}${n! < 0 ? '-' : plus ? (n ? '+' : rough ? '' : '±') : ''}${written(Math.abs(n!), parts, true)}`;
}

/** 가장 가까운 값을 적은 글인지(층의 이름 뒤에 적은 높이까지) */
export const isRough = (text: string): boolean => /(^| )~[-+]?(\d+'-)?[\d /]+"$/.test(text);
