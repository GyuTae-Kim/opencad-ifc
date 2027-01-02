/**
 * 속성별 색칠의 창: 경로(클래스·층·형식·재질·속성)를 고른다. 누를 때 나눠 받는다(133차에 colorby.ts에서 옮김 — 첫 화면을 줄인다)
 */
import type { PropPath } from '../contracts';
import type { Watch } from './client';
import { dialogFrame, h, openDialog } from './dom';
import { parsePath } from './format';

/** 미리 정한 경로(글 → 경로) */
const PRESET_PATHS: [string, PropPath][] = [
  ['클래스', { cls: true }],
  ['층', { storey: true }],
  ['형식', { type: true }],
  ['재질', { material: 'name' }],
  ['Name', { attr: 'Name' }],
  ['ObjectType', { attr: 'ObjectType' }],
  ['파일 수량이 형상과 같음', { shape: 'match' }],
];

/** 경로 고르기 칸(미리 정한 것 + 「직접 입력」) */
function pathPicker(label: string, initial = 0): { el: HTMLElement; read: () => PropPath | null } {
  const sel = h('select', { 'aria-label': label });
  PRESET_PATHS.forEach(([name], i) => sel.append(h('option', { value: i }, name)));
  sel.append(h('option', { value: 'custom' }, '직접 입력'));
  sel.value = String(initial);
  const custom = h('input', { type: 'text', placeholder: 'Pset_WallCommon.FireRating', 'aria-label': '속성 경로', hidden: true });
  sel.addEventListener('change', () => (custom.hidden = sel.value !== 'custom'));
  return {
    el: h('span', { class: 'path-pick' }, sel, custom),
    read: () => (sel.value === 'custom' ? parsePath(custom.value) : (PRESET_PATHS[Number(sel.value)]?.[1] ?? null)),
  };
}

/** 색칠 대화 상자 — 고르면 run(path)을 부른다 */
export function colorByDialog(run: (path: PropPath, watch: Watch) => Promise<void>): void {
  const { dlg, body, foot, close } = dialogFrame('속성별 색칠');
  const pick = pathPicker('색칠 기준');
  const msg = h('p', { class: 'note', role: 'status' });
  body.append(h('label', { class: 'field' }, h('span', {}, '기준'), pick.el), h('p', { class: 'hint' }, '직접 입력은 「속성 세트.속성」 꼴입니다. 수량도 같은 꼴로 넣습니다(예: BaseQuantities.NetVolume).'), msg);
  const ok = h('button', { type: 'button', class: 'primary' }, '색칠하기');
  const no = h('button', { type: 'button' }, '취소');
  no.addEventListener('click', close);
  ok.addEventListener('click', async () => {
    const path = pick.read();
    if (!path) {
      msg.textContent = '경로를 읽지 못했습니다. 「속성 세트.속성」 꼴로 넣어 주세요.';
      return;
    }
    ok.disabled = true;
    msg.textContent = '값을 모으는 중…';
    try {
      await run(path, { stopped: () => !dlg.isConnected, progress: (f) => (msg.textContent = `형상을 셈하는 중… ${Math.floor(f * 100)}%`) });
      close();
    } catch {
      msg.textContent = '색칠하지 못했습니다';
      ok.disabled = false;
    }
  });
  foot.append(no, ok);
  openDialog(dlg);
}
