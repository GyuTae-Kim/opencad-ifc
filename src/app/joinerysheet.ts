/**
 * 창호표(80차, 순수 — DOM 없음): 문과 창의 종류마다 번호 · 앞에서 본 그림 · 크기 · 층마다의 개수를 한 칸에 적어 같은 축척으로 늘어놓는다. 묶고 번호를 매기는 것은 joinery.ts, 종이에 놓는 것은 sheet.ts, DXF는 dxf.ts.
 *
 * - 그림은 너머 모서리를 그리는 셈(beyond.ts)으로 앞에서 본 겉선이다. 문은 열려 나가는 쪽을 바라본다(명세의 배치 +Y). 유리도 뒤를 가린다
 * - 여는 선은 평면의 문 열림(doorswing.ts)과 같은 문에만 긋는다: 여는 방식이 적혀 있고, 어느 짝이 어느 쪽인지 명세가 정한 것. 창은 창짝마다의 방식을 글로만 적는다(창짝이 창의 어디에 있는지 재지 않는다).
 *   네모가 아닌 문(81차)에서는 여는 선의 끝이 문짝의 귀에 닿는다: 아치의 원호가 시작하는 데, 기운 윗변의 낮은 쪽 끝. 옆이 곧지 않으면(둥근 문) 폭의 15% 안쪽에서 잰다
 *   결정(2026-12-25): 여닫이는 꼭짓점이 경첩 쪽인 두 선이다. 반대로 그리는 나라가 있어(호주 · 뉴질랜드 — 검색 요지) 어느 쪽인지 표에 적는다. 미닫이와 접이는 미는 쪽을 가리키는 화살표다
 * - 칸의 너비는 그림과 글 가운데 넓은 쪽이고, 왼쪽 위부터 놓아 줄이 차면 다음 줄, 종이가 차면 다음 장이다. 한 줄의 칸은 높이가 같고 그림의 밑이 한 줄에 놓인다. 긴 글은 자르지 않고 꺾는다
 * - DXF는 축척을 모르므로 글자를 1:50에 맞춘다(종이에서 2 mm). 칸들은 한 장에 놓는다
 * - 일의 양: 종류마다 그림 한 번(그 요소의 삼각형과 모서리의 수), 축척마다 칸의 수
 */
import { beyondSteps } from './beyond';
import { chainsOf, DIM, type Chains } from './chains';
import { LEAVES, SHIFTS } from './doorswing';
import { coordDecimals, type Drawing } from './dxf';
import { isRough, sayer } from './footinch';
import { fmtCount } from './format';
import { ringOf, type JoineryKind, type JoinerySurvey } from './joinery';
import { growBounds, type Paced, type PlanCut, type PlanLine } from './plancut';
import { arrow } from './planmarks';
import type { Lettering, TextLine } from './roomtext';
import { widthOf } from './roomtext';
import { uiText } from './screen';
import { turnElements } from './turnedcut';

/** 여는 방식의 이름(IfcDoorTypeOperationEnum에서 왼쪽 · 오른쪽을 뺀 것 — IFC4X3까지) */
const DOORS: Record<string, string> = {
  SINGLE_SWING: '외여닫이',
  DOUBLE_SWING: '양쪽으로 열리는 외여닫이',
  DOUBLE_DOOR_SINGLE_SWING: '쌍여닫이',
  DOUBLE_DOOR_SINGLE_SWING_OPPOSITE: '두 짝이 서로 반대로 열리는 쌍여닫이',
  DOUBLE_DOOR_DOUBLE_SWING: '양쪽으로 열리는 쌍여닫이',
  SWING_FIXED: '한 짝만 여는 쌍여닫이',
  SLIDING_TO: '외미닫이',
  DOUBLE_DOOR_SLIDING: '쌍미닫이',
  FOLDING_TO: '접이문',
  DOUBLE_DOOR_FOLDING: '쌍접이문',
  REVOLVING: '회전문',
  REVOLVING_VERTICAL: '회전문',
  ROLLINGUP: '말아 올리는 문',
  LIFTING_HORIZONTAL: '들어 올리는 문',
};
/** 창짝의 여는 방식(IfcWindowPanelOperationEnum) */
const PANELS: Record<string, string> = {
  SIDEHUNG: '여닫이창',
  SIDEHUNGLEFTHAND: '여닫이창',
  SIDEHUNGRIGHTHAND: '여닫이창',
  TILTANDTURN: '여닫고 기울이는 창',
  TILTANDTURNLEFTHAND: '여닫고 기울이는 창',
  TILTANDTURNRIGHTHAND: '여닫고 기울이는 창',
  TOPHUNG: '위에 달린 창',
  BOTTOMHUNG: '아래에 달린 창',
  PIVOTHORIZONTAL: '가운데가 도는 창',
  PIVOTVERTICAL: '가운데가 도는 창',
  SLIDINGHORIZONTAL: '미닫이창',
  SLIDINGVERTICAL: '오르내리창',
  REMOVABLECASEMENT: '떼어 내는 창',
  FIXEDCASEMENT: '고정창',
};

/** 그림 하나(m — 잰 크기의 왼쪽 아래가 원점): 겉선, 형상이 차지하는 상자 */
interface Picture {
  lines: PlanLine[];
  box: [number, number, number, number];
}
/** 칸을 놓을 자리(m): 너비와, 한 장의 높이(끝이 없으면 Infinity) */
export interface Room {
  w: number;
  h: number;
}
/** 표에 적은 것의 수: 종류와 개수, 형상이 없는 것, 파일에 적힌 크기가 다른 종류, 가장 가까운 값을 적은 치수 */
export interface BoardCounts {
  doors: [kinds: number, items: number];
  windows: [kinds: number, items: number];
  bare: number;
  off: number;
  rough: number;
}
type P2 = [number, number];
type Sign = NonNullable<PlanCut['signs']>[number];

/** 글을 너비 most에 들게 꺾는다: 가운뎃점으로 나눈 데서, 한 토막이 넘치면 빈칸(인치의 분수 앞은 빼고)에서, 한 낱말이 넘치면 글자에서 */
export function wrapped(text: string, most: number, wide: (s: string) => number): string[] {
  const out: string[] = [];
  const trim = (s: string): string => s.replace(/\s+(·\s*)?$/, '');
  let line = '';
  const put = (part: string, cuts: readonly RegExp[]): void => {
    if (wide(trim(line + part)) <= most) return void (line += part);
    // 다음 줄에 다 들어가면 거기로, 아니면 더 잘게 나눈다
    if (line && (wide(trim(part)) <= most || !cuts.length)) out.push(trim(line)), (line = '');
    const [cut, ...finer] = cuts;
    if (wide(trim(part)) <= most || !cut) line += part;
    else for (const p of part.split(cut)) put(p, finer);
  };
  for (const part of text.split(/(?<= · )/)) put(part, [/(?<= )(?!\d+\/\d)/, /(?:)/u]);
  return [...out, trim(line)].filter(Boolean);
}

/** 여는 방식의 글(적혀 있지 않으면 빈 글) */
export const opensIn = ({ door, operation, panels }: JoineryKind): string => (door ? [DOORS[operation]] : [...new Set(panels.map((p) => PANELS[p]))]).flatMap((w) => (w ? [uiText(w)] : [])).join(' · ');

/** DXF에 적는 글자: 1:50에서 2 mm */
export const BOARD_PEN: Lettering = { size: 0.5, wide: widthOf };

/** 창호표 한 벌. files는 함께 센 겹친 파일들의 이름 */
export class JoineryBoard {
  private readonly pictures = new Map<JoineryKind, Picture | null>();
  private readonly say: (m: number) => string;
  constructor(
    private readonly survey: JoinerySurvey,
    private readonly toMetre: number,
    private readonly files: readonly string[] = [],
  ) {
    const k = toMetre > 0 && Number.isFinite(toMetre) ? toMetre : 1;
    const say = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (m) => say([m / k])[0]!;
  }
  private size(w: number, h: number): string {
    return `${this.say(w)}×${this.say(h)}`;
  }

  /** 종류마다의 그림을 한 번 그린다 */
  private *draw(kind: JoineryKind): Paced<Picture | null> {
    const known = this.pictures.get(kind);
    if (known !== undefined) return known;
    const { shape, frame, box, sized } = kind.face;
    let out: Picture | null = null;
    if (shape && box) {
      const { beyond } = yield* beyondSteps(turnElements(frame, [shape]), { z: box[4] - 0.01, axis: 1, side: -1, shift: [0, 0, 0], toMetre: 1 });
      const at = (v: number, i: number): number => v - sized[i % 2]!;
      out = { lines: beyond.flatMap((e) => e.lines).map((l) => ({ points: l.points.map(at), closed: l.closed })), box: [box[0], box[1], box[2], box[3]].map(at) as Picture['box'] };
    }
    this.pictures.set(kind, out);
    return out;
  }
  /** 여는 선(그림과 같은 좌표). 그릴 수 없으면 빈 것 */
  private leaves({ face, door }: JoineryKind, { box, lines }: Picture, pen: Lettering): PlanLine[] {
    const { operation, split } = face.said;
    const [turns, shifts] = [LEAVES[operation], SHIFTS[operation]];
    if (!door || !face.sure || !(turns || shifts)) return [];
    const [x0, y0, x1, y1] = [Math.max(0, box[0]), Math.max(0, box[1]), Math.min(face.w, box[2]), Math.min(face.h, box[3])];
    const mid = (y0 + y1) / 2;
    const ring = ringOf(lines.flatMap((l) => l.points.flatMap((x, i): P2[] => (i % 2 ? [] : [[x, l.points[i + 1]!]]))), box);
    /** 자리 x에서 문의 아래와 위 */
    const reach = (x: number): P2 => {
      if (!ring) return [y0, y1];
      const hits = ring.flatMap(([px, py], i) => {
        const [qx, qy] = ring[(i + 1) % ring.length]!;
        if (Math.min(px, qx) > x + 1e-6 || Math.max(px, qx) < x - 1e-6) return [];
        return Math.abs(qx - px) < 1e-6 ? [py, qy] : [py + ((qy - py) * Math.max(0, Math.min(1, (x - px) / (qx - px))))];
      });
      return hits.length ? [hits.reduce((m, v) => Math.min(m, v), y1), hits.reduce((m, v) => Math.max(m, v), y0)] : [mid, mid];
    };
    const span = (hand: 0 | 1, half: boolean): P2 => (!half ? [x0, x1] : hand ? [x0 + (x1 - x0) * split, x1] : [x0, x0 + (x1 - x0) * split]);
    return [
      ...(turns ?? []).map(([hand, half]): PlanLine => {
        const [a, b] = span(hand, half);
        const [hinge, edge] = hand ? [b, a] : [a, b];
        const [low, high] = reach(edge);
        const side = high - low < (y1 - y0) / 2 ? edge + (hinge - edge) * 0.15 : edge;
        const [[lo, hi], [p, q]] = [reach(side), reach(hinge)];
        return { points: [side, lo, hinge, (p + q) / 2, side, hi], closed: false };
      }),
      ...(shifts ?? []).flatMap(([to, half]) => {
        const [a, b] = span(to, half);
        const [from, tip] = [a + (b - a) * 0.3, a + (b - a) * 0.7];
        return arrow(to ? [from, mid, tip, mid] : [tip, mid, from, mid], pen.size);
      }),
    ];
  }

  /** 칸 아래에 적을 글들 */
  private rows(k: JoineryKind): string[] {
    const n = fmtCount;
    const size = this.size(k.w, k.h);
    const ways = opensIn(k);
    const hands = [...(k.left ? [uiText(`왼쪽 ${n(k.left)}개`)] : []), ...(k.right ? [uiText(`오른쪽 ${n(k.right)}개`)] : [])].join(' · ');
    const sills = this.sills(k);
    const floors = this.byFloor([k]);
    return [
      k.type || uiText('타입의 이름 없음'),
      k.by === 'opening' ? uiText(`개구부 ${size}`) : k.by === 'frame' ? uiText(k.door ? `문틀 바깥 ${size}` : `창틀 바깥 ${size}`) : k.by === 'file' ? uiText(`파일에 적힌 크기 ${size}(형상 없음)`) : uiText('크기를 알 수 없음(형상 없음)'),
      ...(k.face.sides ? [uiText('네모가 아님: 가장 넓은 폭과 가장 높은 높이')] : []),
      ...(k.face.sides && k.by === 'opening' && k.face.sides.some((v) => v > 1e-3) ? [uiText(`양옆의 곧은 변: 왼쪽 ${this.say(k.face.sides[0])} · 오른쪽 ${this.say(k.face.sides[1])}`)] : []),
      ...(k.told.length ? [uiText(`파일에 적힌 크기는 ${k.told.map(([w, h]) => `${w ? this.say(w) : '?'}×${h ? this.say(h) : '?'}`).join(' · ')}`)] : []),
      ...(ways || hands ? [[ways, hands].filter(Boolean).join(': ')] : []),
      ...(k.door && !k.face.sure && (LEAVES[k.face.said.operation] || SHIFTS[k.face.said.operation]) && k.face.shape ? [uiText('배치가 형상과 어긋나 여는 선을 긋지 않음')] : []),
      ...(k.flipped ? [uiText(`그림과 좌우가 반대인 것 ${n(k.flipped)}개`)] : []),
      ...(k.odd ? [uiText(`그림과 모양이 다른 것 ${n(k.odd)}개`)] : []),
      ...sills,
      floors,
    ];
  }
  /** 창턱의 높이: 하나면 그것, 셋까지는 개수와 함께, 더 많으면 가장 낮은 것과 높은 것 */
  private sills({ door, items }: JoineryKind): string[] {
    if (door) return [];
    const by = new Map<string, { z: number; n: number }>();
    let lost = 0;
    for (const { sill } of items) {
      if (sill === undefined) lost++;
      else ((t) => by.set(t, { z: sill, n: (by.get(t)?.n ?? 0) + 1 }))(this.say(Math.round(sill * 1e3) / 1e3));
    }
    const list = [...by].sort((a, b) => a[1].z - b[1].z);
    const text = list.length === 1 ? uiText(`창턱 ${list[0]![0]}`) : list.length < 4 ? uiText(`창턱이 서로 다름: ${list.map(([t, { n }]) => `${t} (${fmtCount(n)})`).join(' · ')}`) : uiText(`창턱이 서로 다름: ${list[0]![0]} ~ ${list[list.length - 1]![0]}`);
    return [...(list.length ? [text] : []), ...(lost ? [uiText(`창턱을 알 수 없는 것 ${fmtCount(lost)}개`)] : [])];
  }
  /** 층마다의 개수 */
  private byFloor(kinds: readonly JoineryKind[]): string {
    const items = kinds.flatMap((k) => k.items);
    const none = items.filter((i) => !i.floor).length;
    return [
      ...this.survey.floors.flatMap(({ key, name }) => ((n) => (n ? [`${name} ${fmtCount(n)}`] : []))(items.filter((i) => i.floor?.key === key).length)),
      ...(none ? [uiText(`층 없음 ${fmtCount(none)}`)] : []),
    ].join(' · ');
  }
  /** 표의 머리에 적을 글들 */
  private notes(marked: boolean): string[] {
    const { kinds, tagged } = this.survey;
    const [doors, windows] = [true, false].map((d) => kinds.filter((k) => k.door === d)) as [JoineryKind[], JoineryKind[]];
    const total = (list: readonly JoineryKind[]): number => list.reduce((n, k) => n + k.items.length, 0);
    const says = Object.values(tagged);
    return [
      ...(doors.length ? [`${uiText(`문 ${fmtCount(doors.length)}종류 ${fmtCount(total(doors))}개`)}: ${this.byFloor(doors)}`] : []),
      ...(windows.length ? [`${uiText(`창 ${fmtCount(windows.length)}종류 ${fmtCount(total(windows))}개`)}: ${this.byFloor(windows)}`] : []),
      says.every(Boolean) ? uiText('번호: 파일에 적힌 Tag입니다.') : says.some(Boolean) ? uiText(tagged.door ? '번호: 문은 파일에 적힌 Tag이고, 창은 이 앱이 매겼습니다.' : '번호: 창은 파일에 적힌 Tag이고, 문은 이 앱이 매겼습니다.') : uiText('번호: 이 앱이 매겼습니다. 파일의 Tag는 없거나 종류마다 하나가 아닙니다.'),
      uiText('크기: 폭×높이이고 형상에서 잰 값입니다. 개구부가 없거나 다른 것과 함께 쓰면 문틀·창틀의 바깥입니다.'),
      ...(windows.length ? [uiText('창턱: 그 층의 바닥(파일에 적힌 층 높이)에서 잰 높이입니다.')] : []),
      ...(marked ? [uiText('여는 선: 문이 열려 나가는 쪽을 바라본 그림이고, 꼭짓점이 경첩 쪽입니다. 화살표는 미는 쪽입니다.')] : []),
      ...(this.files.length ? [`${uiText('함께 센 겹친 파일:')} ${this.files.join(' · ')}`] : []),
    ];
  }

  get counts(): BoardCounts {
    const { kinds } = this.survey;
    const both = (door: boolean): [number, number] => ((l) => [l.length, l.reduce((n, k) => n + k.items.length, 0)])(kinds.filter((k) => k.door === door));
    return {
      doors: both(true),
      windows: both(false),
      bare: kinds.reduce((n, k) => n + k.items.filter((i) => !i.shape).length, 0),
      off: kinds.filter((k) => k.told.length).length,
      rough: kinds.reduce((n, k) => n + [k.w, k.h].filter((v) => isRough(this.say(v))).length, 0),
    };
  }
  /** DXF 한 장의 너비(m): 칸들이 가로로 긴 네모가 되게 */
  *width(pen: Lettering): Paced<number> {
    return widthFor(yield* this.cells(pen), pen);
  }

  /** 칸마다의 크기와, 자리를 받아 그리는 함수 */
  private *cells(pen: Lettering): Paced<Cell[]> {
    const t = DIM * pen.size;
    const pad = 0.6 * t;
    const out: Cell[] = [];
    for (const kind of this.survey.kinds) {
      yield;
      const pic = yield* this.draw(kind);
      const layer = kind.door ? 'IfcDoor' : 'IfcWindow';
      const { w, h, id } = kind.face;
      const opens = pic ? this.leaves(kind, pic, pen) : [];
      const chain = (n: P2, long: number, text: string): Chains => chainsOf({ n, u: n[0] ? [0, 1] : [1, 0] }, [{ t: 0, w: 0 }, { t: long, w: 0 }], () => [text], pen);
      const [below, beside] = pic ? [chain([0, -1], w, this.say(kind.w)), chain([-1, 0], h, this.say(kind.h))] : [null, null];
      const box = pic?.box ?? [0, 0, 0, 0];
      // 치수 줄은 그림이 개구부 밖으로 나온 만큼(문선) 더 밖에
      const [deep, far] = [Math.max(0, -box[1]), Math.max(0, -box[0])];
      const [left, right] = [Math.min(box[0], below?.lo ?? 0, beside ? -far - beside.depth : 0), Math.max(box[2], w * Number(!!pic), below?.hi ?? 0)];
      const [under, over] = [Math.min(0, beside?.lo ?? 0, below ? -deep - below.depth : 0), Math.max(box[3], beside?.hi ?? 0)];
      const mark = pen.wide(kind.mark) * t;
      const count = uiText(`모두 ${fmtCount(kind.items.length)}개`);
      const most = Math.max(right - left + 2 * pad, 24 * t, mark + 3 * t + pen.wide(count) * t + 3 * pad);
      const rows = this.rows(kind).flatMap((r) => wrapped(r, (most - 2 * pad) / t, pen.wide));
      out.push({
        w: most,
        head: 2.4 * t,
        tall: pic ? over - under + 2 * pad : 0,
        drop: -under + pad,
        foot: rows.length * 1.6 * t + pad,
        key: kind.mark,
        marked: opens.length > 0,
        put: (sheet, x, top, base, floor, low) => {
          const sign: Sign = { id, layer, lines: [], texts: [] };
          const line = (...p: P2[]): void => void sign.lines.push({ points: p.flat(), closed: false });
          const text = (s: string, at: number, y: number): void => void sign.texts.push({ text: s, x: at + (pen.wide(s) * t) / 2, y, height: t, width: pen.wide(s) * t, left: true });
          sign.lines.push({ points: [x, low, x + most, low, x + most, top, x, top], closed: true });
          const cut = top - 2.4 * t;
          line([x, cut], [x + most, cut]);
          if (floor < cut - 1e-9) line([x, floor], [x + most, floor]);
          sign.lines.push(plate(x + pad + mark / 2 + 0.8 * t, cut + 1.2 * t, mark, t));
          text(kind.mark, x + pad + 0.8 * t, cut + 1.2 * t);
          text(count, x + most - pad - pen.wide(count) * t, cut + 1.2 * t);
          rows.forEach((r, i) => text(r, x + pad, floor - pad / 2 - (0.8 + 1.6 * i) * t));
          sheet.signs!.push(sign);
          if (!pic || !below || !beside) return;
          const dx = x + (most - right + left) / 2 - left;
          const move = (l: PlanLine): PlanLine => ({ ...l, points: l.points.map((v, i) => v + (i % 2 ? base : dx)) });
          sheet.elements.push({ id, layer, lines: pic.lines.map(move) });
          if (opens.length) sheet.swings!.push({ id, layer, leaves: [], marks: [opens.map(move)] });
          const dims: Sign = { id, layer, lines: [], texts: [] };
          for (const [c, foot] of [[below, deep], [beside, far]] as const)
            c.draw(foot, false, (...p) => void dims.lines.push(move({ points: p.flat(), closed: false })), (l) => void dims.texts.push({ ...l, x: l.x + dx, y: l.y + base }));
          sheet.tags!.push(dims);
        },
      });
    }
    return out;
  }

  /** 자리 room에 놓은 쪽들(파일의 길이 단위, 왼쪽 위가 원점). 칸 하나가 들어가지 않으면 null */
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    const cells = yield* this.cells(pen);
    const first = this.survey.kinds[0];
    return layCells(cells, first ? { id: first.face.id, layer: first.door ? 'IfcDoor' : 'IfcWindow', notes: this.notes(cells.some((c) => c.marked)) } : null, this.toMetre, pen, room);
  }
  /** 쪽 하나를 종이에 그릴 도면으로(sheet.ts). 이미 놓은 것이라 축척을 바꿔 다시 놓지 않는다 */
  static drawing(plan: PlanCut, toMetre: number): Drawing {
    const drawn = { plan, counts: { lines: 0, fills: 0, beyond: 0, swings: 0, climbs: 0, overhead: 0, rooms: 0, layers: 0 } };
    return { cut: { z: 0, axis: 1, shift: [0, 0, 0], toMetre }, bare: plan.bounds!, dress: () => drawn, *dressing() { return drawn; } };
  }
}
/** 칸들을 한 장에 놓을 때의 너비(m): 칸들이 가로로 긴 네모가 되게 */
export const widthFor = (cells: readonly Cell[], pen: Lettering): number => Math.max(cells.reduce((m, c) => Math.max(m, c.w), 0), Math.sqrt(cells.reduce((n, c) => n + c.w * (c.head + c.tall + c.foot), 0) * 1.6), 40 * DIM * pen.size);

/** 칸들을 왼쪽 위부터 자리 room에 놓은 쪽들(파일의 길이 단위, 왼쪽 위가 원점 — 83차에 벽 종류표와 함께 쓴다). head는 표의 머리에 적을 글들과 그 도면층. 칸 하나가 들어가지 않으면 null */
export function layCells(cells: readonly Cell[], head: { id: Sign['id']; layer: string; notes: readonly string[] } | null, toMetre: number, pen: Lettering, room: Room): PlanCut[] | null {
  const t = DIM * pen.size;
  const pages: PlanCut[] = [];
  let y = 0;
  const page = (): PlanCut => {
    y = 0;
    pages.push({ z: 0, axis: 1, at: 0, elements: [], bounds: null, swings: [], tags: [], signs: [], cells: [] });
    return pages[pages.length - 1]!;
  };
  let sheet = page();
  if (head) {
    const notes = [...head.notes, ...(pen.told ?? []).map(uiText)].flatMap((r) => wrapped(r, room.w / t, pen.wide));
    sheet.signs!.push({ id: head.id, layer: head.layer, lines: [], texts: notes.map((text, i): TextLine => ({ text, x: (pen.wide(text) * t) / 2, y: -(0.5 + 1.6 * i) * t, height: t, width: pen.wide(text) * t, left: true })) });
    y = -(notes.length * 1.6 + 0.6) * t;
    if (-y > room.h) return null;
  }
  for (let i = 0; i < cells.length; ) {
    let [j, wide] = [i, 0];
    while (j < cells.length && wide + cells[j]!.w <= room.w + 1e-9 && !(j > i && (cells[j]!.alone || cells[i]!.alone))) wide += cells[j++]!.w;
    if (j === i) return null;
    const { head: top } = cells[i]!;
    const measure = (row: readonly Cell[]): { row: readonly Cell[]; drop: number; foot: number; high: number } => {
      const [drop, foot] = (['drop', 'foot'] as const).map((k) => row.reduce((m, c) => Math.max(m, c[k]), 0)) as [number, number];
      return { row, drop, foot, high: top + drop + row.reduce((m, c) => Math.max(m, c.tall - c.drop), 0) + foot };
    };
    let fit = measure(cells.slice(i, j));
    // 높은 그림과 긴 표를 한 줄에 놓으면 용지보다 높을 수 있다: 저마다 들어가면 다음 줄로 넘긴다(124차 — 전에는 그 축척에 들어가지 않는다고 했다)
    while (fit.high > room.h && j - i > 1) fit = measure(cells.slice(i, --j));
    const { row, drop, foot, high } = fit;
    if (high > room.h) return null;
    if (-y + high > room.h) sheet = page();
    let x = 0;
    for (const c of row) {
      c.put(sheet, x, y, y - high + foot + drop, y - high + foot, y - high);
      sheet.cells!.push({ key: c.key, box: [x, y - high, x + c.w, y], ...(c.at === undefined ? {} : { at: [x + c.at, y - high + foot + drop] as [number, number] }) });
      x += c.w;
    }
    y -= high;
    i = j;
  }
  const k = toMetre > 0 && Number.isFinite(toMetre) ? toMetre : 1;
  return pages.map((p) => inUnits(p, k));
}

export interface Cell {
  /** 무엇의 칸인지(90차 — 번호나 방의 그림): 달라진 칸에 구름을 두른다 */
  key: string;
  /** 그림의 왼쪽 아래(칸의 왼쪽과 그림의 밑에서 — 전개도) */
  at?: number;
  w: number;
  /** 머리(번호와 개수) · 그림 · 글의 높이와, 그림의 밑(크기를 잰 네모의 아래)에서 그림 칸의 밑까지 */
  head: number;
  tall: number;
  foot: number;
  drop: number;
  marked: boolean;
  /** 옆에 다른 칸을 놓지 않는다(100차 — 줄이 많은 표 옆의 그림이 빈 데를 만들지 않게) */
  alone?: true;
  /** 글의 칸은 low에서 floor까지(그 줄에서 가장 높은 것) */
  put(sheet: PlanCut, x: number, top: number, base: number, floor: number, low: number): void;
}
/** 번호를 두르는 여섯모(가운데와 글의 너비 · 높이) */
export function plate(x: number, y: number, wide: number, high: number): PlanLine {
  const [a, b] = [wide / 2 + high * 0.2, high * 0.8];
  return { points: [x - a, y - b, x + a, y - b, x + a + b * 0.6, y, x + a, y + b, x - a, y + b, x - a - b * 0.6, y], closed: true };
}

/** m로 놓은 쪽을 파일의 길이 단위로, 범위까지 */
export function inUnits(p: PlanCut, k: number): PlanCut {
  const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  const lines = (list: readonly PlanLine[]): PlanLine[] => list.map((l) => {
    const points = l.points.map((v) => v / k);
    growBounds(b, points);
    return { points, closed: l.closed };
  });
  const texts = (list: readonly TextLine[]): TextLine[] => list.map((l) => {
    const out = { ...l, x: l.x / k, y: l.y / k, height: l.height / k, width: l.width / k };
    const [w, h] = l.turn ? [out.height, out.width] : [out.width, out.height];
    growBounds(b, [out.x - w / 2, out.y - h / 2, out.x + w / 2, out.y + h / 2]);
    return out;
  });
  const signed = (list: readonly Sign[]): Sign[] => list.map((e) => ({ ...e, lines: lines(e.lines), texts: texts(e.texts) }));
  const out: PlanCut = { ...p, elements: p.elements.map((e) => ({ ...e, lines: lines(e.lines) })), ...(p.beyond ? { beyond: p.beyond.map((e) => ({ ...e, lines: lines(e.lines) })) } : {}), ...(p.swings ? { swings: p.swings.map((e) => ({ ...e, marks: e.marks!.map(lines) })) } : {}), ...(p.tags ? { tags: signed(p.tags) } : {}), signs: signed(p.signs!) };
  // 사진의 네모(103차): 칸의 선이 두르므로 범위는 그대로다
  if (p.photos) out.photos = p.photos.map((x) => ({ ...x, box: x.box.map((v) => v / k) as typeof x.box }));
  // 넓이의 표(91차): 칠한 넓이와 파선
  if (p.fills) out.fills = p.fills.map((e) => ({ ...e, regions: e.regions.map((r) => r.map((l) => l.map((v) => v / k))), ...(e.look ? { look: { ...e.look, strokes: e.look.strokes.map((l) => l.map((v) => v / k)) } } : {}) }));
  if (p.overhead) out.overhead = p.overhead.map((e) => ({ ...e, lines: lines(e.lines) }));
  if (p.cells) out.cells = p.cells.map((c) => ({ ...c, box: c.box.map((v) => v / k) as [number, number, number, number], ...(c.at ? { at: c.at.map((v) => v / k) as [number, number] } : {}) }));
  out.bounds = b;
  return out;
}
