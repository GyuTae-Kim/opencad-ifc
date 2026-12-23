/**
 * IFC CSV 변환 쪽 화면: ifc-csv-converter/index.html의 정적 틀에 몸(tool.ts — 파일 넣기·차례·결과 목록·ZIP·알림)을 붙인다.
 * 이 쪽 것: 일람표 고르기(대상 name=target·묶기 name=group·열 name=column·형상 수량 name=shape·겹친 부피 name=laps·열 더하기 #cv-extra·합계 #cv-sums — 앱 「일람표」 대화 상자와 같은 이름·처음 값),
 * 결과 줄의 「n줄 · 요소 n개 · 크기」와 그 아래 열기 경고(앱 「진단」 탭과 같은 글).
 */
import { h } from '../app/dom';
import { fmtBytes } from '../app/format';
import { droppedSums, groupLabel, SPATIAL_STRUCTURE } from '../app/schedulespec';
import type { CsvMaker } from './make';
import { FileQueue } from './queue';
import { admitFile, convertFailure, type CsvFile, csvSummary, MakerGone, RESULT_TITLE, sameTarget, type ScheduleTarget, scheduleTarget, targetProblem, ZIP_NAME } from './rules';
import { type FileTool, mountFileTool, need } from './tool';

export type CsvPage = FileTool<ScheduleTarget, CsvFile>;

/** 변환기 중 이 화면이 쓰는 것(make.ts CsvMaker) */
export type CsvWork = Pick<CsvMaker, 'make' | 'cancel' | 'release'>;

const PAGE = 'ifc-csv-converter';

/**
 * 변환기를 처음 부를 때 받는다: 모델 워커 손님·일람표 CSV 쓰기(앱과 함께 쓰는 조각)를 쪽 첫 화면에서 받지 않게.
 * 받지 못하면(인터넷 끊김·새 배포 뒤 옛 조각) 그 파일은 「변환 기능을 받지 못했습니다」(MakerGone)로 끝나고, 다음 파일에서 다시 받는다.
 * 멈추기·놓기는 받은 뒤에만(받기 전에는 할 일이 없다)
 */
export function lazyWork(load: () => Promise<CsvWork>): CsvWork {
  let ready: Promise<CsvWork> | undefined;
  let work: CsvWork | undefined;
  return {
    async make(file, data, target, progress) {
      const w = await (ready ??= load().then(
        (x) => (work = x),
        (e: unknown) => {
          ready = undefined;
          throw new MakerGone(e);
        },
      ));
      return w.make(file, data, target, progress);
    },
    cancel() {
      work?.cancel();
    },
    release() {
      work?.release();
    },
  };
}

export function mountCsvConverter(root: HTMLElement, maker: CsvWork): CsvPage {
  const targets = [...root.querySelectorAll<HTMLInputElement>('input[name="target"]')];
  const groups = [...root.querySelectorAll<HTMLInputElement>('input[name="group"]')];
  const columns = [...root.querySelectorAll<HTMLInputElement>('input[name="column"]')];
  const shapes = [...root.querySelectorAll<HTMLInputElement>('input[name="shape"]')];
  const laps = need<HTMLInputElement>(root, 'input[name="laps"]', PAGE);
  const extra = need<HTMLInputElement>(root, '#cv-extra', PAGE);
  const sums = need<HTMLInputElement>(root, '#cv-sums', PAGE);
  const selected = (): ScheduleTarget =>
    scheduleTarget(
      targets.find((r) => r.checked)?.value,
      groups.find((r) => r.checked)?.value,
      columns.filter((c) => c.checked).map((c) => c.value),
      extra.value,
      sums.value,
      shapes.filter((c) => c.checked).map((c) => c.value),
      laps.checked,
    );

  return mountFileTool<ScheduleTarget, CsvFile>(root, {
    page: PAGE,
    queue: (hooks, admit) => new FileQueue<ScheduleTarget, CsvFile>((file, data, t, progress) => maker.make(file, data, t, progress), convertFailure, selected(), hooks, admit),
    admit: admitFile,
    selected,
    same: sameTarget,
    check: targetProblem,
    remark: (t) => droppedSums(t.sums),
    // 「설정 바꾸기」는 맨 위 고른 대상 단추로(첫 checked)
    inputs: [...targets, ...groups, ...columns, ...shapes, laps, extra, sums],
    // 옮길 낱말(제목·「묶기」·묶기 갈래 이름)은 마디를 나눈다 — 한 글로 이으면 번역층이 이름까지 틀 자리 값으로 남긴다
    title: (t) => [h('span', {}, RESULT_TITLE), ' · ', ...(t.cls === SPATIAL_STRUCTURE ? [h('span', {}, '공간 구조'), ' · '] : []), h('span', {}, '묶기'), ' ', h('span', {}, groupLabel(t.group))],
    summary: csvSummary,
    meta: (r) => fmtBytes(r.blob.size),
    notes: (r) => r.warnings,
    zipName: () => ZIP_NAME,
    format: () => 'csv',
    abort: () => maker.cancel(),
    idle: () => maker.release(),
  });
}
