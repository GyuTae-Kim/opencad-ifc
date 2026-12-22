/**
 * 두 판의 격자(IfcGrid) 축선 견주기(41차) — 순수 셈. 축은 자리와 이름으로 짝을 맞춘다.
 * 곧은 축은 선이 놓인 자리만 보고 길이는 보지 않는다: 끝없는 축(IfcLine)은 만나는 축까지만 그어, 다른 축이 하나 늘면 그 길이가 달라진다. 적은 방향과 차례, U·V 목록의 갈래도 보지 않는다
 */
import type { Diff } from './compare';
import type { P3 } from './wholemove';

export interface Axis {
  tag: string;
  /** 꺾은선의 점 xyz 차례(모형 좌표 m) */
  points: readonly number[];
}

/** 굽은 축을 나눈 토막이 두 판에서 다를 때 더 봐주는 거리(m — 반지름 50 m의 1/720바퀴에서 현의 높이가 0.5 mm) */
const CHORD = 1e-3;

interface Line {
  tag: string;
  pts: P3[];
  /** 곧은 축의 단위 방향 */
  dir: P3 | null;
}

const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** 점 p에서 선분 a–b까지(endless면 그 연장까지) */
function gap(p: P3, a: P3, b: P3, endless = false): number {
  const [u, w] = [sub(b, a), sub(p, a)];
  const l = dot(u, u);
  const t = l > 0 ? dot(u, w) / l : 0;
  const k = endless ? t : Math.min(1, Math.max(0, t));
  return Math.hypot(w[0] - u[0] * k, w[1] - u[1] * k, w[2] - u[2] * k);
}

function line(tag: string, points: readonly number[], near: number, move: (p: P3) => P3): Line {
  const pts: P3[] = [];
  for (let i = 0; i + 2 < points.length; i += 3) pts.push(move([points[i]!, points[i + 1]!, points[i + 2]!]));
  const [a, b] = [pts[0]!, pts.at(-1)!];
  const v = sub(b, a);
  const l = Math.hypot(...v);
  return { tag, pts, dir: l > 0 && pts.every((p) => gap(p, a, b) <= near) ? [v[0] / l, v[1] / l, v[2] / l] : null };
}

/** 두 축이 가장 멀리 떨어진 거리(굽은 축은 나눈 토막만큼 뺀다) */
function apart(p: Line, q: Line): number {
  if (!p.dir !== !q.dir) return Infinity;
  const one = (a: Line, b: Line): number => Math.max(...a.pts.map((x) => (b.dir ? gap(x, b.pts[0]!, b.pts.at(-1)!, true) : Math.min(...b.pts.slice(1).map((e, i) => gap(x, b.pts[i]!, e))))));
  return Math.max(0, Math.max(one(p, q), one(q, p)) - (p.dir ? 0 : CHORD));
}

/** 앞 판의 축(move로 옮긴 뒤)과 지금 축의 차이: 옮겨진 축·이름이 바뀐 축·빠진 축·더해진 축 */
export function diffAxes(old: readonly Axis[], now: readonly Axis[], move: (p: P3) => P3, length: (m: number) => string, near: number): Diff[] {
  const was = old.map((a) => line(a.tag, a.points, near, move));
  const has = now.map((a) => line(a.tag, a.points, near, (p) => p));
  const take = (p: Line[], q: Line[], ok: (a: Line, b: Line) => boolean): [Line, Line][] => {
    const out: [Line, Line][] = [];
    for (const a of [...p]) {
      const b = q.find((x) => ok(a, x));
      if (!b) continue;
      p.splice(p.indexOf(a), 1);
      q.splice(q.indexOf(b), 1);
      out.push([a, b]);
    }
    return out;
  };
  const here = (a: Line, b: Line): boolean => apart(a, b) <= near;
  const named = (a: Line, b: Line): boolean => !!a.tag && a.tag === b.tag;
  take(was, has, (a, b) => a.tag === b.tag && here(a, b));
  const say = (byPlace: boolean): Diff[] => {
    const [p, q] = [[...was], [...has]];
    const [places, names] = byPlace ? [take(p, q, here), take(p, q, named)] : [[], take(p, q, named)];
    if (!byPlace) places.push(...take(p, q, here));
    return [
      ...names.map(([a, b]): Diff => ({ kind: 'axes', name: a.tag, before: null, ...shift(a, b, length) })),
      ...places.map(([a, b]): Diff => ({ kind: 'axes', word: '축 이름', before: a.tag, after: b.tag })),
      ...p.map((a): Diff => ({ kind: 'axes', word: '빠진 축', before: null, after: a.tag || '–' })),
      ...q.map((b): Diff => ({ kind: 'axes', word: '더해진 축', before: null, after: b.tag || '–' })),
    ];
  };
  // 축 하나를 끼워 뒤의 번호가 밀린 것과 축을 옮긴 것은 자리와 이름만으로 가를 수 없다. 바뀐 것이 적은 쪽으로 읽고, 같으면 자리가 같은 축을 같은 축으로 본다
  const [a, b] = [say(true), say(false)];
  return b.length < a.length ? b : a;
}

/** 이름이 같은 두 축이 옮겨 간 만큼 */
function shift(a: Line, b: Line, length: (m: number) => string): { word: string; after: string } {
  const d = apart(a, b);
  if (d === Infinity) return { word: '모양이 다른 축', after: '' };
  const turn = a.dir && b.dir ? Math.asin(Math.min(1, Math.hypot(a.dir[1] * b.dir[2] - a.dir[2] * b.dir[1], a.dir[2] * b.dir[0] - a.dir[0] * b.dir[2], a.dir[0] * b.dir[1] - a.dir[1] * b.dir[0]))) : 0;
  const deg = Number(((turn * 180) / Math.PI).toFixed(3));
  return deg ? { word: '돌아간 축', after: `${deg}°` } : { word: '옮겨진 축', after: length(d) };
}
