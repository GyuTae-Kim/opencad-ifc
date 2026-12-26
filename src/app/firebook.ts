/**
 * 방화구획도(106차)에 쓸 등급의 글을 읽는 법과 사용자가 넣은 값(순수 — DOM 없음). 구획을 짓고 뚫린 데를 찾는 것은 firegauge.ts, 넣는 칸은 firedlg.ts.
 *
 * - 등급의 글은 나라와 회사마다 다르다(REI 60 · F90 · EI2 30-C5 · 1시간 · 60분 · 1-1/2 HR). 버티는 분만 읽고, 글자(차염 · 차열)의 차이는 견주지 않는다. 어떻게 읽었는지 늘 보이고 사용자가 고친다
 * - 두 가지로 읽힐 수 있으면 읽지 않는다: 「2」는 2분인지 2시간인지, 「11/2 HR」는 5.5시간인지 1시간 30분인지 모른다. 등급이 있다는 것만 안다
 * - 등급이 여럿이면(R 120 / EI 60) 불과 열을 막는 것(E · I)의 낮은 쪽이다. 구조만 버티는 것은 구획을 지키지 않는다. 60/60/60처럼 셋으로 나눠 적은 것도 뒤의 둘이다
 * - 법의 값은 앱이 적지 않는다: 요구하는 등급과 구획의 넓이는 사용자가 넣는다. 넣지 않으면 문과 창은 그것이 난 벽의 등급과 견준다
 * - 결정(2026-12-26) 단위 없는 수는 15부터 360까지의 흔한 분(15 · 20 · 30 · 45 · 60 …)만 분으로 읽는다. 스스로 정했다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다
 */
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.fire';

export interface FireSet {
  /** 등급의 글마다 사용자가 정한 분(0이면 등급이 없는 것) */
  texts?: Record<string, number>;
  /** 구획을 두르는 벽과 바닥이, 거기 난 문과 창이 가져야 할 분 */
  wall?: number;
  leaf?: number;
  /** 구획 하나의 가장 넓은 넓이(m²) */
  area?: number;
  /** 등급이 적히지 않은 바닥판은 위아래를 나누지 않는 것으로 본다 */
  slabs?: true;
}

/** 글을 견줄 꼴 */
export const plainRating = (s: string): string => s.normalize('NFC').replace(/\s+/g, ' ').trim();

const NONE = /^([-–—]+|0+|n\/?a|none|no|nr|nfr|npd|unrated|non[- ]?rated|not rated|없음|해당 ?없음|비내화|無|無し|なし|无|keine?|ohne)$/i;
const HOUR = /(?:hours?|hrs?|h|시간|時間|小时|小時|stunden?|std)/.source;
const MINUTE = /(?:minutes?|minuten|mins?|분|分钟|分鐘|分|')/.source;
const PART = new RegExp(`(?:(\\d{1,2})[ -]+)?(\\d{1,2})/(\\d{1,2})[ -]?${HOUR}(?![a-z])`, 'i');
const WHOLE = new RegExp(`(\\d{1,2}(?:[.,]\\d{1,2})?)[ -]?${HOUR}(?![a-z])(?: ?(\\d{1,2})(?: ?${MINUTE})?(?!\\d))?`, 'i');
const SHORT = new RegExp(`(\\d{1,3})[ -]?${MINUTE}(?![a-z])`, 'i');
const TIMES = '15|20|30|45|60|90|120|150|180|240|300|360';
/** 글자와 분: EI의 첨자(EI1 · EI2)는 분이 아니다 */
const CLASS = new RegExp(`(?:^|[^a-z])([a-z]{1,4})(?:(?!(?:${TIMES})(?!\\d))[12](?=[ -]|(?:${TIMES})(?!\\d)))?[ -]{0,2}(${TIMES})(?!\\d)`, 'gi');
const FRL = /^(-|\d{1,3}) ?\/ ?(-|\d{1,3}) ?\/ ?(-|\d{1,3})$/;

/** 등급의 글에서 버티는 분. 등급이 없다는 글이면 0, 읽을 수 없으면 undefined */
export function minutesOf(text: string): number | undefined {
  // ½은 앞의 수와 붙어 11/2가 되지 않게 먼저 떼어 놓는다
  const s = plainRating(text.replace(/[¼½¾]/g, (c) => ` ${{ '¼': '1/4', '½': '1/2', '¾': '3/4' }[c]!}`).normalize('NFKC')).slice(0, 200);
  if (NONE.test(s)) return 0;
  /** 앞에 다른 수가 이어지면(1~2시간, 30/60분) 어느 쪽인지 모른다 */
  const joined = (at: number): boolean => /[\d][ ]?[-~/.,][ ]?$/.test(s.slice(0, at));
  const part = PART.exec(s);
  if (part) {
    const [whole, up, low] = [Number(part[1] ?? 0), Number(part[2]), Number(part[3])];
    return low && up < low && !joined(part.index) ? Math.round((whole + up / low) * 60) : undefined;
  }
  const hours = WHOLE.exec(s);
  if (hours) return joined(hours.index) ? undefined : Math.round(Number(hours[1]!.replace(',', '.')) * 60) + Number(hours[2] ?? 0);
  const short = SHORT.exec(s);
  if (short) return joined(short.index) ? undefined : Number(short[1]);
  const frl = FRL.exec(s);
  if (frl) return Math.min(...([frl[2]!, frl[3]!].map((v) => (v === '-' ? 0 : Number(v))) as [number, number]));
  const all = [...s.matchAll(CLASS)].map((m) => ({ name: m[1]!.toUpperCase(), min: Number(m[2]) }));
  if (all.length) {
    const holds = all.filter((x) => /[EI]/.test(x.name));
    return (holds.length ? holds : all).reduce((m, x) => Math.min(m, x.min), Infinity);
  }
  return new RegExp(`^(${TIMES})$`).test(s) ? Number(s) : undefined;
}

/** 넣은 것이 앞선다 */
export const readRating = (text: string, { texts }: FireSet): number | undefined => ((key) => (texts && Object.hasOwn(texts, key) ? texts[key] : minutesOf(key)))(plainRating(text));

const real = (v: unknown, least = 0): v is number => typeof v === 'number' && Number.isFinite(v) && v > least;
/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function fireSetOf(x: unknown): FireSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const texts = Object.entries(f.texts && typeof f.texts === 'object' ? f.texts : {}).filter((e): e is [string, number] => real(e[1], -1));
  return { ...(texts.length ? { texts: Object.fromEntries(texts) } : {}), ...(real(f.wall) ? { wall: f.wall } : {}), ...(real(f.leaf) ? { leaf: f.leaf } : {}), ...(real(f.area) ? { area: f.area } : {}), ...(f.slabs === true ? { slabs: true as const } : {}) };
}
export function readFire(): FireSet {
  try {
    return fireSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepFire(of: FireSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
