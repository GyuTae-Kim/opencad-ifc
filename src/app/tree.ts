/**
 * 공간 트리 모델(순수, DOM 없음): ModelIndexData.tree의 typed array(부모·첫 자식·다음 형제 연결 목록) 위에
 * 펼침 상태, 보이는 줄 목록, id → 마디 찾기, 하위 요소 모으기를 둔다. 줄 수가 수십만이어도 배열 한 벌로 센다.
 */
import { TREE_SPACE, TREE_SPATIAL, type ExpressId, type ModelIndexData, type TypeCode } from '../contracts';

export type TreeData = ModelIndexData['tree'];

export class TreeModel {
  readonly size: number;
  readonly expanded: Uint8Array;
  readonly depth: Uint16Array;
  /** 보이는 줄(펼친 마디를 따라 내려간 차례의 마디 번호) */
  rows: Int32Array = new Int32Array(0);
  private readonly byId = new Map<ExpressId, number>();
  private readonly classNames: Map<TypeCode, string>;
  readonly roots: number[] = [];

  constructor(
    readonly t: TreeData,
    classes: ModelIndexData['classes'] = [],
  ) {
    this.size = t.ids.length;
    this.expanded = new Uint8Array(this.size);
    this.depth = new Uint16Array(this.size);
    this.classNames = new Map(classes.map((c) => [c.cls, c.name]));
    for (let i = 0; i < this.size; i++) {
      if (!this.byId.has(t.ids[i]!)) this.byId.set(t.ids[i]!, i);
      if (t.parent[i]! < 0) this.roots.push(i);
    }
    // 깊이: 뿌리부터 내려가며(부모가 뒤에 있어도 되게 쌓기로)
    const stack = [...this.roots];
    while (stack.length) {
      const n = stack.pop()!;
      for (let c = t.first[n]!; c >= 0; c = t.next[c]!) {
        this.depth[c] = this.depth[n]! + 1;
        stack.push(c);
      }
    }
    // 처음에는 층까지 보이게: 공간 마디(프로젝트·대지·건물)를 깊이 2까지 펼친다
    for (let i = 0; i < this.size; i++) if (t.flags[i]! & TREE_SPATIAL && this.depth[i]! <= 2 && !(t.flags[i]! & TREE_SPACE)) this.expanded[i] = 1;
    this.refresh();
  }

  /** 마디의 클래스 이름 */
  className(n: number): string {
    const c = this.t.cls[n]!;
    return this.classNames.get(c) ?? `#${c}`;
  }

  /** 줄에 보일 이름(이름이 비면 클래스 이름) */
  label(n: number): string {
    return this.t.names[n] || this.className(n);
  }

  hasChildren(n: number): boolean {
    return this.t.first[n]! >= 0;
  }

  children(n: number): number[] {
    const out: number[] = [];
    for (let c = this.t.first[n]!; c >= 0; c = this.t.next[c]!) out.push(c);
    return out;
  }

  nodeOf(id: ExpressId): number {
    return this.byId.get(id) ?? -1;
  }

  /** 보이는 줄 목록을 다시 센다(펼침이 바뀐 뒤) */
  refresh(): void {
    const out: number[] = [];
    const stack: number[] = [];
    for (let r = this.roots.length - 1; r >= 0; r--) stack.push(this.roots[r]!);
    while (stack.length) {
      const n = stack.pop()!;
      out.push(n);
      if (!this.expanded[n]) continue;
      const kids = this.children(n);
      for (let k = kids.length - 1; k >= 0; k--) stack.push(kids[k]!);
    }
    this.rows = Int32Array.from(out);
  }

  toggle(n: number, open = !this.expanded[n]): void {
    if (!this.hasChildren(n)) return;
    this.expanded[n] = open ? 1 : 0;
    this.refresh();
  }

  /** 조상을 모두 펼친다(그 마디가 보이게). 바뀌었으면 true */
  reveal(n: number): boolean {
    let changed = false;
    for (let p = this.t.parent[n]!; p >= 0; p = this.t.parent[p]!) {
      if (!this.expanded[p]) {
        this.expanded[p] = 1;
        changed = true;
      }
    }
    if (changed) this.refresh();
    return changed;
  }

  /** 보이는 줄에서 마디의 차례(-1 = 접힘 안) */
  rowOf(n: number): number {
    const r = this.rows;
    for (let i = 0; i < r.length; i++) if (r[i] === n) return i;
    return -1;
  }

  /** 마디와 그 아래 모든 요소 id(자신 포함) */
  subtreeIds(n: number): ExpressId[] {
    const out: ExpressId[] = [];
    const stack = [n];
    while (stack.length) {
      const m = stack.pop()!;
      out.push(this.t.ids[m]!);
      for (let c = this.t.first[m]!; c >= 0; c = this.t.next[c]!) stack.push(c);
    }
    return out;
  }

  /** 형제 수와 차례(ARIA setsize·posinset) */
  siblingInfo(n: number): [number, number] {
    const p = this.t.parent[n]!;
    const list = p >= 0 ? this.children(p) : this.roots;
    return [list.length, list.indexOf(n) + 1];
  }

  /** 클래스별 요소 id(class 목록의 고르기) */
  idsOfClass(cls: TypeCode): ExpressId[] {
    const out: ExpressId[] = [];
    for (let i = 0; i < this.size; i++) if (this.t.cls[i] === cls) out.push(this.t.ids[i]!);
    return out;
  }

  /** 마디의 클래스 번호(요소 id로) — 트리에 없으면 -1 */
  clsOf(id: ExpressId): number {
    const n = this.nodeOf(id);
    return n < 0 ? -1 : this.t.cls[n]!;
  }

  flagsOf(id: ExpressId): number {
    const n = this.nodeOf(id);
    return n < 0 ? 0 : this.t.flags[n]!;
  }

  /** 공간 마디가 아닌 요소 수(상태 막대) */
  elementCount(): number {
    let n = 0;
    for (let i = 0; i < this.size; i++) if (!(this.t.flags[i]! & TREE_SPATIAL)) n++;
    return n;
  }

  /** 이름을 바꾼다(편집 뒤 — 같은 요소가 여러 마디면 모두) */
  rename(names: ReadonlyMap<ExpressId, string>): void {
    for (let i = 0; i < this.size; i++) this.t.names[i] = names.get(this.t.ids[i]!) ?? this.t.names[i]!;
  }
}
