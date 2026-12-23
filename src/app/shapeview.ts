/**
 * 속성 칸의 「형상에서 셈한 수량」(53차): 고른 요소의 부피·넓이·길이를 워커에 물어 보이고, 비운 값은 까닭을, 파일에 같은 뜻의 수량이 있으면 같은지 다른지를 적는다.
 * 여럿을 골랐으면 단추를 누를 때 합을 낸다(층이나 건물을 통째로 고르면 오래 걸릴 수 있다). 3D 뷰어 조각(viewerkit.ts)에 묶어 첫 화면 JS 밖에 둔다.
 */
import type { ShapeKey, ShapeQuantity } from '../contracts';
import { NO_SHAPE, SHAPE_NAMES } from '../contracts';
import type { Watch } from './client';
import { data, h } from './dom';
import { fmtCount, fmtValue } from './format';

export interface ShapeHost {
  measure(ids: Uint32Array, watch: Watch): Promise<ShapeQuantity[]>;
  /** 다른 요소를 골랐으면 그만둔다 */
  stopped(): boolean;
  /** 연 문서(고친 뒤 다시 그릴 때 앞 답을 먼저 보여 칸이 흔들리지 않게) */
  doc: object;
}
const seen = new WeakMap<object, { of: string; list: ShapeQuantity[] }>();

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

function oneRows(q: ShapeQuantity): HTMLElement[] {
  /** 같은 뜻의 파일 수량을 적는 줄 */
  const at: Record<string, ShapeKey> = { NetVolume: 'volume', NetSurfaceArea: 'surface', NetSideArea: 'face', NetArea: 'face', Length: 'length' };
  return q.values.map((v) =>
    row(
      v.key,
      v.value === undefined ? h('span', { class: 'dim' }, v.reason ?? '') : number(v.value, v.unit),
      ...q.matches.filter((m) => at[m.name] === v.key).map((m) => {
        const file = `${m.name} ${fmtValue({ k: 'num', v: m.file, unit: m.unit })}`;
        return note(m.same ? `파일의 수량(${file})과 같음` : `파일의 수량(${file})과 다름`);
      }),
    ),
  );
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
      ...[...why].sort((a, b) => b[1] - a[1]).map(([reason, k]) => note(h('span', {}, reason), ` ${fmtCount(k)}`)),
    );
  });
  return [...rows, h('tr', {}, h('td', { class: 'note', colspan: 2 }, '요소끼리 겹친 곳은 빼지 않습니다.'))];
}
