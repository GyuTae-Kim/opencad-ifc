/**
 * DXF의 격자(순수 — DOM·GL 없음): 층 평면의 축선·축 이름(37차 — roomtext.ts에서 옮김)과 축 사이 치수, 단면의 축선(38차). DXF 쓰기는 dxf.ts.
 *
 * - 층 평면: 축선은 위에서 본 그대로, 이름은 양 끝 바깥. 치수는 서로 나란한 곧은 축들끼리 격자마다 둔다 — 세로 축들은 아래쪽에, 가로 축들은 왼쪽에, 축 이름 바깥으로
 *   이웃한 축 사이 한 줄과(축이 셋 이상이면) 첫 축에서 끝 축까지 한 줄. 돌려 놓은 격자는(39차) 그 축을 따라 같은 꼴로 돌려 둔다. 꺾은 축·원호·원과 나란한 짝이 없는 축에는 두지 않는다.
 *   나란한지는 도면 좌표를 적는 자리(10 µm)로 가른다: 축선의 모든 점이 그 방향에서 그 안에 있어야 두 축 사이의 거리가 어디서 재도 같은 수로 적힌다.
 *   이미 치수를 둔 방향과 2도 안에서 어긋난 무리에는 두지 않는다(치수가 서로 겹친다).
 *   값은 모형 길이 단위의 수(DXF 좌표와 같은 단위)이고, 글자는 아래쪽·오른쪽에서 읽게(세로 치수는 90도) 치수선 위에 놓는다. 자리가 좁으면 글자를 줄인다.
 * - 세로 단면(X·Y·섹션 박스의 옆면): 격자의 축은 그 자리의 세로 면이라 보고 자른 평면과 만나는 자리마다 세로선을 긋는다. 이름은 위아래. 자른 평면에 놓인(나란한) 축은 만나는 점이 없어 뺀다.
 *   끝이 자른 평면에 닿기만 한 축은 그린다(39차 — 전에는 축을 적은 방향이 아니라 어느 쪽에서 닿는지에 따라 그려지거나 빠졌다).
 *   축선이 파일에 적힌(끝없는 직선은 37차가 자른) 범위 밖에서 자르면 만나지 않는다. 층마다 같은 격자를 적은 파일이 많아 같은 자리의 같은 이름은 한 번만 그린다.
 * - 수평 단면(Z): 층 평면과 같은 축선·이름(치수 없음). 섹션 박스면 상자의 사각형 안만.
 * - 종이(75차 — sheet.ts가 축척에 맞춘 글자 pen을 준다): 작은 축척에서는 이웃한 축의 이름이 서로 겹치므로, 나란히 끝나는 축들의 이름을 옆으로 벌리고 축 끝에서 비스듬한 선으로 잇는다(leads).
 *   치수는 벽 치수처럼 놓는다(chains.ts) — 좁은 칸의 값을 읽지 못할 만큼 줄이지 않고 줄에서 떼어 적는다
 * - 처마(89차): 축 이름이 절단 높이 위의 지붕과 보(파선)에 걸치면 축을 따라 그 밖으로 밀고 축 끝에서 선으로 잇는다. 축 치수의 줄도 파선의 밖에 놓는다(chains.ts pastEaves)
 */
import type { ExpressId, GridLines } from '../contracts';
import { acrossOf, chainsOf, DIM, GAP, pastEaves, ROW, spread, TICK, type View } from './chains';
import { sayer } from './footinch';
import { DRAWING_AXES, clipSegments, drawingSign, type CutOptions, type PlanCut, type PlanLine } from './plancut';
import { PLAIN, widthOf, type Lettering, type TextLine } from './roomtext';
import { within } from './shelf';

/** 격자 하나의 도면: 축선과 축 이름, 치수(38차 — 층 평면. 선과 값 글자) */
export interface GridText {
  id: ExpressId;
  layer: string;
  lines: PlanLine[];
  tags: TextLine[];
  dims?: { lines: PlanLine[]; texts: TextLine[] };
  /** 벌린 이름까지 가는 선(75차 — 종이에만) */
  leads?: PlanLine[];
}

/** 축 이름의 글자 높이(m — 1:100 종이에서 3 mm) */
const TAG = 0.3;
/** 이름의 가운데가 축 끝에서 떨어진 거리(이름의 너비·높이 가운데 큰 쪽의 비) */
const OFF = 0.75;
/** 단면의 축선이 도면 밖으로 나가는 길이(m — 층 평면의 끝없는 축과 같다) */
const REACH = 1;
/** 도면 좌표를 적는 자리(m — dxf.ts coordDecimals) */
const DIGIT = 1e-5;
/** 처마를 비켜 이름을 미는 가장 먼 거리(m — 작은 축척에서는 글자와 함께 늘린다). 건물 속에서 끝나는 축의 이름이 용마루를 따라 멀리 가지 않게 */
const SHOVE = 3;

const metres = (cut: Pick<CutOptions, 'toMetre'>): number => (cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1);

/** 이미 치수를 둔 방향과 겹친다고 보는 각(sin 2°) */
const NEAR = 0.035;

type P2 = [number, number];
const dot2 = (a: P2, b: P2): number => a[0] * b[0] + a[1] * b[1];

/** 이름 붙은 축 하나의 도면 점들과, 이름이 차지하는 크기 */
interface Axis {
  points: P2[];
  off: number;
  size: P2;
}

/** 나란한 축들. dir은 축을 따르는 단위 벡터(치수는 그 시작 쪽 바깥에 둔다 — 세로 축이면 위, 가로 축이면 오른쪽) */
interface Row {
  dir: P2;
  axes: Axis[];
}

/** 점들이 방향 dir의 한 직선 위인지 */
function along(points: readonly P2[], dir: P2, k: number): boolean {
  const u = acrossOf(dir);
  const at = points.map((p) => dot2(p, u));
  return Math.max(...at) - Math.min(...at) <= DIGIT / k;
}

/** 도면의 세로·가로로 곧지 않은 축들을 나란한 것끼리 묶는다(긴 축의 방향이 바탕). 치수를 둘 수 있게 둘 이상인 것만, 축이 많은 것부터 */
function slanted(axes: readonly Axis[], k: number): Row[] {
  const rows: Row[] = [];
  const list = axes.map((a) => {
    const [p, q] = [a.points[0]!, a.points[a.points.length - 1]!];
    return { a, d: [q[0] - p[0], q[1] - p[1]] as P2, l: Math.hypot(q[0] - p[0], q[1] - p[1]) };
  });
  for (const { a, d, l } of list.filter((x) => x.l > 1e-3 / k).sort((x, y) => y.l - x.l)) {
    // 치수가 도면의 아래쪽·왼쪽에 오게 방향은 -45°부터 135°까지
    const sum = d[0] + d[1];
    const s = (sum > 1e-12 * l || (sum > -1e-12 * l && d[0] > 0) ? 1 : -1) / l;
    const row = rows.find((r) => along(a.points, r.dir, k));
    const dir: P2 = [d[0] * s, d[1] * s];
    if (row) row.axes.push(a);
    else if (along(a.points, dir, k)) rows.push({ dir, axes: [a] });
  }
  return rows.filter((r) => r.axes.length > 1).sort((a, b) => b.axes.length - a.axes.length);
}

/** 축의 끝 하나에 놓은 이름: 밖을 보는 단위 벡터와 축의 끝, 벌린 만큼을 알릴 곳 */
interface Pin {
  tag: TextLine;
  out: P2;
  end: P2;
  leads: PlanLine[];
  /** 이름까지 그은 선과, 축 끝에서 밀어 낸 거리 */
  lead?: PlanLine;
  by?: number;
  moved?: (by: number) => void;
}
/** 이름의 가까운 변까지의 선 */
const leadTo = ({ tag, out: [ux, uy] }: Pin): [number, number] => ((edge) => [tag.x - ux * edge, tag.y - uy * edge])((Math.abs(ux) * tag.width + Math.abs(uy) * tag.height) / 2 + tag.height * 0.15);
/** 절단 높이 위의 파선(eaves — 도면 좌표의 토막들 x0, y0, x1, y1 차례)에 걸친 이름을 축을 따라 밖으로 민다(89차). 이름마다 (밀어 본 걸음 — 글자 높이의 0.2배씩 3 m까지) × (토막과 이름의 수) */
function shove(pins: readonly Pin[], eaves: readonly number[], most: number): void {
  for (const pin of pins) {
    const { tag, out: [ux, uy], end } = pin;
    const { x, y, height: h } = tag;
    const [w2, h2] = [tag.width / 2 + h * 0.15, h * 0.65];
    const hit = (): boolean => {
      for (let i = 0; i + 3 < eaves.length; i += 4) if (within(eaves, i, [tag.x - w2, tag.y - h2, tag.x + w2, tag.y + h2])) return true;
      return false;
    };
    if (!hit()) continue;
    // 벌린 이름의 선은 비스듬하다: 처음 자리에서 민 거리만 센다
    let by = 0;
    const near = ({ tag: o }: Pin): boolean => o !== tag && Math.abs(o.x - tag.x) < (o.width + tag.width) / 2 + h * 0.2 && Math.abs(o.y - tag.y) < h * 1.2 && !(o.text === tag.text && Math.hypot(o.x - tag.x, o.y - tag.y) < h * 0.05);
    do {
      by += h * 0.2;
      [tag.x, tag.y] = [x + ux * by, y + uy * by];
    } while (by <= most && (hit() || pins.some(near)));
    if (by > most) {
      [tag.x, tag.y] = [x, y];
      continue;
    }
    pin.by = (pin.by ?? 0) + by;
    pin.moved?.(pin.by);
    if (pin.lead) pin.lead.points.splice(-2, 2, ...leadTo(pin));
    else pin.leads.push((pin.lead = { points: [end[0] + ux * h * 0.1, end[1] + uy * h * 0.1, ...leadTo(pin)], closed: false }));
  }
}
/** 겹치는 이름을 벌린다(맨 위 주석 「종이」). 이름마다 밖을 보는 방향이 같고 끝이 나란한 것끼리 한 줄로 보고, 줄이 다른 이름과 아직 겹치면 밖으로 민다 */
function fan(pins: readonly Pin[]): void {
  const rows: { out: P2; at: number; list: { pin: Pin; s: number }[] }[] = [];
  for (const pin of pins) {
    const at = dot2(pin.end, pin.out);
    const s = pin.end[1] * pin.out[0] - pin.end[0] * pin.out[1];
    const row = rows.find((r) => dot2(r.out, pin.out) > 1 - 1e-6 && Math.abs(r.at - at) < pin.tag.height);
    if (row) row.list.push({ pin, s });
    else rows.push({ out: pin.out, at, list: [{ pin, s }] });
  }
  const placed: TextLine[] = [];
  for (const { out: [ux, uy], list } of rows) {
    list.sort((a, b) => a.s - b.s);
    // 이웃한 두 이름의 가운데가 떨어져야 하는 거리. 층마다 적은 같은 격자는 같은 자리에 같은 이름이다
    const wide = ({ width, height }: TextLine): number => Math.abs(uy) * width + Math.abs(ux) * height;
    let sum = 0;
    const need = list.map(({ pin: { tag }, s }, i) => {
      const last = list[i - 1];
      if (last && !(last.pin.tag.text === tag.text && s - last.s < tag.height * 0.05)) sum += (wide(last.pin.tag) + wide(tag)) / 2 + tag.height * 0.3;
      return sum;
    });
    const to = spread(list.map(({ s }, i) => s - need[i]!), 0).map((v, i) => v + need[i]!);
    const bent = to.some((v, i) => Math.abs(v - list[i]!.s) > list[i]!.pin.tag.height * 1e-3);
    list.forEach(({ pin, s }, i) => {
      const { tag, end, leads, moved } = pin;
      const side = bent ? to[i]! - s : 0;
      const [x, y] = [tag.x - uy * side, tag.y + ux * side];
      let by = bent ? tag.height * 0.8 : 0;
      const near = (o: TextLine): boolean => Math.abs(o.x - tag.x) < (o.width + tag.width) / 2 + tag.height * 0.2 && Math.abs(o.y - tag.y) < tag.height * 1.2 && !(o.text === tag.text && Math.hypot(o.x - tag.x, o.y - tag.y) < tag.height * 0.05);
      for (;;) {
        [tag.x, tag.y] = [x + ux * by, y + uy * by];
        if (!placed.some(near)) break;
        by += tag.height * 0.6;
      }
      placed.push(tag);
      if (!by) return;
      moved?.((pin.by = by));
      leads.push((pin.lead = { points: [end[0] + ux * tag.height * 0.1, end[1] + uy * tag.height * 0.1, ...leadTo(pin)], closed: false }));
    });
  }
}

/**
 * 격자 축선(장면 좌표)을 위에서 본 도면 좌표로 옮기고, 축 이름을 축선의 양 끝 바깥에 놓는다(닫힌 원은 시작점 바깥에 한 번). 이름이 빈 축은 선만 그린다.
 * 위에서 보면 점이 되는 축(세워 놓은 격자)은 뺀다. digits(소수 자리)를 주면 축 사이 치수도 놓는다. overhead(89차)는 절단 높이 위의 파선(도면 좌표)
 */
export function gridAxes(grids: readonly GridLines[], cut: Pick<CutOptions, 'shift' | 'toMetre'>, digits?: number, pen: Lettering = PLAIN, overhead: PlanCut['overhead'] = []): GridText[] {
  const k = metres(cut);
  const out: GridText[] = [];
  const pins: Pin[] = [];
  const eaves = overhead.flatMap((e) => e.lines.flatMap(({ points: p, closed }) => Array.from({ length: p.length / 2 - (closed ? 0 : 1) }, (_, i) => [p[i * 2]!, p[i * 2 + 1]!, p[(i * 2 + 2) % p.length]!, p[(i * 2 + 3) % p.length]!]).flat()));
  /** 이름을 벌린 뒤에 놓을 치수 */
  const later: (() => void)[] = [];
  for (const g of grids) {
    const leads: PlanLine[] = [];
    const own: GridText = { id: g.id, layer: 'IfcGrid', lines: [], tags: [] };
    const guests = new Map<ExpressId, GridText & { leads: PlanLine[] }>();
    // 세로 축들과 가로 축들, 그 밖의 축들
    const rows: [Row, Row] = [{ dir: [0, 1], axes: [] }, { dir: [1, 0], axes: [] }];
    const rest: Axis[] = [];
    for (const { tag, points, of } of g.axes) {
      const p = points.filter((_, i) => i % 3 < 2).map((v, i) => (v + (cut.shift[i % 2] ?? 0)) / k);
      const n = p.length;
      const far = (i: number, j: number): number => Math.hypot(p[i]! - p[j]!, p[i + 1]! - p[j + 1]!);
      if (!p.some((_, i) => i % 2 === 0 && far(i, 0) > 1e-3 / k)) continue;
      const closed = n > 6 && far(0, n - 2) <= 1e-6 / k;
      // 다른 파일의 격자에서 이어 온 축(77차)
      if (of !== undefined && !guests.has(of)) guests.set(of, { id: of, layer: 'IfcGrid', lines: [], tags: [], leads: [] });
      const to = of === undefined ? own : guests.get(of)!;
      to.lines.push({ points: closed ? p.slice(0, -2) : p, closed });
      const height = (TAG * pen.size) / k;
      const width = pen.wide(tag) * height;
      const off = Math.max(width, height) * OFF;
      const axis: Axis = { points: p.flatMap((x, i): P2[] => (i % 2 ? [] : [[x, p[i + 1]!]])), off: tag ? off : 0, size: tag ? [width, height] : [0, 0] };
      const straight = rows.filter((r) => along(axis.points, r.dir, k));
      for (const r of straight) r.axes.push(axis);
      if (!straight.length) rest.push(axis);
      if (!tag) continue;
      const put = (at: number, dx: number, dy: number): void => {
        const l = Math.hypot(dx, dy) || 1;
        const t: TextLine = { text: tag, x: p[at]! + (dx / l) * off, y: p[at + 1]! + (dy / l) * off, height, width };
        to.tags.push(t);
        pins.push({ tag: t, out: [dx / l, dy / l], end: [p[at]!, p[at + 1]!], leads: to.leads ?? leads, moved: (by) => (axis.off = Math.max(axis.off, off + by)) });
      };
      // 닫힌 원은 맞은편 점에서 멀어지는 쪽
      const m = Math.floor(n / 4) * 2;
      if (closed) put(0, p[0]! - p[m]!, p[1]! - p[m + 1]!);
      else {
        put(0, p[0]! - p[2]!, p[1]! - p[3]!);
        put(n - 2, p[n - 2]! - p[n - 4]!, p[n - 1]! - p[n - 3]!);
      }
    }
    if (!own.lines.length) continue;
    out.push(own, ...guests.values());
    later.push(() => {
      const dims = digits === undefined ? null : gridDims([...rows, ...slanted(rest, k)], k, digits, pen, eaves);
      if (dims) own.dims = dims;
      if (leads.length) own.leads = leads;
    });
  }
  if (pen.least) fan(pins);
  if (eaves.length) shove(pins, eaves, (SHOVE * Math.max(1, pen.size)) / k);
  for (const f of later) f();
  return out;
}

/** 곧은 축: 축을 가로질러 잰 자리 at(세로 축이면 x)과 이름까지 뺀 시작 쪽(아래·왼쪽) 끝 */
interface Straight {
  at: number;
  end: number;
}

/** 나란한 축들의 치수(맨 위 주석). 둘 것이 없으면 null */
function gridDims(parallel: readonly Row[], k: number, digits: number, pen: Lettering, eaves: readonly number[]): GridText['dims'] | null {
  const over = Array.from({ length: eaves.length / 4 }, (_, i): [P2, P2] => [[eaves[i * 4]! * k, eaves[i * 4 + 1]! * k], [eaves[i * 4 + 2]! * k, eaves[i * 4 + 3]! * k]]);
  const lines: PlanLine[] = [];
  const texts: TextLine[] = [];
  const done: P2[] = [];
  const say = sayer(k, digits);
  // 치수선이 모든 축 이름 바깥에 오게: 세로 축의 치수는 세로 축들의 가장 아래, 가로 축의 치수는 가로 축들의 가장 왼쪽에서
  for (const { dir, axes: list } of parallel) {
    const across = acrossOf(dir);
    // 글자의 위쪽이 축의 시작에서 멀어지는 쪽인지(세로 축이면 위라 1, 가로 축이면 왼쪽이라 -1)
    const above = dot2([0 - across[1], across[0]], dir) > 0 ? 1 : -1;
    const turn = (Math.atan2(across[1], across[0]) * 180) / Math.PI;
    const found = list.map((s): Straight => ({ at: dot2(s.points[0]!, across), end: Math.min(...s.points.map((p) => dot2(p, dir))) - (s.off + (Math.abs(dir[0]) * s.size[0] + Math.abs(dir[1]) * s.size[1]) / 2) }));
    const axes: Straight[] = [];
    for (const s of found.sort((x, y) => x.at - y.at)) {
      const last = axes[axes.length - 1];
      // 같은 자리의 축은 하나로
      if (last && s.at - last.at <= DIGIT / k) last.end = Math.min(last.end, s.end);
      else axes.push({ ...s });
    }
    if (axes.length < 2 || done.some((d) => Math.abs(dot2(d, across)) < NEAR)) continue;
    done.push(dir);
    /** (축을 가로지르는 좌표, 축을 따르는 좌표) → 도면 x, y */
    const xy = (u: number, v: number): P2 => [across[0] * u + dir[0] * v, across[1] * u + dir[1] * v];
    const line = (u0: number, v0: number, u1: number, v1: number): void => void lines.push({ points: [...xy(u0, v0), ...xy(u1, v1)], closed: false });
    let base = Math.min(...axes.map((s) => s.end));
    const V: View = { n: [0 - dir[0], 0 - dir[1]], u: across };
    if (pen.least) {
      const chains = chainsOf(V, axes.map((s) => ({ t: s.at * k, w: 0 - s.end * k })), (row, total) => say(row.map((v) => v / k), total! / k), pen);
      chains.draw(
        pastEaves(V, chains, 0 - base * k, over, pen.size),
        false,
        (...p) => void lines.push({ points: p.flatMap(([x, y]) => [x / k, y / k]), closed: false }),
        (l) => void texts.push({ ...l, x: l.x / k, y: l.y / k, height: l.height / k, width: l.width / k }),
      );
      continue;
    }
    const ends: [Straight, Straight] = [axes[0]!, axes[axes.length - 1]!];
    const rows = [axes, ...(axes.length > 2 ? [ends] : [])];
    if (over.length) base = Math.min(base, (0 - pastEaves(V, { lo: ends[0].at * k, hi: ends[1].at * k, foot: ROW - DIM * 1.3, depth: ROW * rows.length + DIM * 1.3 }, 0 - base * k, over)) / k);
    axes.forEach((s) => line(s.at, s.end - GAP / k, s.at, base - (ROW * (rows.length > 1 && ends.includes(s) ? 2 : 1) + GAP) / k));
    const all = say(axes.slice(1).map((s, j) => s.at - axes[j]!.at), ends[1].at - ends[0].at);
    rows.forEach((row, i) => {
      const v = base - (ROW * (i + 1)) / k;
      line(ends[0].at, v, ends[1].at, v);
      const t = TICK / k;
      for (const s of row) line(s.at - t, v - t, s.at + t, v + t);
      const said = i ? all.slice(-1) : all;
      for (let j = 1; j < row.length; j++) {
        const [from, to] = [row[j - 1]!.at, row[j]!.at];
        const text = said[j - 1]!;
        const width = widthOf(text) * (DIM / k);
        const scale = Math.min(1, (to - from) / (width * 1.1));
        const height = (DIM / k) * scale;
        // 글자는 치수선 위(세로 치수는 왼쪽 — 오른쪽에서 읽어 위)
        const [x, y] = xy((from + to) / 2, v + above * (height / 2 + (DIM * 0.3) / k));
        texts.push({ text, x, y, height, width: width * scale, ...(turn ? { turn } : {}) });
      }
    });
  }
  return texts.length ? { lines, texts } : null;
}

/** 단면(축 단면·섹션 박스의 한 면)에 그릴 격자 축선(38차 — 맨 위 주석). bounds는 축선이 가로지를 도면 범위 */
export function gridCuts(grids: readonly GridLines[], cut: CutOptions, bounds: readonly number[], pen: Lettering = PLAIN): GridText[] {
  const k = metres(cut);
  const axis = cut.axis ?? 2;
  if (axis === 2) return gridAxes(once(grids, cut), cut, undefined, pen);
  const [ua] = DRAWING_AXES[axis]!;
  const [ku, su] = [k * drawingSign(cut), cut.shift[ua] ?? 0];
  const out: GridText[] = [];
  const seen = new Set<string>();
  const height = (TAG * pen.size) / k;
  const pins: Pin[] = [];
  for (const g of grids) {
    const hits: { tag: string; x: number; of: ExpressId }[] = [];
    for (const { tag, points: p, of = g.id } of g.axes) {
      // 눕혀 놓은 격자만(기울거나 세워 놓은 격자의 축은 세로 면이 아니다)
      if (p.some((v, i) => i % 3 === 2 && Math.abs(v - p[2]!) > 1e-3)) continue;
      // 자른 평면에서 1 µm 안은 평면 위로 본다(나란히 놓인 축이 반올림 때문에 만나지 않게)
      const side = (i: number): number => (Math.abs(p[i + axis]! - cut.z) < 1e-6 ? 0 : p[i + axis]! - cut.z);
      for (let i = 0; i + 5 < p.length; i += 3) {
        const [s, t] = [side(i), side(i + 3)];
        // 두 끝이 같은 쪽이거나 토막이 평면에 놓였으면 만나지 않는다. 한 끝만 평면 위(0)면 그 끝에서 만난다
        if (s * t > 0 || (!s && !t)) continue;
        const u = p[i + ua]! + ((p[i + 3 + ua]! - p[i + ua]!) * s) / (s - t);
        if (cut.clip && (u < cut.clip[0] - 1e-6 || u > cut.clip[2] + 1e-6)) continue;
        const x = (u + su) / ku;
        const key = `${tag}\n${Math.round((x * k) / 1e-3)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        hits.push({ tag, x, of });
      }
    }
    const [y0, y1] = [bounds[1]! - (REACH * pen.size) / k, bounds[3]! + (REACH * pen.size) / k];
    for (const id of new Set(hits.map((x) => x.of))) {
      const leads: PlanLine[] = [];
      const own = hits.filter((x) => x.of === id);
      out.push({
        id,
        layer: 'IfcGrid',
        lines: own.map(({ x }) => ({ points: [x, y0, x, y1], closed: false })),
        tags: own.flatMap(({ tag, x }) => {
          const off = height * OFF;
          const both = tag ? [y0 - off, y1 + off].map((y): TextLine => ({ text: tag, x, y, height, width: pen.wide(tag) * height })) : [];
          both.forEach((t, i) => pins.push({ tag: t, out: [0, i ? 1 : -1], end: [x, i ? y1 : y0], leads }));
          return both;
        }),
        ...(pen.least ? { leads } : {}),
      });
    }
  }
  if (pen.least) fan(pins);
  return out;
}

/** 수평 단면에 그릴 축선: 위에서 봐 겹치는 같은 이름의 축은 한 번만, 섹션 박스면 상자의 사각형 안의 토막만 */
function once(grids: readonly GridLines[], cut: CutOptions): GridLines[] {
  const seen = new Set<string>();
  // 틀로 돌린 축(55차)은 상자의 변에 놓여 있어도 반올림만큼 밖에 있을 수 있다
  const clip = cut.clip && (cut.snap ? cut.clip.map((v, i) => v + (i < 2 ? -1e-6 : 1e-6)) : cut.clip);
  return grids.map((g) => ({
    id: g.id,
    axes: g.axes.flatMap(({ tag, points, ...from }) => {
      const flat = points.filter((_, i) => i % 3 < 2);
      const key = `${tag}\n${flat.map((v) => Math.round(v * 1e3)).join()}`;
      if (seen.has(key)) return [];
      seen.add(key);
      if (!clip) return [{ tag, points, ...from }];
      const runs: number[][] = [];
      for (let i = 0; i + 3 < flat.length; i += 2) {
        const s = clipSegments(flat.slice(i, i + 4), clip);
        const last = runs[runs.length - 1];
        if (!s.length || (s[0] === s[2] && s[1] === s[3])) continue;
        if (last && last[last.length - 2] === s[0] && last[last.length - 1] === s[1]) last.push(s[2]!, s[3]!);
        else runs.push(s);
      }
      return runs.map((r) => ({ ...from, tag, points: r.flatMap((v, i) => (i % 2 ? [v, points[2]!] : [v])) }));
    }),
  }));
}
