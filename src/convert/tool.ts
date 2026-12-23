/**
 * IFC CSV 변환 쪽 화면의 몸(STEP·SKP 앱 도구 쪽 convert/tool.ts와 같은 꼴): 쪽 HTML의 정적 틀(설정 고르기·끌어 놓기·결과 칸)에 붙어 결과 목록과 상태 글만 만든다.
 * 제목·안내·자주 묻는 질문은 HTML에 그대로 있다(검색에 잡히게 — 스크립트로 그리지 않는다). 설정·결과 줄의 요약은 ToolSpec이 준다.
 *
 * - 설정 고르기: 목록이 있는 동안 다른 설정을 고르면 「다시 …」 단추(#cv-rerun)가 보인다(고르기만 바꿔도 다시 처리하지 않게 — 누를 때만).
 *   설정이 틀렸으면(읽지 못한 경로·빈 열 — check) 넣기·다시 처리를 하지 않고 설정 칸 아래(#cv-spec-msg, role=alert)에 앱 대화 상자와 같은 글을 알린다.
 * - 파일 넣기: 고르기 단추·끌어 놓기(쪽 어디든). 차례로 처리한다(queue.ts). 목록 하나는 설정 하나(queue.target) — 처음 넣을 때 고른 설정.
 * - 결과: 파일마다 진행·완료·실패(앱 열기 알림과 같은 글 — rules.ts), 내려받기. 「모두 ZIP으로 받기」는 다 끝난 뒤에(같은 이름은 「이름(2)」).
 *   읽을 때 난 경고(spec.notes)는 「완료」 줄 아래에 모두 보인다(경고가 있어도 결과는 만들었다).
 * - 화면 글은 한국어 원문이고 번역층(app/i18n.ts)이 화면 언어로 옮긴다. 파일 이름·크기는 translate="no" 마디에 따로 둔다.
 * - 알림: 상태 칸(role=status, 처음부터 빈 채 붙어 있음)은 시작과 끝만 알린다(파일마다 알리지 않는다). 오류 칸(role=alert)은 ZIP 실패만.
 * - 내려받기는 앱의 내려받기 길(app/dom.ts download — 앱 save.ts가 저장 창을 쓰지 못할 때 쓰는 길). 여러 파일을 받으니 파일마다 저장 창을 띄우지 않는다.
 */
import { beginOpen, type ExportFormat, trackExport } from 'opencad-site-kit/analytics';
import { download as saveBlob, h } from '../app/dom';
import { fmtBytes, fmtCount } from '../app/format';
import { uiText } from '../app/screen';
import type { FileAdmit, FileQueue, Job, QueueHooks } from './queue';
import { BIG_FILE_BYTES, bigFileNote, type Failure, readBytes, ZIP_TOO_LARGE, zipEntryNames } from './rules';

/** 결과: 내려받을 Blob과 저장 이름 */
export interface ToolResult {
  blob: Blob;
  name: string;
}

/** 결과 줄 아래의 경고 하나: 글(옮김)·개수·파일 글(옮기지 않음) */
export interface ToolNote {
  text: string;
  count?: number;
  detail?: string;
  /** 경고가 아니라 알리는 글이다(「경고」를 붙이지 않는다) */
  plain?: true;
}

/** 쪽마다 다른 것 */
export interface ToolSpec<T, R extends ToolResult> {
  /** 쪽 이름(쪽 HTML과 어긋난 개발 오류 글) */
  page: string;
  /** 차례 만들기 — 화면이 고리(그리기·방문 통계)를 준다 */
  queue(hooks: QueueHooks<R>, admit?: FileAdmit): FileQueue<T, R>;
  /** 읽기 전 거르기(앱이 여는 확장자) */
  admit?: FileAdmit;
  /** 지금 고른 설정 */
  selected(): T;
  /** 두 설정이 같은가(목록의 설정과 다르면 「다시 …」 단추) */
  same(a: T, b: T): boolean;
  /** 설정이 틀렸으면 알릴 글(넣기·다시 처리를 하지 않는다), 맞으면 null */
  check?(target: T): string | null;
  /** 맞는 설정에서도 알릴 글(표를 만들며 뺀 것 등), 없으면 null */
  remark?(target: T): string | null;
  /** 설정 칸의 입력(바뀌면 「다시 …」 단추를 다시 본다). 「설정 바꾸기」가 고른 것(없으면 첫 칸)으로 초점을 옮긴다 */
  inputs: readonly HTMLInputElement[];
  /** 결과 칸 제목(글 조각 — 옮길 낱말은 마디를 나눈다) */
  title(target: T): (string | Node)[];
  /** 결과 줄의 옮기는 요약(「12줄 · 요소 34개」 — 번역층이 옮긴다) */
  summary?(result: R): string;
  /** 결과 줄의 옮기지 않는 글(크기) */
  meta(result: R): string;
  /** 결과 줄 아래에 보일 경고(읽을 때 난 것 — 없으면 빈 배열) */
  notes?(result: R): readonly ToolNote[];
  /** 「모두 ZIP으로 받기」 파일 이름 */
  zipName(target: T): string;
  /** 방문 통계의 내보낸 형식 */
  format(target: T): ExportFormat;
  /** 다시 처리·목록 비우기로 돌던 일을 버릴 때(워커의 해석을 멈춘다 — 결과는 차례가 이미 버린다) */
  abort?(): void;
  /** 기다리는 파일을 다 돌았을 때(워커를 놓는다) */
  idle?(): void;
}

export interface FileTool<T, R extends ToolResult> {
  readonly queue: FileQueue<T, R>;
  dispose(): void;
}

interface Row {
  li: HTMLLIElement;
  nameId: string;
  /** 요약(옮김)·글(옮기지 않음) */
  sum: HTMLElement;
  sep: HTMLElement;
  meta: HTMLElement;
  state: HTMLElement;
  action: HTMLElement;
  extra: HTMLElement;
  /** 그린 상태(바뀔 때만 칸을 다시 만든다 — 진행은 막대 값만) */
  shown?: Job<unknown>['state'];
  bar?: HTMLProgressElement;
  /** 큰 파일 안내 */
  note?: HTMLElement;
  /** 실패 글(화면 언어를 바꾸면 다시 쓴다) */
  error?: HTMLElement;
}

/** 마지막으로 쓴 원문(번역층이 옮긴 뒤의 보이는 글과 견주지 않는다) */
const written = new WeakMap<HTMLElement, string>();
/** 원문이 바뀔 때만 쓴다(진행마다 같은 글을 다시 넣어 번역층·화면 낭독기를 깨우지 않게) */
function setText(el: HTMLElement, text: string): void {
  if (written.get(el) === text) return;
  written.set(el, text);
  el.textContent = text;
}

/** 쪽 HTML의 칸(없으면 쪽 HTML과 어긋난 개발 오류 — 화면 글이 아니다) */
export function need<T extends Element>(root: ParentNode, selector: string, page: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`${page}: missing ${selector}`);
  return el;
}

/** 경고 한 줄: 「경고」·글(번역층이 옮긴다), 개수·파일 글(이름 등 — 옮기지 않고 방향을 가둔다) */
function noteRow(n: ToolNote): HTMLLIElement {
  const li = h('li', {}, ...(n.plain ? [] : [h('b', {}, '경고'), ' ']), h('span', {}, n.text));
  if (n.count !== undefined) li.append(' ', h('span', { class: 'cv-file-warn-count', translate: 'no' }, fmtCount(n.count)));
  if (n.detail) li.append(' ', h('span', { class: 'cv-file-warn-detail', translate: 'no', dir: 'auto' }, n.detail));
  return li;
}

/** 파일 끝 확장자(방문 통계 file_format — 이름 자체는 보내지 않는다. IFC가 아니면 공용 통계가 other로) */
const extOf = (name: string): string => name.split('.').pop() ?? 'other';

export function mountFileTool<T, R extends ToolResult>(root: HTMLElement, spec: ToolSpec<T, R>): FileTool<T, R> {
  const get = <E extends Element>(selector: string) => need<E>(root, selector, spec.page);
  const rerunBox = get<HTMLElement>('#cv-rerun-box');
  const rerun = get<HTMLButtonElement>('#cv-rerun');
  const specMsg = get<HTMLElement>('#cv-spec-msg');
  const drop = get<HTMLElement>('#cv-drop');
  const pick = get<HTMLButtonElement>('#cv-pick');
  const input = get<HTMLInputElement>('#cv-input');
  const status = get<HTMLElement>('#cv-status');
  const results = get<HTMLElement>('#cv-results');
  const title = get<HTMLElement>('#cv-results-title');
  const change = get<HTMLButtonElement>('#cv-change');
  const list = get<HTMLUListElement>('#cv-files');
  const alert = get<HTMLElement>('#cv-alert');
  const zip = get<HTMLButtonElement>('#cv-zip');
  const more = get<HTMLButtonElement>('#cv-more');
  const clear = get<HTMLButtonElement>('#cv-clear');
  const rows = new Map<number, Row>();
  let zipping = false;

  const announce = (text: string) => {
    status.textContent = text;
  };

  const queue = spec.queue(
    {
      // 파일 하나가 열기 하나(방문 통계) — 해석은 됐지만 표가 빈 것은 열기는 됐다(앱도 그 파일을 연다)
      begin: (job) => {
        const attempt = beginOpen('local', extOf(job.file.name));
        return (failure?: Failure) => (failure && !failure.opened ? attempt.error(failure.kind) : attempt.success());
      },
      change: (job) => (job ? paint(job) : paintAll()),
      idle: () => {
        paintActions();
        spec.idle?.();
        const n = queue.jobs.length;
        if (!n) return;
        const done = queue.jobs.filter((j) => j.state === 'done').length;
        if (done === n) announce(`파일 ${fmtCount(n)}개를 모두 변환했습니다.`);
        else if (!done) announce(`파일 ${fmtCount(n)}개를 모두 변환하지 못했습니다.`);
        else announce(`파일 ${fmtCount(n)}개 가운데 ${fmtCount(done)}개를 변환했고 ${fmtCount(n - done)}개는 변환하지 못했습니다.`);
      },
    },
    spec.admit,
  );

  // ---- 설정 고르기
  const paintPicker = () => {
    rerunBox.hidden = !queue.jobs.length || spec.same(spec.selected(), queue.target);
  };
  /** 지금 고른 설정(틀렸으면 설정 칸 아래에 알리고 null). 맞아도 알릴 것이 있으면 같은 칸에 알린다 */
  const checked = (): T | null => {
    const target = spec.selected();
    const problem = spec.check?.(target) ?? null;
    specMsg.textContent = problem ?? spec.remark?.(target) ?? '';
    return problem ? null : target;
  };

  // ---- 결과 목록
  function rowOf(job: Job<R>): Row {
    let row = rows.get(job.id);
    if (row) return row;
    const nameId = `cv-file-${job.id}`;
    const sum = h('span', {});
    const sep = h('span', {});
    const meta = h('span', { translate: 'no' });
    const state = h('div', { class: 'cv-file-state' });
    const action = h('div', { class: 'cv-file-action' });
    const extra = h('div', { class: 'cv-file-extra' });
    const li = h('li', { class: 'cv-file' }, h('div', { class: 'cv-file-main' }, h('span', { class: 'cv-file-name', id: nameId, translate: 'no', dir: 'auto' }, job.file.name), h('span', { class: 'cv-file-meta' }, sum, sep, meta)), state, action, extra);
    row = { li, nameId, sum, sep, meta, state, action, extra };
    rows.set(job.id, row);
    return row;
  }

  function paint(job: Job<R>): void {
    const row = rowOf(job);
    if (!row.li.isConnected) list.append(row.li);
    row.li.dataset.state = job.state;
    const r = job.result;
    const sum = r ? (spec.summary?.(r) ?? '') : '';
    setText(row.sum, sum);
    setText(row.sep, sum ? ' · ' : '');
    setText(row.meta, r ? spec.meta(r) : fmtBytes(job.file.size));
    if (row.shown !== job.state) {
      row.shown = job.state;
      row.bar = undefined;
      row.note = undefined;
      row.error = undefined;
      if (job.state === 'waiting') row.state.replaceChildren(h('span', {}, '기다리는 중'));
      else if (job.state === 'working') {
        row.bar = h('progress', { max: '1', value: '0', 'aria-labelledby': row.nameId });
        row.state.replaceChildren(h('span', {}, '변환하는 중…'), row.bar);
      } else if (job.state === 'done') row.state.replaceChildren(h('span', { class: 'cv-ok' }, '완료'));
      else row.state.replaceChildren(h('span', { class: 'cv-err' }, '변환하지 못함'));
      if (job.state === 'done') {
        const save = h('button', { type: 'button', class: 'btn', 'aria-describedby': row.nameId }, '내려받기');
        save.addEventListener('click', () => download(job));
        row.action.replaceChildren(save);
      } else row.action.replaceChildren();
      const extra: HTMLElement[] = [];
      // 큰 파일은 앱처럼 미리 알린다(크기로 막지 않는다). 글은 아래에서 쓴다
      if ((job.state === 'waiting' || job.state === 'working') && job.file.size > BIG_FILE_BYTES) extra.push((row.note = h('p', { class: 'cv-file-note' })));
      // 실패 글은 앱 열기 알림과 같은 글. 워커가 준 까닭은 틀 「파일을 열지 못했습니다: {0}」의 자리 값이라 번역층이 옮기지 않으므로
      // 원문을 화면 언어로 옮겨 쓰고(앱 openErrorText와 같이 uiText), 언어를 바꾸면 다시 쓴다(아래 languagechange)
      if (job.state === 'failed' && job.failure) extra.push((row.error = h('p', { class: 'cv-file-error' }, uiText(job.failure.message))));
      // 경고가 있는 파일도 결과는 만들었으니 「완료」 — 그 아래에 경고를 모두 보인다
      const notes = job.state === 'done' && job.result ? (spec.notes?.(job.result) ?? []) : [];
      if (notes.length) extra.push(h('ul', { class: 'cv-file-warns', 'aria-label': notes.every((n) => n.plain) ? null : '경고' }, ...notes.map(noteRow)));
      row.extra.replaceChildren(...extra);
    }
    if (row.note) setText(row.note, bigFileNote(job.file.size));
    if (row.bar) row.bar.value = job.progress;
    paintActions();
  }

  function paintAll(): void {
    const ids = new Set(queue.jobs.map((j) => j.id));
    for (const [id, row] of rows)
      if (!ids.has(id)) {
        row.li.remove();
        rows.delete(id);
      }
    for (const j of queue.jobs) paint(j);
    results.hidden = !queue.jobs.length;
    title.replaceChildren(...spec.title(queue.target));
    paintPicker();
    paintActions();
  }

  function paintActions(): void {
    zip.disabled = zipping || queue.active || !queue.jobs.some((j) => j.state === 'done');
  }

  function download(job: Job<R>): void {
    if (!job.result) return;
    saveBlob(job.result.blob, job.result.name);
    trackExport(spec.format(queue.target));
  }

  async function zipAll(): Promise<void> {
    const done = queue.jobs.filter((j): j is Job<R> & { result: R } => j.state === 'done' && !!j.result);
    if (!done.length || zipping) return;
    const target = queue.target;
    zipping = true;
    paintActions();
    alert.textContent = '';
    announce('ZIP 파일을 만드는 중…');
    try {
      // ZIP 쓰기는 누를 때 받는다 — 쪽 첫 화면에 끌어오지 않게. 받지 못하면 아래 「만들지 못했습니다」
      const { buildZip } = await import('./zip');
      const names = zipEntryNames(done.map((j) => j.result.name));
      const entries = [];
      // 하나씩 읽는다(Blob을 한꺼번에 풀지 않는다)
      for (const [i, j] of done.entries()) entries.push({ name: names[i]!, data: new Uint8Array(await readBytes(j.result.blob)) });
      saveBlob(await buildZip(entries), spec.zipName(target));
      trackExport(spec.format(target));
      announce('ZIP 파일을 만들었습니다.');
    } catch (e) {
      announce('');
      alert.textContent = e instanceof Error && e.message === ZIP_TOO_LARGE ? ZIP_TOO_LARGE : 'ZIP 파일을 만들지 못했습니다. 파일을 하나씩 내려받으세요.';
    } finally {
      zipping = false;
      paintActions();
    }
  }

  function addFiles(files: File[]): void {
    if (!files.length) return;
    alert.textContent = '';
    // 목록이 비었으면 지금 고른 설정으로 시작한다(목록이 있으면 그 설정 — 바꾸려면 「다시 …」). 설정이 틀렸으면 넣지 않는다
    if (!queue.jobs.length) {
      const target = checked();
      if (!target) return;
      queue.target = target;
    }
    const running = queue.active;
    queue.add(files);
    announce(running ? `파일 ${fmtCount(files.length)}개를 더 넣었습니다.` : `파일 ${fmtCount(files.length)}개를 변환합니다.`);
  }

  // ---- 사건(dispose가 모두 뗀다 — 듣기마다 떼는 함수를 쥔다)
  const offs: (() => void)[] = [];
  const on = <K extends keyof HTMLElementEventMap>(el: EventTarget, type: K, fn: (ev: HTMLElementEventMap[K]) => void) => {
    el.addEventListener(type, fn as EventListener);
    offs.push(() => el.removeEventListener(type, fn as EventListener));
  };
  // 글 칸은 칠 때마다(input), 고르기는 바꿀 때(change). 고치면 앞 설정 오류 글은 지운다
  const onSettings = () => {
    specMsg.textContent = '';
    paintPicker();
  };
  for (const el of spec.inputs) {
    on(el, 'change', onSettings);
    if (el.type === 'text') on(el, 'input', onSettings);
  }
  on(rerun, 'click', () => {
    const target = checked();
    if (!target) return;
    queue.rerun(target);
    // 돌던 해석은 멈춘다(그 결과는 차례가 이미 버렸다 — 다음 파일은 새 설정으로)
    spec.abort?.();
    announce(`파일 ${fmtCount(queue.jobs.length)}개를 변환합니다.`);
    // 단추가 사라지니 초점을 결과 제목 옆 단추로(초점이 문서 처음으로 가지 않게)
    change.focus();
  });
  on(pick, 'click', () => input.click());
  on(more, 'click', () => input.click());
  // 끌어 놓는 칸의 빈 곳을 눌러도 고르기(단추는 키보드·화면 낭독기 길)
  on(drop, 'click', (ev) => {
    if (ev.target instanceof Element && ev.target.closest('.cv-drop') === drop && !ev.target.closest('button')) input.click();
  });
  on(input, 'change', () => {
    const files = [...(input.files ?? [])];
    // 같은 파일을 다시 고를 수 있게 비운다
    input.value = '';
    addFiles(files);
  });
  on(change, 'click', () => {
    // 고른 설정 칸으로(첫 묶음 — 없으면 첫 칸). 초점을 옮기면 브라우저가 그 칸을 보이는 곳으로 굴린다(따로 굴리지 않는다)
    (spec.inputs.find((x) => x.checked) ?? spec.inputs[0])?.focus();
  });
  on(zip, 'click', () => void zipAll());
  on(clear, 'click', () => {
    queue.clear();
    spec.abort?.();
    alert.textContent = '';
    announce('목록을 비웠습니다.');
    // 목록 칸이 숨으니 초점을 파일 고르기 단추로
    pick.focus();
  });
  // 쪽 어디에 놓아도 받는다(브라우저가 파일을 열어 쪽을 떠나지 않게)
  const carriesFiles = (ev: DragEvent) => !!ev.dataTransfer && [...ev.dataTransfer.types].includes('Files');
  let depth = 0;
  const doc = root.ownerDocument;
  on(doc, 'dragenter', (ev: DragEvent) => {
    if (!carriesFiles(ev)) return;
    ev.preventDefault();
    depth++;
    drop.classList.add('drag');
  });
  on(doc, 'dragover', (ev: DragEvent) => {
    if (!carriesFiles(ev)) return;
    ev.preventDefault();
    ev.dataTransfer!.dropEffect = 'copy';
  });
  on(doc, 'dragleave', (ev: DragEvent) => {
    if (!carriesFiles(ev) || --depth > 0) return;
    depth = 0;
    drop.classList.remove('drag');
  });
  on(doc, 'drop', (ev: DragEvent) => {
    if (!carriesFiles(ev)) return;
    ev.preventDefault();
    depth = 0;
    drop.classList.remove('drag');
    addFiles([...(ev.dataTransfer?.files ?? [])]);
  });

  // 화면 언어를 바꾸면(번역층 i18n.ts가 root에 알림) 실패 글을 새 언어로 — 16차: 전에는 처음 쓴 언어의 글(한국어 까닭·영어 틀)이 남았다
  const relabel = () => {
    for (const j of queue.jobs) {
      const row = rows.get(j.id);
      if (row?.error && j.failure) row.error.textContent = uiText(j.failure.message);
    }
  };
  root.addEventListener('languagechange', relabel);
  offs.push(() => root.removeEventListener('languagechange', relabel));

  paintPicker();
  pick.disabled = false;
  return {
    queue,
    dispose: () => {
      for (const off of offs.splice(0)) off();
    },
  };
}
