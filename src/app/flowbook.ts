/**
 * 덕트의 바람 빠르기와 압력(124차)에 사용자가 넣는 값(순수 — DOM 없음): 끝마다의 풍량, 공기의 온도, 거칠기, 이음의 손실 계수, 기기의 압력, 넘지 말 빠르기. 셈은 flowgauge.ts, 모으는 것은 flowjobs.ts, 표와 그림은 flowsheet.ts, 넣는 칸은 flowdlg.ts.
 *
 * - 앱은 어느 값도 정하지 않는다. 넣지 않은 것은 셈하지 않거나 「빠짐」으로 적는다
 * - 줄은 「무엇 | 값」이고 앞의 줄부터 맞춰 본다. 「무엇」은 엘보 · 티 · 리듀서 · 댐퍼 · 디퓨저 같은 갈래의 말(다섯 언어)이거나, 이름 · 형식 · 계통에 든 말이다. *는 모두다
 * - 티의 줄은 계수가 둘이다: 곧게 지나는 쪽 | 꺾어 나가는 쪽
 * - 풍량은 단위를 적지 않으면 시간당 m³(m³/h)다. m³/s · L/s · m³/min · cfm도 적을 수 있다. 파일에 적힌 풍량이 있으면 그것이 먼저다
 * - 한 치수 크게 해 보기(125차)의 크기의 표는 안쪽 치수다: 둥근 덕트의 지름들과 네모 덕트의 변들. 단위를 적지 않으면 mm이고 cm · m · in(")도 적을 수 있다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다. 송풍기로 고른 것과 덕트마다 직접 바꿔 볼 크기(126차)는 파일마다다(walkbook.ts ExitBook)
 */
import { plain, wordsOf } from './checkbook';
import type { AirSize } from './flowgauge';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.airflow';
/** 송풍기나 갈래의 뿌리로 고른 것을 적어 두는 데 */
export const FANS = 'opencad-ifc.airroots';
/** 덕트마다 직접 바꿔 볼 크기를 적어 두는 데(126차) */
export const SIZES = 'opencad-ifc.airsizes';
/** 갈래의 말 */
export type FlowKind = 'bend' | 'tee' | 'trans' | 'damper' | 'link' | 'flex' | 'end' | 'open' | 'filter' | 'coil' | 'silencer' | 'box' | 'unit' | 'fan';
/** 한 줄: 무엇과 값들(SI — m³/s · Pa · m · 계수) */
export interface FlowRow {
  what: string;
  v: number;
  /** 티에서 꺾어 나가는 쪽의 계수 */
  side?: number;
}
export interface FlowSet {
  /** 끝마다의 풍량(m³/s) */
  ends?: FlowRow[];
  /** 공기의 온도(°C)와 기압(Pa — 없으면 표준 대기압) */
  temp?: number;
  press?: number;
  rough?: FlowRow[];
  coef?: FlowRow[];
  drop?: FlowRow[];
  /** 손실 계수를 곱할 동압: 없으면 이음의 끝 쪽(갈래), fan이면 송풍기 쪽(모인 쪽) */
  side?: 'fan';
  main?: number;
  leg?: number;
  tail?: number;
  /** 넘지 말 1 m의 마찰(Pa/m) */
  rate?: number;
  /** 바꿔 볼 크기의 표(m, 작은 것부터): 둥근 덕트의 지름과 네모 덕트의 변. both면 네모 덕트의 높이도 키운다 */
  round?: number[];
  rect?: number[];
  both?: true;
  /** 이름이나 형식이나 계통에 이 말이 든 것은 뺀다 */
  skip?: string;
}
/** 점도의 식이 맞는 온도(°C) */
export const TEMPS = [-20, 400] as const;
/** 표준 대기압(Pa) */
export const ATM = 101325;
export const LIMITS = ['main', 'leg', 'tail'] as const;
/** 크기의 표에 넣을 수 있는 치수(m)와 1 m의 마찰(Pa/m) */
export const GIRTHS = [0.01, 20] as const;
export const RATES = [0.001, 1000] as const;
export const ROWS = ['ends', 'coef', 'drop', 'rough'] as const;
export type FlowTable = (typeof ROWS)[number];
/** 줄마다의 값의 가장 작은 것과 큰 것(SI) */
const SPAN: Readonly<Record<FlowTable, readonly [number, number]>> = { ends: [0, 1000], coef: [-20, 1000], drop: [0, 20000], rough: [0, 0.05] };

const WORDS: Readonly<Record<FlowKind, RegExp>> = {
  bend: /^(엘보|곡관|elbows?|bends?|bogen|bögen|krümmer|エルボ|曲がり|弯头|彎頭)$/i,
  tee: /^(티|분기|tees?|junctions?|t-stücke?|abzweige?|ティー|チーズ|分岐|三通|四通)$/i,
  trans: /^(리듀서|레듀샤|레듀서|reducers?|transitions?|übergang|übergänge|reduzierung(en)?|レデューサー?|レジューサー?|变径|大小头|異徑|変径)$/i,
  damper: /^(댐퍼|dampers?|klappen?|drosselklappen?|ダンパー?|风阀|風閥)$/i,
  link: /^(연결 ?이음|couplings?|connectors?|verbinder|継手|连接件)$/i,
  flex: /^(플렉시블|플렉시블 ?덕트|자바라|flex|flexible|flexibel|flexible ?ducts?|flexrohre?|フレキ|フレキシブル(ダクト)?|软管|软风管|柔性)$/i,
  end: /^(디퓨저|그릴|air ?terminals?|diffusers?|grilles?|registers?|luftauslässe|luftauslass|吹出口|制気口|风口|散流器)$/i,
  open: /^(열린 ?끝|open ?ends?|offene ?enden|offenes ?ende|開いた端|開放端|敞开端|敞口)$/i,
  filter: /^(필터|filters?|フィルター?|过滤器)$/i,
  coil: /^(코일|coils?|heizregister|kühlregister|コイル|盘管)$/i,
  silencer: /^(소음기|silencers?|schalldämpfer|消音器|サイレンサー?)$/i,
  box: /^(vav|cav|변풍량|air ?terminal ?box(es)?|volumenstromregler|変風量|变风量箱?)$/i,
  unit: /^(공조기|ahu|air ?handlers?|air ?handling ?units?|rlt-gerät|klimagerät|空調機|空调机组|空调箱)$/i,
  fan: /^(송풍기|팬|fans?|ventilator(en)?|送風機|ファン|风机)$/i,
};
export const kindSaid = (word: string): FlowKind | undefined => (Object.keys(WORDS) as FlowKind[]).find((k) => WORDS[k].test(word.normalize('NFKC').trim()));
/** 줄의 「무엇」이 이것에 맞는지: 갈래의 말이거나 이름에 든 말. 쉼표로 여럿 */
export const fits = (what: string, kinds: readonly FlowKind[], title: string): boolean => {
  if (what.trim() === '*') return true;
  const own = plain(title);
  return wordsOf(what).some((w) => own.includes(w) || ((k) => k !== undefined && kinds.includes(k))(kindSaid(w)));
};
export const rowFor = (rows: readonly FlowRow[] | undefined, kinds: readonly FlowKind[], title: string): FlowRow | undefined => rows?.find((r) => fits(r.what, kinds, title));

/** 「1,000」은 천인지 1인지 알 수 없어 받지 않는다 */
const num = (s: string): number => (/^-?\d{1,3}(,\d{3})+$/.test(s) ? NaN : ((t) => (/^-?(\d{1,9}(\.\d{1,9})?|\.\d{1,9})$/.test(t) ? Number(t) : NaN))(s.replace(',', '.')));
/** 풍량의 단위(m³/s로) */
const FLOWS: readonly (readonly [RegExp, number])[] = [[/^(m3\/h|m³\/h|cmh|㎥\/h)?$/i, 1 / 3600], [/^(m3\/s|m³\/s|cms)$/i, 1], [/^(m3\/min|m³\/min|cmm)$/i, 1 / 60], [/^(l\/s|lps)$/i, 1e-3], [/^(cfm|ft3\/min|ft³\/min)$/i, 0.3048 ** 3 / 60]];
export function flowSaid(text: string): number | undefined {
  const m = /^(-?[\d.,]{1,20})([^\d\s]\S{0,9})?$/.exec(text.normalize('NFKC').replace(/\s/g, ''));
  const v = m ? num(m[1]!) : NaN;
  const by = m && FLOWS.find(([r]) => r.test(m[2] ?? ''))?.[1];
  return by && Number.isFinite(v) ? v * by : undefined;
}
/** 크기의 표를 읽는다: 빈칸이나 쉼표나 줄바꿈으로 나눈 치수들(쉼표는 늘 나누는 것이다: 「1,000」은 받지 않는다). 읽지 못한 것이 있으면 그 글 */
export function girthsSaid(text: string): number[] | { bad: string } {
  const out: number[] = [];
  for (const word of text.replace(/[\u2033\u201d]/g, '"').normalize('NFKC').split(/[\s,;\u3001]+/).filter(Boolean)) {
    const m = /^([\d.]{1,12})(mm|cm|m|in|")?$/i.exec(word);
    const v = m ? num(m[1]!) * ({ cm: 0.01, m: 1, in: 0.0254, '"': 0.0254 }[(m[2] ?? '').toLowerCase()] ?? 1e-3) : NaN;
    if (!(v >= GIRTHS[0] && v <= GIRTHS[1])) return { bad: word };
    out.push(v);
  }
  return sorted(out);
}
/** 직접 바꿔 볼 크기(126차): 「250」과 「Ø250」은 둥근 덕트의 안지름, 「400x200」은 네모 덕트의 안쪽 폭과 높이. 읽지 못하면 undefined */
export function sizeSaid(text: string): AirSize | undefined {
  const s = text.normalize('NFKC').trim();
  const bare = s.replace(/^[\u00d8\u00f8\u03a6\u03c6\u2300]/, '');
  const sides = bare.split(/[x\u00d7*]/i).map((c) => ((l) => (Array.isArray(l) && l.length === 1 ? l[0]! : NaN))(girthsSaid(c)));
  const [w, h] = sides;
  if (sides.some((v) => Number.isNaN(v)) || sides.length > 2 || (h !== undefined && bare !== s)) return undefined;
  return h === undefined ? { form: 'round', w: w!, h: w! } : { form: 'rect', w: w!, h };
}
/** 적어 두는 글(mm) */
export const sizeKept = ({ form, w, h }: AirSize): string => (form === 'round' ? [w] : [w, h]).map((v) => String(Number((v * 1000).toFixed(3)))).join('x');
const sorted = (l: readonly number[]): number[] => [...l].sort((a, b) => a - b).filter((v, i, all) => !i || v - all[i - 1]! > 1e-6);
export const girthText = (l: readonly number[] | undefined): string => (l ?? []).map((v) => Number((v * 1000).toFixed(2))).join(', ');
/** 줄의 값: 풍량은 단위까지, 거칠기는 mm, 압력은 Pa */
const valueOf = (table: FlowTable, text: string): number | undefined => {
  const v = table === 'ends' ? flowSaid(text) : ((n) => (Number.isFinite(n) ? n * (table === 'rough' ? 1e-3 : 1) : undefined))(num(text.normalize('NFKC').replace(/\s/g, '').replace(table === 'rough' ? /mm$/i : table === 'drop' ? /pa$/i : /$^/, '')));
  return v !== undefined && v >= SPAN[table][0] && v <= SPAN[table][1] ? v : undefined;
};
export type FlowLack = 'cells' | 'value' | 'twice';
/** 넣은 표를 읽는다. 값만 있는 줄은 모두(*)다. 읽지 못한 줄이 있으면 그 줄(1부터)과 까닭 */
export function flowRows(table: FlowTable, text: string): FlowRow[] | { line: number; why: FlowLack } {
  const out: FlowRow[] = [];
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    if (!raw.trim()) continue;
    const at = { line: i + 1 };
    const cells = raw.split(/[|\t]/).map((c) => c.normalize('NFKC').trim());
    while (cells.length > 1 && !cells.at(-1)) cells.pop();
    if (cells.length === 1) cells.unshift('*');
    if (cells.length > (table === 'coef' ? 3 : 2) || !cells[0]) return { ...at, why: 'cells' };
    const [v, side] = cells.slice(1).map((c) => valueOf(table, c));
    if (v === undefined || (cells.length > 2 && side === undefined)) return { ...at, why: 'value' };
    if (out.some((r) => plain(r.what) === plain(cells[0]!))) return { ...at, why: 'twice' };
    out.push({ what: cells[0]!, v, ...(side === undefined ? {} : { side }) });
  }
  return out;
}
/** 줄의 값을 화면의 수로: 풍량은 m³/h, 거칠기는 mm */
export const shownRow = (table: FlowTable, v: number): number => Number((v * (table === 'ends' ? 3600 : table === 'rough' ? 1e3 : 1)).toPrecision(9));
export const flowText = (table: FlowTable, rows: readonly FlowRow[] | undefined): string => (rows ?? []).map((r) => [r.what, shownRow(table, r.v), ...(r.side === undefined ? [] : [shownRow(table, r.side)])].join(' | ')).join('\n');

/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function flowSetOf(x: unknown): FlowSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const real = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && v >= lo && v <= hi;
  const rows = (table: FlowTable): FlowRow[] => (Array.isArray(f[table]) ? (f[table] as unknown[]) : []).flatMap((r): FlowRow[] => {
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    return typeof o.what === 'string' && o.what.trim() && real(o.v, ...SPAN[table]) ? [{ what: o.what.trim(), v: o.v, ...(table === 'coef' && real(o.side, ...SPAN.coef) ? { side: o.side } : {}) }] : [];
  });
  const skip = typeof f.skip === 'string' ? f.skip.trim() : '';
  return {
    ...Object.fromEntries(ROWS.flatMap((t) => ((l) => (l.length ? [[t, l]] : []))(rows(t)))),
    ...(real(f.temp, ...TEMPS) ? { temp: f.temp } : {}), ...(real(f.press, 3e4, 2e5) && f.press !== ATM ? { press: f.press } : {}),
    ...(f.side === 'fan' ? { side: 'fan' as const } : {}),
    ...Object.fromEntries(LIMITS.flatMap((k) => (real(f[k], 0.01, 100) ? [[k, f[k]]] : []))),
    ...(real(f.rate, ...RATES) ? { rate: f.rate } : {}),
    ...Object.fromEntries((['round', 'rect'] as const).flatMap((k) => ((l) => (l.length ? [[k, l]] : []))(sorted((Array.isArray(f[k]) ? (f[k] as unknown[]) : []).filter((v): v is number => real(v, ...GIRTHS)))))),
    ...(f.both === true ? { both: true as const } : {}),
    ...(skip ? { skip } : {}),
  };
}
export function readFlows(): FlowSet {
  try {
    return flowSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepFlows(of: FlowSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
