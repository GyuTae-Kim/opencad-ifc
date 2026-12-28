/**
 * IFC CSV 변환 쪽의 변환기(첫 파일을 넣을 때 받는 몫 — page.ts lazyWork): 앱 열기와 같은 모델 워커(app/client.ts ModelClient·worker/session.ts)에
 * 파일을 형상 없이 열어(geometry: false — 색인만, 3D 화면·형상 워커를 만들지 않는다) 앱 「일람표」와 같은 질의(schedule)를 보내고,
 * 받은 표를 앱 「CSV 저장」과 같은 함수(app/schedulecsv.ts scheduleCsv · app/csv.ts csvBlob, 이름은 exportName)로 CSV로 쓴다 — 같은 고르기면 앱과 같은 바이트.
 * 읽을 때 난 열기 경고(ZIP 안 IFC 여러 개·스키마 별칭·건너뛴 문장·잘린 파일)는 결과(warnings)로 넘겨 결과 줄에 모두 보인다.
 * 표를 받으면 워커의 문서를 닫고(close), 기다리는 파일을 다 돌면(release) 워커를 놓는다 — 큰 모형 여럿을 차례로 넣어도 모형은 한 벌만.
 */
import type { ModelIndexData, ScheduleResult } from '../contracts';
import { Cancelled, ModelClient, ModelError, openErrorSource, type Stage } from '../app/client';
import { csvBlob, exportName } from '../app/csv';
import { lapColumn, scheduleCsv } from '../app/schedulecsv';
import { DIAGNOSTIC_TEXT } from '../app/panels';
import { ALL_ELEMENTS, scheduleSpec } from '../app/schedulespec';
import { uiText } from '../app/screen';
import { createModelWorker } from '../app/workers';
import { ConvertFailed, type CsvFile, type FailureKind, noRowsFailure, type OpenNote, type ScheduleTarget } from './rules';

/**
 * 결과 줄에 넘기는 열기 경고의 코드: 워커(session.ts)가 모델 진단에 더하는 열기 경고(src/ifc/parse/open.ts OpenWarning — 잘린 파일은
 * 모델 진단이 같은 코드 truncated로 먼저 센다). 단위·프록시 비율 같은 모델 점검은 앱 「진단」 탭 몫이라 넘기지 않는다
 */
export const OPEN_WARNINGS: readonly string[] = ['zip-multiple', 'schema-alias', 'schema-missing', 'truncated', 'skipped'];

/** 모델 진단 → 결과 줄의 열기 경고(앱 「진단」 탭과 같은 글·개수·파일 글, 진단 차례 그대로) */
export function openNotes(diagnostics: ModelIndexData['diagnostics']): OpenNote[] {
  return diagnostics
    .filter((d) => OPEN_WARNINGS.includes(d.code))
    .map((d) => {
      const n: OpenNote = { code: d.code, text: DIAGNOSTIC_TEXT[d.code] ?? d.code };
      if (d.count !== undefined) n.count = d.count;
      if (d.detail) n.detail = d.detail;
      return n;
    });
}

/** 워커 진행 단계 → 전체 진행 몫(압축 풀기·읽기·모델 정리, 끝 10%는 일람표) */
const STAGE_SPAN: Readonly<Record<Stage, readonly [number, number]>> = {
  unpack: [0, 0.1],
  index: [0.1, 0.8],
  model: [0.8, 0.9],
  geometry: [0.9, 0.9],
  save: [0.9, 0.9],
};

/** 열기 실패의 방문 통계 갈래(앱 app.ts finishOpen과 같은 나눔) */
function openKind(e: unknown): FailureKind {
  return e instanceof ModelError && e.code === 'unsupported' ? 'unsupported' : 'parse_error';
}

/** 표에 든 요소 수: 묶으면 끝 「개수」 열의 합계(워커가 요소 수를 넣는다), 아니면 줄 수 */
export function elementCount(result: ScheduleResult, grouped: boolean): number {
  if (!grouped) return result.elements ?? result.rows.length;
  const n = result.totals[result.totals.length - 1];
  return typeof n === 'number' ? n : 0;
}

export class CsvMaker {
  private readonly client: ModelClient;
  private model = 0;

  constructor(client = new ModelClient({ createModelWorker })) {
    this.client = client;
  }

  /** 파일 하나 → 일람표 CSV(data는 워커로 옮겨져 비워진다). 열기 실패는 앱 열기 알림과 같은 글로, 빈 표는 NO_ROWS로 ConvertFailed */
  async make(file: File, data: ArrayBuffer, t: ScheduleTarget, progress: (fraction: number) => void): Promise<CsvFile> {
    const model = ++this.model;
    let result: ScheduleResult;
    let grouped = false;
    let warnings: OpenNote[] = [];
    try {
      const { done } = this.client.open(model, file.name, data, { geometry: false }, {
        onProgress: (stage, f) => {
          const [a, b] = STAGE_SPAN[stage] ?? [0.9, 0.9];
          progress(a + (b - a) * Math.max(0, Math.min(1, f)));
        },
      });
      const { index } = await done;
      if (!index) throw new Error('no index');
      // 경고가 있어도 표는 만든다 — 결과 줄이 「완료」 아래에 모두 보인다(앱은 「진단」 탭에 보인다)
      warnings = openNotes(index.diagnostics);
      const spec = scheduleSpec(t);
      // 고르기는 넣기 전에 걸렀다(tool.ts check) — 그래도 틀리면 그 글
      if (typeof spec === 'string') throw new ConvertFailed({ message: spec, opened: true, kind: 'parse_error' });
      grouped = spec.groupBy.length > 0;
      progress(0.9);
      const share = t.laps ? 0.05 : 0.1;
      result = await this.client.schedule(spec, { progress: (f) => progress(0.9 + share * f) });
      // 앱 일람표의 「겹친 곳 재기」와 같은 셈(58차): 형상 부피의 합계가 있을 때만
      const col = t.laps ? lapColumn(result) : -1;
      if (col >= 0) {
        const of = result.members;
        const watch = { progress: (f: number) => progress(0.95 + 0.05 * f) };
        result.overlap = { col, lap: await this.client.overlap(of?.ids ?? (await this.client.search(spec.filter)), watch, of) };
      }
    } catch (e) {
      if (e instanceof ConvertFailed || e instanceof Cancelled) throw e;
      // 글은 한국어 원문(결과 줄이 화면 언어로 옮긴다 — 언어를 바꾸면 다시)
      throw new ConvertFailed({ message: openErrorSource(e), opened: false, kind: openKind(e) });
    } finally {
      // 워커의 문서를 놓는다(다음 파일을 읽는 사이 앞 모형을 쥐고 있지 않게 — 워커는 남겨 다음 파일에 쓴다)
      this.client.close(model);
    }
    if (!result.rows.length) throw new ConvertFailed(noRowsFailure());
    // 앱 「CSV 저장」과 같은 바이트: UTF-8 BOM·CRLF·수식 막기, 머리의 화면 낱말·합계 줄 글은 화면 언어
    // 형상 수량을 비운 요소가 있으면 결과 줄에 알린다(53차 — 까닭은 「형상 부피를 비운 까닭」 열로 본다)
    if (result.blank) warnings.push({ code: 'shape-blank', text: '형상 수량을 비운 요소', count: result.blank.reduce((n, [, k]) => n + k, 0) });
    // 재질마다 나눈 표(56차): 나누지 못해 통째로 한 줄에 둔 요소와, 재질마다 나눌 수 없어 비운 합계 열
    if (result.whole) warnings.push({ code: 'shape-whole', text: '재질마다 나누지 못한 요소', count: result.whole.reduce((n, [, k]) => n + k, 0) });
    if (result.undivided) warnings.push({ code: 'shape-undivided', text: '재질마다 나눌 수 없어 비운 합계', count: result.undivided.length });
    if (result.overlap) {
      const { pairs, left, loose } = result.overlap.lap;
      warnings.push(pairs ? { code: 'lap-pairs', text: '겹친 짝', count: pairs, plain: true } : { code: 'lap-none', text: '겹친 곳 없음', plain: true });
      if (loose) warnings.push({ code: 'lap-loose', text: '어느 재질의 켜와 겹쳤는지 정할 수 없는 짝', count: loose.pairs });
      if (left) warnings.push({ code: 'lap-left', text: '부피를 비워 겹친 곳을 보지 않은 요소', count: left });
    }
    return { blob: csvBlob(scheduleCsv(result, uiText)), name: exportName(file.name, 'schedule', 'csv'), rows: result.rows.length, elements: t.cls === ALL_ELEMENTS ? elementCount(result, grouped) : undefined, warnings };
  }

  /** 돌던 해석을 멈춘다(워커를 끝낸다 — 다음 파일은 새 워커) */
  cancel(): void {
    this.client.dispose();
  }

  /** 워커를 놓는다(기다리는 파일을 다 돌았을 때 — 다음 파일은 새 워커) */
  release(): void {
    this.client.dispose();
  }
}
