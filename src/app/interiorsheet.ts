/**
 * 전개도를 종이에 놓는다(89차, 순수 — DOM 없음): 그림마다 한 칸씩, 폭과 높이와 문 · 창의 자리를 적는다. 그림을 내는 것은 interior.ts, 쪽에 나눠 담는 것은 창호표와 같다(joinerysheet.ts layCells), DXF는 dxf.ts.
 *
 * - 아래: 벽의 끝 · 깊이가 바뀌는 자리 · 문과 창과 통로의 두 옆 사이와, 전체의 폭. 오른쪽: 바닥 · 바닥의 단 · 천장판 · 천장의 높이 사이와 전체. 위: 천장이나 바닥이 꺾이는 자리(있을 때만).
 *   왼쪽: 개구부의 밑과 위. 밑과 위가 같은 것끼리 한 줄이고, 줄의 위에 그 번호를 적는다. 천장이 평평하면 천장까지 이어 적는다
 * - 이어진 치수를 더하면 적힌 전체다(footinch.ts sayer — 86 · 87차의 규칙)
 * - 번호는 창호표의 것이고, 벽의 번호는 벽 종류표의 것이다. 마감은 방에 적힌 것(마감표와 같다)이다
 * - 결정(2026-12-25): 맞춤은 한 장에 다 들어가는 가장 큰 축척(1:20 ~ 1:50)이고, 아니면 1:50으로 여러 장이다
 */
import { chainsOf, DIM, type Chains, type View } from './chains';
import { coordDecimals } from './dxf';
import { isRough, sayer, type Say } from './footinch';
import type { InteriorsFound } from './interiorjobs';
import type { RoomViews, WallView } from './interior';
import { drop } from './interiormarks';
import { layCells, plate, widthFor, wrapped, type Cell, type Room } from './joinerysheet';
import { toEnd, type Paced, type PlanCut, type PlanLine } from './plancut';
import type { Lettering, TextLine } from './roomtext';
import { uiText } from './screen';
import { within } from './shelf';

type P2 = [number, number];
type Sign = NonNullable<PlanCut['signs']>[number];
/** 번호를 놓아 볼 자리(개구부의 가운데에서 남는 폭과 높이의 비) */
const SPOTS = [0, 0.4, -0.4, 0.8, -0.8].flatMap((q) => [0, 0.4, -0.4, 0.8, -0.8].map((p): P2 => [p, q])).sort((a, b) => Math.hypot(...a) - Math.hypot(...b));

/** 그린 것의 수 */
export interface InteriorCounts {
  rooms: number;
  views: number;
  /** 그리지 않은 좁은 벽, 벽이 없는 변, 둥근 벽을 편 그림, 가장 가까운 값을 적은 치수 */
  narrow: number;
  open: number;
  bent: number;
  rough: number;
}
const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
/** 방들을 층마다 낮은 데부터, 번호의 차례로 */
export function ordered(rooms: readonly RoomViews[]): RoomViews[] {
  const key = ({ room: { fact, floor, id } }: RoomViews) => ({ fact, floor, id });
  return [...rooms].sort((x, y) => ((a, b) => Number(!a.floor) - Number(!b.floor) || natural.compare(a.floor?.house ?? '', b.floor?.house ?? '') || (a.floor?.z ?? 0) - (b.floor?.z ?? 0) || natural.compare(a.fact.number, b.fact.number) || natural.compare(a.fact.name, b.fact.name) || a.id - b.id)(key(x), key(y)));
}
/** 방의 이름: 번호와 이름. 둘 다 없으면 파일의 번호 */
export const roomName = ({ room: { fact, id } }: RoomViews): string => [fact.number, ...(fact.name && fact.name !== fact.number ? [fact.name] : [])].filter(Boolean).join(' ') || `#${id}`;

/** 그림 한 칸의 열쇠(90차) */
export const viewKey = ({ room }: RoomViews, { letter }: WallView): string => `${room.id} ${letter}`;

/** 그림 한 칸의 치수 줄들 */
interface Rows {
  below: Chains;
  /** 왼쪽의 줄이 이미 전체의 높이를 말하고 더 말할 것이 없으면 없다 */
  right: Chains | null;
  above: Chains | null;
  /** 개구부의 줄들: 줄의 바깥 면과 폭, 위에 적을 번호들 */
  left: { chain: Chains; foot: number; wide: number; names: string[] }[];
  far: number;
}

export class InteriorBoard {
  private readonly rooms: readonly RoomViews[];
  private readonly say: Say;
  private readonly k: number;
  /** files는 함께 그린 겹친 파일들의 이름 */
  constructor(
    private readonly found: InteriorsFound,
    private readonly unit: { name: string; toMetre: number },
    private readonly files: readonly string[] = [],
    rooms: readonly RoomViews[] = ordered(found.rooms),
  ) {
    this.rooms = rooms.filter((r) => r.views.length);
    const k = (this.k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1);
    const words = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (row, total) => words(row.map((v) => v / k), total === undefined ? total : total / k);
  }
  get counts(): InteriorCounts {
    const views = this.rooms.flatMap((r) => r.views);
    const sum = (key: 'narrow' | 'open'): number => this.rooms.reduce((n, r) => n + r[key], 0);
    return {
      rooms: this.rooms.length,
      views: views.length,
      narrow: sum('narrow'),
      open: sum('open'),
      bent: views.filter((v) => v.bent).length,
      rough: views.reduce((n, v) => n + [this.across(v), v.heights].flatMap((l) => this.values(l)).filter((t) => isRough(t)).length, 0),
    };
  }
  /** 벽을 따라 적을 자리들 */
  private across({ w, breaks, holes }: WallView): number[] {
    return merged([0, w, ...breaks, ...holes.flatMap((h) => [h.box[0], h.box[2]])]);
  }
  private values(at: readonly number[]): string[] {
    return this.say(at.slice(1).map((v, i) => v - at[i]!), at[at.length - 1]! - at[0]!).slice(0, at.length > 2 ? at.length : 1);
  }
  private rowsOf(v: WallView, pen: Lettering): Rows {
    const t = DIM * pen.size;
    const chain = (n: P2, at: readonly number[]): Chains => chainsOf(viewOf(n), at.map((x) => ({ t: x, w: 0 })), this.say, pen);
    // 밑과 위가 같은 개구부끼리
    const by = new Map<string, { at: number[]; names: string[] }>();
    for (const { box: [, z0, , z1], kind, open, glass } of v.holes) {
      // 벽이 천장에 못 미치면 그 벽의 높이만
      if (open ? z0 < 1e-3 : glass && z0 < 1e-3 && z1 > v.h - 1e-3) continue;
      const at = merged([0, z0, ...(open ? [] : [z1]), ...(v.flat ? [v.h] : [])]);
      const key = at.map((x) => Math.round(x * 1e3)).join();
      const one = by.get(key) ?? { at, names: [] };
      by.set(key, one);
      const name = kind?.mark ?? uiText(open ? '낮은 벽' : glass ? '유리벽' : '개구부');
      if (!one.names.includes(name)) one.names.push(name);
    }
    let foot = 0;
    const left = [...by.values()].filter((x) => x.at.length > 1).sort((a, b) => a.at[1]! - b.at[1]! || a.at.length - b.at.length).map(({ at, names }) => {
      const row = chain([-1, 0], at);
      const wide = Math.max(row.depth, names.reduce((m, s) => Math.max(m, pen.wide(s) * t), 0) + 0.8 * t);
      const own = { chain: row, foot, wide, names };
      foot += wide;
      return own;
    });
    return { below: chain([0, -1], this.across(v)), right: v.heights.length < 3 && v.flat && left.length ? null : chain([1, 0], v.heights.length > 1 ? v.heights : [0, v.h]), above: v.bends.length ? chain([0, 1], merged([0, v.w, ...v.bends])) : null, left, far: foot };
  }
  /** 칸 아래에 적을 것: 벽의 번호와 마감, 편 그림인지 */
  private notes({ room }: RoomViews, v: WallView): string[] {
    const marks = [...new Set(v.walls.flatMap((id) => this.found.wallOf?.get(id)?.mark ?? []))].sort(natural.compare);
    const finish = room.fact.covers.wall;
    return [
      ...(marks.length ? [uiText(`벽 번호 ${marks.join(' · ')}`)] : []),
      ...(finish ? [uiText(`벽 마감 ${finish}`)] : []),
      ...(v.bent ? [uiText('둥근 벽을 펴서 그림')] : []),
    ];
  }
  private *cells(pen: Lettering): Paced<Cell[]> {
    const t = DIM * pen.size;
    const pad = 0.6 * t;
    const all = this.rooms.flatMap((r) => r.views.map((v) => ({ r, v, rows: this.rowsOf(v, pen), told: this.notes(r, v) })));
    const wide = ({ v, rows: { below, right, above, far } }: (typeof all)[number]): [number, number] => [Math.min(-far, below.lo, above?.lo ?? 0), Math.max(v.w + (right?.depth ?? 0), below.hi, above?.hi ?? 0)];
    const most = all.map((c) => Math.max(((b) => b[1] - b[0])(wide(c)) + 2 * pad, 18 * t));
    // 머리의 높이는 모든 칸이 같다
    const heads = all.map(({ r }, i) => wrapped(`${roomName(r)}${r.room.floor ? ` · ${r.room.floor.name}` : ''}`, (most[i]! - 2 * pad - 3.2 * t) / t, pen.wide));
    const head = Math.max(1, heads.reduce((m, l) => Math.max(m, l.length), 0)) * 1.6 * t + 1.2 * t;
    const out: Cell[] = [];
    for (const [i, { r, v, rows, told }] of all.entries()) {
      yield;
      const { below, right, above, left } = rows;
      const [x0, x1] = wide(all[i]!);
      const lines = told.flatMap((s) => wrapped(s, (most[i]! - 2 * pad) / t, pen.wide));
      /** 떼어 적은 값이 줄의 위로 나갔으면 번호는 그 위에 */
      const over = (c: Chains): number => Math.max(v.h, c.hi);
      const [low, high] = left.reduce(([a, b], l): P2 => [Math.min(a, l.chain.lo), Math.max(b, over(l.chain) + (l.names.length * 1.5 + 0.6) * t)], [Math.min(-below.depth, right?.lo ?? 0), Math.max(v.h + (above?.depth ?? 0), right?.hi ?? 0)] as P2);
      out.push({
        w: most[i]!,
        head,
        tall: high - low + 2 * pad,
        drop: -low + pad,
        foot: lines.length ? lines.length * 1.6 * t + pad : 0,
        key: viewKey(r, v),
        at: (most[i]! - x1 + x0) / 2 - x0,
        marked: false,
        put: (sheet, x, top, base, floor, lowest) => {
          const { id } = r.room;
          const sign: Sign = { id, layer: 'IfcSpace', lines: [], texts: [] };
          const text = (s: string, at: number, y: number): void => void sign.texts.push({ text: s, x: at + (pen.wide(s) * t) / 2, y, height: t, width: pen.wide(s) * t, left: true });
          sign.lines.push({ points: [x, lowest, x + most[i]!, lowest, x + most[i]!, top, x, top], closed: true });
          const cut = top - head;
          sign.lines.push({ points: [x, cut, x + most[i]!, cut], closed: false });
          if (lines.length) sign.lines.push({ points: [x, floor, x + most[i]!, floor], closed: false });
          const [lx, ly] = [x + pad + 1.2 * t, (top + cut) / 2 - 0.2 * t];
          sign.lines.push(drop(lx, ly, pen.wide(v.letter) * t, t, [0, 1]));
          sign.texts.push({ text: v.letter, x: lx, y: ly, height: t, width: pen.wide(v.letter) * t });
          heads[i]!.forEach((s, n) => text(s, x + pad + 3 * t, top - 0.6 * t - (0.8 + 1.6 * n) * t));
          lines.forEach((s, n) => text(s, x + pad, floor - pad / 2 - (0.8 + 1.6 * n) * t));
          sheet.signs!.push(sign);
          // 그림
          const dx = x + (most[i]! - x1 + x0) / 2 - x0;
          const go = (l: PlanLine): PlanLine => ({ ...l, points: l.points.map((p, n) => p + (n % 2 ? base : dx)) });
          sheet.facade = true;
          sheet.elements.push({ id, layer: 'IfcWall', lines: v.outline.map(go) });
          (sheet.beyond ??= []).push(...v.lines.map((e) => ({ ...e, lines: e.lines.map(go) })));
          const dims: Sign = { id, layer: 'IfcSpace', lines: [], texts: [] };
          const draw = (c: Chains, foot: number, by: P2): void =>
            c.draw(foot, false, (...p) => void dims.lines.push(go({ points: p.flatMap(([a, b]) => [a + by[0], b + by[1]]), closed: false })), (l: TextLine) => void dims.texts.push({ ...l, x: l.x + by[0] + dx, y: l.y + by[1] + base }));
          draw(below, 0, [0, 0]);
          if (right) draw(right, 0, [v.w, 0]);
          if (above) draw(above, 0, [0, v.h]);
          for (const { chain, foot, wide: own, names } of left) {
            draw(chain, foot, [0, 0]);
            names.forEach((s, n) => dims.texts.push({ text: s, x: dx - foot - own / 2, y: base + over(chain) + (1.1 + 1.5 * (names.length - 1 - n)) * t, height: t, width: pen.wide(s) * t }));
          }
          sheet.tags!.push(dims);
          sheet.signs!.push(...this.marks(v, pen).map((e) => ({ ...e, lines: e.lines.map(go), texts: e.texts.map((l) => ({ ...l, x: l.x + dx, y: l.y + base })) })));
        },
      });
    }
    return out;
  }
  /** 문과 창의 번호: 제 속의, 다른 선에 닿지 않는 데(없으면 가운데) */
  private marks(v: WallView, pen: Lettering): Sign[] {
    const segs = v.lines.flatMap((e) => e.lines).flatMap(({ points: p, closed }) => Array.from({ length: p.length / 2 - (closed ? 0 : 1) }, (_, i) => [p[i * 2]!, p[i * 2 + 1]!, p[(i * 2 + 2) % p.length]!, p[(i * 2 + 3) % p.length]!]).flat());
    const touch = (box: [number, number, number, number]): number => {
      let n = 0;
      for (let i = 0; i + 3 < segs.length; i += 4) if (within(segs, i, box)) n++;
      return n;
    };
    return v.holes.flatMap(({ box: [a, b, c, d], id, kind, open }): Sign[] => {
      const mark = kind?.mark ?? (open ? uiText('벽 없음') : '');
      if (!mark) return [];
      let best: { x: number; y: number; size: number; cost: number } | null = null;
      for (let size = DIM * pen.size; size >= DIM * pen.size * Math.max(0.64, pen.least ?? 0.64) - 1e-9 && !(best && best.cost === 0); size *= 0.8) {
        const [hw, hh] = [(pen.wide(mark) * size) / 2 + size * 0.8, size];
        const [w, h] = [(c - a) / 2 - hw, (d - b) / 2 - hh];
        if (w < 0 || h < 0) continue;
        for (const [p, q] of SPOTS) {
          const [x, y] = [(a + c) / 2 + p * w, (b + d) / 2 + q * h];
          const cost = touch([x - hw, y - hh, x + hw, y + hh]);
          if (!best || cost < best.cost) best = { x, y, size, cost };
          if (!cost) break;
        }
      }
      // 번호보다 작은 창은 바로 위에
      const { x, y, size } = best ?? ((s) => ({ x: (a + c) / 2, y: d + s * 1.3, size: s }))(DIM * pen.size * 0.8);
      const wide = pen.wide(mark) * size;
      return [{ id: id ?? 0, layer: kind ? (kind.door ? 'IfcDoor' : 'IfcWindow') : 'IfcOpeningElement', lines: kind ? [plate(x, y, wide, size)] : [], texts: [{ text: mark, x, y, height: size, width: wide }] }];
    });
  }
  private heads(): string[] {
    return [
      uiText('방 안에서 벽을 마주 보고 그린 그림입니다. 글자는 층 평면의 표시와 같고, 위쪽 벽이 A이고 시계 방향입니다.'),
      uiText('폭은 벽면 사이이고, 높이는 그 벽에서 가장 낮은 바닥부터입니다. 깊이가 다른 벽은 세로선으로 나눕니다. 방 가운데에 선 것은 그리지 않습니다.'),
      ...(this.found.survey.of.size ? [uiText('여섯모 번호: 창호표와 같습니다.')] : []),
      ...(this.found.wallOf ? [uiText('벽 번호: 벽 종류표와 같습니다.')] : []),
      ...(this.files.length ? [`${uiText('함께 그린 겹친 파일:')} ${this.files.join(' · ')}`] : []),
    ];
  }
  width(pen: Lettering): number {
    return widthFor(toEnd(this.cells(pen)), pen);
  }
  /** 자리 room에 놓은 쪽들. 칸 하나가 들어가지 않으면 null */
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    const cells = yield* this.cells(pen);
    return layCells(cells, cells.length ? { id: this.rooms[0]!.room.id, layer: 'IfcSpace', notes: this.heads() } : null, this.unit.toMetre, pen, room);
  }
  /** 그림마다 한 줄 */
  csv(): (string | number | null)[][] {
    const num = (v: number): number => Number((v / this.k).toFixed(Math.max(0, coordDecimals(this.k) - 1)));
    const u = this.unit.name;
    return [
      [uiText('층'), uiText('방 번호'), uiText('방 이름'), uiText('전개도'), `${uiText('폭')} (${u})`, `${uiText('가장 높은 높이')} (${u})`, uiText('문'), uiText('창'), uiText('벽 번호'), uiText('벽 마감')],
      ...this.rooms.flatMap(({ room, views }) => views.map((v) => {
        const of = (door: boolean): string => v.holes.flatMap((h) => (h.kind?.door === door ? [h.kind.mark] : [])).join(' · ');
        return [room.floor?.name ?? '', room.fact.number, room.fact.name, v.letter, num(v.w), num(v.h), of(true), of(false), [...new Set(v.walls.flatMap((id) => this.found.wallOf?.get(id)?.mark ?? []))].join(' · '), room.fact.covers.wall ?? ''];
      })),
    ];
  }
}
const viewOf = (n: P2): View => ({ n, u: n[0] ? [0, 1] : [1, 0] });
/** 1 mm 안에서 같은 자리는 하나로 */
const merged = (l: readonly number[]): number[] => [...l].sort((a, b) => a - b).filter((v, i, all) => !i || v - all[i - 1]! > 1e-3);
