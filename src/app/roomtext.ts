/**
 * DXF의 글자: 층 평면·단면의 방 글자와 층 평면의 격자 축 이름(37차 — 맨 아래 gridAxes).
 * 방 글자(36차 — README 「아직 안 되는 것」 DXF의 글자, 순수 — DOM·GL 없음): 방(IfcSpace)의 번호·이름·면적을 방 안에 놓는다. DXF 쓰기는 dxf.ts.
 *
 * - 글: 번호(Name) · 이름(LongName) · 면적 한 줄씩(명세 「IfcSpace」 — 번호가 있으면 Name, 다 적은 이름은 LongName. 워커 plansymbols.ts가 읽는다).
 *   면적은 파일의 수량(NetFloorArea, 없으면 GrossFloorArea)이면 그 이름을 앞에 적고, 없으면 절단 높이에서 자른 윤곽의 넓이(구멍을 뺌, 유효 숫자 다섯 자리 — 장면 그물이 float32라 그 아래는 잡음)를 「자른 윤곽」으로 적는다 — 어느 쪽인지 도면에서 알 수 있게.
 * - 자리: 글자 상자가 방의 변에 걸리지 않고 들어가는 곳 가운데 방의 무게 중심에 가장 가까운 곳. 상자 높이의 가로 띠에서 변이 지나는 x 범위를 빼면 남는 틈이
 *   그대로 상자가 들어갈 자리라, 오목한 방·기둥 구멍이 난 방에서도 글자가 방 밖이나 구멍에 놓이지 않는다. 들어갈 곳이 없으면 글자를 줄인다.
 * - 단면(37차): 세로로 자른 방은 자른 윤곽 안에 번호·이름만 놓는다(면적은 바닥에서 본 넓이다). 섹션 박스면 상자 안에 남은 윤곽에 놓는다.
 * - 글자 너비는 글꼴을 모르므로 넉넉히 잡는다(TrueType의 대문자 높이가 TEXT 높이 — 라틴 글자 0.85배, 한글·한자·가나 1.45배).
 */
import type { ExpressId, GridLines, PlanSymbols } from '../contracts';
import { groupLoops, loopArea, traceLoops } from './beyond';
import { fmtNum } from './format';
import { cutMesh, DRAWING_AXES, drawingSign, joinSegments, joinTol, straddles, type CutElement, type CutOptions, type PlanLine } from './plancut';
import { uiText } from './screen';

/** 글자 높이(m — 1:100 종이에서 2 mm), 면적 줄의 비, 줄 사이(높이의 비) */
const HEIGHT = 0.2;
const SMALL = 0.7;
const GAP = 0.6;
/** 들어갈 곳이 없을 때 줄여 보는 걸음과 가장 작은 비 */
const SHRINK = 0.8;
const LEAST = 0.02;

/** 글 한 줄: 도면 좌표의 가운데 점, 글자 높이·어림한 너비(모형 길이 단위) */
export interface TextLine {
  text: string;
  x: number;
  y: number;
  height: number;
  width: number;
}

export interface RoomText {
  id: ExpressId;
  layer: string;
  lines: TextLine[];
}

/** 글자 높이 1에 견준 너비(어림) */
const widthOf = (s: string): number => [...s].reduce((n, c) => n + (/[\u1100-\u11ff\u2e80-\u9fff\ua960-\ua97f\uac00-\ud7ff\uf900-\ufaff\uff00-\uff60]|[\ud800-\udbff]/.test(c) ? 1.45 : 0.85), 0);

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

/** 너비 w · 높이 h 상자가 영역 안에 들어가는 가운데 점 가운데 at에 가장 가까운 것. 없으면 null */
export function seat(region: readonly number[][], w: number, h: number, at: readonly [number, number]): [number, number] | null {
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
    for (const p of region)
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        const ax = p[j]!, ay = p[j + 1]!, bx = p[i]!, by = p[i + 1]!;
        if (Math.max(ay, by) <= lo + slack || Math.min(ay, by) >= hi - slack) continue;
        const xAt = (v: number): number => ax + ((bx - ax) * (Math.min(Math.max(v, Math.min(ay, by)), Math.max(ay, by)) - ay)) / (by - ay);
        const [u, v] = ay === by ? [ax, bx] : [xAt(lo), xAt(hi)];
        walls.push([Math.min(u, v), Math.max(u, v)]);
        if (ay > y !== by > y) cross.push(xAt(y));
      }
    walls.sort((a, b) => a[0] - b[0]);
    let from = -Infinity;
    for (const [a, b] of walls) {
      const x = (from + a) / 2;
      if (a - from >= w && Number.isFinite(x) && cross.filter((c) => c < x).length % 2) {
        const cx = Math.min(Math.max(at[0], from + w / 2), a - w / 2);
        const d = Math.hypot(cx - at[0], y - at[1]);
        if (d < near) {
          near = d;
          best = [cx, y];
        }
      }
      from = Math.max(from, b);
    }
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

/** 방들(elements — 실만)을 절단 평면에서 잘라 글자를 놓는다. 그 평면에 걸치지 않는 방과 글이 없는 방은 뺀다 */
export function roomTexts(elements: Iterable<CutElement>, cut: CutOptions, symbols: Pick<PlanSymbols, 'rooms' | 'areaUnit'>): RoomText[] {
  const k = cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1;
  const axis = cut.axis ?? 2;
  const [ua, va] = DRAWING_AXES[axis]!;
  const [ku, su, sv] = [k * drawingSign(cut), cut.shift[ua] ?? 0, cut.shift[va] ?? 0];
  // 섹션 박스: 상자의 사각형(장면 좌표)을 도면 좌표로
  const c4 = cut.clip;
  const xs = c4 ? [(c4[0] + su) / ku, (c4[2] + su) / ku].sort((a, b) => a - b) : null;
  const box = c4 && xs ? [xs[0]!, (c4[1] + sv) / k, xs[1]!, (c4[3] + sv) / k] : null;
  const said = new Map((symbols.rooms ?? []).map((r) => [r.id, r]));
  const out: RoomText[] = [];
  for (const el of elements) {
    const room = said.get(el.id);
    if (!room || !straddles(el.bbox, cut.z, axis)) continue;
    const regions: number[][][] = [];
    for (const m of el.meshes) {
      const seg: number[] = [];
      cutMesh(m, cut.z, seg, axis);
      const tol = joinTol(seg) / k;
      for (let i = 0; i < seg.length; i++) seg[i] = i % 2 ? (seg[i]! + sv) / k : (seg[i]! + su) / ku;
      const loops = m.closed ? traceLoops(seg, tol) : joinSegments(seg, tol).filter((l) => l.closed).map((l) => l.points);
      const inside = box ? loops.map((l) => clipLoop(l, box)).filter((l) => l.length >= 6 && Math.abs(loopArea(l)) > tol * tol) : loops;
      regions.push(...groupLoops(inside, m.closed === true));
    }
    const size = (r: readonly number[][]): number => r.reduce((a, p, i) => a + Math.abs(loopArea(p)) * (i ? -1 : 1), 0);
    const region = regions.sort((a, b) => size(b) - size(a))[0];
    if (!region) continue;
    const unit = symbols.areaUnit ?? { symbol: 'm²', toSI: 1 };
    const total = (regions.reduce((a, r) => a + size(r), 0) * k * k) / unit.toSI;
    const area = room.area ? `${room.area.name} ${room.area.text}` : `${uiText('자른 윤곽')} ${fmtNum(Number(total.toPrecision(5)))} ${unit.symbol}`;
    const rows = [[room.number, 1], [room.name === room.number ? '' : room.name, 1], [axis === 2 ? area : '', SMALL]].filter(([t]) => t) as [string, number][];
    if (!rows.length) continue;
    const unitH = HEIGHT / k;
    const wide = Math.max(...rows.map(([t, s]) => widthOf(t) * s)) * unitH;
    const tall = (rows.reduce((n, [, s]) => n + s, 0) + GAP * (rows.length - 1)) * unitH;
    const at = middle(region);
    let scale = 1;
    let c = seat(region, wide * 1.1, tall * 1.1, at);
    while (!c && scale > LEAST) c = seat(region, wide * 1.1 * (scale *= SHRINK), tall * 1.1 * scale, at);
    // 가장 작은 글자도 들어가지 않는 틈새 방은 방 안의 한 점에 그 크기로
    c ??= seat(region, unitH * 1e-3, unitH * 1e-3, at) ?? at;
    const lines: TextLine[] = [];
    let y = c[1] + (tall * scale) / 2;
    for (const [text, s] of rows) {
      const height = unitH * scale * s;
      lines.push({ text, x: c[0], y: y - height / 2, height, width: widthOf(text) * height });
      y -= height + GAP * unitH * scale;
    }
    out.push({ id: el.id, layer: el.layer, lines });
  }
  return out;
}

/** 격자 하나의 도면: 축선과 축 이름 */
export interface GridText {
  id: ExpressId;
  layer: string;
  lines: PlanLine[];
  tags: TextLine[];
}

/** 축 이름의 글자 높이(m — 1:100 종이에서 3 mm) */
const TAG = 0.3;

/**
 * 격자 축선(장면 좌표)을 위에서 본 도면 좌표로 옮기고, 축 이름을 축선의 양 끝 바깥에 놓는다(닫힌 원은 시작점 바깥에 한 번). 이름이 빈 축은 선만 그린다.
 * 위에서 보면 점이 되는 축(세워 놓은 격자)은 뺀다
 */
export function gridAxes(grids: readonly GridLines[], cut: Pick<CutOptions, 'shift' | 'toMetre'>): GridText[] {
  const k = cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1;
  const out: GridText[] = [];
  for (const g of grids) {
    const lines: PlanLine[] = [];
    const tags: TextLine[] = [];
    for (const { tag, points } of g.axes) {
      const p = points.filter((_, i) => i % 3 < 2).map((v, i) => (v + (cut.shift[i % 2] ?? 0)) / k);
      const n = p.length;
      const far = (i: number, j: number): number => Math.hypot(p[i]! - p[j]!, p[i + 1]! - p[j + 1]!);
      if (!p.some((_, i) => i % 2 === 0 && far(i, 0) > 1e-3 / k)) continue;
      const closed = n > 6 && far(0, n - 2) <= 1e-6 / k;
      lines.push({ points: closed ? p.slice(0, -2) : p, closed });
      if (!tag) continue;
      const height = TAG / k;
      const width = widthOf(tag) * height;
      const put = (at: number, dx: number, dy: number): void => {
        const l = Math.hypot(dx, dy) || 1;
        const off = Math.max(width, height) * 0.75;
        tags.push({ text: tag, x: p[at]! + (dx / l) * off, y: p[at + 1]! + (dy / l) * off, height, width });
      };
      // 닫힌 원은 맞은편 점에서 멀어지는 쪽
      const m = Math.floor(n / 4) * 2;
      if (closed) put(0, p[0]! - p[m]!, p[1]! - p[m + 1]!);
      else {
        put(0, p[0]! - p[2]!, p[1]! - p[3]!);
        put(n - 2, p[n - 2]! - p[n - 4]!, p[n - 1]! - p[n - 3]!);
      }
    }
    if (lines.length) out.push({ id: g.id, layer: 'IfcGrid', lines, tags });
  }
  return out;
}
