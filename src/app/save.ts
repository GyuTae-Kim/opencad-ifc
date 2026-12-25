/**
 * 파일 저장: 브라우저가 파일 시스템 접근(showSaveFilePicker)을 주면 고른 파일에 바로 쓰고(다음 저장은 같은 파일), 아니면 내려받기로 저장한다.
 * 2D CAD(opencad-dwgdxf) save.ts의 꼴을 줄였다. 파일은 이 컴퓨터에서 만든다(서버 없음).
 * 저장 보고(SaveReport)는 대화 상자로 보인다.
 */
import type { SaveReport } from '../contracts';
import { data, dialogFrame, download, h, openDialog } from './dom';
import { fmtBytes, fmtCount } from './format';
import { uiText } from './screen';

/** 파일 시스템 접근 API 가운데 쓰는 부분 */
export interface FileHandleLike {
  name: string;
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>;
  /** 디스크 파일(바이트를 메모리에 두지 않는다 — 큰 파일을 저장한 뒤 이 문서의 원본으로 쥔다) */
  getFile?(): Promise<Blob>;
}
type SavePicker = (opt: { suggestedName?: string; types?: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileHandleLike>;

export interface SaveOutcome {
  /** 쓴 길: 고른 파일 · 내려받기 · 사용자가 취소 */
  via: 'handle' | 'download' | 'cancelled';
  name: string;
  handle?: FileHandleLike;
  /** 고른 파일에 쓰지 못해 내려받기로 바꿨으면 그 까닭 */
  fallback?: unknown;
}

function picker(): SavePicker | null {
  const w = globalThis as { showSaveFilePicker?: SavePicker };
  // 다른 사이트에 넣은 화면(iframe)에서는 막히므로 쓰지 않는다
  if (typeof w.showSaveFilePicker !== 'function') return null;
  try {
    if (window.top !== window.self) return null;
  } catch {
    return null;
  }
  return w.showSaveFilePicker;
}

/** 고르기 창의 파일 형식(이름의 확장자로 — 그림·일람표·공유용 HTML도 같은 저장 길을 쓴다) */
const PICK_TYPES: Record<string, { description: string; accept: Record<string, string[]> }> = {
  ifc: { description: 'IFC', accept: { 'application/x-step': ['.ifc'] } },
  ifczip: { description: 'IFC ZIP', accept: { 'application/zip': ['.ifczip'] } },
  png: { description: 'PNG', accept: { 'image/png': ['.png'] } },
  csv: { description: 'CSV', accept: { 'text/csv': ['.csv'] } },
  html: { description: 'HTML', accept: { 'text/html': ['.html'] } },
  // 층 평면 DXF(17차)
  dxf: { description: 'DXF', accept: { 'image/vnd.dxf': ['.dxf'] } },
  // 층 평면과 단면의 종이(75차)
  pdf: { description: 'PDF', accept: { 'application/pdf': ['.pdf'] } },
  // 3D 모델(54차)
  glb: { description: 'GLB', accept: { 'model/gltf-binary': ['.glb'] } },
  stl: { description: 'STL', accept: { 'model/stl': ['.stl'] } },
  // 맞춘 자리(54차)
  json: { description: 'JSON', accept: { 'application/json': ['.json'] } },
  // 이슈(38차)
  bcf: { description: 'BCF', accept: { 'application/zip': ['.bcf'] } },
  bcfzip: { description: 'BCF', accept: { 'application/zip': ['.bcfzip'] } },
};

/** 이름에 맞는 고르기 창 형식(모르는 확장자는 IFC) */
export function pickType(name: string, zip = /\.ifczip$/i.test(name)): { description: string; accept: Record<string, string[]> } {
  if (zip) return PICK_TYPES.ifczip!;
  return PICK_TYPES[/\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? ''] ?? PICK_TYPES.ifc!;
}

/**
 * 누른 지 5초쯤 지나면 브라우저가 고르기 창을 막는다(사용자 누름의 시효 — showSaveFilePicker가 SecurityError로 거절). 만드는 데 오래 걸린 파일은
 * 다 만든 뒤 「저장」을 다시 누르게 해 그 누름으로 고르기 창(choose)을 연다. 닫으면 AbortError(취소와 같다).
 * 20차: 전에는 큰 모형의 DXF가 묻지도 알리지도 않고 내려받기 폴더에 저장됐다(Chrome에서 확인)
 */
function chooseWhenReady(name: string, choose: () => Promise<FileHandleLike>): Promise<FileHandleLike> {
  return new Promise((resolve, reject) => {
    const { dlg, body, foot, close } = dialogFrame('파일을 다 만들었습니다', '', () => reject(Object.assign(new Error('closed'), { name: 'AbortError' })));
    body.append(h('p', {}, data(name)), h('p', { class: 'note' }, '만드는 데 시간이 걸려 저장 창을 바로 열지 못했습니다. 「저장」을 누르면 저장할 곳을 고릅니다.'));
    const cancel = h('button', { type: 'button' }, '취소');
    cancel.addEventListener('click', close);
    const save = h('button', { type: 'button', class: 'primary' }, '저장');
    save.addEventListener('click', () => {
      resolve(choose());
      close();
    });
    foot.append(cancel, save);
    openDialog(dlg);
  });
}

/**
 * Blob 저장. handle이 있으면 그 파일에 바로(다시 묻지 않음), 없으면 고르기 창(가능하면) 또는 내려받기.
 * 사용자가 고르기 창을 닫으면 cancelled. 만드는 데 오래 걸려 고르기 창이 막히면 chooseWhenReady로 다시 묻는다
 */
export async function saveBlob(blob: Blob, name: string, handle?: FileHandleLike, zip = /\.ifczip$/i.test(name)): Promise<SaveOutcome> {
  let h0 = handle;
  if (!h0) {
    const pick = picker();
    if (pick) {
      const choose = (): Promise<FileHandleLike> => pick({ suggestedName: name, types: [pickType(name, zip)] });
      try {
        h0 = await choose().catch((e: unknown) => {
          if ((e as { name?: string })?.name === 'SecurityError' && navigator.userActivation?.isActive === false) return chooseWhenReady(name, choose);
          throw e;
        });
      } catch (e) {
        if ((e as { name?: string })?.name === 'AbortError') return { via: 'cancelled', name };
        h0 = undefined;
      }
    }
  }
  if (h0) {
    try {
      const w = await h0.createWritable();
      await w.write(blob);
      await w.close();
      return { via: 'handle', name: h0.name, handle: h0 };
    } catch (e) {
      download(blob, name);
      return { via: 'download', name, fallback: e };
    }
  }
  download(blob, name);
  return { via: 'download', name };
}

/** 저장 보고 대화 상자 */
export function saveReportDialog(name: string, r: SaveReport, outcome: SaveOutcome): void {
  const { dlg, body, foot, close } = dialogFrame('저장했습니다');
  const rows: [string, string][] = [
    ['파일', name],
    ['크기', fmtBytes(r.bytes)],
    ['새로 만든 엔터티', fmtCount(r.created)],
    ['고친 엔터티', fmtCount(r.modified)],
    ['지운 엔터티', fmtCount(r.deleted)],
    ['걸린 시간', `${Math.round(r.ms)} ms`],
  ];
  const dl = h('dl', { class: 'report' });
  for (const [k, v] of rows) dl.append(h('dt', {}, k), h('dd', {}, data(v)));
  body.append(dl);
  if (outcome.via === 'download') body.append(h('p', { class: 'note' }, outcome.fallback ? '고른 파일에 쓰지 못해 내려받기로 저장했습니다.' : '내려받기 폴더에 저장했습니다.'));
  if (!r.created && !r.modified && !r.deleted) body.append(h('p', { class: 'note' }, '고친 것이 없어 원본과 같은 파일입니다.'));
  // 문제 글은 워커가 쓴 한국어 원문(src/ifc/write) — 화면 언어로 옮기고 틀 자리의 번호·파일 값은 그대로 둔다
  if (r.problems.length) {
    const list = h('ul', { class: 'problems' });
    for (const p of r.problems.slice(0, 50)) list.append(h('li', {}, data(p.id ? `#${p.id} ` : ''), data(uiText(p.message))));
    body.append(h('h3', {}, '확인할 것'), list);
    if (r.problems.length > 50) body.append(h('p', { class: 'note' }, `그 밖 ${r.problems.length - 50}개`));
  }
  const ok = h('button', { type: 'button', class: 'primary' }, '확인');
  ok.addEventListener('click', close);
  foot.append(ok);
  openDialog(dlg);
}
