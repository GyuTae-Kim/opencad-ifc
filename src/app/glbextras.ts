/**
 * GLB에 담을 속성(61차)의 화면 쪽: 워커가 준 기록(ifc/model/extras.ts)을 모아 두고, 고른 마디들에 맞춰 형식·재질·분류의 번호를 매긴다.
 * 읽은 기록은 저장 창을 닫을 때까지 두어, 느는 크기를 말할 때 읽은 것을 저장할 때 다시 읽지 않는다
 */
import type { ExpressId, ExtrasPart, ExtrasRow } from '../contracts';

/** 한 번에 물을 요소 수(워커가 사이사이 다른 질의를 받게) */
const STEP = 256;

/** 고른 마디들에 더할 글(중괄호 없는 JSON 조각) */
export interface NodeExtras {
  of: ReadonlyMap<ExpressId, string>;
  /** 뿌리 마디에 둘 형식·재질·분류의 목록 */
  tables: string;
  /** 모두 더해 느는 바이트(뿌리 마디의 extras를 여는 글은 빼고) */
  bytes: number;
}

export class ExtrasBook {
  private readonly rows = new Map<ExpressId, ExtrasRow>();
  private readonly types = new Map<ExpressId, ExtrasRow>();
  /** 재질·분류의 글 → pool의 자리 */
  private readonly seats = new Map<string, number>();
  private readonly pool: string[] = [];

  constructor(private readonly ask: (ids: Uint32Array) => Promise<ExtrasPart>) {}

  missing(ids: Uint32Array): Uint32Array {
    return ids.filter((id) => !this.rows.has(id));
  }

  /** 아직 읽지 않은 것을 읽는다. tick은 읽은 수. 그만두면 false */
  async read(ids: Uint32Array, tick: (n: number) => void, off: () => boolean): Promise<boolean> {
    const left = this.missing(ids);
    for (let i = 0; i < left.length; i += STEP) {
      const some = left.slice(i, i + STEP);
      // 보낸 배열은 워커로 옮겨질 수 있어 사본을 준다
      const part = await this.ask(some.slice());
      if (off()) return false;
      const seats = part.pool.map((text) => {
        const had = this.seats.get(text);
        if (had !== undefined) return had;
        this.seats.set(text, this.pool.length);
        return this.pool.push(text) - 1;
      });
      const mine = (r: ExtrasRow): ExtrasRow => ({ ...r, materials: r.materials.map((k) => seats[k]!), classifications: r.classifications.map((k) => seats[k]!) });
      for (const [id, r] of part.types) if (!this.types.has(id)) this.types.set(id, mine(r));
      part.rows.forEach((r, k) => this.rows.set(some[k]!, mine(r)));
      tick(some.length);
    }
    return true;
  }

  /** 읽어 둔 마디들의 글. 번호는 처음 쓰인 차례다 */
  write(ids: Uint32Array): NodeExtras {
    const coder = new TextEncoder();
    const list = <K>(textOf: (key: K) => string): { at: (key: K) => number; texts: string[] } => {
      const seats = new Map<K, number>();
      const texts: string[] = [];
      return {
        texts,
        at: (key) => {
          let k = seats.get(key);
          if (k === undefined) {
            seats.set(key, (k = seats.size));
            texts[k] = textOf(key);
          }
          return k;
        },
      };
    };
    const materials = list((k: number) => this.pool[k]!);
    const classifications = list((k: number) => this.pool[k]!);
    const text = (r: ExtrasRow): string =>
      [r.text, r.type ? `"type":${types.at(r.type)}` : '', ...([['materials', materials, r.materials], ['classifications', classifications, r.classifications]] as const).map(([name, table, keys]) => (keys.length ? `"${name}":${JSON.stringify(keys.map(table.at))}` : ''))].filter(Boolean).join();
    const types = list((id: ExpressId): string => `{${text(this.types.get(id)!)}}`);
    const of = new Map<ExpressId, string>();
    let bytes = 0;
    for (const id of ids) {
      const r = this.rows.get(id);
      const t = r && text(r);
      if (!t) continue;
      of.set(id, t);
      // 앞에 붙는 쉼표 하나. 번호와 이름표는 ASCII다
      bytes += 1 + t.length - r.text.length + r.bytes;
    }
    const tables = Object.entries({ types, materials, classifications })
      .flatMap(([name, t]) => (t.texts.length ? [`"${name}":[${t.texts.join()}]`] : []))
      .join();
    return { of, tables, bytes: bytes + coder.encode(tables).length };
  }
}
