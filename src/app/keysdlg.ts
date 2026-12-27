/** 「단축키」의 창(114차에 app.ts에서 옮김): 누를 때 나눠 받는다 */
import { dialogFrame, h, openDialog } from './dom';

/** measures는 측정마다의 [키, 이름] */
export function showKeys(measures: readonly [string, string][]): void {
  const { dlg, body, foot, close } = dialogFrame('단축키');
  const rows: readonly (readonly [string, string])[] = [
    ['F', '전체 보기'],
    ['1~7', '표준 뷰'],
    ['H', '고른 것 숨기기'],
    ['I', '고른 것만 보기'],
    ['Shift+H', '모두 보이기'],
    ['X', 'X-ray'],
    ...measures,
    ['Shift', '면적 측정에서 Shift를 누른 채 누르면 면을 더함(터치는 누를 때마다 더함)'],
    ['Esc', '측정 끝내기·고르기 풀기'],
    ['Ctrl+Z', '되돌리기'],
    ['Ctrl+Shift+Z', '다시 하기'],
    ['Ctrl+S', '저장'],
    ['Ctrl+O', '파일 열기'],
  ];
  const dl = h('dl', { class: 'keys-list' });
  for (const [k, v] of rows) dl.append(h('dt', { translate: 'no' }, k), h('dd', {}, v));
  body.append(dl);
  const ok = h('button', { type: 'button', class: 'primary' }, '닫기');
  ok.addEventListener('click', close);
  foot.append(ok);
  openDialog(dlg);
}
