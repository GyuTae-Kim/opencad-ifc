/**
 * 층 평면·단면 DXF의 방 글자(36차 — README 「아직 안 되는 것」 DXF의 글자, 순수 — DOM·GL 없음): 방(IfcSpace)의 번호·이름·면적을 방 안에 놓는다. DXF 쓰기는 dxf.ts.
 *
 * - 글: 번호(Name) · 이름(LongName) · 면적 한 줄씩(명세 「IfcSpace」 — 번호가 있으면 Name, 다 적은 이름은 LongName. 워커 plansymbols.ts가 읽는다).
 *   면적은 파일의 수량(NetFloorArea, 없으면 GrossFloorArea)이면 그 이름을 앞에 적고, 없으면 절단 높이에서 자른 윤곽의 넓이(구멍을 뺌, 유효 숫자 다섯 자리 — 장면 그물이 float32라 그 아래는 잡음)를 「자른 윤곽」으로 적는다 — 어느 쪽인지 도면에서 알 수 있게.
 * - 자리: 글자 상자가 방의 변에 걸리지 않고 들어가는 곳 가운데 방의 무게 중심에 가장 가까운 곳. 상자 높이의 가로 띠에서 변이 지나는 x 범위를 빼면 남는 틈이
 *   그대로 상자가 들어갈 자리라, 오목한 방·기둥 구멍이 난 방에서도 글자가 방 밖이나 구멍에 놓이지 않는다. 들어갈 곳이 없으면 글자를 줄인다.
 *   38차: 가장 작은 글자(4 mm)도 들어가지 않는 방, 섹션 박스가 스쳐 조금만 남긴 방(글자가 5 cm — 1:100 종이에서 0.5 mm — 보다 작아져야 하는 곳)은 글자를 빼고 그 수를 알린다.
 *   상자에 잘리지 않은 좁은 방(설비 샤프트)은 전처럼 줄여 넣는다.
 * - 단면(37차): 세로로 자른 방은 자른 윤곽 안에 번호·이름만 놓는다(면적은 바닥에서 본 넓이다). 섹션 박스면 상자 안에 남은 윤곽에 놓는다.
 * - 종이(75차 — sheet.ts가 축척에 맞춘 글자 pen을 준다): 읽을 수 있는 크기까지만 줄이고, 그래도 들어가지 않으면 면적을 빼고, 그다음은 번호(없으면 이름)만 적는다. 그것도 들어가지 않는 방은 수를 알린다.
 *   기둥처럼 방 안에서 잘린 것(solid)에는 얹지 않고, 문 열림 · 격자 축선 · 계단 화살표(loose)는 비켜 갈 자리가 있을 때 비켜 간다.
 * - 가구와 보(90차): 정한 자리의 글을 가구나 바닥의 선, 절단 높이 위의 파선(soft)이 지나면 같은 크기로 선이 지나지 않는 가장 가까운 자리로 옮긴다. 글이 가구의 윤곽 안에 온전히 들면 그대로 둔다.
 *   옮길 자리가 없으면 종이에서는 그 글의 자리를 비우고(over — sheet.ts), 선을 비울 수 없는 DXF에서는 0.64배까지 줄여 본다. DXF의 글도 잘린 것과 문 열림과 축선을 비킨다.
 *   선이 지나지 않던 글은 전과 같은 자리라 도면이 바이트까지 같다
 * - 겹친 파일(77차): 두 파일이 같은 방을 저마다 적었으면(건축의 방과 설비의 공간) 앞 파일의 것 하나만 적는다. 글이 겹쳐 읽을 수 없게 되기 때문이다. 자리가 겹치지 않는 방은 모두 적는다
 * - 글자 너비는 글꼴을 모르므로 넉넉히 잡는다(TrueType의 대문자 높이가 TEXT 높이 — 라틴 글자 0.85배, 한글·한자·가나 1.45배).
 */
import type { ExpressId, PlanSymbols } from '../contracts';
import { groupLoops, inLoop, loopArea, traceLoops } from './beyond';
import { fmtNum } from './format';
import { cutEdges, DRAWING_AXES, drawingSign, fileOf, joinSegments, joinTol, straddles, type CutElement, type CutOptions } from './plancut';
import { uiText } from './screen';
import { boxOf, Near, within } from './shelf';

/** 글자 높이(m — 1:100 종이에서 2 mm), 면적 줄의 비, 줄 사이(높이의 비) */
const HEIGHT = 0.2;
const SMALL = 0.7;
const GAP = 0.6;
/** 들어갈 곳이 없을 때 줄여 보는 걸음과 가장 작은 비 */
const SHRINK = 0.8;
const LEAST = 0.02;
/** 섹션 박스에 잘린 방에서 줄이기를 그치는 비(38차 — 마지막 걸음이 0.26, 글자 5 cm) */
const CUT_LEAST = 0.3;

/** 글 한 줄: 도면 좌표의 가운데 점, 글자 높이·어림한 너비(모형 길이 단위) */
export interface TextLine {
  text: string;
  x: number;
  y: number;
  height: number;
  width: number;
  /** 돌려 놓은 글의 각(도, 반시계 — 세로 치수는 90, 돌려 놓은 격자의 치수는 그 방향). 너비는 읽는 쪽으로 잰다 */
  turn?: number;
  /** DXF에서 왼쪽에 맞춘다(79차 — 여러 줄의 앞을 맞춘 글. 자리는 그대로 가운데다) */
  left?: true;
}

export interface RoomText {
  id: ExpressId;
  layer: string;
  lines: TextLine[];
  /** 옮길 자리가 없어 선이 지나는 글(90차): 종이에서는 그 자리의 선을 비운다 */
  over?: true;
}

/** 글자 높이 1에 견준 너비(어림) */
export const widthOf = (s: string): number => [...s].reduce((n, c) => n + (/[\u1100-\u11ff\u2e80-\u9fff\ua960-\ua97f\uac00-\ud7ff\uf900-\ufaff\uff00-\uff60]|[\ud800-\udbff]/.test(c) ? 1.45 : 0.85), 0);

/**
 * 도면의 글자와 표시의 크기(75차). size는 1:100 종이에 맞춘 크기에 곱할 배율, wide는 글자 높이 1에 견준 글의 너비, least는 자리가 좁을 때 줄여도 되는 가장 작은 비(종이에만 — 읽을 수 있는 크기까지).
 * DXF는 축척을 모르므로 PLAIN이고, 종이에는 고른 축척에서 글자가 종이의 mm로 같게 준다(sheet.ts)
 */
export interface Lettering {
  size: number;
  wide: (s: string) => number;
  least?: number;
  /** 표의 머리에 더 적을 말(132차) */
  told?: readonly string[];
}
export const PLAIN: Lettering = { size: 1, wide: widthOf };

/** 영역(바깥 고리, 구멍…)의 넓이와 무게 중심 */
function middle(region: readonly number[][]): [number, number] {
  let a = 0, x = 0, y = 0;
  const [ox, oy] = [region[0]![0]!, region[0]![1]!];
  region.forEach((p, k) => {
    // 바깥은 더하고 구멍은 뺀다(고리의 방향과 상관없이)
    const sign = Math.sign(loopArea(p)) * (k ? -1 : 1);
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const c = ((p[j]! - ox) * (p[i + 1]! - oy) - (p[i]! - ox) * (p[j + 1]! - oy)) * sign;
      a += c;
      x += (p[j]! + p[i]! - 2 * ox) * c;
      y += (p[j + 1]! + p[i + 1]! - 2 * oy) * c;
    }
  });
  return [ox + x / (3 * a), oy + y / (3 * a)];
}

/** 방의 글자가 비켜 갈 것(75차 — 도면 좌표): 속에 들어가지 않을 고리들과, 걸치지 않을 토막들(x0, y0, x1, y1 차례). soft는 글이 지날 때만 비키는 가구와 파선의 토막들(90차) */
export interface Around {
  solid: readonly (readonly number[])[];
  loose: readonly number[];
  soft?: readonly number[];
}
const NOTHING: Around = { solid: [], loose: [] };

/** 너비 w · 높이 h 상자가 영역 안에 들어가는 가운데 점 가운데 at에 가장 가까운 것. 없으면 null */
export function seat(region: readonly number[][], w: number, h: number, at: readonly [number, number], { solid, loose }: Around = NOTHING): [number, number] | null {
  const ys = region[0]!.filter((_, i) => i % 2);
  const y0 = Math.min(...ys), y1 = Math.max(...ys);
  const tries = [at[1]];
  for (let i = 0; i <= 32; i++) tries.push(y0 + h / 2 + ((y1 - y0 - h) * i) / 32);
  // 꼭짓점 높이에 상자의 위·아래 변을 붙인 자리(직각으로 꺾인 방의 끝까지 본다)
  const corners = new Set(region.flatMap((p) => p.filter((_, i) => i % 2)));
  if (corners.size <= 200) for (const y of corners) tries.push(y + h / 2, y - h / 2);
  let best: [number, number] | null = null;
  let near = Infinity;
  const slack = h * 1e-6;
  for (const y of tries) {
    const lo = y - h / 2, hi = y + h / 2;
    if (lo < y0 - slack || hi > y1 + slack) continue;
    // 띠를 지나는 변의 x 범위. 띠의 가운데에서 안인지는 짝홀로 본다
    const walls: [number, number][] = [];
    const cross: number[] = [];
    const pass = (ax: number, ay: number, bx: number, by: number, own?: number[]): void => {
      if (Math.max(ay, by) <= lo + slack || Math.min(ay, by) >= hi - slack) return;
      const xAt = (v: number): number => ax + ((bx - ax) * (Math.min(Math.max(v, Math.min(ay, by)), Math.max(ay, by)) - ay)) / (by - ay);
      const [u, v] = ay === by ? [ax, bx] : [xAt(lo), xAt(hi)];
      walls.push([Math.min(u, v), Math.max(u, v)]);
      if (own && ay > y !== by > y) own.push(xAt(y));
    };
    const loop = (p: readonly number[], own: number[]): void => {
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) pass(p[j]!, p[j + 1]!, p[i]!, p[i + 1]!, own);
    };
    for (const p of region) loop(p, cross);
    const blocks = solid.map((p) => {
      const own: number[] = [];
      loop(p, own);
      return own;
    });
    for (let i = 0; i + 3 < loose.length; i += 4) pass(loose[i]!, loose[i + 1]!, loose[i + 2]!, loose[i + 3]!);
    const odd = (l: readonly number[], x: number): boolean => l.filter((c) => c < x).length % 2 > 0;
    walls.sort((a, b) => a[0] - b[0]);
    let from = -Infinity;
    for (const [a, b] of walls) {
      const x = (from + a) / 2;
      if (a - from >= w && Number.isFinite(x) && odd(cross, x) && !blocks.some((l) => odd(l, x))) {
        const cx = Math.min(Math.max(at[0], from + w / 2), a - w / 2);
        const d = Math.hypot(cx - at[0], y - at[1]);
        if (d < near) {
          near = d;
          best = [cx, y];
        }
      }
      from = Math.max(from, b);
    }
    // 무게 중심에 그대로 들어가면 더 볼 것이 없다
    if (!near) break;
  }
  return best;
}

/** 고리 p를 사각형 [x0, y0, x1, y1] 안으로 자른다(변마다 차례로 — Sutherland–Hodgman) */
function clipLoop(p: number[], box: readonly number[]): number[] {
  for (let e = 0; e < 4; e++) {
    const a = e % 2, at = box[e]!, sign = e < 2 ? 1 : -1;
    const out: number[] = [];
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const u = (p[j + a]! - at) * sign, v = (p[i + a]! - at) * sign;
      if (u < 0 !== v < 0) {
        const t = u / (u - v);
        out.push(p[j]! + (p[i]! - p[j]!) * t, p[j + 1]! + (p[i + 1]! - p[j + 1]!) * t);
      }
      if (v >= 0) out.push(p[i]!, p[i + 1]!);
    }
    p = out;
  }
  return p;
}

/** 자른 방 하나: 글자를 놓을 영역(가장 넓은 것 — 도면 좌표)과 그 무게 중심, 적을 줄들(글과 높이의 비), 섹션 박스에 잘렸는지 */
export interface Room {
  id: ExpressId;
  layer: string;
  region: number[][];
  at: [number, number];
  rows: [string, number][];
  trimmed: boolean;
}

/** 방에 적을 것(워커의 답). unit은 그 방의 파일이 쓰는 넓이 단위(77차 — 파일이 여럿일 때만) */
export interface RoomSaid extends Pick<PlanSymbols, 'areaUnit'> {
  rooms?: (NonNullable<PlanSymbols['rooms']>[number] & { unit?: PlanSymbols['areaUnit'] })[];
}

/** 다른 앞 파일의 방과 자리가 겹치는 방을 뺀다: 한 방의 속(가운데에 가장 가까운 자리)이 다른 방에 들면 겹친 것이다. 겹친 파일이 없으면 그대로. 일의 양은 방의 수 × 겹친 파일의 방의 수 */
function lone(rooms: readonly Room[], small: number): Room[] {
  if (!rooms.some((r) => fileOf(r.id))) return [...rooms];
  const kept: { r: Room; at: [number, number] }[] = [];
  const holds = (r: Room, p: readonly [number, number]): boolean => r.region.reduce((on, loop) => on !== inLoop(loop, p[0], p[1]), false);
  for (const r of rooms) {
    const at = seat(r.region, small, small, r.at) ?? r.at;
    if (!kept.some((o) => fileOf(o.r.id) !== fileOf(r.id) && (holds(o.r, at) || holds(r, o.at)))) kept.push({ r, at });
  }
  return kept.map((o) => o.r);
}

/**
 * 방들(elements — 실만)을 절단 평면에서 한 번 자르고, 글자의 크기를 받아 글자를 놓는 함수를 돌려준다(75차 — 종이에는 축척마다 다시 놓는다). 그 평면에 걸치지 않는 방과 글이 없는 방은 뺀다.
 * list는 글을 놓을 방들(78차 — 방 안 치수가 그 윤곽을 본다). around: 종이에서 비켜 갈 것(축척과 상관없어 방마다 한 번만 고른다). tight: 글자가 들어갈 자리가 없어 뺀 방 수(38차), brief: 줄을 다 적지 못한 방 수(75차 — 종이에만)
 */
export function roomSurvey(elements: Iterable<CutElement>, cut: CutOptions, symbols: RoomSaid, around?: () => Around): ((pen?: Lettering) => { texts: RoomText[]; tight: number; brief: number }) & { list: readonly Room[] } {
  const k = cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1;
  const axis = cut.axis ?? 2;
  const [ua, va] = DRAWING_AXES[axis]!;
  const [ku, su, sv] = [k * drawingSign(cut), cut.shift[ua] ?? 0, cut.shift[va] ?? 0];
  // 섹션 박스: 상자의 사각형(장면 좌표)을 도면 좌표로
  const c4 = cut.clip;
  const xs = c4 ? [(c4[0] + su) / ku, (c4[2] + su) / ku].sort((a, b) => a - b) : null;
  const box = c4 && xs ? [xs[0]!, (c4[1] + sv) / k, xs[1]!, (c4[3] + sv) / k] : null;
  const said = new Map((symbols.rooms ?? []).map((r) => [r.id, r]));
  const all: Room[] = [];
  for (const el of elements) {
    const room = said.get(el.id);
    if (!room || !straddles(el.bbox, cut.z, axis)) continue;
    const regions: number[][][] = [];
    let trimmed = false;
    for (const m of el.meshes) {
      const seg: number[] = [];
      cutEdges(m, cut, seg);
      const tol = joinTol(seg) / k;
      for (let i = 0; i < seg.length; i++) seg[i] = i % 2 ? (seg[i]! + sv) / k : (seg[i]! + su) / ku;
      const loops = m.closed ? traceLoops(seg, tol) : joinSegments(seg, tol).filter((l) => l.closed).map((l) => l.points);
      const inside = box ? loops.map((l) => clipLoop(l, box)).filter((l) => l.length >= 6 && Math.abs(loopArea(l)) > tol * tol) : loops;
      trimmed ||= !!box && loops.some((l) => l.some((v, i) => (i % 2 ? v < box[1]! - tol || v > box[3]! + tol : v < box[0]! - tol || v > box[2]! + tol)));
      regions.push(...groupLoops(inside, m.closed === true));
    }
    const size = (r: readonly number[][]): number => r.reduce((a, p, i) => a + Math.abs(loopArea(p)) * (i ? -1 : 1), 0);
    const region = regions.sort((a, b) => size(b) - size(a))[0];
    if (!region) continue;
    const unit = room.unit ?? symbols.areaUnit ?? { symbol: 'm²', toSI: 1 };
    const total = (regions.reduce((a, r) => a + size(r), 0) * k * k) / unit.toSI;
    const area = room.area ? `${room.area.name} ${room.area.text}` : `${uiText('자른 윤곽')} ${fmtNum(Number(total.toPrecision(5)))} ${unit.symbol}`;
    const rows = [[room.number, 1], [room.name === room.number ? '' : room.name, 1], [axis === 2 ? area : '', SMALL]].filter(([t]) => t) as [string, number][];
    if (!rows.length) continue;
    all.push({ id: el.id, layer: el.layer, region, at: middle(region), rows, trimmed });
  }
  const list = lone(all, 0.01 / k);
  let owns: Around[] | undefined;
  /** 가구와 파선의 토막들(m) */
  let soft: Near | undefined;
  const lay = (pen: Lettering = PLAIN): { texts: RoomText[]; tight: number; brief: number } => {
    if (around && !owns) {
      const all = around();
      owns = nearest(list.map((r) => r.region[0]!), all);
      soft = new Near((all.soft ?? []).map((v) => v * k));
    }
    const texts: RoomText[] = [];
    let [tight, brief] = [0, 0];
    const unitH = (HEIGHT * pen.size) / k;
    list.forEach(({ id, layer, region, at, rows: all, trimmed }, n) => {
      const met = owns?.[n] ?? NOTHING;
      const own = pen.least ? met : NOTHING;
      // 종이: 면적을 빼고, 그다음은 첫 줄만
      const ways = pen.least ? [all, all.filter(([, s]) => s === 1), all.slice(0, 1)].filter((w, i, l) => w.length && (!i || w.length < l[i - 1]!.length)) : [all];
      const least = pen.least ?? (trimmed ? CUT_LEAST : LEAST);
      const tries = ways.flatMap((rows) => (own.loose.length ? [{ rows, own }, { rows, own: { ...own, loose: [] } }] : [{ rows, own }]));
      if (own.solid.length) tries.push({ rows: all, own: NOTHING });
      let c: [number, number] | null = null;
      for (const { rows, own: by } of tries) {
        const wide = Math.max(...rows.map(([t, s]) => pen.wide(t) * s)) * unitH;
        const tall = (rows.reduce((n, [, s]) => n + s, 0) + GAP * (rows.length - 1)) * unitH;
        let scale = 1;
        c = seat(region, wide * 1.1, tall * 1.1, at, by);
        while (!c && (pen.least ? scale * SHRINK >= least - 1e-9 : scale > least)) c = seat(region, wide * 1.1 * (scale *= SHRINK), tall * 1.1 * scale, at, by);
        if (!c) continue;
        const write = (c: Readonly<[number, number]>, scale: number): TextLine[] => {
          const lines: TextLine[] = [];
          let y = c[1] + (tall * scale) / 2;
          for (const [text, s] of rows) {
            const height = unitH * scale * s;
            lines.push({ text, x: c[0], y: y - height / 2, height, width: pen.wide(text) * height });
            y -= height + GAP * unitH * scale;
          }
          return lines;
        };
        let lines = write(c, scale);
        // 지나는 선이 있으면 그것까지 비키는 자리로. 없앨 수 있는 것이 많은 차례로 본다
        let crossed = crossings(lines, met, soft, k);
        const more = crossed ? soft!.in(boxOf(region[0]!.map((v) => v * k))).map((v) => v / k) : [];
        const clear: [left: number, loose: readonly number[]][] = [[0, [...met.loose, ...more]], pen.least ? [LOOSE, more] : [SOFT, met.loose], [SOFT | LOOSE, []]];
        search: for (const [left, loose] of crossed ? clear : []) {
          if (crossed <= left) continue;
          for (const less of pen.least ? [1] : [1, SHRINK, SHRINK ** 2]) {
            const to = seat(region, wide * 1.1 * scale * less, tall * 1.1 * scale * less, at, { solid: met.solid, loose });
            if (!to) continue;
            lines = write(to, scale * less);
            crossed = crossings(lines, met, soft, k);
            break search;
          }
        }
        texts.push({ id, layer, lines, ...(crossed && crossed < SOLID ? { over: true as const } : {}) });
        if (rows.length < all.length) brief++;
        break;
      }
      if (!c) tight++;
    });
    return { texts, tight, brief };
  };
  return Object.assign(lay, { list });
}

/** 글에 걸친 것(더한 값): 가구와 파선, 문 열림과 축선과 화살표, 잘린 것 */
const [SOFT, LOOSE, SOLID] = [1, 2, 4];
function crossings(lines: readonly TextLine[], { solid, loose }: Around, soft: Near | undefined, k: number): number {
  let n = 0;
  for (const [i, { x, y, width, height }] of lines.entries()) {
    // 줄과 줄 사이를 지나는 선도 글을 지나는 것이다: 이웃한 줄과의 가운데까지 본다
    const [over, under] = [lines[i - 1], lines[i + 1]];
    const box: [number, number, number, number] = [x - width / 2, under ? (y - height / 2 + under.y + under.height / 2) / 2 : y - height / 2, x + width / 2, over ? (y + height / 2 + over.y - over.height / 2) / 2 : y + height / 2];
    const hit = (segs: readonly number[]): boolean => {
      for (let i = 0; i + 3 < segs.length; i += 4) if (within(segs, i, box)) return true;
      return false;
    };
    if (soft && hit(soft.in(box.map((v) => v * k) as typeof box).map((v) => v / k))) n |= SOFT;
    if (hit(loose)) n |= LOOSE;
    if (solid.some((p) => inLoop(p, x, y) || hit(p.flatMap((_, i) => (i % 2 ? [] : [p[i]!, p[i + 1]!, p[(i + 2) % p.length]!, p[(i + 3) % p.length]!]))))) n |= SOLID;
  }
  return n;
}

/** 방마다 그 상자에 닿는 것만. 일의 양은 방의 수 × (고리와 토막의 수) */
function nearest(rooms: readonly (readonly number[])[], { solid, loose }: Around): Around[] {
  const box = (p: readonly number[]): number[] => p.reduce((b, v, i) => ((b[i % 2] = Math.min(b[i % 2]!, v)), (b[2 + (i % 2)] = Math.max(b[2 + (i % 2)]!, v)), b), [Infinity, Infinity, -Infinity, -Infinity]);
  const blocks = solid.map((p) => ({ p, b: box(p) }));
  return rooms.map((r) => {
    const [x0, y0, x1, y1] = box(r) as [number, number, number, number];
    const kept: number[] = [];
    for (let i = 0; i + 3 < loose.length; i += 4) {
      const [ax, ay, bx, by] = [loose[i]!, loose[i + 1]!, loose[i + 2]!, loose[i + 3]!];
      if (Math.min(ax, bx) < x1 && Math.max(ax, bx) > x0 && Math.min(ay, by) < y1 && Math.max(ay, by) > y0) kept.push(ax, ay, bx, by);
    }
    return { solid: blocks.filter(({ b }) => b[0]! < x1 && b[2]! > x0 && b[1]! < y1 && b[3]! > y0).map(({ p }) => p), loose: kept };
  });
}
