/**
 * 살핀 간섭(44차): 두 요소의 GlobalId 짝과 살핀 때의 깊이(mm). 이 브라우저의 localStorage에만 두고 IFC·BCF에는 적지 않는다. 저장하는 CSV에는 적고, 고른 CSV의 것은 물은 뒤에만 더한다(46차).
 * 짝의 차례와 파일 이름은 보지 않아, 겹치는 차례를 바꾸거나 고쳐 다시 내보낸 파일이라도 GlobalId가 같으면 표시가 남는다.
 * 살핀 뒤 더 깊어진 짝은 살핀 것으로 치지 않는다 — 5 mm일 때 넘긴 것이 200 mm가 되어도 목록에서 빠지면 안 된다.
 * 51차까지는 속 빈 설비의 깊이를 살의 두께로 적기도 했다. 52차부터 속이 찬 것으로 잰 깊이는 따로 두고(FULL_KEY), 앞의 표시는 그때의 셈(clash.ts raw)과 견줘 셈이 바뀐 것만으로 「살핀 뒤 깊어짐」이 되지 않게 한다
 */
import { LEAST } from './clash';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.clash-seen';
/** 속이 찬 것으로 잰 깊이로 살핀 짝(52차) */
export const FULL_KEY = 'opencad-ifc.clash-seen-full';
/** 떨어진 거리에서 살핀 짝(45차). 겹침을 살핀 것과 섞이지 않게 따로 둔다: 40 mm 떨어졌을 때 넘긴 짝이 부딪히면 다시 살펴야 한다. 적는 수는 거리에 -를 붙인 mm */
export const NEAR_KEY = 'opencad-ifc.near-seen';
/** 이만큼(mm)까지 깊어진 것은 다시 내보내며 생긴 반올림으로 본다 */
const DEEPER = LEAST * 1000;

export type SeenState = 'seen' | 'deeper' | null;

/** 두 GlobalId → 짝 열쇠. 하나라도 없으면 null(가리킬 것이 없다) */
export const pairKey = (a: string | undefined, b: string | undefined): string | null => (a && b ? (a < b ? `${a} ${b}` : `${b} ${a}`) : null);

export class SeenPairs {
  private pairs = new Map<string, number>();
  private full = new Map<string, number>();
  /** 마지막 저장이 됐는가 */
  private kept = true;

  constructor(private readonly key = KEY) {
    this.fresh();
  }

  /** 저장된 것. 깨졌거나 읽을 수 없으면 빈 것 */
  private read(key: string): Map<string, number> {
    try {
      const saved: unknown = JSON.parse(safeLocalStorage()?.getItem(key) ?? '{}');
      return new Map(Object.entries(saved ?? {}).filter((x): x is [string, number] => typeof x[1] === 'number'));
    } catch {
      return new Map();
    }
  }

  /** 살핀 때의 깊이(mm — 떨어진 짝이면 거리에 -를 붙인 수). 지금 깊이(depth, m)와 옛 셈의 깊이(raw)를 주면, 살의 두께로 적힌 옛 표시를 지금 셈으로 옮긴다 */
  at(key: string | null, depth = 0, raw = depth): number | undefined {
    if (key === null) return undefined;
    const old = this.pairs.get(key);
    // 옛 표시가 지금 살의 두께와 다르면 그때도 속이 찬 것으로 잰 것이거나 그 뒤에 달라진 것이라 그대로 둔다
    return this.full.get(key) ?? (old === undefined || Math.abs(old - raw * 1000) > DEEPER ? old : Number((old + (depth - raw) * 1000).toFixed(1)));
  }

  /** depth는 지금 깊이(m — 떨어진 짝이면 거리에 -를 붙인 수), raw는 옛 셈의 깊이 */
  state(key: string | null, depth: number, raw = depth): SeenState {
    const was = this.at(key, depth, raw);
    return was === undefined ? null : depth * 1000 > was + DEEPER ? 'deeper' : 'seen';
  }

  /** 살핌을 적거나(depth, m) 지운다(null). full이면 속이 찬 것으로 잰 깊이다. 저장하지 못했으면 false(이 창에서는 남는다) */
  set(key: string, depth: number | null, full = false): boolean {
    this.fresh();
    this.pairs.delete(key);
    this.full.delete(key);
    if (depth !== null) (full ? this.full : this.pairs).set(key, Number((depth * 1000).toFixed(1)));
    return this.write();
  }

  /** 다른 곳에서 적은 표시(짝 열쇠 → 살핀 때의 mm)를 더한다. full이면 속이 찬 것으로 재는 앱이 적은 것이다. 이미 있는 표시는 바꾸지 않는다. 저장하지 못했으면 false */
  take(marks: ReadonlyMap<string, number>, full = false): boolean {
    this.fresh();
    const into = full && this.key === KEY ? this.full : this.pairs;
    for (const [key, mm] of marks) if (this.at(key) === undefined) into.set(key, mm);
    return this.write();
  }

  /** 다른 탭이 그사이 적은 것을 덮지 않게 다시 읽는다. 저장하지 못해 이 창에만 있는 것도 남긴다 */
  private fresh(): void {
    if (!this.kept) return;
    this.pairs = this.read(this.key);
    if (this.key === KEY) this.full = this.read(FULL_KEY);
  }

  private write(): boolean {
    try {
      const store = safeLocalStorage();
      store?.setItem(this.key, JSON.stringify(Object.fromEntries(this.pairs)));
      if (this.key === KEY && (this.full.size || store?.getItem(FULL_KEY))) store?.setItem(FULL_KEY, JSON.stringify(Object.fromEntries(this.full)));
      this.kept = !!store;
    } catch {
      this.kept = false;
    }
    return this.kept;
  }
}
