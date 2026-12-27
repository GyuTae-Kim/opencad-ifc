/**
 * 해와 그늘의 표와 그림(112차, 순수 — DOM 없음): 그 시각의 그늘과 하루의 그늘을 겹친 배치 평면, 방과 창마다 해가 드는 때의 막대, 방마다 · 창마다의 시간, 해의 자리, 셈한 조건. 셈은 sunjobs.ts, 칸은 kindcell.ts와 thermsheet.ts tableCells.
 *
 * - 어느 나라의 일조 기준에 맞는지 말하지 않는다. 넣은 시간과만 견준다. 날씨와 나무와(파일에 없으면) 땅의 높낮이는 보지 않았다고 적는다
 * - 드는 때의 처음은 늦은 분으로, 끝과 길이는 이른 분으로 적는다: 길게 말하지 않는다
 * - 그늘은 회색으로 칠하고, 겹친 그림에서는 시각마다의 둘레를 긋고 그 시각을 적는다. 무엇이 무엇인지 그림 밑에 적는다. 북쪽 화살표는 그림마다 있다
 * - 창과 방의 이름은 다른 표와 같다. 방위는 북에서 시계 방향의 각과 여덟 쪽의 이름이다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import { patchesOf } from './areagauge';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { isFoot } from './footinch';
import { coordDecimals } from './dxf';
import { fmtCount, fmtNum } from './format';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import { loopsIn, type Segs } from './planarea';
import type { Paced, PlanCut, PlanLine } from './plancut';
import { dayText } from './plandays';
import { widthOf, type Lettering } from './roomtext';
import { uiText } from './screen';
import { boxOf, type Box } from './shelf';
import { clock, type Neighbor, type Side, span } from './sunbook';
import type { Part, Spans } from './sungauge';
import { degOf, LOW, type SunAnswer, type SunFound, type SunRoomRow, type SunRow } from './sunjobs';
import { solarHour, type Turn, utcOf } from './sunpath';
import { tableCells, type Table, WAYS } from './thermsheet';

/** 배치 평면은 작은 축척이라 DXF의 글자도 크다: 1:500에서 2 mm */
export const SUN_PEN: Lettering = { size: 5, wide: widthOf };
const LAYER = 'IfcSun';
export const TURN_WORDS: Readonly<Record<Turn, string>> = { winter: '동지(12월)', spring: '춘분(3월)', summer: '하지(6월)', autumn: '추분(9월)' };
export const PART_WORDS: Readonly<Record<Part, string>> = { mid: '창의 가운데 한 점에 들 때', half: '창의 반 넘게 들 때', all: '온 창에 들 때' };
export const SIDE_WORDS: Readonly<Record<Side, string>> = { up: '도면의 위쪽', right: '도면의 오른쪽', down: '도면의 아래쪽', left: '도면의 왼쪽' };
const CUT = '건물 높이의 네 배보다 먼 데의 그늘은 잘랐습니다.';
/** 막대 그림의 너비(글자 높이의 배) */
const WIDE = 46;
type Sign = NonNullable<PlanCut['signs']>[number];
const deg = (v: number): string => `${fmtNum(Number(v.toFixed(1)))}°`;
export const wayText = (v: number): string => `${uiText(WAYS[Math.round(v / 45) % 8]!)} ${fmtNum(Math.round(v) % 360)}°`;
/** 위도나 경도의 글 */
export const placeText = (v: number, lat: boolean): string => `${fmtNum(Number(Math.abs(v).toFixed(4)))}° ${lat ? (v < 0 ? 'S' : 'N') : v < 0 ? 'W' : 'E'}`;
export const zoneText = (zone: number | undefined): string => (zone === undefined ? uiText('진태양시') : `UTC${zone < 0 ? '-' : '+'}${clock(Math.abs(zone))}`);
export const spansText = (l: Spans): string => l.map(([a, b]) => `${clock(a, 'late')} ~ ${clock(b, 'early')}`).join(', ');
const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export class SunBoard {
  readonly sun: SunAnswer;
  private readonly k: number;
  private readonly rows: SunRow[];
  private readonly rooms: SunRoomRow[];
  constructor(readonly found: SunFound, private readonly unit: ModelIndexData['lengthUnit']) {
    this.sun = found.sun!;
    this.k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1;
    const z = (f: { z: number } | null): number => f?.z ?? Infinity;
    const order = (a: number, b: number): number => (a === b ? 0 : a - b);
    this.rows = [...this.sun.rows].sort((a, b) => order(z(a.of.floor), z(b.of.floor)) || natural.compare(this.room(a.of.room), this.room(b.of.room)) || natural.compare(this.label(a), this.label(b)) || a.of.id - b.of.id);
    this.rooms = [...this.sun.rooms].sort((a, b) => order(z(found.site.rooms[a.room]!.floor), z(found.site.rooms[b.room]!.floor)) || natural.compare(this.room(a.room), this.room(b.room)) || a.room - b.room);
  }
  private get id(): ExpressId {
    return this.found.site.windows[0]?.id ?? 0;
  }
  get counts(): { windows: number; rooms: number; lacks: number; roomLacks: number; buried: number } {
    return { windows: this.rows.length, rooms: this.rooms.length, lacks: this.rows.filter((r) => r.lacks).length, roomLacks: this.rooms.filter((r) => r.lacks).length, buried: this.rows.filter((r) => r.of.buried).length };
  }
  room(i: number): string {
    const r = this.found.site.rooms[i];
    return r ? [r.number, r.name === r.number ? '' : r.name].filter(Boolean).join(' ') || uiText('이름 없는 방') : uiText('방 없음');
  }
  private label({ of }: SunRow): string {
    return [of.glass ? uiText('유리벽') : of.mark, of.name].filter(Boolean).join(' · ') || `#${of.id}`;
  }
  /** 창이 향하는 쪽: 북에서 시계 방향의 각 */
  way({ of: { pane: { out } } }: SunRow): number | undefined {
    if (Math.hypot(out[0], out[1]) < 0.05) return undefined;
    return (((degOf([out[0], out[1]]) - degOf(this.sun.north)) % 360) + 360) % 360;
  }
  private facing(r: SunRow): string {
    const v = this.way(r);
    return v === undefined ? uiText('위') : wayText(v);
  }
  get asked(): boolean {
    return this.found.set.need !== undefined || this.found.set.run !== undefined;
  }
  /** 넣은 시간보다 얼마나 모자란지 */
  private lack({ all, run, lacks }: Pick<SunRow, 'all' | 'run' | 'lacks'>, unsure = false): string {
    const { need, run: long } = this.found.set;
    if (unsure) return uiText('모름');
    if (!lacks) return this.asked ? '-' : '';
    // 모자란 시간은 올려 적는다
    const by = (want: number | undefined, have: number): string => (want !== undefined && have < want - 1 / 3600 ? span(Math.ceil((want - have) * 60 - 1 / 60) / 60) : '');
    const [a, b] = [by(need, all), by(long, run)];
    return [a && `${uiText('모두 더해')} ${a}`, b && `${uiText('이어진')} ${b}`].filter(Boolean).join(' · ');
  }
  private long(v: number): string {
    return `${fmtNum(Number((isFoot(this.k) ? v / 0.3048 : v).toFixed(2)))} ${isFoot(this.k) ? 'ft' : 'm'}`;
  }
  private dayName(): string {
    const { set } = this.found;
    return [dayText(this.sun.day), ...(typeof set.day === 'string' ? [uiText(TURN_WORDS[set.day])] : [])].join(' ');
  }
  private neighbor({ side, gap, wide, deep, high, slide }: Neighbor): string {
    const u = uiText;
    return [u(SIDE_WORDS[side]), `${u('떨어진 거리')} ${this.long(gap)}`, `${u('너비')} ${this.long(wide)}`, `${u('깊이')} ${this.long(deep)}`, `${u('높이')} ${this.long(high)}`, ...(slide ? [`${u('비킨 거리')} ${this.long(slide)}`] : [])].join(' · ');
  }
  private facts(): [string, string][] {
    const u = uiText;
    const { sun, found: { set, site } } = this;
    const { spot, light, look } = sun;
    return [
      [u('위도와 경도'), `${placeText(spot.lat, true)}, ${placeText(spot.lon, false)} (${u(sun.by === 'own' ? '넣은 값' : '파일에 적힘')})`],
      [u('북쪽'), `${u('도면의 위에서 시계 방향')} ${deg(((degOf(sun.north) % 360) + 360) % 360)} (${u(set.north !== undefined ? '넣은 값' : site.north!.by === 'map' ? '파일의 지도 좌표' : '파일의 진북')})`],
      [u('시각을 세는 법'), zoneText(spot.zone)],
      [u('날'), this.dayName()],
      [u('해가 떠 있는 때'), light ? `${clock(light[0], 'late')} ~ ${clock(light[1], 'early')}` : u('해가 뜨지 않음')],
      [u('본 때'), look ? `${clock(look[0], 'late')} ~ ${clock(look[1], 'early')} (${u(`${fmtCount(set.step)}분마다`)})` : u('없음')],
      [u('드는 것으로 센 것'), u(PART_WORDS[set.part])],
      ...(set.need === undefined ? [] : [[u('넣은 시간: 모두 더해'), span(set.need)] as [string, string]]),
      ...(set.run === undefined ? [] : [[u('넣은 시간: 이어서'), span(set.run)] as [string, string]]),
      [u('땅의 높이'), `${fmtNum(Number(((sun.ground + site.shift) / this.k).toFixed(Math.max(0, coordDecimals(this.k)))))} ${this.unit.name} (${u(set.ground === undefined ? '층의 바닥에서 정함' : '넣은 값')})`],
      ...set.boxes.map((b, i): [string, string] => [u(`옆 건물 ${fmtCount(i + 1)}`), this.neighbor(b)]),
    ];
  }
  tables(): Table[] {
    const u = uiText;
    const { sun, found: { site } } = this;
    const all = (n: number): string => u(`모두 ${fmtCount(n)}개`);
    const heads = [`${u('모두 더한 시간')}`, u('이어진 가장 긴 시간'), ...(this.asked ? [u('모자란 시간')] : []), u('드는 때')];
    const cells = (r: Pick<SunRow, 'all' | 'run' | 'lacks' | 'spans'>, buried = false, least = false): string[] => (buried ? [u('모름'), u('모름'), ...(this.asked ? [u('모름')] : []), u('벽이 뚫려 있지 않아 알 수 없음')] : [`${least ? '≥ ' : ''}${span(r.all)}`, `${least ? '≥ ' : ''}${span(r.run)}`, ...(this.asked ? [this.lack(r, least)] : []), spansText(r.spans) || u('들지 않음')]);
    return [
      ...(this.rooms.length ? [{ mark: u('방마다 해가 드는 시간'), count: all(this.rooms.length), heads: [u('방'), u('층'), u('창의 수'), ...heads], rows: this.rooms.map((r) => [this.room(r.room), site.rooms[r.room]!.floor?.name ?? '', fmtCount(r.rows.length), ...cells(r, false, r.least)]) }] : []),
      { mark: u('창마다 해가 드는 시간'), count: all(this.rows.length), heads: [u('번호'), u('층'), u('방'), u('향하는 쪽'), ...heads], rows: this.rows.map((r) => [this.label(r), r.of.floor?.name ?? '', this.room(r.of.room), this.facing(r), ...cells(r, r.of.buried)]) },
      ...(sun.hours.length ? [{ mark: u('해의 자리'), count: this.dayName(), heads: [u('시각'), ...(sun.spot.zone === undefined ? [] : [u('진태양시')]), u('해의 높이'), u('해의 방위')], rows: sun.hours.map((h) => [clock(h.hour), ...(sun.spot.zone === undefined ? [] : [this.solar(h.hour)]), deg(h.high), wayText(h.way)]) }] : []),
      { mark: u('셈한 조건'), count: '', heads: [u('무엇'), u('값')], rows: this.facts() },
    ];
  }
  private solar(hour: number): string {
    const { spot, day } = this.sun;
    return clock(solarHour(spot, utcOf(spot, day, hour)));
  }

  notes(): string[] {
    const u = uiText;
    const n = fmtCount;
    const { site, set } = this.found;
    const { buried } = this.counts;
    const { sun } = this;
    const [inner, doors] = [site.windows.filter((w) => w.inner && !w.door).length, site.windows.filter((w) => w.door).length];
    const places = new Set(site.places.flatMap((p) => (p.lat === undefined ? [] : [`${p.lat} ${p.lon}`]))).size;
    return [
      u('건물과 옆 건물이 해를 막는지만 셈했습니다. 날씨와 구름은 보지 않았고, 나무와 땅의 높낮이는 파일에 형상으로 있는 것만 보았습니다. 어느 나라의 일조 기준에 맞는지는 말하지 않습니다.'),
      u('해의 자리는 미국 해군 천문대가 공개한 근사식(1분각 안팎)으로 셈했고, 대기의 굴절은 넣지 않았습니다.'),
      u(`해가 드는지는 ${n(set.step)}분마다 보고 바뀌는 때를 1초 안쪽까지 찾았습니다. 그보다 짧은 그늘이나 볕은 빠질 수 있습니다. 시간은 시:분이고 내려 적었습니다.`),
      ...(this.rows.length ? [u('창과 유리벽의 유리는 해가 지나는 것으로, 유리 난간처럼 그 밖의 것은 막는 것으로 보았습니다. 창의 자리는 유리의 깊이에서 재어 벽의 두께가 지우는 그늘이 듭니다.')] : []),
      ...(sun.by === 'file' ? [u('위도와 경도는 파일에 적힌 대강의 자리입니다. 만든 프로그램의 처음 값이 그대로 남은 파일이 많으니 맞는지 확인하세요.')] : []),
      ...(sun.by === 'file' && places > 1 ? [u('파일에 위도와 경도가 다른 대지가 여럿이라 첫 번째 것을 썼습니다.')] : []),
      ...(sun.by === 'file' && site.places.some((p) => p.mixed) ? [u('위도나 경도의 도 · 분 · 초의 부호가 섞여 있어 첫 수의 부호로 읽었습니다.')] : []),
      ...(set.north === undefined && site.north?.by === 'map' ? [u('북쪽은 지도 좌표의 북쪽이라 진북과 조금 다를 수 있습니다.')] : []),
      ...(sun.spot.zone !== undefined && Math.abs(((sun.spot.zone - sun.spot.lon / 15 + 36) % 24) - 12) > 3 ? [u('고른 시간대가 경도와 세 시간 넘게 어긋납니다. 시간대와 경도의 부호를 확인하세요.')] : []),
      ...(buried ? [u(`벽이 뚫려 있지 않아 해가 드는지 알 수 없는 창 ${n(buried)}개`)] : []),
      ...(site.dark ? [u(`하늘이 보이지 않아 밖으로 난 창으로 보지 않은 것 ${n(site.dark)}개`)] : []),
      ...(inner && !set.inner ? [u(`두 방 사이의 창이라 넣지 않은 것 ${n(inner)}개`)] : []),
      ...(doors && !set.doors ? [u(`밖으로 난 문이라 넣지 않은 것 ${n(doors)}개`)] : []),
      ...(site.bare ? [u(`형상이 없어 넣지 못한 창 ${n(site.bare)}개`)] : []),
      ...(site.glazed && this.rows.some((r) => r.of.glass) ? [u('유리벽의 유리는 방마다 창 하나로 세었습니다. 판과 판 사이의 틀은 파일에 형상으로 있는 것만 막습니다.')] : []),
      ...(site.guessed ? [u(`유리벽 ${n(site.guessed)}개는 비치는 판이 없어 유리와 막힌 판을 가를 수 없습니다. 모든 판을 유리로 보았으니 드는 시간이 표보다 짧을 수 있습니다.`)] : []),
      ...(site.curtains ? [u(`유리벽 ${n(site.curtains)}개는 창으로 세지 않았습니다. 그 방에 드는 해는 표보다 많을 수 있습니다.`)] : []),
      ...(set.house ? [`${u('이 건물의 창만 셈함:')} ${set.house}`] : []),
      ...(site.mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${site.mute.join(' · ')}`] : []),
    ];
  }

  private cells(pen: Lettering, room: Room): Cell[] {
    const { id, sun, found: { site } } = this;
    const u = uiText;
    const own = (of: Partial<KindCell> & Pick<KindCell, 'mark'>): Cell => kindCell({ id, layer: LAYER, plate: (...at) => plaque(...at), count: '', rows: [], heads: [], lines: [], art: null, ...of }, pen);
    const { now, hours } = sun;
    const drawn = hours.filter((h) => h.segs?.length);
    const [first, ...rest] = this.tables().map((t) => tableCells([t], { id, layer: LAYER }, pen, room));
    const plan = Number.isFinite(site.whole[0]);
    const key = [`${u('굵은 선은 파일에 있는 건물, 회색은 땅에 지는 그늘입니다.')}${sun.boxes.length ? ` ${u('대각선이 있는 네모는 넣은 옆 건물입니다.')}` : ''}`];
    return [
      ...(plan ? [own({ mark: `${u('땅의 그늘')} ${clock(now.hour)}`, count: this.dayName(), rows: [`${u('해의 높이')} ${deg(now.high)} · ${u('해의 방위')} ${wayText(now.way)}`, ...(now.high <= 0 ? [u('이 시각에는 해가 없습니다.')] : now.segs === null ? [u(now.high < LOW ? '해가 낮아 그늘이 너무 길어 그리지 않았습니다.' : '그늘의 둘레를 잇지 못해 그리지 않았습니다.')] : [...key, ...(now.cut ? [u(CUT)] : [])])], art: this.plan([{ ...now, text: '' }], true, pen) })] : []),
      ...(plan && drawn.length > 1 ? [own({ mark: u('하루의 그늘'), count: this.dayName(), rows: [u('한 시간마다의 그늘의 둘레를 겹쳤습니다. 적힌 수가 시각입니다.'), ...(hours.length > drawn.length ? [u('해가 낮은 때의 그늘은 너무 길어 그리지 않았습니다.')] : []), ...(drawn.some((h) => h.cut) ? [u(CUT)] : [])], art: this.plan(drawn.map((h) => ({ ...h, text: clock(h.hour) })), false, pen) })] : []),
      ...this.bars(pen, room, own),
      ...(first ?? []), ...rest.flat(),
    ];
  }
  /** 배치 평면: 이 건물과 옆 건물과 그늘과 북쪽 */
  private plan(shades: readonly { segs: Segs | null; text: string }[], filled: boolean, pen: Lettering): KindCell['art'] {
    const { id, sun, found: { site } } = this;
    const t = DIM * pen.size;
    const join = (m: Box, b: Box): Box => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])];
    const [x0, y0, x1, y1] = [...sun.boxes, ...shades.flatMap((s) => (s.segs?.length ? [boxOf(s.segs)] : []))].reduce(join, site.whole);
    const pad = 2.5 * t;
    const side = 7 * t;
    return {
      wide: x1 - x0 + 2 * pad + side, high: y1 - y0 + 2 * pad, below: 0, over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - side - (x1 - x0)) / 2 - x0, base + pad - y0];
        const go = (p: readonly number[]): number[] => p.map((v, i) => v + (i % 2 ? dy : dx));
        const ring = (l: readonly number[]): PlanLine => ({ points: go(l), closed: true });
        const line = (...p: number[]): PlanLine => ({ points: go(p), closed: false });
        const shadow: Sign = { id, layer: 'IfcSunShadow', lines: [], texts: [] };
        const taken: Box[] = [];
        for (const { segs, text } of shades) {
          if (!segs?.length) continue;
          const loops = loopsIn(segs);
          if (filled) (sheet.fills ??= []).push({ id, layer: 'IfcSunShadow', regions: patchesOf(loops).map((p) => p.loops.map(go)), mat: uiText('그늘'), look: { tone: 0.78, color: 8, strokes: [] } });
          shadow.lines.push(...loops.map(ring));
          if (!text) continue;
          // 시각은 그 둘레에서 건물에서 가장 먼 귀의 바깥에
          const w = pen.wide(text) * t;
          const mid = [(site.whole[0] + site.whole[2]) / 2, (site.whole[1] + site.whole[3]) / 2] as const;
          const spots = loops.flatMap((l) => l.flatMap((_, i) => (i % 2 ? [] : [[l[i]!, l[i + 1]!] as const]))).sort((a, b) => Math.hypot(b[0] - mid[0], b[1] - mid[1]) - Math.hypot(a[0] - mid[0], a[1] - mid[1]));
          for (const [px, py] of spots.slice(0, 40)) {
            const l = Math.hypot(px - mid[0], py - mid[1]) || 1;
            const [cx, cy] = [px + ((px - mid[0]) / l) * (w / 2 + 0.4 * t), py + ((py - mid[1]) / l) * 1.1 * t];
            const own: Box = [cx - w / 2 - 0.2 * t, cy - 0.7 * t, cx + w / 2 + 0.2 * t, cy + 0.7 * t];
            if (taken.some((b) => b[0] < own[2] && b[2] > own[0] && b[1] < own[3] && b[3] > own[1])) continue;
            taken.push(own);
            shadow.texts.push({ text, x: cx + dx, y: cy + dy, height: t, width: w });
            break;
          }
        }
        const house: Sign = { id, layer: 'IfcBuilding', lines: loopsIn(site.foot).map(ring), texts: [], bold: true };
        const beside: Sign = { id, layer: 'IfcBuildingBeside', lines: sun.boxes.flatMap(([a, b, c, d]) => [ring([a, b, c, b, c, d, a, d]), line(a, b, c, d), line(a, d, c, b)]), texts: sun.boxes.map(([a, b, c, d], i) => ((s) => ({ text: s, x: (a + c) / 2 + dx, y: (b + d) / 2 + dy, height: t, width: pen.wide(s) * t }))(uiText(`옆 건물 ${fmtCount(i + 1)}`))) };
        // 북쪽 화살표
        const [u, v] = sun.north;
        const [cx, cy, r] = [x1 + pad + side / 2, y1 - side / 2 + pad / 2, 2.2 * t];
        const tip = [cx + u * r, cy + v * r] as const;
        const north: Sign = { id, layer: LAYER, lines: [line(cx - u * r, cy - v * r, ...tip), line(tip[0] - (u * 0.9 - v * 0.45) * t, tip[1] - (v * 0.9 + u * 0.45) * t, ...tip, tip[0] - (u * 0.9 + v * 0.45) * t, tip[1] - (v * 0.9 - u * 0.45) * t)], texts: [{ text: 'N', x: cx + u * (r + t) + dx, y: cy + v * (r + t) + dy, height: t, width: pen.wide('N') * t }] };
        sheet.signs!.push(shadow, beside, house, north);
      },
    };
  }
  /** 드는 때의 막대: 방마다, 그다음 창마다. 용지가 낮으면 나눈다 */
  private bars(pen: Lettering, { h: high }: Room, own: (of: Partial<KindCell> & Pick<KindCell, 'mark'>) => Cell): Cell[] {
    const { sun: { look } } = this;
    if (!look) return [];
    const t = DIM * pen.size;
    const most = Math.max(4, Math.floor(Math.min(high, 400 * t) / t / 1.8 - 9));
    const lists: [string, { name: string; spans: Spans; buried?: boolean; text: string }[]][] = [
      [uiText('방마다 드는 때'), this.rooms.map((r) => ({ name: [this.room(r.room), this.found.site.rooms[r.room]!.floor?.name].filter(Boolean).join(' · '), spans: r.spans, text: `${r.least ? '≥ ' : ''}${span(r.all)}${r.lacks ? ` ${uiText('모자람')}` : ''}` }))],
      [uiText('창마다 드는 때'), this.rows.map((r) => ({ name: [this.label(r), this.room(r.of.room)].filter(Boolean).join(' · '), spans: r.spans, buried: r.of.buried, text: r.of.buried ? uiText('모름') : `${span(r.all)}${r.lacks ? ` ${uiText('모자람')}` : ''}` }))],
    ];
    return lists.flatMap(([mark, all]) => Array.from({ length: Math.ceil(all.length / most) }, (_, k) => {
      const list = all.slice(k * most, (k + 1) * most);
      return own({ mark: k ? `${mark} ${uiText('(이어서)')}` : mark, count: k ? '' : this.dayName(), rows: k ? [] : [uiText('색을 칠한 데가 해가 드는 때입니다. 오른쪽은 모두 더한 시간(시:분)입니다.')], art: this.chart(list, look, pen) });
    }));
  }
  private chart(list: readonly { name: string; spans: Spans; text: string }[], [from, to]: readonly [number, number], pen: Lettering): KindCell['art'] {
    const { id } = this;
    const t = DIM * pen.size;
    const wide = (s: string): number => pen.wide(s) * t;
    const [left, right] = [list.reduce((m, r) => Math.max(m, wide(r.name)), 0) + t, list.reduce((m, r) => Math.max(m, wide(r.text)), 0) + t];
    const row = 1.8 * t;
    const high = list.length * row;
    return {
      wide: left + WIDE * t + right, high: high + 2.2 * t, below: 0, over: 0,
      draw: (sheet, x, y): void => {
        const at = (h: number): number => x + left + ((h - from) / (to - from)) * WIDE * t;
        const sign: Sign = { id, layer: LAYER, lines: [], texts: [] };
        const text = (s: string, cx: number, cy: number): void => void sign.texts.push({ text: s, x: cx, y: cy, height: t, width: wide(s) });
        // 시각: 글이 겹치지 않을 만큼만
        const gap = [1, 2, 3, 6].find((n) => (WIDE * n) / (to - from) > pen.wide('00:00') + 0.6) ?? 6;
        for (let h = Math.ceil(from - 1e-9); h <= to + 1e-9; h++) {
          sign.lines.push({ points: [at(h), y, at(h), y + high], closed: false });
          if (h % gap === 0) text(clock(h), at(h), y + high + 1.1 * t);
        }
        sign.lines.push({ points: [at(from), y, at(to), y, at(to), y + high, at(from), y + high], closed: true });
        list.forEach((r, i) => {
          const base = y + high - (i + 0.5) * row;
          text(r.name, x + wide(r.name) / 2, base);
          text(r.text, at(to) + 0.6 * t + wide(r.text) / 2, base);
          const bars = r.spans.map(([a, b]) => [at(a), base - 0.55 * t, at(b), base - 0.55 * t, at(b), base + 0.55 * t, at(a), base + 0.55 * t]);
          if (!bars.length) return;
          (sheet.fills ??= []).push({ id, layer: LAYER, regions: bars.map((b) => [b]), mat: uiText('해가 드는 때'), look: { tone: 0.45, color: 40, strokes: [] } });
          sign.lines.push(...bars.map((b): PlanLine => ({ points: b, closed: true })));
        });
        sheet.signs!.push(sign);
      },
    };
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    return layCells(this.cells(pen, room), { id: this.id, layer: LAYER, notes: this.notes() }, this.k, pen, room);
  }
  /** CSV: 방마다, 창마다, 때마다의 해, 조건 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { sun, found: { site } } = this;
    const NAMES = ['구분', '건물', '층', '방', '번호', '향하는 쪽', '방위각 (°)', '창의 수', '모두 더한 시간 (h)', '이어진 가장 긴 시간 (h)', '모자란 시간', '드는 때', '시각', '진태양시', '해의 높이 (°)', '값'] as const;
    type Name = (typeof NAMES)[number];
    const line = (word: string, of: Partial<Record<Name, string | number | null>>): (string | number | null)[] => NAMES.map((k, i) => (i ? (of[k] ?? null) : u(word)));
    const house = (f: { house?: string; name: string } | null): Partial<Record<Name, string>> => ({ 건물: f?.house ?? '', 층: !f ? '' : f.house && f.name.startsWith(`${f.house} · `) ? f.name.slice(f.house.length + 3) : f.name });
    const real = (v: number, d = 4): number => Number(v.toFixed(d));
    return [
      NAMES.map((k) => u(k)),
      ...this.rooms.map((r) => line('방', { ...house(site.rooms[r.room]!.floor), 방: this.room(r.room), '창의 수': r.rows.length, '모두 더한 시간 (h)': real(r.all), '이어진 가장 긴 시간 (h)': real(r.run), '모자란 시간': this.lack(r, r.least), '드는 때': spansText(r.spans) })),
      ...this.rows.map((r) => line('창', { ...house(r.of.floor), 방: this.room(r.of.room), 번호: this.label(r), '향하는 쪽': this.facing(r), '방위각 (°)': ((v) => (v === undefined ? null : real(v, 1)))(this.way(r)), ...(r.of.buried ? { '드는 때': u('벽이 뚫려 있지 않아 알 수 없음'), '모자란 시간': u('모름') } : { '모두 더한 시간 (h)': real(r.all), '이어진 가장 긴 시간 (h)': real(r.run), '모자란 시간': this.lack(r), '드는 때': spansText(r.spans) || u('들지 않음') }) })),
      ...sun.hours.map((h) => line('해의 자리', { 시각: clock(h.hour), 진태양시: this.solar(h.hour), '해의 높이 (°)': real(h.high, 2), '방위각 (°)': real(h.way, 2), '향하는 쪽': wayText(h.way) })),
      ...this.facts().map(([k, v]) => line('셈한 조건', { 번호: k, 값: v })),
    ];
  }
}
