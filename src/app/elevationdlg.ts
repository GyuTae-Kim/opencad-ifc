/**
 * 「입면도 저장(PDF·DXF·XLSX)」의 창(85차, 109차부터 층의 높이와 문과 창의 표를 엑셀로 — joinerybook.ts). 누를 때 나눠 받는다. 창은 sheetdlg.ts, 네 방향과 이름은 elevation.ts, 선과 번호는 dxf.ts · facade.ts
 */
import { trackExport } from 'opencad-site-kit/analytics';
import type { BoardApp } from './boarddlg';
import { ModelError, saveErrorText } from './client';
import { exportName } from './csv';
import { Counted, filesOf, type CutHost } from './cutjobs';
import { planDxf } from './dxf';
import { elevationsOf } from './elevation';
import { sideBySide } from './facade';
import { fmtCount } from './format';
import { leftText } from './mend';
import { PLAIN } from './roomtext';
import { saveBlob } from './save';
import { uiText } from './screen';
import { sheetDialog, type SheetChoice } from './sheetdlg';

/** 지난번에 고른 것(화면을 닫을 때까지 앱이 들고 있는다) */
export interface SideMemo {
  choice?: SheetChoice;
}
/** 창을 연다 */
export function saveSides({ name, drafts, alive, notify, memo: kept, past, turn = 0, narrow = false, ...cut }: BoardApp): void {
  const memo = kept as SideMemo;
  const { index } = cut;
  if (cut.client.openReq) return notify('warn', '형상을 다 만든 뒤에 입면도를 저장할 수 있습니다.');
  const left = leftText(cut.builder);
  if (left) notify('info', left);
  const over = filesOf(index, drafts);
  const host: CutHost = { ...cut, over };
  const counted = new Counted(host);
  const { picks, notes } = elevationsOf(host, { turn, narrow, index }, counted);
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
    xlsx: async (list) => {
      const [{ elevationRows }, { boardXlsx }, found] = await Promise.all([import('./joinerybook'), import('./boardbook'), counted.joinery(() => !alive())]);
      const blob = await boardXlsx(elevationRows(list, found?.survey ?? null, index.storeys, index.lengthUnit), uiText('입면도'));
      if (!blob) throw new ModelError('xlsx', '엑셀의 한 시트에 들어가지 않습니다. CSV로 저장해 주세요.');
      return blob;
    },
    choice: memo.choice,
    ...(past ? { past: { file: past.file, open: async (file, tell, stopped, list) => ((rev) => rev && ('why' in rev ? rev : import('./revision').then((m) => m.pastSet(rev, host, { planned: null, narrow, turn, grids: () => [] }, list))))(await past.read(host, file, tell, stopped)) } } : {}),
    alive: () => alive() && !over?.gone,
    save: async (blob, at, tail, n, choice) => {
      const form = choice.form ?? 'pdf';
      if ((await saveBlob(blob, exportName(name, tail, form))).via === 'cancelled') return false;
      memo.choice = choice;
      trackExport(form === 'xlsx' ? 'csv' : form);
      notify('info', form === 'csv' ? '바뀐 곳의 목록을 CSV로 저장했습니다.' : form === 'xlsx' ? '표를 엑셀 파일로 저장했습니다.' : form === 'dxf' ? `입면도 ${fmtCount(n)}장을 DXF로 저장했습니다.` : `입면도 ${fmtCount(n)}장을 PDF로 저장했습니다(${at}).`);
      return true;
    },
    why: saveErrorText,
  });
}
