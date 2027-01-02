/**
 * 차가 들어가 도는 길(135차)에 사용자가 넣는 값(순수 — DOM 없음): 차의 크기와 꺾는 각, 둘 틈, 지나갈 점들. 모으고 셈하는 것은 drivejobs.ts
 *
 * - 앱은 차의 크기도 회전 반지름도 둘 틈도 정하지 않는다. 비었으면 셈하지 않고 무엇이 비었는지 말한다
 * - 꺾는 각은 둘 가운데 하나로 넣는다: 앞바퀴가 꺾이는 각(안쪽과 바깥쪽 바퀴의 가운데)이나, 가장 작은 회전 반지름(바깥 앞바퀴가 도는 길)과 좌우 바퀴 사이. 둘 다 넣으면 덜 꺾는 쪽이다
 * - 문에서 뺄 값은 길이 문을 지날 때만 든다. 비었으면 그 길은 모른다고 한다. 바닥의 높이는 경사로의 꺾이는 데와 낮은 턱에만 든다: 비었으면 배가 닿는지 보지 않고, 2 cm보다 높은 것은 모두 걸리는 것으로 본다
 * - 길은 한 줄에 「이름 | 층 | X | Y | X | Y …」다. X와 Y는 파일의 좌표이고, 층에는 층의 이름이나 시작하는 바닥의 높이를 적는다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다
 */
import { cellsOf, linesOf, real } from './digbook';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.drives';
/** 꼭 있어야 하는 것, 있으면 쓰는 것. 길이는 m, 각은 도 */
export const DRIVE_MUST = ['long', 'wide', 'mirror', 'high', 'base', 'front', 'side', 'over'] as const;
const DRIVE_MAY = ['steer', 'round', 'track', 'belly', 'arc', 'jamb', 'lintel'] as const;
export type DriveNumber = (typeof DRIVE_MUST)[number] | (typeof DRIVE_MAY)[number];
export interface DriveLine {
  name: string;
  /** 층의 이름이나 높이를 적은 그대로. 높이면 z(파일의 좌표, m) */
  floor: string;
  z?: number;
  points: [number, number][];
}
export type DriveSet = Partial<Record<DriveNumber, number>> & {
  routes?: DriveLine[];
  /** 없는 것으로 볼 것의 이름에 든 말 */
  skip?: string;
};
export const DRIVE_RANGE: Readonly<Record<DriveNumber, readonly [least: number, most: number]>> = {
  long: [0.5, 30], wide: [0.3, 5], mirror: [0.3, 6], high: [0.3, 6], base: [0.3, 20], front: [0, 10], side: [0, 3], over: [0, 3], steer: [1, 80], round: [0.5, 50], track: [0.2, 5], belly: [0, 1.5], arc: [0.3, 200], jamb: [0, 1], lintel: [0, 1],
};
export type DriveLack = (typeof DRIVE_MUST)[number] | 'turn' | 'track' | 'routes';
/** 셈하는 데 비어 있는 것들 */
export const drivesLack = (s: DriveSet): DriveLack[] => [
  ...DRIVE_MUST.filter((k) => s[k] === undefined),
  ...(s.steer !== undefined ? [] : s.round === undefined ? ['turn' as const] : s.track === undefined ? ['track' as const] : []),
  ...(s.routes?.length ? [] : ['routes' as const]),
];
/** 넣은 크기끼리 어긋난 것 */
export type DriveOdd = 'mirror' | 'front' | 'track' | 'round' | 'belly';
export function oddIn(s: DriveSet): DriveOdd | null {
  if (s.wide !== undefined && s.mirror !== undefined && s.mirror < s.wide - 1e-9) return 'mirror';
  if (s.long !== undefined && s.base !== undefined && s.front !== undefined && s.base + s.front > s.long + 1e-9) return 'front';
  if (s.track !== undefined && s.wide !== undefined && s.track > s.wide + 1e-9) return 'track';
  if (s.round !== undefined && s.base !== undefined && s.track !== undefined && s.round * s.round <= s.base * s.base + (s.track * s.track) / 4) return 'round';
  return s.belly !== undefined && s.high !== undefined && s.belly >= s.high ? 'belly' : null;
}

export type DriveBad = 'cells' | 'name' | 'number' | 'twice' | 'few';
export interface DriveMiss {
  line: number;
  why: DriveBad;
}
const FAR = 1e8;
/** 「이름 | 층 | X | Y | X | Y …」의 줄들 */
export function routeRows(text: string, m: number): DriveLine[] | DriveMiss {
  const out: DriveLine[] = [];
  for (const { raw, line } of linesOf(text)) {
    const [name = '', floor = '', ...rest] = cellsOf(raw);
    while (rest.length && !rest.at(-1)) rest.pop();
    if (!name || !floor) return { line, why: 'name' };
    if (rest.length % 2) return { line, why: 'cells' };
    const v = rest.map((s) => real(s) * m);
    if (!v.every((x) => Math.abs(x) <= FAR)) return { line, why: 'number' };
    if (v.length < 4) return { line, why: 'few' };
    if (out.some((r) => r.name === name)) return { line, why: 'twice' };
    const z = real(floor) * m;
    out.push({ name, floor, ...(Math.abs(z) <= 1e4 ? { z } : {}), points: Array.from({ length: v.length / 2 }, (_, i) => [v[i * 2]!, v[i * 2 + 1]!]) });
  }
  return out;
}
const said = (v: number, unit: number): string => String(Number((v / unit).toFixed(4)));
export const routeText = (rows: DriveSet['routes'], m: number): string => (rows ?? []).map((r) => [r.name, r.z === undefined ? r.floor : said(r.z, m), ...r.points.flatMap((p) => p.map((v) => said(v, m)))].join(' | ')).join('\n');

/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function driveSetOf(x: unknown): DriveSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const fits = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && v >= lo && v <= hi;
  const routes = (Array.isArray(f.routes) ? f.routes : []).flatMap((r: unknown): DriveLine[] => {
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    const points = Array.isArray(o.points) ? o.points : [];
    if (typeof o.name !== 'string' || !o.name.trim() || typeof o.floor !== 'string' || !o.floor.trim() || points.length < 2 || !points.every((p) => Array.isArray(p) && p.length === 2 && p.every((v) => fits(v, 0 - FAR, FAR)))) return [];
    return [{ name: o.name.trim(), floor: o.floor.trim(), ...(fits(o.z, -1e4, 1e4) ? { z: o.z } : {}), points: points.map((p) => [p[0], p[1]] as [number, number]) }];
  });
  return {
    ...Object.fromEntries([...DRIVE_MUST, ...DRIVE_MAY].flatMap((k) => (fits(f[k], ...DRIVE_RANGE[k]) ? [[k, f[k]]] : []))),
    ...(routes.length ? { routes: routes.filter((r, i) => routes.findIndex((o) => o.name === r.name) === i) } : {}), ...(typeof f.skip === 'string' && f.skip.trim() ? { skip: f.skip.trim() } : {}),
  };
}
export function readDrives(): DriveSet {
  try {
    return driveSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepDrives(of: DriveSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
