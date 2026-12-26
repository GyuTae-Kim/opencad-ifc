/**
 * 준공 인수인계 장부(111차)의 날과 주기의 셈, 사람이 넣은 것(순수 — DOM 없음). 기기를 모으고 방을 찾는 것은 assetjobs.ts, 표는 assetsheet.ts, 창은 assetdlg.ts, 파일에서 읽는 것은 src/ifc/model/assets.ts.
 *
 * - 달과 해는 달력으로 더한다: 1월 31일에서 한 달 뒤는 2월의 마지막 날이다. 몇째든 늘 시작한 날에서 바로 센다: 앞의 것에 한 달씩 더하면 2월 28일 다음이 3월 28일이 된다. 2월 29일에서 해마다면 윤년에는 다시 29일이다
 * - 보증이 끝나는 날: 적힌 것(WarrantyEndDate)이 먼저이고, 없으면 시작한 날에 기간을 더한 날이다. 마지막 날이 그날인지 그 앞날인지는 계약마다 다르므로 종이에 셈한 법을 적는다
 * - 빈 것: 빈 글과 「-」 · 「N/A」 · 「미정」 · 「TBD」처럼 적지 않았다는 글. 하나하나에 적힌 것이 이기지만, 하나하나의 것이 비었으면 형식의 것이다
 * - 결정(2026-12-27): 「3/4/2026」처럼 어느 쪽이 달인지 모르는 날은 읽지 않고 그 수를 말한다. 시각만 적은 기간(PT12H)은 날로 세지 않는다
 * - 넣은 주기는 이 브라우저에 프로젝트(IfcProject의 GlobalId)마다 둔다. 형식의 GlobalId로 잇고, 그것이 바뀐 판에서는 갈래와 이름이 같은 형식이 하나뿐일 때 잇는다. 파일에 담으려면 속성 표로 넣는다
 */
import type { AssetGroup, AssetSaid } from '../contracts';
import { type Day, daysIn } from './plandays';
import { safeLocalStorage } from './theme';

export const GROUP_WORDS: Readonly<Record<AssetGroup, string>> = { door: '문', window: '창', sanitary: '위생기구', mech: '기계 설비', elec: '전기와 제어', fire: '소방', lift: '승강기', etc: '갈래를 모르는 설비', furniture: '가구' };
export const GROUPS = Object.keys(GROUP_WORDS) as AssetGroup[];
/** 빠진 것을 셀 칸들. end는 보증이 끝나는 날(적힌 것이나 셈한 것), docs는 이어진 문서 */
export const NEED_WORDS = { maker: '제조사', model: '모델', serial: '일련번호', installed: '설치한 날', end: '보증이 끝나는 날', life: '예상 수명', cycle: '점검 주기', docs: '문서' } as const;
export type Need = keyof typeof NEED_WORDS;
export const NEEDS = Object.keys(NEED_WORDS) as Need[];
/** 빈 칸을 채워 넣을 때의 속성: 세트와 이름과 형(IFC4부터의 것) */
export const NEED_PROPS: Readonly<Partial<Record<Need, readonly (readonly [name: string, type: string])[]>>> = {
  maker: [['Pset_ManufacturerTypeInformation.Manufacturer', 'IFCLABEL']],
  model: [['Pset_ManufacturerTypeInformation.ModelReference', 'IFCLABEL']],
  serial: [['Pset_ManufacturerOccurrence.SerialNumber', 'IFCIDENTIFIER']],
  installed: [['Pset_InstallationOccurrence.InstallationDate', 'IFCDATE']],
  end: [['Pset_Warranty.WarrantyStartDate', 'IFCDATE'], ['Pset_Warranty.WarrantyPeriod', 'IFCDURATION']],
  life: [['Pset_ServiceLife.ServiceLifeDuration', 'IFCDURATION']],
  cycle: [['Pset_MaintenanceTriggerDuration.DurationMaintenanceLevel', 'IFCDURATION']],
};

const BLANK = /^(?:[-–—_.?*/]*|n\.?\/?a\.?|none|null|nil|tb[dac]|unknown|un(?:defined|set|specified)|not\s?(?:defined|known|specified|applicable)|미정|없음|모름|해당\s?없음|미기재|k\.?\s?a\.?|keine?|unbekannt|未定|未記入|不明|なし|無|无|未知|待定)$/i;
/** 적지 않았다는 글은 빈 글로 */
export const filled = (s: string | undefined): string => ((t) => (BLANK.test(t.normalize('NFKC').trim()) ? '' : t))((s ?? '').replace(/\s+/g, ' ').trim());
/** 하나하나의 것이 먼저다. over는 형식과 다르게 적힌 것 */
export function sayOf(s: AssetSaid | undefined): { v: string; over?: true } {
  const [own, type] = [filled(s?.own), filled(s?.type)];
  return { v: own || type, ...(own && type && own !== type ? { over: true as const } : {}) };
}

/** 달력의 기간: 달의 수와 날의 수 */
export interface Span {
  months: number;
  days: number;
}
/** ISO 8601의 기간에서. 날로 떨어지지 않으면 null */
export function spanOf(text: string): Span | null {
  const m = /^P(?:(\d+(?:\.\d+)?)Y)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)W)?(?:(\d+(?:\.\d+)?)D)?(?:T[\dHMS.]+)?$/i.exec(text.trim().replace(/,/g, '.'));
  if (!m) return null;
  const [y, mo, w, d] = m.slice(1).map((v) => Number(v ?? 0)) as [number, number, number, number];
  const span = { months: y * 12 + mo, days: w * 7 + d };
  return Number.isInteger(span.months) && Number.isInteger(span.days) && span.months + span.days > 0 ? span : null;
}
/** 날에 기간의 n배를 더한다 */
export function addSpan(day: Day, { months, days }: Span, n = 1): Day {
  const at = new Date(day * 86_400_000);
  const all = at.getUTCFullYear() * 12 + at.getUTCMonth() + months * n;
  const [y, m] = [Math.floor(all / 12), ((all % 12) + 12) % 12];
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return Date.UTC(y, m, Math.min(at.getUTCDate(), last)) / 86_400_000 + days * n;
}
/** from에서 되풀이하는 날들 가운데 [day, end)에 드는 것. 시작한 날은 넣지 않는다 */
export function datesIn(from: Day, span: Span, day: Day, end: Day): Day[] {
  const out: Day[] = [];
  // 한 번의 길이를 가장 길게 잡아 그 앞에서 시작한다
  const long = span.months * 31 + span.days;
  for (let n = Math.max(1, Math.floor((day - from) / long)); ; n++) {
    const d = addSpan(from, span, n);
    if (d >= end) return out;
    if (d >= day) out.push(d);
  }
}
/** 날의 글. 어느 쪽이 달인지 모르면 null, 빈 글이면 undefined */
export function dateOf(text: string): Day | null | undefined {
  if (!text) return undefined;
  // 긴 글은 날이 아니다: 날을 찾는 식은 글이 길면 느리다
  if (text.length > 60) return null;
  const all = Object.values(daysIn(text) ?? {});
  return all.length && all.every((d) => d === all[0]) ? all[0]! : null;
}

export const UNIT_WORDS = { day: '날마다', week: '주마다', month: '개월마다', year: '년마다' } as const;
export type Unit = keyof typeof UNIT_WORDS;
export const UNITS = Object.keys(UNIT_WORDS) as Unit[];
/** 사람이 넣은 주기: 몇 일 · 주 · 달 · 해마다, 시작한 날(없으면 기기마다 설치한 날) */
export interface Cycle {
  every: number;
  unit: Unit;
  from?: Day;
  /** 형식의 갈래와 이름: GlobalId가 바뀐 판에서 잇는다 */
  alt: string;
}
export const spanIn = ({ every, unit }: Pick<Cycle, 'every' | 'unit'>): Span => ({ months: unit === 'month' ? every : unit === 'year' ? every * 12 : 0, days: unit === 'day' ? every : unit === 'week' ? every * 7 : 0 });
/** 기간을 넣는 칸의 꼴로 */
export const unitsOf = ({ months, days }: Span): { every: number; unit: Unit }[] => [...(months ? [months % 12 ? { every: months, unit: 'month' as const } : { every: months / 12, unit: 'year' as const }] : []), ...(days ? [days % 7 ? { every: days, unit: 'day' as const } : { every: days / 7, unit: 'week' as const }] : [])];

/** 세트의 날과 기간의 형: IFC2X3에는 IfcDate와 IfcDuration이 없어 글로 넣는다. 읽을 때는 어느 쪽이든 같다 */
export const propsFor = (need: Need, old: boolean): (readonly [name: string, type: string])[] => (NEED_PROPS[need] ?? []).map(([name, type]) => [name, old && /^IFC(DATE|DURATION)$/.test(type) ? 'IFCLABEL' : type]);

export interface AssetBook {
  /** 관리할 것으로 고른 갈래와, 빠진 것을 셀 칸 */
  groups: ReadonlySet<AssetGroup>;
  needs: ReadonlySet<Need>;
  cycles: ReadonlyMap<string, Cycle>;
}
const SET_KEY = 'opencad-ifc.handover';
const FIRST: readonly AssetGroup[] = GROUPS.filter((g) => g !== 'furniture');
const FIRST_NEEDS: readonly Need[] = ['maker', 'model', 'serial', 'installed', 'end', 'cycle'];
const listOf = <T extends string>(x: unknown, of: readonly T[], first: readonly T[]): Set<T> => new Set(Array.isArray(x) ? of.filter((v) => x.includes(v)) : first);
/** 형식마다 넣은 주기. 꼴이 아닌 것은 뺀다 */
export function cyclesIn(own: unknown): Map<string, Cycle> {
  const good = (c: unknown): c is Cycle => ((x) => !!x && Number.isInteger(x.every) && x.every! > 0 && x.every! <= 9999 && UNITS.includes(x.unit!) && typeof x.alt === 'string' && (x.from === undefined || (Number.isInteger(x.from) && Math.abs(x.from) < 1e5)))(c as Partial<Cycle> | null);
  return new Map((Array.isArray(own) ? own : []).flatMap((e: unknown): [string, Cycle][] => (Array.isArray(e) && typeof e[0] === 'string' && good(e[1]) ? [[e[0], ((c: Cycle): Cycle => ({ every: c.every, unit: c.unit, ...(c.from === undefined ? {} : { from: c.from }), alt: c.alt }))(e[1])]] : [])));
}
/** 읽은 것에서. 꼴이 아닌 것은 뺀다 */
export function bookOf(set: unknown, own: unknown): AssetBook {
  const f = (set && typeof set === 'object' ? set : {}) as Record<string, unknown>;
  return { groups: listOf(f.groups, GROUPS, FIRST), needs: listOf(f.needs, NEEDS, FIRST_NEEDS), cycles: cyclesIn(own) };
}
const stored = (key: string): unknown => {
  try {
    return JSON.parse(safeLocalStorage()?.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};
export const readAssets = (project: string): AssetBook => bookOf(stored(SET_KEY), project ? stored(`${SET_KEY}.${project}`) : null);
/** 기억한다. 주기를 두지 못했으면(프로젝트를 모르거나 자리가 없음) false */
export function keepAssets(project: string, { groups, needs, cycles }: AssetBook): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(SET_KEY, JSON.stringify({ groups: [...groups], needs: [...needs] }));
    if (project) to?.setItem(`${SET_KEY}.${project}`, JSON.stringify([...cycles]));
    return !!to && (!!project || !cycles.size);
  } catch {
    return false;
  }
}
/** 형식에 넣은 주기를 찾는다. twins는 갈래와 이름이 같은 형식의 수 */
export function cycleOf(cycles: AssetBook['cycles'], kind: { key: string; alt: string }, here: ReadonlySet<string>, twins: number): Cycle | undefined {
  const own = cycles.get(kind.key);
  if (own || twins > 1) return own;
  const old = [...cycles].filter(([k, c]) => c.alt === kind.alt && !here.has(k));
  return old.length === 1 ? old[0]![1] : undefined;
}
