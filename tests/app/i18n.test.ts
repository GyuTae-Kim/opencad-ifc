// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { catalogs, languages, languageUrl, normalize, translate } from '../../site/i18n.mjs';
import { editErrorText, ModelClient, ModelError, openErrorText, propsErrorText, saveErrorText, skippedText } from '../../src/app/client';
import { saveReportDialog } from '../../src/app/save';
import { setScreenLanguage, uiText } from '../../src/app/screen';
import type { EditCommand } from '../../src/contracts/edit';
import { openIfc } from '../../src/ifc/parse/open';
import { zip } from '../ifc/parse/zip';
import { open } from '../ifc/write/helpers';
import { FakeWorker, tick } from './fakes';
import { appLiterals, jsonStrings, koreanLiterals } from './strings';

// 사전의 글마다 expect를 부르면 그것이 시험 시간의 대부분이다: 어긋난 것만 말하고, 멈추지 않아 걸린 글이 한꺼번에 보인다
const same = (a: unknown, b: unknown, why: string): void => void (Object.is(a, b) || expect.soft(a, why).toBe(b));
const differs = (a: unknown, b: unknown, why: string): void => void (!Object.is(a, b) || expect.soft(a, why).not.toBe(b));

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

const root = join(import.meta.dirname, '../..');
const others = languages.filter((l) => l.code !== 'ko').map((l) => l.code);
const HANGUL = /[가-힣]/;

/** index.html(빌드가 <!-- start-guide --> 자리에 넣는 site/start-guide.html 포함)의 한글 글 마디와 번역하는 속성·메타 글 */
function htmlStrings(): string[] {
  const html = readFileSync(join(root, 'index.html'), 'utf8').replace('<!-- start-guide -->', () => readFileSync(join(root, 'site/start-guide.html'), 'utf8'));
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: string[] = [];
  const walk = (n: Node): void => {
    if (n.nodeType === Node.TEXT_NODE && HANGUL.test(n.nodeValue ?? '')) out.push(normalize(n.nodeValue!));
    if (n instanceof Element && n.matches('script, style')) return;
    for (const c of n.childNodes) walk(c);
  };
  walk(doc.body);
  // 그림 설명(alt)도 언어 쪽마다 옮긴다
  for (const img of doc.querySelectorAll('img[alt]')) if (HANGUL.test(img.getAttribute('alt')!)) out.push(normalize(img.getAttribute('alt')!));
  // noscript 안은 글 하나로 읽힌다
  for (const ns of doc.querySelectorAll('noscript')) if (HANGUL.test(ns.textContent ?? '')) out.push(normalize(ns.textContent!));
  const title = doc.querySelector('meta[name="apple-mobile-web-app-title"]')?.getAttribute('content');
  if (title) out.push(title);
  return [...new Set(out)];
}

/** 열기에 실패하면 워커가 보내는 글이 나는 파일(app/client.ts openErrorText가 화면 언어로 옮긴다) */
const WORKER_MESSAGE_FILES = ['src/ifc/parse/open.ts', 'src/ifc/schema/index.ts', 'src/kernel/archive.ts', 'src/worker/model.worker.ts'];
/**
 * 편집·저장 워커 글이 나는 폴더: 고치기·저장 실패 알림(app/client.ts editErrorText·saveErrorText), 저장 보고의 「확인할 것」(app/save.ts),
 * 되돌리기·다시 하기 단추 설명의 명령 이름(app/app.ts)이 화면 언어로 옮긴다. 폴더의 한국어 글은 모두 화면에 날 수 있다(내부 오류도 알림 까닭으로)
 */
const WRITE_MESSAGE_DIR = 'src/ifc/write';
/**
 * 그 파일의 한글 글 가운데 열기 실패 알림에 나지 않는 것: 스키마 표 내부·개발 판 글, 열기 경고(진단 표가 코드로 글을 고른다),
 * STEP 쪽 압축 글(IFC 열기는 kernel unpackStep을 쓰지 않고 IFC 글로 먼저 거른다 — src/ifc/parse/open.ts)
 */
const NOT_SHOWN = new Set(
  [
    '스키마 표 {0}: {1}',
    '알 수 없는 형 {0}',
    '{0}의 상위형 번호 {1}',
    '상속 순환 {0}',
    '{0}: 재선언한 속성 {1}이(가) 상위형에 없습니다',
    '역속성 {0}의 원천 {1}',
    '지원하지 않는 스키마입니다: {0}',
    '{0} 스키마 표가 아직 만들어지지 않았습니다. buildingSMART EXPRESS 파일을 .runtime/schema/에 두고 npm run gen:schema를 돌리십시오.',
    '파일 머리에 FILE_SCHEMA가 없어 IFC4로 읽습니다. 속성이 어긋나 보이면 작성 프로그램에서 다시 내보내십시오.',
    '{0}는 정식 판이 아니어서 가장 가까운 IFC4X3 스키마로 읽습니다. 일부 엔터티·속성이 다를 수 있습니다.',
    'ZIP 안 IFC 파일 {0}개 가운데 가장 큰 {1}을(를) 열었습니다(나머지: {2}{3}).',
    '파일이 끝까지 오지 않았습니다(잘린 파일). 읽은 데까지만 보여 줍니다.',
    '문법 오류로 건너뛴 문장이 {0}개 있습니다.',
    '앞부분만 풀고 멈췄습니다.',
    'STEP-XML(ISO 10303-28, .stpx) 파일은 지원하지 않습니다. CAD 프로그램에서 STEP Part 21 형식(.stp·.step — AP242·AP214·AP203)으로 다시 내보내 여십시오.',
    '이 브라우저는 압축 풀기(DecompressionStream)를 지원하지 않습니다. 압축을 푼 .stp 파일을 여십시오.',
    'AES 암호',
    '암호가 걸린 ZIP 항목({0})은 열 수 없습니다. 압축을 푼 .stp 파일을 여십시오.',
    'ZIP 압축 방식 {0}{1}은(는) 지원하지 않습니다(저장·deflate만). 압축을 푼 .stp 파일을 여십시오.',
    ' 외 {0}개',
    ' 들어 있는 파일: {0}',
    ' 빈 ZIP입니다.',
    'ZIP 안에 STEP 파일(.stp·.step·.p21)이 없습니다.{0}',
    'ZIP 안 STEP 파일 {0}개 가운데 가장 큰 {1}을(를) 열었습니다(나머지: {2}{3}).',
  ].map(normalize),
);

describe('catalogs', () => {
  it('ship the same keys in every language with the same {n} slots', () => {
    const keys = Object.keys(catalogs.en!).sort();
    expect(keys.length).toBeGreaterThan(200);
    for (const code of others) {
      expect(Object.keys(catalogs[code]!).sort(), code).toEqual(keys);
      for (const key of keys) {
        const value = catalogs[code]![key]!;
        differs(value.trim(), '', `${code}: ${key}`);
        same((value.match(/\{\d+\}/g) ?? []).sort().join(), (key.match(/\{\d+\}/g) ?? []).sort().join(), `${code}: ${key}`);
        same(value.split('\n').length, key.split('\n').length, `${code}: ${key}`);
        // 번역문에 한글이 남지 않는다(파일 형식·제품 이름은 영문)
        same(HANGUL.test(value), false, `${code}: ${key} → ${value}`);
      }
    }
  });

  it('translate the names the 3D view core puts on its canvases (27차)', () => {
    // 전에는 뷰 큐브 설명글이 사전에 없어 네 언어 화면에서 한국어로 떴다
    const core = readFileSync(join(root, 'node_modules/opencad-viewer3d/src/viewer.ts'), 'utf8');
    const names = [...core.matchAll(/(?:\.title = |setAttribute\('(?:title|aria-label)', )'([^']*[가-힣][^']*)'/g)].map((m) => normalize(m[1]!));
    expect(names.length).toBeGreaterThan(1);
    expect(others.flatMap((l) => names.filter((t) => HANGUL.test(translate(t, l))).map((t) => `${l}: ${t}`))).toEqual([]);
  });

  it('read every literal of a source: a TypeScript ! before a division and a comment inside ${…} do not hide the rest (108차)', () => {
    // 나눗셈 둘 사이를 정규식으로 보면 그 뒤가 틀 글자로 읽혀 글이 섞인다
    const src = "const k = `${p[i]! / q},${p[j]! / q}`;\nconst a = '가';\nconst b = `${/* it's */ x} 나 ${y // '다\n}`;\nconst c = h('input', { accept: 'image/*' }, '라');";
    expect(koreanLiterals(src)).toEqual(['가', '{0} 나 {1}', '라']);
  });

  it('keep one word per BIM term in each language (21차)', () => {
    /**
     * 낱말 → 언어마다 쓰는 말. 같은 낱말이 자리마다 다르게 옮겨지면(중국어 스키마 = 架构·模式, 일본어 작성 프로그램 = 作成アプリケーション·作成ソフト·作成プログラム) 여기서 걸린다.
     * 근거: 층 = Geschoss·Storey(buildingSMART IFC4 「IfcBuildingStorey」 Natural language names). 나머지는 사전에서 가장 많이 쓰던 말로 맞췄다
     */
    const TERMS: [ko: RegExp, en: RegExp, de: RegExp, ja: RegExp, zh: RegExp][] = [
      // 부재의 일람표(86차)는 속성의 일람표와 다른 표다
      [/(?<!기둥·보 )일람표/, /schedule/i, /Bauteilliste/, /集計表/, /明细表/],
      [/기둥·보 일람표/, /column and beam schedule/i, /Stützen- und Trägerliste/, /柱・梁リスト/, /梁柱表/],
      [/속성 세트/, /property ?set/i, /Eigenschaftss[aä]tz/, /プロパティセット/, /属性集/],
      [/수량 세트/, /quantity ?set/i, /Mengens[aä]tz/, /数量セット/, /工程量集/],
      [/속성별|속성 패널|속성·수량/, /propert/i, /Eigenschaft/, /プロパティ/, /属性/],
      [/수량/, /quantit/i, /Menge/, /数量/, /工程量/],
      [/분류/, /classif/i, /klassifi/i, /分類/, /分类/],
      [/재질/, /material/i, /Material/, /マテリアル/, /材质/],
      [/타입|형식(?:별|마다|에서|\(타입|」|이 없)|^형식$/, /type/i, /Typ|Elementtyp/i, /タイプ/, /类型/],
      // 도면층과 공기층의 층은 건물의 층이 아니다. 층류(124차)는 흐르는 꼴이다. 지하층(133차)은 한 낱말이다(basement · 地下室)
      [/(?<!도면|공기|지하)층(?!류)/, /storey/i, /geschoss/i, /階/, /楼层|两层|2 ?层/],
      [/층 평면/, /storey plan/i, /Geschossgrundriss/, /階の平面/, /楼层平面/],
      [/요소/, /element|select/i, /element/i, /要素/, /构件/],
      [/개구부/, /opening/i, /Öffnung/, /開口部/, /洞口/],
      [/(?:^|[·\s(])실(?:\(|을|도|은|는|에|의|로| 101| Qto| 바닥)/, /space/i, /Raum|Räume/, /空間/, /空间/],
      [/공간 트리/, /spatial tree/i, /Raumstruktur/, /空間ツリー/, /空间结构/],
      [/공간 구조/, /spatial structure/i, /Raumstruktur/, /空間構造/, /空间结构/],
      // 부재의 단면(86차)은 모형을 자른 것과 다른 말이다
      [/(?<!종)단면/, /section/i, /Schnitt|querschnitt/i, /断面/, /剖切|截面/],
      // 관을 따라 편 종단면(120차)은 모형을 자른 것이 아니다
      [/종단면/, /longitudinal section/i, /Längsschnitt/, /縦断面/, /纵断面/],
      [/섹션 박스/, /section box/i, /Schnittbox/, /断面ボックス/, /剖切框/],
      [/도면층/, /layer/i, /Layer/, /画層/, /图层/],
      [/모서리/, /edge/i, /Kante/, /エッジ/, /边线/],
      [/해치/, /hatch/i, /Schraffur/, /ハッチング/, /填充/],
      [/격리/, /isolat/i, /isolier/i, /分離表示/, /隔离/],
      [/숨기|숨김|숨긴/, /hid/i, /ausblend|ausgeblendet|Blenden Sie Elemente aus/i, /非表示/, /隐藏/],
      [/색칠/, /colour/i, /einfärb|färben Sie sie/i, /色分け/, /着色/],
      [/측정/, /measur/i, /mess/i, /測定/, /测量/],
      [/형상/, /geometr|nothing is visible/i, /Geometrie/, /形状/, /几何(?!形状)/],
      [/스키마/, /schema/i, /schema/i, /スキーマ/, /架构/],
      [/작성 프로그램/, /authoring program/i, /Autorenprogramm/, /作成ソフト/, /建模软件/],
      [/시작 화면/, /start screen/i, /Startbildschirm/, /スタート画面/, /开始界面/],
      [/브라우저/, /browser/i, /Browser/, /ブラウザー/, /浏览器/],
      [/뷰어/, /viewer/i, /Viewer/, /ビューアー/, /查看器/],
    ];
    const off: string[] = [];
    for (const [ko, ...by] of TERMS) {
      const keys = Object.keys(catalogs.en!).filter((k) => ko.test(k));
      expect(keys.length, String(ko)).toBeGreaterThan(0);
      ['en', 'de', 'ja', 'zh-CN'].forEach((code, i) => {
        for (const k of keys) if (!by[i]!.test(catalogs[code]![k]!)) off.push(`${code} ${ko}: ${k} → ${catalogs[code]![k]}`);
      });
    }
    expect(off).toEqual([]);
    // 본문 괄호는 전각으로(단축키 꼬리 「 (H)」는 반각)
    for (const code of ['ja', 'zh-CN']) expect(Object.values(catalogs[code]!).filter((v) => /[\u3041-\u30ff\u4e00-\u9fff][()]/.test(v)), code).toEqual([]);
  });

  it('translate every Korean string literal of the app', () => {
    const missing: string[] = [];
    for (const [text, files] of appLiterals()) {
      const key = normalize(text);
      for (const code of others) if (!catalogs[code]![key]) missing.push(`${code}: ${key} (${files.join(', ')})`);
    }
    expect(missing).toEqual([]);
  });

  it('translate the worker messages an open failure shows (the toast and the CSV converter row)', () => {
    const missing: string[] = [];
    for (const file of WORKER_MESSAGE_FILES)
      for (const text of koreanLiterals(readFileSync(join(root, file), 'utf8'))) {
        const key = normalize(text);
        if (NOT_SHOWN.has(key)) continue;
        for (const code of others) if (!catalogs[code]![key]) missing.push(`${code}: ${key} (${file})`);
      }
    expect(missing).toEqual([]);
  });

  it('shows an open failure wholly in the screen language, keeping the file names in it', async () => {
    const failure = async (bytes: Uint8Array): Promise<ModelError> => {
      try {
        await openIfc(bytes);
      } catch (e) {
        const { code, message } = e as { code: string; message: string };
        return new ModelError(code, message);
      }
      throw new Error('opened');
    };
    const notIfc = await failure(enc('hello world'));
    const noIfc = await failure(zip(['readme.txt', '도면.dwg', 'a.pdf', 'b.pdf', 'c.pdf', 'd.pdf', 'e.pdf', 'f.pdf'].map((name) => ({ name, data: enc('x') }))));
    expect(openErrorText(notIfc)).toMatch(/^파일을 열지 못했습니다: IFC 파일이 아닙니다/);
    setScreenLanguage('en');
    try {
      expect(openErrorText(notIfc)).toBe("Couldn't open the file: This is not an IFC file (the file does not start with ISO-10303-21). Open an .ifc or .ifczip file.");
      expect(openErrorText(noIfc)).toBe("Couldn't open the file: There is no IFC file (.ifc) in the ZIP. Files in it: ⁨readme.txt⁩, ⁨도면.dwg⁩, ⁨a.pdf⁩, ⁨b.pdf⁩, ⁨c.pdf⁩, ⁨d.pdf⁩ and 2 more");
      setScreenLanguage('de');
      expect(openErrorText(notIfc)).not.toMatch(HANGUL);
    } finally {
      setScreenLanguage('ko');
    }
  });

  it('shows a stopped worker in the screen language when opening, editing or saving fails', async () => {
    const worker = new FakeWorker();
    const client = new ModelClient({ createModelWorker: () => worker });
    const { done } = client.open(1, 'a.ifc', new ArrayBuffer(4), { geometry: false });
    await tick();
    worker.crash('Uncaught RangeError: Array buffer allocation failed');
    const stopped = await done.catch((e: unknown) => e);
    expect(openErrorText(stopped)).toBe('파일을 열지 못했습니다: 해석 기능이 멈췄습니다(메모리가 모자랄 수 있습니다).');
    expect(propsErrorText(stopped)).toBe('속성을 불러오지 못했습니다: 해석 기능이 멈췄습니다(메모리가 모자랄 수 있습니다).');
    // 워커 안 오류(엔진 글)는 속성 칸에 내지 않는다
    expect(propsErrorText(new ModelError('internal', "Cannot read properties of undefined (reading 'x')"))).toBe('속성을 불러오지 못했습니다.');
    setScreenLanguage('en');
    try {
      expect(openErrorText(stopped)).toBe("Couldn't open the file: The file reader stopped (memory may have run short).");
      expect(saveErrorText(stopped)).toBe("Couldn't save: The file reader stopped (memory may have run short).");
      expect(propsErrorText(stopped)).toBe("Couldn't load the properties: The file reader stopped (memory may have run short).");
      for (const code of ['ja', 'zh-CN', 'de']) {
        setScreenLanguage(code);
        for (const text of [openErrorText(stopped), editErrorText(stopped), saveErrorText(stopped), propsErrorText(stopped)]) expect(text, `${code}: ${text}`).not.toMatch(HANGUL);
      }
    } finally {
      setScreenLanguage('ko');
    }
  });

  it('translate the worker messages an edit or a save shows (the toasts, the save report and the undo button)', () => {
    const dir = join(root, WRITE_MESSAGE_DIR);
    const missing: string[] = [];
    let count = 0;
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts')))
      for (const text of koreanLiterals(readFileSync(join(dir, file), 'utf8'))) {
        count++;
        const key = normalize(text);
        for (const code of others) if (!catalogs[code]![key]) missing.push(`${code}: ${key} (${WRITE_MESSAGE_DIR}/${file})`);
      }
    expect(count).toBeGreaterThan(80);
    expect(missing).toEqual([]);
  });

  it('shows an edit or save failure wholly in the screen language, keeping entered values in it', () => {
    const { w } = open('wall-ifc4.ifc');
    const failure = (cmd: EditCommand): ModelError => {
      try {
        w.apply(cmd);
      } catch (e) {
        const { code, message } = e as { code: string; message: string };
        return new ModelError(code, message);
      }
      throw new Error('applied');
    };
    const noEntity = failure({ c: 'setAttr', targets: [999], attr: 'Name', value: 'x' });
    // 넣은 값이 사전 낱말(「형식」 → Type)이어도 옮기지 않는다
    const notNumber = failure({ c: 'setProp', targets: [10], pset: 'Pset_Custom', prop: 'Width', value: { type: 'IFCLENGTHMEASURE', value: '형식' }, scope: 'occurrence' });
    const set = w.apply({ c: 'setProp', targets: [10], pset: '형식', prop: '분류', value: { type: 'IFCLABEL', value: 'v' }, scope: 'occurrence' });
    const tooLarge = new ModelError('zip.too_large', 'ZIP64 없이 4 GB를 넘는 .ifczip은 만들 수 없습니다');
    expect(editErrorText(noEntity)).toBe('고치지 못했습니다: #999 개체가 없습니다');
    expect(editErrorText(new Error('x'))).toBe('고치지 못했습니다.');
    setScreenLanguage('en');
    try {
      expect(editErrorText(noEntity)).toBe("Couldn't apply the change: Entity #999 does not exist");
      // 자리로 시작하는 까닭 틀(「{0}에 넣을 수 없는 수입니다: {1}」)이 앞 글까지 삼키지 않는다
      expect(editErrorText(notNumber)).toBe("Couldn't apply the change: This number can't be used for IFCLENGTHMEASURE: ⁨형식⁩");
      expect(saveErrorText(tooLarge)).toBe("Couldn't save: An .ifczip larger than 4 GB can't be created without ZIP64");
      // 되돌리기 단추 설명(app.ts updateEditButtons와 같은 꼴) — 속성 세트·속성 이름은 그대로
      expect(uiText(`되돌리기: ${uiText(set.undo!)}`)).toBe('Undo: Set property: ⁨형식.분류⁩');
      for (const code of ['ja', 'zh-CN', 'de']) {
        setScreenLanguage(code);
        for (const text of [editErrorText(noEntity), editErrorText(notNumber), saveErrorText(tooLarge), uiText(`되돌리기: ${uiText(set.undo!)}`)])
          expect(text.replace(/⁨[^⁩]*⁩/g, ''), `${code}: ${text}`).not.toMatch(HANGUL);
      }
    } finally {
      setScreenLanguage('ko');
    }
  });

  it('tells in the screen language how many elements an edit left out, with the count of each reason (36차)', () => {
    const s = { elements: [1, 2, 3, 4], skipped: [{ code: 'prop.kind', ids: [2, 3] }, { code: 'prop.choice', ids: [4] }] };
    expect(skippedText(s)).toBe('고른 4개 가운데 3개는 고치지 않았습니다: 값의 종류가 다른 속성입니다(값 하나·열거·목록·범위 등) (2) · 고른 값이 그 속성의 고를 값 목록에 없습니다 (1)');
    const codes = ['prop.kind', 'prop.choice', 'attr.missing', 'attr.required'];
    try {
      for (const code of ['en', 'ja', 'zh-CN', 'de']) {
        setScreenLanguage(code);
        for (const c of codes) expect(skippedText({ elements: [1, 2], skipped: [{ code: c, ids: [2] }] }), `${code} ${c}`).not.toMatch(HANGUL);
        expect(skippedText(s), code).not.toMatch(HANGUL);
      }
    } finally {
      setScreenLanguage('ko');
    }
  });

  it('shows the save report problems in the screen language', () => {
    const report = {
      bytes: 10,
      created: 0,
      modified: 1,
      deleted: 0,
      problems: [
        { code: 'guid.duplicate', id: 12, message: '#12의 GlobalId 2O2Fr$t4X7Zf8NOew3FLOH가 겹칩니다' },
        { code: 'parse.failed', message: '저장한 파일을 다시 읽지 못했습니다: IFC 파일이 아닙니다(파일 첫머리에 ISO-10303-21 표시가 없습니다). .ifc 또는 .ifczip 파일을 여십시오.' },
      ],
      ms: 3,
    };
    setScreenLanguage('en');
    try {
      saveReportDialog('house.ifc', report, { via: 'handle', name: 'house.ifc' });
      const items = [...document.querySelectorAll('ul.problems li')].map((li) => li.textContent);
      expect(items).toEqual([
        '#12 The GlobalId 2O2Fr$t4X7Zf8NOew3FLOH of #12 is a duplicate',
        "Couldn't read the saved file back: This is not an IFC file (the file does not start with ISO-10303-21). Open an .ifc or .ifczip file.",
      ]);
    } finally {
      setScreenLanguage('ko');
      document.querySelectorAll('dialog').forEach((d) => d.remove());
    }
  });

  it('translate the site metadata, the app manifest and the static intro', () => {
    const strings = [
      ...jsonStrings(JSON.parse(readFileSync(join(root, 'site/metadata.json'), 'utf8'))),
      ...jsonStrings(JSON.parse(readFileSync(join(root, 'public/manifest.webmanifest'), 'utf8'))),
      ...htmlStrings(),
    ];
    const missing: string[] = [];
    for (const s of strings) for (const code of others) if (HANGUL.test(translate(s, code))) missing.push(`${code}: ${s}`);
    expect(missing).toEqual([]);
  });

  it('fills templates with document values verbatim', () => {
    expect(translate('요소 1,234개', 'en')).toContain('1,234');
    // 따옴표는 틀의 것(독일어 „…“), 끼운 파일 이름은 그대로
    expect(translate('"타워.ifc" 사본을 찾지 못했습니다. 파일을 다시 골라 여세요.', 'de')).toContain('„타워.ifc“');
    expect(translate('형상 3개 · 실패 1개', 'ja')).not.toMatch(HANGUL);
  });

  it('builds language URLs under /opencad-ifc/', () => {
    const url = new URL(languageUrl('https://gyutae-kim.github.io/opencad-ifc/?open=a.ifc#x', 'ja'));
    expect(url.pathname).toBe('/opencad-ifc/ja/');
    expect(url.searchParams.get('open')).toBe('a.ifc');
    expect(url.hash).toBe('#x');
  });
});
