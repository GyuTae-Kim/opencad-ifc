/**
 * 겹쳐 보기(42차): 연 모형(첫 모형) 위에 다른 IFC를 보기만으로 얹는다. 처음 쓸 때 나눠 받는다.
 *
 * - 파일마다 모델 워커를 따로 띄워(client.ts) 속성을 읽을 때까지 둔다. 여러 파일은 하나씩 차례로 연다(둘을 함께 풀면 메모리의 꼭대기가 두 배다).
 *   열지 못하거나 메모리가 모자라면 그 파일만 걷고, 연 뒤에 워커가 멈추면 그림은 두고 속성만 볼 수 없다. 첫 모형과 편집에는 닿지 않는다
 * - 자리는 파일에 적힌 모형 좌표 그대로에서 시작한다. 겹친 파일은 자기 원점(shift)으로 열고, 두 원점의 차이를 그물의 원점(행렬이 있으면 행렬의 이동)에 float64로 더한다.
 *   원점은 1 m 단위의 정수라 더해도 끝자리를 잃지 않는다. 첫 모형의 원점으로 열게 하면 두 파일이 멀 때 형상의 점(float32)이 mm를 잃는다
 * - 멀리 떨어졌거나 지도 변환·진북이 첫 모형과 다르면 스스로 옮기지 않고 알린다(misfits). 사용자가 수로 넣거나 점을 찍거나 지도 변환으로 맞춘다(44차 — align.ts).
 *   맞춘 자리는 이 브라우저에 남고(51차 — seats.ts), 두 파일이 그때와 모두 같으면 겹친 차례가 바뀌었어도 되살린다. 다른 것이 있으면 옮기지 않고 묻는다.
 *   자리를 바꿀 때마다 파일에 적힌 대로의 그물(raw)에서 새 그물 객체를 만든다: 되풀이해 옮겨도 끝자리가 쌓이지 않고, 앞 자리로 도는 간섭 찾기가 도중에 바뀌지 않는다
 * - 층(44차): 첫 모형에서 층만 보거나 층 평면을 보면, 바닥 높이(모형 z + 옮긴 높이)가 그 층과 같은 층에 든 요소만 보인다. 층에 들지 않은 요소는 첫 모형처럼 숨는다
 * - 실과 격자(44차)는 파일마다 켠다(기본은 끔 — 첫 모형의 것과 겹쳐 화면을 덮는다)
 * - 그물 id는 `o<차례>:<제품>`이라 첫 모형의 id(`<모형>:<제품>` — scene.ts parseMeshId)로 읽히지 않는다. 숨기기·격리·일람표·검사·비교·이슈·저장은 모두 그 꼴의 id나
 *   첫 모형의 SceneBuilder만 보므로 겹친 것이 섞이지 않는다. 고르기·측정·단면은 장면에 든 그물이라 겹친 것에도 걸린다
 */
import type { LineSet3d, Mesh3d, Viewer3d } from 'opencad-viewer3d';
import { TREE_SPACE, type ExpressId, type GridLines, type ModelIndexData, type Rgba } from '../contracts';
import { fitMaps, fitPoints, frameOf, into, mapGap, otherCrs, sameLevel, seated, seatedBox, type Box, type Fit, type Frame, type P3, type Pose, type Seat } from './align';
import { alignDialog, PointPicker, poseText } from './alignview';
import type { ClashFile, Place } from './clash';
import { Cancelled, ModelClient, openErrorText, OUT_OF_MEMORY, propsErrorText, type Stage } from './client';
import { exportName } from './csv';
import { data, h, icon, setPressed, type ToastAction, type ToastKind } from './dom';
import type { Draft, Drafts } from './drawfiles';
import { fmtCount } from './format';
import { GridLayer } from './gridlayer';
import { fmtMeasureLength } from './measure';
import { mend, unfinished } from './mend';
import type { MergeMemo } from './mergememo';
import type { MergePicks } from './mergepick';
import type { MergeFile } from './mergesave';
import type { SaveSource } from './modelsave';
import { propsView, replaceProps } from './propsview';
import { saveBlob } from './save';
import { SceneBuilder } from './scene';
import { uiText } from './screen';
import { between, type Kept, packSeats, poseAt, projectOf, Seats, seek, sideOf, type Side, unpackSeats } from './seats';
import { planCutZ } from './section';
import { TreeModel } from './tree';
import { defaultHiddenClasses, spotLook, wear } from './visibility';
import { createModelWorker, helperCount } from './workers';
import './overlay.css';

export { sameLevel, type Box } from './align';
type Storey = ModelIndexData['storeys'][number];
/** 자리를 견줄 것(첫 모형·겹친 파일). 상자는 그 파일의 장면 좌표(m) */
export type Placed = { index: Pick<ModelIndexData, 'shift' | 'map' | 'north'>; box: Box | null };
/** 첫 모형 */
type First = { index: Placed['index'] & Pick<ModelIndexData, 'lengthUnit' | 'storeys' | 'tree'>; box: Box | null };

export interface OverlayHost {
  viewer(): Viewer3d | null;
  /** 첫 모형(닫혔으면 null) */
  first(): First | null;
  /** 첫 모형의 형상과 트리(52차 — 거꾸로 겹쳤을 때의 범위를 잰다) */
  made(): { b: SceneBuilder; tree: TreeModel } | null;
  /** 첫 모형의 파일 이름과, 그 요소들의 GlobalId */
  name(): string;
  guids(ids: Uint32Array): Promise<string[]>;
  /** 시험에서 겹친 파일을 읽을 손님 */
  client?: () => ModelClient;
  read(file: Blob): Promise<ArrayBuffer>;
  /** 파일을 읽지 못한 까닭(화면 글의 한국어 원문) */
  unread(e: unknown, file: Blob): string;
  stageText(stage: Stage): string;
  /** 장면을 다시 세운다(첫 모형의 보기·고른 것·숨긴 것·단면은 그대로) */
  stage(): void;
  /** X-ray로 첫 모형의 일부만 남겼는지(나머지는 옅게 그린다) */
  xray(): boolean;
  /** 간섭 탭이 짚은 그물 id와 그 색(43차). 짚은 것이 있으면 나머지는 옅게 그린다 */
  lit(): ReadonlyMap<string, Rgba> | null;
  /** 첫 모형에서 그 층만 보거나 층 평면(plan)을 보는 층(44차) */
  storey(): { storey: Storey; plan: boolean } | null;
  /** 첫 모형을 옅게 두고 눌리지 않게 한다(44차 — 겹친 파일에서 점을 찍는 동안) */
  fade(on: boolean): void;
  /** 하던 측정을 끝낸다 */
  measureOff(): void;
  /** 첫 모형의 격자 이름을 얹는 칸. 겹친 파일의 것은 그 뒤에 둔다 */
  tags: HTMLElement;
  /** 겹친 것에서 고른 것을 푼다 */
  unpick(): void;
  /** 옮긴 글을 넣고, 화면 언어를 바꾸면 다시 만든다 */
  say(el: HTMLElement, text: () => string): void;
  copy(text: string, what: string): void;
  /** 알림을 띄우고, 닫는 일을 준다 */
  notify(kind: ToastKind, text: string | (() => string), action?: ToastAction): () => void;
  /** 처음 연 파일과 합쳐 IFC로 저장하는 창을 연다(58차) */
  merge(): void;
  /** 목록이 비면 초점을 둘 단추 */
  home: HTMLElement;
}

/** 이보다 떨어져 있으면 한 화면에 함께 보이지 않는다: 두 모형 가운데 큰 것의 몇 배(와 m) */
const FAR_TIMES = 10;
const FAR_LEAST = 100;
/** 지도 위의 자리(m)와 진북(도)이 이만큼 안이면 같은 것으로 본다 */
const MAP_SLACK = 0.01;
const NORTH_SLACK = 0.01;

const size = (b: Box): number => Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]);
const moveBox = (b: ArrayLike<number>, d: P3): Box => [0, 1, 2, 3, 4, 5].map((k) => b[k]! + d[k % 3]!) as Box;
const middle = (b: Box): P3 => [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2];
export function joinBox(a: Box | null, b: Box | null): Box | null {
  return a && b ? (a.map((v, k) => (k < 3 ? Math.min(v, b[k]!) : Math.max(v, b[k]!))) as Box) : (a ?? b);
}

/** 실과 처음부터 감추는 것(개구부 같은 것)을 뺀 전체 상자 */
function solidBox(b: SceneBuilder, tree: TreeModel): Box | null {
  const hidden = defaultHiddenClasses(tree);
  let box: Box | null = null;
  for (const [id, p] of b.products) if (p.meshes.length && !(tree.t.flags[tree.nodeOf(id)]! & TREE_SPACE) && !hidden.has(tree.clsOf(id))) box = joinBox(box, moveBox(p.bbox, [0, 0, 0]));
  return box;
}

/** 겹친 파일의 장면 좌표에 더할 이동(두 원점의 차이) */
export const offset = (first: P3, own: P3): P3 => [own[0] - first[0], own[1] - first[1], own[2] - first[2]];

/** 두 상자 사이의 빈 거리(m)가 먼지. 멀지 않으면 0 */
export function farApart(a: Box | null, b: Box | null): number {
  if (!a || !b) return 0;
  const gap = Math.hypot(...[0, 1, 2].map((k) => Math.max(0, a[k]! - b[k + 3]!, b[k]! - a[k + 3]!)));
  return gap > Math.max(FAR_LEAST, FAR_TIMES * Math.max(size(a), size(b))) ? gap : 0;
}

/** 길이 글(m·km, 유효 숫자 셋) */
function span(m: number): string {
  const [v, unit] = m >= 1000 ? [m / 1000, 'km'] : m >= 1 ? [m, 'm'] : [m * 1000, 'mm'];
  return `${Number(v.toPrecision(3))} ${unit}`;
}

/**
 * 겹친 파일의 자리를 믿을 수 있는지: 첫 모형에서 먼 거리(m, 멀지 않으면 0)와, 좌표의 기준이 다르다는 줄들(한국어 원문).
 * 진북은 지도 변환이 두 파일에 다 있으면 견주지 않는다(명세: 지도 변환이 있으면 TrueNorth는 참고일 뿐이다).
 * at은 사용자가 옮긴 자리와 그 자리의 상자, 돌린 각이다(44차). 없으면 파일에 적힌 자리다. 옮긴 뒤의 진북은 어느 한 파일이라도 적었을 때만 견준다
 */
export function misfits(first: Placed, own: Placed, at?: { f: Frame; box: Box | null; turn: number }): { far: number; notes: string[]; differs: boolean } {
  const d = offset(first.index.shift, own.index.shift);
  const moved = !!at;
  const { f, box, turn: by } = at ?? { f: { c: 1, s: 0, at: d }, box: own.box && moveBox(own.box, d), turn: 0 };
  const far = farApart(first.box, box);
  const notes = far ? [`첫 모형에서 ${span(far)} 떨어져 있음`] : [];
  const [a, b] = [first.index.map, own.index.map];
  if (a && b && otherCrs(a, b)) notes.push(`지도 좌표계가 첫 모형과 다름(${a.crs} · ${b.crs})`);
  else if (a && b) {
    const all = joinBox(first.box, box);
    const gap = all ? mapGap(a, b, f, all) : 0;
    if (gap > MAP_SLACK) notes.push(moved ? `지금 자리는 두 파일의 지도 좌표로 견주면 ${span(gap)} 어긋남` : `지도 좌표 변환이 달라 같은 모형 좌표가 지도에서는 ${span(gap)} 떨어진 곳임`);
  } else {
    const diff = Math.abs((own.index.north ?? 0) + by - (first.index.north ?? 0)) % 360;
    const turn = Math.min(diff, 360 - diff);
    if (turn > NORTH_SLACK && (own.index.north ?? first.index.north) !== undefined) notes.push(`진북이 첫 모형과 ${Number(turn.toFixed(2))}° 다름`);
  }
  const differs = notes.length > 0;
  if (!a !== !b) notes.push('지도 좌표 변환이 두 파일 가운데 하나에만 있음');
  return { far, notes, differs };
}

/** 파일에 적힌 대로의 것(그 파일의 장면 좌표). 자리를 바꿀 때마다 여기서 다시 놓는다 */
interface Raw {
  index: ModelIndexData;
  meshes: Mesh3d[];
  boxes: Map<ExpressId, { meshes: readonly string[]; box: ArrayLike<number> }>;
  /** 실과 감추는 것을 뺀 전체 상자(solidBox)와, 모두 담은 상자 */
  own: Box | null;
  all: Box | null;
  rooms: ReadonlySet<ExpressId>;
  /** 형상을 만들지 못한 요소(감추는 것은 뺀다) */
  lost: readonly ExpressId[];
  /** 형상을 끝까지 만들지 못한 요소(131차) */
  rough: ReadonlySet<ExpressId>;
}

/** 그물의 요소 id(묶음 이름이 `o<차례>:<요소 id>`) */
const elementOf = (m: Mesh3d): ExpressId => Number(m.group!.split(':')[1]);

/** 겹친 파일 하나 */
interface Layer {
  k: number;
  name: string;
  client: ModelClient;
  /** 간섭 탭이 이름과 클래스를 읽는다(43차). 다 열기 전에는 없다 */
  tree: TreeModel | null;
  /** 형상을 만들지 못한 요소 수 */
  failed: number;
  /** 다 열어 장면에 얹었는지 */
  ready: boolean;
  shown: boolean;
  far: boolean;
  /** 줄에 적을 것(한국어 원문): 진행이나 요소 수, 자리에서 알릴 것(자리를 바꾸면 다시 견준다), 그 밖에 알릴 것 */
  text: string;
  fit: string[];
  notes: string[];
  bar: HTMLProgressElement;
  said: HTMLElement;
  meshes: Mesh3d[];
  /** 요소마다의 그물 id와 상자(첫 모형의 장면 좌표) */
  parts: Map<ExpressId, { meshes: readonly string[]; box: Box }>;
  box: Box | null;
  raw: Raw | null;
  /** 보기에서만 옮긴 자세(44차). 없으면 파일에 적힌 자리 */
  pose: Pose | null;
  /** 앞에 맞춘 자리가 있지만 그때와 다른 것이 있어 옮기지 않은 자세(51차) */
  past: Pose | null;
  /** 첫 모형과 이 파일의 IfcProject GlobalId. 얹을 때 물어 두어, 옮기면 바로 적는다 */
  projects: Promise<[string, string]>;
  /** 실과 격자를 켰는지 */
  rooms: boolean;
  grids: boolean;
  /** 격자의 이름과 선(켠 동안) */
  axes: GridLayer | null;
  lines: LineSet3d[];
  /** 고른 층과 높이가 같은 층에 든 것(층을 고르지 않았으면 없다)과, 그때 줄에 적을 것 */
  floor: ReadonlySet<ExpressId> | null;
  floorNotes: string[];
  /** 뷰어에 건 것(그물마다 WORN의 합, 0이면 없다) */
  worn: Map<string, number>;
  /** 합쳐 저장할 때 앞의 층과 짝지은 층(61차) */
  picks: MergePicks;
  /** 자리에 대한 앞 알림을 닫는 일. 자리가 바뀌면 낡은 말이고, 그 「되돌리기」는 두 걸음을 되돌린다 */
  hush: () => void;
}
const WORN = { off: 1, faint: 2, lit: 4 };

export class Overlays {
  /** 겹친 파일의 요소에 더하기 글쇠를 누르면(134차에 첫 화면의 조각에서 옮김) */
  readonly alone = '겹친 파일의 요소는 다른 것과 함께 고를 수 없습니다.';
  readonly el = h('div', { class: 'legend-box' });
  private layers: Layer[] = [];
  private seq = 0;
  private queue: Promise<unknown> = Promise.resolve();
  /** 겹친 것 가운데 고른 요소 하나 */
  picked: { layer: Layer; id: ExpressId } | null = null;
  /** 겹친 파일의 것을 골랐으면 숨기거나 격리하지 못하는 까닭(115차에 app.ts에서 옮김 — 첫 화면에 두지 않는다) */
  get sealed(): string | undefined {
    return this.picked ? '겹친 파일의 요소는 따로 숨기거나 격리할 수 없습니다. 「겹친 파일」 목록에서 파일을 통째로 숨길 수 있습니다.' : undefined;
  }
  /** 목록을 접었는지 */
  private folded = false;
  /** 점을 찍는 중(44차) */
  private picking: { l: Layer; tool: PointPicker } | null = null;
  /** 층을 짝지은 때의 층(같으면 다시 짝짓지 않는다) */
  private level: { storey: Storey; plan: boolean } | null = null;
  /** 겹친 파일의 격자 이름을 얹는 칸(처음 켤 때 만든다) */
  private tagRoom: HTMLElement | null = null;
  /** 앞에 맞춘 자리들(51차). 저장하지 못한다는 말은 한 번만 한다 */
  private readonly seats = new Seats();
  /** 합쳐 저장하는 창이 간직한 짝을 다시 쓰는 데 남겨 두는 것(64차 — mergememo.ts) */
  memo: MergeMemo = {};
  private lost = false;
  /** 저장한 자리를 고르는 칸(54차) */
  private readonly input = h('input', { type: 'file', accept: '.json,application/json', hidden: true, 'aria-hidden': 'true', tabindex: -1 });

  constructor(private readonly host: OverlayHost) {
    this.input.addEventListener('change', () => {
      const file = this.input.files?.[0];
      this.input.value = '';
      if (file) void this.unpack(file);
    });
  }

  /** 파일들을 차례로 연다. 끝나면 얹은 수를 준다 */
  async add(files: readonly File[]): Promise<number> {
    const made = files.map((file) => {
      const l: Layer = {
        k: ++this.seq,
        name: file.name,
        client: this.host.client?.() ?? new ModelClient({ createModelWorker, helpers: helperCount }),
        tree: null,
        failed: 0,
        ready: false,
        shown: true,
        far: false,
        text: '차례를 기다리는 중',
        fit: [],
        notes: [],
        bar: h('progress', { max: 1, value: 0, 'aria-label': '파일 여는 진행' }),
        said: h('span', { class: 'sub', role: 'status' }),
        meshes: [],
        parts: new Map(),
        box: null,
        raw: null,
        pose: null,
        past: null,
        projects: Promise.resolve(['', '']),
        rooms: false,
        grids: false,
        axes: null,
        lines: [],
        floor: null,
        floorNotes: [],
        worn: new Map(),
        picks: new Map(),
        hush: () => undefined,
      };
      this.layers.push(l);
      return { l, file };
    });
    this.draw();
    const run = this.queue.then(async () => {
      let n = 0;
      for (const { l, file } of made) if (this.has(l) && (await this.open(l, file))) n++;
      return n;
    });
    this.queue = run;
    return run;
  }

  private has(l: Layer): boolean {
    return this.layers.includes(l);
  }

  private async open(l: Layer, file: File): Promise<boolean> {
    const fail = (why: () => string): false => {
      if (this.has(l)) {
        this.drop(l);
        this.host.notify('error', () => uiText(`"${l.name}" 파일을 겹치지 못했습니다. ${why()}`));
      }
      return false;
    };
    this.say(l, this.host.stageText('unpack'));
    let bytes: ArrayBuffer;
    try {
      bytes = await this.host.read(file);
    } catch (e) {
      return fail(() => uiText(this.host.unread(e, file)));
    }
    if (!this.has(l)) return false;
    if (!bytes.byteLength) return fail(() => uiText('빈 파일입니다.'));
    const b = new SceneBuilder(l.k);
    // 화면 쪽에서 형상을 받다가 메모리를 잡지 못하면 그 까닭으로 멈춘다
    let short: unknown;
    try {
      const r = await l.client.open(1, l.name, bytes, { geometry: true }, {
        onProgress: (stage, f) => {
          l.bar.value = Math.max(0, Math.min(1, f));
          this.say(l, this.host.stageText(stage));
        },
        onBatch: (batch) => {
          try {
            if (!short) b.add(batch);
          } catch (e) {
            short = e;
            l.client.cancel();
          }
        },
      }).done;
      const base = this.host.first();
      if (!this.has(l) || !base) return false;
      if (r.order) b.arrange(r.order);
      this.load(l, b, r.index!);
      l.projects = Promise.all([projectOf(base.index, (ids) => this.host.guids(ids)), projectOf(r.index!, (ids) => l.client.guids(ids))]);
      const past = await this.recall(l);
      const first = this.host.first();
      if (!this.has(l) || !first) return false;
      if (past?.odd.length) l.past = past.pose;
      else if (past) l.pose = past.pose;
      const doubts = this.settle(l, first) ? [...l.fit] : [];
      if (!l.meshes.length) l.notes.push('그릴 형상이 없음');
      l.failed = r.failed;
      if (r.failed) l.notes.push(`형상을 만들지 못한 요소 ${fmtCount(r.failed)}개`);
      l.ready = true;
      this.host.stage();
      // 시간 한도에 걸려 구멍이 덜 뚫린 요소는 마저 만든 뒤 한 번에 바꾼다(113차)
      if (b.late.size)
        void mend(l.client, b, { stopped: () => !this.has(l) }).then((n) => {
          const now = this.host.first();
          if (!n || !now || !this.has(l)) return;
          this.load(l, b, r.index!);
          this.settle(l, now);
          this.host.stage();
        });
      // 첫 모형에 그릴 것이 없으면 보고 있는 자리가 정해지지 않았다
      if (!first.box && !this.layers.some((x) => x !== l && x.box)) this.go(l);
      const unit = first.index.lengthUnit;
      if (l.pose) l.hush = this.host.notify('info', () => uiText(past!.turned ? `"${l.name}" 파일을 앞에 맞춘 자리에 놓았습니다. 겹친 차례가 그때와 달라 거꾸로 옮겼습니다. ${uiText(poseText(past!.pose, unit))}.` : `"${l.name}" 파일을 앞에 맞춘 자리에 놓았습니다. ${uiText(poseText(past!.pose, unit))}.`), { label: '되돌리기', run: () => this.move(l, null) });
      else if (past)
        l.hush = this.host.notify('warn', () => uiText(`"${l.name}" 파일을 앞에 맞춘 자리가 있지만, 그때와 다른 것이 있어 옮기지 않았습니다: ${past.odd.map(uiText).join(' · ')}.`), { label: '앞에 맞춘 자리로', run: () => this.move(l, past.pose) });
      else if (doubts.length)
        l.hush = this.host.notify(
          'warn',
          () => uiText(`겹친 파일 "${l.name}"의 자리를 확인해 주세요: ${doubts.map(uiText).join(' · ')}. 파일에 적힌 모형 좌표 그대로 놓았습니다.`),
          typeof this.byMap(l) === 'function' ? { label: '지도 좌표로 맞추기', run: () => this.mapFit(l) } : l.far ? { label: '그 파일로 가기', run: () => this.go(l) } : undefined,
        );
    } catch (e) {
      if (e instanceof Cancelled && !short) return false;
      const why = short ?? e;
      const staged = l.ready;
      // 여는 쪽(client.ts)이 준 까닭이 아니라 화면이 그물을 잡지 못한 것
      fail(() => (why instanceof RangeError ? uiText(OUT_OF_MEMORY) : openErrorText(why)));
      if (staged) this.host.stage();
      return false;
    }
    l.client.onCrash(() => {
      if (!this.has(l)) return;
      l.notes.push('해석 기능이 멈춰 속성을 볼 수 없음');
      this.draw();
      this.host.notify('error', () => uiText(`겹친 파일 "${l.name}"의 해석 기능이 멈췄습니다(메모리가 모자랄 수 있습니다). 모형은 그대로 보이지만 속성은 다시 겹쳐야 볼 수 있습니다.`));
    });
    this.draw();
    return true;
  }

  /** 받은 형상을 쥔다. 개구부는 첫 모형처럼 그리지 않으므로 버리고, 실은 켤 때 쓴다 */
  private load(l: Layer, b: SceneBuilder, index: ModelIndexData): void {
    const tree = (l.tree ??= new TreeModel(index.tree, index.classes));
    const hidden = defaultHiddenClasses(tree);
    const rooms = new Set<ExpressId>();
    const boxes: Raw['boxes'] = new Map();
    for (const [id, p] of b.products) {
      if (!p.meshes.length) continue;
      if (tree.t.flags[tree.nodeOf(id)]! & TREE_SPACE) rooms.add(id);
      else if (hidden.has(tree.clsOf(id))) continue;
      boxes.set(id, { meshes: p.meshes.map((m) => `o${m}`), box: p.bbox });
    }
    const meshes = b.meshes.map((m) => ({ ...m, id: `o${m.id}`, group: `o${m.group}` })).filter((m) => boxes.has(elementOf(m)));
    l.raw = { index, meshes, boxes, own: solidBox(b, tree), all: b.bounds(), rooms, lost: b.failed.filter((id) => !hidden.has(tree.clsOf(id))), rough: unfinished(b) };
    l.text = `요소 ${fmtCount(tree.elementCount())}개`;
  }

  private seat(l: Layer, first: Placed): Seat {
    const { shift } = first.index;
    const d = offset(shift, l.raw!.index.shift);
    return { d, mid: l.raw!.own ? middle(moveBox(l.raw!.own, d)) : [0, 0, 0], zero: [-shift[0], -shift[1], -shift[2]] };
  }

  /** 지금 자세와 켠 것으로 장면에 얹을 것을 새로 만든다. 자리를 믿기 어려우면 true */
  private settle(l: Layer, first: First): boolean {
    const { index, meshes, boxes, own, rooms } = l.raw!;
    const f = frameOf(l.pose, this.seat(l, first));
    const by = new Map<ExpressId, Mesh3d[]>();
    const put: Mesh3d[] = [];
    for (const m of meshes) {
      const id = elementOf(m);
      if (!l.rooms && rooms.has(id)) continue;
      const n = { ...m, ...seated(m, f) };
      put.push(n);
      (by.get(id) ?? by.set(id, []).get(id)!).push(n);
    }
    l.parts = new Map();
    let whole: Box | null = null;
    for (const [id, p] of boxes) {
      if (!l.rooms && rooms.has(id)) continue;
      const box = seatedBox(p.box, f, () => by.get(id) ?? []);
      l.parts.set(id, { meshes: p.meshes, box });
      if (!rooms.has(id)) whole = joinBox(whole, box);
    }
    l.box = whole;
    const fit = misfits(first, { index, box: own }, l.pose ? { f, box: whole, turn: l.pose.turn } : undefined);
    l.far = fit.far > 0;
    l.fit = fit.notes;
    // 멀리 있는 것까지 전체 보기에 넣으면 첫 모형이 점이 된다
    l.meshes = l.far ? put.map((m) => ({ ...m, fit: false })) : put;
    l.axes?.clear();
    l.lines = l.grids ? this.axes(l).load(index.grids!.map((g): GridLines => ({ ...g, axes: g.axes.map((x) => ({ ...x, points: x.points.flatMap((_, i, p) => (i % 3 ? [] : into(f, p.slice(i, i + 3)))) })) })), false) : [];
    this.pair(l, first);
    return fit.differs;
  }

  private axes(l: Layer): GridLayer {
    if (l.axes) return l.axes;
    const v = this.host.viewer()!;
    if (!this.tagRoom) {
      this.host.tags.after((this.tagRoom = h('div', { 'aria-hidden': 'true' })));
      v.onCameraChange(() => this.layers.forEach((x) => x.axes?.place()));
    }
    const room = h('div', { class: 'grid-tags' });
    this.tagRoom.append(room);
    return (l.axes = new GridLayer(v, room, `ogrid${l.k}`));
  }

  /** 첫 모형에서 고른 층과 바닥 높이가 같은 층을 찾아 거기 든 것을 모은다 */
  private pair(l: Layer, first: First): void {
    l.floor = null;
    l.floorNotes = [];
    const t = l.tree;
    if (!this.level || !t || !l.raw) return;
    const floors = first.index.storeys.map((s) => s.elevation);
    const own = l.raw.index.storeys.map((s) => ({ ...s, z: s.elevation + (l.pose?.move[2] ?? 0) }));
    const same = own.filter((s) => sameLevel(floors, this.level!.storey.elevation, s.z));
    l.floor = new Set(same.flatMap((s) => t.subtreeIds(s.node)));
    if (!same.length) l.floorNotes.push('고른 층과 높이가 같은 층이 없어 보이지 않음');
    const lone = own.filter((s) => !floors.some((z) => sameLevel(floors, z, s.z))).length;
    if (lone) l.floorNotes.push(`첫 모형에 높이가 같은 층이 없는 층 ${fmtCount(lone)}개는 층을 고르면 보이지 않음`);
  }

  // ───────────────────────── 맞춘 자리 기억하기(51차) ─────────────────────────

  /** 어느 두 파일인지와, 거꾸로 겹쳤을 때의 셈으로 잰 두 파일(seats.ts find). 어느 한쪽이라도 프로젝트의 GlobalId가 없으면 null */
  private async sides(l: Layer): Promise<[Side, Side, [Side, Side]] | null> {
    const [p, q] = await l.projects;
    const [first, made] = [this.host.first(), this.host.made()];
    if (!p || !q || !first || !made || !l.raw || !this.has(l)) return null;
    const own = (box: Box | null): Side => sideOf(l.raw!.index, box, q, l.name);
    const base = (box: Box | null): Side => sideOf(first.index, box, p, this.host.name());
    return [base(first.box), own(l.raw.own), [base(solidBox(made.b, made.tree)), own(l.raw.all)]];
  }

  /** 앞에 맞춘 자리가 있으면 그 자세와, 그때와 다른 것, 그때와 거꾸로 겹쳤는지 */
  private async recall(l: Layer): Promise<{ pose: Pose; odd: string[]; turned: boolean } | null> {
    if (this.seats.empty || !l.raw?.own) return null;
    const s = await this.sides(l);
    const got = s && this.seats.find(...s);
    const first = this.host.first();
    return got && first ? { ...got, pose: poseAt(got.kept, this.seat(l, first), first.index.shift, l.raw.index.shift) } : null;
  }

  /** 지금 자리를 적는다. 파일에 적힌 자리로 돌아갔으면 지운다 */
  private async keep(l: Layer): Promise<void> {
    const s = await this.sides(l);
    const first = this.host.first();
    if (!s || !first) return;
    this.stored(this.seats.set(s[0], s[1], this.seated(l, s, first)));
  }
  private seated(l: Layer, [a, b]: readonly [Side, Side, ...unknown[]], first: First): Kept | null {
    return l.pose && { first: a, own: b, pose: l.pose, at: between(frameOf(l.pose, this.seat(l, first)), first.index.shift, l.raw!.index.shift) };
  }
  private stored(ok: boolean): void {
    if (!ok && !this.lost) this.host.notify('warn', '맞춘 자리를 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.lost = !ok;
  }

  /** 옮겨 둔 파일들의 자리를 작은 파일로 저장한다(54차 — 다른 기기에서 불러온다) */
  private async pack(): Promise<void> {
    const moved = this.layers.filter((l) => l.ready && l.pose);
    const list: Kept[] = [];
    for (const l of moved) {
      const s = await this.sides(l);
      const first = this.host.first();
      const kept = s && first && this.seated(l, s, first);
      if (kept) list.push(kept);
    }
    if (list.length < moved.length) this.host.notify('warn', `프로젝트의 GlobalId를 읽을 수 없는 파일 ${fmtCount(moved.length - list.length)}개의 자리는 담지 못했습니다.`);
    if (!list.length) return;
    const out = await saveBlob(new Blob([packSeats(list)], { type: 'application/json' }), exportName(this.host.name(), 'seats', 'json'));
    if (out.via !== 'cancelled') this.host.notify('info', `맞춘 자리 ${fmtCount(list.length)}개를 파일로 저장했습니다. 다른 기기에서 같은 파일들을 겹친 뒤 「자리 불러오기」로 고르세요.`);
  }

  /** 저장한 자리를 불러온다. 모두 그때와 같고 아직 옮기지 않은 파일만 바로 옮기고, 나머지는 묻는다. 겹치지 않은 파일의 것은 적어 두어 겹칠 때 쓴다 */
  private async unpack(file: Blob): Promise<void> {
    const list = unpackSeats(new TextDecoder().decode(await this.host.read(file).catch(() => new ArrayBuffer(0))));
    if (!list) return void this.host.notify('error', '맞춘 자리를 적은 파일이 아닙니다. 「자리 저장」으로 만든 파일을 고르세요.');
    const added = this.seats.add(list);
    if (added) this.stored(this.seats.kept);
    let [met, same] = [0, 0];
    for (const l of [...this.layers]) {
      if (!l.ready || !l.raw?.own) continue;
      const s = await this.sides(l);
      const first = this.host.first();
      const got = s && seek(list, ...s);
      if (!got || !first || !this.has(l)) continue;
      met++;
      const seat = this.seat(l, first);
      const pose = poseAt(got.kept, seat, first.index.shift, l.raw.index.shift);
      const [f, g] = [frameOf(pose, seat), frameOf(l.pose, seat)];
      if ([f.c - g.c, f.s - g.s, ...f.at.map((v, k) => v - g.at[k]!)].every((v) => Math.abs(v) < 1e-6)) same++;
      else if (got.odd.length || l.pose) {
        l.past = pose;
        const unit = first.index.lengthUnit;
        l.hush();
        l.hush = this.host.notify(
          'warn',
          () => uiText(got.odd.length ? `"${l.name}" 파일을 앞에 맞춘 자리가 있지만, 그때와 다른 것이 있어 옮기지 않았습니다: ${got.odd.map(uiText).join(' · ')}.` : `"${l.name}" 파일은 지금 다른 자리에 맞춰 두어 옮기지 않았습니다. 불러온 자리: ${uiText(poseText(pose, unit))}.`),
          { label: '불러온 자리로', run: () => this.move(l, pose) },
        );
      } else this.move(l, pose);
    }
    if (met && met === same) this.host.notify('info', '불러온 자리가 지금 자리와 같습니다.');
    else if (!met) this.host.notify('info', added ? `지금 겹친 파일의 자리는 없습니다. 자리 ${fmtCount(added)}개를 이 브라우저에 적어 두었고, 그 파일들을 겹치면 씁니다.` : '지금 겹친 파일의 자리는 없습니다.');
  }

  // ───────────────────────── 자리 맞추기(44차) ─────────────────────────

  /** 보기에서만 그 자세로 옮긴다. left는 맞춘 뒤에도 남은 어긋남(m) */
  private move(l: Layer, pose: Pose | null, left = 0): void {
    this.halt();
    const first = this.host.first();
    if (!first || !this.has(l) || JSON.stringify(pose) === JSON.stringify(l.pose)) return;
    const old = l.pose;
    l.pose = pose;
    this.settle(l, first);
    this.host.stage();
    this.draw();
    void this.keep(l);
    const unit = first.index.lengthUnit;
    // 그물의 점(float32)에서 오는 0.1 mm 안쪽은 어긋남이라 하지 않는다
    const said = (): string => {
      if (!pose) return uiText(`"${l.name}" 파일을 파일에 적힌 자리로 되돌렸습니다.`);
      const text = uiText(`"${l.name}" 파일을 보기에서만 움직였습니다. ${uiText(poseText(pose, unit))}.`);
      return left > 1e-4 ? `${text} ${uiText(`맞춘 뒤에도 ${fmtMeasureLength(left, unit)} 어긋나 있습니다.`)}` : text;
    };
    l.hush();
    l.hush = this.host.notify('info', said, { label: '되돌리기', run: () => this.move(l, old) });
  }

  /** 두 파일의 지도 변환으로 맞출 자세. 맞출 수 없는 까닭이 있으면 그 글, 견줄 것이 없으면 null */
  private byMap(l: Layer): (() => Fit | null) | string | null {
    const first = this.host.first();
    const [a, b, own] = [first?.index.map, l.raw?.index.map, l.raw?.own];
    if (!first || !a || !b || !own) return null;
    if (otherCrs(a, b)) return `지도 좌표계가 달라(${a.crs} · ${b.crs}) 지도 좌표로는 맞출 수 없습니다.`;
    const seat = this.seat(l, first);
    if (mapGap(a, b, frameOf(l.pose, seat), l.box!) <= MAP_SLACK) return '두 파일의 지도 좌표가 지금 자리에서 같습니다.';
    return () => fitMaps(a, b, seat, own);
  }

  private mapFit(l: Layer): void {
    const run = this.has(l) && this.byMap(l);
    const r = typeof run === 'function' && run();
    if (r) this.move(l, r.pose, r.left);
  }

  private align(l: Layer): void {
    const first = this.host.first();
    if (!first || !l.raw?.own) return;
    const map = this.byMap(l);
    alignDialog({ name: l.name, unit: first.index.lengthUnit, pose: l.pose, map: typeof map === 'function' ? () => this.mapFit(l) : map, past: l.past && JSON.stringify(l.past) !== JSON.stringify(l.pose) ? () => this.move(l, l.past) : null, apply: (p) => this.move(l, p), pick: (n) => this.pickPoints(l, n) });
  }

  private pickPoints(l: Layer, need: 1 | 2): void {
    const v = this.host.viewer();
    if (!v || !this.has(l)) return;
    this.halt();
    this.host.measureOff();
    this.host.fade(false);
    if (!l.shown) this.toggle(l);
    const turn = (): void => {
      this.host.fade(false);
      this.dress();
      if (l.far) void v.fit();
    };
    const tool = new PointPicker(v, l.name, need, turn, (own, to) => this.matched(l, own, to), () => this.halt(), l.far ? () => this.go(l) : null);
    this.picking = { l, tool };
    this.host.fade(true);
    this.dress();
    this.draw();
    if (l.far) this.go(l);
  }

  private matched(l: Layer, own: P3[], to: P3[]): void {
    this.halt();
    const first = this.host.first();
    if (!first || !l.raw) return;
    const r = fitPoints(own, to, l.pose, this.seat(l, first));
    if ('pose' in r) return this.move(l, r.pose, r.left);
    const len = (m: number): string => fmtMeasureLength(m, first.index.lengthUnit);
    const [p, q] = [r.own, r.to];
    l.hush();
    l.hush = this.host.notify(
      'warn',
      () =>
        uiText(
          r.why === 'apart'
            ? `두 점의 사이가 두 파일에서 ${len(Math.hypot(p[0] - q[0], p[1] - q[1]))} 달라 맞추지 않았습니다. 옮길 파일은 수평 ${len(p[0])}·높이 ${len(p[1])}, 다른 파일은 수평 ${len(q[0])}·높이 ${len(q[1])}입니다. 같은 점을 찍었는지 확인해 주세요.`
            : `두 점이 수평으로 ${len(Math.min(p[0], q[0]))}밖에 떨어져 있지 않아 돌릴 각을 정할 수 없습니다. 수평으로 먼 두 점을 찍어 주세요.`,
        ),
      { label: '다시 찍기', run: () => this.pickPoints(l, 2) },
    );
  }

  /** 점 찍기를 그만둔다(측정을 시작하거나 첫 모형의 보기를 바꿔도) */
  halt(): void {
    const p = this.picking;
    if (!p) return;
    const inside = this.el.contains(document.activeElement);
    this.picking = null;
    p.tool.stop();
    // 간섭 탭이 막 짚은 것이면 그대로 둔다
    if (!this.host.lit()?.size) this.host.fade(false);
    this.dress();
    this.draw();
    if (inside) this.el.querySelector<HTMLElement>(`[data-key="set${p.l.k}"]`)?.focus({ preventScroll: true });
  }

  /** 걷는다(워커도 끝낸다). 장면은 부르는 쪽이 다시 세운다 */
  private drop(l: Layer): void {
    const inside = this.el.contains(document.activeElement);
    if (this.picking) this.halt();
    const at = this.layers.indexOf(l);
    this.layers.splice(at, 1);
    l.hush();
    l.client.dispose();
    l.axes?.clear();
    if (this.picked?.layer === l) this.host.unpick();
    this.draw();
    // 초점이 그 줄에 있었으면 다음 파일의 같은 단추로, 없으면 이 목록을 연 단추로
    if (inside && !this.el.contains(document.activeElement)) (this.el.querySelectorAll<HTMLElement>('.over-off')[Math.min(at, this.layers.length - 1)] ?? this.host.home).focus({ preventScroll: true });
  }

  private remove(l: Layer): void {
    this.drop(l);
    if (l.ready) this.host.stage();
  }

  /** 첫 모형을 닫을 때: 모두 걷고 워커를 끝낸다 */
  clear(): void {
    this.halt();
    for (const l of this.layers) {
      l.hush();
      l.client.dispose();
      l.axes?.clear();
    }
    this.layers = [];
    // 저장이 막힌 브라우저에서도 고른 짝은 탭을 닫을 때까지 쓴다
    this.memo = this.memo.store ? { store: this.memo.store } : {};
    this.level = null;
    this.picked = null;
    this.draw();
  }

  private toggle(l: Layer): void {
    l.shown = !l.shown;
    if (!l.shown && this.picked?.layer === l) this.host.unpick();
    this.dress();
    this.draw();
  }

  /** 실이나 격자를 켜고 끈다(장면에 얹거나 뺀다) */
  private extra(l: Layer, what: 'rooms' | 'grids'): void {
    const first = this.host.first();
    if (!first) return;
    l[what] = !l[what];
    if (what === 'rooms' && !l.rooms && this.picked?.layer === l && l.raw!.rooms.has(this.picked.id)) this.host.unpick();
    this.settle(l, first);
    this.host.stage();
    this.draw();
  }

  /** 그 파일이 보이는 자리로 간다 */
  private go(l: Layer): void {
    if (!this.has(l) || !l.meshes.length) return;
    if (!l.shown) this.toggle(l);
    void this.host.viewer()?.fitItems(l.meshes.map((m) => m.id));
  }

  // ───────────────────────── 장면 ─────────────────────────

  /** 장면에 얹을 그물 */
  meshes(): Mesh3d[] {
    return this.layers.flatMap((l) => (l.ready ? l.meshes : []));
  }

  /** 켠 격자의 선 */
  lines(): LineSet3d[] {
    return this.layers.flatMap((l) => l.lines);
  }

  /** 저장할 그림에 켠 격자의 이름을 적는다 */
  async stamp(image: Blob): Promise<Blob> {
    let out = image;
    for (const l of this.layers) if (l.grids && l.axes) out = await l.axes.stamp(out);
    return out;
  }

  /** own(첫 모형)과 멀지 않은 겹친 파일들을 함께 감싸는 상자. seen이면 켜 둔 파일의 보이는 층만 */
  bounds(own: Box | null, seen = false): Box | null {
    const within = (l: Layer): Box | null => (seen && l.floor ? [...l.floor].reduce<Box | null>((b, id) => joinBox(b, l.parts.get(id)?.box ?? null), null) : l.box);
    return this.layers.filter((l) => l.ready && !l.far && (l.shown || !seen)).reduce((b, l) => joinBox(b, within(l)), own);
  }

  /** 켜 둔(멀지 않은) 겹친 그물 가운데 보이는 층의 id */
  seen(): string[] {
    return this.layers.flatMap((l) => (l.ready && l.shown && !l.far ? l.meshes.filter((m) => !l.floor || l.floor.has(elementOf(m))).map((m) => m.id) : []));
  }

  mesh(id: string): Mesh3d | undefined {
    return this.owner(id)?.layer.meshes.find((m) => m.id === id);
  }

  /** 간섭 탭에 줄 파일들(43차) — 숨긴 파일도 지금 자리에서 견준다. 켠 실은 부딪힐 것이 아니므로 뺀다 */
  sources(): ClashFile[] {
    const unit = this.host.first()?.index.lengthUnit;
    return this.layers.flatMap((l) => {
      if (!l.ready || !l.tree || !unit) return [];
      const { parts, raw } = l;
      const place = (): Place => {
        const f = frameOf(l.pose, this.seat(l, this.host.first()!));
        return { index: raw!.index, into: (p) => into(f, p) };
      };
      return [{ k: l.k, name: l.name, client: l.client, tree: l.tree, meshes: l.rooms ? l.meshes.filter((m) => !raw!.rooms.has(elementOf(m))) : l.meshes, box: (id: ExpressId) => parts.get(id)?.box, failed: l.failed, late: { late: raw!.rough, warnings: [] }, place, ...(l.pose ? { moved: poseText(l.pose, unit) } : {}) }];
    });
  }

  /** 처음 연 파일과 합쳐 저장할 파일들(58차): 지금 맞춘 자리로 */
  merging(): MergeFile[] {
    const first = this.host.first();
    return this.layers.flatMap((l) => {
      const { raw, tree, pose } = l;
      if (!first || !l.ready || !raw || !tree) return [];
      const f = frameOf(pose, this.seat(l, first));
      const seat = { c: f.c, s: f.s, at: between(f, first.index.shift, raw.index.shift) };
      return [{ name: l.name, elements: tree.elementCount(), seat, moved: pose ? poseText(pose, first.index.lengthUnit) : '', far: l.far, key: String(l.k), picks: l.picks, ask: (step) => l.client.query({ q: 'merge', step }) }];
    });
  }

  /** 도면에 함께 자를 파일들(77차 — drawfiles.ts): 보이는 것만, 지금 자리로 */
  drafts(): Drafts {
    const first = this.host.first();
    const on = this.layers.filter((l) => l.ready && l.shown);
    return {
      files: on.flatMap((l): Draft[] => {
        const { raw, tree, meshes, parts, rooms, grids, name, client, pose } = l;
        return !first || !raw || !tree || l.far ? [] : [{ name, tree, client, index: raw.index, raw, at: frameOf(pose, this.seat(l, first)), rise: pose?.move[2] ?? 0, meshes, parts, rooms, grids, gone: () => !this.has(l) }];
      }),
      far: on.filter((l) => l.far).map((l) => l.name),
      storey: this.host.storey()?.storey ?? null,
      xray: this.host.xray(),
    };
  }

  /** 3D 모델로 저장할 파일들(54차). 켠 실도 넣는다. X-ray로 첫 모형의 일부만 남기면 겹친 파일은 고른 층에 든 것만 제대로 보인다(dress) */
  sheets(): SaveSource[] {
    const xray = this.host.xray();
    return this.layers.flatMap((l) => {
      const { tree, raw } = l;
      if (!l.ready || !tree || !raw) return [];
      return [{ name: l.name, tree, meshes: l.meshes, seen: (id) => l.shown && (l.floor ? l.floor.has(id) : !xray), whole: (id) => !raw.rooms.has(id), lost: raw.lost, far: l.far, client: l.client }];
    });
  }

  meshesOf(k: number, id: ExpressId): readonly string[] {
    return this.layers.find((l) => l.k === k)?.parts.get(id)?.meshes ?? [];
  }

  /** 보이기와 옅은 모양을 건다(바뀐 그물만. fresh는 장면을 다시 세워 앞에 건 것이 풀렸을 때) */
  dress(fresh = false): void {
    const v = this.host.viewer();
    if (!v) return;
    const lit = this.host.lit();
    const now = this.picking;
    // 점을 찍는 동안 앱이 첫 모형의 보기를 바꾸면(숨기기·색칠·간섭 탭) 어느 파일의 점인지 가릴 수 없으므로 그만둔다
    if (now && (lit ? lit.size > 0 || !now.tool.own : now.tool.own)) return this.halt();
    const level = this.host.storey();
    const first = this.host.first();
    if (first && (level?.storey !== this.level?.storey || level?.plan !== this.level?.plan)) {
      this.level = level;
      for (const l of this.layers) this.pair(l, first);
      this.draw();
    }
    const xray = this.host.xray();
    const looks: [string, ReturnType<typeof wear>][] = [];
    for (const l of this.layers) {
      if (fresh) l.worn.clear();
      for (const m of l.meshes) {
        const color = lit?.get(m.id);
        const inside = !l.floor || l.floor.has(elementOf(m));
        // 층을 고른 X-ray는 첫 모형처럼 다른 층을 숨기지 않고 옅게 둔다. 간섭 탭이 짚은 것은 숨긴 파일의 것이라도 제 색으로 보인다
        const on = !!color || (l.shown && (inside || xray));
        const faint = !color && (now ? (l === now.l) !== now.tool.own : !!lit || (xray && !(l.floor && inside)));
        const s = (on ? 0 : WORN.off) + (faint ? WORN.faint : 0) + (color ? WORN.lit : 0);
        const was = l.worn.get(m.id) ?? 0;
        if (s) l.worn.set(m.id, s);
        else l.worn.delete(m.id);
        if ((s ^ was) & WORN.off) v.setItemVisible(m.id, on);
        if (color) looks.push([m.id, wear(spotLook(color))]);
        else if ((s ^ was) & ~WORN.off) looks.push([m.id, faint ? wear(spotLook()) : null]);
      }
      // 층 평면에서는 첫 모형의 격자처럼 절단 높이 바로 아래로 옮긴다. 그 층에 격자가 없으면 그 파일의 것을 모두 보인다(격자를 한 층에만 적은 파일)
      const plan = !!level?.plan && !l.raw?.index.grids?.some((g) => l.floor?.has(g.id));
      if (l.grids) l.axes?.show((id) => l.shown && (!l.floor || plan || l.floor.has(id)), level?.plan && first ? planCutZ(level.storey, first.index.shift) - 0.001 : undefined);
    }
    if (looks.length) v.setItemLooks(looks);
    if (fresh) now?.tool.mark();
  }

  // ───────────────────────── 고르기 ─────────────────────────

  private owner(id: string): { layer: Layer; id: ExpressId } | null {
    const m = /^o(\d+):(\d+)/.exec(id);
    const layer = m && this.layers.find((l) => l.k === Number(m[1]));
    return layer ? { layer, id: Number(m[2]) } : null;
  }

  owns(id: string): boolean {
    return !!this.owner(id);
  }

  /** 그물 id의 요소를 고른 것으로 둔다(빈 글이면 푼다). 강조와 속성 칸은 앱이 다시 그린다 */
  pick(id: string): void {
    this.picked = this.owner(id);
  }

  /** 고른 것의 그물 id */
  highlighted(): readonly string[] {
    return (this.picked && this.picked.layer.parts.get(this.picked.id)?.meshes) ?? [];
  }

  pickedBox(): Box | null {
    return (this.picked && this.picked.layer.parts.get(this.picked.id)?.box) ?? null;
  }

  /** 고른 것의 속성을 읽기만 하게 그린다. 고른 것이 없으면 false */
  show(box: HTMLElement): boolean {
    const p = this.picked;
    if (!p) return false;
    const from = (): HTMLElement => h('p', { class: 'note over-from' }, h('span', {}, '겹친 파일(보기만):'), ' ', data(p.layer.name));
    box.replaceChildren(from(), h('p', { class: 'note' }, '속성을 불러오는 중…'));
    const none = (): never => {
      throw new Error('read-only');
    };
    p.layer.client.element(p.id).then(
      (info) => {
        if (this.picked !== p) return;
        replaceProps(box, propsView(info, { view: from(), copy: (text, what) => this.host.copy(text, what), edit: none, targets: () => [], reach: () => 0 }));
      },
      (e: unknown) => {
        if (this.picked !== p) return;
        const why = h('p', { class: 'empty' });
        box.replaceChildren(from(), why);
        this.host.say(why, () => propsErrorText(e));
      },
    );
    return true;
  }

  // ───────────────────────── 목록 ─────────────────────────

  private say(l: Layer, text: string): void {
    l.text = text;
    if (l.said.textContent !== text) l.said.textContent = text;
  }

  private draw(): void {
    if (this.picking) {
      const { el } = this.picking.tool;
      if (el.parentNode === this.el) return;
      this.el.replaceChildren(el);
      return el.querySelector<HTMLElement>('[data-key=pick]')!.focus({ preventScroll: true });
    }
    if (!this.layers.length) return this.el.replaceChildren();
    const unit = this.host.first()?.index.lengthUnit;
    const at = this.el.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : undefined;
    const rows = this.layers.map((l) => {
      const eye = h('button', { type: 'button', class: 'icon-btn', title: l.shown ? '숨기기' : '보이기', 'aria-label': `보이기: ${l.name}`, 'data-key': `eye${l.k}`, disabled: !l.ready }, icon(l.shown ? 'eye' : 'eyeOff', 16));
      setPressed(eye, l.shown);
      eye.addEventListener('click', () => this.toggle(l));
      l.said.textContent = l.text;
      const words = [data(l.name, 'over-name'), l.said];
      let go: HTMLElement = h('div', { class: 'legend-item' }, ...words);
      if (l.ready && l.meshes.length) {
        go = h('button', { type: 'button', class: 'legend-item', title: '이 파일로 가기', 'data-key': `go${l.k}` }, ...words);
        go.addEventListener('click', () => this.go(l));
      }
      const off = h('button', { type: 'button', class: 'icon-btn over-off', title: '빼기', 'aria-label': `빼기: ${l.name}`, 'data-key': `off${l.k}` }, icon('close', 16));
      off.addEventListener('click', () => this.remove(l));
      const acts = h('div', { class: 'over-acts' });
      const act = (key: string, label: string, title: string, run: () => void, on?: boolean): void => {
        const b = h('button', { type: 'button', class: 'mini', title, 'data-key': `${key}${l.k}`, 'aria-pressed': on === undefined ? null : String(on) }, label);
        b.addEventListener('click', run);
        acts.append(b);
      };
      if (l.ready && l.raw?.own) act('set', '자리 맞추기', '보기에서만 옮기고 돌려 다른 파일에 맞춥니다', () => this.align(l));
      if (l.ready && l.raw?.rooms.size) act('rooms', '실', '이 파일의 실을 보입니다', () => this.extra(l, 'rooms'), l.rooms);
      if (l.ready && l.raw?.index.grids?.length) act('grids', '격자', '이 파일의 격자를 보입니다', () => this.extra(l, 'grids'), l.grids);
      const notes = [...(l.pose && unit ? [poseText(l.pose, unit)] : []), ...l.fit, ...l.notes, ...l.floorNotes];
      return h('li', { class: 'over-row' }, eye, go, off, l.ready ? null : l.bar, ...notes.map((t) => h('p', { class: 'note' }, t)), acts.childElementCount ? acts : null);
    });
    // 목록을 접어도 옮긴 채라는 것이 보이게 머리에도 적는다(51차)
    const moved = this.layers.filter((l) => l.pose).length;
    const fold = h('details', { open: !this.folded }, h('summary', { class: 'legend-head', 'data-key': 'fold' }, h('strong', {}, '겹친 파일'), h('span', { class: 'count' }, fmtCount(rows.length)), moved ? h('span', { class: 'badge' }, `옮김 ${fmtCount(moved)}개`) : null));
    const own = h('div', { class: 'over-acts over-seats', role: 'group', 'aria-label': '맞춘 자리' });
    const act = (key: string, label: string, title: string, run: () => void): void => {
      const b = h('button', { type: 'button', class: 'mini', title, 'data-key': key }, label);
      b.addEventListener('click', run);
      own.append(b);
    };
    if (this.layers.some((l) => l.ready)) act('merge', 'IFC 하나로 저장', '처음 연 파일에 겹친 파일을 지금 자리로 더해 IFC 파일 하나로 저장합니다. 파일마다 무엇이 바뀌는지 먼저 보입니다', () => this.host.merge());
    if (moved) act('pack', '자리 저장', '맞춘 자리를 작은 파일로 저장해 다른 기기로 옮깁니다. 두 파일의 이름과 프로젝트의 GlobalId, 지도 좌표와 진북, 놓인 범위, 옮긴 값만 담습니다', () => void this.pack());
    if (this.layers.some((l) => l.ready)) act('unpack', '자리 불러오기', '다른 기기에서 저장한 맞춘 자리를 불러옵니다. 그때와 다른 것이 있으면 옮기지 않고 묻습니다', () => this.input.click());
    fold.append(h('ul', { class: 'legend-list', role: 'list' }, ...rows), own, h('p', { class: 'hint' }, '겹친 파일은 고치지 않습니다. 측정·단면·층·간섭 찾기·도면(DXF·PDF)·3D 모델 저장은 겹친 파일도 함께 다루고, 숨기기·격리·색칠·일람표·검사·비교·이슈와 Ctrl+S 저장은 처음 연 파일만 다룹니다. 모두 담은 IFC는 「IFC 하나로 저장」으로 만듭니다.'));
    fold.addEventListener('toggle', () => (this.folded = !fold.open));
    this.el.replaceChildren(h('section', { class: 'legend over', 'aria-label': '겹친 파일' }, fold), this.input);
    if (at) this.el.querySelector<HTMLElement>(`[data-key="${at}"]`)?.focus({ preventScroll: true });
  }
}
