/**
 * 보이기·겉모습 상태(순수, DOM·GL 없음): 숨긴 요소, 숨긴 클래스, 격리(이 요소들만), X-ray(나머지 투명), 속성별 색칠.
 * 앱은 상태를 바꾼 뒤 visible(id)·look(id)로 제품마다 물어 뷰어에 건다(바뀐 것만 — 앱이 지난 값을 기억한다).
 *
 * - IfcSpace·개구부는 기본으로 숨긴다: 그 플래그(TREE_SPACE·TREE_OPENING)를 가진 마디의 클래스를 처음부터 숨긴 클래스에 넣는다
 *   (클래스 목록의 체크로 다시 켠다). 트리 줄의 보이기 단추로는 그 요소 하나만 따로 켠다(shown — 클래스 체크를 바꾸면 풀린다).
 * - 격리가 있으면 그 밖은 숨긴다. X-ray를 켜면 숨기지 않고 옅게(고르기 안 됨) 그린다.
 * - 격리가 없을 때 X-ray는 고른 것 밖을 옅게 한다(고른 것이 없으면 모두 옅게).
 */
import { TREE_OPENING, TREE_SPACE, type ExpressId, type Rgba, type TypeCode } from '../contracts';
import type { TreeModel } from './tree';

export const XRAY_ALPHA = 0.12;

export interface Look {
  opacity?: number;
  pickable?: boolean;
  color?: Rgba;
}

/**
 * 뷰어에 거는 꼴(43차). 뷰어는 준 칸만 바꾸고 없는 칸은 앞에 건 값을 그대로 둔다 — 색만 주면 앞의 옅기와 「고르기 안 됨」이, 옅기만 주면 앞의 색이 남는다.
 * 전에는 그대로 주어, 색칠을 켠 채 X-ray를 끄면 옅고 눌리지 않는 채로, X-ray에서 색칠을 끄면 옅은 것이 색을 띤 채로 남았다
 */
export const wear = (l: Look | null): { opacity: number | null; pickable?: boolean; color: Rgba | null } | null => l && { opacity: l.opacity ?? null, pickable: l.pickable, color: l.color ?? null };

/** 두 요소만 짚을 때(간섭 탭 — 43차): 짚은 것은 그 색으로, 나머지는 X-ray처럼 옅게. 색이 비치면(구멍 요청 — 48차) 그만큼 옅게 */
export const spotLook = (color?: Rgba): Look => (color ? { color, opacity: color[3] < 1 ? color[3] : undefined } : { opacity: XRAY_ALPHA, pickable: false });

export class Visibility {
  readonly hidden = new Set<ExpressId>();
  readonly hiddenClasses = new Set<TypeCode>();
  /** 숨긴 클래스에서 따로 보이게 한 요소(트리 줄의 보이기 단추 — setNodeVisible) */
  readonly shown = new Set<ExpressId>();
  isolated: Set<ExpressId> | null = null;
  /** 격리하는 동안만 보이게 한 숨긴 클래스의 요소(37차 — 사용자가 하나하나 고른 실. 격리를 풀면 다시 숨는다) */
  private lifted = new Set<ExpressId>();
  /** 격리 까닭(층만 보기·검색 결과 등 — 상태 막대 글) */
  isolateLabel = '';
  /** 격리 까닭이 화면 글(「고른 것」·「검색 결과」 — 한국어 원문, 번역층이 옮김)인지. 아니면 파일 글(층 이름) */
  isolateUi = false;
  xray = false;
  /** 속성별 색칠: 요소 → 색 */
  readonly colors = new Map<ExpressId, Rgba>();
  /** 고른 것(X-ray가 격리 없이 켜졌을 때 남길 것) */
  selected: ReadonlySet<ExpressId> = new Set();

  constructor(private readonly tree: TreeModel | null) {
    if (tree) for (const c of defaultHiddenClasses(tree)) this.hiddenClasses.add(c);
  }

  /** 요소가 보이는지(X-ray로 옅게 그리는 것도 보이는 것) */
  visible(id: ExpressId): boolean {
    if (this.hidden.has(id)) return false;
    if (this.classHidden(id)) return false;
    if (this.isolated && !this.isolated.has(id)) return this.xray;
    return true;
  }

  /** 격리로만 안 보이는지(숨긴 요소·숨긴 클래스가 아니다 — X-ray로 옅게 보여도 참. 21차: 층 평면 DXF에 그릴 다른 층의 보·지붕) */
  outside(id: ExpressId): boolean {
    return !!this.isolated && !this.isolated.has(id) && !this.hidden.has(id) && !this.classHidden(id);
  }

  /** 요소의 겉모습(없으면 기본) */
  look(id: ExpressId): Look | null {
    const ghost = this.ghosted(id);
    const color = this.colors.get(id);
    if (!ghost && !color) return null;
    const l: Look = {};
    if (color) l.color = color;
    if (ghost) {
      l.opacity = XRAY_ALPHA;
      l.pickable = false;
    }
    return l;
  }

  /** X-ray로 옅게 그릴 요소인지 */
  ghosted(id: ExpressId): boolean {
    if (!this.xray) return false;
    if (this.isolated) return !this.isolated.has(id);
    return this.selected.size ? !this.selected.has(id) : false;
  }

  /** X-ray가 켜졌고 남길 것이 없는지(앱이 뷰어 전체를 X-ray 그리기로 바꾼다) */
  get xrayAll(): boolean {
    return this.xray && !this.isolated && !this.selected.size;
  }

  /** 요소가 숨긴 클래스에 들어 숨는지(따로 보이게 한 요소는 아니다) */
  classHidden(id: ExpressId): boolean {
    const cls = this.tree ? this.tree.clsOf(id) : -1;
    return cls >= 0 && this.hiddenClasses.has(cls) && !this.shown.has(id) && !this.lifted.has(id);
  }

  /**
   * 트리 줄의 보이기·숨기기: 그 마디(id)와 아래 요소들(subtree — id 포함)의 숨김을 풀거나 건다.
   * 켤 때 그 마디가 숨긴 클래스(실·개구부 등)에 들면 그 요소 하나만 따로 보이게 한다 — 층·벽 같은 위 마디를 켤 때
   * 그 안의 실·개구부까지 한꺼번에 나오지는 않는다(아래 요소는 그대로 클래스 숨김)
   */
  setNodeVisible(id: ExpressId, subtree: Iterable<ExpressId>, on: boolean): void {
    for (const x of subtree) {
      if (on) this.hidden.delete(x);
      else this.hidden.add(x);
    }
    if (!on) this.shown.delete(id);
    else if (this.classHidden(id)) this.shown.add(id);
  }

  hide(ids: Iterable<ExpressId>): void {
    for (const id of ids) this.hidden.add(id);
  }

  /** own: 사용자가 바로 고른 요소들 — 숨긴 클래스(실)라도 격리하는 동안 보인다(37차 — 존의 실을 함께 고르고 「고른 것만 보기」를 누르면 빈 화면이었다) */
  isolate(ids: Iterable<ExpressId>, label = '', ui = false, own: Iterable<ExpressId> = []): void {
    this.isolated = new Set(ids);
    this.lifted = new Set(own);
    this.isolateLabel = label;
    this.isolateUi = ui;
    // 격리한 것은 숨김에서 꺼낸다(숨긴 요소를 격리하면 아무것도 안 보이지 않게)
    for (const id of this.isolated) this.hidden.delete(id);
  }

  /** 숨김·격리를 모두 푼다(숨긴 클래스는 그대로 — 공간·개구부는 클래스 목록에서 켠다. 트리에서 따로 켠 요소도 그대로) */
  showAll(): void {
    this.hidden.clear();
    this.lifted.clear();
    this.isolated = null;
    this.isolateLabel = '';
    this.isolateUi = false;
  }

  setClassVisible(cls: TypeCode, on: boolean): void {
    if (on) this.hiddenClasses.delete(cls);
    else this.hiddenClasses.add(cls);
    // 클래스 체크가 정한다: 그 클래스에서 따로 켠 요소는 풀린다(끄면 그 클래스가 모두 숨는다)
    if (this.tree) for (const id of [...this.shown]) if (this.tree.clsOf(id) === cls) this.shown.delete(id);
  }

  setColors(groups: { ids: ArrayLike<number>; color: Rgba }[]): void {
    this.colors.clear();
    for (const g of groups) for (let i = 0; i < g.ids.length; i++) this.colors.set(g.ids[i]!, g.color);
  }

  clearColors(): void {
    this.colors.clear();
  }
}

/** 기본으로 숨길 클래스: 공간(IfcSpace)·개구부 플래그를 가진 마디의 클래스 */
export function defaultHiddenClasses(tree: TreeModel): Set<TypeCode> {
  const out = new Set<TypeCode>();
  const t = tree.t;
  for (let i = 0; i < tree.size; i++) if (t.flags[i]! & (TREE_SPACE | TREE_OPENING)) out.add(t.cls[i]!);
  return out;
}

/**
 * 색칠 팔레트(범례 차례대로). 밝은·어두운 바탕에서 서로 구별되는 12색, 넘치면 황금각으로 색상을 돌려 만든다
 */
const PALETTE: Rgba[] = [
  [0.12, 0.47, 0.71, 1], [1.0, 0.5, 0.05, 1], [0.17, 0.63, 0.17, 1], [0.84, 0.15, 0.16, 1],
  [0.58, 0.4, 0.74, 1], [0.55, 0.34, 0.29, 1], [0.89, 0.47, 0.76, 1], [0.5, 0.5, 0.5, 1],
  [0.74, 0.74, 0.13, 1], [0.09, 0.75, 0.81, 1], [0.68, 0.78, 0.91, 1], [1.0, 0.73, 0.47, 1],
];

export function paletteColor(i: number): Rgba {
  if (i < PALETTE.length) return PALETTE[i]!;
  const hue = (i * 137.508) % 360;
  return hslToRgba(hue, 0.55, 0.5);
}

function hslToRgba(h: number, s: number, l: number): Rgba {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4), 1];
}

/** Rgba → CSS 색 */
export function cssColor(c: Rgba): string {
  return `rgb(${Math.round(c[0] * 255)} ${Math.round(c[1] * 255)} ${Math.round(c[2] * 255)})`;
}
