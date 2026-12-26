/**
 * 준공 인수인계 장부의 표(111차, 순수 — DOM 없음): 방마다의 수, 형식마다의 수와 빠진 칸, 형식마다 하나하나, 점검 주기, 이어진 문서, 수명이 다하는 해. 점검 달력은 달마다의 표이고, 방 하나의 종이에는 그 방의 기기와 문과 창과 마감이 든다. 셈은 assetjobs.ts, 칸은 thermsheet.ts tableCells.
 *
 * - 어느 나라나 단체의 인수인계 서식이 아니고, 점검 주기가 법에 맞는지도 앱은 모른다고 종이에 적는다
 * - 두 방 사이의 문은 두 방의 줄에 모두 세고 합계에는 한 번이라, 줄을 더한 것이 합계보다 클 수 있다고 적는다
 * - 방을 형상으로 찾은 것은 어떻게 찾았는지를 비고에 적는다(천장 속 · 가까운 방 · 두 방 사이). 파일의 방이 형상과 다르면 둘을 다 적는다
 * - 점검한 기록과 밀린 점검과 파일에 적힌 유지 보수의 일은 달력과 장부에, 자산 대장은 장부에 든다(112차). 방 하나의 종이에는 그 방의 것만
 * - 형식마다의 표에서 모두 같은 제조사와 모델은 머리에 한 번 적고, 다르면 줄마다 적는다. 비어 있는 칸은 칸째 빠진다
 */
import type { AssetRepeat, ExpressId, ModelIndexData } from '../contracts';
import { GROUP_WORDS, GROUPS, NEED_WORDS, type Need, NEEDS, unitsOf, type Span } from './assetbook';
import type { Asset, AssetRoom, AssetsFound, By, Deed, Due, Job, Kind, What } from './assetjobs';
import type { Base } from './assetlog';
import { fmtCount, fmtNum } from './format';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { money, signOf } from './money';
import { dayName } from './plancal';
import { dayText, type Day } from './plandays';
import type { Paced, PlanCut } from './plancut';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { tableCells, type Table } from './thermsheet';

const LAYER = 'IfcAsset';
export type View = { what: 'all' | 'calendar' } | { what: 'room'; room: number };
/** 자산의 값 넷 */
const DEED_COSTS = ['취득한 값', '지금의 값', '바꾸는 값', '장부의 값'] as const;
const WHATS: Readonly<Record<What, string>> = { check: '정기 점검', job: '파일에 적힌 일', warranty: '보증이 끝남', life: '수명이 다함' };
/** 다음 점검을 세는 법(112차) */
export const BASE_WORDS: Readonly<Record<Base, string>> = { plan: '정한 날에서(시작한 날의 차례 그대로)', done: '한 날에서(마지막으로 한 날부터 다시)' };
const BYS: Readonly<Record<By, string>> = { said: '파일의 관계', in: '방 안', above: '천장 속', near: '가까운 방', between: '두 방 사이의 벽 속', sides: '문과 창의 두 쪽', none: '방을 찾지 못함' };
/** 방의 마감: RoomCover의 칸과 이름, 넓이나 길이 */
const COVERS = [['floor', '바닥', 'floor', 'm²'], ['wall', '벽', 'net', 'm²'], ['ceiling', '천장', 'ceiling', 'm²'], ['skirting', '걸레받이', 'skirt', 'm']] as const;

/** 기간의 글: 1년 · 6개월 · 2주 */
export const spanText = (s: Span): string => unitsOf(s).map(({ every, unit }) => ((n) => uiText(unit === 'day' ? `${n}일` : unit === 'week' ? `${n}주` : unit === 'month' ? `${n}개월` : `${n}년`))(fmtCount(every))).join(' ');
/** 되풀이의 글: 6개월 · 달: 3, 9 · 날: 15 · 4번 */
export function repeatText({ unit, every, days, weekdays, months, nth, times }: AssetRepeat): string {
  const u = uiText;
  const list = (word: string, l: readonly (number | string)[]): string => `${u(word)}: ${l.join(', ')}`;
  return [
    spanText({ months: unit === 'month' ? every : unit === 'year' ? every * 12 : 0, days: unit === 'day' ? every : unit === 'week' ? every * 7 : 0 }),
    ...(months ? [list('달', months)] : []), ...(days ? [list('날', days)] : []), ...(weekdays ? [list('요일', weekdays.map((d) => dayName(d - 1)))] : []),
    ...(nth ? [nth > 0 ? list('몇째', [nth]) : list('끝에서 몇째', [-nth])] : []), ...(times === undefined ? [] : [u(`${fmtCount(times)}번`)]),
  ].join(' · ');
}
export const jobText = ({ name, path = [] }: Pick<Job, 'name' | 'path'>): string => [...path, name || uiText('이름 없는 일')].join(' · ');
export const roomText = ({ number, name }: Pick<AssetRoom, 'number' | 'name'>): string => [number, name].filter(Boolean).join(' ') || uiText('이름 없는 방');
export const kindText = ({ name, cls, pre }: Kind): string => name || [cls, pre].filter(Boolean).join(' ');

export class AssetBoard {
  private soon: Map<Asset, Day> | null = null;
  constructor(readonly found: AssetsFound, private readonly unit: ModelIndexData['lengthUnit'], readonly view: View = { what: 'all' }) {}
  get empty(): boolean {
    return !this.found.assets.length;
  }
  private get id(): ExpressId {
    return this.found.assets[0]?.thing.id ?? 0;
  }
  private floor(a: { floor: { name: string } | null }): string {
    return a.floor?.name || uiText('층 없음');
  }
  private room(i: number): string {
    return roomText(this.found.site.rooms[i]!);
  }
  /** 든 방들. 두 쪽이면 빗금으로 */
  rooms({ rooms }: { rooms: readonly number[] }): string {
    return rooms.map((i) => this.room(i)).join(' / ') || uiText('방 없음');
  }
  /** 하나를 부르는 이름: 태그, 없으면 이름. 문과 창은 창호표의 번호를 앞에(그 번호는 종류의 것이라 하나하나를 가르지 못한다) */
  tag({ thing: { mark, fact } }: Asset): string {
    return [mark, fact.tag || fact.name].filter(Boolean).join(' · ') || `#${fact.id}`;
  }
  private day(d: Day | undefined): string {
    return d === undefined ? '' : dayText(d);
  }
  /** 방을 어떻게 알았는지 가운데 읽는 사람이 살펴볼 것 */
  private place({ thing: t }: Asset): string {
    return [
      ...(t.by === 'above' || t.by === 'near' || t.by === 'between' ? [uiText(BYS[t.by])] : []),
      ...(t.apart ? [`${uiText('놓인 자리로는')} ${this.rooms({ rooms: t.apart })}`] : []),
    ].join(' · ');
  }
  private remark(a: Asset): string {
    return [this.place(a), ...(a.unread.length ? [`${uiText('읽지 못한 글:')} ${a.unread.join(', ')}`] : []), ...(a.made ? [uiText('보증의 끝은 셈한 날')] : []), ...(a.deeded ? [uiText('설치한 날은 자산에 적힌 편입한 날')] : [])].filter(Boolean).join(' · ');
  }
  /** 줄 하나에 든 것들의 번호 */
  private tags(l: readonly Asset[]): string {
    return l.map((x) => this.tag(x)).join(', ');
  }
  private once(l: readonly Asset[], of: (a: Asset) => string): string | null {
    const all = new Set(l.map(of));
    return all.size === 1 ? [...all][0]! : null;
  }

  /** 방마다의 수 */
  private roomTable(): Table {
    const u = uiText;
    const n = fmtCount;
    const { assets, site } = this.found;
    const groups = GROUPS.filter((g) => assets.some((a) => a.thing.kind.group === g));
    const by = new Map<string, Asset[]>();
    const put = (k: string, a: Asset): void => void (by.get(k) ?? by.set(k, []).get(k)!).push(a);
    for (const a of assets) a.thing.rooms.length ? a.thing.rooms.forEach((i) => put(`r${i}`, a)) : put(`f${a.thing.floor?.key ?? ''}`, a);
    const row = (name: string, floor: string, l: readonly Asset[], zones = ''): string[] => [name, floor, ...groups.map((g) => ((c) => (c ? n(c) : ''))(l.filter((a) => a.thing.kind.group === g).length)), n(l.length), n(l.reduce((s, a) => s + a.missing.length, 0)), zones];
    const rooms = site.rooms.flatMap((r, i) => ((l) => (l ? [row(roomText(r), this.floor(r), l, r.zones.join(', '))] : []))(by.get(`r${i}`)));
    const loose = [...site.floors.map((f) => f.key), ''].flatMap((k) => ((l) => (l ? [row(u('방 없음'), this.floor(l[0]!.thing), l)] : []))(by.get(`f${k}`)));
    const empty = site.rooms.length - rooms.length;
    return { mark: u('방마다의 수'), count: u(`방 ${n(rooms.length)}개`) + (empty > 0 ? ` · ${u(`기기가 없는 방 ${n(empty)}개는 적지 않음`)}` : ''), heads: [u('방'), u('층'), ...groups.map((g) => u(GROUP_WORDS[g])), u('모두'), u('빠진 칸'), u('구역')], rows: [...rooms, ...loose, row(u('합계'), '', assets)] };
  }
  /** 형식마다의 수와 빠진 칸 */
  private kindTable(): Table {
    const u = uiText;
    const n = fmtCount;
    const { kinds, assets, book } = this.found;
    const needs = NEEDS.filter((k) => book.needs.has(k));
    const lack = (l: readonly Asset[], k: Need): string => ((c) => (c ? n(c) : '0'))(l.filter((a) => a.missing.includes(k)).length);
    return {
      mark: u('형식마다의 수와 빠진 칸'), count: u(`형식 ${n(kinds.length)}가지`),
      heads: [u('형식'), u('기기의 갈래'), u('개수'), ...needs.map((k) => u(NEED_WORDS[k])), 'IFC'],
      rows: [...kinds.map(({ kind, items }) => [kindText(kind), u(GROUP_WORDS[kind.group]), n(items.length), ...needs.map((k) => lack(items, k)), [kind.cls, kind.pre].filter(Boolean).join(' ')]), [u('합계'), '', n(assets.length), ...needs.map((k) => lack(assets, k)), '']],
    };
  }
  /** 형식 하나의 하나하나 */
  private itemTable({ kind, items }: AssetsFound['kinds'][number]): Table {
    const u = uiText;
    const [maker, model] = [this.once(items, (a) => a.maker), this.once(items, (a) => a.model || a.article)];
    return {
      mark: kindText(kind), count: [u(`모두 ${fmtCount(items.length)}개`), maker, model].filter(Boolean).join(' · '),
      heads: [u('번호'), u('층'), u('방'), u('계통'), ...(maker === null ? [u('제조사')] : []), ...(model === null ? [u('모델')] : []), u('일련번호'), u('설치한 날'), u('보증이 끝나는 날'), u('수명이 다하는 날'), u('비고')],
      rows: items.map((a) => [this.tag(a), this.floor(a.thing), this.rooms(a.thing), a.thing.fact.systems.join(', '), ...(maker === null ? [a.maker] : []), ...(model === null ? [a.model || a.article] : []), a.serial, this.day(a.installed), this.day(a.end), this.day(a.life), this.remark(a)]),
    };
  }
  private cycleTable(): Table[] {
    const u = uiText;
    const rows = this.found.kinds.flatMap(({ kind, items }) => {
      const by = new Map<string, Asset[]>();
      for (const a of items) if (a.span) ((k) => (by.get(k) ?? by.set(k, []).get(k)!).push(a))(JSON.stringify([a.span, a.how, a.from ?? null]));
      return [...by.values()].map((l) => [kindText(kind), spanText(l[0]!.span!), u(l[0]!.how === 'own' ? '넣은 값' : '파일에 적힘'), l[0]!.from === undefined ? u('모름') : dayText(l[0]!.from), fmtCount(l.length)]);
    });
    return rows.length ? [{ mark: u('점검 주기'), count: '', heads: [u('형식'), u('주기'), u('어디서'), u('시작한 날'), u('개수')], rows }] : [];
  }
  private docTable(): Table[] {
    const u = uiText;
    const by = new Map<string, { name: string; url: string; kind: string; n: number }>();
    for (const a of this.found.assets) for (const d of a.docs) ((k) => (by.get(k) ?? by.set(k, { name: d.name, url: d.url, kind: kindText(a.thing.kind), n: 0 }).get(k)!).n++)(JSON.stringify([a.thing.kind.key, d.name, d.url]));
    return by.size ? [{ mark: u('이어진 문서'), count: u(`모두 ${fmtCount(by.size)}개`), heads: [u('문서'), u('형식'), u('개수'), u('문서의 자리')], rows: [...by.values()].map((d) => [d.name, d.kind, fmtCount(d.n), d.url === d.name ? '' : d.url]) }] : [];
  }
  private lifeTable(): Table[] {
    const u = uiText;
    const by = new Map<string, { year: number; kind: string; n: number }>();
    for (const a of this.found.assets) if (a.life !== undefined) ((y) => ((k) => (by.get(k) ?? by.set(k, { year: y, kind: kindText(a.thing.kind), n: 0 }).get(k)!).n++)(`${y} ${a.thing.kind.key}`))(Number(dayText(a.life).slice(0, 4)));
    return by.size ? [{ mark: u('수명이 다하는 해'), count: '', heads: [u('해'), u('형식'), u('개수')], rows: [...by.values()].sort((a, b) => a.year - b.year || (a.kind < b.kind ? -1 : 1)).map((x) => [String(x.year), x.kind, fmtCount(x.n)]) }] : [];
  }
  private work({ what, job }: Pick<Due, 'what' | 'job'>): string {
    return job ? jobText(job) : uiText(WHATS[what]);
  }
  /** 층과 방과 형식. 기기에 잇지 않은 일이면 비운다 */
  private spot([a]: readonly Asset[]): [string, string, string] {
    return a ? [this.floor(a.thing), this.rooms(a.thing), kindText(a.thing.kind)] : ['', '', ''];
  }
  private count({ items, job }: Pick<Due, 'items' | 'job'>): string {
    return items.length ? fmtCount(items.length) : job?.more ? uiText(`장부에 없는 요소 ${fmtCount(job.more)}개`) : '';
  }
  private dueRow(d: Due): string[] {
    // 날마다처럼 잦은 점검은 날을 늘어놓지 않는다
    const days = d.days.length > 10 ? `${dayText(d.days[0]!).slice(8)} ~ ${dayText(d.days.at(-1)!).slice(8)} (${uiText(`${fmtCount(d.days.length)}번`)})` : d.days.map((x) => dayText(x).slice(8)).join(', ');
    return [this.work(d), days, ...this.spot(d.items), this.count(d), this.tags(d.items)];
  }
  /** 밀린 점검과 일: 가장 먼저 했어야 하는 날과 그 뒤로 지난 수 */
  private lateTable(i?: number): Table[] {
    const u = uiText;
    const rows = this.found.late.flatMap((d) => ((l) => (l.length || (i === undefined && !d.items.length) ? [[this.work(d), dayText(d.days[0]!), fmtCount(d.days.length), ...this.spot(l), this.count({ ...d, items: l }), this.tags(l)]] : []))(i === undefined ? d.items : d.items.filter((a) => a.thing.rooms.includes(i))));
    return rows.length ? [{ mark: u('밀린 점검'), count: u(`모두 ${fmtCount(rows.length)}개`), heads: [u('하는 일'), u('했어야 하는 날'), u('지난 횟수'), u('층'), u('방'), u('형식'), u('개수'), u('번호')], rows }] : [];
  }
  /** 점검한 기록: 새것부터, 한 번에 적은 것 가운데 층과 방과 형식이 같은 것끼리 */
  private visitTable(i?: number): Table[] {
    const u = uiText;
    const rows = this.found.log.visits.flatMap(({ visit, items, job }) => {
      const by = new Map<string, Asset[]>();
      for (const a of items) if (i === undefined || a.thing.rooms.includes(i)) ((k) => (by.get(k) ?? by.set(k, []).get(k)!).push(a))(JSON.stringify([a.thing.floor?.key ?? '', a.thing.rooms, a.thing.kind.key]));
      return [...by.values()].map((l) => [dayText(visit.day), visit.work ? (job ? jobText(job) : u('이 모형에 없는 일')) : u(WHATS.check), visit.who, ...this.spot(l), fmtCount(l.length), this.tags(l), visit.memo]);
    });
    return rows.length ? [{ mark: u('점검한 기록'), count: u(`모두 ${fmtCount(rows.length)}줄`), heads: [u('한 날'), u('하는 일'), u('한 사람'), u('층'), u('방'), u('형식'), u('개수'), u('번호'), u('메모')], rows }] : [];
  }
  /** 파일에 적힌 유지 보수의 일 */
  private jobTable(): Table[] {
    const u = uiText;
    const { site: { jobs, things }, dues, late } = this.found;
    const rows = jobs.map((j) => {
      const next = [...late, ...dues].filter((d) => d.job === j).reduce((m, d) => Math.min(m, d.days[0]!), Infinity);
      const kinds = [...j.of.reduce((m, i) => ((k) => m.set(k, (m.get(k) ?? 0) + 1))(kindText(things[i]!.kind)), new Map<string, number>())];
      return [jobText(j), j.every ? repeatText(j.every) : u(j.odd ? '읽지 못한 되풀이' : '한 번'), this.day(j.start) || j.unread || u('모름'), this.day(j.done), next < Infinity ? dayText(next) : '', [...kinds.map(([k, n]) => `${k} ×${fmtCount(n)}`), ...(j.more ? [u(`장부에 없는 요소 ${fmtCount(j.more)}개`)] : [])].join(', ') || u('이어진 기기 없음')];
    });
    return rows.length ? [{ mark: u('파일에 적힌 유지 보수의 일'), count: u(`모두 ${fmtCount(rows.length)}개`), heads: [u('일'), u('되풀이'), u('시작하는 날'), u('마친 날'), u('다음 날'), u('형식')], rows }] : [];
  }
  private costs({ costs, money: currency }: Deed): string[] {
    return costs.map((c) => (c === null ? '' : money(c, currency ? { sign: signOf(currency) } : {})));
  }
  /** 자산 대장(IfcAsset) */
  private deedTable(): Table[] {
    const u = uiText;
    const rows = this.found.site.deeds.map((d) => [[d.number, d.name].filter(Boolean).join(' ') || u('이름 없음'), this.day(d.since), d.owner ?? '', d.user ?? '', d.keeper ?? '', ...this.costs(d), [fmtCount(d.of.length), ...(d.more ? [u(`장부에 없는 요소 ${fmtCount(d.more)}개`)] : [])].join(' · ')]);
    return rows.length ? [{ mark: u('파일에 적힌 자산'), count: u(`모두 ${fmtCount(rows.length)}개`), heads: [u('자산'), u('편입한 날'), u('소유'), u('사용'), u('책임'), ...DEED_COSTS.map((k) => u(k)), u('개수')], rows }] : [];
  }
  private calendar(): Table[] {
    const u = uiText;
    const { dues } = this.found;
    return [...this.lateTable(), ...[...new Set(dues.map((d) => d.month))].map((month) => ((l, n): Table => ({ mark: month, count: n ? u(`점검 ${fmtCount(n)}번`) : '', heads: [u('하는 일'), u('날'), u('층'), u('방'), u('형식'), u('개수'), u('번호')], rows: l.map((d) => this.dueRow(d)) }))(dues.filter((d) => d.month === month), dues.reduce((s, d) => s + (d.month === month && d.what === 'check' ? d.days.length * d.items.length : 0), 0))), ...this.visitTable()];
  }
  /** 다음에 점검하는 날(열두 달 안). 밀렸으면 그날 */
  private next(a: Asset): string {
    const late = this.found.late.find((d) => d.what === 'check' && d.items.includes(a));
    if (late) return `${dayText(late.days[0]!)} ${uiText('밀림')}`;
    if (!this.soon) {
      this.soon = new Map();
      for (const d of this.found.dues) if (d.what === 'check') for (const x of d.items) if (!this.soon.has(x)) this.soon.set(x, d.days[0]!);
    }
    return this.day(this.soon.get(a));
  }
  private roomSheet(i: number): Table[] {
    const u = uiText;
    const { site, assets } = this.found;
    const r = site.rooms[i]!;
    const own = assets.filter((a) => a.thing.rooms.includes(i));
    const [leaves, rest] = [own.filter((a) => a.thing.kind.group === 'door' || a.thing.kind.group === 'window'), own.filter((a) => a.thing.kind.group !== 'door' && a.thing.kind.group !== 'window')];
    const g = site.found!.gauges.get(r.id);
    const covers = COVERS.flatMap(([part, word, key, unit]): string[][] => ((name) => (name || g ? [[u(word), g ? `${fmtNum(Number(g[key].toFixed(2)))} ${unit}` : '', name || u('적히지 않음')]] : []))((r.room.fact.covers[part] ?? '').trim()));
    const other = (a: Asset): string => a.thing.rooms.filter((x) => x !== i).map((x) => this.room(x)).join(' / ');
    return [
      { mark: `${roomText(r)} · ${u('기기')}`, count: [this.floor(r), r.zones.join(', '), u(`모두 ${fmtCount(rest.length)}개`)].filter(Boolean).join(' · '), heads: [u('형식'), u('번호'), u('제조사'), u('모델'), u('일련번호'), u('보증이 끝나는 날'), u('마지막 점검'), u('다음 점검'), u('비고')], rows: rest.length ? rest.map((a) => [kindText(a.thing.kind), this.tag(a), a.maker, a.model || a.article, a.serial, this.day(a.end), this.day(a.last?.day), this.next(a), this.remark(a)]) : [[u('없음'), ...Array.from({ length: 8 }, () => '')]] },
      ...(leaves.length ? [{ mark: u('문과 창'), count: u(`모두 ${fmtCount(leaves.length)}개`), heads: [u('형식'), u('기기의 갈래'), u('번호'), u('제조사'), u('보증이 끝나는 날'), u('다음 점검'), u('건너편 방')], rows: leaves.map((a) => [kindText(a.thing.kind), u(GROUP_WORDS[a.thing.kind.group]), this.tag(a), a.maker, this.day(a.end), this.next(a), other(a)]) }] : []),
      ...this.lateTable(i), ...this.visitTable(i),
      ...(covers.length ? [{ mark: u('마감'), count: '', heads: [u('자리'), u('넓이나 길이'), u('마감')], rows: covers }] : []),
    ];
  }
  tables(): Table[] {
    const { view } = this;
    if (view.what === 'room') return this.roomSheet(view.room);
    if (view.what === 'calendar') return this.calendar();
    return [this.roomTable(), this.kindTable(), ...this.cycleTable(), ...this.jobTable(), ...this.lateTable(), ...this.visitTable(), ...this.lifeTable(), ...this.deedTable(), ...this.docTable(), ...this.found.kinds.map((k) => this.itemTable(k))];
  }
  notes(): string[] {
    const u = uiText;
    const n = fmtCount;
    const { site, assets, ended, adrift, day, until, book, late, log, dues } = this.found;
    const { view } = this;
    const count = (of: (a: Asset) => unknown): number => assets.filter(of).length;
    const [above, near, apart, none, both, over, unread] = [count((a) => a.thing.by === 'above'), count((a) => a.thing.by === 'near' || a.thing.by === 'between'), count((a) => a.thing.apart), count((a) => a.thing.by === 'none'), count((a) => a.thing.rooms.length > 1), count((a) => a.over), count((a) => a.unread.length)];
    const dated = view.what === 'calendar';
    return [
      u('파일에 적힌 것과 사용자가 넣은 것을 옮긴 장부입니다. 어느 나라나 단체의 인수인계 서식도 아닙니다.'),
      ...(dated || view.what === 'room' ? [u('점검 주기가 법이나 제조사의 기준에 맞는지는 앱이 모릅니다. 주기는 파일에 적혀 있거나 사용자가 넣은 것입니다.')] : []),
      ...(dated ? [u(`${dayText(day)}부터 ${dayText(until - 1)}까지입니다. 날은 시작한 날에서 달력의 날과 달로 셌고, 그 달에 없는 날은 그 달의 마지막 날입니다. 쉬는 날은 가리지 않았습니다.`)] : []),
      ...(count((a) => a.made) ? [u('보증이 끝나는 날이 적혀 있지 않으면 시작한 날에 기간을 더했습니다. 마지막 날이 그날인지 그 앞날인지는 계약서를 보세요.')] : []),
      ...(ended && view.what !== 'room' ? [u(`보증이 이미 끝난 것이 ${n(ended)}개 있습니다.`)] : []),
      ...(adrift && view.what !== 'room' ? [u(`주기는 있지만 시작한 날을 몰라 달력에 넣지 못한 것이 ${n(adrift)}개 있습니다.`)] : []),
      ...(log.visits.length ? [
        u(log.base === 'done' ? '점검한 기록이 있는 기기는 마지막으로 한 날에서 주기를 다시 셌습니다. 그 뒤의 날은 점검을 제날에 한다고 본 것입니다.' : '점검한 기록이 있는 기기는 정한 날 가운데 아직 하지 않은 날만 적었습니다. 정한 날보다 주기의 4분의 1 안쪽으로 먼저 한 것은 그날의 점검으로 봤습니다.'),
        ...(log.blind && view.what !== 'room' ? [u(`점검한 기록이 없는 것 ${n(log.blind)}개는 지난 점검을 했는지 알 수 없어 밀렸는지 적지 않았습니다.`)] : []),
        ...(log.stale ? [u(`점검한 기록이 시작한 날보다 앞이라 세지 않은 것이 ${n(log.stale)}개 있습니다.`)] : []),
      ] : []),
      ...(log.guessed && view.what !== 'room' ? [u(`GlobalId가 바뀌어 형식과 번호와 층과 방으로 기록을 이은 것이 ${n(log.guessed)}개 있습니다.`)] : []),
      ...(log.lost && view.what !== 'room' ? [u(`이 모형에서 기기를 찾지 못한 기록이 ${n(log.lost)}개 있습니다.`)] : []),
      ...(late.some((d) => d.job && !d.job.every) ? [u('파일에 적힌 일 가운데 날이 지났는데 마친 날이 적혀 있지 않은 것은 밀린 것으로 적었습니다.')] : []),
      ...([...late, ...dues].some((d) => d.job?.every) ? [u('파일에 적힌 일은 정기 점검과 따로 그 일에 적힌 날에서 셌습니다.')] : []),
      ...((k) => (k && view.what !== 'room' ? [u(`날이나 되풀이를 읽지 못해 달력에 넣지 못한 일이 ${n(k)}개 있습니다.`)] : []))(site.jobs.filter((j) => j.odd || (j.start === undefined && !dues.some((d) => d.job === j) && j.done === undefined)).length),
      ...(dated ? [] : [
        u('방은 파일에 적힌 관계가 먼저이고, 없으면 놓인 자리로 찾았습니다. 문과 창은 두 쪽의 방입니다.'),
        ...(both && view.what === 'all' ? [u(`두 방 사이의 것 ${n(both)}개는 두 방에 모두 셌고 합계에는 한 번만 셌습니다. 방마다의 수를 더하면 합계보다 큽니다.`)] : []),
        ...(view.what === 'all' && above ? [u(`천장 속이라 그 아래 방의 것으로 본 것이 ${n(above)}개 있습니다.`)] : []),
        ...(view.what === 'all' && near ? [u(`벽 속이라 가장 가까운 방의 것으로 본 것이 ${n(near)}개 있습니다.`)] : []),
        ...(view.what === 'all' && apart ? [u(`파일에 적힌 방과 놓인 자리의 방이 다른 것이 ${n(apart)}개 있습니다. 파일을 따랐고 비고에 적었습니다.`)] : []),
        ...(view.what === 'all' && none ? [u(`방을 찾지 못한 것이 ${n(none)}개 있습니다. 「방 없음」에 층마다 셌습니다.`)] : []),
      ]),
      ...(view.what === 'all' ? [
        ...(over ? [u(`형식에 적힌 것과 다르게 적힌 것이 ${n(over)}개 있습니다. 하나하나에 적힌 것을 따랐습니다.`)] : []),
        ...(unread ? [u(`읽지 못한 날이나 기간이 든 것이 ${n(unread)}개 있습니다. 비고에 그 글을 적었습니다.`)] : []),
        ...(book.needs.size ? [u('빠진 칸: 빈 글과 「-」, 「N/A」, 「미정」처럼 적지 않았다는 글도 빠진 것으로 셌습니다.')] : []),
      ] : []),
      ...(site.twins ? [u(`다른 것과 같은 자리에 두 번 적힌 요소 ${n(site.twins)}개는 한 번만 셌습니다.`)] : []),
      ...(site.mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${site.mute.join(' · ')}`] : []),
    ];
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    return tableCells(this.tables(), { id: this.id, layer: LAYER }, pen, room);
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    const k = this.unit.toMetre > 0 && Number.isFinite(this.unit.toMetre) ? this.unit.toMetre : 1;
    return layCells(this.cells(pen, room), { id: this.id, layer: LAYER, notes: this.notes() }, k, pen, room);
  }
  /** CSV: 하나마다 한 줄, 달력은 달과 하나마다 한 줄. 방 하나를 고르면 그 방의 것만 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { view, found } = this;
    const mine = (a: Asset): boolean => view.what !== 'room' || a.thing.rooms.includes(view.room);
    type Line = (string | number | null)[];
    const head = (a: Asset): Line => {
      const { thing: t } = a;
      return [this.floor(t), t.rooms.map((i) => this.room(i)).join(' / '), u(BYS[t.by]), t.zones.join(', '), t.fact.systems.join(', '), u(GROUP_WORDS[t.kind.group]), kindText(t.kind), t.mark, t.fact.tag, t.fact.name, t.fact.guid, t.fact.cls, t.fact.pre];
    };
    const NAMES = ['구분', '층', '방', '방을 어떻게 알았는지', '구역', '계통', '기기의 갈래', '형식', '창호 번호', '태그', '이름', 'GlobalId', 'IFC 클래스', '종류', '제조사', '모델', '품번', '일련번호', '바코드', '설치한 날', '보증이 시작한 날', '보증이 끝나는 날', '보증을 물을 데', '수명이 다하는 날', '점검 주기', '점검을 시작한 날', '마지막 점검', '자산', '문서', '빠진 칸', '달', '하는 일', '날', '횟수', '한 사람', ...DEED_COSTS, '비고'] as const;
    /** 갈래의 이름, 기기(장부에 없는 요소만의 일이면 없다), 그 뒤의 칸들 */
    const line = (word: string, a: Asset | undefined, of: Partial<Record<(typeof NAMES)[number], string | number | null>>): Line => ((l) => NAMES.map((k, i) => (i ? (of[k] ?? l[i - 1] ?? null) : u(word))))(a ? head(a) : []);
    const deedsOf = new Map<Asset['thing'], string[]>();
    for (const d of found.site.deeds) for (const k of d.of) ((t) => (deedsOf.get(t) ?? deedsOf.set(t, []).get(t)!).push([d.number, d.name].filter(Boolean).join(' ')))(found.site.things[k]!);
    const due = (word: string, d: Due): Line[] => (d.items.length ? d.items.filter(mine) : view.what === 'room' ? [] : [undefined]).map((a) => line(word, a, { 달: d.month, '하는 일': this.work(d), 날: d.days.map((x) => dayText(x)).join(', '), 횟수: d.days.length, 비고: '' }));
    const said = (d: Deed): string => ([['소유', d.owner], ['사용', d.user], ['책임', d.keeper], ['화폐', d.money]] as const).flatMap(([k, v]) => (v ? [`${u(k)}: ${v}`] : [])).join(' · ');
    return [
      NAMES.map((k) => u(k)),
      ...found.assets.filter(mine).map((a) => line('장부', a, {
        제조사: a.maker, 모델: a.model, 품번: a.article, 일련번호: a.serial, 바코드: a.code, '설치한 날': this.day(a.installed), '보증이 시작한 날': this.day(a.start), '보증이 끝나는 날': this.day(a.end), '보증을 물을 데': a.contact, '수명이 다하는 날': this.day(a.life),
        '점검 주기': a.span ? spanText(a.span) : '', '점검을 시작한 날': this.day(a.from), '마지막 점검': this.day(a.last?.day), 자산: (deedsOf.get(a.thing) ?? []).join(', '), 문서: a.docs.map((d) => (d.url && d.url !== d.name ? `${d.name} (${d.url})` : d.name)).join(' · '), '빠진 칸': a.missing.map((k) => u(NEED_WORDS[k])).join(', '), 비고: this.remark(a),
      })),
      ...found.late.flatMap((d) => due('밀린 점검', d)),
      ...found.dues.flatMap((d) => due('점검 달력', d)),
      ...found.log.visits.flatMap(({ visit, items, job }) => items.filter(mine).map((a) => line('점검한 기록', a, { '하는 일': visit.work ? (job ? jobText(job) : u('이 모형에 없는 일')) : u(WHATS.check), 날: dayText(visit.day), 횟수: 1, '한 사람': visit.who, 비고: visit.memo }))),
      ...(view.what === 'all' ? found.site.deeds.map((d) => line('파일에 적힌 자산', undefined, { 이름: d.name, GlobalId: d.guid, 'IFC 클래스': 'IfcAsset', '설치한 날': this.day(d.since), 자산: d.number, '취득한 값': d.costs[0], '지금의 값': d.costs[1], '바꾸는 값': d.costs[2], '장부의 값': d.costs[3], 비고: said(d) })) : []),
    ];
  }
}
