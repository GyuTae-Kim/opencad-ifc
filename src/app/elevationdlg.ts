/**
 * 「입면도 저장(PDF·DXF)」의 창(85차). 누를 때 나눠 받는다. 창은 sheetdlg.ts, 네 방향과 이름은 elevation.ts, 선과 번호는 dxf.ts · facade.ts
 */
import { trackExport } from 'opencad-site-kit/analytics';
import type { BoardApp } from './boarddlg';
import { saveErrorText } from './client';
import { exportName } from './csv';
import { Counted, filesOf, type CutHost } from './cutjobs';
import { planDxf } from './dxf';
import { elevationsOf } from './elevation';
import { sideBySide } from './facade';
import { fmtCount } from './format';
import { PLAIN } from './roomtext';
import { saveBlob } from './save';
import { sheetDialog, type SheetChoice } from './sheetdlg';

/** 지난번에 고른 것(화면을 닫을 때까지 앱이 들고 있는다) */
export interface SideMemo {
  choice?: SheetChoice;
}
/** 앱이 주는 것: 표의 창과 같은 것과, 「돌리기」에서 고른 각과 고른 것이나 찾은 것만 보는 중인지 */
export interface SideApp extends Omit<BoardApp, 'memo'> {
  turn: number;
  narrow: boolean;
  memo: SideMemo;
}

/** 창을 연다 */
export function saveSides({ name, drafts, alive, notify, memo, past, turn, narrow, ...cut }: SideApp): void {
  const { index } = cut;
  if (cut.client.openReq) return notify('warn', '형상을 다 만든 뒤에 입면도를 저장할 수 있습니다.');
  const over = filesOf(index, drafts);
  const host: CutHost = { ...cut, over };
  const { picks, notes } = elevationsOf(host, { turn, narrow, index }, new Counted(host));
  if (!picks.length) return notify('warn', '보이는 형상이 없어 입면도를 만들 수 없습니다. 숨긴 요소를 확인해 주세요.');
  const { toMetre } = index.lengthUnit;
  sheetDialog({
    title: '입면도 저장',
    name,
    index,
    narrow,
    over,
    picks,
    lost: 0,
    sides: notes,
    dxf: (list) => new Blob([planDxf(sideBySide(list, toMetre, PLAIN.wide), toMetre)], { type: 'image/vnd.dxf' }),
    choice: memo.choice,
    ...(past ? { past: { file: past.file, open: async (file, tell, stopped, list) => ((rev) => rev && ('why' in rev ? rev : import('./revision').then((m) => m.pastSet(rev, host, { planned: null, narrow, turn, grids: () => [] }, list))))(await past.read(host, file, tell, stopped)) } } : {}),
    alive: () => alive() && !over?.gone,
    save: async (blob, at, tail, n, choice) => {
      const form = choice.form ?? 'pdf';
      if ((await saveBlob(blob, exportName(name, tail, form))).via === 'cancelled') return false;
      memo.choice = choice;
      trackExport(form);
      notify('info', form === 'csv' ? '바뀐 곳의 목록을 CSV로 저장했습니다.' : form === 'dxf' ? `입면도 ${fmtCount(n)}장을 DXF로 저장했습니다.` : `입면도 ${fmtCount(n)}장을 PDF로 저장했습니다(${at}).`);
      return true;
    },
    why: saveErrorText,
  });
}
