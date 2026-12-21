/**
 * IFC CSV 변환 쪽의 차례: 넣은 파일을 하나씩 차례로 모델 워커에서 처리한다. 동시에 둘을 돌리지 않는다 — 큰 모형 여럿이 워커 메모리를
 * 함께 잡지 않게(모델 워커도 파일을 하나만 쥔다). 파일 바이트는 처리할 때만 읽어 워커로 옮기고(화면에 사본을 남기지 않는다), 결과는
 * Blob으로 쥔다. 원본 File은 설정을 바꿔 다시 처리할 때 다시 읽는다.
 * 다시 처리·목록 비우기는 차례 번호(round)를 올려 돌던 일의 늦은 결과를 버린다. 일(work)과 실패 안내(failure)는 만드는 쪽이 준다.
 * (STEP 앱 도구 쪽 convert/queue.ts FileQueue와 같은 꼴 — 거르기는 이름만 보므로 바로 판정하고, 0바이트는 앱 열기처럼 「빈 파일입니다.」)
 */
import { emptyFailure, type Failure, readBytes, readFailure } from './rules';

export type JobState = 'waiting' | 'working' | 'done' | 'failed';

export interface Job<R> {
  readonly id: number;
  readonly file: File;
  state: JobState;
  /** 진행 몫(0~1) */
  progress: number;
  result?: R;
  failure?: Failure;
}

export interface QueueHooks<R> {
  /** 파일 하나를 시작할 때(방문 통계 열기 시작). 돌려준 함수는 끝날 때 실패(없으면 성공)로 부른다 */
  begin?(job: Job<R>): ((failure?: Failure) => void) | void;
  /** 파일 하나가 바뀜(진행·끝) — null이면 목록 전체(넣기·다시 처리·비우기) */
  change?(job: Job<R> | null): void;
  /** 기다리는 파일을 다 돌았다 */
  idle?(): void;
}

/**
 * 파일 하나의 일: 바이트(옮겨도 된다)와 그 차례의 설정으로 결과를 만든다. progress는 진행 몫(0~1)을 알린다 — 늦은 차례의 알림은 차례가 버린다.
 * 던진 것은 차례가 failure로 안내로 바꾼다
 */
export type FileWork<T, R> = (file: File, data: ArrayBuffer, target: T, progress: (fraction: number) => void) => Promise<R>;

/** 바이트를 읽기 전에 거르기(앱이 여는 확장자). 통과면 null */
export type FileAdmit = (file: File) => Failure | null;

export class FileQueue<T, R> {
  readonly jobs: Job<R>[] = [];
  private nextId = 1;
  private running = false;
  private round = 0;

  /** target: 지금 목록을 처리하는 설정(목록 하나에 설정 하나 — 바꾸려면 rerun) */
  constructor(
    private readonly work: FileWork<T, R>,
    private readonly failure: (e: unknown) => Failure,
    public target: T,
    private readonly hooks: QueueHooks<R> = {},
    private readonly admit?: FileAdmit,
  ) {}

  /** 돌고 있는가(기다리거나 도는 파일이 있다) */
  get active(): boolean {
    return this.running || this.jobs.some((j) => j.state === 'waiting' || j.state === 'working');
  }

  /** 파일을 목록 끝에 넣고 차례로 처리한다 */
  add(files: readonly File[]): Job<R>[] {
    const added = files.map((file): Job<R> => ({ id: this.nextId++, file, state: 'waiting', progress: 0 }));
    // 하나씩 넣는다(펼침 인자는 인자 수 한도가 있다 — 한 번에 수만 개를 놓아도)
    for (const job of added) this.jobs.push(job);
    this.hooks.change?.(null);
    void this.pump();
    return added;
  }

  /** 목록 전체를 다른 설정으로 다시 처리한다(돌던 일의 결과는 버린다) */
  rerun(target: T): void {
    this.target = target;
    this.round++;
    for (const j of this.jobs) {
      j.state = 'waiting';
      j.progress = 0;
      j.result = undefined;
      j.failure = undefined;
    }
    this.hooks.change?.(null);
    void this.pump();
  }

  /** 목록을 비운다(결과 Blob을 놓아 준다 — 돌던 일의 결과는 버린다) */
  clear(): void {
    this.round++;
    this.jobs.length = 0;
    this.hooks.change?.(null);
  }

  private async pump(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (let job = this.next(); job; job = this.next()) await this.run(job);
    } finally {
      this.running = false;
    }
    this.hooks.idle?.();
  }

  private next(): Job<R> | undefined {
    return this.jobs.find((j) => j.state === 'waiting');
  }

  private async run(job: Job<R>): Promise<void> {
    const round = this.round;
    const target = this.target;
    const live = () => round === this.round;
    job.state = 'working';
    job.progress = 0;
    this.hooks.change?.(job);
    const end = this.hooks.begin?.(job);
    const fail = (failure: Failure) => {
      job.state = 'failed';
      job.failure = failure;
      end?.(failure);
      this.hooks.change?.(job);
    };
    const refused = this.admit?.(job.file);
    if (refused) return fail(refused);
    let data: ArrayBuffer;
    try {
      data = await readBytes(job.file);
    } catch (e) {
      if (live()) fail(readFailure(e, job.file.size));
      return;
    }
    if (!live()) return;
    if (!data.byteLength) return fail(emptyFailure());
    try {
      const result = await this.work(job.file, data, target, (f) => {
        if (!live()) return;
        job.progress = f;
        this.hooks.change?.(job);
      });
      if (!live()) return;
      job.result = result;
      job.state = 'done';
      job.progress = 1;
      end?.();
      this.hooks.change?.(job);
    } catch (e) {
      if (!live()) return;
      fail(this.failure(e));
    }
  }
}
