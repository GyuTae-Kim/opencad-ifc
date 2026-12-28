/**
 * 방마다의 결로의 표와 그림(117차, 순수 — DOM 없음): 방마다 한 줄, 면마다 겉의 온도와 이슬점과 맺히는 달, 층마다의 평면, 맺히는 벽의 켜의 그림. 셈은 roomdewjobs.ts, 넣은 값은 roomdewbook.ts, 칸은 kindcell.ts와 thermsheet.ts tableCells, 켜의 그림은 dewsheet.ts sectionArt.
 *
 * - 평면: 겉에 맺히는 벽면은 방 쪽에 짙은 띠로, 속에 맺히는 벽은 벽의 두께만큼 빗금으로, 모르는 벽은 성긴 빗금으로. 겉과 속에 다 맺히면 둘 다다. 천장과 바닥은 그 방의 이름 밑에 글로 적는다
 *   글은 방 안에 드는 것만 방에 적는다. 방보다 넓으면 꺾고, 그래도 들지 않으면 번호만 적고 그림 밑에 늘어놓는다(118차 — 전에는 옆 방의 글과 겹쳤다)
 * - 두 방 사이의 벽의 속은 두 방에 같은 것이라, 켜의 그림은 하나만 낸다: 겉에 맺히는 쪽, 없으면 더운 방에서 본 것
 * - 모르는 면은 마른 것이라고 하지 않고 까닭을 적는다. 곰팡이가 피는지와 어느 기준에 맞는지는 말하지 않는다
 * - 단위는 파일의 단위와 상관없이 m² · °C · g/m²다(결로 보기와 같다)
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import { loopArea } from './beyond';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { airText } from './dewbook';
import { type DewSolved, type Place, placesOf } from './dewjobs';
import { dewPoint, satOf } from './dewgauge';
import { layerName, layersText, LACK_WORDS, MONTHS, monthsText, sectionArt } from './dewsheet';
import { fmtCount, fmtNum } from './format';
import type { JoineryFloor } from './joinery';
import { layCells, widthFor, wrapped, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import type { LossPlace } from './lossgauge';
import { loopsIn } from './planarea';
import type { Paced, PlanCut, PlanLine } from './plancut';
import { strokesIn } from './progsheet';
import type { RoomDewFound, RoomLack, RoomPart, RoomSide, RoomWhy } from './roomdewjobs';
import { type Lettering, seat } from './roomtext';
import { uiText } from './screen';
import { boxOf, type Box } from './shelf';
import { FILM_WORDS, type Film, SEAM_WORDS } from './thermbook';
import { tableCells, type Table } from './thermsheet';

const LAYER = 'IfcSpace';
export const ROOM_PARTS: Readonly<Record<RoomPart, string>> = { wall: '벽', ceil: '천장', floor: '바닥', ...SEAM_WORDS };
export const ROOM_LACKS: Readonly<Record<RoomLack, string>> = { ...LACK_WORDS, room: '조건을 넣지 않은 방', out: '밖의 온도나 습도 없음', earth: '땅의 온도 없음', soil: '땅의 습도 없음', calc: '온도를 셈하지 못한 방' };
/** 겉과 속의 답 */
export type Wet = 'wet' | 'dry' | 'blind';
export const faceOfSide = (s: RoomSide): Wet => (!s.face ? 'blind' : s.face.wet.length ? 'wet' : 'dry');
/** 이음의 속은 보지 않는다 */
export const coreOf = (s: RoomSide): Wet => (s.layers === null && s.name === '' ? 'dry' : !s.solved ? 'blind' : s.solved.innerWet.length ? 'wet' : 'dry');
const WORDS = { face: '방 쪽 겉에 맺힘', core: '벽 속에 맺힘', blind: '모르는 벽' } as const;
const one = (v: number): string => fmtNum(Number(v.toFixed(1)) + 0);
const two = (v: number): string => fmtNum(Number(v.toFixed(2)));
const grams = (kg: number): string => fmtNum(Number((kg * 1000).toFixed(kg * 1000 < 10 ? 2 : 1)));

export function whyText(list: readonly RoomWhy[]): string {
  return list.map(({ why, names }) => ((l) => `${uiText(ROOM_LACKS[why])}${l.length ? `: ${l.join(', ')}` : ''}`)(why === 'film' ? names.map((n) => uiText(FILM_WORDS[n as Film] ?? n)) : names.map((n) => n || uiText('재료 모름')))).join(' · ');
}

export class RoomDewBoard {
  readonly sides: RoomSide[];
  readonly counts: { rooms: number; face: number; core: number; blind: number; blank: number };
  constructor(readonly found: RoomDewFound, private readonly unit: Pick<ModelIndexData['lengthUnit'], 'toMetre'>) {
    const rank = (s: RoomSide): number => (faceOfSide(s) === 'wet' ? 0 : coreOf(s) === 'wet' ? 1 : faceOfSide(s) === 'blind' ? 2 : coreOf(s) === 'blind' ? 3 : 4);
    const z = (i: number): number => this.floor(i)?.z ?? Infinity;
    this.sides = [...found.sides].sort((a, b) => z(a.room) - z(b.room) || this.room(a.room).localeCompare(this.room(b.room), undefined, { numeric: true }) || a.room - b.room || rank(a) - rank(b) || b.area - a.area);
    const rooms = (test: (s: RoomSide) => boolean): number => new Set(found.sides.filter(test).map((s) => s.room)).size;
    this.counts = { rooms: found.airs.length, face: rooms((s) => faceOfSide(s) === 'wet'), core: rooms((s) => coreOf(s) === 'wet'), blind: rooms((s) => faceOfSide(s) === 'blind'), blank: found.airs.filter((a) => !a.row).length };
  }
  floor(room: number): JoineryFloor | null {
    return this.found.parts.rooms[room]!.room.floor;
  }
  room(i: number): string {
    const { title, room } = this.found.parts.rooms[i]!;
    return title || `#${room.id}`;
  }
  private when(m: number): string {
    return this.found.monthly ? uiText(MONTHS[m]!) : '';
  }
  /** 맺히는 때들의 글 */
  private times(l: readonly number[]): string {
    return this.found.monthly ? monthsText(l) : uiText('맺힘');
  }
  meets({ to, other }: RoomSide): string {
    return to === 'room' ? this.room(other!) : uiText(to === 'air' ? '밖의 공기' : '땅');
  }
  part({ part }: RoomSide): string {
    return uiText(ROOM_PARTS[part]);
  }
  /** 가장 많이 쌓인 때의 물이 있는 자리들(한 때면 하루에 맺히는 빠르기) */
  places({ solved: s }: RoomSide): Place[] {
    return s ? placesOf(s.spots, s.year ? s.year.peak.held : s.moments[0]!.rate.map((v) => v * 86400)) : [];
  }
  private place(s: RoomSide, { at, inside }: Place): string {
    const own = s.layers!.filter((l) => !l.air || l.thick > 0);
    return inside ? `${layerName(own[at]!)} ${uiText('속')}` : `${layerName(own[at - 1]!)} | ${layerName(own[at]!)}`;
  }
  /** 겉의 답: 「맺힘(12월 ~ 2월)」 */
  faceText(s: RoomSide): string {
    return !s.face ? uiText('모름') : s.face.wet.length ? this.times(s.face.wet) : uiText('맺히지 않음');
  }
  coreText(s: RoomSide): string {
    if (s.layers === null && s.name === '') return '';
    return !s.solved ? uiText('모름') : s.solved.innerWet.length ? this.times(s.solved.innerWet) : uiText('맺히지 않음');
  }
  /** 「겉: 맺힘 · 켜 속: 맺히지 않음」 */
  answer(s: RoomSide): string {
    return [`${uiText('겉')}: ${this.faceText(s)}`, ...(this.coreText(s) ? [`${uiText('켜 속')}: ${this.coreText(s)}`] : [])].join(' · ');
  }
  /** 면 하나의 비고: 모르는 까닭과 물이 있는 자리 */
  remark(s: RoomSide): string {
    const places = coreOf(s) === 'wet' ? this.places(s).map((p) => this.place(s, p)).join(' · ') : '';
    const lacks = !s.face ? s.lacks : !s.solved ? s.deep : [];
    return [places, whyText(lacks)].filter(Boolean).join(' — ');
  }

  notes(): string[] {
    const u = uiText;
    const { found } = this;
    const { set, dew, left, unset, parts } = found;
    const sum = (k: 'hole' | 'open' | 'blank'): number => left.reduce((v, l) => v + l[k], 0);
    const blank = found.airs.flatMap((a, i) => (a.row ? [] : [this.room(i)]));
    return [
      u('방 쪽 겉의 온도가 그 방의 이슬점보다 낮으면 맺힌다고 했습니다. 벽 속은 켜를 곧게 지나는 열과 습기만 정상 상태로 셈했습니다(Glaser 방법). 귀와 가구 뒤의 찬 자리, 틈으로 새는 공기, 재료가 머금는 물은 보지 않았습니다. 곰팡이가 피는지와 어느 기준에 맞는지는 말하지 않습니다.'),
      u('온도와 습도는 사용자가 넣은 값입니다. 재료의 습기 저항은 결로 보기에, 열전도율과 표면 열저항은 열관류율 표에 넣은 것이거나 파일에 적힌 것입니다.'),
      [`${u('밖의 온도')} (°C): ${dew.outT ? airText(dew.outT) : u('없음')}`, `${u('밖의 상대습도')} (%): ${dew.outH ? airText(dew.outH) : u('없음')}`, ...(found.sides.some((s) => s.to === 'ground') || set.earthT ? [`${u('땅의 온도')} (°C): ${set.earthT ? airText(set.earthT) : u('없음')}`, `${u('땅의 상대습도')} (%): ${set.earthH ? airText(set.earthH) : u('없음')}`] : [])].join(' · '),
      ...(found.floats.length ? [`${u('온도를 셈한 방은 둘레의 벽과 창과 문, ψ를 넣은 이음, 넣은 환기로 드나드는 열이 같아지는 온도입니다. 해와 사람과 기계의 열은 넣지 않았습니다.')} ${u('환기 횟수')} ${set.change === undefined ? u('없음') : `${fmtNum(set.change)} 1/h`}`] : []),
      ...(blank.length ? [`${u('조건을 넣지 않아 모르는 방:')} ${blank.join(' · ')}`] : []),
      ...(sum('hole') > 0.05 ? [`${u('창과 문과 유리벽의 겉은 보지 않았습니다:')} ${one(sum('hole'))} m²`] : []),
      ...(sum('open') > 0.05 ? [`${u('벽 없이 트인 데:')} ${one(sum('open'))} m²`] : []),
      ...(sum('blank') > 0.05 ? [`${u('방으로 적히지 않은 데에 닿아 모르는 면:')} ${one(sum('blank'))} m²`] : []),
      ...(unset.length ? [`${u('온도 계수를 넣지 않아 보지 않은 이음:')} ${unset.map((s) => `${u(SEAM_WORDS[s.seam])} ${two(s.long)} m`).join(' · ')}`] : []),
      ...(parts.bare ? [u(`형상이 없어 넣지 못한 방 ${fmtCount(parts.bare)}개`)] : []),
      ...(parts.outside ? [u(`건물 밖의 공간이라 넣지 않은 방 ${fmtCount(parts.outside)}개`)] : []),
      ...(parts.therm.found.lost.length ? [`${u('외곽선을 찾지 못해 어디가 밖인지 모르는 층:')} ${parts.therm.found.lost.map((i) => parts.parts.floors[i]!.floor.name).join(' · ')}`] : []),
      ...(parts.parts.mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${parts.parts.mute.join(' · ')}`] : []),
    ];
  }
  /** 두 판을 견줄 때: 방의 면마다의 답 */
  totals(): { key: string; name: string; text: string }[] {
    const used = new Map<string, number>();
    return this.sides.map((s) => {
      const name = [this.floor(s.room)?.name ?? '', this.room(s.room), this.part(s), this.meets(s), s.name].filter(Boolean).join(' · ');
      const nth = (used.get(name) ?? 0) + 1;
      used.set(name, nth);
      return { key: `${name} ${nth}`, name, text: this.answer(s) };
    });
  }

  /** 방의 온도나 습도의 글: 달마다면 가장 낮은 것과 높은 것 */
  private span(l: readonly number[] | undefined, by = 1): string {
    if (!l) return '-';
    const [lo, hi] = [l.reduce((a, b) => Math.min(a, b)) * by, l.reduce((a, b) => Math.max(a, b)) * by];
    return one(lo) === one(hi) ? one(lo) : `${one(lo)} ~ ${one(hi)}`;
  }
  tables(): Table[] {
    const u = uiText;
    const { found } = this;
    const order = [...new Set(this.sides.map((s) => s.room)), ...found.airs.map((_, i) => i)].filter((r, i, l) => l.indexOf(r) === i);
    const of = (room: number, test: (s: RoomSide) => boolean): string => ((l) => (l.length ? [...new Set(l.map((s) => this.part(s)))].join(' · ') : ''))(this.sides.filter((s) => s.room === room && test(s)));
    return [
      {
        mark: u('방마다의 결로'), count: u(`모두 ${fmtCount(found.airs.length)}개`),
        heads: [u('방'), u('층'), u('넣은 줄'), `${u('온도')} (°C)`, `${u('상대습도')} (%)`, `${u('이슬점')} (°C)`, u('겉에 맺히는 면'), u('속에 맺히는 면'), u('모르는 면')],
        rows: order.map((i) => ((a) => [this.room(i), this.floor(i)?.name ?? '', !a.row ? u('없음') : `${a.row.word}${a.row.t ? '' : ` (${u('온도는 셈함')})`}`, this.span(a.t), this.span(a.h, 100), this.span(a.t && a.h && a.t.map((t, m) => dewPoint(a.h![m]! * satOf(t))).map((v) => (Number.isFinite(v) ? v : -99))), of(i, (s) => faceOfSide(s) === 'wet'), of(i, (s) => coreOf(s) === 'wet'), of(i, (s) => faceOfSide(s) === 'blind' || coreOf(s) === 'blind')])(found.airs[i]!)),
      },
      {
        mark: u('면마다의 결로'), count: u(`모두 ${fmtCount(this.sides.length)}가지`),
        heads: [u('방'), u('면'), u('닿는 데'), `${u('넓이')} (m²)`, `${u('겉의 온도')} (°C)`, `${u('이슬점')} (°C)`, u('겉에 맺히는 때'), u('속에 맺히는 때'), found.monthly ? u('가장 많이 쌓인 양 (g/m²)') : u('맺히는 빠르기 (g/(m²·일))'), ...(found.monthly ? [u('한 해 뒤에 남는 양 (g/m²)')] : []), u('번호'), u('비고')],
        rows: this.sides.map((s) => {
          const at = s.face ? ((w) => (w ? ` (${w})` : ''))(this.when(s.face.worst)) : '';
          const total = this.places(s).reduce((v, x) => v + x.value, 0);
          const year = s.solved?.year;
          return [
            this.room(s.room), this.part(s), this.meets(s), s.name || s.layers ? two(s.area) : `${two(s.area)} m`, s.face ? `${one(s.face.t[s.face.worst]!)}${at}` : '-', s.face && Number.isFinite(s.face.dew[s.face.worst]!) ? `${one(s.face.dew[s.face.worst]!)}${at}` : '-',
            this.faceText(s), this.coreText(s), total > 1e-9 ? grams(total) : '', ...(found.monthly ? [!year || !s.solved!.innerWet.length ? '' : year.left ? grams(year.left) : u('다 마름')] : []), s.name, this.remark(s),
          ];
        }),
      },
      ...(found.floats.length ? [{
        mark: u('둘레에서 셈한 방의 온도'), count: '',
        heads: [u('방'), ...(found.monthly ? MONTHS.map((m) => u(m)) : [`${u('온도')} (°C)`]), u('비고')],
        rows: found.floats.map((f) => [this.room(f.room), ...(f.t ? f.t.map(one) : Array.from({ length: found.monthly ? 12 : 1 }, () => '-')), f.lacks.map((l) => this.floatText(l)).join(' · ')]),
      }] : []),
      ...(found.set.rooms?.length ? [{
        mark: u('넣은 조건'), count: '', heads: [u('방의 이름이나 번호'), `${u('온도')} (°C)`, `${u('상대습도')} (%)`, u('맞는 방')],
        rows: found.set.rooms.map((r) => [r.word, r.t ? airText(r.t) : u('둘레에서 셈함'), airText(r.h), fmtCount(found.airs.filter((a) => a.row === r).length)]),
      }] : []),
    ];
  }
  /** 온도를 셈하지 못한 까닭 하나 */
  floatText({ text, area }: { text: string; area: number }): string {
    const u = uiText;
    const own = text === 'blank' ? u('방으로 적히지 않은 데') : text === 'open' ? u('벽 없이 트인 옆방') : text === 'change' ? u('환기 횟수 없음') : text === 'out' ? u('밖의 온도나 습도 없음') : text === 'earth' ? u('땅의 온도 없음') : text.startsWith('room ') ? `${u('조건을 넣지 않은 방')}: ${text.slice(5)}` : text.startsWith('calc ') ? `${u('온도를 셈하지 못한 방')}: ${text.slice(5)}` : `${u('열관류율 모름')}: ${text.split(' — ')[0]}`;
    return area > 0 ? `${own} ${two(area)} m²` : own;
  }

  private get id(): ExpressId {
    return this.found.parts.rooms[0]!.room.id;
  }
  /** 보일 때: 속에 가장 많이 맺히는 때, 없으면 겉이 이슬점에 가장 가까운 때 */
  shown(s: DewSolved): number {
    if (!s.year || !s.innerWet.length) return s.worst;
    return s.innerWet.reduce((m, i) => (s.year!.months[i]!.gain > s.year!.months[m]!.gain ? i : m));
  }
  /** 켜의 그림을 낼 면들: 맺히는 벽마다 하나 */
  pictured(): RoomSide[] {
    const seen = new Set<string>();
    const list = this.sides.filter((s) => s.solved && (faceOfSide(s) === 'wet' || coreOf(s) === 'wet'));
    const warm = (s: RoomSide): number => s.solved!.airs[0]!.ti;
    return [...list].sort((a, b) => Number(faceOfSide(b) === 'wet') - Number(faceOfSide(a) === 'wet') || warm(b) - warm(a)).filter((s) => {
      const key = s.to === 'room' ? JSON.stringify([Math.min(s.room, s.other!), Math.max(s.room, s.other!), s.part === 'wall', [s.name, s.name.split(' + ').reverse().join(' + ')].sort()[0]]) : `${s.room} ${s.part} ${s.to} ${s.name}`;
      // 두 방의 겉에 저마다 맺히면 둘 다 보인다
      if (seen.has(key) && faceOfSide(s) !== 'wet') return false;
      return (seen.add(key), true);
    }).sort((a, b) => this.sides.indexOf(a) - this.sides.indexOf(b));
  }
  /** 면 하나의 켜의 그림 */
  section(s: RoomSide, pen: Lettering): NonNullable<KindCell['art']> {
    const own = s.solved!;
    const at = this.shown(own);
    return sectionArt({ layers: s.layers!, solved: own }, { id: this.id, at, wet: this.places(s).length > 0 && (!own.year || own.year.months[at]!.gain > 1e-6 || own.year.months[at]!.held.some((v) => v > 1e-6)), ends: [s.to === 'room' ? this.meets(s) : uiText(s.to === 'air' ? '밖' : '땅'), this.room(s.room)].map((v) => (v.length > 14 ? `${v.slice(0, 13)}…` : v)) as [string, string] }, pen);
  }
  sideName(s: RoomSide): string {
    return [this.room(s.room), this.part(s), this.meets(s)].join(' · ');
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const { id } = this;
    const [first, ...rest] = this.tables().map((x) => tableCells([x], { id, layer: LAYER }, pen, room));
    const floors = [...new Map(this.found.airs.map((_, i) => [this.floor(i)?.key ?? '', this.floor(i)])).values()].sort((a, b) => (a?.z ?? Infinity) - (b?.z ?? Infinity));
    const plans = floors.map((f) => this.plan(f, pen));
    const sections = this.pictured().map((s) => kindCell({
      id, layer: LAYER, plate: (...at) => plaque(...at), heads: [], lines: [], mark: this.sideName(s), count: this.when(this.shown(s.solved!)),
      rows: [s.layers!.filter((l) => !l.air || l.thick > 0).map((l, i) => `${i + 1} ${layerName(l)} ${fmtNum(Number((l.thick * 1000).toPrecision(5)))}`).join(' · '), this.answer(s), uiText('굵은 선은 온도, 끊은 선은 이슬점(°C)이고, 까만 점에서 맺힙니다. 켜의 너비는 두께의 비와 다를 수 있습니다.')],
      art: this.section(s, pen),
    }, pen));
    return [...first!, ...plans, ...rest.flat(), ...sections];
  }
  private plan(floor: JoineryFloor | null, pen: Lettering): Cell {
    const { id } = this;
    const { rooms, prints } = this.found.parts;
    const t = DIM * pen.size;
    const own = rooms.flatMap((r, i) => ((r.room.floor?.key ?? '') === (floor?.key ?? '') ? [i] : []));
    const sides = this.sides.filter((s) => own.includes(s.room));
    const [x0, y0, x1, y1] = own.map((i) => boxOf(rooms[i]!.segs)).reduce<Box>((m, b) => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    const pad = 3 * t;
    const words = (Object.keys(WORDS) as (keyof typeof WORDS)[]).filter((k) => sides.some((s) => s.part === 'wall' && (k === 'face' ? faceOfSide(s) === 'wet' : k === 'core' ? coreOf(s) === 'wet' : faceOfSide(s) === 'blind' || coreOf(s) === 'blind')));
    const wide = words.reduce((m, k) => Math.max(m, (2.8 + pen.wide(uiText(WORDS[k]))) * t), x1 - x0 + 2 * pad);
    const at = floor?.z ?? 0;
    const { said, apart } = this.names(own, sides, pen);
    return kindCell({
      id, layer: LAYER, plate: (...p) => plaque(...p), heads: [], lines: [], rows: apart, count: uiText(`맺히는 방 ${fmtCount(new Set(sides.filter((s) => faceOfSide(s) === 'wet' || coreOf(s) === 'wet').map((s) => s.room)).size)}개`), mark: `${floor?.name ?? uiText('층 없음')} ${uiText('결로 평면')}`,
      art: {
        wide, high: y1 - y0 + 2 * pad, below: (1.7 * words.length + 0.3) * t, over: 0,
        draw: (sheet, x, base, room): void => {
          const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base + pad - y0];
          const go = (l: readonly number[]): number[] => l.map((v, i) => v + (i % 2 ? dy : dx));
          const rings = (s: readonly number[]): PlanLine[] => loopsIn(s).map((l) => ({ points: go(l), closed: true }));
          type Sign = NonNullable<PlanCut['signs']>[number];
          const wall: Sign = { id, layer: 'IfcWall', lines: prints(at + 0.3, at + 1.5).flatMap(rings), texts: [] };
          const sign: Sign = { id, layer: LAYER, lines: [], texts: [] };
          (sheet.beyond ??= []).push({ id, layer: LAYER, lines: own.flatMap((i) => rings(rooms[i]!.segs)) });
          const paint = (kind: keyof typeof WORDS, ring: number[]): void => {
            const look = { face: { tone: 0.1, color: 10, strokes: [] }, core: { tone: 0.8, color: 150, strokes: strokesIn([ring], 1, 0.35 * t) }, blind: { tone: 1, color: 8, strokes: strokesIn([ring], -1, 0.8 * t) } }[kind];
            (sheet.fills ??= []).push({ id, layer: 'IfcWall', regions: [[ring]], mat: uiText(WORDS[kind]), look });
          };
          /** 벽면의 토막에서 방 쪽(−)이나 벽 쪽(+)으로 from ~ to */
          const band = ({ n }: LossPlace, [a, b]: LossPlace['runs'][number], from: number, to: number): number[] => ((l, turn) => ((p) => go(turn ? p : [p[6]!, p[7]!, p[4]!, p[5]!, p[2]!, p[3]!, p[0]!, p[1]!]))([a[0] + (n[0] / l) * from, a[1] + (n[1] / l) * from, b[0] + (n[0] / l) * from, b[1] + (n[1] / l) * from, b[0] + (n[0] / l) * to, b[1] + (n[1] / l) * to, a[0] + (n[0] / l) * to, a[1] + (n[1] / l) * to]))(Math.hypot(n[0], n[1]) || 1, ((b[0] - a[0]) * n[1] - (b[1] - a[1]) * n[0]) * (to - from) > 0);
          for (const s of sides) {
            if (s.part !== 'wall') continue;
            const [face, core] = [faceOfSide(s), coreOf(s)];
            const deep = Math.max(0.05, (s.layers ?? []).reduce((v, l) => v + Math.max(0, l.thick), 0) || 0.15);
            for (const p of s.places) for (const r of p.runs) {
              // 두 방에 걸친 벽의 속은 반씩 칠한다
              const half = s.to === 'room' ? deep / 2 : deep;
              if (core === 'wet') paint('core', band(p, r, 0, half));
              else if (face === 'blind' || core === 'blind') paint('blind', band(p, r, 0, half));
              if (face === 'wet') paint('face', band(p, r, 0 - Math.max(0.08, 0.35 * t), 0));
            }
          }
          for (const { lines, x: tx, y: ty, no } of said) {
            if (no) sign.lines.push(plaque(tx + dx, ty + dy, pen.wide(lines[0]!) * t, t));
            lines.forEach((text, k) => sign.texts.push({ text, x: tx + dx, y: ty + dy + (lines.length / 2 - k - 0.5) * 1.6 * t, height: t, width: pen.wide(text) * t }));
          }
          words.forEach((k, n) => {
            const y = base - (0.8 + 1.7 * n) * t;
            const chip = [x, y - 0.6 * t, x + 2.2 * t, y - 0.6 * t, x + 2.2 * t, y + 0.6 * t, x, y + 0.6 * t];
            paint(k, chip);
            sign.lines.push({ points: chip, closed: true });
            ((text) => sign.texts.push({ text, x: x + 2.8 * t + (pen.wide(text) * t) / 2, y, height: t, width: pen.wide(text) * t, left: true }))(uiText(WORDS[k]));
          });
          sheet.signs!.push(wall, sign);
        },
      },
    }, pen);
  }
  /** 평면의 방마다 적을 글과 그 자리. 방 안에 들지 않는 것은 번호이고, 그 글은 그림 밑에 놓는다(apart) */
  private names(own: readonly number[], sides: readonly RoomSide[], pen: Lettering): { said: { lines: string[]; x: number; y: number; no?: true }[]; apart: string[] } {
    const t = DIM * pen.size;
    const apart: string[] = [];
    const said = own.map((i): { lines: string[]; x: number; y: number; no?: true } => {
      const { segs } = this.found.parts.rooms[i]!;
      const [a, b, c, d] = boxOf(segs);
      const at: [number, number] = [(a + c) / 2, (b + d) / 2];
      const flat = sides.filter((s) => s.room === i && s.part !== 'wall').flatMap((s) => [...(faceOfSide(s) === 'wet' ? [`${this.part(s)} ${uiText('겉')}`] : []), ...(coreOf(s) === 'wet' ? [`${this.part(s)} ${uiText('켜 속')}`] : [])]);
      const whole = [this.room(i), ...[...new Set(flat)].map((v) => `${v}: ${uiText('맺힘')}`)];
      const region = loopsIn(segs).sort((p, q) => Math.abs(loopArea(q)) - Math.abs(loopArea(p)));
      for (const most of [Infinity, 0.95, 0.75, 0.55]) {
        const lines = most === Infinity ? whole : whole.flatMap((v) => wrapped(v, ((c - a) * most) / t, pen.wide));
        const spot = region.length ? seat(region, lines.reduce((m, v) => Math.max(m, pen.wide(v)), 0) * t, lines.length * 1.6 * t, at) : null;
        if (spot) return { lines, x: spot[0], y: spot[1] };
      }
      const no = String(apart.length + 1);
      apart.push(`${no} — ${whole.join(' · ')}`);
      const spot = region.length ? seat(region, pen.wide(no) * t, t, at) : null;
      return { lines: [no], x: spot?.[0] ?? at[0], y: spot?.[1] ?? at[1], no: true };
    });
    return { said, apart };
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    const k = this.unit.toMetre;
    return layCells(this.cells(pen, room), { id: this.id, layer: LAYER, notes: this.notes() }, k > 0 && Number.isFinite(k) ? k : 1, pen, room);
  }
  /** CSV: 면마다 한 줄, 달마다면 그 면의 달마다 한 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { found } = this;
    const real = (v: number | undefined, d = 3): number | null => (v === undefined || !Number.isFinite(v) ? null : Number(v.toFixed(d)));
    const house = (f: JoineryFloor | null): [string, string] => [f?.house ?? '', !f ? '' : f.house && f.name.startsWith(`${f.house} · `) ? f.name.slice(f.house.length + 3) : f.name];
    const g = (kg: number): number | null => (kg > 1e-9 ? real(kg * 1000) : null);
    const answer = (w: Wet): string => u({ wet: '맺힘', dry: '맺히지 않음', blind: '모름' }[w]);
    const head = (kind: string, s: RoomSide): (string | number | null)[] => [u(kind), ...house(this.floor(s.room)), this.room(s.room), this.part(s), this.meets(s), s.name];
    return [
      [u('구분'), u('건물'), u('층'), u('방'), u('면'), u('닿는 데'), u('번호'), `${u('넓이')} (m²)`, `${u('길이')} (m)`, u('달'), `${u('방의 온도')} (°C)`, `${u('방의 상대습도')} (%)`, `${u('겉의 온도')} (°C)`, `${u('이슬점')} (°C)`, u('겉'), u('켜 속'), u('맺히는 빠르기 (g/(m²·일))'), u('가장 많이 쌓인 양 (g/m²)'), u('한 해 뒤에 남는 양 (g/m²)'), u('켜 사이에 맺힌 양 (g/m²)'), u('달의 끝에 남은 양 (g/m²)'), u('비고')],
      ...this.sides.map((s) => {
        const seam = s.layers === null && s.name === '';
        const { t, h } = found.airs[s.room]!;
        const m = s.face?.worst ?? 0;
        const total = this.places(s).reduce((v, x) => v + x.value, 0);
        return [...head('면', s), seam ? null : real(s.area), seam ? real(s.area) : null, s.face ? this.when(m) : '', real(t?.[m]), real(h && h[m]! * 100, 1), real(s.face?.t[m]), real(s.face?.dew[m]), answer(faceOfSide(s)), seam ? '' : answer(coreOf(s)), s.solved && !s.solved.year ? g(total) : null, s.solved?.year ? g(total) : null, s.solved?.year ? g(s.solved.year.left) : null, null, null, [this.remark(s), s.layers ? layersText(s.layers) : ''].filter(Boolean).join(' — ')];
      }),
      ...(found.monthly ? this.sides.flatMap((s) => (s.face?.t ?? []).map((v, m) => [...head('달', s), null, null, u(MONTHS[m]!), real(found.airs[s.room]!.t![m]), real(found.airs[s.room]!.h![m]! * 100, 1), real(v), real(s.face!.dew[m]), s.face!.wet.includes(m) ? u('맺힘') : '', s.solved?.innerWet.includes(m) ? u('맺힘') : '', null, null, null, g(s.solved?.year?.months[m]!.gain ?? 0), g((s.solved?.year?.months[m]!.held ?? []).reduce((a, b) => a + b, 0)), ''])) : []),
    ];
  }
}
