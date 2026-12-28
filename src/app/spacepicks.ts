/**
 * 비워 둘 자리(121차)에서 파일마다 기억하는 것: 화면에서 고른 요소와, 사람이 고른 앞(기구의 네 옆 가운데 어느 것인지 — 옆마다 ExitBook 하나). 처음 연 파일의 것만 GlobalId로 남고, 겹친 파일의 것은 창을 닫을 때까지다
 */
import type { ExpressId } from '../contracts';
import type { CutHost } from './cutjobs';
import { FRONTS, SPACE_PICKS } from './spacebook';
import { ExitBook } from './walkbook';

type Host = Pick<CutHost, 'client' | 'index'>;
export const openPicks = (host: Host, ids: readonly ExpressId[]): Promise<ExitBook> => ExitBook.open(host, ids, SPACE_PICKS);

export class FrontBook {
  readonly sides = new Map<ExpressId, number>();
  private constructor(private readonly books: readonly ExitBook[]) {
    books.forEach((b, k) => b.picked.forEach((on, id) => on && this.sides.set(id, k)));
  }
  static async open(host: Host, ids: readonly ExpressId[]): Promise<FrontBook> {
    return new FrontBook(await Promise.all(FRONTS.map((at) => ExitBook.open(host, ids, at))));
  }
  /** 앞을 고른다. -1이면 지운다. 간직하지 못했으면 false */
  set(id: ExpressId, side: number): boolean {
    side < 0 ? this.sides.delete(id) : this.sides.set(id, side);
    return this.books.map((b, k) => (k === side || b.picked.has(id) ? b.set(id, k === side || undefined) : true)).every(Boolean);
  }
}
