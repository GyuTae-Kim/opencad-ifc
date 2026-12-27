/**
 * 방화구획도의 표와 그림(106차, 순수 — DOM 없음): 구획마다의 넓이와 둘러싼 등급, 뚫린 데의 목록, 닫히지 않은 등급 벽, 등급의 글을 읽은 법, 층마다 구획을 칠한 평면. 셈은 firegauge.ts, 칸은 kindcell.ts, 칸을 늘어놓는 것은 joinerysheet.ts layCells.
 *
 * - 좋고 나쁨은 앱이 정하지 않는다: 등급과 넓이는 사용자가 넣은 값이나 벽에 적힌 등급과만 견준다. 이 표가 법에 맞는지를 판정하지 않는다고 적는다
 * - 구획마다의 칠은 재질의 해치(71차)와 같은 길이다: PDF에서는 농도와 빗금, DXF에서는 구획마다의 도면층과 색이다. 굵은 선이 구획선이고, 두른 숫자가 뚫린 데의 번호다
 * - 뚫린 데의 번호는 낮은 층부터, 층 안에서는 위에서 아래로다. 그림에서 겹치면 자리에서 떨어진 데 놓고 선으로 잇는다
 * - 넓이는 0.01 m²까지 버려 적지 않고 반올림한다. 틈의 폭과 못 미친 높이는 다른 도면의 치수와 같다
 */
import type { ExpressId } from '../contracts';
import { patchesOf } from './areagauge';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { coordDecimals } from './dxf';
import { plainRating } from './firebook';
import type { Breach, BreachKind, Compartment, Loose, P2 } from './firegauge';
import type { FireFound } from './firejobs';
import { isFoot, lengthNumber, sayer } from './footinch';
import { fmtCount, fmtNum } from './format';
import type { JoineryFloor } from './joinery';
import { layCells, widthFor, wrapped, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import { loopsIn } from './planarea';
import type { Paced, PlanCut, PlanLine } from './plancut';
import { seat, widthOf, type Lettering } from './roomtext';
import { uiText } from './screen';
import { boxOf, type Box } from './shelf';

/** DXF에 적는 글자: 1:200에서 2 mm */
export const FIRE_PEN: Lettering = { size: 2, wide: widthOf };
export const KIND_WORDS: Readonly<Record<BreachKind, string>> = { door: '구획선의 문', window: '구획선의 창', hole: '막지 않은 개구부', pass: '배관과 덕트의 관통', well: '바닥의 구멍', short: '윗바닥에 닿지 않는 벽', gap: '벽 사이의 틈', open: '벽이 없는 데', bare: '등급 없는 벽', weak: '구획선의 벽' };
/** 비고를 꺾는 너비(글자 높이의 배) */
const REMARK = 30;

export interface FireLine {
  no: number;
  b: Breach;
  floor: JoineryFloor | null;
}
export interface FireCounts {
  parts: number;
  rooms: number;
  breaches: number;
  loose: number;
  /** 읽지 못한 글의 수, 넣은 넓이보다 넓은 구획의 수 */
  unread: number;
  wide: number;
}

export class FireBoard {
  readonly counts: FireCounts;
  readonly lines: FireLine[];
  /** 등급의 글마다 읽은 분(읽지 못하면 없다)과 요소의 수 */
  readonly texts: { text: string; min?: number; count: number }[];
  private readonly k: number;
  private readonly say: (m: number) => string;
  constructor(
    readonly found: FireFound,
    private readonly unit: { name: string; toMetre: number },
    private readonly files: readonly string[] = [],
    read: (text: string) => number | undefined = () => undefined,
  ) {
    const k = (this.k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1);
    const say = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (m) => say([m / k])[0]!;
    const { solved, site, set } = found;
    this.lines = solved.breaches.map((b, i) => ({ no: i + 1, b, floor: this.floorOf(b) }));
    this.texts = [...site.texts].map(([text, count]) => ((min) => ({ text, count, ...(min === undefined ? {} : { min }) }))(read(text))).sort((a, b) => Number(a.min !== undefined) - Number(b.min !== undefined) || b.count - a.count);
    this.counts = { parts: solved.parts.length, rooms: site.rooms.length, breaches: solved.breaches.length, loose: solved.loose.length, unread: this.texts.filter((t) => t.min === undefined).length, wide: set.area === undefined ? 0 : solved.parts.filter((p) => p.area > set.area! + 5e-3).length };
  }
  /** 자리의 층: 두 방 가운데 바닥이 그 자리의 밑에서 가장 가까운 것 */
  private floorOf({ a, b, at }: Pick<Breach, 'a' | 'b' | 'at'>): JoineryFloor | null {
    const { rooms } = this.found.site;
    const [low, high] = [a, b].map((i) => rooms[i]!).sort((x, y) => x.lo - y.lo) as [(typeof rooms)[number], (typeof rooms)[number]];
    return (high.lo <= at[2] + 0.3 ? high : low).room.floor;
  }
  part(k: number): string {
    return this.found.solved.parts[k]!.name ?? uiText(`방화구획 ${fmtCount(k + 1)}`);
  }
  room(i: number): string {
    const { fact } = this.found.site.rooms[i]!.room;
    return [fact.number, fact.name === fact.number ? '' : fact.name].filter(Boolean).join(' ') || `#${this.found.site.rooms[i]!.room.id}`;
  }
  /** 「방화구획 1 (101) - 방화구획 2 (복도)」 */
  between({ a, b }: Pick<Breach, 'a' | 'b'>): string {
    return [a, b].map((i) => `${this.part(this.found.solved.of[i]!)} (${this.room(i)})`).join(' - ');
  }
  name(id: ExpressId): string {
    const { name, cls } = this.found.site.whom(id);
    return cls === 'IfcOpeningElement' && name === cls ? uiText('개구부') : name;
  }
  kind({ kind }: Breach): string {
    return uiText(KIND_WORDS[kind]);
  }
  /** 적힌 등급과 읽은 분 */
  rated({ rated }: Pick<Breach, 'rated'>): string {
    if (!rated?.text) return '';
    return rated.min === undefined ? rated.text : `${rated.text} (${this.minutes(rated.min)})`;
  }
  minutes(min: number): string {
    return min > 0 ? uiText(`${fmtCount(min)}분`) : uiText('등급 없음');
  }
  /** 왜 뚫린 데인지 */
  why({ kind, why, need, gap, size, area, hollow }: Breach): string {
    const box = size && `${this.say(size[0])} × ${this.say(size[1])}`;
    return [
      ...(why === 'none' ? [uiText('등급이 적히지 않음')] : why === 'unread' ? [uiText('등급의 글을 읽지 못함')] : []),
      ...(why && need !== undefined ? [uiText(`필요한 등급 ${fmtCount(need)}분`)] : []),
      ...(kind === 'pass' ? [uiText('채움이 적혀 있지 않음')] : []),
      ...(kind === 'gap' || kind === 'open' ? [`${uiText('폭')} ${this.say(gap!)}`] : []),
      ...(hollow ? [uiText('두 겹 벽의 속을 지나 이어짐')] : []),
      ...(kind === 'short' ? [`${uiText('못 미친 높이')} ${this.say(gap!)}`] : []),
      ...(box ? [box] : []),
      ...(kind === 'bare' ? [uiText('구획선에 있는데 등급이 적히지 않음')] : []),
      ...(area !== undefined ? [`${fmtNum(Number(area.toFixed(2)))} m²`] : []),
    ].join(' · ');
  }
  /** 닫히지 않은 벽이 어디로 이어지는지 */
  through({ through, by }: Loose): string {
    const how = by.map((x) => (x.is === 'bare' ? uiText(`등급 없는 벽 ${x.ids.map((id) => this.name(id)).join(', ')}`) : x.is === 'open' ? uiText('벽이 없는 데') : x.is === 'name' ? uiText('같은 구획으로 정함') : x.ids.length ? uiText('등급 없는 바닥판') : uiText('뚫린 바닥')));
    return through.map((r, i) => (i ? `→ ${how[i - 1]} → ${this.room(r)}` : this.room(r))).join(' ');
  }
  /** 구획을 두른 것: 구획선의 길이와, 읽은 등급 가운데 가장 낮은 것 */
  private around(k: number): { long: number; min?: number; unread: boolean } {
    const { solved, site } = this.found;
    const walls = (this.byId ??= new Map(site.solids.map((s) => [s.id, s.text])));
    const read = (this.readBy ??= new Map(this.texts.map((t) => [t.text, t.min])));
    let [long, min, unread] = [0, Infinity, false];
    for (const p of solved.pieces) {
      if (p.is !== 'line' || (solved.of[p.a] === k) === (solved.of[p.b] === k)) continue;
      long += p.long;
      // 겹벽이면 나은 겹
      const own = p.walls.map((id) => walls.get(id)).map((t) => (t === undefined ? 0 : read.get(plainRating(t))));
      if (own.every((v) => v === undefined)) unread = true;
      else min = Math.min(min, own.reduce<number>((m, v) => Math.max(m, v ?? 0), 0));
    }
    return { long, unread, ...(Number.isFinite(min) ? { min } : {}) };
  }
  private byId?: Map<ExpressId, string | undefined>;
  private readBy?: Map<string, number | undefined>;
  private size(v: number): string {
    return fmtNum(Number(v.toFixed(2)));
  }
  /** 구획이 걸친 층들 */
  private floorsOf({ rooms }: Compartment): string[] {
    return [...new Map(rooms.map((i) => this.found.site.rooms[i]!.room.floor).filter((f): f is JoineryFloor => !!f).sort((p, q) => p.z - q.z).map((f) => [f.key, f.name])).values()];
  }
  private notes(): string[] {
    const { site, solved, set } = this.found;
    const n = fmtCount;
    return [
      uiText('방화구획은 등급이 적힌 벽을 따라 방(IfcSpace)을 묶은 것입니다. 구획선이 아니라고 적힌 벽(Compartmentation FALSE)은 등급이 있어도 넣지 않았습니다. 이 표는 법에 맞는지를 판정하지 않습니다.'),
      uiText('굵은 선이 구획선이고, 두른 숫자가 뚫린 데의 번호입니다. 등급은 버티는 분으로만 견주었습니다. 차염과 차열의 차이는 보지 않습니다.'),
      set.slabs ? uiText('등급이 적히지 않은 바닥판은 위아래를 나누지 않는 것으로 보았습니다.') : uiText('바닥판이 있으면 등급이 적히지 않았어도 층이 나뉜 것으로 보았습니다.'),
      ...(solved.plates.length && !set.slabs ? [uiText(`등급이 적히지 않았는데 층을 나눈 것으로 본 바닥판 ${n(solved.plates.length)}개`)] : []),
      ...(set.wall === undefined ? [] : [uiText(`넣은 값: 구획선의 벽 ${n(set.wall)}분`)]),
      set.leaf === undefined ? uiText('문과 창은 그것이 난 벽의 등급과 견주었습니다.') : uiText(`넣은 값: 구획선의 문과 창 ${n(set.leaf)}분`),
      ...(set.area === undefined ? [] : [uiText(`넣은 값: 구획 하나의 넓이 ${fmtNum(set.area)} m²까지`)]),
      ...(site.dry ? [uiText('배관과 덕트가 지나는 자리는 찾지 못했습니다.')] : [uiText('관통부의 채움은 방화 댐퍼, 보호한 개구부라고 적힌 것, 이름이 내화채움인 것으로 압니다. 정말 막혔는지는 파일에 없습니다.')]),
      ...(solved.blind.length ? [uiText(`위에 바닥판도 지붕도 보도 없어 닿았는지 모르는 벽 ${n(solved.blind.length)}개`)] : []),
      ...(solved.unseen > 0.5 ? [`${uiText('건너편에 방이 없어 보지 않은 구획선의 길이:')} ${this.say(solved.unseen)}`] : []),
      ...(site.bare ? [uiText(`형상이 없어 넣지 못한 방 ${n(site.bare)}개`)] : []),
      ...(this.files.length ? [`${uiText('함께 센 겹친 파일:')} ${this.files.join(' · ')}`] : []),
    ];
  }

  private cells(pen: Lettering, { h: high }: Room): Cell[] {
    const { site, solved, set } = this.found;
    const id = site.rooms[0]!.room.id;
    const t = DIM * pen.size;
    const most = Math.max(4, Math.floor(Math.min(high, 400 * t) / t / 1.75 - 8));
    const out: Cell[] = [];
    const more = (mark: string, i: number): string => (i ? `${mark} ${uiText('(이어서)')}` : mark);
    const put = (of: Partial<KindCell> & Pick<KindCell, 'mark'>): Cell => kindCell({ id, layer: 'IfcSpace', plate: (...at) => plaque(...at), count: '', rows: [], heads: [], lines: [], art: null, ...of }, pen);
    const table = (mark: string, count: string, heads: readonly string[], list: readonly (readonly string[])[]): void => {
      const rows = list.flatMap((words) => (words.at(-1) ? wrapped(words.at(-1)!, REMARK, pen.wide) : ['']).map((note, i) => [...words.slice(0, -1).map((w) => (i ? '' : w)), note]));
      for (let i = 0; i < rows.length; i += most) out.push(put({ mark: more(mark, i), count: i ? '' : count, heads, lines: rows.slice(i, i + most).map((words) => ({ words })) }));
    };
    const all = (n: number): string => uiText(`모두 ${fmtCount(n)}개`);
    table(uiText('구획의 뚫린 데'), all(this.lines.length), [uiText('번호'), uiText('층'), uiText('무엇'), uiText('부재'), uiText('적힌 등급'), uiText('구획 사이'), uiText('비고')], this.lines.map(({ no, b, floor }) => [fmtCount(no), floor?.name ?? '', this.kind(b), b.ids[0] ? this.name(b.ids[0]) : '', this.rated(b), this.between(b), this.why(b)]));
    table(uiText('방화구획'), all(solved.parts.length), [uiText('방화구획'), uiText('층'), uiText('방의 수'), uiText('넓이'), ...(set.area === undefined ? [] : [uiText('여유')]), uiText('구획선의 길이'), uiText('가장 낮은 벽의 등급'), uiText('구획의 뚫린 데'), uiText('방')], solved.parts.map((p, k) => {
      const { long, min, unread } = this.around(k);
      const floors = this.floorsOf(p);
      return [this.part(k), floors.length > 2 ? `${floors[0]} ~ ${floors.at(-1)}` : floors.join(', '), fmtCount(p.rooms.length), `${this.size(p.area)} m²`, ...(set.area === undefined ? [] : [`${this.size(set.area - p.area)} m²${p.area > set.area + 5e-3 ? ' !' : ''}`]), long ? this.say(long) : '-', [...(min === undefined ? [] : [this.minutes(min)]), ...(unread ? ['?'] : [])].join(' ') || '-', fmtCount(solved.breaches.filter((b) => solved.of[b.a] === k || solved.of[b.b] === k).length), p.rooms.map((i) => this.room(i)).join(', ')];
    }));
    if (solved.loose.length) table(uiText('닫히지 않은 등급 벽'), all(solved.loose.length), [uiText('부재'), uiText('층'), uiText('이어지는 길')], solved.loose.map((l) => [this.name(l.wall), this.floorOf(l)?.name ?? '', this.through(l)]));
    if (this.texts.length) table(uiText('등급의 글을 읽은 법'), '', [uiText('적힌 등급'), uiText('읽은 분'), uiText('부재의 수')], this.texts.map((x) => [x.text, x.min === undefined ? uiText('읽지 못함') : this.minutes(x.min), fmtCount(x.count)]));
    for (const f of this.floors()) out.push(put({ mark: f.floor?.name ?? uiText('층 없음'), count: all(f.breaches.length), heads: [uiText('방화구획'), uiText('이 층의 넓이')], lines: [...f.parts].map(([k, area]) => ({ words: [this.part(k), `${this.size(area)} m²`] })), art: this.art(f, pen, id) }));
    return out;
  }
  /** 층마다의 방들(위로 이어진 방은 위층에서도)과 뚫린 데 */
  private floors(): { floor: JoineryFloor | null; rooms: number[]; parts: Map<number, number>; breaches: FireLine[] }[] {
    const { site, solved } = this.found;
    const by = new Map<string, { floor: JoineryFloor | null; rooms: number[] }>();
    site.rooms.forEach(({ room }, i) => ((key) => (by.get(key) ?? by.set(key, { floor: room.floor, rooms: [] }).get(key)!).rooms.push(i))(room.floor?.key ?? ''));
    return [...by.values()].sort((a, b) => (a.floor?.z ?? 0) - (b.floor?.z ?? 0)).map(({ floor, rooms }) => {
      const parts = new Map<number, number>();
      for (const i of rooms) ((k) => parts.set(k, (parts.get(k) ?? 0) + site.rooms[i]!.area))(solved.of[i]!);
      const tall = floor ? site.rooms.flatMap((r, i) => (r.room.floor && r.room.floor.key !== floor.key && (r.room.floor.house ?? '') === (floor.house ?? '') && r.lo < floor.z - 0.5 && r.hi > floor.z + 1.2 ? [i] : [])) : [];
      return { floor, rooms: [...rooms, ...tall], parts: new Map([...parts].sort((a, b) => a[0] - b[0])), breaches: this.lines.filter((l) => (l.floor?.key ?? '') === (floor?.key ?? '')) };
    });
  }
  private art({ rooms, breaches, floor }: ReturnType<FireBoard['floors']>[number], pen: Lettering, id: ExpressId): KindCell['art'] {
    const { site, solved } = this.found;
    const t = DIM * pen.size;
    const at = floor?.z ?? site.rooms[rooms[0]!]!.lo;
    const [low, high] = [at + 0.3, at + 1.5];
    const walls = solved.prints.filter((p) => p.lo < high && p.hi > low);
    const own = rooms.map((i) => ({ i, patches: patchesOf(loopsIn(site.rooms[i]!.segs)) }));
    const [x0, y0, x1, y1] = own.map((r) => boxOf(site.rooms[r.i]!.segs)).reduce<Box>((m, b) => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    const pad = 3.4 * t;
    return {
      wide: x1 - x0 + 2 * pad,
      high: y1 - y0 + 2 * pad,
      below: 0,
      over: 0,
      draw: (sheet, x, base, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, base + pad - y0];
        const go = (p: readonly number[]): number[] => p.map((v, i) => v + (i % 2 ? dy : dx));
        for (const { i, patches } of own) (sheet.fills ??= []).push({ id, layer: 'IfcSpace', regions: patches.map((p) => p.loops.map(go)), mat: this.part(solved.of[i]!) });
        const cut: NonNullable<PlanCut['signs']>[number] = { id, layer: 'IfcWall', lines: [], texts: [] };
        const near = (b: Box): boolean => b[0] < x1 + 1 && b[2] > x0 - 1 && b[1] < y1 + 1 && b[3] > y0 - 1;
        for (const w of walls) if (near(boxOf(w.segs))) cut.lines.push(...loopsIn(w.segs).map((l): PlanLine => ({ points: go(l), closed: true })));
        const bold: NonNullable<PlanCut['signs']>[number] = { id, layer: 'IfcWall', lines: [], texts: [], bold: true };
        const here = new Set(rooms);
        // 가장 굵은 선도 벽의 두께에 묻히므로 세 줄을 붙여 긋는다
        for (const p of solved.pieces) if (p.is === 'line' && here.has(p.a) && here.has(p.b) && solved.of[p.a] !== solved.of[p.b]) for (const by of [-0.15 * t, 0, 0.15 * t]) bold.lines.push({ points: go([p.from[0] + p.n[0] * by, p.from[1] + p.n[1] * by, p.to[0] + p.n[0] * by, p.to[1] + p.n[1] * by]), closed: false });
        const taken: Box[] = [];
        // 구획의 이름: 그 층에서 가장 넓은 방부터 들어가는 데에
        for (const k of new Set(rooms.map((i) => solved.of[i]!))) {
          const text = this.part(k);
          const w = pen.wide(text) * t;
          for (const { i } of own.filter((r) => solved.of[r.i] === k).sort((a, b) => site.rooms[b.i]!.area - site.rooms[a.i]!.area)) {
            const loops = loopsIn(site.rooms[i]!.segs);
            const b = boxOf(loops[0]!);
            const spot = seat(loops, w + t, 2 * t, [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]);
            if (!spot) continue;
            cut.texts.push({ text, x: spot[0] + dx, y: spot[1] + dy, height: t, width: w });
            taken.push([spot[0] - w / 2 - 0.3 * t, spot[1] - 0.8 * t, spot[0] + w / 2 + 0.3 * t, spot[1] + 0.8 * t]);
            break;
          }
        }
        for (const { no, b } of breaches) {
          const text = fmtCount(no);
          const w = pen.wide(text) * t;
          const [half, tall] = [w / 2 + 0.6 * t, 0.85 * t];
          const o: P2 = [b.at[0], b.at[1]];
          const free = ([u, v]: P2): boolean => !taken.some((k) => k[0] < u + half && k[2] > u - half && k[1] < v + tall && k[3] > v - tall);
          let spot: P2 | undefined;
          for (let r = 2; r < 14 && !spot; r += 1.6) for (let a = 0; a < 12 && !spot; a++) ((p: P2) => free(p) && (spot = p))([o[0] + Math.cos((a * Math.PI) / 6 + 0.6) * r * t, o[1] + Math.sin((a * Math.PI) / 6 + 0.6) * r * t]);
          const [u, v] = spot ?? o;
          taken.push([u - half, v - tall, u + half, v + tall]);
          cut.lines.push(plaque(u + dx, v + dy, w, t), { points: go([...b.line[0], ...b.line[1]]), closed: false });
          cut.texts.push({ text, x: u + dx, y: v + dy, height: t, width: w });
          const long = Math.hypot(o[0] - u, o[1] - v);
          const edge = Math.min(half / (Math.abs(o[0] - u) || 1e-9), tall / (Math.abs(o[1] - v) || 1e-9));
          if (long > 0 && edge < 1) cut.lines.push({ points: go([u + (o[0] - u) * edge, v + (o[1] - v) * edge, ...o]), closed: false });
        }
        sheet.signs!.push(cut, ...(bold.lines.length ? [bold] : []));
      },
    };
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    return layCells(this.cells(pen, room), { id: this.found.site.rooms[0]!.room.id, layer: 'IfcSpace', notes: this.notes() }, this.k, pen, room);
  }
  /** CSV: 구획마다, 방마다, 뚫린 데마다, 닫히지 않은 벽마다 한 줄 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { site, solved } = this.found;
    const long = isFoot(this.k) ? 'ft' : this.unit.name;
    const len = (v: number | undefined): number | null => (v === undefined ? null : lengthNumber(v / this.k, this.k, Math.max(0, coordDecimals(this.k) - 1)));
    const plain = (f: JoineryFloor | null): string => (!f ? '' : f.house && f.name.startsWith(`${f.house} · `) ? f.name.slice(f.house.length + 3) : f.name);
    const area = (v: number): number => Number(v.toFixed(3));
    return [
      [u('구분'), u('건물'), u('층'), u('번호'), u('방화구획'), u('이웃한 구획'), u('방'), u('이웃한 방'), u('무엇'), u('부재'), u('적힌 등급'), u('읽은 분'), u('필요한 분'), `${u('폭')} (${long})`, `${u('높이')} (${long})`, `${u('넓이')} (m²)`, `${u('구획선의 길이')} (${long})`, u('비고')],
      ...solved.parts.map((p, k): (string | number | null)[] => ((r) => [u('방화구획'), '', this.floorsOf(p).join(', '), null, this.part(k), '', p.rooms.map((i) => this.room(i)).join(', '), '', '', '', '', r.min ?? null, null, null, null, area(p.area), len(r.long), r.unread ? u('등급의 글을 읽지 못함') : ''])(this.around(k))),
      ...site.rooms.map(({ room, area: v }, i): (string | number | null)[] => [u('방'), room.floor?.house ?? '', plain(room.floor), null, this.part(solved.of[i]!), '', this.room(i), '', '', '', '', null, null, null, null, area(v), null, '']),
      ...this.lines.map(({ no, b, floor }): (string | number | null)[] => [u('구획의 뚫린 데'), floor?.house ?? '', plain(floor), no, this.part(solved.of[b.a]!), this.part(solved.of[b.b]!), this.room(b.a), this.room(b.b), this.kind(b), b.ids[0] ? this.name(b.ids[0]) : '', b.rated?.text ?? '', b.rated?.min ?? null, b.need ?? null, len(b.size?.[0] ?? (b.kind === 'gap' || b.kind === 'open' ? b.gap : undefined)), len(b.size?.[1] ?? (b.kind === 'short' ? b.gap : undefined)), b.area === undefined ? null : area(b.area), null, this.why(b)]),
      ...solved.loose.map((l): (string | number | null)[] => ((f) => [u('닫히지 않은 등급 벽'), f?.house ?? '', plain(f), null, this.part(solved.of[l.a]!), '', this.room(l.a), this.room(l.b), '', this.name(l.wall), '', null, null, null, null, null, len(l.long), this.through(l)])(this.floorOf(l))),
    ];
  }
}
