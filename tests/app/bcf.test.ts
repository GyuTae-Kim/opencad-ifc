// @vitest-environment jsdom
/** BCF 이슈 파일(38차 — bcf.ts·bcfview.ts, 39차 — 고치기·거르기·걸린 이슈·CSV와 issuelist.ts). 파일은 명세(BCF-XML 2.1·3.0 문서와 XSD)를 보고 손으로 적었고, 카메라는 뷰어 코어의 화면 셈(camera.ts)으로 견준다 */
import { readFileSync } from 'node:fs';
import { cameraBasis, cameraEye, computeFrame, projectToScreen, type CameraState } from 'opencad-viewer3d/camera';
import type { Viewer3d } from 'opencad-viewer3d';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import { IfcApp, readBytes } from '../../src/app/app';
import { BcfFile, fromViewer, toViewer, type BcfCamera, type BcfView, type V3 } from '../../src/app/bcf';
import { dueDate } from '../../src/app/bcfview';
import { boxFrom } from '../../src/app/sectionturn';
import { ModelClient } from '../../src/app/client';
import { arrange, dayOf, issueCsv, noFilter, overdue } from '../../src/app/issuelist';
import { buildZip } from '../../src/convert/zip';
import { until } from './fakes';
import { LocalWorker } from './localworker';

const T = '11111111-2222-4333-8444-555555555555';
const V1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);
const zip = async (files: Record<string, string | Uint8Array>): Promise<Uint8Array> => new Uint8Array(await readBytes(await buildZip(Object.entries(files).map(([name, d]) => ({ name, data: typeof d === 'string' ? utf8(d) : d })))));
const bytesOf = async (f: BcfFile): Promise<Uint8Array> => new Uint8Array(await readBytes(await f.blob()));
const xyz = (tag: string, [x, y, z]: number[]): string => `<${tag}><X>${x}</X><Y>${y}</Y><Z>${z}</Z></${tag}>`;
const G = (n: number): string => String(n).padStart(22, '0');

const VIEW21 = `<?xml version="1.0"?><VisualizationInfo Guid="${V1}"><Components><ViewSetupHints SpacesVisible="true" OpeningsVisible="false"/><Selection><Component IfcGuid="${G(1)}"/><Component AuthoringToolId="77"/></Selection><Visibility DefaultVisibility="true"><Exceptions><Component IfcGuid="${G(2)}"/></Exceptions></Visibility><Coloring><Color Color="FF8000"><Component IfcGuid="${G(3)}"/></Color><Color Color="80FF0000"><Component IfcGuid="${G(4)}"/></Color></Coloring></Components><PerspectiveCamera>${xyz('CameraViewPoint', [1, 2, 3])}${xyz('CameraDirection', [0, 1, 0])}${xyz('CameraUpVector', [0, 0, 1])}<FieldOfView>60</FieldOfView></PerspectiveCamera><Lines><Line>${xyz('StartPoint', [0, 0, 0])}${xyz('EndPoint', [1, 0, 0])}</Line></Lines><ClippingPlanes><ClippingPlane>${xyz('Location', [0, 0, 4])}${xyz('Direction', [0, 0, 2])}</ClippingPlane></ClippingPlanes><Bitmap><Bitmap>PNG</Bitmap><Reference>b.png</Reference></Bitmap></VisualizationInfo>`;
const MARKUP21 = `<?xml version="1.0" encoding="utf-8"?>
<Markup xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Header><File IfcProject="${G(9)}" isExternal="true"><Filename>a.ifc</Filename></File></Header>
  <!-- 남겨 둘 말 -->
  <Topic Guid="${T}" TopicType="Clash" TopicStatus="Open"><ReferenceLink>https://example.com/1</ReferenceLink><Title>보와 벽 &amp; 덕트</Title><Priority>High</Priority><Index>2</Index><Labels>구조</Labels><Labels>설비</Labels><CreationDate>2026-03-04T05:06:07Z</CreationDate><CreationAuthor>kim@example.com</CreationAuthor><DueDate>2026-04-01T00:00:00Z</DueDate><AssignedTo>lee@example.com</AssignedTo><Description>두 줄
설명</Description><VendorThing level="3">x</VendorThing></Topic>
  <Comment Guid="c1"><Date>2026-03-05T00:00:00Z</Date><Author>lee@example.com</Author><Comment>확인함</Comment><Viewpoint Guid="${V1}"/></Comment>
  <Viewpoints Guid="${V1}"><Viewpoint>viewpoint.bcfv</Viewpoint><Snapshot>snapshot.png</Snapshot></Viewpoints>
</Markup>`;
const V21 = '<?xml version="1.0"?><Version VersionId="2.1"><DetailedVersion>2.1</DetailedVersion></Version>';
const FILE21 = (): Record<string, string | Uint8Array> => ({
  'bcf.version': V21,
  [`${T}/markup.bcf`]: MARKUP21,
  [`${T}/viewpoint.bcfv`]: VIEW21,
  [`${T}/snapshot.png`]: Uint8Array.of(137, 80, 78, 71),
  [`${T}/vendor.bin`]: Uint8Array.of(0, 1, 2, 255),
  'project.bcfp': '<ProjectExtension><Project ProjectId="p"/><ExtensionSchema>extensions.xsd</ExtensionSchema></ProjectExtension>',
});
const MARKUP30 = `<Markup><Topic Guid="${T}" TopicType="Issue" TopicStatus="Done"><ReferenceLinks><ReferenceLink>a</ReferenceLink><ReferenceLink>b</ReferenceLink></ReferenceLinks><Title>문 폭</Title><Labels><Label>문</Label><Label>폭</Label></Labels><CreationDate>2026-03-04T05:06:07</CreationDate><CreationAuthor>kim</CreationAuthor><DocumentReferences><DocumentReference Guid="d"><DocumentGuid>x</DocumentGuid></DocumentReference></DocumentReferences><Viewpoints><ViewPoint Guid="${V1}"><Viewpoint>a.bcfv</Viewpoint></ViewPoint></Viewpoints></Topic></Markup>`;
const VIEW30 = `<VisualizationInfo Guid="${V1}"><Components><Visibility DefaultVisibility="false"><ViewSetupHints SpacesVisible="true"/><Exceptions><Component IfcGuid="${G(2)}"/></Exceptions></Visibility><Coloring><Color Color="00FF00"><Components><Component IfcGuid="${G(3)}"/></Components></Color></Coloring></Components><OrthogonalCamera>${xyz('CameraViewPoint', [1, 2, 30])}${xyz('CameraDirection', [0, 0, -1])}${xyz('CameraUpVector', [0, 1, 0])}<ViewToWorldScale>12</ViewToWorldScale><AspectRatio>1.5</AspectRatio></OrthogonalCamera></VisualizationInfo>`;
const FILE30 = (): Record<string, string> => ({
  'bcf.version': '<Version VersionId="3.0"/>',
  'extensions.xml': '<Extensions><TopicTypes><TopicType>Issue</TopicType></TopicTypes><TopicStatuses><TopicStatus>Open</TopicStatus><TopicStatus>Done</TopicStatus></TopicStatuses><SnippetTypes/></Extensions>',
  [`${T}/markup.bcf`]: MARKUP30,
  [`${T}/a.bcfv`]: VIEW30,
});

describe('BCF files', () => {
  it('reads the topic, comments and viewpoint of a 2.1 file', async () => {
    const f = await BcfFile.open(await zip(FILE21()));
    expect([f.version, f.writable, f.broken, f.topics.length]).toEqual(['2.1', true, 0, 1]);
    const t = f.topics[0]!;
    expect(t).toMatchObject({ guid: T, title: '보와 벽 & 덕트', type: 'Clash', status: 'Open', priority: 'High', labels: ['구조', '설비'], assignedTo: 'lee@example.com', due: '2026-04-01T00:00:00Z', description: '두 줄\n설명', author: 'kim@example.com', others: 1 });
    expect(t.comments).toEqual([{ guid: 'c1', date: '2026-03-05T00:00:00Z', author: 'lee@example.com', text: '확인함', view: V1 }]);
    expect(t.shots).toEqual([{ guid: V1, file: 'viewpoint.bcfv', snapshot: 'snapshot.png' }]);
    expect([...f.data(t, 'snapshot.png')!]).toEqual([137, 80, 78, 71]);
    // 화면비가 없는 판은 1, 알파가 앞에 붙은 색, IfcGuid가 없는 요소는 뺀다. 그리지 않는 선·그림은 수로
    expect(f.view(t, t.shots[0]!)).toEqual({
      camera: { ortho: false, eye: [1, 2, 3], dir: [0, 1, 0], up: [0, 0, 1], size: 60, aspect: 1 },
      planes: [{ at: [0, 0, 4], dir: [0, 0, 2] }],
      selected: [G(1)],
      visibility: { all: true, spaces: true, openings: false, except: [G(2)] },
      colors: [{ color: [1, 128 / 255, 0, 1], guids: [G(3)] }, { color: [1, 0, 0, 128 / 255], guids: [G(4)] }],
      drawings: 2,
    });
  });

  it('reads a 3.0 file, whose comments, viewpoints and hints sit elsewhere', async () => {
    const f = await BcfFile.open(await zip(FILE30()));
    const t = f.topics[0]!;
    expect([f.version, t.title, t.labels, t.others, t.shots]).toEqual(['3.0', '문 폭', ['문', '폭'], 3, [{ guid: V1, file: 'a.bcfv', snapshot: '' }]]);
    expect(f.view(t, t.shots[0]!)).toMatchObject({ camera: { ortho: true, size: 12, aspect: 1.5 }, visibility: { all: false, spaces: true, openings: false, except: [G(2)] }, colors: [{ color: [0, 1, 0, 1], guids: [G(3)] }], planes: [], drawings: 0 });
    expect([f.options('TopicStatuses'), f.options('TopicTypes')]).toEqual([['Open', 'Done'], ['Issue']]);
  });

  it('takes other folder marks and letter cases, a UTF-16 markup and unlisted viewpoint files, orders by Index, and keeps what it cannot read', async () => {
    const utf16 = (s: string): Uint8Array => Uint8Array.from([0xff, 0xfe, ...[...s].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]);
    const topic = (title: string, more = ''): string => `<Markup><Topic Guid="x"><Title>${title}</Title>${more}<CreationDate>2026-01-0${title.length}T00:00:00Z</CreationDate><CreationAuthor>a</CreationAuthor></Topic></Markup>`;
    const f = await BcfFile.open(await zip({ 'BCF.Version': V21, 'b\\Markup.bcf': utf16(topic('둘둘')), 'b\\viewpoint.bcfv': VIEW21, 'a/markup.bcf': topic('셋셋셋'), 'c/markup.bcf': topic('하나', '<Index>0</Index>'), 'd/markup.bcf': '<Markup><Topic>', 'e/': '' }));
    expect(f.topics.map((t) => t.title)).toEqual(['하나', '둘둘', '셋셋셋']);
    expect([f.broken, f.view(f.topics[1]!, f.topics[1]!.shots[0]!)?.planes.length]).toEqual([1, 1]);
    f.addComment(f.topics[0]!, 'me', '말', null);
    const again = await BcfFile.open(await bytesOf(f));
    expect([again.broken, again.topics.map((t) => t.comments.length)]).toEqual([1, [1, 0, 0]]);
  });

  it('refuses a file that is not BCF and does not write into a version it does not know', async () => {
    await expect(BcfFile.open(utf8('not a zip'))).rejects.toThrow();
    await expect(BcfFile.open(await zip({ 'a.txt': 'x' }))).rejects.toThrow();
    const old = await BcfFile.open(await zip({ ...FILE21(), 'bcf.version': '<Version VersionId="1.0"/>' }));
    expect([old.topics.length, old.writable]).toEqual([1, false]);
  });

  const VIEW: BcfView = {
    camera: { ortho: false, eye: [1, 2, 3], dir: [0, 1, 0], up: [0, 0, 1], size: 40, aspect: 1.5 },
    planes: [{ at: [0, 0, 4], dir: [0, 0, 1] }],
    selected: [G(1)],
    visibility: { all: true, spaces: false, openings: false, except: [G(2)] },
    colors: [{ color: [1, 0.5, 0, 1], guids: [G(3)] }],
    drawings: 0,
  };
  const names = (e: Element): string[] => [...e.children].map((c) => c.localName);
  const xml = (s: Uint8Array): Element => new DOMParser().parseFromString(new TextDecoder().decode(s), 'application/xml').documentElement;

  it('adds a comment to a 2.1 file and leaves everything else as it was', async () => {
    const f = await BcfFile.open(await zip(FILE21()));
    const t = f.topics[0]!;
    f.addComment(t, '나', 'a < b & c\u0001', { view: VIEW, image: Uint8Array.of(1, 2) });
    const g = await BcfFile.open(await bytesOf(f));
    const u = g.topics[0]!;
    expect(u.comments.map((c) => [c.author, c.text])).toEqual([['lee@example.com', '확인함'], ['나', 'a < b & c']]);
    // 시점은 새로 만들어 댓글이 가리키고, 이미 있던 시점 파일·모르는 파일은 바이트 그대로
    expect([u.shots.length, u.comments[1]!.view, u.shots[1]!.file]).toEqual([2, u.shots[1]!.guid, `viewpoint_${u.shots[1]!.guid}.bcfv`]);
    const same = (name: string): string => new TextDecoder('latin1').decode(g.data({ ...u, folder: '' }, name)!);
    for (const [name, was] of Object.entries(FILE21())) if (!name.endsWith('markup.bcf')) expect([name, same(name)]).toEqual([name, new TextDecoder('latin1').decode(typeof was === 'string' ? utf8(was) : was)]);
    const text = new TextDecoder().decode(g.data(u, 'markup.bcf')!);
    for (const kept of ['<!-- 남겨 둘 말 -->', '<VendorThing level="3">x</VendorThing>', `<File IfcProject="${G(9)}" isExternal="true">`, '<ReferenceLink>https://example.com/1</ReferenceLink>']) expect(text).toContain(kept);
    // 스키마 차례: Header, Topic, Comment…, Viewpoints…
    expect(names(xml(g.data(u, 'markup.bcf')!))).toEqual(['Header', 'Topic', 'Comment', 'Comment', 'Viewpoints', 'Viewpoints']);
  });

  it('makes a new 2.1 file with the elements in schema order and the field of view inside its limits', async () => {
    const f = BcfFile.create('2.1');
    f.addTopic({ title: '제목', type: 'Clash', status: '', assignedTo: 'b', due: '2026-12-31T00:00:00+09:00', description: '글', author: 'a' }, { view: VIEW, image: Uint8Array.of(9) }, { name: 'm.ifc', project: G(9) });
    const g = await BcfFile.open(await bytesOf(f));
    const t = g.topics[0]!;
    expect(t.folder).toBe(`${t.guid}/`);
    expect(t.guid).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    const root = xml(g.data(t, 'markup.bcf')!);
    expect(names(root)).toEqual(['Header', 'Topic', 'Viewpoints']);
    expect(names(root.children[1]!)).toEqual(['Title', 'CreationDate', 'CreationAuthor', 'DueDate', 'AssignedTo', 'Description']);
    expect([root.children[1]!.getAttribute('TopicType'), root.children[1]!.hasAttribute('TopicStatus'), root.querySelector('File')!.getAttribute('IfcProject')]).toEqual(['Clash', false, G(9)]);
    // 2.1이 정한 이름
    expect(t.shots).toEqual([{ guid: t.shots[0]!.guid, file: 'viewpoint.bcfv', snapshot: 'snapshot.png' }]);
    const v = xml(g.data(t, 'viewpoint.bcfv')!);
    expect([names(v), names(v.children[0]!)]).toEqual([['Components', 'PerspectiveCamera', 'ClippingPlanes'], ['ViewSetupHints', 'Selection', 'Visibility', 'Coloring']]);
    expect(names(v.querySelector('Color')!)).toEqual(['Component']);
    // 세로 40도·화면비 1.5의 가로 시야각: 2·atan(1.5·tan 20°) = 57.27°
    expect(Number(v.querySelector('FieldOfView')!.textContent)).toBeCloseTo(57.27, 1);
    const wide = (size: number, aspect: number): Promise<number> => {
      const n = BcfFile.create('2.1');
      const topic = n.addTopic({ title: 't', type: '', status: '', assignedTo: '', due: '', description: '', author: 'a' }, { view: { ...VIEW, camera: { ...VIEW.camera!, size, aspect } }, image: null }, { name: '', project: '' });
      return Promise.resolve(n.view(topic, topic.shots[0]!)!.camera!.size);
    };
    expect([await wide(40, 0.5), await wide(40, 3)]).toEqual([45, 60]);
  });

  it('makes a new 3.0 file with the required type, status, aspect ratio and extensions, and adds a new value to the list of an opened one', async () => {
    const make = (f: BcfFile, status: string) => f.addTopic({ title: '제목', type: '', status, assignedTo: 'b', due: '', description: '', author: 'a' }, { view: VIEW, image: null }, { name: 'm.ifc', project: '' });
    const f = BcfFile.create('3.0');
    f.addComment(make(f, ''), 'a', '글', null);
    const g = await BcfFile.open(await bytesOf(f));
    const t = g.topics[0]!;
    const root = xml(g.data(t, 'markup.bcf')!);
    expect([names(root), names(root.children[0]!), names(root.children[1]!)]).toEqual([['Header', 'Topic'], ['Files'], ['Title', 'CreationDate', 'CreationAuthor', 'AssignedTo', 'Comments', 'Viewpoints']]);
    expect([t.type, t.status, t.comments.length]).toEqual(['Issue', 'Open', 1]);
    expect([g.options('TopicTypes'), g.options('TopicStatuses'), g.options('Users')]).toEqual([['Issue'], ['Open'], ['b']]);
    const v = xml(g.data(t, 'viewpoint.bcfv')!);
    expect([names(v.children[0]!), names(v.querySelector('Visibility')!), names(v.querySelector('Color')!)]).toEqual([['Selection', 'Visibility', 'Coloring'], ['ViewSetupHints', 'Exceptions'], ['Components']]);
    expect(g.view(t, t.shots[0]!)).toEqual({ ...VIEW, colors: [{ color: [1, 128 / 255, 0, 1], guids: [G(3)] }] });
    const old = await BcfFile.open(await zip(FILE30()));
    make(old, 'Waiting');
    const ext = xml((await BcfFile.open(await bytesOf(old))).data({ ...t, folder: '' }, 'extensions.xml')!);
    expect([names(ext), [...ext.querySelectorAll('TopicStatus')].map((e) => e.textContent)]).toEqual([['TopicTypes', 'TopicStatuses', 'Users', 'SnippetTypes'], ['Open', 'Done', 'Waiting']]);
  });
});

describe('BCF editing', () => {
  const text = (f: BcfFile, name = 'markup.bcf'): string => new TextDecoder().decode(f.data(f.topics[0]!, name)!);
  const topicOf = (f: BcfFile): Element => new DOMParser().parseFromString(text(f), 'application/xml').querySelector('Topic')!;
  const names = (e: Element): string[] => [...e.children].map((c) => c.localName);

  it('changes only the asked fields of a 2.1 topic, writes who and when in schema order, and keeps what it does not know', async () => {
    const f = await BcfFile.open(await zip(FILE21()));
    const t = f.topics[0]!;
    expect([t.modified, t.modifiedBy]).toEqual(['', '']);
    expect(f.edit(t, { status: 'Closed', title: 'a < b & c', description: '', due: '2026-05-01T00:00:00+09:00', priority: 'High' }, '박')).toBe(true);
    const g = await BcfFile.open(await bytesOf(f));
    expect(g.topics[0]).toMatchObject({ title: 'a < b & c', status: 'Closed', type: 'Clash', priority: 'High', due: '2026-05-01T00:00:00+09:00', description: '', assignedTo: 'lee@example.com', author: 'kim@example.com', created: '2026-03-04T05:06:07Z', modifiedBy: '박' });
    expect(Math.abs(new Date(g.topics[0]!.modified).getTime() - Date.now())).toBeLessThan(60_000);
    // 고친 이슈는 화면이 쥔 것도 같다(다시 열지 않아도 목록이 맞는다)
    expect(t).toEqual(g.topics[0]);
    expect(names(topicOf(g))).toEqual(['ReferenceLink', 'Title', 'Priority', 'Index', 'Labels', 'Labels', 'CreationDate', 'CreationAuthor', 'ModifiedDate', 'ModifiedAuthor', 'DueDate', 'AssignedTo', 'VendorThing']);
    for (const kept of ['<!-- 남겨 둘 말 -->', '<VendorThing level="3">x</VendorThing>', '<ReferenceLink>https://example.com/1</ReferenceLink>', `<File IfcProject="${G(9)}" isExternal="true">`]) expect(text(g)).toContain(kept);
    for (const [name, was] of Object.entries(FILE21())) if (!name.endsWith('markup.bcf')) expect([name, [...g.data({ ...t, folder: '' }, name)!]]).toEqual([name, [...(typeof was === 'string' ? utf8(was) : was)]]);
    // 다시 고치면 고친 날짜·사람은 하나뿐이고, 2.1은 상태·종류를 비울 수 있다
    f.edit(t, { status: '', type: '' }, '최');
    expect([names(topicOf(f)).filter((n) => n.startsWith('Modified')), t.modifiedBy, topicOf(f).hasAttribute('TopicStatus'), topicOf(f).hasAttribute('TopicType')]).toEqual([['ModifiedDate', 'ModifiedAuthor'], '최', false, false]);
  });

  it('leaves the file byte for byte when nothing changes', async () => {
    const f = await BcfFile.open(await zip(FILE21()));
    const t = f.topics[0]!;
    expect(f.edit(t, { title: t.title, status: t.status, priority: t.priority, assignedTo: t.assignedTo, due: t.due, description: t.description, type: t.type }, '박')).toBe(false);
    for (const [name, was] of Object.entries(FILE21())) expect([name, [...f.data({ ...t, folder: '' }, name)!]]).toEqual([name, [...(typeof was === 'string' ? utf8(was) : was)]]);
  });

  it('keeps the attributes of an edited element and adds new values to the 3.0 lists only', async () => {
    const lists = '<Extensions><TopicTypes><TopicType>Issue</TopicType></TopicTypes><TopicStatuses><TopicStatus>Open</TopicStatus><TopicStatus>Done</TopicStatus></TopicStatuses><Priorities><Priority>High</Priority></Priorities><Users/><SnippetTypes/></Extensions>';
    const f = await BcfFile.open(await zip({ ...FILE30(), 'extensions.xml': lists, [`${T}/markup.bcf`]: MARKUP30.replace('<Title>', '<Title lang="ko">') }));
    const t = f.topics[0]!;
    const ext = (): string => new TextDecoder().decode(f.data({ ...t, folder: '' }, 'extensions.xml')!);
    // 목록에 있는 값이면 목록 파일은 바이트 그대로
    f.edit(t, { status: 'Open', priority: 'High', title: '새 제목' }, 'kim');
    expect([ext(), topicOf(f).querySelector('Title')!.outerHTML]).toEqual([lists, '<Title lang="ko">새 제목</Title>']);
    f.edit(t, { priority: 'P1', assignedTo: 'lee' }, 'kim');
    const e = new DOMParser().parseFromString(ext(), 'application/xml');
    expect([[...e.querySelectorAll('Priority')].map((x) => x.textContent), [...e.querySelectorAll('User')].map((x) => x.textContent), names(e.documentElement)]).toEqual([['High', 'P1'], ['lee'], ['TopicTypes', 'TopicStatuses', 'Priorities', 'Users', 'SnippetTypes']]);
    expect(f.options('Priorities')).toEqual(['High', 'P1']);
    expect(names(topicOf(f)).slice(0, 9)).toEqual(['ReferenceLinks', 'Title', 'Priority', 'Labels', 'CreationDate', 'CreationAuthor', 'ModifiedDate', 'ModifiedAuthor', 'AssignedTo']);
  });

  it('finds the issues whose viewpoints select or colour an element, also in viewpoints added later', async () => {
    const f = await BcfFile.open(await zip(FILE21()));
    expect(f.linked(G(1))).toBeNull();
    await f.readLinks();
    // 1은 골랐고 3·4는 색칠했다. 2는 보이기 예외(숨긴 것)라 걸린 것이 아니다
    expect([1, 2, 3, 4, 5].map((n) => f.linked(G(n))!.length)).toEqual([1, 0, 1, 1, 0]);
    f.addComment(f.topics[0]!, '나', '말', { view: { camera: null, planes: [], selected: [G(5)], visibility: null, colors: [], drawings: 0 }, image: null });
    expect(f.linked(G(5))).toEqual([f.topics[0]]);
  });

  it('sorts, filters and searches the list and tells which issues are late', async () => {
    const f = BcfFile.create('2.1');
    const add = (title: string, o: Partial<Parameters<BcfFile['addTopic']>[0]> = {}) => f.addTopic({ title, type: '', status: 'Open', assignedTo: '', due: '', description: '', author: 'a', ...o }, null, { name: '', project: '' });
    const made = [add('하나', { priority: 'low', due: '2026-06-02T00:00:00' }), add('둘', { priority: 'P2', assignedTo: '김', description: 'Duct 벽' }), add('셋', { priority: 'Critical', due: '2026-06-01T23:00:00', status: 'Closed' }), add('넷'), add('다섯', { priority: '높음', due: '언젠가' }), add('여섯', { priority: 'P10', status: '' })];
    made.forEach((t, i) => (t.created = i === 3 ? '' : `2026-01-0${i + 1}T00:00:00Z`));
    f.addComment(made[3]!, '이', '덕트가 벽을 지남', null);
    const names = (o: Partial<ReturnType<typeof noFilter>>): string[] => arrange(f.topics, '2.1', { ...noFilter(), ...o }).map((t) => t.title);
    expect(names({})).toEqual(['하나', '둘', '셋', '넷', '다섯', '여섯']);
    expect(names({ sort: 'priority' })).toEqual(['셋', '다섯', '하나', '둘', '여섯', '넷']);
    expect(names({ sort: 'due' })).toEqual(['셋', '하나', '둘', '넷', '다섯', '여섯']);
    expect(names({ sort: 'created' })).toEqual(['여섯', '다섯', '셋', '둘', '하나', '넷']);
    expect([names({ status: '' }), names({ status: 'Closed' }), names({ who: '김' }), names({ who: '' }).length]).toEqual([['여섯'], ['셋'], ['둘'], 5]);
    // 낱말이 모두 든 이슈. 대소문자와 자모 조합은 가리지 않는다
    expect([names({ text: ' DUCT ' }), names({ text: '벽'.normalize('NFD') }), names({ text: '벽 덕트' }), names({ text: '벽', status: 'Closed' })]).toEqual([['둘'], ['둘', '넷'], ['넷'], []]);
    // 기한 날은 아직 지나지 않았다. 닫은 것·읽지 못하는 날짜는 알리지 않는다
    const at = (d: string): boolean[] => made.map((t) => overdue(t, '2.1', new Date(d)));
    expect(at('2026-06-02T23:59:59')).toEqual([false, false, false, false, false, false]);
    expect(at('2026-06-03T00:00:00')).toEqual([true, false, false, false, false, false]);
  });

  it('reads 3.0 dates without a zone as UTC and writes the list as CSV that a spreadsheet does not run', async () => {
    expect(dayOf('2026-06-01T12:00:00', '3.0')).toBe(dayOf('2026-06-01T12:00:00Z', '2.1'));
    expect([dayOf('', '3.0'), dayOf('언젠가', '3.0')]).toEqual(['', '']);
    const f = BcfFile.create('2.1');
    f.addTopic({ title: '=1+1', type: 'Clash', status: 'Open', priority: 'High', assignedTo: '김, 이', due: '2026-06-01T00:00:00', description: '두 줄\n설명', author: '나' }, null, { name: '', project: '' });
    f.topics[0]!.created = '2026-05-01T09:05:00';
    const g = f.topics[0]!.guid;
    expect(issueCsv(f.topics, '2.1', (ko) => ko, new Date('2026-07-01T00:00:00'))).toBe(`제목,상태,종류,우선순위,단계,담당,기한,기한 지남,이름표,만든 사람,만든 날짜,고친 사람,고친 날짜,설명,댓글 수,GUID\r\n'=1+1,Open,Clash,High,,"김, 이",2026-06-01,기한 지남,,나,2026-05-01 09:05,,,"두 줄\n설명",0,${g}\r\n`);
  });
});

describe('BCF cameras', () => {
  const SHIFT: V3 = [1000, 2000, 0];
  /** 뷰어 화면(w × h)에서 모형 좌표 p가 놓이는 자리 */
  const seen = (c: CameraState, p: number[], w: number, h: number): number[] => projectToScreen(computeFrame(c, w, h, { center: [0, 0, 0], radius: 50 }), p.map((x, i) => x - SHIFT[i]!))!.slice(0, 2).map((x) => Math.round(x * 100) / 100 + 0);
  const cam = (o: Partial<BcfCamera>): BcfCamera => ({ ortho: false, eye: [1000, 1990, 5], dir: [0, 1, 0], up: [0, 0, 1], size: 60, aspect: 1, ...o });

  it('puts the eye in scene metres and shows the written height: 10 m away, 60° covers ±5.7735 m', () => {
    const c = toViewer(cam({}), SHIFT, 2, [-1, -1, 4, 1, 1, 6]);
    expect([cameraEye(c).map((x) => Math.round(x * 1e6) / 1e6), c.distance, c.target]).toEqual([[0, -10, 5], 10, [0, 0, 5]]);
    // 800 × 400 화면: 위 끝과 가운데, 오른쪽(+x)
    expect([seen(c, [1000, 2000, 5 + 5.773503], 800, 400), seen(c, [1000, 2000, 5], 800, 400), seen(c, [1005.773503, 2000, 5], 800, 400)]).toEqual([[400, 0], [400, 200], [600, 200]]);
  });

  it('widens the view on a screen narrower than the written aspect ratio, so that all of it stays in', () => {
    // 화면비 1.5로 적힌 것을 400 × 800에서: 적힌 화면의 가로 ±8.66 m가 화면 양 끝
    const c = toViewer(cam({ aspect: 1.5 }), SHIFT, 0.5, null);
    expect(seen(c, [1000 + 8.660254, 2000, 5], 400, 800)).toEqual([400, 400]);
    const o = toViewer(cam({ ortho: true, size: 12, aspect: 1.5 }), SHIFT, 0.5, null);
    expect(seen(o, [1009, 2000, 5], 400, 800)).toEqual([400, 400]);
    // 넓은 화면에서는 적힌 세로 그대로
    expect(seen(toViewer(cam({ ortho: true, size: 12, aspect: 1.5 }), SHIFT, 2, null), [1000, 2000, 11], 800, 400)).toEqual([400, 0]);
  });

  it('keeps straight-down and straight-up views turned the way their up vector says', () => {
    const down = toViewer(cam({ ortho: true, eye: [1000, 2000, 30], dir: [0, 0, -1], up: [1, 0, 0], size: 10 }), SHIFT, 1, null);
    // 위쪽이 +x: +x 5 m가 화면 위, +y는 왼쪽
    expect([seen(down, [1005, 2000, 0], 400, 400), seen(down, [1000, 2005, 0], 400, 400)]).toEqual([[200, 0], [0, 200]]);
    const up = toViewer(cam({ ortho: true, eye: [1000, 2000, -30], dir: [0, 0, 1], up: [0, 1, 0], size: 10 }), SHIFT, 1, null);
    expect([seen(up, [1000, 2005, 0], 400, 400), seen(up, [1005, 2000, 0], 400, 400)]).toEqual([[200, 0], [0, 200]]);
  });

  it('keeps a rolled camera, and ignores an up vector along the view', () => {
    // 위쪽이 오른쪽으로 90도: +x가 화면 위
    const c = toViewer(cam({ up: [1, 0, 0] }), SHIFT, 1, [-1, -1, 4, 1, 1, 6]);
    expect(seen(c, [1005.773503, 2000, 5], 400, 400)).toEqual([200, 0]);
    expect(toViewer(cam({ up: [0, 3, 0] }), SHIFT, 1, null).roll).toBeUndefined();
  });

  it('writes the viewer camera back to the same eye, direction, up and size', () => {
    for (const c of [
      { target: [1, 2, 3], distance: 7, yaw: 0.7, pitch: 0.4, projection: 'perspective', fovY: 0.7 },
      { target: [1, 2, 3], distance: 7, yaw: -2.5, pitch: -0.9, projection: 'orthographic', fovY: 0.7, roll: 0.3 },
      { target: [0, 0, 0], distance: 4, yaw: 1, pitch: Math.PI / 2, projection: 'orthographic', fovY: 0.7 },
    ] as CameraState[]) {
      const b = fromViewer(c, SHIFT, 1.6);
      const near = (a: readonly number[], e: readonly number[]): void => a.forEach((x, i) => expect(x).toBeCloseTo(e[i]!, 9));
      near(b.eye, cameraEye(c).map((x, i) => x + SHIFT[i]!));
      near(b.up, cameraBasis(c).up);
      near(b.dir, cameraBasis(c).back.map((x) => -x));
      const back = toViewer(b, SHIFT, 1.6, null);
      near(cameraBasis(back).up, cameraBasis(c).up);
      near(cameraBasis(back).back, cameraBasis(c).back);
      const height = (x: CameraState): number => (x.projection === 'perspective' ? x.fovY : 2 * x.distance * Math.tan(x.fovY / 2));
      expect(height(back)).toBeCloseTo(height(c), 9);
    }
  });

  it('knows six axis-aligned planes as a box, in any order', () => {
    const p = (normal: number[], offset: number) => ({ normal, offset });
    const six = [p([0, 0, -1], 2), p([1, 0, 0], 5), p([-1, 0, 0], -1), p([0, 1, 0], 4), p([0, -1, 0], 0), p([0, 0, 1], 3)];
    expect(boxFrom(six)).toEqual({ box: [1, 0, -2, 5, 4, 3], turn: 0 });
    expect([boxFrom(six.slice(1)), boxFrom([p([0.6, 0.8, 0], 2), ...six.slice(1)])]).toEqual([null, null]);
  });

  it('writes a due day with the offset of this device', () => {
    expect(new Date(dueDate('2026-07-01')).getTime()).toBe(new Date('2026-07-01T00:00:00').getTime());
    expect([dueDate('2026-07-01').slice(0, 20), dueDate('')]).toEqual([expect.stringMatching(/^2026-07-01T00:00:00[+-]$/), '']);
  });
});

/** 앱이 부르는 것을 적는 뷰어 대역 */
class FakeViewer {
  cam: CameraState = { target: [5, 3, 3], distance: 20, yaw: 0.5, pitch: 0.5, projection: 'perspective', fovY: 0.7 };
  planes: { normal: number[]; offset: number; id?: string; axis?: string | null }[] = [];
  readonly shown = new Map<string, boolean>();
  readonly looks = new Map<string, { color?: number[] } | null>();
  get sections() {
    return this.planes;
  }
  get section() {
    return this.planes[0] ?? null;
  }
  setSections(list: { normal: number[]; offset: number; id?: string }[] | null): void {
    this.planes = (list ?? []).map((p) => ({ ...p, axis: ['x', 'y', 'z'][p.normal.findIndex((n) => Math.abs(n) === 1)] ?? null }));
  }
  getCamera = (): CameraState => this.cam;
  setProjection(p: CameraState['projection']): void {
    this.cam = { ...this.cam, projection: p };
  }
  async flyTo(c: CameraState): Promise<boolean> {
    this.cam = c;
    return true;
  }
  setItemVisible(id: string, on: boolean): void {
    this.shown.set(id, on);
  }
  setItemLooks(list: [string, { color?: number[] } | null][]): void {
    // 준 칸만 바꾸는 진짜 뷰어처럼: 색을 null로 되돌린 것은 겉모습이 없는 것과 같다
    for (const [id, l] of list) this.looks.set(id, l?.color ? l : null);
  }
  snapshotSize = () => ({ width: 3000, height: 1500, scale: 1 });
  asked: unknown[] = [];
  async toBlob(o: unknown): Promise<Blob> {
    this.asked.push(o);
    return new Blob([Uint8Array.of(137, 80, 78, 71)]);
  }
}

describe('issues tab', () => {
  let saved: { name: string; bytes: Uint8Array } | null = null;
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });
  const source = readFileSync('public/samples/opencad-sample-house.ifc', 'utf8');
  /** 예제 집의 클래스 첫 요소 이름·GUID */
  const guidsOf = (cls: string): string[] => [...source.matchAll(new RegExp(`=${cls}\\('([^']+)'`, 'g'))].map((m) => m[1]!);

  const start = async () => {
    saved = null;
    vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => ({ name: o.suggestedName, createWritable: async () => ({ write: async (b: Blob) => void (saved = { name: o.suggestedName, bytes: new Uint8Array(await readBytes(b)) }), close: async () => {} }) }));
    URL.createObjectURL ??= () => 'blob:x';
    URL.revokeObjectURL ??= () => {};
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app')!;
    const v = new FakeViewer();
    const viewer = new Proxy(v, { get: (t, k) => (k in t ? Reflect.get(t, k, t) : k === 'then' ? undefined : () => undefined) }) as unknown as Viewer3d;
    const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => new LocalWorker() }), viewer: () => viewer });
    app.mount();
    await expect(app.openFile(new Blob([source]), 'house.ifc')).resolves.toBe(true);
    await until(() => app.viewerRef);
    const button = (text: string, at: ParentNode = document): HTMLButtonElement => [...at.querySelectorAll('button')].find((b) => b.textContent === text)!;
    const toasts = (): string[] => [...root.querySelectorAll('.toast-text')].map((t) => t.textContent!);
    const unseen = (): number => [...v.shown.values()].filter((x) => !x).length;
    return { app, root, v, button, toasts, unseen };
  };
  /** 시점 하나만 든 2.1 파일 */
  const withView = async (view: string): Promise<Blob> => new Blob([(await zip({ ...FILE21(), [`${T}/viewpoint.bcfv`]: view })) as BlobPart]);

  it('makes an issue from the screen, saves it, and brings the same screen back after opening the file', async () => {
    const { app, root, v, button, unseen } = await start();
    const wall = guidsOf('IFCWALLSTANDARDCASE').concat(guidsOf('IFCWALL'))[0]!;
    [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((b) => b.textContent === '이슈')!.click();
    await until(() => button('새 이슈'));
    const [id] = await app.client.byGuid([wall]);
    app.select([id!]);
    app.isolateSelected();
    v.setSections([{ normal: [0, 0, 1], offset: 2 }]);
    v.cam = { target: [5, 3, 1], distance: 12, yaw: 0, pitch: Math.PI / 2, projection: 'orthographic', fovY: 0.7 };
    button('새 이슈').click();
    const dlg = document.querySelector('dialog')!;
    const field = (label: string): HTMLInputElement => [...dlg.querySelectorAll('label')].find((l) => l.firstElementChild!.textContent === label)!.querySelector('input,textarea,select')!;
    button('이슈 만들기', dlg).click();
    expect(dlg.querySelector('[role="status"]')!.textContent).toBe('제목과 작성자를 적어 주세요.');
    field('제목').value = '벽 두께';
    field('작성자').value = '나';
    field('BCF 판').value = '3.0';
    button('이슈 만들기', dlg).click();
    await until(() => root.querySelector('.issue-title'));
    // 저장하지 않은 이슈가 있으면 떠날 때 묻는다
    const asks = (): boolean => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    expect(asks()).toBe(true);
    // 긴 변 1500 화소까지(3.0)
    expect(v.asked).toEqual([{ type: 'image/png', scale: 0.5 }]);
    button('BCF 저장').click();
    await until(() => saved);
    await until(() => !asks());
    expect(saved!.name).toBe('house.bcf');
    const f = await BcfFile.open(saved!.bytes);
    const t = f.topics[0]!;
    const view = f.view(t, t.shots[0]!)!;
    expect(view).toMatchObject({ selected: [wall], visibility: { all: false, spaces: false, openings: false, except: [wall] }, camera: { ortho: true } });
    expect(view.planes).toHaveLength(1);
    // 다시 연다: 모두 보이게 한 뒤 시점을 누르면 같은 화면
    const cam = v.cam;
    app.showAll();
    app.clearSection();
    app.select([]);
    v.cam = { ...cam, yaw: 1, pitch: 0, projection: 'perspective' };
    await expect(app.openFile(new Blob([saved!.bytes as BlobPart]), 'house.bcf')).resolves.toBe(true);
    root.querySelector<HTMLButtonElement>('.issue-row')!.click();
    expect(document.activeElement).toBe(root.querySelector('.issue-back'));
    button('시점 보기').click();
    await until(() => root.querySelector('.issue-bar'));
    expect(app.snapshot().selected).toEqual([id]);
    expect(v.shown.get(`1:${id}`)).not.toBe(false);
    expect([...v.shown].filter(([k, on]) => on && !k.startsWith(`1:${id}`))).toEqual([]);
    expect(unseen()).toBeGreaterThan(20);
    expect(v.planes).toMatchObject([{ normal: [0, 0, 1], offset: expect.closeTo(2, 9) }]);
    // 상대 화면은 clientWidth가 0이라 화면비가 1이다
    expect(v.cam.projection).toBe('orthographic');
    expect(cameraEye(v.cam).slice(0, 2).map((x) => Math.round(x * 1e6) / 1e6)).toEqual([5, 3]);
    expect(2 * v.cam.distance * Math.tan(v.cam.fovY / 2)).toBeCloseTo(24 * Math.tan(0.35), 6);
    button('시점 끄기').click();
    expect([v.planes, v.cam.projection, root.querySelector('.issue-bar'), app.snapshot().selected]).toEqual([[], 'perspective', null, []]);
  });

  it('hides, shows and paints what the viewpoint says and counts the elements this model does not have', async () => {
    const { app, root, v, button, toasts, unseen } = await start();
    const [wall, slab] = [guidsOf('IFCWALLSTANDARDCASE').concat(guidsOf('IFCWALL'))[0]!, guidsOf('IFCSLAB')[0]!];
    const ids = await app.client.byGuid([wall, slab]);
    const before = unseen();
    const view = VIEW21.replace(G(2), wall).replace(G(3), slab).replace(' SpacesVisible="true"', '');
    await app.openFile(await withView(view), 'a.bcf');
    root.querySelector<HTMLButtonElement>('.issue-row')!.click();
    button('시점 보기').click();
    await until(() => root.querySelector('.issue-bar'));
    expect(v.shown.get(`1:${ids[0]}`)).toBe(false);
    expect(v.looks.get(`1:${ids[1]}`)?.color).toEqual([1, 128 / 255, 0, 1]);
    expect(unseen()).toBeGreaterThan(before);
    // 고른 것(1)과 색(4) 둘이 이 모형에 없다. 선·그림 둘은 그리지 않는다
    expect(toasts()).toEqual(['시점이 가리키는 요소 2개가 이 모형에 없습니다.', '시점에 그린 선·그림 2개는 3D 보기에 그리지 않습니다. 시점 그림에서 볼 수 있습니다.']);
    // 층 높이 4 m 수평 단면은 축 단면 막대로
    expect([v.planes.length, root.querySelector('.section-bar .sb-axis')!.textContent]).toEqual([1, 'Z']);
    button('시점 끄기').click();
    expect([unseen(), v.looks.get(`1:${ids[1]}`)]).toEqual([before, null]);
  });

  it('cuts with the box turned about Z, the upright plane and the sloping plane that another program wrote, and writes them back as they are (55차)', async () => {
    const { app, root, v, button } = await start();
    const bar = (): string[] => [...root.querySelector('.section-bar')!.children].map((c) => (c.tagName === 'INPUT' ? '—' : c.textContent!));
    /** 평면들만 든 시점을 본다(점과 잘라 내는 쪽 — 모형 좌표) */
    const look = async (planes: { at: number[]; dir: number[] }[]): Promise<void> => {
      const xml = planes.map((p) => `<ClippingPlane>${xyz('Location', p.at)}${xyz('Direction', p.dir)}</ClippingPlane>`).join('');
      const view = VIEW21.replace(/<ClippingPlanes>.*<\/ClippingPlanes>/s, `<ClippingPlanes>${xml}</ClippingPlanes>`);
      await app.openFile(await withView(view), 'a.bcf');
      root.querySelector<HTMLButtonElement>('.issue-row')!.click();
      v.setSections(null);
      button('시점 보기').click();
      await until(() => v.planes.length);
    };
    // 17.3° 돌린 상자(틀의 X −1~9 · Y 2~7 · Z 0~5)를 여섯 자리로, 다른 차례로 적은 것
    const [c, s] = [Math.cos((17.3 * Math.PI) / 180), Math.sin((17.3 * Math.PI) / 180)];
    const from = (x: number, y: number, z: number): number[] => [c * x - s * y, s * x + c * y, z].map((n) => Number(n.toFixed(6)));
    const box = [
      { at: from(4, 4, 5), dir: [0, 0, 1] },
      { at: from(4, 2, 1), dir: from(0, -1, 0) },
      { at: from(9, 4, 1), dir: from(1, 0, 0) },
      { at: from(4, 4, 0), dir: [0, 0, -1] },
      { at: from(4, 7, 1), dir: from(0, 1, 0) },
      { at: from(-1, 4, 1), dir: from(-1, 0, 0) },
    ];
    await look(box);
    expect(v.planes.map((p) => p.id)).toEqual(['box+x', 'box-x', 'box+y', 'box-y', 'box+z', 'box-z']);
    expect(bar()).toEqual(['섹션 박스', '돌리기 17.3°', '범위 입력', '처음 크기로', '섹션 박스 끄기']);
    const want = [9, 1, 7, -2, 5, 0];
    v.planes.forEach((p, i) => expect(p.offset, p.id).toBeCloseTo(want[i]!, 4));
    // 이 화면으로 만든 이슈를 저장하면 같은 여섯 평면이 적히고, 다시 열어도 그 상자다
    root.querySelector<HTMLButtonElement>('.issue-back')!.click();
    button('새 이슈').click();
    const dlg = document.querySelector('dialog')!;
    fieldOf(dlg, '제목').value = '돌린 상자';
    fieldOf(dlg, '작성자').value = '나';
    button('이슈 만들기', dlg).click();
    await until(() => [...root.querySelectorAll('.issue-title')].some((t) => t.textContent!.includes('돌린 상자')));
    button('BCF 저장').click();
    await until(() => saved);
    const f = await BcfFile.open(saved!.bytes);
    const t = f.topics.find((x) => x.title === '돌린 상자')!;
    const written = f.view(t, t.shots[0]!)!.planes;
    expect(written).toHaveLength(6);
    const reach = (p: { at: number[]; dir: number[] }): number => p.at.reduce((n, x, i) => n + x * p.dir[i]!, 0);
    for (const p of written) expect(box.filter((q) => Math.hypot(...q.dir.map((x, i) => x - p.dir[i]!)) < 1e-5 && Math.abs(reach(q) - reach(p)) < 1e-4)).toHaveLength(1);
    // 세로 평면 하나는 옮기고 돌릴 수 있는 X·Y 단면으로, 기운 평면은 시점의 단면으로. 쓴 그대로의 자리와 쪽이다
    await look([{ at: from(3, 0, 0), dir: from(-1, 0, 0) }]);
    expect(bar()).toEqual(['X', '돌리기 17.3°', '—', '방향 뒤집기', '단면 끄기']);
    expect(v.planes).toMatchObject([{ normal: [expect.closeTo(-c, 5), expect.closeTo(-s, 5), 0], offset: expect.closeTo(-3, 5), id: 'cutx' }]);
    await look([{ at: [1, 5, 2], dir: [0, 3, 4] }]);
    expect(bar()).toEqual(['시점의 단면', '—', '방향 뒤집기', '단면 끄기']);
    expect(v.planes).toMatchObject([{ normal: [0, expect.closeTo(0.6, 9), expect.closeTo(0.8, 9)], offset: expect.closeTo(4.6, 9), id: 'view' }]);
    // 상자가 아닌 여럿은 적힌 그대로 자른다
    await look([box[0]!, box[2]!, { at: [1, 5, 2], dir: [0, 3, 4] }]);
    expect([v.planes.length, bar()]).toEqual([3, ['시점의 단면', '단면 끄기']]);
  });

  it('keeps everything in sight when the issue belongs to another model, and shows spaces only when the hints say so', async () => {
    const { app, root, v, button, toasts } = await start();
    const spaces = guidsOf('IFCSPACE');
    const [space] = await app.client.byGuid(spaces);
    const other = VIEW21.replace('DefaultVisibility="true"', 'DefaultVisibility="false"').replace('SpacesVisible="true"', '');
    await app.openFile(await withView(other), 'a.bcf');
    root.querySelector<HTMLButtonElement>('.issue-row')!.click();
    button('시점 보기').click();
    await until(() => toasts().length);
    expect(toasts()[0]).toBe('시점에서 보이게 한 요소가 이 모형에 하나도 없어 모두 보입니다. 다른 모형의 이슈일 수 있습니다.');
    expect([...v.shown].filter(([k, on]) => !on && !k.startsWith('1:')).length).toBe(0);
    await app.openFile(await withView(VIEW21), 'b.bcf');
    root.querySelector<HTMLButtonElement>('.issue-row')!.click();
    expect(v.shown.get(`1:${space}`)).toBe(false);
    button('시점 보기').click();
    await until(() => v.shown.get(`1:${space}`));
    button('시점 끄기').click();
    expect(v.shown.get(`1:${space}`)).toBe(false);
  });

  /** 이름 붙은 칸 */
  const fieldOf = (at: ParentNode, label: string): HTMLInputElement => [...at.querySelectorAll('label')].find((l) => l.firstElementChild!.textContent === label)!.querySelector('input,textarea,select')!;

  it('edits an issue in a dialog: applying without a change keeps the file clean, and a change is saved with who made it', async () => {
    const { app, root, button } = await start();
    await app.openFile(await withView(VIEW21), 'a.bcf');
    root.querySelector<HTMLButtonElement>('.issue-row')!.click();
    const open = (): HTMLDialogElement => {
      button('이슈 고치기').click();
      return document.querySelector('dialog')!;
    };
    let dlg = open();
    const value = (label: string): string => fieldOf(dlg, label).value;
    expect(['제목', '상태', '종류', '우선순위', '담당', '설명'].map(value)).toEqual(['보와 벽 & 덕트', 'Open', 'Clash', 'High', 'lee@example.com', '두 줄\n설명']);
    expect(value('기한')).toBe(dayOf('2026-04-01T00:00:00Z', '2.1'));
    button('적용', dlg).click();
    expect([document.querySelector('dialog'), button('BCF 저장').disabled]).toEqual([null, true]);
    dlg = open();
    fieldOf(dlg, '제목').value = ' ';
    fieldOf(dlg, '고치는 사람').value = '박';
    button('적용', dlg).click();
    expect(dlg.querySelector('[role="status"]')!.textContent).toBe('제목과 작성자를 적어 주세요.');
    fieldOf(dlg, '제목').value = '보와 벽 & 덕트';
    fieldOf(dlg, '상태').value = 'Closed';
    fieldOf(dlg, '기한').value = '2031-02-03';
    button('적용', dlg).click();
    expect([document.querySelector('dialog'), document.activeElement === button('이슈 고치기')]).toEqual([null, true]);
    expect([...root.querySelectorAll('.issues th')].map((x) => x.textContent)).toEqual(expect.arrayContaining(['고친 사람', '고친 날짜']));
    button('BCF 저장').click();
    await until(() => saved);
    const f = await BcfFile.open(saved!.bytes);
    expect(f.topics[0]).toMatchObject({ title: '보와 벽 & 덕트', status: 'Closed', modifiedBy: '박', description: '두 줄\n설명' });
    expect(dayOf(f.topics[0]!.due, '2.1')).toBe('2031-02-03');
  });

  it('does not let a 3.0 issue lose its status', async () => {
    const { app, root, button } = await start();
    await app.openFile(new Blob([(await zip(FILE30())) as BlobPart]), 'a.bcf');
    root.querySelector<HTMLButtonElement>('.issue-row')!.click();
    button('이슈 고치기').click();
    const dlg = document.querySelector('dialog')!;
    fieldOf(dlg, '고치는 사람').value = '박';
    fieldOf(dlg, '상태').value = '';
    button('적용', dlg).click();
    expect(dlg.querySelector('[role="status"]')!.textContent).toBe('BCF 3.0은 상태와 종류를 비울 수 없습니다.');
    button('취소', dlg).click();
    expect(button('BCF 저장').disabled).toBe(true);
  });

  /** 주제 n개짜리 2.1 파일 */
  const many = async (n: number): Promise<Blob> => {
    const topic = (i: number): string => `<Markup><Topic Guid="t${i}" TopicStatus="${i % 3 ? 'Open' : 'Closed'}"><Title>이슈 ${i}</Title><CreationDate>2026-01-01T00:00:00Z</CreationDate><CreationAuthor>a</CreationAuthor>${i === 1 ? '<DueDate>2020-01-01T00:00:00Z</DueDate><AssignedTo>김</AssignedTo>' : ''}</Topic></Markup>`;
    return new Blob([(await zip({ 'bcf.version': V21, ...Object.fromEntries(Array.from({ length: n }, (_, i) => [`t${i}/markup.bcf`, topic(i)])) })) as BlobPart]);
  };

  it('filters the list, says in words which issue is late, saves what it shows as CSV, and draws a long list in parts', async () => {
    const { app, root, button } = await start();
    await app.openFile(await many(203), 'a.bcf');
    const rows = (): string[] => [...root.querySelectorAll('.issue-row .name')].map((x) => x.textContent!);
    expect([rows().length, root.querySelector('.issue-file')!.textContent]).toEqual([200, 'a.bcf · 이슈 203개 · 기한 지남 1개 · BCF 2.1']);
    button('이슈 3개 더 보기(남은 3개)').click();
    expect([rows().length, document.activeElement!.querySelector('.name')!.textContent]).toEqual([203, '이슈 200']);
    expect(root.querySelectorAll('.issue-row')[1]!.textContent).toContain('기한 지남');
    const pick = (label: string, text: string): void => {
      const el = root.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
      el.value = [...el.options].find((o) => o.textContent === text)!.value;
      el.dispatchEvent(new Event('change'));
    };
    pick('상태로 거르기', 'Open');
    const find = root.querySelector<HTMLInputElement>('.issue-tools input')!;
    find.value = '이슈 1';
    find.dispatchEvent(new Event('input'));
    // 두 낱말이 든 것: 번호에 1이 든 3의 배수가 아닌 것
    expect(rows()).toHaveLength([...Array(203).keys()].filter((i) => i % 3 && String(i).includes('1')).length);
    pick('담당으로 거르기', '김');
    expect([rows(), root.querySelector('.issue-found')!.textContent]).toEqual([['이슈 1'], '맞는 이슈 1개']);
    button('CSV 저장').click();
    await until(() => saved);
    expect([saved!.name, new TextDecoder().decode(saved!.bytes).split('\r\n').length]).toEqual(['house-이슈.csv', 3]);
    pick('담당으로 거르기', '담당 없음');
    find.value = '없는 말';
    find.dispatchEvent(new Event('input'));
    expect([rows(), root.querySelector('.issue-found')!.textContent]).toEqual([[], '맞는 이슈가 없습니다']);
    // 이슈를 보고 돌아와도 거르기가 남는다
    find.value = '이슈 2';
    find.dispatchEvent(new Event('input'));
    const seen = rows();
    root.querySelectorAll<HTMLButtonElement>('.issue-row')[1]!.click();
    button('이슈 목록').click();
    expect([rows(), document.activeElement!.querySelector('.name')!.textContent]).toEqual([seen, seen[1]]);
  });

  it('shows in the properties how many issues point at the selected element and goes to them', async () => {
    const { app, root, button } = await start();
    const [wall, slab] = [guidsOf('IFCWALLSTANDARDCASE').concat(guidsOf('IFCWALL'))[0]!, guidsOf('IFCSLAB')[0]!];
    const [id, other] = await app.client.byGuid([wall, slab]);
    app.select([id!]);
    await until(() => root.querySelector('.props-head'));
    expect(root.querySelector('.issue-links')).toBeNull();
    await app.openFile(await withView(VIEW21.replace(G(1), wall)), 'a.bcf');
    await until(() => root.querySelector('.issue-links'));
    expect(root.querySelector('.issue-links summary')!.textContent).toBe('걸린 이슈 1개');
    button('보와 벽 & 덕트', root.querySelector('.issue-links')!).click();
    expect([root.querySelector('.issue-title')!.textContent, document.activeElement!.className]).toEqual(['보와 벽 & 덕트', 'mini issue-back']);
    app.select([other!]);
    await until(() => root.querySelector('.props-guid')?.textContent?.includes(slab));
    expect(root.querySelector('.issue-links')).toBeNull();
    // 지금 화면으로 만든 새 이슈도 고른 요소에 걸린다
    button('이슈 목록').click();
    button('새 이슈').click();
    const dlg = document.querySelector('dialog')!;
    fieldOf(dlg, '제목').value = '바닥';
    fieldOf(dlg, '작성자').value = '나';
    button('이슈 만들기', dlg).click();
    await until(() => root.querySelector('.issue-links'));
    expect(root.querySelector('.issue-links .rel-go')!.textContent).toBe('바닥');
  });

  it('asks for the model first, refuses a broken file, and asks before dropping an unsaved comment', async () => {
    const { app, root, button, toasts } = await start();
    await expect(app.openFile(new Blob(['zip?']), 'x.bcfzip')).resolves.toBe(false);
    expect(toasts()).toEqual(['BCF 파일을 읽지 못했습니다. 파일이 손상되었거나 BCF 파일이 아닙니다.']);
    const file = await withView(VIEW21);
    await app.openFile(file, 'a.bcf');
    root.querySelector<HTMLButtonElement>('.issue-row')!.click();
    root.querySelector('textarea')!.value = '새 말';
    [...root.querySelectorAll<HTMLInputElement>('.issue-form input[type="text"]')][0]!.value = '나';
    root.querySelector<HTMLFormElement>('.issue-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await until(() => root.querySelectorAll('.issue-comment').length === 2);
    const say = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await expect(app.openFile(file, 'a.bcf')).resolves.toBe(false);
    app.closeToStart();
    expect([say.mock.calls.length, app.snapshot().docName]).toEqual([2, 'house.ifc']);
    say.mockReturnValue(true);
    app.closeToStart();
    await expect(app.openFile(file, 'a.bcf')).resolves.toBe(false);
    expect(toasts().at(-1)).toBe('먼저 IFC 파일을 연 뒤에 BCF 파일을 여세요. BCF에는 이슈와 시점만 있고 모형은 없습니다.');
    expect(button('BCF 저장').disabled).toBe(true);
  });
});
