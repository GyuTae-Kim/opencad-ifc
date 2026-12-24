/**
 * 속성 칸의 「형상에서 셈한 수량」(53차): 고른 요소의 부피·넓이·길이를 워커에 물어 보이고, 비운 값은 까닭을, 파일에 같은 뜻의 수량이 있으면 같은지 다른지를 적는다.
 * 재질이 여럿이면 형상을 재질마다 나눈 몫도 적는다(56차 — 켜로 된 벽·슬래브, 이름 붙은 부분). 나누지 못했으면 까닭을 말한다.
 * 여럿이면 합 밑에서 요소끼리 겹친 곳을 따로 잰다(57차 — lapview.ts).
 * 여럿을 골랐으면 단추를 누를 때 합을 낸다(층이나 건물을 통째로 고르면 오래 걸릴 수 있다). 3D 뷰어 조각(viewerkit.ts)에 묶어 첫 화면 JS 밖에 둔다.
 */
import type { MaterialShare, MaterialSplit, ShapeKey, ShapeOverlap, ShapeQuantity } from '../contracts';
import { NO_CUT, NO_PLATE, NO_SHAPE, SHAPE_NAMES } from '../contracts';
import type { Watch } from './client';
import { data, h } from './dom';
import { fmtCount, fmtValue } from './format';
import { lapButton, lapNotes, onceOf } from './lapview';

export interface ShapeHost {
  measure(ids: Uint32Array, watch: Watch): Promise<ShapeQuantity[]>;
  /** 요소끼리 겹친 곳(57차) */
  overlap?(ids: Uint32Array, watch: Watch): Promise<ShapeOverlap>;
  /** 다른 요소를 골랐으면 그만둔다 */
  stopped(): boolean;
  /** 연 문서(고친 뒤 다시 그릴 때 앞 답을 먼저 보여 칸이 흔들리지 않게) */
  doc: object;
}
const seen = new WeakMap<object, { of: string; list: ShapeQuantity[]; lap?: ShapeOverlap }>();

/** 합을 내는 값(높이는 더해도 뜻이 없다) */
const SUMS: readonly ShapeKey[] = ['volume', 'surface', 'plan', 'face', 'length'];

/** 고른 요소의 칸. 형상이 없는 요소(층·건물 등)면 숨는다 */
export function shapeView(ids: readonly number[], host: ShapeHost): HTMLElement {
  const body = h('tbody');
  const box = h('details', { class: 'set shape', open: true, 'data-at': 'shape' }, h('summary', { class: 'set-head' }, h('span', { class: 'set-name' }, '형상에서 셈한 수량')), h('table', { class: 'set-table' }, body));
  const line = h('span', { role: 'status' });
  const say = (text: string): void => {
    box.hidden = false;
    line.textContent = text;
    if (!line.isConnected) body.replaceChildren(h('tr', {}, h('td', { class: 'note', colspan: 2 }, line)));
  };
  const show = (list: ShapeQuantity[]): void => {
    box.hidden = list.every((q) => q.values.every((v) => v.reason === NO_SHAPE));
    body.replaceChildren(...(list.length > 1 ? sumRows(list) : oneRows(list[0]!)));
    if (list.length > 1) lapped(list);
  };
  /** 합 밑의 「요소끼리 겹친 곳」: 재기 전에는 단추, 잰 뒤에는 두 줄 */
  const lapped = (list: ShapeQuantity[]): void => {
    const own = list.flatMap((q) => (q.within?.includes('volume') ? [] : q.values.filter((v) => v.key === 'volume' && v.value !== undefined)));
    const cell = (...parts: (HTMLElement | string)[]): HTMLElement => h('tr', { 'data-at': 'shape/lap' }, h('td', { colspan: 2 }, ...parts));
    const rows = (o: ShapeOverlap | undefined): HTMLElement[] => {
      if (!o) return [cell(note('요소끼리 겹친 곳은 빼지 않습니다.'), ...(host.overlap && own.length > 1 ? [lapButton((watch) => host.overlap!(Uint32Array.from(ids), watch), () => host.stopped(), told)] : []))];
      const line = (name: string, v: number, ...notes: HTMLElement[]): HTMLElement => h('tr', { 'data-at': 'shape/lap' }, h('th', { scope: 'row' }, name), h('td', { class: 'v' }, number(v, o.unit), ...notes));
      const notes = lapNotes(o).map((t) => note(t));
      return o.pairs ? [line('겹친 부피', o.volume, ...notes), line('한 번만 센 부피', onceOf(own.reduce((s, v) => s + v.value!, 0), o))] : [cell(...notes)];
    };
    const head = h('tr', {}, h('th', { scope: 'colgroup', colspan: 2, class: 'sub', tabindex: -1 }, '요소끼리 겹친 곳'));
    const told = (o: ShapeOverlap): void => {
      const known = seen.get(host.doc);
      if (known?.of === String(ids)) known.lap = o;
      const mine = document.activeElement?.closest('[data-at="shape/lap"]');
      for (let n = head.nextElementSibling; n; n = head.nextElementSibling) n.remove();
      head.after(...rows(o));
      // 누른 단추가 사라지므로 초점을 답의 머리로 옮긴다
      if (mine) (head.firstElementChild as HTMLElement).focus({ preventScroll: true });
    };
    body.append(head, ...rows(seen.get(host.doc)?.of === String(ids) ? seen.get(host.doc)!.lap : undefined));
  };
  const run = async (): Promise<void> => {
    try {
      const list = await host.measure(Uint32Array.from(ids), { stopped: () => host.stopped(), progress: (f) => say(`형상을 셈하는 중… ${Math.floor(f * 100)}%`) });
      if (host.stopped()) return;
      seen.set(host.doc, { of: String(ids), list });
      show(list);
    } catch {
      if (!host.stopped()) say('형상에서 셈하지 못했습니다');
    }
  };
  const known = seen.get(host.doc);
  if (known?.of === String(ids)) show(known.list);
  // 하나를 골랐으면 답이 오거나 오래 걸려 진행을 적을 때까지 숨겨 둔다(금방 바뀔 글이 깜박이지 않게)
  else if (ids.length === 1) box.hidden = true;
  else {
    const go = h('button', { type: 'button', class: 'mini' }, `고른 ${fmtCount(ids.length)}개의 합 셈하기`);
    go.addEventListener('click', () => {
      say('형상을 셈하는 중…');
      box.querySelector('summary')!.focus({ preventScroll: true });
      void run();
    });
    body.replaceChildren(h('tr', {}, h('td', { colspan: 2 }, go)));
    return box;
  }
  void run();
  return box;
}

const row = (key: ShapeKey, ...cell: (HTMLElement | null)[]): HTMLElement => h('tr', { 'data-at': `shape/${key}` }, h('th', { scope: 'row' }, SHAPE_NAMES[key]), h('td', { class: 'v' }, ...cell));
const note = (...parts: (HTMLElement | string)[]): HTMLElement => h('div', { class: 'note' }, ...parts);
const number = (v: number, unit?: string): HTMLElement => data(fmtValue({ k: 'num', v, ...(unit ? { unit } : {}) }));

/** 재질 이름 칸(파일 글이거나 화면 낱말) */
const matter = (x: MaterialShare, ...cell: (HTMLElement | null)[]): HTMLElement => h('tr', { 'data-at': 'shape/part' }, h('th', { scope: 'row' }, x.word ? h('span', {}, x.name) : data(x.name)), h('td', { class: 'v' }, ...cell));
const heading = (): HTMLElement => h('tr', {}, h('th', { scope: 'colgroup', colspan: 2, class: 'sub' }, '재질마다 나눈 부피'));
const size = (v: number, unit: string): string => fmtValue({ k: 'num', v, unit });

/** 요소 하나를 재질마다 나눈 줄들. 재질이 하나뿐이거나 적혀 있지 않으면 두지 않는다 */
function partRows(s: MaterialSplit | undefined): HTMLElement[] {
  const list = s?.shares ?? [];
  if (!s || s.reason === NO_CUT || (list.length === 1 && !s.reason && s.layers === undefined)) return [];
  const [volume, area, length] = s.units;
  const end = [
    // 재질이 하나뿐이면 부피는 그 재질의 것이고, 까닭은 켜마다의 넓이를 비운 까닭이다
    s.reason ? note(...(s.shares ? [] : ['재질마다 나누지 못함', ': ']), h('span', {}, s.reason)) : null,
    s.layers === undefined ? null : note(`켜의 두께 합 ${size(s.layers, length)} · 형상의 두께 ${size(s.shape!, length)}`),
  ].filter((x) => x !== null);
  return [
    heading(),
    ...list.map((x) => matter(x, number(x.volume, volume), x.area === undefined ? null : note(`넓은 면 ${size(x.area, area)}`), x.thickness === undefined ? null : note(`두께 ${size(x.thickness, length)}`))),
    ...(end.length ? [h('tr', { 'data-at': 'shape/part' }, h('td', { colspan: 2 }, ...end))] : []),
  ];
}

/** 여러 요소의 재질마다의 합. 나누지 못한 요소는 부피를 한 줄에 모아, 모두 더하면 형상 부피의 합이 된다 */
function partSums(list: readonly ShapeQuantity[]): HTMLElement[] {
  const sums = new Map<string, MaterialShare & { n: number; flat: Map<string, number> }>();
  const why = new Map<string, number>();
  let [rest, unit] = [0, ['', '', ''] as MaterialSplit['units']];
  for (const q of list) {
    if (!q.split || q.within?.includes('volume')) continue;
    unit = q.split.units;
    if (q.split.reason && !q.split.shares) {
      why.set(q.split.reason, (why.get(q.split.reason) ?? 0) + 1);
      rest += q.values.find((v) => v.key === 'volume')!.value!;
    }
    for (const x of q.split.shares ?? []) {
      let at = sums.get(x.name);
      if (!at) sums.set(x.name, (at = { name: x.name, ...(x.word ? { word: x.word } : {}), volume: 0, n: 0, flat: new Map() }));
      at.volume += x.volume;
      at.n++;
      // 넓은 면이 있는 것끼리 더하고, 없는 것은 까닭과 수를 적는다(일람표와 같은 합)
      if (x.area !== undefined) at.area = (at.area ?? 0) + x.area;
      else {
        // 재질이 하나뿐인 요소는 그 넓은 면이 곧 요소의 것이라, 비운 까닭도 같다
        const none = q.split.reason ?? q.values.find((v) => v.key === 'face')?.reason ?? NO_PLATE;
        at.flat.set(none, (at.flat.get(none) ?? 0) + 1);
      }
    }
  }
  if (!sums.size) return [];
  const rows = [...sums.values()].sort((a, b) => b.volume - a.volume).map((x) => matter(x, number(x.volume, unit[0]), x.area === undefined ? null : note(`넓은 면 ${size(x.area, unit[1])}`), note(`요소 ${fmtCount(x.n)}개의 합`), ...(x.area === undefined ? [] : counted(x.flat))));
  const left = why.size ? [h('tr', { 'data-at': 'shape/part' }, h('th', { scope: 'row' }, '나누지 못한 요소'), h('td', { class: 'v' }, number(rest, unit[0]), ...counted(why)))] : [];
  return [heading(), ...rows, ...left];
}
/** 까닭과 수(많은 것부터) */
const counted = (why: ReadonlyMap<string, number>): HTMLElement[] => [...why].sort((a, b) => b[1] - a[1]).map(([reason, k]) => note(h('span', {}, reason), ` ${fmtCount(k)}`));

function oneRows(q: ShapeQuantity): HTMLElement[] {
  /** 같은 뜻의 파일 수량을 적는 줄 */
  const at: Record<string, ShapeKey> = { NetVolume: 'volume', NetSurfaceArea: 'surface', NetSideArea: 'face', NetArea: 'face', Length: 'length' };
  const rows = q.values.map((v) =>
    row(
      v.key,
      v.value === undefined ? h('span', { class: 'dim' }, v.reason ?? '') : number(v.value, v.unit),
      ...q.matches.filter((m) => at[m.name] === v.key).map((m) => {
        const file = `${m.name} ${fmtValue({ k: 'num', v: m.file, unit: m.unit })}`;
        return note(m.same ? `파일의 수량(${file})과 같음` : `파일의 수량(${file})과 다름`);
      }),
    ),
  );
  return [...rows, ...partRows(q.split)];
}

function sumRows(list: readonly ShapeQuantity[]): HTMLElement[] {
  const rows = SUMS.map((key) => {
    let [sum, n, inner, unit] = [0, 0, 0, ''];
    const why = new Map<string, number>();
    for (const q of list) {
      const v = q.values.find((x) => x.key === key)!;
      if (v.value === undefined) why.set(v.reason!, (why.get(v.reason!) ?? 0) + 1);
      else if (q.within?.includes(key)) inner++;
      else [sum, n, unit] = [sum + v.value, n + 1, v.unit ?? ''];
    }
    return row(
      key,
      n ? number(sum, unit) : null,
      note(`요소 ${fmtCount(n)}개의 합`),
      inner ? note(`전체와 함께 고른 부품 ${fmtCount(inner)}개는 뺌`) : null,
      ...counted(why),
    );
  });
  return [...rows, ...partSums(list)];
}
