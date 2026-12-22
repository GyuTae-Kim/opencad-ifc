// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { ModelClient, type WorkerLike } from '../../src/app/client';
import { installLocalization } from '../../src/app/i18n';
import type { PropPath, ToModel } from '../../src/contracts';
import { ModelSession } from '../../src/worker/session';
import { FakeWorker, smallIndex, tick, wallInfo, until } from './fakes';

const HANGUL = /[가-힣]/;

/** 번역하지 않는 칸(파일 글) 밖에 남은 한글 글 마디·속성 */
function leftovers(root: Element): string[] {
  const out: string[] = [];
  const walk = (n: Node): void => {
    if (n instanceof Element) {
      if (n.closest('[translate="no"], script, style')) return;
      for (const a of ['title', 'aria-label', 'placeholder']) {
        const v = n.getAttribute(a);
        if (v && HANGUL.test(v)) out.push(`@${a}: ${v}`);
      }
    } else if (n.nodeType === Node.TEXT_NODE && HANGUL.test(n.nodeValue ?? '')) out.push(n.nodeValue!.trim());
    for (const c of n.childNodes) walk(c);
  };
  walk(root);
  return out;
}

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
});

describe('localization layer', () => {
  it('leaves no Korean UI text on the start screen and workspace in English', async () => {
    history.replaceState(null, '', '/en/');
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const box: { worker?: FakeWorker } = {};
    const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => (box.worker = new FakeWorker()) }), noViewer: true });
    app.mount();
    dispose = await installLocalization(root);
    expect(document.documentElement.lang).toBe('en');
    expect(leftovers(root.querySelector('.start-screen')!)).toEqual([]);
    expect(root.querySelector('h1')!.textContent).toBe('Open IFC building models in your browser');

    const opening = app.openFile(new Blob(['ISO-10303-21;']), '건물.ifc');
    await until(() => box.worker?.last('open'));
    const w = box.worker!;
    const req = w.last('open')!.req!;
    w.emit({ t: 'progress', req, stage: 'geometry', fraction: 0.5 });
    w.emit({ t: 'index', req, data: smallIndex() });
    w.emit({ t: 'geometryDone', req, products: 3, failed: 1 });
    await opening;
    app.select([10]);
    await tick();
    w.emit({ t: 'result', req: w.last('query')!.req, value: wallInfo() });
    await tick();
    await tick();
    const work = root.querySelector('.work')!;
    expect(leftovers(work)).toEqual([]);
    // 파일 글(요소·문서 이름)은 그대로
    expect(root.querySelector('.props-title')!.textContent).toBe('벽-01');
    expect(root.querySelector('.doc-name')!.textContent).toBe('건물.ifc');
    expect(root.querySelector('.status')!.textContent).toContain('3 with geometry · 1 failed');
  });
});

/** 실제 모델 세션을 같은 스레드에서 돌리는 워커 대역(메시지는 다음 차례에 넘긴다) */
class SessionWorker implements WorkerLike {
  onmessage: ((ev: MessageEvent) => unknown) | null = null;
  onerror: ((ev: ErrorEvent) => unknown) | null = null;
  onmessageerror: ((ev: MessageEvent) => unknown) | null = null;
  terminated = false;
  private readonly session = new ModelSession((data) => {
    setTimeout(() => {
      if (!this.terminated) this.onmessage?.({ data } as MessageEvent);
    }, 0);
  });
  postMessage(message: unknown): void {
    void Promise.resolve().then(() => this.session.receive(message as ToModel));
  }
  terminate(): void {
    this.terminated = true;
  }
}

const gid = (n: number) => '0' + String(n).padStart(21, '0');

/**
 * 한국어 파일: 층 둘(1층 · 지하1층)에 형상 있는 벽 68개. 「공통.구분」 값은 파일 값 「기타」 셋과 서로 다른 65가지(모두 66가지 —
 * 색칠은 63가지와 나머지 셋을 묶은 「기타」 무리), 층에 들지 않은 벽 하나(공간 트리 「미배정」 마디, 구분 값 없음)
 */
function koreanIfc(): string {
  const lines = [
    `#1=IFCPROJECT('${gid(1)}',$,'프로젝트',$,$,$,$,(#20),#10);`,
    '#10=IFCUNITASSIGNMENT((#11));',
    '#11=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);',
    "#20=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#21,$);",
    '#21=IFCAXIS2PLACEMENT3D(#22,$,$);',
    '#22=IFCCARTESIANPOINT((0.,0.,0.));',
    "#23=IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,#20,$,.MODEL_VIEW.,$);",
    '#24=IFCDIRECTION((0.,0.,1.));',
    `#30=IFCSITE('${gid(30)}',$,'대지',$,$,$,$,$,.ELEMENT.,$,$,$,$,$);`,
    `#40=IFCBUILDING('${gid(40)}',$,'건물',$,$,$,$,$,.ELEMENT.,$,$,$);`,
    `#60=IFCRELAGGREGATES('${gid(60)}',$,$,$,#1,(#30));`,
    `#61=IFCRELAGGREGATES('${gid(61)}',$,$,$,#30,(#40));`,
    `#62=IFCRELAGGREGATES('${gid(62)}',$,$,$,#40,(#1000,#1100));`,
    `#1000=IFCBUILDINGSTOREY('${gid(1000)}',$,'1층',$,$,$,$,$,.ELEMENT.,0.);`,
    `#1100=IFCBUILDINGSTOREY('${gid(1100)}',$,'지하1층',$,$,$,$,$,.ELEMENT.,-3000.);`,
    '#102=IFCLOCALPLACEMENT($,#21);',
    '#103=IFCPRODUCTDEFINITIONSHAPE($,$,(#111));',
    "#111=IFCSHAPEREPRESENTATION(#23,'Body','SweptSolid',(#112));",
    '#112=IFCEXTRUDEDAREASOLID(#113,#21,#24,3000.);',
    '#113=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,5000.,200.);',
    `#900=IFCWALL('${gid(900)}',$,'떠 있는 벽',$,$,#102,#103,$,.STANDARD.);`,
  ];
  const floors: number[][] = [[], []];
  for (let i = 0; i < 68; i++) {
    const w = 2000 + i * 10;
    floors[i % 2]!.push(w);
    lines.push(
      `#${w}=IFCWALL('${gid(w)}',$,'벽-${i}',$,$,#102,#103,$,.STANDARD.);`,
      `#${w + 1}=IFCPROPERTYSINGLEVALUE('구분',$,IFCLABEL('${i < 3 ? '기타' : `구분${i}`}'),$);`,
      `#${w + 2}=IFCPROPERTYSET('${gid(w + 2)}',$,'공통',$,(#${w + 1}));`,
      `#${w + 3}=IFCRELDEFINESBYPROPERTIES('${gid(w + 3)}',$,$,$,(#${w}),#${w + 2});`,
    );
  }
  floors.forEach((ws, k) => lines.push(`#${1050 + 100 * k}=IFCRELCONTAINEDINSPATIALSTRUCTURE('${gid(1050 + 100 * k)}',$,$,$,(${ws.map((w) => `#${w}`).join(',')}),#${1000 + 100 * k});`));
  return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');
FILE_NAME('k.ifc','2026-12-21T00:00:00',(''),(''),'OpenCAD','OpenCAD','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
${lines.join('\n')}
ENDSEC;
END-ISO-10303-21;
`;
}

/** 번역층을 세운 앱에 한국어 파일을 실제 모델 세션으로 연다(path: 언어 쪽 주소) */
async function openKorean(path: string) {
  history.replaceState(null, '', path);
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => new SessionWorker() }), noViewer: true });
  app.mount();
  dispose = await installLocalization(root);
  await expect(app.openFile(new Blob([koreanIfc()]), '한국어.ifc')).resolves.toBe(true);
  const colorBy = (p: PropPath): Promise<void> => (app as unknown as { colorBy(p: PropPath): Promise<void> }).colorBy(p);
  return { app, root, colorBy };
}

/** 15차: 영어·독일어 화면에서 번역층이 옮기지 않는 칸(파일 글 칸 translate="no")에 앱이 만든 한국어 글이 남던 자리 */
describe('app words outside the file-text slots (15차)', () => {
  it('shows the legend path, the 「기타」 group, the unassigned tree node and the schedule header words in English, apart from the same words as file values', async () => {
    const { app, root, colorBy } = await openKorean('/en/');
    // 공간 트리 「미배정」 마디(층에 들지 않은 요소를 모은 워커 마디): 화면 글, 클래스 칸은 비움(전에는 파일 글 칸의 「미배정」과 「#65535」)
    const unassigned = [...root.querySelectorAll('.tree-row')].find((r) => r.querySelector('.name')!.textContent === 'Unassigned')!;
    expect(unassigned).toBeDefined();
    expect(unassigned.querySelector('.name')!.closest('[translate="no"]')).toBeNull();
    expect(unassigned.querySelector('.cls')!.textContent).toBe('');

    // 범례: 파일 값 「기타」(벽 셋)는 파일 글 그대로, 64가지를 넘어 묶은 나머지는 화면 글 「(기타)」 — 전에는 둘 다 파일 글 칸의 「기타」
    await colorBy({ pset: '공통', prop: '구분' });
    const items = [...root.querySelectorAll('.legend-item')].map((b) => [b.querySelector('.ftext, .dim')!.textContent, b.querySelector('.count')!.textContent, !!b.querySelector('[translate="no"]')]);
    expect(items).toHaveLength(65);
    expect(items[0]).toEqual(['기타', '3', true]);
    expect(items.slice(-2)).toEqual([
      ['(other)', '3', false],
      ['(no value)', '1', false],
    ]);
    expect(items.filter(([label]) => label === '기타')).toHaveLength(1);
    // 경로 이름: 「세트.속성」은 파일 글, 층은 화면 글(전에는 파일 글 칸의 「층」)
    expect(root.querySelector('.legend-path')!.closest('[translate="no"]')).not.toBeNull();
    await colorBy({ storey: true });
    const path = root.querySelector('.legend-path')!;
    expect(path.textContent).toBe('Storey');
    expect(path.closest('[translate="no"]')).toBeNull();
    expect(leftovers(root.querySelector('.legend')!)).toEqual([]);

    // 일람표 미리 보기(층으로 묶음): 머리의 층·클래스·개수가 영어(전에는 파일 글 칸의 「층」·「클래스」·「개수」), 층 이름·요소 이름은 파일 글
    (root.querySelector('[aria-label="Schedule"]') as HTMLButtonElement).click();
    await until(() => document.querySelector('dialog'));
    const dlg = document.querySelector('dialog')!;
    dlg.querySelectorAll('select')[1]!.value = '2';
    const button = (text: string) => [...dlg.querySelectorAll('button')].find((b) => b.textContent === text)!;
    button('Preview').click();
    await until(() => !button('Save CSV').disabled);
    await tick();
    expect([...dlg.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual(['Storey', 'Name', 'Class', 'Storey', 'Count']);
    expect(leftovers(dlg)).toEqual([]);
    expect(dlg.querySelector('tbody td')!.textContent).toBe('지하1층');
    app.closeToStart();
  });

  it('keeps the isolation reason and the legend path in the new language after switching languages (ko → de)', async () => {
    const { app, root, colorBy } = await openKorean('/');
    // 벽-0(#2000)을 골라 격리
    app.select([2000]);
    app.isolateSelected();
    await colorBy({ storey: true });
    expect(root.querySelector('.st.iso')!.textContent).toContain('고른 것');
    root.querySelector<HTMLButtonElement>('.language-trigger')!.click();
    document.querySelector<HTMLButtonElement>('[data-language="de"]')!.click();
    await until(() => document.documentElement.lang === 'de');
    await tick();
    // 전에는 연 때의 언어로 옮긴 「고른 것」을 파일 글 칸에 두어 독일어 화면에도 한국어로 남았다
    expect(root.querySelector('.st.iso')!.textContent).toContain('Auswahl');
    expect(leftovers(root.querySelector('.st.iso')!)).toEqual([]);
    expect(root.querySelector('.legend-path')!.textContent).toBe('Geschoss');
    app.closeToStart();
  });

  it('keeps the language button in the bar of the screen on show and rewrites the undo and redo names while a document is open (27차)', async () => {
    const { app, root } = await openKorean('/');
    const bar = (): string => root.querySelector('.language-control')!.closest('header')!.className;
    const pick = async (code: string): Promise<void> => {
      root.querySelector<HTMLButtonElement>('.language-trigger')!.click();
      document.querySelector<HTMLButtonElement>(`[data-language="${code}"]`)!.click();
      await until(() => document.documentElement.lang === code);
      await tick();
    };
    // 전에는 문서를 연 동안에도 숨은 시작 화면의 막대에 있었다
    expect(bar()).toContain('work-top');
    for (const value of ['가', '나']) await app.edit({ c: 'setAttr', targets: [2000], attr: 'Name', value });
    await app.undo();
    const titles = (): string[] => ['Undo', 'Redo'].map((n) => root.querySelector<HTMLElement>(`[aria-label="${{ en: n, de: n === 'Undo' ? 'Rückgängig' : 'Wiederholen', ja: n === 'Undo' ? '元に戻す' : 'やり直し' }[document.documentElement.lang]}"]`)!.title);
    await pick('de');
    // 전에는 「Rückgängig: Name 바꾸기」처럼 안쪽 이름이 앞 언어로 남았다
    expect(titles()).toEqual(['Rückgängig: Name ändern', 'Wiederholen: Name ändern']);
    await pick('ja');
    for (const t of titles()) expect(t).not.toMatch(/[가-힣]|Name ändern/);
    await pick('ko');
    expect(root.querySelector<HTMLElement>('[aria-label="되돌리기"]')!.title).toBe('되돌리기: Name 바꾸기');
    await app.undo();
    app.closeToStart();
    await tick();
    expect(bar()).toContain('start-top');
  });
});

/** 형상 있는 벽 둘(형식 「기본 벽」, 재질 층 세트 200 mm)이 「1층」에 든 작은 한국어 파일 */
function layeredIfc(): string {
  const lines = [
    `#1=IFCPROJECT('${gid(1)}',$,'프로젝트',$,$,$,$,(#20),#10);`,
    '#10=IFCUNITASSIGNMENT((#11));',
    '#11=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);',
    "#20=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#21,$);",
    '#21=IFCAXIS2PLACEMENT3D(#22,$,$);',
    '#22=IFCCARTESIANPOINT((0.,0.,0.));',
    "#23=IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,#20,$,.MODEL_VIEW.,$);",
    '#24=IFCDIRECTION((0.,0.,1.));',
    '#102=IFCLOCALPLACEMENT($,#21);',
    '#103=IFCPRODUCTDEFINITIONSHAPE($,$,(#111));',
    "#111=IFCSHAPEREPRESENTATION(#23,'Body','SweptSolid',(#112));",
    '#112=IFCEXTRUDEDAREASOLID(#113,#21,#24,3000.);',
    '#113=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,5000.,200.);',
    `#30=IFCSITE('${gid(30)}',$,'대지',$,$,$,$,$,.ELEMENT.,$,$,$,$,$);`,
    `#40=IFCBUILDING('${gid(40)}',$,'건물',$,$,$,$,$,.ELEMENT.,$,$,$);`,
    `#60=IFCRELAGGREGATES('${gid(60)}',$,$,$,#1,(#30));`,
    `#61=IFCRELAGGREGATES('${gid(61)}',$,$,$,#30,(#40));`,
    `#62=IFCRELAGGREGATES('${gid(62)}',$,$,$,#40,(#100));`,
    `#100=IFCBUILDINGSTOREY('${gid(100)}',$,'1층',$,$,$,$,$,.ELEMENT.,0.);`,
    `#200=IFCWALL('${gid(200)}',$,'벽-1',$,$,#102,#103,$,.STANDARD.);`,
    `#201=IFCWALL('${gid(201)}',$,'벽-2',$,$,#102,#103,$,.STANDARD.);`,
    `#210=IFCWALLTYPE('${gid(210)}',$,'기본 벽',$,$,$,$,$,$,.STANDARD.);`,
    `#211=IFCRELDEFINESBYTYPE('${gid(211)}',$,$,$,(#200,#201),#210);`,
    `#150=IFCRELCONTAINEDINSPATIALSTRUCTURE('${gid(150)}',$,$,$,(#200,#201),#100);`,
    "#700=IFCMATERIAL('콘크리트',$,$);",
    '#702=IFCMATERIALLAYER(#700,200.,.F.,$,$,$,$);',
    "#704=IFCMATERIALLAYERSET((#702),'벽 200',$);",
    '#705=IFCMATERIALLAYERSETUSAGE(#704,.AXIS2.,.POSITIVE.,0.,$);',
    `#706=IFCRELASSOCIATESMATERIAL('${gid(706)}',$,$,$,(#200,#201),#705);`,
  ];
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('l.ifc','',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}

/** 16차: 경로 이름을 한국어로만 읽어, 다른 언어 화면에서는 보이는 이름을 넣어도 「읽지 못한 경로」였고 재질 두께 합계를 넣을 길이 없었다 */
describe('path names typed in the screen language (16차)', () => {
  it('reads the German names in the schedule columns and totals and heads every path column with the word that was picked, in the singular', async () => {
    history.replaceState(null, '', '/de/');
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => new SessionWorker() }), noViewer: true });
    app.mount();
    dispose = await installLocalization(root);
    await expect(app.openFile(new Blob([layeredIfc()]), 'l.ifc')).resolves.toBe(true);
    (root.querySelector('[aria-label="Bauteilliste"]') as HTMLButtonElement).click();
    await until(() => document.querySelector('dialog'));
    const dlg = document.querySelector('dialog')!;
    // 고르기 이름은 단수(전에는 목록 탭 이름 「Klassen」·「Geschosse」)
    expect([...dlg.querySelectorAll('.checks label')].map((l) => l.textContent).slice(1, 5)).toEqual(['Klasse', 'Geschoss', 'Typ', 'Material']);
    dlg.querySelectorAll('select')[1]!.value = '3';
    dlg.querySelectorAll<HTMLInputElement>('.checks input').forEach((c) => (c.checked = false));
    dlg.querySelector<HTMLInputElement>('input[aria-label="Weitere Spalten"]')!.value = 'Name, geschoss, Klasse';
    dlg.querySelector<HTMLInputElement>('input[aria-label="Summe"]')!.value = 'Materialdicke';
    const button = (text: string) => [...dlg.querySelectorAll('button')].find((b) => b.textContent === text)!;
    button('Vorschau').click();
    await until(() => !button('CSV speichern').disabled);
    await tick();
    // 전에는 「Nicht lesbare Pfade: geschoss, Klasse, Materialdicke」. 형식 머리는 고른 「Typ」(전에는 탭 이름 「Typen」)
    expect([...dlg.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual(['Typ', 'Name', 'Geschoss', 'Klasse', 'Materialdicke (mm)', 'Anzahl']);
    expect([...dlg.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent))[0]).toEqual(['기본 벽', '벽-1, 벽-2', '1층', 'IfcWall', '400', '2']);
    expect(dlg.querySelector('tfoot')!.textContent).toContain('Summe');
    // 안내가 합계에 넣을 이름을 화면 언어로 알린다
    expect([...dlg.querySelectorAll('.hint')].at(-1)!.textContent).toContain('„Materialdicke“');
    expect(leftovers(dlg)).toEqual([]);
    dlg.remove();
    app.closeToStart();
  });

  it('colours by the material thickness typed in English in the custom path box', async () => {
    history.replaceState(null, '', '/en/');
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => new SessionWorker() }), noViewer: true });
    app.mount();
    dispose = await installLocalization(root);
    await expect(app.openFile(new Blob([layeredIfc()]), 'l.ifc')).resolves.toBe(true);
    (root.querySelector('[aria-label="Colour by property"]') as HTMLButtonElement).click();
    await tick();
    const dlg = document.querySelector('dialog')!;
    const sel = dlg.querySelector('select')!;
    sel.value = 'custom';
    sel.dispatchEvent(new Event('change'));
    dlg.querySelector<HTMLInputElement>('input[aria-label="Property path"]')!.value = 'Material thickness';
    [...dlg.querySelectorAll('button')].find((b) => b.textContent === 'Apply colours')!.click();
    await until(() => root.querySelector('.legend'));
    // 전에는 「Couldn't read the path.」
    expect(root.querySelector('.legend-path')!.textContent).toBe('Material thickness');
    expect([...root.querySelectorAll('.legend-item')].map((b) => [b.querySelector('.ftext, .dim')!.textContent, b.querySelector('.count')!.textContent])).toEqual([['200 mm', '2']]);
    app.closeToStart();
  });
});
