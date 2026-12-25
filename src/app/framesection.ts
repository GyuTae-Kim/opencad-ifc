/**
 * 부재의 단면이 무슨 꼴인지와 그 치수(86차 기둥 · 보 일람표, 순수 — DOM 없음). 단면은 framegauge.ts가 형상을 잘라 낸 고리다.
 *
 * - 꼴은 파일에 적힌 단면의 갈래(IfcProfileDef)가 아니라 자른 고리에서 읽는다: 갈래 없이 윤곽이나 그물로만 적은 형강도 같은 이름을 얻고, 적힌 치수가 형상과 달라도 그린 것과 적은 것이 어긋나지 않는다
 * - 네모(400×600) · 원(Ø500) · 원관(Ø216.3×8) · 네모관(□-200×200×9) · H형(H-400×200×8×13) · ㄷ형(C-200×80×7.5×11) · ㄱ형(L-100×100×10) · T형(T-…). 네모는 폭×높이, 형강은 높이×폭×웨브×날개의 차례다
 *   결정(2026-12-25): 글자와 차례는 국내 형강의 부르는 법을 따른다. 그 밖의 꼴은 두른 네모의 폭×높이만 적고 그림으로 보인다
 * - 형강으로 보는 것: 가운데를 가로와 세로로 자른 토막이 그 꼴과 맞고, 그 치수로 셈한 넓이가 잰 넓이와 8% 안일 때(필릿은 넓이를 몇 % 늘린다). 끝이 접힌 ㄷ형(립)이나 날개의 두께가 서로 다른 것은 그 밖의 꼴이다
 */
import type { FrameSection } from '../contracts';

export type FrameForm = 'rect' | 'round' | 'pipe' | 'box' | 'H' | 'C' | 'L' | 'T' | '';
/** 꼴과 적을 차례의 치수들(m) */
export interface FrameName {
  form: FrameForm;
  sizes: number[];
}
/** 같은 두께로 보는 차이(m) */
const EVEN = 5e-4;
/** 형강의 치수로 셈한 넓이가 벗어나도 되는 몫 */
const NEAR = 0.08;
/** 원으로 보는 가장 적은 꼭짓점 */
const ROUND = 16;
const SIGN: Readonly<Record<FrameForm, string>> = { rect: '', round: 'Ø', pipe: 'Ø', box: '□-', H: 'H-', C: 'C-', L: 'L-', T: 'T-', '': '' };

/** 원이면 그 가운데와 반지름 */
function circle(l: readonly number[]): { x: number; y: number; r: number } | null {
  const n = l.length / 2;
  if (n < ROUND) return null;
  const [x0, y0, x1, y1] = l.reduce((b, v, i) => ((b[i % 2] = Math.min(b[i % 2]!, v)), (b[2 + (i % 2)] = Math.max(b[2 + (i % 2)]!, v)), b), [Infinity, Infinity, -Infinity, -Infinity]) as [number, number, number, number];
  // 꼭짓점의 수가 홀수면 상자의 가운데가 원의 가운데가 아니다: 서로 먼 세 점으로
  const at = (i: number): [number, number] => [l[i * 2]!, l[i * 2 + 1]!];
  const [[ax, ay], [bx, by], [cx, cy]] = [at(0), at(Math.floor(n / 3)), at(Math.floor((2 * n) / 3))];
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-12) return null;
  const [p, q, s] = [ax * ax + ay * ay, bx * bx + by * by, cx * cx + cy * cy];
  const [x, y] = [(p * (by - cy) + q * (cy - ay) + s * (ay - by)) / d, (p * (cx - bx) + q * (ax - cx) + s * (bx - ax)) / d];
  const r = Math.hypot(ax - x, ay - y);
  if (r > Math.max(x1 - x0, y1 - y0)) return null;
  for (let i = 0; i < n; i++) if (Math.abs(Math.hypot(...((v) => [v[0] - x, v[1] - y] as const)(at(i))) - r) > Math.max(1e-5, r * 1e-3)) return null;
  return { x, y, r };
}

type Span = [number, number];
/** 고리들을 가로(across)나 세로로 자른 토막들: across면 높이 at에서 x의 구간들 */
export function spansAt(loops: readonly (readonly number[])[], at: number, across: boolean): Span[] {
  const hits: number[] = [];
  const [p, q] = across ? [0, 1] : [1, 0];
  for (const l of loops)
    for (let i = 0; i < l.length; i += 2) {
      const j = (i + 2) % l.length;
      const [a, b] = [l[i + q]!, l[j + q]!];
      if (a > at !== b > at) hits.push(l[i + p]! + ((l[j + p]! - l[i + p]!) * (at - a)) / (b - a));
    }
  hits.sort((x, y) => x - y);
  return Array.from({ length: hits.length >> 1 }, (_, i): Span => [hits[i * 2]!, hits[i * 2 + 1]!]);
}
const wide = ([a, b]: Span): number => b - a;

/** 고리 하나인 형강. h는 웨브가 선 쪽의 높이 */
function rolled(loops: readonly (readonly number[])[], w: number, h: number, area: number): FrameName | null {
  const mid = spansAt(loops, h / 2, true);
  if (mid.length !== 1) return null;
  const [web] = mid as [Span];
  const t = wide(web);
  if (t > 0.6 * w) return null;
  const [left, right] = [web[0], w - web[1]];
  /** 그 자리의 아래 날개와 위 날개의 두께(없으면 0). 셋 넘게 갈렸거나 바닥이나 꼭대기에 닿지 않으면 null */
  const arms = (x: number): Span | null => {
    const s = spansAt(loops, x, false);
    const [low, top] = [s.find((v) => v[0] < EVEN), s.find((v) => v[1] > h - EVEN)];
    if (s.length > 2 || s.some((v) => v !== low && v !== top) || (low && low === top)) return null;
    return [low ? wide(low) : 0, top ? wide(top) : 0];
  };
  const close = (sum: number): boolean => Math.abs(area - sum) <= NEAR * sum;
  const same = (a: number, b: number): boolean => Math.abs(a - b) <= EVEN;
  if (same(left, right) && left > EVEN) {
    const [a, b] = [arms(left / 2), arms(w - right / 2)];
    if (!a || !b || !same(a[0], b[0]) || !same(a[1], b[1])) return null;
    if (a[0] && a[1]) return same(a[0], a[1]) && close(2 * w * a[0] + (h - 2 * a[0]) * t) ? { form: 'H', sizes: [h, w, t, a[0]] } : null;
    const f = a[0] || a[1];
    return f && close(w * f + (h - f) * t) ? { form: 'T', sizes: [h, w, t, f] } : null;
  }
  if (Math.min(left, right) > EVEN) return null;
  const a = arms(left < right ? (web[1] + w) / 2 : web[0] / 2);
  if (!a) return null;
  if (a[0] && a[1]) return same(a[0], a[1]) && close(2 * w * a[0] + (h - 2 * a[0]) * t) ? { form: 'C', sizes: [h, w, t, a[0]] } : null;
  const f = a[0] || a[1];
  return f && close(w * f + (h - f) * t) ? { form: 'L', sizes: [...[h, w].sort((x, y) => y - x), ...(same(t, f) ? [t] : h >= w ? [t, f] : [f, t])] } : null;
}

export function nameSection({ loops, w, h, area }: Pick<FrameSection, 'loops' | 'w' | 'h' | 'area'>): FrameName {
  const other: FrameName = { form: '', sizes: [w, h] };
  const [outer, inner] = loops;
  if (!outer || loops.length > 2) return other;
  const ring = circle(outer);
  if (!inner) {
    if (ring) return { form: 'round', sizes: [2 * ring.r] };
    if (outer.length === 8 && Math.abs(area - w * h) <= 1e-3 * w * h) return { form: 'rect', sizes: [w, h] };
    const got = rolled(loops, w, h, area);
    if (got) return got;
    // 누운 형강
    return rolled(loops.map((l) => l.map((_, i) => l[i % 2 ? i - 1 : i + 1]!)), h, w, area) ?? other;
  }
  const hole = circle(inner);
  if (ring && hole) return Math.hypot(ring.x - hole.x, ring.y - hole.y) <= EVEN && ring.r > hole.r ? { form: 'pipe', sizes: [2 * ring.r, ring.r - hole.r] } : other;
  if (ring || hole) return other;
  const [across, up] = [spansAt(loops, h / 2, true), spansAt(loops, w / 2, false)];
  if (across.length !== 2 || up.length !== 2) return other;
  const [l, r, b, t] = [...across, ...up].map(wide) as [number, number, number, number];
  const sum = w * h - (w - l - r) * (h - b - t);
  // 네 변이 곧고 귀만 둥근 것: 두께의 두 배쯤인 귀의 둥글림은 넓이를 몇 % 줄인다
  if (Math.abs(l - r) > EVEN || Math.abs(b - t) > EVEN || Math.abs(area - sum) > NEAR * sum) return other;
  return { form: 'box', sizes: [Math.max(w, h), Math.min(w, h), ...(Math.abs(l - t) <= EVEN ? [l] : h >= w ? [l, t] : [t, l])] };
}

/** 적는 글. say는 길이(m) 하나를 글로 */
export const sectionText = ({ form, sizes }: FrameName, say: (m: number) => string): string => `${SIGN[form]}${sizes.map(say).join('×')}`;
