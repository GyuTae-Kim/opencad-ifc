/**
 * 살핀 간섭(44차): 두 요소의 GlobalId 짝과 살핀 때의 깊이(mm). 이 브라우저의 localStorage에만 두고 IFC·BCF에는 적지 않는다. 저장하는 CSV에는 적고, 고른 CSV의 것은 물은 뒤에만 더한다(46차).
 * 짝의 차례와 파일 이름은 보지 않아, 겹치는 차례를 바꾸거나 고쳐 다시 내보낸 파일이라도 GlobalId가 같으면 표시가 남는다.
 * 살핀 뒤 더 깊어진 짝은 살핀 것으로 치지 않는다 — 5 mm일 때 넘긴 것이 200 mm가 되어도 목록에서 빠지면 안 된다.
 */
import { LEAST } from './clash';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.clash-seen';
/** 떨어진 거리에서 살핀 짝(45차). 겹침을 살핀 것과 섞이지 않게 따로 둔다: 40 mm 떨어졌을 때 넘긴 짝이 부딪히면 다시 살펴야 한다. 적는 수는 거리에 -를 붙인 mm */
export const NEAR_KEY = 'opencad-ifc.near-seen';
/** 이만큼(mm)까지 깊어진 것은 다시 내보내며 생긴 반올림으로 본다 */
const DEEPER = LEAST * 1000;

export type SeenState = 'seen' | 'deeper' | null;

/** 두 GlobalId → 짝 열쇠. 하나라도 없으면 null(가리킬 것이 없다) */
export const pairKey = (a: string | undefined, b: string | undefined): string | null => (a && b ? (a < b ? `${a} ${b}` : `${b} ${a}`) : null);

export class SeenPairs {
  private pairs: Map<string, number>;
  /** 마지막 저장이 됐는가 */
  private kept = true;

  constructor(private readonly key = KEY) {
    this.pairs = this.read();
  }

  /** 저장된 것. 깨졌거나 읽을 수 없으면 빈 것 */
  private read(): Map<string, number> {
    try {
      const saved: unknown = JSON.parse(safeLocalStorage()?.getItem(this.key) ?? '{}');
      return new Map(Object.entries(saved ?? {}).filter((x): x is [string, number] => typeof x[1] === 'number'));
    } catch {
      return new Map();
    }
  }

  /** 살핀 때의 깊이(mm — 떨어진 짝이면 거리에 -를 붙인 수) */
  at(key: string | null): number | undefined {
    return key === null ? undefined : this.pairs.get(key);
  }

  /** depth는 지금 깊이(m — 떨어진 짝이면 거리에 -를 붙인 수) */
  state(key: string | null, depth: number): SeenState {
    const was = this.at(key);
    return was === undefined ? null : depth * 1000 > was + DEEPER ? 'deeper' : 'seen';
  }

  /** 살핌을 적거나(depth, m) 지운다(null). 저장하지 못했으면 false(이 창에서는 남는다) */
  set(key: string, depth: number | null): boolean {
    this.fresh();
    if (depth === null) this.pairs.delete(key);
    else this.pairs.set(key, Number((depth * 1000).toFixed(1)));
    return this.write();
  }

  /** 다른 곳에서 적은 표시(짝 열쇠 → 살핀 때의 mm)를 더한다. 이미 있는 표시는 바꾸지 않는다. 저장하지 못했으면 false */
  take(marks: ReadonlyMap<string, number>): boolean {
    this.fresh();
    for (const [key, mm] of marks) if (!this.pairs.has(key)) this.pairs.set(key, mm);
    return this.write();
  }

  /** 다른 탭이 그사이 적은 것을 덮지 않게 다시 읽는다. 저장하지 못해 이 창에만 있는 것도 남긴다 */
  private fresh(): void {
    if (this.kept) this.pairs = this.read();
  }

  private write(): boolean {
    try {
      const store = safeLocalStorage();
      store?.setItem(this.key, JSON.stringify(Object.fromEntries(this.pairs)));
      this.kept = !!store;
    } catch {
      this.kept = false;
    }
    return this.kept;
  }
}
