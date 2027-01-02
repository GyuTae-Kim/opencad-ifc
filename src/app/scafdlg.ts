/**
 * 「비계의 물량과 자리(PDF·DXF·CSV·XLSX)」의 창(131차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으고 셈하는 것은 scafjobs.ts, 표와 그림은 scafsheet.ts, 넣은 값은 scafbook.ts.
 *
 * - 넣지 않은 값이 있으면 셈하지 않고 무엇이 비었는지 말한다
 * - 세우지 않을 면은 평면의 면이나 목록의 단추로 고른다. 평면은 눈으로 고르는 길이고 글쇠로는 목록이 같은 일을 한다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { Counted } from './cutjobs';
import { saveErrorText } from './client';
import { data, h } from './dom';
import { fmtCount, fmtNum, readNumber } from './format';
import { placeBoard } from './joinerydlg';
import { LOSS_PEN } from './losssheet';
import { widen } from './planbar';
import { fileOf } from './plancut';
import { canZero, HIGH, keepScafs, type Misread, PLANKS, readScafs, SCAF_MOST, SCAF_MUST, type ScafBad, scafDayRows, scafDayText, type ScafLength, scafRoomRows, scafRoomText, type ScafSet } from './scafbook';
import { dayTell } from './scafdaysheet';
import type { ScafFace, ScafLost, ScafsFound } from './scafjobs';
import { SCAF_WORDS, ScafBoard } from './scafsheet';
import { uiText } from './screen';
import { Sheet } from './sheet';
import { boxOf } from './shelf';
import './pourpad.css';

const MUTE = '해석 기능이 멈춰 건물을 살피지 못했습니다. 비계를 셈할 수 없습니다.';
const NONE = '비계를 세울 면이 없습니다. 한 단보다 높이 솟은 벽이나 지붕이 있어야 합니다.';
/** 셈한 뒤에 할 말들 */
export function scafTell(board: ScafBoard): string[] {
  const { found } = board;
  const n = fmtCount;
  const ties = board.faces.flatMap((f) => f.runs.flatMap((i) => found.runs[i]!.ties));
  const [pane, none] = (['pane', 'none'] as const).map((k) => ties.filter((t) => t.kind === k).length) as [number, number];
  const posts = found.gaps.filter((g) => g.frames && !found.faces[g.face]!.off).length;
  const tiny = board.faces.filter((f) => f.sum.outer < found.set.bay!).length;
  /** 넣은 간격보다 크게 비는 면들 가운데 가장 큰 것 */
  const bare = (way: 'top' | 'rise' | 'side'): [number, string, string] => ((l) => [l.length, board.at(board.limit(way)), board.long(l.reduce((m, v) => Math.max(m, v), 0))])(board.faces.map((f) => board.widest(f, way)).filter(Boolean)) as [number, string, string];
  const [top, rise, side] = [bare('top'), bare('rise'), bare('side')];
  const { long } = board.unit;
  return [
    ...(top[0] ? [`맨 위에 묶을 벽이 없어 넣은 세로 간격 ${top[1]} ${long}를 넘게 남는 면이 ${n(top[0])}개 있습니다. 가장 크게 남는 높이는 ${top[2]} ${long}입니다.`] : []),
    ...(rise[0] ? [`위아래 묶음의 사이가 넣은 세로 간격 ${rise[1]} ${long}를 넘는 면이 ${n(rise[0])}개 있습니다. 가장 크게 빈 높이는 ${rise[2]} ${long}입니다.`] : []),
    ...(side[0] ? [`옆 묶음과의 사이가 넣은 가로 간격 ${side[1]} ${long}를 넘는 면이 ${n(side[0])}개 있습니다. 가장 크게 빈 길이는 ${side[2]} ${long}입니다.`] : []),
    ...(found.tight ? ['묶음의 간격이 기둥의 간격이나 단의 높이보다 좁아, 기둥과 단마다 묶는 것으로 세었습니다. 넣은 간격보다 성깁니다.'] : []),
    ...(found.lost.length ? [`비계가 앞에 서지 못하는 면이 ${n(found.lost.length)}곳 있습니다. 물량에 넣지 않았습니다.`] : []),
    ...(found.aways.length ? [`발코니나 처마나 물러난 층 때문에 비계가 벽에서 멀어진 데가 ${n(found.aways.length)}곳 있습니다.`] : []),
    ...(pane || none ? [`묶을 수 없는 자리가 ${n(pane + none)}곳 있습니다: 창이나 문이나 유리벽에 걸린 것 ${n(pane)}곳, 닿는 벽이 없는 것 ${n(none)}곳.`] : []),
    ...(posts ? [`문이나 트인 데의 앞에 기둥이 서는 곳이 ${n(posts)}곳 있습니다.`] : []),
    ...(tiny && found.set.jog === undefined ? [`기둥의 간격보다 짧은 면이 ${n(tiny)}개 있습니다. 들쭉날쭉한 데를 곧게 지나가려면 그 깊이를 넣으세요.`] : []),
    ...(found.across.length ? [`비계 자리에 걸치는 설비나 갈래를 모르는 것이 ${n(found.across.length)}개 있습니다.`] : []),
    ...(found.guessed ? [`대지의 형상이 없는 데가 있어 곁의 땅의 높이를 쓴 칸이 ${n(found.guessed)}개 있습니다.`] : []),
    ...dayTell(found.days, found.rooms, board),
    ...(found.broken ? ['둘레를 셈하지 못한 데가 있어 비계가 빠졌을 수 있습니다.'] : []),
    ...(found.rough ? [`형상을 끝까지 만들지 못한 요소 ${n(found.rough)}개는 구멍이 덜 뚫리거나 덜 잘린 모양입니다. 거기의 문과 창은 문과 창의 자리로 보았고, 문이 없는 트인 데와 그 앞의 묶음과 높이는 다를 수 있습니다.`] : []),
    ...(found.site.mute.length ? [`${uiText('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${found.site.mute.join(' · ')}`] : []),
  ];
}
const BAD_WORDS: Readonly<Record<ScafBad, string>> = { cells: '칸이 더 많음', name: '첫 칸이 비었음', way: '꼴은 「가득」이나 「벽」', day: '날짜는 2027-03-02처럼', order: '허는 날이 세우는 날보다 이름' };
const ROOM_LENGTHS = { work: '천장에서 발판까지 비울 높이', tall: '이보다 높은 방에만' } as const;
type Scafs = BoardMade & { board: ScafBoard };
/** 셈한 것에서 표를. 만들 것이 없으면 그 까닭 */
export function scafsMade(found: ScafsFound | null, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>): Scafs | { why: string } {
  if (!found) return { why: MUTE };
  if (found.missing.length) return { why: `${uiText('넣지 않은 값이 있어 셈하지 않았습니다:')} ${found.missing.map((k) => uiText(SCAF_WORDS[k])).join(' · ')}` };
  if (!found.faces.length && !found.rooms?.rooms.length) return { why: NONE };
  const board = new ScafBoard(found, index.lengthUnit);
  board.shift = [index.shift[0]!, index.shift[1]!, index.shift[2] ?? 0];
  const feet = Sheet.feet(index.lengthUnit.toMetre);
  const { unit } = board;
  return {
    board, pen: LOSS_PEN, count: `비계를 세울 면은 ${fmtCount(board.faces.length)}개이고, 바깥 줄의 길이는 ${board.long(found.sum.outer)} ${unit.long}, 넓이는 ${board.area(found.sum.area)} ${unit.long}²입니다.`,
    notes: scafTell(board), place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [96, 384, 192] : [100, 500, 200]),
  };
}
/** 도면 묶음에 넣을 표 */
export const scafBound = async (counted: Counted, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>, stopped: () => boolean): Promise<Scafs | { why: string }> => scafsMade(await counted.scaffolds(stopped), index);

/** 세우지 못하는 면과, 기둥이 앞에 서는 문과, 면마다의 묶지 못하는 자리와 넣은 간격보다 크게 빈 데 */
export function scafIssues(board: ScafBoard, guids: ReadonlyMap<ExpressId, string>): NewIssue[] {
  const { shift, found, unit } = board;
  const u = uiText;
  const box = (l: readonly (readonly number[])[], low: number, high: number): number[] => ((b) => [b[0], b[1], low, b[2], b[3], high].map((v, k) => v + shift[k % 3]!))(boxOf(l.flatMap((p) => [p[0]!, p[1]!])));
  const issue = (what: string, name: string, lines: string[], at: number[], id?: ExpressId): NewIssue => ((guid) => ({ title: [u('비계'), what, name].filter(Boolean).join(' · '), description: [...lines, guid ? `GlobalId ${guid}` : ''].filter(Boolean).join('\n'), guid, box: at, image: null }))(id === undefined ? '' : (guids.get(id) ?? ''));
  return [
    ...found.lost.map((l) => issue(u('세우지 못하는 면'), board.lostName(l), [board.lostTold(l)], box(l.ends, l.z, l.top))),
    ...found.gaps.filter((g) => g.frames && !found.faces[g.face]!.off).map((g) => issue(g.kind === 'door' ? u('문의 앞에 기둥이 섬') : u('트인 데의 앞에 기둥이 섬'), board.nameOf(found.faces[g.face]!), [`${u('비울 폭')} ${board.long(g.wide)} ${unit.long}`, u(`그 앞에 선 기둥의 짝 ${fmtCount(g.frames)}개`)], box(g.ends, g.z, g.z + 2), g.id)),
    // 면마다 하나로: 묶지 못하는 자리의 수와, 그래서 얼마나 비는지를 함께 적는다
    ...board.faces.flatMap((f) => {
      const runs = f.runs.map((i) => found.runs[i]!);
      const ties = runs.flatMap((r) => r.ties).filter((t) => t.kind !== 'wall');
      const bare = runs.flatMap((r) => r.bare.map((b) => ({ r, b })));
      if (!ties.length && !bare.length) return [];
      const at = [...ties.map((t) => t.at), ...bare.flatMap(({ r, b }) => [b.frame, b.to].map((k) => r.frames[k]!.inner))];
      const zs = [...ties.map((t) => t.at[2]), ...bare.flatMap(({ b }) => [b.low, b.high])];
      return [issue(ties.length ? u('묶지 못하는 자리') : u('맨 위를 묶지 못함'), board.nameOf(f), board.remarks(f), box(at, zs.reduce((m, z) => Math.min(m, z), Infinity), zs.reduce((m, z) => Math.max(m, z), -Infinity)), ties.find((t) => t.by !== undefined && !fileOf(t.by))?.by)];
    }),
  ];
}

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag: string, attrs: Record<string, string | number>, text = ''): SVGElement => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text) el.textContent = text;
  return el;
};
interface Tools {
  solve(set: ScafSet): void;
  show?: ((faces: readonly ScafFace[], lost: readonly ScafLost[]) => void) | undefined;
  /** 날짜 막대로 켜 본다(132차) */
  play?: (() => void) | undefined;
  floors(): string[];
  issue?: (() => Promise<string>) | undefined;
  shift: readonly [number, number, number];
}
/** 값을 넣는 칸들과 면의 목록과 고르는 평면 */
class ScafDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly lines = h('div', { class: 'leaf-list walk-list' });
  private readonly level = h('select', { 'aria-label': '비계가 딛는 데' });
  private readonly levelRow: HTMLElement;
  private readonly view = svg('svg', { class: 'pour-plan', role: 'img' }) as SVGSVGElement;
  private readonly list: HTMLElement;
  private readonly play: HTMLButtonElement;
  private board: ScafBoard | null = null;
  constructor(private readonly set: ScafSet, private readonly unit: ModelIndexData['lengthUnit'], private readonly to: Tools) {
    const u = uiText;
    const k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1;
    const button = (label: string, run: () => void): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: 'mini' }, label);
      b.addEventListener('click', run);
      return b;
    };
    const send = button('이슈로 보내기', () => {
      send.disabled = true;
      void to.issue!().catch(() => '이슈로 보내지 못했습니다.').then((s) => {
        this.told.replaceChildren(h('span', {}, s));
        send.disabled = false;
      });
    });
    this.view.setAttribute('aria-label', u('비계를 세울 면의 평면'));
    this.view.style.cursor = 'pointer';
    this.level.addEventListener('change', () => this.draw());
    this.levelRow = h('label', { class: 'field' }, h('span', {}, '비계가 딛는 데'), this.level);
    this.play = button('모형에서 날짜별로 보기', () => to.play?.());
    const plank = this.text('발판을 까는 단(맨 위부터 몇 단마다)', set.plank === undefined ? '' : String(set.plank), (v) => {
      const n = v ? Number(v) : undefined;
      if (n !== undefined && !(Number.isInteger(n) && n > 0 && n <= PLANKS)) return u('1 이상의 정수로 넣거나 비워 주세요.');
      if (n === undefined) delete set.plank;
      else set.plank = n;
      return '';
    });
    const skip = this.text('없는 것으로 볼 것', set.skip ?? '', (v) => {
      if (v) set.skip = v;
      else delete set.skip;
      return '';
    }, u('담장, IfcRailing'));
    const area = <T>(label: string, by: string, value: string, hint: string, read: (text: string) => T[] | Misread, put: (got: T[]) => void): { el: HTMLElement; box: HTMLTextAreaElement } => {
      const box = h('textarea', { rows: 3, spellcheck: 'false', autocomplete: 'off', class: 'dew-rooms', placeholder: hint, 'aria-describedby': by });
      box.value = value;
      let was = value;
      box.addEventListener('change', () => {
        if (box.value === was) return;
        const got = read(box.value);
        const bad = !Array.isArray(got);
        bad ? box.setAttribute('aria-invalid', 'true') : box.removeAttribute('aria-invalid');
        if (bad) return void this.told.replaceChildren(data(`${u(label)} · ${u('읽지 못한 줄')} ${fmtCount(got.line)}: ${u(BAD_WORDS[got.why])}`));
        was = box.value;
        put(got);
        this.keep();
      });
      return { el: h('label', { class: 'field tall' }, h('span', {}, label), box), box };
    };
    const ways = { full: u('가득'), wall: u('벽') };
    const days = area('층마다 세우고 헐 날', 'scaf-days', scafDayText(set.days), '1F | 2027-03-02 | 2027-06-30\n2F | 2027-03-20 | 2027-06-30', scafDayRows, (l) => void (l.length ? (set.days = l) : delete set.days));
    const rooms = area('안쪽 비계를 세울 방', 'scaf-rooms', scafRoomText(set.rooms, ways), `101 | ${ways.full} | 2027-07-01 | 2027-07-20\n102 | ${ways.wall}`, scafRoomRows, (l) => void (l.length ? (set.rooms = l) : delete set.rooms));
    const task = (label: string, key: 'upTask' | 'downTask', hint: string): HTMLElement => this.text(label, set[key] ?? '', (v) => {
      if (v) set[key] = v;
      else delete set[key];
      return '';
    }, u(hint));
    this.list = h('details', { class: 'groups', open: '' }, h('summary', {}, '면마다의 비계'), h('p', { class: 'hint' }, '평면의 면을 누르거나 목록의 단추로 세우지 않을 면을 고르세요. 점선은 세우지 않는 면이고, 굵은 선은 비계가 앞에 서지 못하는 면입니다.'), this.levelRow, this.view, this.lines,
      h('div', { class: 'acts' }, ...(to.play ? [this.play] : []), ...(to.show ? [button('모형에서 보기', () => this.board && to.show!(this.board.faces, this.board.found.lost))] : []), ...(to.issue ? [send] : [])));
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, '비계의 치수'), h('p', { class: 'hint' }, '앱은 이 값들을 정하지 않습니다. 앞의 다섯과 땅의 높이가 비었으면 셈하지 않습니다. 땅의 높이는 모형에 대지의 형상이 있으면 거기서 재고, 층의 높이와 같은 기준으로 넣습니다.'), h('div', { class: 'mold-list' },
        ...SCAF_MUST.map((key) => this.field(key, k)), this.field('ground', k))),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '묶음과 발판'), h('p', { class: 'hint' }, '비우면 그것만 세지 않습니다. 묶음은 기둥과 띠장이 만나는 데에서 넣은 간격을 넘지 않게 고르고, 벽이 없거나 창에 걸려 넘는 데는 얼마나 비는지 말합니다.'), h('div', { class: 'mold-list' }, this.field('tieX', k), this.field('tieY', k), plank)),
      h('details', { class: 'groups', ...(set.jog !== undefined || set.skip ? { open: '' } : {}) }, h('summary', {}, '지나칠 것'), h('p', { class: 'hint' }, '벽에 붙은 기둥처럼 얕게 들쭉날쭉한 데를 곧게 지나가려면 그 깊이를 넣으세요. 10 cm까지는 넣지 않아도 곧게 지나갑니다. 담장이나 간판처럼 비키지 않을 것은 이름이나 클래스에 든 말을 쉼표로 넣으세요.'), h('div', { class: 'mold-list' }, this.field('jog', k), skip)),
      h('details', { class: 'groups', ...(set.days || set.upTask || set.downTask ? { open: '' } : {}) }, h('summary', {}, '층이 올라가는 차례'),
        h('p', { class: 'hint', id: 'scaf-days' }, '한 줄에 「층 | 세우는 날 | 허는 날 | 동」을 넣으면 날마다 서 있는 비계와 가장 많이 드는 때와 넓이 × 날수를 냅니다. 허는 날도 서 있는 날로 셉니다. 모르는 날은 - 로 두세요. 층이 *면 모든 층이고, 동(A, B …)은 둘 이상일 때 표에 적힌 이름입니다. 비우면 모든 동입니다.'),
        days.el, h('div', { class: 'acts' }, button('층마다 한 줄씩 채우기', () => {
          const rows = to.floors().filter((name) => !set.days?.some((r) => r.floor === name));
          if (!rows.length) return void (this.told.textContent = u('더할 줄이 없습니다.'));
          days.box.value = [days.box.value.trimEnd(), ...rows.map((name) => `${name} | - | -`)].filter(Boolean).join('\n');
          days.box.dispatchEvent(new Event('change'));
        })),
        h('p', { class: 'hint' }, '「공정표」에 넣은 일정에서 가져오려면 일의 이름에 든 말을 넣으세요. 그 층에서 그 일이 처음 시작하는 날에 세우고, 마지막으로 끝나는 날에 헙니다. 위에 줄로 넣은 층은 그 줄의 날입니다.'),
        h('div', { class: 'mold-list' }, task('세우는 때로 볼 일', 'upTask', '골조, 거푸집'), task('허는 때로 볼 일', 'downTask', '외장, 도장'))),
      h('details', { class: 'groups', ...(set.rooms ? { open: '' } : {}) }, h('summary', {}, '안쪽 비계'),
        h('p', { class: 'hint', id: 'scaf-rooms' }, '천장이 높은 방을 고르세요. 한 줄에 「방의 번호나 이름이나 층에 든 말 | 가득 또는 벽 | 세우는 날 | 허는 날」입니다. 「가득」은 방을 채우는 부피, 「벽」은 벽을 따라 두 줄로 세우는 길이와 넓이입니다. 날은 비워도 됩니다. *면 모든 방입니다.'),
        rooms.el, h('div', { class: 'mold-list' }, this.field('work', k), this.field('tall', k))),
      this.told,
      this.list,
    );
    this.show(null);
  }
  private keep(): void {
    this.told.textContent = keepScafs(this.set) ? '' : uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.to.solve(structuredClone(this.set));
  }
  /** 글 칸 하나. put이 글을 주면 넣지 않은 까닭이다. Enter는 창의 저장이 아니라 이 칸을 마치는 것이다 */
  private text(label: string, value: string, put: (v: string) => string, hint = '', tail = ''): HTMLElement {
    const el = h('input', { type: 'text', autocomplete: 'off', placeholder: hint, value });
    let was = value;
    el.addEventListener('change', () => {
      const v = el.value.normalize('NFKC').trim();
      if (v === was) return;
      const bad = put(v);
      this.told.textContent = bad;
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      if (bad) return;
      was = v;
      this.keep();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      el.dispatchEvent(new Event('change'));
    });
    return h('label', { class: 'field' }, h('span', {}, label), tail ? h('span', { class: 'limit' }, el, data(tail)) : el);
  }
  /** 길이 칸 */
  private field(key: ScafLength | 'ground' | 'work' | 'tall', k: number): HTMLElement {
    const { set, unit } = this;
    const room = key === 'work' || key === 'tall';
    const [limit, zero] = room ? [HIGH, true] : key === 'ground' ? [Infinity, true] : [SCAF_MOST[key], canZero(key)];
    const must = key === 'ground' || (SCAF_MUST as readonly string[]).includes(key);
    return this.text(room ? ROOM_LENGTHS[key] : key === 'ground' ? '땅의 높이(층의 높이와 같은 기준)' : SCAF_WORDS[key], set[key] === undefined ? '' : String(Number((set[key]! / k).toFixed(4))), (v) => {
      const { v: got, note } = v ? readNumber(v, unit.name) : { v: undefined, note: '' };
      if (v && got === undefined) return uiText(note ?? '수로 넣어 주세요');
      const m = got === undefined ? undefined : got * k;
      if (m !== undefined && key !== 'ground' && !(m <= limit && (m > 0 || (m === 0 && zero)))) return ((most) => uiText(zero ? `0 이상이고 ${most} ${unit.name} 안이어야 합니다` : `0보다 크고 ${most} ${unit.name} 안이어야 합니다`))(fmtNum(Number((limit / k).toPrecision(4))));
      if (m === undefined) delete set[key];
      else set[key] = m;
      return '';
    }, must || key === 'work' ? '' : uiText('보지 않음'), unit.name);
  }
  /** 면을 세우거나 세우지 않는다 */
  private flip(f: ScafFace): void {
    const at = [f.at[0] + this.to.shift[0], f.at[1] + this.to.shift[1], f.atZ + this.to.shift[2]].map((v) => Number(v.toFixed(4))) as [number, number, number];
    if (f.off) this.set.off = (this.set.off ?? []).filter((o) => !this.near(f, o));
    else this.set.off = [...(this.set.off ?? []), at];
    if (!this.set.off.length) delete this.set.off;
    this.keep();
  }
  /** 적어 둔 점이 이 면의 것인지: 면의 변들까지의 거리로 */
  private near(f: ScafFace, [x, y, z]: readonly [number, number, number]): boolean {
    const { levels, set } = this.board!.found;
    const wide = set.gap! + set.deep!;
    const p = [x - this.to.shift[0], y - this.to.shift[1]] as const;
    return Math.abs(z - this.to.shift[2] - f.atZ) < 1 && f.sides.some((i) => ((s) => ((a, t) => a >= 0 - wide && a <= s.l + wide && Math.abs(t + wide) < 0.3 + Math.max(0.1, set.jog ?? 0))((p[0] - s.a[0]) * s.u[0] + (p[1] - s.a[1]) * s.u[1], (p[0] - s.a[0]) * s.n[0] + (p[1] - s.a[1]) * s.n[1]))(levels[f.level]!.sides[i]!));
  }
  show(board: ScafBoard | null): void {
    this.board = board;
    this.list.hidden = !board;
    this.play.hidden = !board?.found.days?.spells.length;
    if (!board) return;
    const { found } = board;
    const was = this.level.value;
    const live = found.levels.flatMap((_, i) => (found.faces.some((f) => f.level === i) ? [i] : []));
    this.level.replaceChildren(...live.map((i) => h('option', { value: String(i), translate: 'no' }, board.base(found.levels[i]!))));
    this.level.value = live.includes(Number(was)) && was ? was : String(live[0] ?? 0);
    this.levelRow.hidden = live.length < 2;
    this.draw();
    this.lines.replaceChildren(...found.faces.map((f) => {
      const el = h('button', { type: 'button', class: 'walk-row', ...(this.to.show && !f.off ? {} : { disabled: true }) }, data(board.nameOf(f)), h('span', {}, f.off ? '세우지 않음' : data(board.base(found.levels[f.level]!))), h('span', { class: 'sub', translate: 'no' }, f.off ? '' : [board.told(f), ...board.remarks(f)].join(' · ')));
      el.addEventListener('click', () => this.to.show?.([f], []));
      const flip = h('button', { type: 'button', class: 'mini', 'aria-pressed': String(f.off) }, '세우지 않기');
      flip.setAttribute('aria-label', `${board.nameOf(f)} ${uiText('세우지 않기')}`);
      flip.addEventListener('click', () => this.flip(f));
      return h('div', { class: 'scaf-row' }, el, flip);
    }), ...found.lost.map((l) => h('p', { class: 'hint', translate: 'no' }, board.lostTold(l))));
  }
  private draw(): void {
    const b = this.board;
    const level = Number(this.level.value) || 0;
    const l = b?.found.levels[level];
    if (!b || !l) return void this.view.replaceChildren();
    const { found } = b;
    const faces = found.faces.filter((f) => f.level === level);
    const [x0, y0, x1, y1] = boxOf([...l.rings.flat(2), ...faces.flatMap((f) => f.runs.flatMap((i) => found.runs[i]!.frames.flatMap((q) => q.outer)))]);
    const pad = 0.07 * Math.max(x1 - x0, y1 - y0);
    const [w, high] = [x1 - x0 + 2 * pad, y1 - y0 + 2 * pad];
    const t = Math.max(w, high) / 100;
    const at = ([x, y]: readonly [number, number]): string => `${(x - x0 + pad).toFixed(3)} ${(y1 + pad - y).toFixed(3)}`;
    this.view.setAttribute('viewBox', `0 0 ${w.toFixed(3)} ${high.toFixed(3)}`);
    this.view.style.aspectRatio = `${Math.max(0.6, Math.min(2.4, w / high)).toFixed(3)}`;
    this.view.replaceChildren(
      svg('path', { d: l.rings.map((r) => `M${r.map(at).join('L')}Z`).join(''), class: 'rim', 'stroke-width': 0.3 * t }),
      ...found.lost.filter((x) => Math.abs(x.z - l.z) < 0.05).map((x) => svg('path', { d: `M${x.ends.map(at).join('L')}`, class: 'new', 'stroke-width': 1.1 * t })),
      ...faces.map((f) => {
        const d = f.runs.map((i) => ((r) => `M${[...r.frames.map((q) => at(q.outer)), ...(r.run.round ? [at(r.frames[0]!.outer)] : [])].join('L')}`)(found.runs[i]!)).join('');
        const mid = ((r) => r.frames[Math.floor((r.frames.length - 1) / 2)]!)(found.runs[f.runs[0]!]!);
        const g = svg('g', { 'data-face': f.no });
        g.append(svg('path', { d, class: f.off ? 'seam' : 'scaf', 'stroke-width': 0.8 * t }), svg('path', { d, 'stroke-width': 5 * t, 'stroke-opacity': 0, 'pointer-events': 'stroke' }),
          svg('text', { x: (mid.outer[0] + (mid.outer[0] - mid.inner[0]) * 0.2 + ((mid.outer[0] - mid.inner[0]) / found.set.deep!) * 2.4 * t - x0 + pad).toFixed(3), y: (y1 + pad - mid.outer[1] - ((mid.outer[1] - mid.inner[1]) / found.set.deep!) * 2.4 * t).toFixed(3), 'text-anchor': 'middle', 'font-size': 3.2 * t, translate: 'no' }, String(f.no)));
        g.addEventListener('click', () => this.flip(f));
        return g;
      }),
    );
  }
}

/** 창을 연다 */
export function saveScafs(app: BoardApp): void {
  const { index } = app;
  boardDialog(app, {
    title: '비계의 물량과 자리',
    table: '비계의 물량과 자리',
    which: 'scaffolds',
    tail: 'scaffolds',
    hint: '외벽의 면마다 비계의 길이와 높이와 넓이, 기둥과 띠장과 발판과 묶는 자리의 수를 냅니다. 나온 귀에서는 벽보다 길고, 발코니와 처마는 비켜 가고, 물러난 층은 아래 지붕에 서거나 앞의 비계가 대신 오릅니다. 넣은 간격으로 센 것이고, 비계가 버티는지와 바람과 규정은 말하지 않습니다. 숨기거나 격리한 것과 상관없습니다.',
    early: '형상을 다 만든 뒤에 비계를 셈할 수 있습니다.',
    busy: '건물의 둘레와 설 데를 보는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '비계의 물량과 자리 CSV를 저장했습니다.', dxf: '비계의 물량과 자리 DXF를 저장했습니다.', pdf: '비계의 물량과 자리 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      if (!(await counted.staging(stopped))) return { why: MUTE };
      const set = structuredClone(counted.scafSet ?? readScafs());
      let now = await counted.scaffolds(stopped);
      let turn = 0;
      let board: ScafBoard | null = null;
      // 값이 비었어도 넣을 수 있게 칸은 남긴다
      const made = (): BoardMade => ((m) => {
        board = 'why' in m ? null : m.board;
        return 'why' in m ? { count: '', notes: [], empty: m.why, place: () => null as never, board: { width: () => 1, lay: function* () { yield; return null; }, csv: () => [] } } : m;
      })(scafsMade(now, index));
      const first = made();
      const panel: BoardMade['panel'] = (redo, close) => {
        const desk = new ScafDesk(set, index.lengthUnit, {
          shift: [index.shift[0]!, index.shift[1]!, index.shift[2] ?? 0],
          solve: (next) => {
            counted.scafSet = next;
            const mine = ++turn;
            void counted.scaffolds(() => stopped() || mine !== turn).then((found) => {
              if (!found || mine !== turn || stopped()) return;
              now = found;
              redo(made());
              desk.show(board);
            });
          },
          floors: () => [...new Set([...(now?.site.floors ?? [])].sort((a, b) => a.z - b.z).map((f) => f.name))],
          play: app.stage && (() => {
            const own = board;
            if (!own?.found.days) return;
            const stage = app.stage!;
            close();
            widen(stage);
            void import('./scafbar').then((m) => m.scafBar(own, own.found.days!, stage, app.alive), (e: unknown) => app.notify('error', saveErrorText(e)));
          }),
          show: app.route && ((faces, lost) => {
            const own = board!;
            const wires = own.wires(faces, lost, undefined, faces.length === own.faces.length ? own.found.rooms?.rooms : undefined);
            close();
            if (app.stage) widen(app.stage);
            if (wires) app.route!({ label: faces.length === 1 ? `${own.nameOf(faces[0]!)} · ${own.told(faces[0]!)}` : uiText(`면 ${fmtCount(faces.length)}개`), words: ['비계:', '비계 지우기'], line: { id: 'way', positions: wires.positions, origin: wires.origin!, color: [0.85, 0.35, 0.05, 1], fit: false } });
          }),
          issue: app.issues && (async () => {
            if (!board) return '';
            const own = board;
            const ids = [...new Set([...own.found.gaps.flatMap((g) => (g.id === undefined ? [] : [g.id])), ...own.found.runs.flatMap((r) => r.ties.flatMap((t) => (t.kind === 'wall' || t.by === undefined ? [] : [t.by])))])].filter((id) => !fileOf(id));
            const got = ids.length ? await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(ids) }) : [];
            const list = scafIssues(own, new Map(ids.map((id, i) => [id, got[i] ?? ''])));
            if (!list.length) return '이슈로 보낼 것이 없습니다.';
            const n = await app.issues!(list, '');
            return n ? `${fmtCount(n)}건을 새 이슈로 적었습니다. 「이슈」 탭에서 BCF 파일로 저장하세요.` : '모두 이미 이슈로 적혀 있습니다.';
          }),
        });
        desk.show(board);
        return desk.el;
      };
      return { ...first, panel };
    },
  });
}
