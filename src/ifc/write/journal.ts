/**
 * 편집 기록(되돌리기·다시 하기)과 편집 덧층.
 *
 * 원본 파일은 그대로 두고 편집은 덧층(OverlayState)에만 쌓는다:
 * - patched: 고친 원본 개체와 새로 만든 개체 → 지금 인자 원문 전체(RawArg[], 바이트 글자 — raw.ts)
 * - deleted: 지운 원본 개체 번호
 * - header: 고친 머리 개체(FILE_NAME·FILE_DESCRIPTION) 인자
 * 저장소(A)의 setOverlay(patched, deleted)에 그대로 넘길 수 있고(get·has가 편집을 보게), 쓰기(splice.ts)는 원본 인자와 견줘 바뀐 인자만 갈아 끼운다.
 * 원본과 같아진 개체는 덧층에서 빠지므로 모두 되돌리면 덧층이 비고 저장 바이트가 원본과 같다.
 *
 * 2dcad-viewer EditSession과 같은 틀: 작업(op)은 앞뒤 상태를 모두 담아 되돌리기가 곧 반대 작업이고,
 * 적용은 사본(fork)에 차례로 해 보고 하나라도 어긋나면 버린다(덧층이 반쯤 바뀐 채 남지 않게).
 */
import type { EditOp, RawArg, Transaction } from '../../contracts/edit';
import type { ExpressId } from '../../contracts/ids';
import { EditError } from './errors';

export type HeaderField = 'FILE_NAME' | 'FILE_DESCRIPTION';

/** 덧층의 개체 하나: 대문자 개체 이름, 지금 인자 원문 전체, 새로 만든 것인지 */
export interface OverlayEntity {
  readonly type: string;
  readonly args: readonly RawArg[];
  readonly created: boolean;
}

/** 원본 파일(덧층과 무관)에 대한 물음 */
export interface BaseSource {
  /** 원본 파일에 있는 번호인지 */
  isOriginal(id: ExpressId): boolean;
  /** 원본 개체 이름(대문자, 복합 인스턴스면 'COMPLEX'). 원본이 아니면 '' */
  baseType(id: ExpressId): string;
  /** 원본 인자 원문. 원본이 아니거나 고칠 수 없는 꼴(복합 인스턴스·인자 자리를 모름)이면 null */
  baseArgs(id: ExpressId): readonly RawArg[] | null;
  baseHeader(field: HeaderField): readonly RawArg[] | null;
}

export function sameArgs(a: readonly RawArg[] | null | undefined, b: readonly RawArg[] | null | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export class OverlayState {
  readonly patched: Map<ExpressId, OverlayEntity>;
  readonly deleted: Set<ExpressId>;
  readonly header: Map<HeaderField, readonly RawArg[]>;
  /** 작업을 적용할 때마다 늘어난다(읽기 쪽 캐시가 낡았는지 보려고) */
  version = 0;

  constructor(
    readonly src: BaseSource,
    from?: OverlayState,
  ) {
    this.patched = new Map(from?.patched);
    this.deleted = new Set(from?.deleted);
    this.header = new Map(from?.header);
  }

  fork(): OverlayState {
    return new OverlayState(this.src, this);
  }

  get empty(): boolean {
    return this.patched.size === 0 && this.deleted.size === 0 && this.header.size === 0;
  }

  exists(id: ExpressId): boolean {
    if (this.patched.has(id)) return true;
    if (this.deleted.has(id)) return false;
    return this.src.isOriginal(id);
  }

  /** 지금 개체(없으면 null). 고칠 수 없는 꼴의 원본이면 EditError */
  current(id: ExpressId): OverlayEntity | null {
    const p = this.patched.get(id);
    if (p) return p;
    if (this.deleted.has(id) || !this.src.isOriginal(id)) return null;
    const args = this.src.baseArgs(id);
    if (!args) throw new EditError('op.unpatchable', `#${id}: 고칠 수 없는 꼴의 개체입니다(복합 인스턴스 등)`, id);
    return { type: this.src.baseType(id), args, created: false };
  }

  /** 새로 만든 개체 번호의 최댓값(없으면 0) */
  maxCreated(): number {
    let m = 0;
    for (const [id, e] of this.patched) if (e.created && id > m) m = id;
    return m;
  }

  /** 작업 하나를 적용한다. 지금 상태와 맞지 않으면(앞 상태가 다름·없는 개체·있는 번호) EditError — 상태는 그대로 */
  apply(op: EditOp): void {
    switch (op.k) {
      case 'arg': {
        const cur = this.current(op.id);
        if (!cur) throw new EditError('op.missing', `#${op.id}: 고칠 개체가 없습니다`, op.id);
        if (!Number.isInteger(op.arg) || op.arg < 0 || op.arg >= cur.args.length) throw new EditError('op.arg', `#${op.id}: 인자 번호 ${op.arg}가 범위 밖입니다`, op.id);
        if (cur.args[op.arg] !== op.before) throw new EditError('op.conflict', `#${op.id}: 인자 ${op.arg}의 앞 상태가 맞지 않습니다`, op.id);
        const args = cur.args.slice();
        args[op.arg] = op.after;
        if (!cur.created && sameArgs(args, this.src.baseArgs(op.id))) this.patched.delete(op.id);
        else this.patched.set(op.id, { type: cur.type, args, created: cur.created });
        break;
      }
      case 'create': {
        if (this.exists(op.id)) throw new EditError('op.exists', `#${op.id}: 이미 있는 번호입니다`, op.id);
        const type = op.type.toUpperCase();
        if (this.src.isOriginal(op.id)) {
          // 지운 원본 되살리기(지우기의 되돌리기)
          if (this.src.baseType(op.id) !== type) throw new EditError('op.conflict', `#${op.id}: 원본과 개체 이름이 다릅니다`, op.id);
          this.deleted.delete(op.id);
          if (!sameArgs(op.args, this.src.baseArgs(op.id))) this.patched.set(op.id, { type, args: op.args.slice(), created: false });
        } else this.patched.set(op.id, { type, args: op.args.slice(), created: true });
        break;
      }
      case 'delete': {
        const cur = this.current(op.id);
        if (!cur) throw new EditError('op.missing', `#${op.id}: 지울 개체가 없습니다`, op.id);
        if (cur.type !== op.type.toUpperCase() || !sameArgs(cur.args, op.args)) throw new EditError('op.conflict', `#${op.id}: 지울 개체의 상태가 맞지 않습니다`, op.id);
        this.patched.delete(op.id);
        if (!cur.created) this.deleted.add(op.id);
        break;
      }
      case 'header': {
        const base = this.src.baseHeader(op.field);
        const cur = this.header.get(op.field) ?? base;
        if (!sameArgs(cur, op.before)) throw new EditError('op.conflict', `${op.field}: 앞 상태가 맞지 않습니다`);
        if (sameArgs(op.after, base)) this.header.delete(op.field);
        else this.header.set(op.field, op.after.slice());
        break;
      }
    }
    this.version++;
  }
}

/** 반대 작업 */
export function invertOp(op: EditOp): EditOp {
  switch (op.k) {
    case 'arg':
      return { k: 'arg', id: op.id, arg: op.arg, before: op.after, after: op.before };
    case 'create':
      return { k: 'delete', id: op.id, type: op.type, args: op.args };
    case 'delete':
      return { k: 'create', id: op.id, type: op.type, args: op.args };
    case 'header':
      return { k: 'header', field: op.field, before: op.after, after: op.before };
  }
}

/** 작업 목록을 되돌리는 작업 목록(거꾸로 차례) */
export function inverseOps(ops: readonly EditOp[]): EditOp[] {
  const out: EditOp[] = [];
  for (let i = ops.length - 1; i >= 0; i--) out.push(invertOp(ops[i]!));
  return out;
}

export interface JournalChange {
  dir: 'do' | 'undo' | 'redo';
  tx: Transaction;
  overlay: OverlayState;
}

/** 되돌리기 기록 상한(넘으면 오래된 것부터 버린다 — 덧층에는 편집이 그대로 남는다) */
const UNDO_LIMIT = 500;

/** 기록 한 칸: 거래와, 그 거래까지 적용한 상태의 번호(확정할 때마다 새 번호 — 되돌렸다 다시 해도 같다) */
interface Step extends Transaction {
  readonly rev: number;
}

export class EditJournal {
  private state: OverlayState;
  private readonly undoStack: Step[] = [];
  private readonly redoStack: Step[] = [];
  /** 다 되돌린 상태의 번호(0 = 연 파일. 상한을 넘겨 버린 거래가 있으면 그 거래까지의 상태) */
  private floor = 0;
  private lastRev = 0;
  /**
   * 디스크에 있는 상태의 번호(0 = 연 파일). 24차: 전에는 되돌리기 깊이로 견주어, 저장한 고침을 되돌리고 다른 것을 고치면
   * 깊이가 같다고 저장한 것으로 알았다
   */
  private savedRev = 0;
  /** 덧층이 바뀐 뒤(확정·되돌리기·다시 하기) */
  onChange?: (change: JournalChange) => void;

  constructor(
    src: BaseSource,
    private readonly limit = UNDO_LIMIT,
  ) {
    this.state = new OverlayState(src);
  }

  /** 확정된 덧층(읽기 전용으로 쓴다 — 고치려면 fork) */
  get overlay(): OverlayState {
    return this.state;
  }

  /** 지금 상태의 번호 */
  get rev(): number {
    return this.peekUndo()?.rev ?? this.floor;
  }

  get dirty(): boolean {
    return this.rev !== this.savedRev;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  canRedo(): boolean {
    return this.redoStack.length > 0;
  }
  peekUndo(): Step | undefined {
    return this.undoStack[this.undoStack.length - 1];
  }
  peekRedo(): Step | undefined {
    return this.redoStack[this.redoStack.length - 1];
  }
  /** 되돌릴 수 있는 거래들(오래된 것부터) */
  history(): readonly Transaction[] {
    return this.undoStack;
  }

  /** 작업들을 사본에 적용해 본다. 어긋나면 그 오류, 맞으면 null */
  validate(ops: readonly EditOp[]): EditError | null {
    try {
      this.run(ops);
      return null;
    } catch (e) {
      if (e instanceof EditError) return e;
      throw e;
    }
  }

  /** 사본에 모두 적용한 뒤 바꿔 끼운다(원자적). 어긋나면 EditError, 덧층·기록은 그대로 */
  private run(ops: readonly EditOp[]): OverlayState {
    const next = this.state.fork();
    for (const op of ops) next.apply(op);
    return next;
  }

  commit(tx: Transaction): void {
    if (!tx.ops.length) return;
    this.state = this.run(tx.ops);
    this.undoStack.push({ label: tx.label, ops: tx.ops.slice(), elements: tx.elements.slice(), rev: ++this.lastRev });
    if (this.undoStack.length > this.limit) this.floor = this.undoStack.shift()!.rev;
    this.redoStack.length = 0;
    this.onChange?.({ dir: 'do', tx, overlay: this.state });
  }

  undo(): Transaction | null {
    const tx = this.peekUndo();
    if (!tx) return null;
    // 되돌리기가 어긋나면 덧층도 기록도 그대로 둔다
    this.state = this.run(inverseOps(tx.ops));
    this.undoStack.pop();
    this.redoStack.push(tx);
    this.onChange?.({ dir: 'undo', tx, overlay: this.state });
    return tx;
  }

  redo(): Transaction | null {
    const tx = this.peekRedo();
    if (!tx) return null;
    this.state = this.run(tx.ops);
    this.redoStack.pop();
    this.undoStack.push(tx);
    this.onChange?.({ dir: 'redo', tx, overlay: this.state });
    return tx;
  }

  /** 이 번호의 상태를 디스크에 썼다(그 사이 더 고쳤으면 고친 채로 남는다) */
  markSaved(rev = this.rev): void {
    this.savedRev = rev;
  }
}
