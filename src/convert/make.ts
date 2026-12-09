/**
 * IFC CSV 변환 쪽의 변환기(첫 파일을 넣을 때 받는 몫 — page.ts lazyWork): 앱 열기와 같은 모델 워커(app/client.ts ModelClient·worker/session.ts)에
 * 파일을 형상 없이 열어(geometry: false — 색인만, 3D 화면·형상 워커를 만들지 않는다) 앱 「일람표」와 같은 질의(schedule)를 보내고,
 * 받은 표를 앱 「CSV 저장」과 같은 함수(app/csv.ts scheduleCsv·csvBlob, 이름은 exportName)로 CSV로 쓴다 — 같은 고르기면 앱과 같은 바이트.
 * 표를 받으면 워커의 문서를 닫고(close), 기다리는 파일을 다 돌면(release) 워커를 놓는다 — 큰 모형 여럿을 차례로 넣어도 모형은 한 벌만.
 */
import type { ScheduleResult } from '../contracts';
import { Cancelled, ModelClient, ModelError, openErrorText, type Stage } from '../app/client';
import { csvBlob, exportName, scheduleCsv } from '../app/csv';
import { scheduleSpec } from '../app/schedulespec';
import { uiText } from '../app/screen';
import { createModelWorker } from '../app/workers';
import { ConvertFailed, type CsvFile, type FailureKind, noRowsFailure, type ScheduleTarget } from './rules';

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
  if (!grouped) return result.rows.length;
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
    try {
      const { done } = this.client.open(model, file.name, data, { geometry: false }, {
        onProgress: (stage, f) => {
          const [a, b] = STAGE_SPAN[stage] ?? [0.9, 0.9];
          progress(a + (b - a) * Math.max(0, Math.min(1, f)));
        },
      });
      const { index } = await done;
      if (!index) throw new Error('no index');
      // 대상은 앱 일람표의 「모든 요소」(이 파일의 클래스 목록 전체)
      const spec = scheduleSpec({ cls: -1, ...t }, index.classes);
      // 고르기는 넣기 전에 걸렀다(tool.ts check) — 그래도 틀리면 그 글
      if (typeof spec === 'string') throw new ConvertFailed({ message: spec, opened: true, kind: 'parse_error' });
      grouped = spec.groupBy.length > 0;
      progress(0.9);
      result = await this.client.schedule(spec);
    } catch (e) {
      if (e instanceof ConvertFailed || e instanceof Cancelled) throw e;
      throw new ConvertFailed({ message: openErrorText(e), opened: false, kind: openKind(e) });
    } finally {
      // 워커의 문서를 놓는다(다음 파일을 읽는 사이 앞 모형을 쥐고 있지 않게 — 워커는 남겨 다음 파일에 쓴다)
      this.client.close(model);
    }
    if (!result.rows.length) throw new ConvertFailed(noRowsFailure());
    // 앱 「CSV 저장」과 같은 바이트: UTF-8 BOM·CRLF·수식 막기, 합계 줄 글은 화면 언어
    return { blob: csvBlob(scheduleCsv(result, uiText('합계'))), name: exportName(file.name, 'schedule', 'csv'), rows: result.rows.length, elements: elementCount(result, grouped) };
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
