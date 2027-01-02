/**
 * 도면 묶음의 틀(95차, 순수 — DOM 없음): 고른 도면과 표, 넣을 것, 용지와 축척, 차례와 뺀 쪽, 단가와 한계 값과 방의 묶음을 이름 붙여 이 브라우저에 두고 파일로 주고받는다. 이 파일의 도면과 짝짓는 것은 setfit.ts, 고르는 칸은 setdesk.ts.
 *
 * - 자리는 번호가 아니라 이름으로 적는다: 층은 이름, 단면은 나란한 축의 이름(수평 단면은 층의 이름)과 거기서 잰 거리, 방은 층 · 번호 · 이름, 표와 입면도는 갈래와 차례. 이름으로 적을 수 없는 자리(이름 없는 층, 격자가 없는 파일의 단면)는 같은 파일
 *   (IfcProject의 GlobalId)에서만 쓴다
 * - 층을 모두 골랐으면 「모든 층」이다. 결정(2026-12-26): 두 층 집에서 만든 틀을 다섯 층 건물에 쓰면 다섯 층을 다 넣는다. 일부만 골랐으면 그 이름들이다
 * - 단가 · 한계 값 · 방의 묶음은 그것을 쓰는 표를 넣었을 때만 담는다. 표제란에 적는 것과 도면 번호는 담지 않는다(titleblock.ts). 앞 판도 담지 않는다: 파일을 다시 골라야 한다
 * - 앱이 정해 둔 것은 셋뿐이고(PRESETS), 용지와 축척은 정하지 않는다. 어느 도면을 내야 하는지는 나라와 발주처마다 다르다
 */
import { bookIn, storedOf, type Kept, type PriceBook, type Stored } from './billprices';
import type { Which } from './revise';
import { fireSetOf, type FireSet } from './firebook';
import { thermSetOf, type ThermSet } from './thermbook';
import { PAPERS } from './sheet';
import type { SheetChoice } from './sheetdlg';
import { LIMITS, type Limits } from './stairlimits';
import { safeLocalStorage } from './theme';
import { checkSetOf, type CheckSet } from './checkbook';
import { holeSetOf, type HoleSet } from './holebook';
import { ceilingSetOf, type CeilingSet } from './ceilingbook';
import { courseSetOf, type CourseSet } from './coursebook';
import { dewSetOf, type DewSet } from './dewbook';
import { drainSetOf, type DrainSet } from './drainbook';
import { spaceSetOf, type SpaceSet } from './spacebook';
import { reachSetOf, type ReachSet } from './reachbook';
import { moveSetOf, type MoveSet } from './movebook';
import { flowSetOf, type FlowSet } from './flowbook';
import { lightSetOf, type LightSet } from './lightbook';
import { hangSetOf, type HangSet } from './hangbook';
import { liftSetOf, type LiftSet } from './liftbook';
import { pourSetOf, type PourSet } from './pourbook';
import { scafSetOf, type ScafSet } from './scafbook';
import { digSetOf, type DigSet } from './digbook';
import { driveSetOf, type DriveSet } from './drivebook';
import { baySetOf, type BaySet } from './baybook';
import { fallSetOf, type FallSet } from './fallbook';
import { roomDewSetOf, type RoomDewSet } from './roomdewbook';
import { soundSetOf, type SoundSet } from './soundbook';
import { wheelSetOf, type WheelSet } from './wheelbook';
import { rainSetOf, type RainSet } from './rainbook';
import { lossSetOf, type LossSet } from './lossbook';
import { moldSetOf, type MoldSet } from './moldbook';
import { walkSetOf, type WalkSet } from './walkbook';

const KEY = 'opencad-ifc.sets';
const VERSION = 1;
const KIND = 'drawing-sets';
export const WHICH: readonly Which[] = ['interiors', 'holes', 'stairs', 'joinery', 'rooms', 'walls', 'frames', 'decks', 'areas', 'bill', 'services', 'walks', 'checks', 'molds', 'plan', 'inspect', 'therm', 'fires', 'losses', 'ceilings', 'courses', 'progress', 'assets', 'sun', 'dews', 'rains', 'falls', 'wheels', 'roomdews', 'sounds', 'drains', 'spaces', 'reaches', 'moves', 'flows', 'lights', 'hangs', 'lifts', 'pours', 'scaffolds', 'digs', 'drives', 'bays'];
/** 켜고 끄는 것들과 화면의 이름 */
export const TICKS = { sized: '치수', inside: '방 안 치수', layered: '켜 나눠 그리기', ceiling: '천장 설비', tags: '덕트·배관 크기와 높이', marks: '창호 번호', walls: '벽의 번호', frames: '기둥·보 번호', decks: '바닥·지붕·천장 번호', interiors: '전개도 표시', stairs: '계단 번호', ways: '나가는 길' } as const;
export type Tick = keyof typeof TICKS;

/** 층 하나: 이름과, 같은 이름의 층 of개 가운데 몇째인지(0부터). id는 이름이 없는 층(같은 파일에서만) */
export interface PlanMemo {
  storey: string;
  nth: number;
  of: number;
  id?: number;
}
/** 단면 하나: 평면의 종류와 (기울인 것이면) 법선, 뒤집었는지, 자리 — 나란한 축이나 층의 이름과 거기서 잰 거리(m), 이름이 없으면 모형 좌표(m — 같은 파일에서만) */
export interface CutMemo {
  as: 'x' | 'y' | 'z' | 'face' | 'view';
  dir?: number[];
  flip?: true;
  grid?: string;
  storey?: string;
  off: number;
}
export interface SetForm {
  name: string;
  /** 만든 파일의 IfcProject GlobalId */
  project?: string;
  plans: 'all' | PlanMemo[];
  /** 입면도: 0 앞 · 1 오른쪽 · 2 뒤 · 3 왼쪽 */
  sides: number[];
  /** now면 그때 화면에 켜 둔 단면 */
  cuts: 'now' | CutMemo[];
  tables: Which[];
  ticks: Tick[];
  /** 용지 · 방향 · 축척 · 파일 형식. 없으면 고른 것을 그대로 둔다 */
  sheet?: Pick<SheetChoice, 'paper' | 'way' | 'scale'> & { form: 'pdf' | 'dxf' };
  /** 옮긴 차례(setfit.ts keysOf의 열쇠) */
  seq?: string[];
  /** 표마다 뺀 쪽의 지문(drawset.ts printOf) */
  drop?: [Which, string[]][];
  /** 재료의 장부(billprices.ts — 99차부터 밀도 · 공종 · 단위 · 화폐 · 다른 이름까지) */
  prices?: Omit<Stored, 'prices'> & { list: Kept[] };
  limits?: Limits;
  /** 나가는 길의 띄우는 거리와 한계(96차). 켜고 끈 문은 담지 않는다: 파일마다 다르다 */
  walk?: WalkSet;
  /** 설계 점검의 한계들과 밖으로 볼 방(97차) */
  checks?: CheckSet;
  /** 구멍 도면의 여유와 묶는 거리와 한계(100차) */
  holes?: HoleSet;
  /** 거푸집의 규칙(101차) */
  molds?: MoldSet;
  /** 열관류율 표에 넣은 값(104차) */
  therm?: ThermSet;
  /** 결로 보기에 넣은 값(113차) */
  dew?: DewSet;
  /** 물매와 고이는 자리에 넣은 값(114차) */
  rain?: RainSet;
  fall?: FallSet;
  /** 바퀴로 갈 수 있는 길에 넣은 값(116차) */
  wheel?: WheelSet;
  roomDew?: RoomDewSet;
  sound?: SoundSet;
  /** 배수관의 물매에 넣은 값(120차). 나가는 관으로 고른 것은 담지 않는다: 파일마다 다르다 */
  drain?: DrainSet;
  /** 비워 둘 자리의 규칙(121차) */
  space?: SpaceSet;
  /** 닿는 범위의 규칙(122차) */
  reach?: ReachSet;
  /** 설비를 꺼내 갈 길의 값(123차) */
  move?: MoveSet;
  /** 덕트의 바람 빠르기와 압력의 값(124차) */
  flow?: FlowSet;
  /** 방마다 창의 넓이의 값(125차) */
  light?: LightSet;
  /** 덕트·배관 행거의 값(126차) */
  hang?: HangSet;
  pour?: PourSet;
  scaffold?: ScafSet;
  dig?: DigSet;
  drive?: DriveSet;
  bay?: BaySet;
  /** 양중 검토의 값(127차) */
  lift?: LiftSet;
  /** 방화구획도에 넣은 값(106차) */
  fire?: FireSet;
  groups?: [spot: string, group: string][];
  /** 열손실 표에 넣은 값과, 방에 붙인 온도와 환기 횟수(107차) */
  loss?: LossSet;
  temps?: [spot: string, group: string][];
  airs?: [spot: string, group: string][];
  /** 천장판의 크기와 놓는 법(108차) */
  ceiling?: CeilingSet;
  /** 방에 붙인 판의 크기(109차). 글은 m다 */
  tiles?: [spot: string, group: string][];
  /** 벽 나눔도에 넣은 값(109차) */
  courses?: CourseSet;
  /** 방화구획도의 방에 붙인 구획의 이름(107차) */
  compartments?: [spot: string, group: string][];
}

const ALL: Pick<SetForm, 'plans' | 'sides' | 'cuts'> = { plans: 'all', sides: [0, 1, 2, 3], cuts: 'now' };
const MARKS: Tick[] = ['sized', 'marks', 'walls', 'frames', 'decks'];
/** 앱이 정해 둔 것 셋(이름은 사전의 열쇠) */
export const PRESETS: readonly SetForm[] = [
  { name: '허가용', ...ALL, tables: ['stairs', 'joinery', 'rooms', 'areas'], ticks: ['sized', 'marks', 'stairs'] },
  { name: '시공용', ...ALL, tables: ['interiors', 'stairs', 'joinery', 'rooms', 'walls', 'frames', 'decks'], ticks: [...MARKS, 'inside', 'interiors', 'stairs'] },
  { name: '견적용', ...ALL, sides: [], cuts: [], tables: ['joinery', 'rooms', 'walls', 'frames', 'decks', 'bill', 'services'], ticks: MARKS },
];

export const bookOf = ({ list, ...rest }: NonNullable<SetForm['prices']>): PriceBook => bookIn({ ...rest, prices: list });
export const listOf = (book: PriceBook): NonNullable<SetForm['prices']> => (({ prices, ...rest }) => ({ list: prices, ...rest }))(storedOf(book));
/** 담을 것이 있는 장부인지 */
export const hasPrices = ({ list, floors, trades, cash }: NonNullable<SetForm['prices']>): boolean => list.length > 0 || floors || !!trades || !!cash;

const text = (x: unknown): x is string => typeof x === 'string';
const real = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const whole = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0;
const items = <T>(x: unknown, is: (v: unknown) => v is T): T[] => (Array.isArray(x) ? x.filter(is) : []);
const spot = (x: unknown): boolean => {
  try {
    const l = JSON.parse(String(x)) as unknown;
    return Array.isArray(l) && l.length === 3 && l.every(text);
  } catch {
    return false;
  }
};
/** 읽은 것에서 틀 하나를. 틀이 아니면 null. strange에는 이 앱이 모르는 표와 칸의 이름을 더한다 */
export function formOf(x: unknown, strange: Set<string> = new Set()): SetForm | null {
  const f = x as Partial<Record<keyof SetForm, unknown>> | null;
  if (!f || typeof f !== 'object' || !text(f.name) || !f.name.trim() || !(f.plans === 'all' || Array.isArray(f.plans))) return null;
  const known = <T extends string>(l: unknown, of: readonly T[]): T[] => {
    const all = items(l, text);
    for (const s of all) if (!of.includes(s as T)) strange.add(s);
    return of.filter((s) => all.includes(s));
  };
  const plan = (v: unknown): v is PlanMemo => ((p) => !!p && text(p.storey) && whole(p.nth) && whole(p.of) && (p.id === undefined || whole(p.id)))(v as PlanMemo | null);
  const cut = (v: unknown): v is CutMemo =>
    ((c) => !!c && ['x', 'y', 'z', 'face', 'view'].includes(c.as) && real(c.off) && [c.grid, c.storey].every((s) => s === undefined || text(s)) && (c.dir === undefined ? c.as === 'x' || c.as === 'y' || c.as === 'z' : Array.isArray(c.dir) && c.dir.length === 3 && c.dir.every(real) && Math.abs(Math.hypot(...c.dir) - 1) < 1e-6))(v as CutMemo | null);
  const sheet = f.sheet as SetForm['sheet'];
  const limits = f.limits as Record<string, unknown> | undefined;
  const prices = f.prices && typeof f.prices === 'object' ? listOf(bookOf(f.prices as NonNullable<SetForm['prices']>)) : undefined;
  const own = Object.fromEntries(LIMITS.flatMap((k) => (real(limits?.[k]) && (limits[k] as number) > 0 ? [[k, limits[k]]] : []))) as Limits;
  const walk = walkSetOf(f.walk);
  const checks = checkSetOf(f.checks);
  const named = (l: unknown): [string, string][] => items(l, (g): g is [string, string] => Array.isArray(g) && spot(g[0]) && text(g[1]) && !!g[1].trim());
  const [groups, compartments, temps, airs, tiles] = [named(f.groups), named(f.compartments), named(f.temps), named(f.airs), named(f.tiles)];
  const loss = lossSetOf(f.loss);
  const dew = dewSetOf(f.dew);
  const rain = rainSetOf(f.rain);
  const fall = fallSetOf(f.fall);
  const wheel = wheelSetOf(f.wheel);
  const roomDew = roomDewSetOf(f.roomDew);
  const sound = soundSetOf(f.sound);
  const drain = drainSetOf(f.drain);
  const space = spaceSetOf(f.space);
  const reach = reachSetOf(f.reach);
  const move = moveSetOf(f.move);
  const flow = flowSetOf(f.flow);
  const light = lightSetOf(f.light);
  const hang = hangSetOf(f.hang);
  const lift = liftSetOf(f.lift);
  const pour = pourSetOf(f.pour);
  const scaffold = scafSetOf(f.scaffold);
  const dig = digSetOf(f.dig);
  const drive = driveSetOf(f.drive);
  const bay = baySetOf(f.bay);
  const ceiling = ceilingSetOf(f.ceiling);
  const courses = courseSetOf(f.courses);
  const drop = items(f.drop, (d): d is [Which, string[]] => Array.isArray(d) && WHICH.includes(d[0] as Which) && Array.isArray(d[1]) && d[1].every(text));
  const seq = items(f.seq, text);
  return {
    name: f.name.trim(),
    ...(text(f.project) && f.project ? { project: f.project } : {}),
    plans: f.plans === 'all' ? 'all' : items(f.plans, plan),
    sides: [0, 1, 2, 3].filter((i) => items(f.sides, whole).includes(i)),
    cuts: f.cuts === 'now' ? 'now' : items(f.cuts, cut),
    tables: known(f.tables, WHICH),
    ticks: known(f.ticks, Object.keys(TICKS) as Tick[]),
    ...(sheet && PAPERS.some(([n]) => n === sheet.paper) && ['', 'wide', 'tall'].includes(sheet.way) && real(sheet.scale) && sheet.scale >= 0 ? { sheet: { paper: sheet.paper, way: sheet.way, scale: sheet.scale, form: sheet.form === 'dxf' ? ('dxf' as const) : ('pdf' as const) } } : {}),
    ...(seq.length ? { seq } : {}),
    ...(drop.length ? { drop } : {}),
    ...(prices && hasPrices(prices) ? { prices } : {}),
    ...(Object.keys(own).length ? { limits: own } : {}),
    ...(Object.keys(walk).length ? { walk } : {}),
    ...(checks.rules.length || checks.through ? { checks } : {}),
    ...(f.holes && typeof f.holes === 'object' ? { holes: holeSetOf(f.holes) } : {}),
    ...(f.molds && typeof f.molds === 'object' ? { molds: moldSetOf(f.molds) } : {}),
    ...(f.therm && typeof f.therm === 'object' ? { therm: thermSetOf(f.therm) } : {}),
    ...(f.fire && typeof f.fire === 'object' ? { fire: fireSetOf(f.fire) } : {}),
    ...(groups.length ? { groups } : {}),
    ...(compartments.length ? { compartments } : {}),
    ...(Object.keys(loss).length ? { loss } : {}),
    ...(Object.keys(dew).length ? { dew } : {}),
    ...(Object.keys(rain).length ? { rain } : {}),
    ...(Object.keys(fall).length ? { fall } : {}),
    ...(Object.keys(wheel).length ? { wheel } : {}),
    ...(Object.keys(roomDew).length ? { roomDew } : {}),
    ...(Object.keys(sound).length ? { sound } : {}),
    ...(Object.keys(drain).length ? { drain } : {}),
    ...(Object.keys(space).length ? { space } : {}),
    ...(Object.keys(reach).length ? { reach } : {}),
    ...(Object.keys(move).length ? { move } : {}),
    ...(Object.keys(flow).length ? { flow } : {}),
    ...(Object.keys(light).length ? { light } : {}),
    ...(Object.keys(hang).length ? { hang } : {}),
    ...(Object.keys(lift).length ? { lift } : {}),
    ...(Object.keys(pour).length ? { pour } : {}),
    ...(Object.keys(scaffold).length ? { scaffold } : {}),
    ...(Object.keys(dig).length ? { dig } : {}),
    ...(Object.keys(drive).length ? { drive } : {}),
    ...(Object.keys(bay).length ? { bay } : {}),
    ...(Object.keys(ceiling).length ? { ceiling } : {}),
    ...(tiles.length ? { tiles } : {}),
    ...(Object.keys(courses).length ? { courses } : {}),
    ...(temps.length ? { temps } : {}),
    ...(airs.length ? { airs } : {}),
  };
}

export function readForms(): SetForm[] {
  try {
    const x: unknown = JSON.parse(safeLocalStorage()?.getItem(KEY) ?? '[]');
    return Array.isArray(x) ? x.flatMap((f) => formOf(f) ?? []) : [];
  } catch {
    return [];
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepForms(list: readonly SetForm[]): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(list));
    return !!to;
  } catch {
    return false;
  }
}

/** 주고받는 파일의 글 */
export const packForms = (sets: readonly SetForm[]): string => `${JSON.stringify({ app: 'opencad-ifc', kind: KIND, version: VERSION, sets }, null, 1)}\n`;
/** 받은 파일에서. 틀의 파일이 아니면 null. bad는 읽지 못한 틀의 수, strange는 모르는 표와 칸의 이름, later면 더 새 판에서 적은 것 */
export function parseForms(source: string): { sets: SetForm[]; bad: number; strange: string[]; later: boolean } | null {
  try {
    const x = JSON.parse(source.replace(/^\u{feff}/u, '')) as { app?: unknown; kind?: unknown; version?: unknown; sets?: unknown } | null;
    if (x?.app !== 'opencad-ifc' || x.kind !== KIND || !Array.isArray(x.sets)) return null;
    const strange = new Set<string>();
    const sets = x.sets.flatMap((f) => formOf(f, strange) ?? []);
    return { sets, bad: x.sets.length - sets.length, strange: [...strange], later: real(x.version) && x.version > VERSION };
  } catch {
    return null;
  }
}
/** 이미 있는 이름이면 뒤에 수를 붙인다 */
export function freshName(name: string, taken: readonly string[]): string {
  let own = name;
  for (let n = 2; taken.includes(own); n++) own = `${name} (${n})`;
  return own;
}
