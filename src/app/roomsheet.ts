/**
 * 방 마감표(82차, 순수 — DOM 없음): 방마다 바닥 · 벽 · 천장의 넓이와 둘레, 문과 창의 번호, 파일에 적힌 마감을 한 줄에 적고 층마다의 합과 건물의 합을 낸다. 재는 것은 roomgauge.ts, 종이에 놓는 것은 sheet.ts, DXF는 dxf.ts, CSV는 csv.ts.
 *
 * - 값은 방 요소의 형상에서 잰 것이다. 파일에 적힌 수량(Qto_SpaceBaseQuantities)이 다르면 같은 칸의 밑에 「파일 …」로 함께 적고, 비고에 그 이름을 적는다. 바닥은 층 평면이 적는 것(NetFloorArea, 없으면 GrossFloorArea)과 견준다:
 *   그래서 평면의 넓이 글은 늘 이 표의 두 값 가운데 하나다. 수량이 없는 방의 평면은 절단 높이의 윤곽을 적으므로, 그것이 바닥과 다르면(기운 천장) 그 넓이를 비고에 적는다
 * - 결정(2026-12-25): 다르다고 보는 차이는 0.005 m²(길이는 1 mm)와 값의 0.2% 가운데 큰 것이다. 둘째 자리까지 적는 파일의 반올림을 다르다고 하지 않는다. 굽은 벽이 있는 방은 그물이 원호보다 작으므로 1.5%까지 본다
 * - 합은 적은 값(유효 숫자 다섯 자리)을 더한 것이라, 표의 수를 더한 것과 같다. 형상이 없는 방은 파일의 값만 적고 더하지 않는다. 문과 창은 양쪽 방에 모두 적으므로 더하지 않는다
 * - 방 요소가 없는 파일에서는 표를 만들지 않는다. 결정(2026-12-25): 벽으로 닫힌 빈칸을 방으로 세지 않는다. 번호와 이름이 없어 표의 줄을 도면의 방과 이을 수 없고, 샤프트나 겹벽의 사이와 가를 근거가 없고, 천장의 높이도 알 수 없다
 * - 종이에서는 축척이 없는 표다: 글자 2.5 mm, 넓으면 글 칸을 좁혀 꺾고, 그래도 넘치면 1.6 mm까지 줄인다. 줄이 넘치면 다음 장에 머리줄을 다시 적는다
 */
import type { ExpressId } from '../contracts';
import { coordDecimals } from './dxf';
import { isFoot, lengthNumber, sayer } from './footinch';
import { fmtCount, fmtNum } from './format';
import { inUnits, wrapped, type Room } from './joinerysheet';
import { DIM } from './chains';
import type { Paced, PlanCut } from './plancut';
import { OFF, type RoomGauge, type RoomIn } from './roomgauge';
import type { RoomsFound } from './roomjobs';
import type { Lettering } from './roomtext';
import { uiText } from './screen';

/** 줄의 갈래: 층의 이름, 방, 층의 합, 건물의 합, 모두 */
type Kind = 'head' | 'room' | 'floor' | 'house' | 'all';
type Key = 'number' | 'name' | 'floor' | 'around' | 'skirt' | 'height' | 'gross' | 'net' | 'ceiling' | 'doors' | 'windows' | 'coverFloor' | 'coverWall' | 'coverCeiling' | 'coverSkirt' | 'note';
interface Row {
  kind: Kind;
  /** 칸마다의 글들(위에서부터) */
  cells: Partial<Record<Key, string[]>>;
  room?: RoomIn;
}
/** 표에서 센 것 */
export interface RoomCounts {
  rooms: number;
  floors: number;
  /** 파일에 적힌 수량이 다른 방, 형상이 없는 방, 윤곽이 벽면과 다른 방(off), 그 가운데 벽 속으로 들어간 방 · 벽면에 못 미친 방과 저마다의 가장 큰 거리(m), 옆방과 트인 방, 곁에 벽이 없는 방, 굽은 벽이 있는 방 */
  differs: number;
  bare: number;
  off: number;
  into: { rooms: number; most: number };
  shy: { rooms: number; most: number };
  open: number;
  loose: number;
  bent: number;
  /** 마감이 하나라도 적혀 있는지 */
  covered: boolean;
}
const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const COVERS = [['coverFloor', 'floor'], ['coverWall', 'wall'], ['coverCeiling', 'ceiling'], ['coverSkirt', 'skirting']] as const;
/** 넓이의 칸들 */
const AREAS = ['floor', 'gross', 'net', 'ceiling'] as const;
const LENGTHS = ['around', 'skirt'] as const;
/** 꺾어도 되는 글 칸의 너비(글자 높이 1에 — 넓은 것부터)와 가운데에 맞추지 않는 칸 */
const WIDTHS: Partial<Record<Key, readonly [number, number]>> = { name: [16, 7], doors: [12, 6], windows: [12, 6], coverFloor: [16, 7], coverWall: [16, 7], coverCeiling: [16, 7], coverSkirt: [12, 7], note: [34, 14] };

/** 마감표 한 벌. files는 함께 센 겹친 파일들의 이름 */
export class RoomBoard {
  readonly counts: RoomCounts;
  private readonly rows: Row[] = [];
  private readonly keys: readonly Key[];
  private readonly k: number;
  private readonly say: (m: number) => string;
  private readonly raw: { room: RoomIn; gauge: RoomGauge | undefined; notes: string[] }[] = [];
  constructor(
    private readonly found: RoomsFound,
    private readonly unit: { name: string; toMetre: number },
    private readonly files: readonly string[] = [],
  ) {
    const k = (this.k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1);
    const say = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (m) => say([m / k])[0]!;
    const c: RoomCounts = (this.counts = { rooms: found.rooms.length, floors: 0, differs: 0, bare: 0, off: 0, into: { rooms: 0, most: 0 }, shy: { rooms: 0, most: 0 }, open: 0, loose: 0, bent: 0, covered: found.rooms.some((r) => Object.keys(r.fact.covers).length > 0) });
    const byFloor = new Map<string, RoomIn[]>();
    for (const r of found.rooms) ((key) => byFloor.get(key)?.push(r) ?? byFloor.set(key, [r]))(r.floor?.key ?? '');
    const floors = [...byFloor.values()].sort(([a], [b]) => Number(!a!.floor) - Number(!b!.floor) || natural.compare(a!.floor?.house ?? '', b!.floor?.house ?? '') || (a!.floor?.z ?? 0) - (b!.floor?.z ?? 0));
    c.floors = floors.filter(([r]) => r!.floor).length;
    const houses = new Set(floors.map(([r]) => r!.floor?.house ?? ''));
    let inHouse: Row[] = [];
    const every: Row[] = [];
    floors.forEach((list, i) => {
      const name = list[0]!.floor?.name ?? uiText('층 없음');
      this.rows.push({ kind: 'head', cells: { number: [name] } });
      const own = list.sort((a, b) => natural.compare(a.fact.number, b.fact.number) || natural.compare(a.fact.name, b.fact.name) || a.id - b.id).map((r) => this.row(r));
      for (const row of own) for (const l of [this.rows, inHouse, every]) l.push(row);
      this.rows.push(this.total('floor', `${name} ${uiText('합계')}`, own));
      const house = list[0]!.floor?.house ?? '';
      if (houses.size > 1 && (floors[i + 1]?.[0]!.floor?.house ?? null) !== house) {
        if (house) this.rows.push(this.total('house', `${house} ${uiText('합계')}`, inHouse));
        inHouse = [];
      }
    });
    if (floors.length > 1) this.rows.push(this.total('all', uiText('전체 합계'), every));
    const has = (key: Key): boolean => this.rows.some((r) => r.cells[key]?.length);
    this.keys = (['number', 'name', 'floor', 'around', 'skirt', 'height', 'gross', 'net', 'ceiling', 'doors', 'windows', 'coverFloor', 'coverWall', 'coverCeiling', 'coverSkirt', 'note'] as const).filter((key) => !/^(cover|note|doors|windows|name)/.test(key) || has(key));
  }
  /** 표의 오른쪽에 비워 둘 너비(글자 높이의 배 — 90차: 달라진 줄의 번호를 놓는다) */
  aside = 0;
  /** CSV에서 방의 줄마다의 방(90차) */
  get ids(): ExpressId[] {
    return this.rows.flatMap((r) => (r.room ? [r.room.id] : []));
  }
  /** 넓이의 글(평면의 넓이 글과 같은 자리까지) */
  private area(v: number): string {
    return fmtNum(Number((v / this.found.area.toSI).toPrecision(5)));
  }
  private row(room: RoomIn): Row {
    const { fact, id } = room;
    const g = this.found.gauges.get(id);
    const c = this.counts;
    const n = fmtCount;
    const notes: string[] = [];
    const cells: Row['cells'] = { number: [fact.number], name: fact.name && fact.name !== fact.number ? [fact.name] : [] };
    const differ: string[] = [];
    const share = g?.bent ? 0.015 : 0.002;
    /** 잰 값과 다른, 파일에 적힌 값들(하나라도 같으면 없다) */
    const told = (key: keyof typeof fact.said, v: number | undefined, least: number, text: (v: number) => string, span = 0): string[] => {
      const list = fact.said[key] ?? [];
      /** 이름이 다른 두 값(마감까지의 높이와 바닥판 사이의 높이)은 둘 다 적는다(100차) */
      const all = (): string[] => [...new Set(list.map((s) => `${uiText('파일')} ${text(s.value)}`))];
      if (v === undefined) return all();
      if (!list.length || list.some((s) => s.value >= v - Math.max(least, share * v) && s.value <= v + span + Math.max(least, share * v))) return [];
      differ.push(...list.map((s) => s.name));
      return all();
    };
    const area = (v: number): string => this.area(v);
    for (const key of AREAS) cells[key] = [...(g ? [area(g[key])] : []), ...told(key, g?.[key], 5e-3, area)];
    for (const key of LENGTHS) cells[key] = [...(g ? [this.say(g[key])] : []), ...told(key, g?.[key], 1e-3, this.say)];
    // 천장이 없는 형상(위가 트인 것)이면 높이를 말하지 않는다
    const [low, high] = g && g.high > 0 ? [this.say(g.low), this.say(g.high)] : ['', ''];
    cells.height = [...(high ? [low === high ? low : `${low} ~ ${high}`] : []), ...told('height', g && high ? g.low : undefined, 1e-3, this.say, g && high ? g.high - g.low : 0)];
    const marks = [...(g?.marks ?? [])].sort(([a], [b]) => this.order(a) - this.order(b));
    for (const [key, door] of [['doors', true], ['windows', false]] as const) {
      const list = marks.filter(([m]) => m.door === door);
      cells[key] = list.length ? [list.map(([m, q]) => (q > 1 ? `${m.mark} ×${n(q)}` : m.mark)).join(' · ')] : [];
    }
    for (const [key, part] of COVERS) cells[key] = fact.covers[part] ? [fact.covers[part]!] : [];
    if (!g) (c.bare++, notes.push(uiText('형상 없음: 파일에 적힌 값')));
    else {
      if (differ.length) (c.differs++, notes.push(uiText(`파일과 다름: ${differ.join(' · ')}`)));
      if (!fact.said.floor && g.contour !== undefined && area(g.contour) !== area(g.floor) && Math.abs(g.contour - g.floor) > 5e-3) notes.push(uiText(`평면의 넓이는 절단 높이의 윤곽 ${area(g.contour)}`));
      if (g.into || g.shy) c.off++;
      for (const k of ['into', 'shy'] as const) if (g[k]) c[k] = { rooms: c[k].rooms + 1, most: Math.max(c[k].most, g[k]) };
      if (g.into) notes.push(uiText(`방의 윤곽이 벽 속으로 ${this.say(g.into)}까지 들어감`));
      if (g.shy) notes.push(uiText(`방의 윤곽이 벽면에서 ${this.say(g.shy)}까지 떨어짐`));
      if (g.open > OFF) (c.open++, notes.push(uiText(`벽 없이 트인 변 ${this.say(g.open)}`)));
      if (g.glass > OFF) notes.push(uiText(`유리벽 ${area(g.glass)}도 벽에서 뺌`));
      if (g.short > OFF) notes.push(uiText(`천장에 닿지 않는 벽(길이 ${this.say(g.short)}): 그 높이까지만 셈`));
      if (g.passes) notes.push(uiText(`문 없는 통로 ${n(g.passes)}곳`));
      if (!g.walled) (c.loose++, notes.push(uiText('곁에 벽이 없어 옆면을 모두 셈')));
      if (g.bent) (c.bent++, notes.push(uiText('굽은 벽을 토막으로 나눠 조금 작게 잼')));
    }
    cells.note = notes.length ? [notes.join(' · ')] : [];
    this.raw.push({ room, gauge: g, notes });
    return { kind: 'room', cells, room };
  }
  private readonly places = new Map<unknown, number>();
  /** 창호표에서의 차례 */
  private order(kind: unknown): number {
    if (!this.places.size) this.found.survey.kinds.forEach((k, i) => this.places.set(k, i));
    return this.places.get(kind) ?? 0;
  }
  /** 합의 줄: 적은 넓이를 더한다. 길이는 잰 값을 더해 적는다 */
  private total(kind: Kind, name: string, rows: readonly Row[]): Row {
    const gauges = rows.flatMap((r) => this.found.gauges.get(r.room!.id) ?? []);
    const cells: Row['cells'] = { number: [name], name: [uiText(`방 ${fmtCount(rows.length)}개`)] };
    if (gauges.length) {
      for (const key of AREAS) cells[key] = [String(Number(gauges.reduce((s, g) => s + Number(this.area(g[key])), 0).toFixed(4)))];
      for (const key of LENGTHS) cells[key] = [isFoot(this.k) ? this.say(gauges.reduce((s, g) => s + g[key], 0)) : String(Number(gauges.reduce((s, g) => s + Number(this.say(g[key])), 0).toFixed(6)))];
    }
    return { kind, cells };
  }

  /** 칸의 이름 */
  private title(key: Key): string {
    const area = this.found.area.symbol;
    const long = isFoot(this.k) ? 'ft-in' : this.unit.name;
    const say = (name: string, unit = ''): string => `${uiText(name)}${unit && ` (${unit})`}`;
    switch (key) {
      case 'number': return say('번호');
      case 'name': return say('방 이름');
      case 'floor': return say('바닥 넓이', area);
      case 'around': return say('둘레', long);
      case 'skirt': return say('걸레받이 길이', long);
      case 'height': return say('천장 높이', long);
      case 'gross': return say('벽 넓이', area);
      case 'net': return say('문과 창을 뺀 벽', area);
      case 'ceiling': return say('천장 넓이', area);
      case 'doors': return say('문');
      case 'windows': return say('창');
      case 'coverFloor': return say('바닥 마감');
      case 'coverWall': return say('벽 마감');
      case 'coverCeiling': return say('천장 마감');
      case 'coverSkirt': return say('걸레받이');
      case 'note': return say('비고');
    }
  }
  /** 표의 머리에 적을 글들 */
  private notes(): string[] {
    const { rooms, off, bare, loose } = this.counts;
    const n = fmtCount;
    return [
      uiText('넓이: 방 요소(IfcSpace)의 형상에서 잰 값입니다. 바닥은 위에서 본 넓이이고, 벽과 천장은 기울었으면 그 면을 따라 잰 넓이입니다.'),
      ...(loose >= rooms - bare ? [] : [off ? uiText(`방의 윤곽: ${n(rooms - bare - off)}개는 벽면에서 끝나고 ${n(off)}개는 벽면과 다릅니다(비고). 넓이와 둘레는 그 윤곽의 것입니다.`) : uiText('방의 윤곽: 벽면에서 끝납니다.')]),
      uiText('벽 넓이: 벽과 기둥의 면이고, 옆방과 벽 없이 트인 데는 넣지 않았습니다. 문과 창 옆의 벽 두께도 넣지 않았습니다.'),
      uiText('걸레받이 길이: 둘레에서 바닥까지 내려온 문과 통로, 트인 데를 뺀 것입니다.'),
      ...(this.found.survey.kinds.length ? [uiText('문과 창: 창호표와 같은 번호입니다. 문은 양쪽 방에 모두 적으므로 더하지 않았습니다.')] : []),
      ...(this.files.length ? [`${uiText('함께 센 겹친 파일:')} ${this.files.join(' · ')}`] : []),
    ];
  }

  /** DXF 한 장의 너비(m): 글 칸을 넓게 둔 그대로 */
  width(pen: Lettering): number {
    return this.columns(pen, 1).reduce((n, w) => n + w, 0);
  }
  /** 칸의 너비들(m). loose는 글 칸을 넓게 두는 만큼(0 ~ 1) */
  private columns(pen: Lettering, loose: number): number[] {
    const t = DIM * pen.size;
    const pad = 1.2 * t;
    return this.keys.map((key) => {
      const most = ((w) => (w ? w[1] + (w[0] - w[1]) * loose : key === 'number' ? 12 : 9))(WIDTHS[key]);
      const wide = (text: string): number => Math.min(most, wrapped(text, most, pen.wide).reduce((m, s) => Math.max(m, pen.wide(s)), 0));
      // 층의 이름과 합의 이름은 옆 칸까지 쓴다
      const body = this.rows.filter((r) => r.kind === 'room' || (key !== 'number' && key !== 'name')).flatMap((r) => r.cells[key] ?? []);
      return [this.title(key), ...body].reduce((m, s) => Math.max(m, wide(s)), 0) * t + pad;
    });
  }

  /** 자리 room에 놓은 쪽들(파일의 길이 단위, 왼쪽 위가 원점). 칸이나 줄 하나가 들어가지 않으면 null */
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    let at = pen;
    let cols = this.columns(pen, 1);
    const wide = (): number => cols.reduce((n, w) => n + w, 0);
    const most = (): number => room.w - this.aside * DIM * at.size;
    for (const [size, loose] of [[1, 1], [1, 0.6], [1, 0.3], [1, 0], [0.8, 0.6], [0.8, 0], [0.64, 0.6], [0.64, 0]] as const) {
      if (size < (pen.least ?? 1)) return null;
      at = { ...pen, size: pen.size * size };
      cols = this.columns(at, loose);
      if (wide() <= most() + 1e-9) break;
    }
    if (wide() > most() + 1e-9) return null;
    const t = DIM * at.size;
    const step = 1.6 * t;
    const full = wide();
    const id = this.found.rooms[0]!.id;
    const pages: PlanCut[] = [];
    type Sign = NonNullable<PlanCut['signs']>[number];
    let sign: Sign;
    let y = 0;
    /** 마지막에 놓은 줄의 위 */
    let last = 0;
    const page = (): void => {
      sign = { id, layer: 'IfcSpace', lines: [], texts: [] };
      pages.push({ z: 0, axis: 1, at: 0, elements: [], bounds: null, signs: [sign], cells: [] });
      y = 0;
    };
    const text = (s: string, x: number, mid: number): void => void sign.texts.push({ text: s, x: x + (at.wide(s) * t) / 2, y: mid, height: t, width: at.wide(s) * t, left: true });
    const line = (...points: number[]): void => void sign.lines.push({ points, closed: false });
    const edges = cols.reduce((l, w) => [...l, l[l.length - 1]! + w], [0]);
    /** 줄 하나: 칸마다의 글들. head면 이름이 줄을 다 쓴다 */
    const put = (cells: readonly string[][], kind: Kind | 'title'): boolean => {
      const plain = kind === 'room' || kind === 'title';
      // 합의 이름은 방의 수까지 두 칸을 함께 쓴다
      const list = kind === 'head' ? [[cells[0]!.join(' ')]] : cells.map((c, i) => (plain || i > 1 ? c.flatMap((s) => wrapped(s, (cols[i]! - 1.2 * t) / t + 1e-9, at.wide)) : []));
      const named = kind !== 'head' && !plain ? wrapped(cells.slice(0, 2).flat().join(' · '), (edges[Math.min(2, cols.length)]! - 1.2 * t) / t, at.wide) : [];
      const high = list.reduce((m, c) => Math.max(m, c.length), Math.max(1, named.length)) * step + 0.4 * t;
      if (-y + high > room.h) return false;
      const from = y - 0.2 * t - step / 2;
      last = y;
      list.forEach((c, i) => c.forEach((s, j) => {
        const free = kind === 'head' ? 0 : (cols[i]! - at.wide(s) * t) / 2;
        // 글 칸은 왼쪽에, 수는 가운데에
        text(s, edges[i]! + (kind === 'title' || (i > 1 && !WIDTHS[this.keys[i]!]) ? free : 0.6 * t), from - j * step);
      }));
      named.forEach((s, j) => text(s, 0.6 * t, from - j * step));
      const to = y - high;
      const stops = kind === 'head' ? [0, full] : plain ? edges : [0, ...edges.slice(Math.min(2, cols.length))];
      for (const x of new Set(stops)) line(x, y, x, to);
      line(0, to, full, to);
      y = to;
      return true;
    };
    const top = (): boolean => (line(0, y, full, y), put(this.keys.map((key) => [this.title(key)]), 'title'));
    page();
    const notes = this.notes().flatMap((r) => wrapped(r, Math.max(full, Math.min(room.w, 60 * t)) / t, at.wide));
    notes.forEach((s, i) => text(s, 0, -(0.5 + 1.6 * i) * t));
    y = -(notes.length * 1.6 + 0.6) * t;
    if (!top()) return null;
    let floor: Row | null = null;
    for (const [i, row] of this.rows.entries()) {
      if (i % 64 === 63) yield;
      if (row.kind === 'head') floor = row;
      const cells = this.keys.map((key) => row.cells[key] ?? []);
      // 층의 이름만 쪽의 끝에 남지 않게 다음 줄까지 본다
      if ((row.kind === 'head' && -y + 5 * step > room.h) || !put(cells, row.kind)) {
        page();
        if (!top() || (row.kind === 'room' && floor && !put([[...(floor.cells.number ?? []), uiText('(이어서)')]], 'head')) || !put(cells, row.kind)) return null;
      }
      if (row.room) pages.at(-1)!.cells!.push({ key: String(row.room.id), box: [0, y, full, last] });
    }
    return pages.map((p) => inUnits(p, this.k));
  }

  /** CSV의 줄들: 머리, 방마다 한 줄, 층마다의 합과 건물의 합. 수는 단위를 뺀 수로 적는다 */
  csv(): (string | number | null)[][] {
    const { found, k } = this;
    const area = found.area.symbol;
    const long = isFoot(k) ? 'ft' : this.unit.name;
    const names = [...new Set(found.rooms.flatMap((r) => Object.values(r.fact.said).flatMap((l) => (l ?? []).map((s) => s.name))))].sort();
    const len = (v: number | undefined): number | null => (v === undefined ? null : lengthNumber(v / k, k, Math.max(0, coordDecimals(k) - 1)));
    const size = (v: number | undefined): number | null => (v === undefined ? null : Number(this.area(v)));
    const u = uiText;
    const head = [u('구분'), u('건물'), u('층'), u('번호'), u('방 이름'), `${u('바닥 넓이')} (${area})`, `${u('둘레')} (${long})`, `${u('걸레받이 길이')} (${long})`, `${u('천장 높이(낮은 데)')} (${long})`, `${u('천장 높이(높은 데)')} (${long})`, `${u('벽 넓이')} (${area})`, `${u('문과 창을 뺀 벽')} (${area})`, `${u('천장 넓이')} (${area})`, u('문의 수'), u('문'), u('창의 수'), u('창'), u('문 없는 통로'), `${u('벽 없이 트인 변')} (${long})`, u('바닥 마감'), u('벽 마감'), u('천장 마감'), u('걸레받이'), ...names.map((name) => `${u('파일')} ${name} (${/Area/.test(name) ? area : long})`), u('비고')];
    const out: (string | number | null)[][] = [head];
    const by = new Map(this.raw.map((r) => [r.room, r]));
    const plain = (name: string, house = ''): string => (house && name.startsWith(`${house} · `) ? name.slice(house.length + 3) : name);
    let last: RoomIn | undefined;
    for (const row of this.rows) {
      if (row.kind === 'head') continue;
      if (row.room) {
        last = row.room;
        const { gauge: g, notes, room } = by.get(row.room)!;
        const { fact, floor } = room;
        const marks = [...(g?.marks ?? [])].sort(([a], [b]) => this.order(a) - this.order(b));
        const [doors, windows] = [true, false].map((d) => marks.filter(([m]) => m.door === d)) as [typeof marks, typeof marks];
        const count = (l: typeof marks): number => l.reduce((n, [, q]) => n + q, 0);
        const said = new Map(Object.values(fact.said).flatMap((l) => (l ?? []).map((s) => [s.name, s.value] as const)));
        const tall = g && g.high > 0 ? g : undefined;
        out.push([u('방'), floor?.house ?? '', floor ? plain(floor.name, floor.house) : u('층 없음'), fact.number, fact.name, size(g?.floor), len(g?.around), len(g?.skirt), len(tall?.low), len(tall?.high), size(g?.gross), size(g?.net), size(g?.ceiling), g ? count(doors) : null, doors.map(([m, q]) => (q > 1 ? `${m.mark} ×${q}` : m.mark)).join(' · '), g ? count(windows) : null, windows.map(([m, q]) => (q > 1 ? `${m.mark} ×${q}` : m.mark)).join(' · '), g ? g.passes : null, len(g?.open), ...COVERS.map(([, part]) => fact.covers[part] ?? ''), ...names.map((name) => (/Area/.test(name) ? size(said.get(name)) : len(said.get(name)))), notes.join(' · ')]);
        continue;
      }
      const own = this.raw.filter(({ room }) => row.kind === 'all' || (row.kind === 'house' ? (room.floor?.house ?? '') === (last?.floor?.house ?? '') : (room.floor?.key ?? '') === (last?.floor?.key ?? ''))).flatMap((r) => r.gauge ?? []);
      const sum = (key: 'floor' | 'around' | 'skirt' | 'gross' | 'net' | 'ceiling' | 'open', to: (v: number) => number | null): number => Number(own.reduce((n, g) => n + to(g[key])!, 0).toFixed(6));
      const floor = row.kind === 'floor' ? last?.floor : undefined;
      out.push([u(row.kind === 'floor' ? '층 합계' : row.kind === 'house' ? '건물 합계' : '전체 합계'), row.kind === 'all' ? '' : (last?.floor?.house ?? ''), row.kind === 'floor' ? (floor ? plain(floor.name, floor.house) : u('층 없음')) : '', '', '', sum('floor', size), sum('around', len), sum('skirt', len), null, null, sum('gross', size), sum('net', size), sum('ceiling', size), null, '', null, '', null, sum('open', len), '', '', '', '', ...names.map(() => null), '']);
    }
    return out;
  }
}
