/**
 * 속성 칸의 「관계」(37차): 요소에 적힌 모음·구멍·층 참조·존·시스템·그룹·문서(contracts RelationView)를 이름과 클래스로 보인다.
 * 요소를 누르면 그 요소로 옮겨 가고, 존·시스템·그룹은 든 요소를 함께 고른다(고른 것으로 격리·색칠·일람표를 쓴다). 3D 뷰어 조각(viewerkit.ts)에 묶어 첫 화면 JS 밖에 둔다.
 */
import type { RelationItem, RelationView } from '../contracts';
import { data, h } from './dom';
import { fmtCount } from './format';

export interface RelationHost {
  /** 그 요소들을 고른다(옮겨 가기·모두 고르기) */
  select(ids: readonly number[]): void;
  /** 존·시스템·그룹(id)에 든 요소를 함께 고른다 */
  selectGroup(id: number): void;
}

const RELATION_TEXT: Record<RelationView['kind'], string> = {
  whole: '전체',
  parts: '부분',
  nestIn: '끼운 곳',
  nested: '끼운 것',
  host: '구멍이 난 요소',
  openings: '구멍',
  fillers: '구멍을 채운 것',
  spans: '걸친 층',
  spanned: '걸쳐 있는 요소',
  zone: '존',
  system: '시스템',
  group: '그룹',
  document: '문서',
};

/** 한 갈래에서 처음에 보일 줄 수(나머지는 「모두 보기」) */
const RELATION_ROWS = 10;

export function relationsView(list: readonly RelationView[], host: RelationHost): HTMLElement {
  const body = h('tbody');
  for (const r of list) {
    const rows = h('ul', { class: 'rel-list' }, ...r.items.slice(0, RELATION_ROWS).map((x) => relationItem(x, host)));
    const acts = h('div', { class: 'rel-acts' });
    if (r.items.length > RELATION_ROWS) {
      const all = h('button', { type: 'button', class: 'mini' }, `${fmtCount(r.items.length)}개 모두 보기`);
      all.addEventListener('click', () => {
        const more = r.items.slice(RELATION_ROWS).map((x) => relationItem(x, host));
        rows.append(...more);
        all.remove();
        // 누른 단추가 없어지므로 초점은 새로 나온 첫 줄로
        (more.find((x) => x.querySelector('button')) ?? rows).querySelector('button')?.focus();
      });
      acts.append(all);
    }
    const go = r.items.filter((x) => x.go).map((x) => x.id);
    if (go.length > 1) {
      const b = h('button', { type: 'button', class: 'mini' }, `${fmtCount(go.length)}개 모두 고르기`);
      b.addEventListener('click', () => host.select(go));
      acts.append(b);
    }
    body.append(h('tr', { 'data-at': `relations/${r.kind}` }, h('th', { scope: 'row' }, RELATION_TEXT[r.kind]), h('td', { class: 'rel' }, rows, acts.childElementCount ? acts : null)));
  }
  return h('details', { class: 'set relations', open: true, 'data-at': 'relations' }, h('summary', { class: 'set-head' }, h('span', { class: 'set-name' }, '관계')), h('table', { class: 'set-table rel-table' }, body));
}

function relationItem(x: RelationItem, host: RelationHost): HTMLElement {
  if (!x.cls) return h('li', {}, h('span', { class: 'dim' }, `없는 개체 #${x.id}`));
  const name = data(x.name || `#${x.id}`);
  const row = h('li', {});
  if (x.go) {
    const b = h('button', { type: 'button', class: 'rel-go', title: '이 요소로 옮겨 가기' }, name);
    b.addEventListener('click', () => host.select([x.id]));
    row.append(b);
  } else row.append(name);
  row.append(h('span', { class: 'sub', translate: 'no' }, x.cls));
  if (x.typed) row.append(' ', h('span', { class: 'badge type', title: '형식에 둔 값을 물려받았습니다' }, '형식에서'));
  if (x.outer) row.append(' ', h('span', { class: 'badge', title: '이 요소가 든 묶음을 다시 담은 묶음입니다' }, '상위'));
  if (x.detail) row.append(h('div', { class: 'rel-detail' }, data(x.detail)));
  if (x.members) {
    const b = h('button', { type: 'button', class: 'mini' }, `요소 ${fmtCount(x.members)}개 함께 고르기`);
    b.addEventListener('click', () => host.selectGroup(x.id));
    row.append(h('div', { class: 'rel-acts' }, b));
  }
  return row;
}
