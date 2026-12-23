/**
 * IFC 쓰기 모듈(E): 편집 명령 적용·되돌리기·바이트를 지키는 저장.
 *
 * 워커가 파일을 열 때 저장소(A)와 원본 바이트로 Writer를 하나 만들고, 'edit'·'undo'·'redo'·'save' 알림을 그대로 넘긴다.
 * 편집은 덧층(journal.ts)에만 쌓이고, 저장소에 setOverlay가 있으면 바뀔 때마다 넘겨 get·has가 편집을 보게 한다.
 * 저장은 원본 바이트를 옮기며 고친 곳만 바꾼다(splice.ts) — 편집 없이 저장하거나 모두 되돌리면 원본과 바이트가 같다.
 */
import type { ChangeSummary, EditCommand, RawArg, SaveReport, Transaction } from '../../contracts/edit';
import type { ExpressId, ModelId } from '../../contracts/ids';
import type { EntityStore } from '../../contracts/store';
import { nameOf } from '../model/util';
import { buildTransaction } from './commands';
import { strRaw } from './encode';
import { newGuid } from './guid';
import { EditJournal, type HeaderField, type OverlayEntity, type OverlayState } from './journal';
import { APP_NAME, OwnerHistories, ownerHistoryMode, type SessionUser } from './ownerhistory';
import { joinParts, splice } from './splice';
import { changeLines, summarizeChanges, validateOutput, type ChangeOverview } from './validate';
import { FileBase, ModelView, TxBuilder } from './view';
import { zipEntryName, zipStored } from './zip';

export { EditError } from './errors';
export { encodeStepString, formatInteger, formatReal, formatValue, strRaw, refRaw, refListRaw, enumRaw, optStrRaw } from './encode';
export { compressGuid, expandGuid, isValidGuid, newGuid, GUID_CHARS } from './guid';
export { EditJournal, OverlayState, invertOp, inverseOps, type BaseSource, type HeaderField, type JournalChange, type OverlayEntity } from './journal';
export { OwnerHistories, ownerHistoryMode, type OwnerHistoryMode, type SessionUser } from './ownerhistory';
export { parseRaw, rawToBytes, bytesToRaw } from './raw';
export { splice, joinParts, type SpliceResult } from './splice';
export { validateOutput, danglingRefs, summarizeChanges, changeLines, type ChangeOverview } from './validate';
export { FileBase, ModelView, TxBuilder, buildArgs } from './view';
export { zipStored, zipEntryName, crc32 } from './zip';
export { buildTransaction } from './commands';

/** 쓰기 모듈 판(FILE_NAME 전처리기 판·IfcApplication.Version) */
export const WRITER_VERSION = '0.1.0';

/**
 * 저장소가 편집 덧층을 받는 고리(contracts 밖 — A가 구현하면 쓴다).
 * patched: 고친 원본·새 개체 → 개체 이름(대문자)과 인자 원문 전체(바이트 글자: 한 글자 = 원본 한 바이트, 새 글은 ASCII).
 * deleted: 지운 원본 번호. 두 값은 쓰기 쪽이 다음 편집 때 새로 만들어 넘기므로 저장소가 그대로 쥐고 있어도 된다
 */
export interface OverlayTarget {
  setOverlay(patched: ReadonlyMap<ExpressId, OverlayEntity>, deleted: ReadonlySet<ExpressId>): void;
}

export interface WriterOptions {
  model?: ModelId;
  /** 원본 파일 이름(.ifczip 안 이름에 쓴다) */
  fileName?: string;
  /** IfcApplication.Version·FILE_NAME 전처리기 판 */
  appVersion?: string;
  /** 지금 시각(ms). 시험에서 고정한다 */
  now?: () => number;
  /** 새 GlobalId 만들기. 시험에서 고정한다 */
  newGuid?: () => string;
  /** 고친 사람(IfcOwnerHistory). 없으면 파일의 첫 사용자 */
  user?: SessionUser;
}

export interface SaveOptions {
  /** FILE_NAME의 time_stamp와 preprocessor_version만 지금 값으로 바꾼다 */
  touchHeader?: boolean;
  /** .ifczip(STORE ZIP)로 */
  zip?: boolean;
  /** 다시 읽어 검사(기본 참). 편집이 없으면 하지 않는다 */
  validate?: boolean;
}

function timeStamp(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

const clock = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class Writer {
  readonly journal: EditJournal;
  readonly base: FileBase;
  private readonly oh: OwnerHistories;
  private readonly baseMaxId: number;
  /** 편집 전 개체 수 — 덧층을 받은 저장소의 count는 편집을 따라 바뀌어 저장 검사의 기준으로 쓰지 않는다 */
  private readonly baseCount: number;
  private readonly now: () => number;
  private readonly appVersion: string;

  constructor(
    readonly store: EntityStore,
    readonly bytes: Uint8Array,
    readonly opts: WriterOptions = {},
  ) {
    this.base = new FileBase(store, bytes);
    this.journal = new EditJournal(this.base);
    this.baseMaxId = store.maxId;
    this.baseCount = store.count;
    this.now = opts.now ?? Date.now;
    this.appVersion = opts.appVersion ?? WRITER_VERSION;
    this.oh = new OwnerHistories(ownerHistoryMode(store), { now: this.now, appVersion: this.appVersion, user: opts.user });
    this.journal.onChange = (ch) => (store as Partial<OverlayTarget>).setOverlay?.(ch.overlay.patched, ch.overlay.deleted);
  }

  get dirty(): boolean {
    return this.journal.dirty;
  }
  get overlay(): OverlayState {
    return this.journal.overlay;
  }
  canUndo(): boolean {
    return this.journal.canUndo();
  }
  canRedo(): boolean {
    return this.journal.canRedo();
  }

  private summary(tx: Transaction): ChangeSummary {
    const s: ChangeSummary = {
      model: this.opts.model ?? 0,
      label: tx.label,
      elements: tx.elements.slice(),
      dirty: this.journal.dirty,
      undo: this.journal.peekUndo()?.label,
      redo: this.journal.peekRedo()?.label,
    };
    // 바뀐 이름은 여기서 한 번에 준다(25차 — 전에는 화면이 요소마다 물어 앞 200개까지만 새 이름이었다)
    const v = this.view();
    const names = new Map<ExpressId, string>();
    for (const o of tx.ops) if (o.k === 'arg' && (o.arg === v.attrIndex(o.id, 'Name') || o.arg === v.attrIndex(o.id, 'LongName'))) names.set(o.id, nameOf(this.store, o.id));
    if (names.size) s.names = names;
    return s;
  }

  /** 편집 명령 하나를 적용한다. 틀린 명령은 EditError를 던지고 아무것도 바꾸지 않는다. 대상 일부만 고칠 수 없으면 나머지를 고치고 skipped로 알린다. 바뀔 것이 없으면 기록에 남기지 않는다 */
  apply(cmd: EditCommand): ChangeSummary {
    const b = new TxBuilder(this.store, this.journal.overlay, this.baseMaxId, this.opts.newGuid ?? newGuid);
    const tx = buildTransaction(b, this.oh, cmd);
    this.journal.commit(tx);
    const s = this.summary(tx);
    if (tx.skipped) s.skipped = tx.skipped;
    return s;
  }

  undo(): ChangeSummary | null {
    const tx = this.journal.undo();
    return tx ? this.summary(tx) : null;
  }

  redo(): ChangeSummary | null {
    const tx = this.journal.redo();
    return tx ? this.summary(tx) : null;
  }

  /** save가 준 번호(rev)의 파일을 디스크에 썼다 — 이것을 불러야 저장한 것으로 친다 */
  markSaved(rev?: number): void {
    this.journal.markSaved(rev);
  }

  /** 지금 덧층을 읽는 보기(화면 질의·시험) */
  view(): ModelView {
    return new ModelView(this.store, this.journal.overlay);
  }

  /** 저장 전 요약 */
  changes(): ChangeOverview {
    return summarizeChanges(this.view(), this.journal.history());
  }
  changeLines(): string[] {
    return changeLines(this.changes());
  }

  /** 쓸 머리 인자. touch면 FILE_NAME의 시각과 전처리기를 지금 것으로 */
  headerArgs(touch: boolean): Map<HeaderField, readonly RawArg[]> {
    const header = new Map<HeaderField, readonly RawArg[]>(this.journal.overlay.header);
    const cur = touch && (header.get('FILE_NAME') ?? this.base.baseHeader('FILE_NAME'));
    if (cur && cur.length >= 5) {
      const next = cur.slice();
      next[1] = strRaw(timeStamp(this.now()));
      next[4] = strRaw(`${APP_NAME} ${this.appVersion}`);
      header.set('FILE_NAME', next);
    }
    return header;
  }

  /**
   * 저장할 파일을 만든다. 만들기만 한 것은 저장이 아니다(24차 — 전에는 여기서 저장한 것으로 표시해, 공유용 HTML을 만들거나 저장 창을 닫은 뒤
   * 다른 것을 고쳤다 되돌리면 저장하지 않은 고침이 「고친 내용 없음」이 되었다). rev는 이 파일에 든 상태의 번호
   */
  async save(opts: SaveOptions = {}): Promise<{ blob: Blob; report: SaveReport; rev: number }> {
    const t0 = clock();
    const rev = this.journal.rev;
    const ov = this.journal.overlay;
    const sp = splice(this.base, ov, this.headerArgs(!!opts.touchHeader));
    const problems = sp.problems.slice();
    if (this.store.truncated) problems.push({ code: 'source.truncated', message: '원본 파일이 잘려 있어 저장한 파일도 끝이 온전하지 않을 수 있습니다' });
    if (opts.validate !== false && !ov.empty) problems.push(...validateOutput({ output: joinParts(sp.parts, sp.bytes), store: this.store, overlay: ov, baseCount: this.baseCount, source: this.bytes }));
    const parts = opts.zip ? zipStored(zipEntryName(this.opts.fileName), sp.parts, new Date(this.now())) : sp.parts;
    const blob = new Blob(parts as BlobPart[], { type: opts.zip ? 'application/zip' : 'application/x-step' });
    const report: SaveReport = { bytes: blob.size, created: sp.created, modified: sp.modified, deleted: sp.deleted, problems, ms: Math.round(clock() - t0) };
    return { blob, report, rev };
  }
}
