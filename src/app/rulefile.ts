/**
 * 규칙을 한 파일로 주고받기(129차, 순수 — DOM 없음): 비워 둘 자리 · 닿는 범위 · 덕트·배관 행거 · 양중 검토에 넣은 값을 한 파일에 담고, 받은 파일의 것이 내 것과 무엇이 다른지 견준다. 보이고 고르는 칸은 ruledesk.ts.
 *
 * - 도면 묶음의 틀(setform.ts)이 이미 담는 값들이다. 틀은 고른 도면과 차례까지 한 현장의 것을 모두 담고, 이 파일은 다른 현장에서도 쓸 규칙만 담는다
 * - 현장의 것은 담지 않는다(SITE): 층 · 공정표의 일 · 크레인과 야적장의 자리 · 서는 차례 · 놓을 수 있는 데 · 넘어갈 높이 · 크레인마다 맡길 것. 모형에서 고른 것의 자리와 둘레가 들어 있을 수 있다. 사람의 이름과 연 파일의 이름도 담지 않는다
 * - 읽을 때는 한 줄이라도 꼴이 아니면 그 줄을 통째로 버리고 센다. 빠진 칸은 뜻이 달라진다(폭을 비우면 기구의 폭이다). 창의 글 칸이 되읽지 못할 줄도 버린다
 * - 같은지는 화면에 적히는 글로 본다: 다른 단위로 넣어 끝자리만 다른 값을 다르다고 하지 않는다
 */
import { chartRows, chartText, bodyRows, bodyText, boomRows, boomText, liftSetOf, type LiftSet, type LiftUnit, METRIC, stuffRows, unitFor, weightRows, weightText } from './liftbook';
import { plain } from './checkbook';
import { DRAWN, hangRows, hangSetOf, type HangSet, hangText, heftUnit, type HeftUnit, loadRows, loadText, ROOM } from './hangbook';
import { LOW, reachSetOf, type ReachSet, rulesIn as reachIn, rulesText as reachText } from './reachbook';
import { Sheet } from './sheet';
import { rulesIn as spaceIn, rulesText as spaceText, spaceSetOf, type SpaceSet } from './spacebook';

const KIND = 'rules';
const VERSION = 1;
export interface RuleSets {
  space?: SpaceSet;
  reach?: ReachSet;
  hang?: HangSet;
  lift?: LiftSet;
}
export type RuleKind = keyof RuleSets;
export const RULE_KINDS: readonly RuleKind[] = ['space', 'reach', 'hang', 'lift'];
/** 이 현장의 것이라 파일에 담지 않고, 파일의 것으로 바꿔도 내 것을 남기는 것 */
export const SITE: readonly (keyof LiftSet)[] = ['floors', 'task', 'cranes', 'yards', 'stores', 'over', 'order', 'zones', 'hands'];

/** 화면에 적는 단위 */
interface Units {
  /** 짧은 길이 */
  name: string;
  k: number;
  lift: LiftUnit;
  heft: HeftUnit;
}
export const unitsOf = (toMetre: number): Units => (Sheet.feet(toMetre) ? { name: 'in', k: 0.0254, lift: unitFor(toMetre), heft: heftUnit(true) } : { name: 'mm', k: 1e-3, lift: unitFor(toMetre), heft: heftUnit(false) });
type Say = (ko: string) => string;
type Row = Record<string, unknown> | string;
/** 줄을 여럿 넣는 칸 */
interface ListField {
  key: string;
  label(u: Units, say: Say): string;
  /** 한 줄의 글. 정격 표는 여러 줄이다 */
  text(row: Row, u: Units, say: Say): string[];
  /** 창의 글 칸이 이 글을 되읽는지 */
  back(row: Row): unknown;
  /** 같은 줄이 둘인지 보는 이름 */
  twin(row: Row): string;
}
interface OneField {
  key: string;
  label(u: Units, say: Say): string;
  /** 비었을 때도 글을 줄 수 있다(처음 값) */
  text(v: unknown, u: Units, say: Say): string;
}
type Field = ListField | OneField;
const isList = (f: Field): f is ListField => 'back' in f;

const shown = (v: unknown, k: number): string => (typeof v === 'number' ? String(Number((v / k).toFixed(3))) : '');
const named = (key: string, ko: string): Pick<Field, 'key' | 'label'> => ({ key, label: (_, say) => say(ko) });
const short = (key: string, ko: string, bare?: number): OneField => ({ key, label: ({ name }, say) => `${say(ko)} (${name})`, text: (v, { k }) => shown(v ?? bare, k) });
const words = (key: string, ko: string, bare = ''): OneField => ({ ...named(key, ko), text: (v) => (typeof v === 'string' ? v : bare) });
/** off는 켜져 있으면 값이 없는 것(바닥판의 밑에 달기) */
const tick = (key: string, ko: string, off = false): OneField => ({ ...named(key, ko), text: (v, _, say) => say(!!v !== off ? '켬' : '끔') });
const list = <T>(key: string, label: ListField['label'], text: (rows: T[], u: Units, say: Say) => string, back: (text: string) => unknown, twin: (row: T) => string): ListField => ({
  key, label, text: (row, u, say) => text([row as T], u, say).split('\n'), back: (row) => back(text([row as T], SI, (s) => s)), twin: (row) => twin(row as T),
});
const SI: Units = { name: 'm', k: 1, lift: METRIC, heft: heftUnit(false) };
const own = (ko: string): ListField['label'] => (_, say) => say(ko);
const heavy = (key: 'hook' | 'gear', ko: string): OneField => ({ key, label: ({ lift }, say) => `${say(ko)} (${lift.heavy})`, text: (v, { lift }) => shown(v, lift.kg) });
const bears = (key: string, ko: string): OneField => ({ key, label: ({ heft }, say) => `${say(ko)} (${heft.heavy})`, text: (v, { heft }) => shown(v, heft.kg) });
const long = (key: string, ko: string): OneField => ({ key, label: ({ lift }, say) => `${say(ko)} (${lift.long})`, text: (v, { lift }) => shown(v, lift.m) });
/** 적는 법이 저만의 것인 값 */
const single = (f: OneField): OneField => f;
const byName = (r: { name: string }): string => plain(r.name);
const byWhat = (r: { what: string }): string => plain(r.what);

interface Kind {
  title: string;
  of: (x: unknown) => object;
  fields: readonly Field[];
}
export const BOOK: Readonly<Record<RuleKind, Kind>> = {
  space: {
    title: '비워 둘 자리', of: spaceSetOf,
    fields: [
      list('rules', own('규칙'), (rows: NonNullable<SpaceSet['rules']>, { k }, say) => spaceText(rows, k, say), (t) => spaceIn(t, 1), (r) => JSON.stringify(r)),
      single({ ...named('axis', '배치 축에서 앞이 되는 쪽'), text: (v, _, say) => (typeof v === 'string' ? say(`배치 축의 ${v.replace('-', '\u2212').toUpperCase()}`) : say('같은 형식의 벽에 붙은 것에서 배움')) }),
      words('skip', '막는 것으로 보지 않을 것의 이름에 든 말'), tick('shut', '닫힌 문짝은 막는 것으로 보지 않음'), tick('pairs', '두 기구의 빈 자리끼리 겹치는 것도 적음'),
    ],
  },
  reach: {
    title: '닿는 범위', of: reachSetOf,
    fields: [
      list('rules', own('규칙'), (rows: NonNullable<ReachSet['rules']>, { k }, say) => reachText(rows, k, say), (t) => reachIn(t, 1), (r) => JSON.stringify(r)),
      single({ key: 'low', label: ({ name }, say) => say(`막지 않는 칸막이의 높이 (${name})`), text: (v, { k }) => shown(v ?? LOW, k) }),
    ],
  },
  hang: {
    title: '덕트·배관 행거', of: hangSetOf,
    fields: [
      list('rows', own('종류와 크기마다의 간격'), (rows: NonNullable<HangSet['rows']>, { k }) => hangText(rows, k), (t) => hangRows(t, 1), (r) => [plain(r.what), r.from, r.to].join('|')),
      short('tip', '끝과 기기에서 첫 행거까지'), short('bend', '꺾이거나 갈라지는 이음쇠에서 첫 행거까지'), short('near', '이음쇠와 끝에서 띄울 거리'), short('short', '이보다 짧은 토막에는 달지 않기'),
      list('ties', own('한 달대에 묶을 것'), (rows: string[]) => rows.join('\n'), (t) => t.split(/\r?\n/), (r) => r), short('beside', '묶을 관의 옆면의 사이'), short('level', '묶을 관의 밑면의 높이 차'),
      list('loads', ({ heft }, say) => `${say('관마다의 무게')} (${heft.per}, ${heft.heavy})`, (rows: NonNullable<HangSet['loads']>, { k, heft }) => loadText(rows, k, heft), (t) => loadRows(t, 1, SI.heft), (r) => [plain(r.what), r.from, r.to].join('|')),
      list('hefts', ({ heft }, say) => `${say('따로 무거운 것')} (${heft.heavy})`, (rows: NonNullable<HangSet['hefts']>, { heft }) => weightText(rows, heft.kg), (t) => weightRows(t, 1, 1e5), byWhat),
      bears('bear', '행거 하나가 받아도 되는 무게'), bears('bearTie', '가로대 하나가 받아도 되는 무게'),
      tick('noSlab', '바닥판과 지붕의 밑에 달기', true), tick('noBeam', '보의 밑에 달기', true), short('side', '보의 옆면에서 이만큼 안이면 옆에 달기'), short('most', '달대의 가장 긴 길이'), short('room', '달대가 다른 것에서 떨어질 거리', ROOM),
      tick('pierce', '천장판은 뚫고 올라가기'), words('skip', '막는 것으로 보지 않을 것의 이름에 든 말'), words('leave', '행거를 달지 않을 관의 이름이나 계통에 든 말'), words('drawn', '그려진 행거의 이름에 든 말', DRAWN),
    ],
  },
  lift: {
    title: '양중 검토', of: liftSetOf,
    fields: [
      words('what', '들 것의 이름이나 종류'), words('leave', '들지 않을 것의 이름이나 종류'), tick('apart', '모듈을 풀어 부재마다 들기'),
      list('stuffs', ({ lift }, say) => `${say('재료의 단위 무게')} (${lift.dense})`, (rows: NonNullable<LiftSet['stuffs']>, { lift }) => weightText(rows, lift.kgm3), (t) => stuffRows(t, METRIC), byWhat),
      list('each', ({ lift }, say) => `${say('하나의 무게')} (${lift.heavy})`, (rows: NonNullable<LiftSet['each']>, { lift }) => weightText(rows, lift.kg), (t) => weightRows(t, METRIC.kg), byWhat),
      {
        // 정격은 한 줄만 달라도 못 드는 것이 드는 것이 된다: 표의 이름을 줄마다 붙여 어느 줄이 다른지 보인다
        ...list('charts', ({ lift }, say) => `${say('정격 표')} (${lift.long}, ${lift.heavy})`, (rows: NonNullable<LiftSet['charts']>, { lift }) => chartText(rows, lift), (t) => chartRows(t, METRIC), byName),
        text: (row: Row, { lift }: Units) => ((c) => chartText([c], lift).split('\n').map((l, i) => (i ? `[${c.name}] ${l}` : l)))(row as unknown as NonNullable<LiftSet['charts']>[number]),
      },
      list('booms', ({ lift }, say) => `${say('붐의 치수')} (${lift.long})`, (rows: NonNullable<LiftSet['booms']>, { lift }, say) => boomText(rows, lift, say('수평')), (t) => boomRows(t, METRIC), byName),
      list('bodies', ({ lift }, say) => `${say('차지하는 크기')} (${lift.long})`, (rows: NonNullable<LiftSet['bodies']>, { lift }) => bodyText(rows, lift), (t) => bodyRows(t, METRIC), byName),
      heavy('hook', '후크의 무게'), heavy('gear', '매다는 도구의 무게'), single({ ...named('use', '정격에서 쓸 몫'), text: (v) => (typeof v === 'number' ? `${shown(v, 0.01)}%` : '') }),
      long('sling', '후크에서 부재의 윗면까지'), long('clear', '놓을 자리 위로 비울 높이'), long('room', '붐과 매단 부재에서 둘 여유'),
      tick('noYard', '들어 올리는 데는 보지 않기'), tick('byPlan', '서는 차례를 비웠으면 공정표의 날짜로 알기'), tick('seek', '넣은 데에서 모두 들 수 있는 자리 찾기'), tick('share', '한 대로 모자라면 여러 대로 나누기'),
      single({ ...named('stand', '크레인 여러 대를 쓰는 법'), text: (v, _, say) => say(v === 'together' ? '함께 서 있음' : v === 'turns' ? '차례로 씀(한 대를 치운 뒤 다음 대)' : '정하지 않음') }),
    ],
  },
};
type Bag = Record<string, unknown>;
const bag = (x: unknown): Bag => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Bag) : {});
const filled = (v: unknown): boolean => v !== undefined && v !== null;

/** 파일에 담을 것만. 담을 것이 없는 갈래는 뺀다 */
function carried(sets: RuleSets): RuleSets {
  return Object.fromEntries(RULE_KINDS.flatMap((kind) => {
    const { of, fields } = BOOK[kind];
    const clean = of(sets[kind]) as Bag;
    const kept = fields.flatMap(({ key }) => (filled(clean[key]) ? [[key, clean[key]]] : []));
    return kept.length ? [[kind, Object.fromEntries(kept)]] : [];
  })) as RuleSets;
}
/** 담을 것이 있는 갈래들 */
export const filledIn = (sets: RuleSets): RuleKind[] => RULE_KINDS.filter((k) => k in carried(sets));
export const packRules = (sets: RuleSets): string => `${JSON.stringify({ app: 'opencad-ifc', kind: KIND, version: VERSION, rules: carried(sets) }, null, 1)}\n`;

/** 읽은 그대로인지: 빠지거나 바뀐 칸이 하나도 없는지 */
function like(raw: unknown, got: unknown): boolean {
  if (typeof raw === 'string') return raw.trim() === got;
  if (Array.isArray(raw)) return Array.isArray(got) && raw.length === got.length && raw.every((v, i) => like(v, got[i]));
  if (!raw || typeof raw !== 'object') return raw === got;
  const [a, b] = [raw as Bag, bag(got)];
  return Object.keys({ ...a, ...b }).every((k) => (filled(a[k]) || filled(b[k]) ? like(a[k], b[k]) : true));
}
export interface RulesRead {
  sets: RuleSets;
  /** 꼴이 아니어서 버린 줄과 값의 수 */
  bad: number;
  /** 이 앱이 모르는 값의 수(더 새 앱의 것이거나, 담지 않기로 한 현장의 것) */
  strange: number;
  later: boolean;
}
/** 받은 파일에서. 규칙의 파일이 아니면 null */
export function parseRules(source: string): RulesRead | null {
  let x: Bag;
  try {
    x = bag(JSON.parse(source.replace(/^\u{feff}/u, '')));
  } catch {
    return null;
  }
  if (x.app !== 'opencad-ifc' || x.kind !== KIND || !x.rules || typeof x.rules !== 'object' || Array.isArray(x.rules)) return null;
  const sets: Bag = {};
  const rules = x.rules as Bag;
  let [bad, strange] = [0, Object.keys(rules).filter((k) => !RULE_KINDS.includes(k as RuleKind)).length];
  for (const kind of RULE_KINDS) {
    if (!filled(rules[kind])) continue;
    const { of, fields } = BOOK[kind];
    const raw = bag(rules[kind]);
    if (raw !== rules[kind]) {
      bad++;
      continue;
    }
    strange += Object.keys(raw).filter((k) => filled(raw[k]) && !fields.some((f) => f.key === k)).length;
    const read = (key: string, v: unknown): unknown => (of({ [key]: v }) as Bag)[key];
    const kept: Bag = {};
    for (const f of fields) {
      const v = raw[f.key];
      if (!filled(v)) continue;
      if (!isList(f) || !Array.isArray(v)) {
        const got = isList(f) ? undefined : read(f.key, v);
        if (got !== undefined && like(v, got)) kept[f.key] = got;
        else bad++;
        continue;
      }
      const seen = new Set<string>();
      const rows = (v as unknown[]).flatMap((r): Row[] => {
        const got = read(f.key, [r]) as Row[] | undefined;
        const one = got?.length === 1 && like(r, got[0]) ? got[0]! : undefined;
        // 칸을 나누는 글자가 든 이름은 글 칸에서 다른 줄이 된다
        const back = one === undefined ? undefined : f.back(one);
        if (one === undefined || !Array.isArray(back) || back.length !== 1 || !alike(one, back[0]) || seen.has(f.twin(one))) return (bad++, []);
        seen.add(f.twin(one));
        return [one];
      });
      if (rows.length) kept[f.key] = rows;
    }
    if (Object.keys(kept).length) sets[kind] = kept;
  }
  return { sets: sets as RuleSets, bad, strange, later: typeof x.version === 'number' && x.version > VERSION };
}
/** 글로 적었다 읽은 것이 같은 줄인지: 말은 그대로, 수는 적는 자리까지(무게는 0.0001 t) */
function alike(a: unknown, b: unknown): boolean {
  if (typeof a === 'string') return typeof b === 'string' && a.normalize('NFKC').trim() === b.normalize('NFKC').trim();
  if (typeof a === 'number') return typeof b === 'number' && Math.abs(a - b) < 0.06;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => alike(v, b[i]));
  if (!a || typeof a !== 'object') return a === b;
  return Object.keys({ ...(a as Bag), ...bag(b) }).every((k) => ((p, q) => (!filled(p) && !filled(q)) || alike(p, q))((a as Bag)[k], bag(b)[k]));
}

/** 다른 것 하나. 줄이면 내 것에만 있는 줄과 파일에만 있는 줄 */
export interface RuleGap {
  label: string;
  /** 줄이 아닌 값: 내 것과 파일의 것. 비었으면 빈 글 */
  one?: [mine: string, theirs: string];
  gone?: string[];
  more?: string[];
  /** 양쪽에 있는 줄의 차례가 다르다: 앞의 줄부터 맞춰 보는 것은 답이 달라진다 */
  moved?: true;
}
const rowsIn = (f: ListField, set: Bag, u: Units, say: Say): string[] => ((Array.isArray(set[f.key]) ? set[f.key] : []) as Row[]).flatMap((r) => f.text(r, u, say));
/** 내 것과 파일의 것에서 다른 것들. 갈래가 파일에 없으면 부르지 않는다 */
export function gapsOf(kind: RuleKind, mine: RuleSets, theirs: RuleSets, toMetre: number, say: Say): RuleGap[] {
  const u = unitsOf(toMetre);
  const [a, b] = [carried({ [kind]: mine[kind] })[kind], carried({ [kind]: theirs[kind] })[kind]].map(bag) as [Bag, Bag];
  return BOOK[kind].fields.flatMap((f): RuleGap[] => {
    const label = f.label(u, say);
    if (!isList(f)) return ((p, q) => (p === q ? [] : [{ label, one: [p, q] as [string, string] }]))(f.text(a[f.key], u, say), f.text(b[f.key], u, say));
    const [p, q] = [rowsIn(f, a, u, say), rowsIn(f, b, u, say)];
    const [has, had] = [new Set(p), new Set(q)];
    const [gone, more] = [p.filter((l) => !had.has(l)), q.filter((l) => !has.has(l))];
    const moved = p.filter((l) => had.has(l)).join('\n') !== q.filter((l) => has.has(l)).join('\n');
    return gone.length || more.length || moved ? [{ label, ...(gone.length ? { gone } : {}), ...(more.length ? { more } : {}), ...(moved ? { moved: true as const } : {}) }] : [];
  });
}
/** 파일의 것으로 바꾼 것. 이 현장의 것은 내 것을 남긴다 */
export function takenIn<K extends RuleKind>(kind: K, mine: RuleSets, theirs: RuleSets): NonNullable<RuleSets[K]> {
  const kept = kind === 'lift' ? Object.fromEntries(SITE.flatMap((k) => (filled(mine.lift?.[k]) ? [[k, mine.lift![k]]] : []))) : {};
  return { ...kept, ...structuredClone(theirs[kind]) } as NonNullable<RuleSets[K]>;
}
