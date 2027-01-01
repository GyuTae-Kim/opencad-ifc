/**
 * 열관류율 표(104차)에 사용자가 넣은 값과, 켜에서 열관류율을 내는 셈(순수 — DOM 없음). 밖에 닿는 넓이는 thermgauge.ts, 표는 thermsheet.ts, 넣는 칸은 thermdlg.ts.
 *
 * - U = 1 / (Rsi + Σ 두께 ÷ 열전도율 + Rse). 켜가 고르게 이어진 것으로 본다: 켜 속의 샛기둥이나 철물은 모른다
 * - 앱은 값을 지어내지 않는다. 열전도율은 파일에 적힌 것(Pset_MaterialThermal)이고, 없으면 사용자가 넣는다. 하나라도 모르면 열관류율을 내지 않고 무엇이 없는지 말한다. 공기층의 열저항도 그렇다
 * - 표면 열저항은 사용자가 넣거나 「EN ISO 6946의 값 쓰기」로 채운다. 넣지 않은 쪽은 0으로 셈하고 그렇다고 적는다.
 *   근거(104차): 열이 위로 0.10, 옆으로 0.13, 아래로 0.17, 바깥 0.04 m²·K/W — EN ISO 6946의 표를 옮긴 독일어 위키백과 「Wärmeübergangswiderstand」를 읽었다(표준은 읽지 못했다). 땅에 닿는 쪽과 난방하지 않는 쪽, 공기층의 값은 거기 없어 채우지 않는다
 * - 부위에 직접 넣은 열관류율이 켜에서 낸 것보다 앞서고, 둘 다 없으면 파일에 적힌 것(ThermalTransmittance)을 쓴다. 어디서 온 것인지 늘 적는다
 * - 한계와 선형 열관류율(ψ)도 사용자가 넣는다: 법의 값은 나라와 해마다 다르다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다. 파일에는 적지 않는다
 */
import { uiText } from './screen';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.thermal';
/** 부위: 벽 · 지붕 · 바닥 · 창 · 문 · 유리벽 · 그 밖(벽면에 드러난 바닥판의 옆면과 기둥과 보) */
export const PARTS = ['wall', 'roof', 'floor', 'window', 'door', 'glass', 'edge'] as const;
export type Part = (typeof PARTS)[number];
export const PART_WORDS: Readonly<Record<Part, string>> = { wall: '벽', roof: '지붕', floor: '바닥', window: '창', door: '문', glass: '유리벽', edge: '드러난 바닥판과 기둥과 보' };
/** 부위의 이름에 적는 켜 사이의 공기층: 「공기층 50」(mm) */
const AIR = '공기층';
export const gapName = (thick: number): string => `${AIR} ${Math.round(thick * 1000)}`;
/**
 * 부위의 이름을 화면의 말로(125차). 이름에 든 앱의 말(「공기층 50」 · 「유리벽」)은 한국어로 담고 보일 때 옮긴다: 전에는 셈할 때의 화면 언어로 굳어, 언어를 바꾸면 넣은 열관류율의 열쇠가 맞지 않았고 맞춤 축척(joinerydlg.ts inKorean)이 언어마다 달랐다
 */
export function stackText(name: string): string {
  const air = uiText(AIR);
  return air === AIR ? name : name === '유리벽' ? uiText(name) : name.split(' + ').map((s) => (s.startsWith(`${AIR} `) ? air + s.slice(AIR.length) : s)).join(' + ');
}
/** 찬 쪽: 밖의 공기 · 땅 · 난방하지 않는 방 */
export const COLDS = ['air', 'ground', 'cool'] as const;
export type Cold = (typeof COLDS)[number];
export const COLD_WORDS: Readonly<Record<Cold, string>> = { air: '밖의 공기', ground: '땅', cool: '난방하지 않는 방' };
/** 표면 열저항의 칸: 안쪽은 열이 가는 쪽마다, 바깥쪽은 닿는 것마다 */
export const FILMS = ['wall', 'roof', 'floor', 'air', 'ground', 'cool'] as const;
export type Film = (typeof FILMS)[number];
export const FILM_WORDS: Readonly<Record<Film, string>> = { wall: '안쪽 — 벽', roof: '안쪽 — 지붕', floor: '안쪽 — 바닥', air: '바깥쪽 — 밖의 공기', ground: '바깥쪽 — 땅', cool: '바깥쪽 — 난방하지 않는 방' };
/** EN ISO 6946의 표(위의 근거) */
export const ISO_FILMS: Readonly<Partial<Record<Film, number>>> = { wall: 0.13, roof: 0.1, floor: 0.17, air: 0.04 };
/** 열이 새는 이음: 벽면에 드러난 바닥판의 옆면 · 밖으로 이어진 바닥판(발코니) · 드러난 기둥 · 드러난 보 · 창과 문의 둘레 */
export const SEAMS = ['slab', 'balcony', 'column', 'beam', 'frame'] as const;
export type Seam = (typeof SEAMS)[number];
export const SEAM_WORDS: Readonly<Record<Seam, string>> = { slab: '벽면에 드러난 바닥판의 옆면', balcony: '밖으로 이어진 바닥판', column: '벽면에 드러난 기둥', beam: '벽면에 드러난 보', frame: '창과 문의 둘레' };

export interface ThermSet {
  /** 재료의 이름마다 넣은 열전도율(W/(m·K)). 파일에 적힌 것보다 앞선다 */
  lambda?: Record<string, number>;
  /** 부위의 번호마다 넣은 열관류율(W/(m²·K)) */
  given?: Record<string, number>;
  film?: Partial<Record<Film, number>>;
  /** 공기층의 열저항(m²·K/W) */
  gap?: number;
  psi?: Partial<Record<Seam, number>>;
  limit?: Partial<Record<Part, number>>;
  /** 난방하지 않는 방의 이름에 든 말들(쉼표로 나눈 것) */
  cool?: string;
  /** 땅의 높이(파일의 층 높이와 같은 기준 — m). 없으면 0 */
  ground?: number;
}

/** 켜 하나. air면 공기층이다 */
export interface Layer {
  name: string;
  thick: number;
  air?: true;
  /** 바람이 지나는 공기층이라고 적혔다(IsVentilated — 113차) */
  flow?: true;
  /** 재료의 이름이 적히지 않았다 */
  bare?: true;
}
/** 재질의 이름을 견줄 꼴 */
export const plainStuff = (s: string): string => s.normalize('NFC').replace(/\s+/g, ' ').trim();
export interface Solved {
  u?: number;
  /** 넣은 값 · 켜에서 셈 · 파일에 적힘 */
  by?: 'given' | 'layers' | 'file';
  /** 켜에서 낸 값(다른 값을 쓰더라도). 표면 열저항까지 */
  made?: number;
  /** 열전도율을 모르는 재료들. 빈 글은 이름이 없는 것 */
  lacks: string[];
  /** 공기층의 열저항을 모른다 */
  gap?: true;
}
/** 켜들의 열관류율. 켜를 알 수 없으면(null) 넣은 것과 적힌 것만 본다 */
export function solve(layers: readonly Layer[] | null, of: { key: string; part: Part; cold: Cold }, set: ThermSet, known: ReadonlyMap<string, number>, said?: number): Solved {
  const lacks = new Set<string>();
  let gap = false;
  let r = filmOf(set, of.part) + filmOf(set, of.cold);
  for (const l of layers ?? []) {
    if (!(l.thick > 0)) continue;
    if (l.air) {
      if (set.gap === undefined) gap = true;
      else r += set.gap;
      continue;
    }
    const name = plainStuff(l.name);
    const k = l.bare ? undefined : (own(set.lambda, name) ?? known.get(name));
    if (k === undefined) lacks.add(l.bare ? '' : name);
    else r += l.thick / k;
  }
  const made = layers?.length && !lacks.size && !gap && r > 0 ? 1 / r : undefined;
  // 앞 판들은 화면 언어로 적은 이름을 열쇠로 담았다
  const given = own(set.given, of.key) ?? own(set.given, stackText(of.key));
  const [u, by] = given !== undefined ? ([given, 'given'] as const) : made !== undefined ? ([made, 'layers'] as const) : said !== undefined ? ([said, 'file'] as const) : [];
  return { ...(u === undefined ? {} : { u, by: by! }), ...(made === undefined ? {} : { made }), lacks: [...lacks], ...(gap ? { gap: true as const } : {}) };
}
const own = (of: Record<string, number> | undefined, key: string): number | undefined => (of && Object.hasOwn(of, key) ? of[key] : undefined);
/** 그 부위의 안쪽이나 그 찬 쪽의 표면 열저항. 넣지 않았으면 0 */
function filmOf({ film = {} }: ThermSet, at: Part | Cold): number {
  return film[at === 'air' || at === 'ground' || at === 'cool' ? at : at === 'roof' || at === 'floor' ? at : 'wall'] ?? 0;
}

const real = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const table = <K extends string>(x: unknown, keys?: readonly K[], least = 0): Record<K, number> | undefined => ((l) => (l.length ? (Object.fromEntries(l) as Record<K, number>) : undefined))(Object.entries(x && typeof x === 'object' ? x : {}).filter(([k, v]) => real(v) && v >= least && (!keys || keys.includes(k as K))));
/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function thermSetOf(x: unknown): ThermSet {
  const f = (x ?? {}) as Record<string, unknown>;
  const [lambda, given, film, psi, limit] = [table(f.lambda, undefined, 1e-9), table(f.given, undefined, 1e-9), table(f.film, FILMS), table(f.psi, SEAMS, -100), table(f.limit, PARTS, 1e-9)];
  const cool = typeof f.cool === 'string' ? f.cool.trim() : '';
  return { ...(lambda ? { lambda } : {}), ...(given ? { given } : {}), ...(film ? { film } : {}), ...(real(f.gap) && f.gap >= 0 ? { gap: f.gap } : {}), ...(psi ? { psi } : {}), ...(limit ? { limit } : {}), ...(cool ? { cool } : {}), ...(real(f.ground) ? { ground: f.ground } : {}) };
}
export function readTherm(): ThermSet {
  try {
    return thermSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepTherm(of: ThermSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
