/**
 * IFC CSV 변환 쪽(ifc-csv-converter/)의 일람표 고르기·이름·실패 안내 — 화면 없이 시험하는 순수 함수(쪽 첫 화면이 받는 가벼운 몫).
 *
 * - 일람표 고르기: 앱 「일람표」 대화 상자와 같은 대상·묶기·열·열 더하기·합계(app/schedulespec.ts — 같은 이름·같은 처음 값). 대상은 「모든 요소」와
 *   「공간 구조」만(클래스 목록은 파일마다 달라 넣기 전에 고를 수 없다). 고르기 → 질의는 변환기(make.ts)가 scheduleSpec을 불러 만든다.
 * - 저장 이름은 앱 일람표 「CSV 저장」과 같은 이름(app/csv.ts exportName — 「이름-schedule.csv」). ZIP 안에서는 같은 이름(대소문자 무시)을 「이름(2).csv」로 나눈다.
 * - 실패 안내는 앱 열기 알림과 같은 글(app/app.ts openFile·app/client.ts openErrorText).
 */
import { fmtBytes, fmtCount, readErrorText } from '../app/format';
import { ALL_ELEMENTS, COLUMN_PRESETS, DEFAULT_COLUMNS, GROUP_CHOICES, schedulePaths, type ScheduleChoice, SHAPE_CHOICES, SPATIAL_STRUCTURE } from '../app/schedulespec';

/** 이 쪽의 고르기(대상 cls는 TARGET_CHOICES의 값 — 26차. 전에는 늘 모든 요소) */
export interface ScheduleTarget extends ScheduleChoice {
  /** 요소끼리 겹친 곳도 잰다(58차 — 앱 일람표의 「겹친 곳 재기」) */
  laps?: true;
}

/** 처음 고른 설정: 앱 일람표 대화 상자의 처음 값(모든 요소 · 묶지 않음 · Name·클래스·층) */
export const DEFAULT_TARGET: ScheduleTarget = { cls: ALL_ELEMENTS, group: 0, columns: DEFAULT_COLUMNS, extra: '', sums: '' };

/** 고르기 칸 값 → 설정(모르는 대상은 모든 요소, 모르는 묶기 값은 묶지 않음, 모르는 열 번호는 뺀다 — 열은 작은 번호부터) */
export function scheduleTarget(cls: string | undefined, group: string | undefined, columns: readonly string[], extra: string, sums: string, shape: readonly string[] = [], laps = false): ScheduleTarget {
  const g = Number(group);
  const cols = [...new Set(columns.map(Number))].filter((i) => Number.isInteger(i) && i >= 0 && i < COLUMN_PRESETS.length).sort((a, b) => a - b);
  const shapes = [...new Set(shape.map(Number))].filter((i) => Number.isInteger(i) && i >= 0 && i < SHAPE_CHOICES.length).sort((a, b) => a - b);
  return { cls: Number(cls) === SPATIAL_STRUCTURE ? SPATIAL_STRUCTURE : ALL_ELEMENTS, group: GROUP_CHOICES.includes(g) ? g : 0, columns: cols, extra: extra.trim(), sums: sums.trim(), ...(shapes.length ? { shape: shapes } : {}), ...(laps ? { laps: true as const } : {}) };
}

/** 두 설정이 같은 표를 만드는가(목록의 설정과 다르면 「다시 변환」 단추) */
export function sameTarget(a: ScheduleTarget, b: ScheduleTarget): boolean {
  return a.cls === b.cls && a.group === b.group && a.extra === b.extra && a.sums === b.sums && String(a.columns) === String(b.columns) && String(a.shape ?? '') === String(b.shape ?? '') && a.laps === b.laps;
}

/** 겹친 곳을 재려면 합계에 형상 부피가 있어야 한다 */
export const LAPS_NEED_VOLUME = '요소끼리 겹친 부피는 「형상 부피」와 함께 골라 주세요';

/** 설정이 틀렸으면 앱 대화 상자와 같은 글(읽지 못한 경로·빈 열), 맞으면 null */
export function targetProblem(t: ScheduleTarget): string | null {
  const paths = schedulePaths(t);
  if (typeof paths === 'string') return paths;
  return t.laps && !paths.sum.some((p) => 'shape' in p && p.shape === 'volume') ? LAPS_NEED_VOLUME : null;
}

/** 열기 경고 하나(앱 「진단」 탭과 같은 글·개수·파일 글 — make.ts openNotes) */
export interface OpenNote {
  code: string;
  /** 앱 진단 글(사전 원문 — 번역층이 옮긴다) */
  text: string;
  count?: number;
  /** 파일 글(ZIP에서 연 항목 이름·파일 머리의 스키마 이름 — 옮기지 않는다) */
  detail?: string;
  /** 경고가 아니라 알리는 글(58차 — 겹친 짝의 수) */
  plain?: true;
}

/** 변환한 파일 하나(차례가 쥐는 결과) */
export interface CsvFile {
  blob: Blob;
  /** 저장 이름(앱 exportName — 이름-schedule.csv) */
  name: string;
  /** 표의 줄 수(머리·합계 줄 빼고) */
  rows: number;
  /** 표에 든 요소 수(묶으면 「개수」의 합). 대상이 공간 구조면 요소가 아니라서 두지 않는다 */
  elements?: number;
  /** 읽을 때 난 경고(ZIP 안 IFC 여러 개·스키마 별칭·건너뛴 문장·잘린 파일). 없으면 빈 배열 */
  warnings: readonly OpenNote[];
}

/** 결과 줄의 요약(앱 일람표 미리 보기의 「n줄」, 상태 막대의 「요소 n개」와 같은 글) */
export function csvSummary(r: Pick<CsvFile, 'rows' | 'elements'>): string {
  return r.elements === undefined ? `${fmtCount(r.rows)}줄` : `${fmtCount(r.rows)}줄 · 요소 ${fmtCount(r.elements)}개`;
}

/** 결과 칸 제목의 앞 글 */
export const RESULT_TITLE = '일람표 CSV';

/** 「모두 ZIP으로 받기」 파일 이름 */
export const ZIP_NAME = 'IFC-schedule.zip';

/**
 * ZIP 안 이름: 경로 나눔(/ \)과 제어 글자는 「_」로(폴더가 생기지 않게), 같은 이름(대소문자 무시 — Windows·macOS 기본 파일 시스템)은
 * 둘째부터 「이름(2).확장자」
 */
export function zipEntryNames(names: readonly string[]): string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    const safe = name.replace(/[\\/\u0000-\u001f\u007f]/g, '_') || 'model';
    const dot = safe.lastIndexOf('.');
    const stem = dot > 0 ? safe.slice(0, dot) : safe;
    const ext = dot > 0 ? safe.slice(dot) : '';
    let out = safe;
    for (let i = 2; taken.has(out.toLowerCase()); i++) out = `${stem}(${i})${ext}`;
    taken.add(out.toLowerCase());
    return out;
  });
}

/** 4GB(32비트 크기·위치)나 항목 65,535개를 넘을 때 ZIP 쓰기가 던지는 글(화면은 이 글 그대로 알린다) */
export const ZIP_TOO_LARGE = 'ZIP 파일이 4GB를 넘어 만들 수 없습니다. 파일을 하나씩 내려받으세요.';

/** 방문 통계의 열기 오류 갈래(opencad-site-kit/analytics OpenError — 앱 열기 app.ts openFile·finishOpen과 같은 나눔) */
export type FailureKind = 'empty' | 'unsupported' | 'parse_error' | 'read_error';

export interface Failure {
  /** 알림 글(앱 열기 알림과 같은 글 — 사전 원문이나 그 틀) */
  message: string;
  /** 읽기(해석)는 됐다(표에 넣을 요소가 없음) — 방문 통계에는 열기 성공 */
  opened: boolean;
  kind: FailureKind;
}

/** 변환기가 정한 실패(앱 열기 알림과 같은 글 — make.ts) */
export class ConvertFailed extends Error {
  constructor(readonly failure: Failure) {
    super(failure.message);
    this.name = 'ConvertFailed';
  }
}

/** 변환 조각(첫 파일에서 받는 몫)을 받지 못했다(까닭은 cause) */
export class MakerGone extends Error {
  constructor(cause: unknown) {
    super('', { cause });
    this.name = 'MakerGone';
  }
}

/** 앱 열기의 맺음 실패 글(app/client.ts openErrorText의 마지막 글 — 모르는 오류) */
export const OPEN_FAILED = '파일을 열지 못했습니다. IFC 파일이 맞는지 확인해 주세요.';
/** 변환 조각을 받지 못했을 때 */
export const LOAD_FAILED = '변환 기능을 받지 못했습니다. 인터넷 연결을 확인하고 페이지를 새로 고친 뒤 다시 넣으세요.';
/** 앱 일람표가 「CSV 저장」을 막는 빈 표(줄 0) */
export const NO_ROWS = '일람표에 넣을 요소가 없습니다.';

/** 차례가 던진 것 → 안내(변환기가 정한 것·조각 받기 실패·그 밖) */
export function convertFailure(e: unknown): Failure {
  if (e instanceof ConvertFailed) return e.failure;
  if (e instanceof MakerGone) return { message: LOAD_FAILED, opened: false, kind: 'parse_error' };
  return { message: OPEN_FAILED, opened: false, kind: 'parse_error' };
}

/** 빈 표(해석은 됐다) */
export function noRowsFailure(): Failure {
  return { message: NO_ROWS, opened: true, kind: 'empty' };
}

/** 앱이 여는 확장자(app.ts openFile — .ifc·.ifczip, 대소문자 무시) */
export function ifcKind(name: string): 'ifc' | 'ifczip' | '' {
  return /\.ifczip$/i.test(name) ? 'ifczip' : /\.ifc$/i.test(name) ? 'ifc' : '';
}

/** 바이트를 읽기 전에 거른다(앱 열기와 같은 판정·글 — 확장자가 .ifc·.ifczip이 아니면 읽지 않는다). 통과면 null */
export function admitFile(file: Pick<File, 'name'>): Failure | null {
  return ifcKind(file.name) ? null : { message: '.ifc·.ifczip 파일만 열 수 있습니다.', opened: false, kind: 'unsupported' };
}

/** 파일 바이트를 읽지 못했을 때(옮김·지움·메모리 — 앱 열기와 같은 글: 큰 파일이거나 할당 실패면 메모리 까닭을 함께) */
export function readFailure(e?: unknown, size = 0): Failure {
  return { message: readErrorText(e, size > BIG_FILE_BYTES), opened: false, kind: 'read_error' };
}

/** 0바이트 파일(앱 열기와 같은 글) */
export function emptyFailure(): Failure {
  return { message: '빈 파일입니다.', opened: false, kind: 'empty' };
}

/** 큰 파일 기준(앱 app.ts LARGE_FILE과 같은 값): 넘으면 앱처럼 미리 알린다(크기로 막지 않는다) */
export const BIG_FILE_BYTES = 300 * 1024 * 1024;

/** 큰 파일 안내(앱 열기 알림과 같은 글) */
export function bigFileNote(size: number): string {
  return `큰 파일입니다(${fmtBytes(size)}). 브라우저 메모리가 모자라면 열기가 멈출 수 있습니다.`;
}

/** Blob 바이트 읽기(app.ts readBytes와 같은 길 — Blob.arrayBuffer가 없는 옛 브라우저는 FileReader로. 앱 모듈은 쪽 첫 화면에 끌어오지 않는다) */
export function readBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(r.error ?? new Error('read'));
    r.readAsArrayBuffer(blob);
  });
}
