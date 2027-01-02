/**
 * 「나가는 길 점검(PDF·DXF·CSV)」의 창(96차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으고 셈하는 것은 walkjobs.ts · walkmath.ts, 칸을 놓는 것은 walksheet.ts, 넣은 값과 켜고 끈 문을 기억하는 것은 walkbook.ts.
 * 창에서 띄우는 거리와 한계와 방의 사람 수를 넣고, 나가는 문과 계단을 켜고 끄고, 방을 누르면 그 길을 화면에서 보고, 넘은 방과 길이 없는 방과 폭이 모자란 나가는 데를 이슈로 보낸다(119차). 고르기를 바꾸면 모은 것은 두고 길만 다시 셈한다
 */
import type { LineSet3d, Mesh3d } from 'opencad-viewer3d';
import type { ExpressId, ModelIndexData, Rgba } from '../contracts';
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { Counted, CutHost } from './cutjobs';
import { data, h } from './dom';
import { pacer } from './dxf';
import { type FireDoors, fireDoorsIn } from './firedoors';
import { fmtCount, readNumber } from './format';
import { placeBoard } from './joinerydlg';
import { fileOf } from './plancut';
import { uiText } from './screen';
import { Sheet } from './sheet';
import { askOf, ExitBook, keepWalk, overOf, type PeopleLack, peopleRows, peopleText, readWalk, WALK_LIMITS, type WalkLimit, type WalkSet } from './walkbook';
import { LANE, walkOut, type Gate, type WalkRoom, type WalksFound, type Way } from './walkjobs';
import { GATE_NO, GATE_YES, gateText, LIMIT_WORDS, roomName, thinnest, WALK_PEN, WALK_WHY, WalkBoard } from './walksheet';
import { partedAt } from './walkmath';

/** 파일 이름의 꼬리 */
const TAIL = 'exit-routes';
const EMPTY = '방(IfcSpace)이 없어 나가는 길을 셈할 수 없습니다.';
const MUTE = '해석 기능이 멈춰 방과 문을 묻지 못했습니다. 나가는 길을 셈할 수 없습니다.';

/** 화면에 보일 길 하나(app.ts showRoute) */
export interface Route {
  label: string;
  /** 알림의 앞말과 지우는 단추의 이름(사전 열쇠) */
  words: readonly [say: string, clear: string];
  /** 방이 든 층(처음 연 파일의 것이면) */
  storey?: ExpressId;
  /** 장면에 얹을 선 */
  line: LineSet3d;
  /** 장면에 얹을 면(101차 — 거푸집을 대는 면) */
  faces?: readonly Mesh3d[];
}
/** 자른 자리의 분홍과 갈리는 초록 */
const WAY_COLOR: Rgba = [0.07, 0.65, 0.36, 1];
/** 화면에서 굵게 보이려고 곁에 거듭 긋는 선의 사이, 파선의 긋는 길이와 비우는 길이(m) */
const BESIDE = 0.05;
const [ON, OFF] = [0.35, 0.25];
/** 길을 장면에 얹을 선으로: 꺾은선, 가장 먼 자리의 가위표, 나가는 쪽의 화살촉. 바닥에 묻히지 않게 8 cm 띄운다. 길이 하나뿐인 데(alone — m)는 세 겹으로, 갈라진 뒤의 둘째 길은 파선으로(98차) */
export function lineOf({ points, heights }: Way, alone = 0, other?: Way): LineSet3d {
  type P3 = [number, number, number];
  const list = points.map((p, i): P3 => [p[0], p[1], heights[i]! + 0.08]);
  const origin = list[0]!;
  const seg: number[] = [];
  const line = (a: Readonly<P3>, b: Readonly<P3>): void => {
    for (const p of [a, b]) for (const k of [0, 1, 2] as const) seg.push(p[k] - origin[k]);
  };
  list.forEach((p, i) => i && line(list[i - 1]!, p));
  const [x, y, z] = origin;
  partedAt(points, alone)[0].forEach((p, i, l) => {
    if (!i) return;
    const a = l[i - 1]!;
    const long = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1;
    const [nx, ny] = [((a[1] - p[1]) / long) * BESIDE, ((p[0] - a[0]) / long) * BESIDE];
    for (const s of [1, -1]) line([a[0] + nx * s, a[1] + ny * s, z], [p[0] + nx * s, p[1] + ny * s, z]);
  });
  if (other)
    partedAt(other.points, alone)[1].forEach((p, i, l) => {
      if (!i) return;
      const a = l[i - 1]!;
      const long = Math.hypot(p[0] - a[0], p[1] - a[1]);
      const at = (s: number): P3 => [a[0] + ((p[0] - a[0]) * s) / long, a[1] + ((p[1] - a[1]) * s) / long, z];
      for (let s = 0; s < long; s += ON + OFF) line(at(s), at(Math.min(long, s + ON)));
    });
  for (const s of [0.18, -0.18]) line([x - 0.18, y - s, z], [x + 0.18, y + s, z]);
  const [a, b] = [list.at(-2) ?? origin, list.at(-1)!];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const [ux, uy] = [((b[0] - a[0]) / l) * 0.35, ((b[1] - a[1]) / l) * 0.35];
  for (const s of [0.45, -0.45]) line(b, [b[0] - ux - uy * s, b[1] - uy + ux * s, b[2]]);
  return { id: 'way', positions: Float32Array.from(seg), origin, color: WAY_COLOR, width: 3, fit: false };
}

/** 셈한 뒤에 할 말들 */
export function walksText({ counts: c }: WalkBoard, found: WalksFound, far: readonly string[] = []): string[] {
  const n = fmtCount;
  return [
    ...(c.over ? [`방 ${n(c.over)}개가 넣은 한계를 넘었습니다. 표의 맨 앞에 모았습니다.`] : []),
    ...(c.whys.shut ? [`방 ${n(c.whys.shut)}개는 나가는 문이나 트인 데가 없습니다.`] : []),
    ...(c.whys.cut ? [`방 ${n(c.whys.cut)}개는 나가는 데까지 이어지지 않습니다. 나가는 문과 계단을 확인해 주세요.`] : []),
    ...(c.whys.math ? [`방 ${n(c.whys.math)}개는 바닥의 도형을 셈하지 못해 길을 알 수 없습니다.`] : []),
    ...((k) => (k ? [`방 ${n(k)}개는 형상이 없거나 설 자리가 없어 셈하지 않았습니다.`] : []))((c.whys.bare ?? 0) + (c.whys.void ?? 0) + (c.whys.full ?? 0)),
    ...(c.sole ? [`방 ${n(c.sole)}개는 나가는 데가 하나뿐입니다.`] : []),
    ...(c.met ? [`방 ${n(c.met)}개는 길이 둘로 갈라지지만, 밖까지는 다른 층에서 모두 한 데를 지납니다. 어디인지는 비고에 적었습니다.`] : []),
    ...(c.stuck ? [`방 ${n(c.stuck)}개는 계단이 밖까지 이어지지 않아 밖까지의 거리를 셈하지 못했습니다. 아래층의 바깥 문과 방을 확인해 주세요.`] : []),
    ...(c.tight ? [`방 ${n(c.tight)}개는 길에 좁은 데가 있어 벽에서 띄우는 거리를 줄였습니다. 줄인 값을 비고에 적었습니다.`] : []),
    ...(c.lost ? [`방 ${n(c.lost)}개는 일부에 닿지 못했습니다. 그 넓이를 비고에 적었습니다.`] : []),
    ...(c.crowded ? [`나가는 데 ${n(c.crowded)}곳은 거기로 나가는 사람 수에 견줘 폭이 모자랍니다.`] : []),
    ...(c.uncounted ? [`방 ${n(c.uncounted)}개는 사람 수를 넣지 않아 세지 않았습니다.`] : []),
    ...(c.maybe ? [`방 ${n(c.maybe)}개는 그 층에 형상이 없는 벽이 있어, 그 벽이 문이 아닌 데를 막고 있으면 길이 더 멀어지거나 없어집니다. 그때의 거리는 비고에 적었습니다.`] : []),
    ...(c.thin ? [`방 ${n(c.thin)}개의 길은 띄운 거리의 두 배보다 좁은 문을 지납니다.`] : []),
    ...(c.rolls ? [`방 ${n(c.rolls)}개의 길은 말아 올리는 문(셔터)을 지납니다. 닫히는 셔터면 길이 아닙니다.`] : []),
    ...(found.low.length ? [`안의 문 ${n(found.low.length)}개는 머리가 1.5 m보다 낮거나 바닥에서 떠 있어 지나지 않았습니다.`] : []),
    ...(c.loose ? [`방 ${n(c.loose)}개의 길은 방으로 적히지 않은 바닥을 지납니다.`] : []),
    ...(c.panes ? [`비상구로 적힌 창 ${n(c.panes)}개는 나가는 데로 세지 않았습니다. 「나가는 문과 계단」에서 켤 수 있습니다.`] : []),
    ...(c.unused ? [`문과 계단 ${n(c.unused)}개는 나가는 데인지 알 수 없거나 아니라고 적혀 있어 쓰지 않았습니다. 「나가는 문과 계단」에서 켤 수 있습니다.`] : []),
    ...(found.blind ? [`계단 ${n(found.blind)}개는 형상에서 단을 읽지 못해 나가는 데로 쓰지 못했습니다.`] : []),
    ...(found.failed.length ? [`바닥의 도형을 셈하지 못한 층: ${found.failed.join(' · ')}`] : []),
    ...(found.mute.length ? [`해석 기능이 멈춰 묻지 못한 겹친 파일: ${found.mute.join(' · ')}`] : []),
    ...(far.length ? [`아주 멀리 떨어져 있어 넣지 않은 겹친 파일: ${far.join(' · ')}`] : []),
  ];
}

/** 셈한 길에서 표를. 만들 것이 없으면 그 까닭 */
export function walksMade(found: WalksFound | null, unit: ModelIndexData['lengthUnit'], set: WalkSet, over?: CutHost['over'], fires?: FireDoors | null): (BoardMade & { board: WalkBoard }) | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.rooms.length) return { why: EMPTY };
  const feet = Sheet.feet(unit.toMetre);
  const seen = new Set([...found.rooms.map((r) => fileOf(r.room.id)), ...found.gates.map((g) => fileOf(g.id))]);
  const board = new WalkBoard(found, unit, set, (over?.names ?? []).filter((_, i) => seen.has(i + 1)), fires);
  const { counts: c } = board;
  return {
    board,
    pen: WALK_PEN,
    count: `방 ${fmtCount(c.rooms)}개 가운데 ${fmtCount(c.found)}개의 나가는 길을 그립니다.`,
    notes: walksText(board, found, over?.far),
    place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [48, 384, 192] : [50, 400, 200]),
  };
}
/** 도면 묶음에 넣을 표: 기억해 둔 값(틀이 있으면 틀의 값)과 켜고 끈 문으로 */
export async function walksBound(counted: Counted, unit: ModelIndexData['lengthUnit'], host: Pick<CutHost, 'client' | 'over'>, stopped: () => boolean): Promise<ReturnType<typeof walksMade>> {
  const got = await counted.routes(stopped);
  return walksMade(got && got.found, unit, got?.set ?? {}, host.over, got ? await fireDoorsIn(host, counted, stopped) : undefined);
}

const FIELDS: Readonly<Record<WalkLimit | 'off' | 'lane' | 'each', string>> = { off: '벽에서 띄우는 거리', lane: '한 길로 보는 폭', each: '한 사람에 드는 문의 폭', long: '거리 최대', alone: '함께 가는 거리 최대', dead: '막다른 거리 최대', door: '문의 폭 최소', neck: '좁은 데 최소' };

const LACKS: Readonly<Record<PeopleLack, string>> = { cells: '방 | 한 사람의 넓이 | 사람 수 꼴로 넣어 주세요', number: '수로 넣어 주세요', both: '넓이와 사람 수 가운데 하나만 넣어 주세요', twice: '같은 이름이 앞에 있습니다' };
/** 이슈로 보낼 것(119차): 한계를 넘은 방, 나가는 길이 없는 방(형상이 없는 것은 뺀다), 폭이 모자란 나가는 데. 붙일 부재는 처음 연 파일의 것일 때만 */
export function walkIssues(board: WalkBoard, { floors }: Pick<WalksFound, 'floors'>, set: WalkSet, guids: ReadonlyMap<ExpressId, string>, shift: readonly number[]): NewIssue[] {
  const boxOf = (points: readonly (readonly number[])[]): number[] => [Math.min, Math.max].flatMap((f, s) => [0, 1, 2].map((k) => points.reduce((m, p) => f(m, p[k]!), s ? -Infinity : Infinity) + (s ? 0.5 : -0.5) + (s && k === 2 ? 1.5 : 0) + (shift[k] ?? 0)));
  const made = (id: ExpressId, title: readonly string[], lines: readonly string[], points: readonly (readonly number[])[]): NewIssue => ((guid) => ({ title: [uiText('나가는 길'), ...title].filter(Boolean).join(' · '), description: [...lines, guid ? `GlobalId ${guid}` : ''].filter(Boolean).join('\n'), guid, box: boxOf(points), image: null }))(guids.get(id) ?? '');
  return floors.flatMap((f) => [
    ...f.rooms.flatMap((r) => {
      const over = overOf(r, set);
      const b = r.room.shape?.bbox;
      if (!(over.length || r.why === 'shut' || r.why === 'cut')) return [];
      const points = r.first ? r.first.points.map((p, i) => [...p, r.first!.heights[i]!]) : b ? [[b[0]!, b[1]!, b[2]!], [b[3]!, b[4]!, b[2]!]] : [];
      return points.length ? [made(r.room.id, [over.length ? `${uiText('한계를 넘음:')} ${over.map((k) => uiText(LIMIT_WORDS[k])).join(', ')}` : uiText(WALK_WHY[r.why!]), roomName(r), f.floor.name], [board.told(r)], points)] : [];
    }),
    ...board.loads.filter((l) => l.short && l.floor.key === f.floor.key).map((l) => made(l.gate.id, [uiText('사람 수에 견줘 폭이 모자람'), gateText(l.gate)], [board.load(l)], f.gates.filter((g) => g.gate.id === l.gate.id).map((g) => [...g.at, f.floor.z]))),
  ]);
}

/** 값을 넣고 문을 고르고 방을 누르는 칸 */
function walkPanel(book: ExitBook, first: { found: WalksFound; board: WalkBoard }, unit: ModelIndexData['lengthUnit'], solve: (set: WalkSet) => Promise<{ found: WalksFound; board: WalkBoard } | null>, show: ((r: WalkRoom, board: WalkBoard) => void) | undefined, issue?: (now: { found: WalksFound; board: WalkBoard }, set: WalkSet) => Promise<string>): HTMLElement {
  const inches = Sheet.feet(unit.toMetre);
  const [name, scale] = inches ? (['in', 0.0254] as const) : (['mm', 1e-3] as const);
  const set = readWalk();
  const told = h('p', { class: 'note', role: 'status' });
  const gates = h('div', { class: 'leaf-list walk-list' });
  const rooms = h('div', { class: 'leaf-list walk-list' });
  const seek = h('input', { type: 'text', 'aria-label': '방 찾기', placeholder: '방 찾기(층 · 번호 · 이름)', autocomplete: 'off' });
  const inner = h('input', { type: 'checkbox' });
  let now = first;
  let turn = 0;
  /** 나가는 데의 번호의 차례. 켜고 꺼도 누른 줄이 자리를 옮기지 않게 창을 연 때의 것을 쓴다 */
  const order = new Map([...first.found.gates].sort((a, b) => (a.nth ?? 1e9) - (b.nth ?? 1e9)).map((g, i) => [g.id, i]));
  const again = async (): Promise<void> => {
    const mine = ++turn;
    const got = await solve({ ...set });
    if (!got || mine !== turn) return;
    now = got;
    paint();
  };
  const limit = (key: WalkLimit | 'off' | 'lane' | 'each'): HTMLElement => {
    const [unitName, by] = key === 'long' || key === 'alone' || key === 'dead' ? (inches ? (['ft', 0.3048] as const) : (['m', 1] as const)) : [name, scale];
    const was = set[key];
    const el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: was === undefined ? '' : String(Number((was / by).toFixed(3))), placeholder: key === 'off' ? '띄우지 않음' : key === 'lane' ? String(Number((LANE / by).toFixed(1))) : '견주지 않음', 'aria-describedby': key === 'lane' ? 'walk-lane' : key === 'each' ? 'walk-people' : 'walk-hint' });
    /** 쓰는 동안에도 댄다(계단의 한계와 같다) */
    const apply = (done: boolean): void => {
      const { v, note } = el.value.trim() ? readNumber(el.value, unitName) : { v: 0, note: '' };
      const bad = v === undefined ? note! : v < 0 ? '0 이상으로 넣어 주세요' : '';
      if (done || !bad) {
        told.textContent = bad || (note ?? '');
        bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      }
      const next = v ? v * by : undefined;
      if (bad || next === set[key]) return;
      if (next === undefined) delete set[key];
      else set[key] = next;
      if (!keepWalk(set)) told.textContent = '값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.';
      void again();
    };
    el.addEventListener('input', () => apply(false));
    el.addEventListener('change', () => apply(true));
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      apply(true);
    });
    return h('label', { class: 'field' }, h('span', {}, FIELDS[key]), h('span', { class: 'limit' }, el, data(unitName)));
  };
  const people = h('textarea', { rows: 3, spellcheck: 'false', autocomplete: 'off', class: 'dew-rooms', placeholder: '회의실 | 1.5', 'aria-describedby': 'walk-people' });
  people.value = peopleText(set.people);
  let last = people.value;
  people.addEventListener('change', () => {
    if (people.value === last) return;
    const got = peopleRows(people.value);
    const bad = !Array.isArray(got);
    bad ? people.setAttribute('aria-invalid', 'true') : people.removeAttribute('aria-invalid');
    if (bad) return void told.replaceChildren(data(`${uiText('읽지 못한 줄')} ${fmtCount(got.line)}: ${uiText(LACKS[got.why])}`));
    last = people.value;
    if (got.length) set.people = got;
    else delete set.people;
    told.textContent = keepWalk(set) ? '' : '값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.';
    void again();
  });
  const send = h('button', { type: 'button' }, '이슈로 보내기');
  send.addEventListener('click', () => {
    send.disabled = true;
    void issue!(now, { ...set }).catch(() => '이슈로 보내지 못했습니다.').then((s) => {
      told.replaceChildren(h('span', {}, s));
      send.disabled = false;
    });
  });
  const soft = h('input', { type: 'checkbox' });
  soft.checked = !!set.furniture;
  soft.addEventListener('change', () => {
    if (soft.checked) set.furniture = true;
    else delete set.furniture;
    keepWalk(set);
    void again();
  });
  const gateRow = (g: Gate): HTMLElement => {
    const box = h('input', { type: 'checkbox' });
    box.checked = !!g.yes;
    box.addEventListener('change', () => {
      const kept = book.set(g.id, box.checked);
      told.textContent = kept ? '' : '켜고 끈 것을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.';
      void again();
    });
    return h('label', { class: 'inline' }, box, data([gateText(g), g.name].filter(Boolean).join(' · ')), ' ', h('span', { class: 'sub' }, g.yes ? GATE_YES[g.yes] : GATE_NO[g.no!]), ...(g.sill === undefined ? [] : [h('span', { class: 'sub' }, ' · ', '창턱', ' ', data(now.board.say(g.sill)))]));
  };
  const rank = (r: WalkRoom): number => (overOf(r, set).length ? 0 : r.why ? 1 : 2);
  const roomRow = (r: WalkRoom): HTMLElement => {
    const { board } = now;
    const door = r.first && thinnest(r.first);
    const over = overOf(r, set).length > 0;
    const size = r.first ? [board.far(r.first.long), board.gate(r.first.gate), r.ways === 1 ? uiText('나가는 데가 하나뿐') : r.alone === undefined ? '' : `${uiText('함께')} ${board.far(r.alone)}`, r.out?.stairs ? `${uiText('밖까지')} ${board.far(r.out.long)}` : '', door ? `${uiText('문의 폭')} ${board.wide(door.w)}` : '', r.first.neck ? `${uiText('좁은 데')} ${board.wide(r.first.neck.w)}` : '', ((n) => (n ? `${uiText('방화구획의 문')} ${fmtCount(n)}` : ''))(board.crossed(r)?.length)].filter(Boolean).join(' · ') : uiText(WALK_WHY[r.why!]);
    const el = h('button', { type: 'button', class: `walk-row${over ? ' over' : ''}`, ...(r.first && show ? {} : { disabled: true }) }, data([r.floor?.name ?? '', roomName(r)].filter(Boolean).join(' · ')), h('span', { class: 'sub', translate: 'no' }, size), ...(over ? [h('span', { class: 'over-mark' }, '한계를 넘음')] : []));
    el.addEventListener('click', () => show?.(r, now.board));
    return el;
  };
  const filter = (): void => {
    const words = seek.value.trim().toLocaleLowerCase().split(/\s+/);
    for (const el of rooms.children) (el as HTMLElement).hidden = !words.every((w) => el.textContent!.toLocaleLowerCase().includes(w));
  };
  function paint(): void {
    const list = [...now.found.gates].sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9));
    const at = document.activeElement instanceof HTMLInputElement && gates.contains(document.activeElement) ? [...gates.querySelectorAll('input')].indexOf(document.activeElement) : -1;
    gates.replaceChildren(...list.filter((g) => inner.checked || (g.no !== 'inner' && g.no !== 'away')).map(gateRow));
    if (at >= 0) gates.querySelectorAll('input')[at]?.focus({ preventScroll: true });
    rooms.replaceChildren(...[...now.found.rooms].sort((a, b) => rank(a) - rank(b) || (b.first?.long ?? 0) - (a.first?.long ?? 0)).map(roomRow));
    filter();
  }
  inner.addEventListener('change', paint);
  seek.addEventListener('input', filter);
  paint();
  return h('div', {},
    h('details', { class: 'groups', open: '' }, h('summary', {}, '띄우는 거리와 한계'), h('p', { class: 'hint', id: 'walk-hint' }, '넣은 한계를 넘은 방을 먼저 보입니다. 어떤 값이 법에 맞는지는 앱이 정하지 않습니다. 값은 이 브라우저에만 저장합니다.'), ...(['off', ...WALK_LIMITS] as const).map(limit), limit('lane'), h('p', { class: 'hint', id: 'walk-lane' }, '마주 보는 두 벽의 사이가 한 길로 보는 폭보다 좁은 데는, 거기가 막히면 지나갈 수 없는 데로 봅니다. 처음부터 길이 하나뿐인 거리와 막다른 거리를 여기서 잽니다.'), h('label', { class: 'inline' }, soft, h('span', {}, '가구를 피해 가기'))),
    h('details', { class: 'groups', ...(set.people ? { open: '' } : {}) }, h('summary', {}, '방의 사람 수와 문의 폭'), h('p', { class: 'hint', id: 'walk-people' }, '한 줄에 방의 이름이나 번호와 한 사람의 바닥 넓이(m²)를 넣으세요. 사람 수를 바로 넣으려면 셋째 칸에 적습니다(대회의실 | | 120). 나머지 방은 *로 적고, 세지 않을 방은 사람 수를 0으로 적습니다. 나가는 데마다 거기가 가장 가까운 방의 사람을 모아, 한 사람에 드는 폭을 넣었으면 폭과 견줍니다.'), h('label', { class: 'field tall' }, h('span', {}, '방의 사람 수'), people), limit('each')),
    h('details', { class: 'groups' }, h('summary', {}, '나가는 문과 계단'), h('p', { class: 'hint' }, '파일에 적힌 것과 형상으로 안 것을 켜 두었습니다. 켜고 끈 것은 이 기기의 이 브라우저에만 저장하고, 같은 파일을 다시 열면 되살립니다.'), h('label', { class: 'inline' }, inner, h('span', {}, '안의 문도 모두 보이기')), gates),
    // 어느 칸을 접어도 보이게 칸들의 밖에 둔다(119차)
    told,
    h('details', { class: 'groups', open: '' }, h('summary', {}, '방마다의 길'), ...(show ? [h('p', { class: 'hint' }, '방을 누르면 이 창을 닫고 그 층의 평면에서 길을 보입니다. 길이 하나뿐인 데는 굵게, 갈라진 둘째 길은 파선으로 보입니다.')] : []), seek, rooms, ...(issue ? [h('div', { class: 'acts' }, send)] : [])),
  );
}

/** 창을 연다 */
export function saveWalks(app: BoardApp): void {
  const unit = app.index.lengthUnit;
  boardDialog(app, {
    title: '나가는 길 점검',
    table: '나가는 길',
    which: 'walks',
    tail: TAIL,
    hint: '방(IfcSpace)마다 걸어서 가장 먼 자리에서 밖으로 나가는 문이나 계단까지의 가장 짧은 길을 셈합니다. 숨기거나 격리한 것과 상관없습니다. 벽, 기둥, 창, 난간을 피하고 문은 폭의 가운데를 지납니다.',
    early: '형상을 다 만든 뒤에 나가는 길을 셈할 수 있습니다.',
    busy: '방과 문과 계단을 이어 나가는 길을 찾는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '나가는 길 CSV를 저장했습니다.', dxf: '나가는 길 DXF를 저장했습니다.', pdf: '나가는 길 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const site = await counted.walks(stopped);
      if (!site) return { why: MUTE };
      const book = await ExitBook.open(host, [...site.doors, ...site.panes, ...site.stairs].map((x) => x.id));
      // 구획은 고르기를 바꿔도 그대로다: 한 번만 짓는다
      const fires = await fireDoorsIn(host, counted, stopped);
      const solve = async (set: WalkSet) => {
        const found = await pacer(() => !stopped())(walkOut(site, askOf(set, book)));
        return found && !stopped() ? { found, made: walksMade(found, unit, set, host.over, fires) } : null;
      };
      const got = await solve(readWalk());
      if (!got) return { why: MUTE };
      const { found, made } = got;
      if ('why' in made) return made;
      const storeys = new Set(app.index.storeys.map((s) => s.id));
      return {
        ...made,
        panel: (redo, close) =>
          walkPanel(book, { found, board: made.board }, unit, async (set) => {
            const next = await solve(set);
            if (!next || 'why' in next.made) return null;
            redo(next.made);
            return { found: next.found, board: next.made.board };
          }, app.route && ((r, board) => {
            const own = Number(r.floor?.key);
            close();
            app.route!({ label: [r.floor?.name ?? '', roomName(r), gateText(r.first!.gate), board.far(r.first!.long)].filter(Boolean).join(' · '), words: ['나가는 길:', '길 지우기'], ...(storeys.has(own) ? { storey: own } : {}), line: lineOf(r.first!, r.alone, r.other ?? r.second) });
          }), app.issues && (async ({ found: at, board: sheet }, set) => {
            const ids = [...new Set([...at.floors.flatMap((f) => f.rooms.map((r) => r.room.id)), ...sheet.loads.map((l) => l.gate.id)])].filter((id) => !fileOf(id));
            const got = ids.length ? await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(ids) }) : [];
            const list = walkIssues(sheet, at, set, new Map(ids.map((id, i) => [id, got[i] ?? ''])), app.index.shift);
            if (!list.length) return '이슈로 보낼 것이 없습니다. 한계를 넘은 방과 나가는 길이 없는 방과 폭이 모자란 나가는 데를 보냅니다.';
            const n = await app.issues!(list, '');
            return n ? `${fmtCount(n)}건을 새 이슈로 적었습니다. 「이슈」 탭에서 BCF 파일로 저장하세요.` : '모두 이미 이슈로 적혀 있습니다.';
          })),
      };
    },
  });
}
