/**
 * 겹쳐 보기(42차): 연 모형(첫 모형) 위에 다른 IFC를 보기만으로 얹는다. 처음 쓸 때 나눠 받는다.
 *
 * - 파일마다 모델 워커를 따로 띄워(client.ts) 속성을 읽을 때까지 둔다. 여러 파일은 하나씩 차례로 연다(둘을 함께 풀면 메모리의 꼭대기가 두 배다).
 *   열지 못하거나 메모리가 모자라면 그 파일만 걷고, 연 뒤에 워커가 멈추면 그림은 두고 속성만 볼 수 없다. 첫 모형과 편집에는 닿지 않는다
 * - 자리는 파일에 적힌 모형 좌표 그대로다. 겹친 파일은 자기 원점(shift)으로 열고, 두 원점의 차이를 그물의 원점(행렬이 있으면 행렬의 이동)에 float64로 더한다.
 *   원점은 1 m 단위의 정수라 더해도 끝자리를 잃지 않는다. 첫 모형의 원점으로 열게 하면 두 파일이 멀 때 형상의 점(float32)이 mm를 잃는다
 * - 멀리 떨어졌거나 지도 변환·진북이 첫 모형과 다르면 옮기지 않고 알린다(misfits)
 * - 그물 id는 `o<차례>:<제품>`이라 첫 모형의 id(`<모형>:<제품>` — scene.ts parseMeshId)로 읽히지 않는다. 숨기기·격리·층·일람표·검사·비교·이슈·저장은 모두 그 꼴의 id나
 *   첫 모형의 SceneBuilder만 보므로 겹친 것이 섞이지 않는다. 고르기·측정·단면은 장면에 든 그물이라 겹친 것에도 걸린다
 */
import type { Mesh3d, Viewer3d } from 'opencad-viewer3d';
import type { ExpressId, ModelIndexData, Rgba } from '../contracts';
import type { ClashFile } from './clash';
import { Cancelled, ModelClient, openErrorText, OUT_OF_MEMORY, propsErrorText, type Stage } from './client';
import { data, h, icon, setPressed, type ToastAction, type ToastKind } from './dom';
import { fmtCount } from './format';
import { propsView, replaceProps } from './propsview';
import { SceneBuilder } from './scene';
import { uiText } from './screen';
import { TreeModel } from './tree';
import { defaultHiddenClasses, spotLook, wear } from './visibility';
import { createModelWorker } from './workers';
import './overlay.css';

type P3 = [number, number, number];
export type Box = [number, number, number, number, number, number];
/** 자리를 견줄 것(첫 모형·겹친 파일). 상자는 그 파일의 장면 좌표(m) */
export type Placed = { index: Pick<ModelIndexData, 'shift' | 'map' | 'north'>; box: Box | null };

export interface OverlayHost {
  viewer(): Viewer3d | null;
  /** 첫 모형(닫혔으면 null) */
  first(): Placed | null;
  /** 시험에서 겹친 파일을 읽을 손님 */
  client?: () => ModelClient;
  read(file: Blob): Promise<ArrayBuffer>;
  /** 파일을 읽지 못한 까닭(화면 글의 한국어 원문) */
  unread(e: unknown, file: Blob): string;
  stageText(stage: Stage): string;
  /** 장면을 다시 세운다(첫 모형의 보기·고른 것·숨긴 것·단면은 그대로) */
  stage(): void;
  /** X-ray로 첫 모형의 일부만 남기거나 간섭 탭이 두 요소만 짚어, 겹친 것도 옅게 그릴 때 */
  ghost(): boolean;
  /** 간섭 탭이 짚은 그물 id와 그 색(43차) */
  lit(): ReadonlyMap<string, Rgba> | null;
  /** 겹친 것에서 고른 것을 푼다 */
  unpick(): void;
  /** 옮긴 글을 넣고, 화면 언어를 바꾸면 다시 만든다 */
  say(el: HTMLElement, text: () => string): void;
  copy(text: string, what: string): void;
  notify(kind: ToastKind, text: string | (() => string), action?: ToastAction): void;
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
export function joinBox(a: Box | null, b: Box | null): Box | null {
  return a && b ? (a.map((v, k) => (k < 3 ? Math.min(v, b[k]!) : Math.max(v, b[k]!))) as Box) : (a ?? b);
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

/** 두 지도 변환이 box(첫 모형의 장면 좌표)의 꼭짓점을 놓는 자리가 가장 크게 벌어진 거리(m) */
function mapGap(a: NonNullable<ModelIndexData['map']>, b: NonNullable<ModelIndexData['map']>, d: P3, box: Box): number {
  let most = 0;
  for (let i = 0; i < 8; i++) {
    const p = [0, 1, 2].map((k) => box[i & (1 << k) ? k + 3 : k]!) as P3;
    const at = (m: typeof a, q: P3): number[] => m.rows.map((r) => (r[0] * q[0] + r[1] * q[1] + r[2] * q[2] + r[3]) * m.toMetre);
    const [x, y] = [at(a, p), at(b, [p[0] - d[0], p[1] - d[1], p[2] - d[2]])];
    most = Math.max(most, Math.hypot(...x.map((v, k) => v - y[k]!)));
  }
  return most;
}

/**
 * 겹친 파일의 자리를 믿을 수 있는지: 첫 모형에서 먼 거리(m, 멀지 않으면 0)와, 좌표의 기준이 다르다는 줄들(한국어 원문).
 * 진북은 지도 변환이 두 파일에 다 있으면 견주지 않는다(명세: 지도 변환이 있으면 TrueNorth는 참고일 뿐이다)
 */
export function misfits(first: Placed, own: Placed): { far: number; notes: string[]; differs: boolean } {
  const d = offset(first.index.shift, own.index.shift);
  const box = own.box && moveBox(own.box, d);
  const far = farApart(first.box, box);
  const notes = far ? [`첫 모형에서 ${span(far)} 떨어져 있음`] : [];
  const [a, b] = [first.index.map, own.index.map];
  if (a && b) {
    const all = joinBox(first.box, box);
    const gap = all ? mapGap(a, b, d, all) : 0;
    if (gap > MAP_SLACK) notes.push(`지도 좌표 변환이 달라 같은 모형 좌표가 지도에서는 ${span(gap)} 떨어진 곳임`);
  } else {
    const diff = Math.abs((own.index.north ?? 0) - (first.index.north ?? 0)) % 360;
    const turn = Math.min(diff, 360 - diff);
    if (turn > NORTH_SLACK) notes.push(`진북이 첫 모형과 ${Number(turn.toFixed(2))}° 다름`);
  }
  const differs = notes.length > 0;
  if (!a !== !b) notes.push('지도 좌표 변환이 두 파일 가운데 하나에만 있음');
  return { far, notes, differs };
}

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
  /** 줄에 적을 것(한국어 원문): 진행이나 요소 수, 알릴 것들 */
  text: string;
  notes: string[];
  bar: HTMLProgressElement;
  said: HTMLElement;
  meshes: Mesh3d[];
  /** 요소마다의 그물 id와 상자(첫 모형의 장면 좌표) */
  parts: Map<ExpressId, { meshes: readonly string[]; box: Box }>;
  box: Box | null;
  /** 뷰어에 건 보이기와 옅게 */
  worn: { shown: boolean; ghost: boolean };
}

export class Overlays {
  readonly el = h('div', { class: 'legend-box' });
  private layers: Layer[] = [];
  private seq = 0;
  private queue: Promise<unknown> = Promise.resolve();
  /** 겹친 것 가운데 고른 요소 하나 */
  picked: { layer: Layer; id: ExpressId } | null = null;
  /** 목록을 접었는지 */
  private folded = false;
  /** 뷰어에 제 색으로 걸어 둔 그물(43차) */
  private litNow: string[] = [];

  constructor(private readonly host: OverlayHost) {}

  /** 파일들을 차례로 연다. 끝나면 얹은 수를 준다 */
  async add(files: readonly File[]): Promise<number> {
    const made = files.map((file) => {
      const l: Layer = {
        k: ++this.seq,
        name: file.name,
        client: this.host.client?.() ?? new ModelClient({ createModelWorker }),
        tree: null,
        failed: 0,
        ready: false,
        shown: true,
        far: false,
        text: '차례를 기다리는 중',
        notes: [],
        bar: h('progress', { max: 1, value: 0, 'aria-label': '파일 여는 진행' }),
        said: h('span', { class: 'sub', role: 'status' }),
        meshes: [],
        parts: new Map(),
        box: null,
        worn: { shown: true, ghost: false },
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
      const first = this.host.first();
      if (!this.has(l) || !first) return false;
      const doubts = this.place(l, b, r.index!, first);
      l.failed = r.failed;
      if (r.failed) l.notes.push(`형상을 만들지 못한 요소 ${fmtCount(r.failed)}개`);
      l.ready = true;
      this.host.stage();
      // 첫 모형에 그릴 것이 없으면 보고 있는 자리가 정해지지 않았다
      if (!first.box && !this.layers.some((x) => x !== l && x.box)) this.go(l);
      if (doubts.length)
        this.host.notify(
          'warn',
          () => uiText(`겹친 파일 "${l.name}"의 자리를 확인해 주세요: ${doubts.map(uiText).join(' · ')}. 파일에 적힌 모형 좌표 그대로 놓았습니다.`),
          l.far ? { label: '그 파일로 가기', run: () => this.go(l) } : undefined,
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

  /** 받은 형상을 첫 모형의 장면 좌표로 옮긴다. 자리를 믿기 어려우면 그 까닭들을 준다 */
  private place(l: Layer, b: SceneBuilder, index: ModelIndexData, first: Placed): string[] {
    const d = offset(first.index.shift, index.shift);
    const still = !d.some(Boolean);
    const tree = (l.tree = new TreeModel(index.tree, index.classes));
    // 실과 개구부는 첫 모형처럼 그리지 않는다. 켤 자리가 없으므로 장면에도 넣지 않는다
    const hidden = defaultHiddenClasses(tree);
    let own: Box | null = null;
    for (const [id, p] of b.products) {
      if (!p.meshes.length || hidden.has(tree.clsOf(id))) continue;
      own = joinBox(own, moveBox(p.bbox, [0, 0, 0]));
      l.parts.set(id, { meshes: p.meshes.map((m) => `o${m}`), box: moveBox(p.bbox, d) });
    }
    l.box = own && moveBox(own, d);
    const fit = misfits(first, { index, box: own });
    l.far = fit.far > 0;
    l.notes = fit.notes;
    for (const m of b.meshes) {
      const [, id] = m.group!.split(':');
      if (!l.parts.has(Number(id))) continue;
      const at: Partial<Mesh3d> = {};
      if (!still && m.matrix) {
        const t = Float64Array.from(m.matrix);
        for (let k = 0; k < 3; k++) t[12 + k]! += d[k]!;
        at.matrix = t;
      } else if (!still) at.origin = (m.origin ?? [0, 0, 0]).map((v, k) => v + d[k]!) as P3;
      // 멀리 있는 것까지 전체 보기에 넣으면 첫 모형이 점이 된다
      l.meshes.push({ ...m, ...at, id: `o${m.id}`, group: `o${m.group}`, ...(l.far ? { fit: false } : {}) });
    }
    l.text = `요소 ${fmtCount(tree.elementCount())}개`;
    if (!l.meshes.length) l.notes.push('그릴 형상이 없음');
    return fit.differs ? [...fit.notes] : [];
  }

  /** 걷는다(워커도 끝낸다). 장면은 부르는 쪽이 다시 세운다 */
  private drop(l: Layer): void {
    const inside = this.el.contains(document.activeElement);
    const at = this.layers.indexOf(l);
    this.layers.splice(at, 1);
    l.client.dispose();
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
    for (const l of this.layers) l.client.dispose();
    this.layers = [];
    this.picked = null;
    this.draw();
  }

  private toggle(l: Layer): void {
    l.shown = !l.shown;
    if (!l.shown && this.picked?.layer === l) this.host.unpick();
    this.dress();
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

  /** own(첫 모형)과 멀지 않은 겹친 파일들을 함께 감싸는 상자. seen이면 켜 둔 파일만 */
  bounds(own: Box | null, seen = false): Box | null {
    return this.layers.filter((l) => l.ready && !l.far && (l.shown || !seen)).reduce((b, l) => joinBox(b, l.box), own);
  }

  /** 켜 둔(멀지 않은) 겹친 그물의 id */
  seen(): string[] {
    return this.layers.flatMap((l) => (l.ready && l.shown && !l.far ? l.meshes.map((m) => m.id) : []));
  }

  mesh(id: string): Mesh3d | undefined {
    return this.owner(id)?.layer.meshes.find((m) => m.id === id);
  }

  /** 간섭 탭에 줄 파일들(43차) — 숨긴 파일도 견준다 */
  sources(): ClashFile[] {
    return this.layers.flatMap((l) => (l.ready && l.tree ? [{ k: l.k, name: l.name, client: l.client, tree: l.tree, meshes: l.meshes, box: (id: ExpressId) => l.parts.get(id)?.box, failed: l.failed }] : []));
  }

  meshesOf(k: number, id: ExpressId): readonly string[] {
    return this.layers.find((l) => l.k === k)?.parts.get(id)?.meshes ?? [];
  }

  /** 보이기와 X-ray의 옅은 모양을 건다(바뀐 파일만. fresh는 장면을 다시 세워 앞에 건 것이 풀렸을 때) */
  dress(fresh = false): void {
    const v = this.host.viewer();
    if (!v) return;
    const ghost = this.host.ghost();
    const lit = this.host.lit();
    const looks = new Map<string, ReturnType<typeof wear>>();
    const plain = ghost ? wear(spotLook()) : null;
    for (const l of this.layers) {
      if (fresh) l.worn = { shown: true, ghost: false };
      for (const { id } of l.meshes) {
        if (l.worn.shown !== l.shown) v.setItemVisible(id, l.shown);
        if (l.worn.ghost !== ghost) looks.set(id, plain);
      }
      l.worn = { shown: l.shown, ghost };
    }
    // 앞에 짚었던 것은 그 파일의 모양으로 되돌리고, 지금 짚은 것은 숨긴 파일의 것이라도 제 색으로 보인다
    for (const id of fresh ? [] : this.litNow) {
      const l = this.owner(id)?.layer;
      if (!l || lit?.has(id)) continue;
      v.setItemVisible(id, l.shown);
      looks.set(id, plain);
    }
    this.litNow = [];
    for (const [id, color] of lit ?? []) {
      if (!this.owner(id)) continue;
      this.litNow.push(id);
      v.setItemVisible(id, true);
      looks.set(id, wear(spotLook(color)));
    }
    if (looks.size) v.setItemLooks([...looks]);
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
    if (!this.layers.length) return this.el.replaceChildren();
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
      return h('li', { class: 'over-row' }, eye, go, off, l.ready ? null : l.bar, ...l.notes.map((t) => h('p', { class: 'note' }, t)));
    });
    const fold = h('details', { open: !this.folded }, h('summary', { class: 'legend-head', 'data-key': 'fold' }, h('strong', {}, '겹친 파일'), h('span', { class: 'count' }, fmtCount(rows.length))));
    fold.append(h('ul', { class: 'legend-list', role: 'list' }, ...rows), h('p', { class: 'hint' }, '보기만 합니다. 측정·단면·간섭 찾기는 겹친 파일도 함께 다루고, 숨기기·격리·층·색칠·일람표·검사·비교·이슈·저장은 처음 연 파일만 다룹니다.'));
    fold.addEventListener('toggle', () => (this.folded = !fold.open));
    this.el.replaceChildren(h('section', { class: 'legend over', 'aria-label': '겹친 파일' }, fold));
    if (at) this.el.querySelector<HTMLElement>(`[data-key="${at}"]`)?.focus({ preventScroll: true });
  }
}
