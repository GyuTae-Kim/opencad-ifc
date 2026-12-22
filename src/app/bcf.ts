/**
 * BCF 이슈 파일(.bcf·.bcfzip — buildingSMART BCF-XML 2.1·3.0) 읽기와 쓰기(38차). 화면은 bcfview.ts, 이 모듈은 파일과 좌표 셈만 한다.
 *
 * - 꾸러미는 ZIP이고 주제마다 폴더 하나(markup.bcf · 시점 .bcfv · 그림)다. 연 파일의 항목은 바이트 그대로 쥐고, 고치거나 댓글을 더한 주제의 markup.bcf만
 *   읽은 XML 나무에서 그 자리만 바꿔 다시 쓴다 — 앱이 모르는 요소·속성·파일은 저장해도 남는다. 이미 있는 시점 파일은 고치지 않는다(명세 — 시점은 바꾸지 않고 새로 만든다)
 * - XML 나무는 쥐지 않고 쓸 때 다시 읽는다(39차 — 이슈가 수천 개면 나무가 글보다 훨씬 많은 메모리를 쓴다). 많은 주제를 읽는 동안에는 화면에 차례를 넘긴다
 * - 두 판의 다른 점: 2.1은 댓글·시점이 Markup 바로 아래, 3.0은 주제 안의 묶음(Comments·Viewpoints)에 든다. 3.0은 주제의 종류·상태와 extensions.xml이 꼭 있어야 한다
 * - 좌표는 미터(모형의 세계 좌표)다. 장면 좌표 = 모형 좌표 − shift
 * - 단면 평면의 Direction은 잘려 안 보이는 쪽을 가리킨다(3.0 문서. 2.1 문서에는 뜻이 없어 같은 뜻으로 읽는다) — 뷰어 단면의 법선과 같다
 * - 시야각: 3.0은 세로 시야각과 화면비(가로 ÷ 세로)를 적는다. 화면비가 없는 2.1은 3.0 문서의 옛 파일 규칙대로 화면비 1로 읽는다(2.1 문서는 가로 시야각이라 하는데,
 *   화면비가 1이면 가로와 세로가 같다). 지금 화면이 그 화면비보다 좁으면 적힌 화면이 다 들게 넓힌다
 */
import type { CameraState } from 'opencad-viewer3d';
import type { Rgba } from '../contracts';
import { buildZip } from '../convert/zip';
import { zipEntries, zipEntryData } from '../kernel/archive';
import type { Box6 } from './section';

export type V3 = [number, number, number];
export type BcfVersion = '2.1' | '3.0';

/** BCF로 읽을 수 없는 파일(ZIP이 아니거나 손상됐거나 주제도 판도 없다) */
export class BcfError extends Error {}

export interface BcfComment {
  guid: string;
  date: string;
  author: string;
  text: string;
  /** 함께 가리키는 시점의 GUID(없으면 빈 글) */
  view: string;
}

/** 주제의 시점 하나: 시점 파일·그림의 이름(주제 폴더 안 — 없으면 빈 글) */
export interface BcfShot {
  guid: string;
  file: string;
  snapshot: string;
}

export interface BcfTopic {
  /** ZIP 안 폴더(끝에 / — 뿌리면 빈 글) */
  folder: string;
  guid: string;
  title: string;
  type: string;
  status: string;
  priority: string;
  stage: string;
  labels: string[];
  assignedTo: string;
  due: string;
  description: string;
  created: string;
  author: string;
  /** 마지막으로 고친 날짜와 사람(만든 뒤 고치지 않았으면 빈 글) */
  modified: string;
  modifiedBy: string;
  comments: BcfComment[];
  shots: BcfShot[];
  /** 이 앱이 보이지 않는 항목(링크·문서·관련 이슈·모델 조각) 수 */
  others: number;
}

export interface BcfCamera {
  ortho: boolean;
  eye: V3;
  dir: V3;
  up: V3;
  /** 원근: 시야각(도), 평행: 세로로 보이는 길이(m) */
  size: number;
  /** 화면비(가로 ÷ 세로). 2.1 파일은 1 */
  aspect: number;
}

export interface BcfPlane {
  at: V3;
  /** 잘려 안 보이는 쪽 */
  dir: V3;
}

/** 보이기: 모두 보이거나(all) 모두 숨긴 채 except만 거꾸로. 실·개구부는 따로 정한 값이 바탕이다 */
export interface BcfVisibility {
  all: boolean;
  spaces: boolean;
  openings: boolean;
  except: string[];
}

export interface BcfView {
  camera: BcfCamera | null;
  planes: BcfPlane[];
  selected: string[];
  visibility: BcfVisibility | null;
  colors: { color: Rgba; guids: string[] }[];
  /** 그리지 않는 선·그림 수 */
  drawings: number;
}

/** 고칠 수 있는 칸(39차) */
export interface TopicEdit {
  title: string;
  type: string;
  status: string;
  priority: string;
  assignedTo: string;
  due: string;
  description: string;
}

export interface NewTopic extends Omit<TopicEdit, 'priority'> {
  priority?: string;
  author: string;
}

/** 새로 담을 시점: 시점과 그 화면 그림(PNG) */
export interface NewShot {
  view: BcfView;
  image: Uint8Array | null;
}

// ───────────────────────── XML ─────────────────────────

/** 바이트 → 글: BOM, 머리의 encoding, 없으면 UTF-8 */
function decode(b: Uint8Array): string {
  const wide = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : '';
  const named = /encoding\s*=\s*["']([\w-]+)["']/.exec(String.fromCharCode(...b.subarray(0, 200)))?.[1];
  try {
    return new TextDecoder(wide || named || 'utf-8').decode(b);
  } catch {
    return new TextDecoder().decode(b);
  }
}

/** XML을 읽는다. 꼴이 틀리면 null */
function parse(b: Uint8Array | null): Document | null {
  if (!b) return null;
  const doc = new DOMParser().parseFromString(decode(b), 'application/xml');
  return doc.getElementsByTagName('parsererror').length ? null : doc;
}

function serialize(doc: Document): Uint8Array {
  const body = new XMLSerializer().serializeToString(doc).replace(/^\s*<\?xml[^>]*\?>\s*/, '');
  return new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>\n${body}`);
}

const kids = (e: Element | null | undefined, name: string): Element[] => [...(e?.children ?? [])].filter((c) => c.localName === name);
const kid = (e: Element | null | undefined, name: string): Element | undefined => kids(e, name)[0];
const textOf = (e: Element | null | undefined, name: string): string => kid(e, name)?.textContent?.trim() ?? '';
const flag = (e: Element | null | undefined, name: string): boolean => /^(true|1)$/.test(e?.getAttribute(name)?.trim() ?? '');

type Child = Element | string;

/** XML 1.0에 쓸 수 없는 제어 글자를 뺀 글 */
const clean = (s: string): string => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');

/** 부모와 같은 이름 공간의 요소를 만든다 */
function make(like: Node, name: string, attrs: Record<string, string> = {}, ...children: (Child | null)[]): Element {
  const doc = like.ownerDocument ?? (like as Document);
  const e = doc.createElementNS(doc.documentElement?.namespaceURI ?? null, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, clean(v));
  for (const c of children) if (c !== null) e.append(typeof c === 'string' ? clean(c) : c);
  return e;
}

/** 글이 있을 때만 요소를 만든다 */
const some = (like: Node, name: string, text: string): Element | null => (text ? make(like, name, {}, text) : null);

const newDoc = (root: string): Document => document.implementation.createDocument(null, root, null);

/** 스키마의 차례(order)를 지켜 넣는다: 차례가 뒤인 첫 요소 앞, 없으면 맨 끝 */
function place(parent: Element, child: Element, order: readonly string[]): void {
  const at = order.indexOf(child.localName);
  parent.insertBefore(child, [...parent.children].find((c) => order.indexOf(c.localName) > at) ?? null);
}

const MARKUP_ORDER = ['Header', 'Topic', 'Comment', 'Viewpoints'];
const TOPIC_ORDER = ['ReferenceLinks', 'ReferenceLink', 'Title', 'Priority', 'Index', 'Labels', 'CreationDate', 'CreationAuthor', 'ModifiedDate', 'ModifiedAuthor', 'DueDate', 'AssignedTo', 'Stage', 'Description', 'BimSnippet', 'DocumentReferences', 'DocumentReference', 'RelatedTopics', 'RelatedTopic', 'Comments', 'Viewpoints'];
const EXTENSION_ORDER = ['TopicTypes', 'TopicStatuses', 'Priorities', 'TopicLabels', 'Users', 'SnippetTypes', 'Stages'];

/** 고칠 수 있는 칸이 적히는 자리: 주제의 속성(@) 또는 요소 */
const TOPIC_FIELDS: Record<keyof TopicEdit, string> = { title: 'Title', type: '@TopicType', status: '@TopicStatus', priority: 'Priority', assignedTo: 'AssignedTo', due: 'DueDate', description: 'Description' };
/** 3.0의 extensions.xml 목록에서 고르는 칸 */
const LISTED = { type: 'TopicTypes', status: 'TopicStatuses', priority: 'Priorities', assignedTo: 'Users' } as const;

/** 오래 걸리는 되풀이에서 화면에 차례를 넘기는 틈(ms) */
const BREATH_MS = 30;

/** 되풀이 안에서 부른다: 마지막으로 쉰 뒤 BREATH_MS가 지났으면 쉰다 */
function breather(): () => Promise<void> | undefined {
  let last = performance.now();
  return () => {
    if (performance.now() - last < BREATH_MS) return undefined;
    return new Promise((r) =>
      setTimeout(() => {
        last = performance.now();
        r();
      }),
    );
  };
}

export function newGuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 15) | 64;
  b[8] = (b[8]! & 63) | 128;
  return [...b].map((x, i) => (/^(4|6|8|10)$/.test(String(i)) ? '-' : '') + x.toString(16).padStart(2, '0')).join('');
}

// ───────────────────────── 파일 ─────────────────────────

interface Item {
  name: string;
  data: Uint8Array;
}

/** 견줄 이름: 나눔 글자를 /로, 대소문자 없이(다른 프로그램이 만든 꾸러미) */
const keyOf = (name: string): string => name.replace(/\\/g, '/').replace(/^\.?\//, '').toLowerCase();

export class BcfFile {
  readonly topics: BcfTopic[] = [];
  /** 읽지 못한 주제 수(파일은 그대로 남는다) */
  broken = 0;
  private readonly markups = new Map<BcfTopic, Item>();
  private readonly byKey = new Map<string, Item>();
  /** 요소 GlobalId → 그 요소를 고르거나 색칠한 시점이 있는 주제(readLinks가 채운다) */
  private readonly links = new Map<string, Set<BcfTopic>>();
  private linking: Promise<void> | null = null;
  private linkDone = false;

  private constructor(
    readonly version: string,
    private readonly items: Item[],
  ) {
    for (const x of items) this.byKey.set(keyOf(x.name), x);
  }

  /** 주제·댓글을 더할 수 있는 판인지(명세를 읽은 두 판만) */
  get writable(): boolean {
    return this.version === '2.1' || this.version === '3.0';
  }

  static async open(bytes: Uint8Array): Promise<BcfFile> {
    const items: Item[] = [];
    try {
      for (const e of zipEntries(bytes)) items.push({ name: e.name, data: e.name.endsWith('/') ? new Uint8Array(0) : await zipEntryData(bytes, e) });
    } catch (e) {
      throw new BcfError(e instanceof Error ? e.message : '');
    }
    const version = parse(items.find((x) => keyOf(x.name) === 'bcf.version')?.data ?? null)?.documentElement.getAttribute('VersionId')?.trim() ?? '';
    const file = new BcfFile(version, items);
    const rank = new Map<BcfTopic, number>();
    const breathe = breather();
    for (const x of items) {
      if (!/(^|\/)markup\.bcf$/.test(keyOf(x.name))) continue;
      const pause = breathe();
      if (pause) await pause;
      const root = parse(x.data)?.documentElement;
      const topic = kid(root, 'Topic');
      if (root && topic) {
        const t = readTopic(root, topic, x.name.slice(0, -'markup.bcf'.length), (n) => file.has(n));
        file.add(t, x);
        rank.set(t, Number(textOf(topic, 'Index') || NaN));
      } else file.broken++;
    }
    if (!version && !file.topics.length) throw new BcfError('');
    file.topics.sort((a, b) => {
      const [i, j] = [rank.get(a)!, rank.get(b)!];
      return (Number.isNaN(i) ? 1 : 0) - (Number.isNaN(j) ? 1 : 0) || (i - j || 0) || a.created.localeCompare(b.created);
    });
    return file;
  }

  static create(version: BcfVersion): BcfFile {
    const doc = newDoc('Version');
    doc.documentElement.setAttribute('VersionId', version);
    if (version === '2.1') doc.documentElement.append(make(doc, 'DetailedVersion', {}, version));
    return new BcfFile(version, [{ name: 'bcf.version', data: serialize(doc) }]);
  }

  private add(t: BcfTopic, item: Item): void {
    this.topics.push(t);
    this.markups.set(t, item);
  }

  /** 주제의 XML 나무(고칠 때마다 새로 읽는다) */
  private doc(t: BcfTopic): Document {
    return parse(this.markups.get(t)!.data)!;
  }

  private has(name: string): boolean {
    return this.byKey.has(keyOf(name));
  }

  private put(name: string, data: Uint8Array): Item {
    const item = { name, data };
    this.items.push(item);
    this.byKey.set(keyOf(name), item);
    return item;
  }

  /** 주제 폴더의 파일(없으면 null) */
  data(t: BcfTopic, name: string): Uint8Array | null {
    return (name && this.byKey.get(keyOf(t.folder + name))?.data) || null;
  }

  /** 시점을 읽는다(시점 파일이 없거나 읽지 못하면 null — 그림만 있는 시점) */
  view(t: BcfTopic, s: BcfShot): BcfView | null {
    const doc = parse(this.data(t, s.file));
    return doc && readView(doc.documentElement);
  }

  /** 3.0 extensions.xml의 목록(종류·상태·우선순위·사용자)과 이 파일의 주제들이 쓴 값 */
  options(kind: OptionList): string[] {
    const listed = [...(kid(parse(this.byKey.get('extensions.xml')?.data ?? null)?.documentElement, kind)?.children ?? [])].map((e) => e.textContent!.trim());
    const field = (Object.keys(LISTED) as (keyof typeof LISTED)[]).find((k) => LISTED[k] === kind)!;
    return [...new Set([...listed, ...this.topics.map((t) => t[field])])].filter(Boolean);
  }

  /** 요소마다 걸린 주제를 찾아 둔다(처음 부를 때 한 번 — 시점 파일을 모두 읽으므로 도는 동안 화면에 차례를 넘긴다) */
  readLinks(): Promise<void> {
    return (this.linking ??= (async () => {
      const breathe = breather();
      for (const t of this.topics) {
        for (const s of t.shots) {
          const pause = breathe();
          if (pause) await pause;
          const v = this.view(t, s);
          if (v) link(this.links, t, v);
        }
      }
      this.linkDone = true;
    })());
  }

  /** 이 요소를 고르거나 색칠한 시점이 있는 주제들(파일 차례). 아직 찾지 않았으면 null */
  linked(guid: string): BcfTopic[] | null {
    if (!this.linkDone) return null;
    const at = this.links.get(guid);
    return at ? this.topics.filter((t) => at.has(t)) : [];
  }

  /** 새 주제를 더한다. file: 이슈를 만든 모형(파일 이름과 IfcProject의 GlobalId) */
  addTopic(n: NewTopic, shot: NewShot | null, file: { name: string; project: string }): BcfTopic {
    const v3 = this.version === '3.0';
    const guid = newGuid();
    const now = new Date().toISOString();
    const doc = newDoc('Markup');
    const root = doc.documentElement;
    const header = make(doc, 'File', { ...(file.project ? { IfcProject: file.project } : {}), [v3 ? 'IsExternal' : 'isExternal']: 'true' }, make(doc, 'Filename', {}, file.name), make(doc, 'Date', {}, now));
    root.append(make(doc, 'Header', {}, v3 ? make(doc, 'Files', {}, header) : header));
    // 3.0은 종류와 상태가 꼭 있어야 하고 빈 글일 수 없다
    const type = n.type || (v3 ? 'Issue' : '');
    const status = n.status || (v3 ? 'Open' : '');
    const topic = make(doc, 'Topic', { Guid: guid, ...(type ? { TopicType: type } : {}), ...(status ? { TopicStatus: status } : {}) }, make(doc, 'Title', {}, n.title), some(doc, 'Priority', n.priority ?? ''), make(doc, 'CreationDate', {}, now), make(doc, 'CreationAuthor', {}, n.author), some(doc, 'DueDate', n.due), some(doc, 'AssignedTo', n.assignedTo), some(doc, 'Description', n.description));
    root.append(topic);
    const folder = `${guid}/`;
    const t: BcfTopic = { ...readTopic(root, topic, folder, () => false), folder };
    if (v3) this.allow({ TopicTypes: type, TopicStatuses: status, Priorities: n.priority, Users: n.assignedTo });
    this.add(t, this.put(`${folder}markup.bcf`, new Uint8Array(0)));
    if (shot) this.addShot(t, doc, shot);
    this.write(t, doc);
    return t;
  }

  /**
   * 주제의 칸을 고친다(39차). 지금 값과 같은 칸은 건드리지 않고, 모두 같으면 파일을 그대로 두고 false를 낸다. 있는 요소는 글만 바꾸고(붙은 속성은 남는다),
   * 없던 요소는 스키마 차례에 만들며, 비운 칸은 요소를 뺀다(두 판 모두 없어도 되는 요소이고 3.0은 빈 글일 수 없다). 고친 날짜와 사람을 함께 적는다
   */
  edit(t: BcfTopic, to: Partial<TopicEdit>, author: string): boolean {
    const keys = (Object.keys(to) as (keyof TopicEdit)[]).filter((k) => to[k] !== t[k]);
    if (!keys.length) return false;
    const doc = this.doc(t);
    const topic = kid(doc.documentElement, 'Topic')!;
    for (const k of keys) setField(topic, TOPIC_FIELDS[k], to[k]!);
    setField(topic, 'ModifiedDate', new Date().toISOString());
    setField(topic, 'ModifiedAuthor', author);
    const listed = (Object.keys(LISTED) as (keyof typeof LISTED)[]).filter((k) => keys.includes(k) && to[k]);
    if (this.version === '3.0' && listed.length) this.allow(Object.fromEntries(listed.map((k) => [LISTED[k], to[k]!])));
    Object.assign(t, readTopic(doc.documentElement, topic, t.folder, (n) => this.has(n)));
    this.write(t, doc);
    return true;
  }

  /** 댓글을 더한다(시점을 함께 담으면 새 시점을 만들어 가리킨다) */
  addComment(t: BcfTopic, author: string, text: string, shot: NewShot | null): void {
    const doc = this.doc(t);
    const view = shot ? this.addShot(t, doc, shot) : '';
    const c: BcfComment = { guid: newGuid(), date: new Date().toISOString(), author, text, view };
    // 2.1은 글 요소가 꼭 있어야 하고, 3.0은 빈 글일 수 없다(시점만 단 댓글)
    const body = text || this.version === '2.1' ? make(doc, 'Comment', {}, text) : null;
    const e = make(doc, 'Comment', { Guid: c.guid }, make(doc, 'Date', {}, c.date), make(doc, 'Author', {}, author), body, view ? make(doc, 'Viewpoint', { Guid: view }) : null);
    if (this.version === '3.0') this.group(doc, 'Comments').append(e);
    else place(doc.documentElement, e, MARKUP_ORDER);
    t.comments.push(c);
    this.write(t, doc);
  }

  /** 3.0 주제 안의 묶음 요소(없으면 차례에 맞게 만든다) */
  private group(doc: Document, name: string): Element {
    const topic = kid(doc.documentElement, 'Topic')!;
    const had = kid(topic, name);
    if (had) return had;
    const e = make(topic, name);
    place(topic, e, TOPIC_ORDER);
    return e;
  }

  /** 시점 파일과 그림을 더하고 markup에 적는다 → 시점 GUID. 첫 시점은 viewpoint.bcfv·snapshot.png(2.1이 하나는 이 이름이라야 한다고 적었다) */
  private addShot(t: BcfTopic, doc: Document, shot: NewShot): string {
    const guid = newGuid();
    const free = !this.has(`${t.folder}viewpoint.bcfv`) && !this.has(`${t.folder}snapshot.png`);
    const s: BcfShot = { guid, file: free ? 'viewpoint.bcfv' : `viewpoint_${guid}.bcfv`, snapshot: !shot.image ? '' : free ? 'snapshot.png' : `snapshot_${guid}.png` };
    this.put(t.folder + s.file, serialize(viewDoc(shot.view, guid, this.version === '3.0')));
    if (shot.image) this.put(t.folder + s.snapshot, shot.image);
    const parts = [make(doc, 'Viewpoint', {}, s.file), some(doc, 'Snapshot', s.snapshot)];
    if (this.version === '3.0') this.group(doc, 'Viewpoints').append(make(doc, 'ViewPoint', { Guid: guid }, ...parts));
    else place(doc.documentElement, make(doc, 'Viewpoints', { Guid: guid }, ...parts), MARKUP_ORDER);
    t.shots.push(s);
    if (this.linking) link(this.links, t, shot.view);
    return guid;
  }

  /** 3.0: 쓴 값을 extensions.xml 목록에 둔다(없는 값만 더한다) */
  private allow(values: Partial<Record<OptionList, string>>): void {
    const item = this.byKey.get('extensions.xml');
    const doc = parse(item?.data ?? null) ?? newDoc('Extensions');
    let changed = !item;
    for (const [list, value] of Object.entries(values) as [OptionList, string][]) {
      if (!value) continue;
      let e = kid(doc.documentElement, list);
      if ([...(e?.children ?? [])].some((x) => x.textContent!.trim() === value)) continue;
      if (!e) place(doc.documentElement, (e = make(doc, list)), EXTENSION_ORDER);
      e.append(make(doc, OPTION_ITEM[list], {}, value));
      changed = true;
    }
    if (!changed) return;
    if (item) item.data = serialize(doc);
    else this.put('extensions.xml', serialize(doc));
  }

  private write(t: BcfTopic, doc: Document): void {
    this.markups.get(t)!.data = serialize(doc);
  }

  blob(): Promise<Blob> {
    return buildZip(this.items);
  }
}

const OPTION_ITEM = { TopicTypes: 'TopicType', TopicStatuses: 'TopicStatus', Priorities: 'Priority', Users: 'User' } as const;
export type OptionList = keyof typeof OPTION_ITEM;

/** 주제의 칸 하나를 적는다: @이름은 속성, 나머지는 요소. 빈 글이면 뺀다 */
function setField(topic: Element, name: string, text: string): void {
  const value = clean(text);
  if (name.startsWith('@')) {
    if (value) topic.setAttribute(name.slice(1), value);
    else topic.removeAttribute(name.slice(1));
    return;
  }
  const had = kid(topic, name);
  if (!value) had?.remove();
  else if (had) had.textContent = value;
  else place(topic, make(topic, name, {}, value), TOPIC_ORDER);
}

/** 시점이 고르거나 색칠한 요소에 주제를 건다(보이기 예외는 걸린 것으로 치지 않는다 — 화면을 가리려고 숨긴 요소다) */
function link(map: Map<string, Set<BcfTopic>>, t: BcfTopic, v: BcfView): void {
  for (const g of [...v.selected, ...v.colors.flatMap((c) => c.guids)]) {
    const at = map.get(g);
    if (at) at.add(t);
    else map.set(g, new Set([t]));
  }
}

// ───────────────────────── 주제 읽기 ─────────────────────────

function readTopic(root: Element, topic: Element, folder: string, has: (name: string) => boolean): BcfTopic {
  const comments = [...kids(root, 'Comment'), ...kids(kid(topic, 'Comments'), 'Comment')].map(
    (c): BcfComment => ({ guid: c.getAttribute('Guid') ?? '', date: textOf(c, 'Date'), author: textOf(c, 'Author'), text: textOf(c, 'Comment'), view: kid(c, 'Viewpoint')?.getAttribute('Guid') ?? '' }),
  );
  const shots = [...kids(root, 'Viewpoints'), ...kids(kid(topic, 'Viewpoints'), 'ViewPoint')]
    .map((v): [number, BcfShot] => [Number(textOf(v, 'Index') || 0), { guid: v.getAttribute('Guid') ?? '', file: textOf(v, 'Viewpoint'), snapshot: textOf(v, 'Snapshot') }])
    .sort((a, b) => a[0] - b[0])
    .map((x) => x[1]);
  // 시점을 적지 않고 정해진 이름의 파일만 둔 꾸러미
  const file = has(`${folder}viewpoint.bcfv`) ? 'viewpoint.bcfv' : '';
  const snapshot = has(`${folder}snapshot.png`) ? 'snapshot.png' : '';
  if (!shots.length && (file || snapshot)) shots.push({ guid: '', file, snapshot });
  const labels = kids(topic, 'Labels').flatMap((l) => (l.children.length ? kids(l, 'Label').map((x) => x.textContent!.trim()) : [l.textContent!.trim()]));
  const inside = (group: string, one: string): number => kids(topic, one).length + kids(kid(topic, group), one).length;
  return {
    folder,
    guid: topic.getAttribute('Guid') ?? '',
    title: textOf(topic, 'Title'),
    type: topic.getAttribute('TopicType')?.trim() ?? '',
    status: topic.getAttribute('TopicStatus')?.trim() ?? '',
    priority: textOf(topic, 'Priority'),
    stage: textOf(topic, 'Stage'),
    labels: labels.filter(Boolean),
    assignedTo: textOf(topic, 'AssignedTo'),
    due: textOf(topic, 'DueDate'),
    description: textOf(topic, 'Description'),
    created: textOf(topic, 'CreationDate'),
    author: textOf(topic, 'CreationAuthor'),
    modified: textOf(topic, 'ModifiedDate'),
    modifiedBy: textOf(topic, 'ModifiedAuthor'),
    comments,
    shots,
    others: inside('ReferenceLinks', 'ReferenceLink') + inside('DocumentReferences', 'DocumentReference') + inside('RelatedTopics', 'RelatedTopic') + kids(topic, 'BimSnippet').length,
  };
}

// ───────────────────────── 시점 읽기·쓰기 ─────────────────────────

function readXyz(e: Element | undefined): V3 | null {
  const p = ['X', 'Y', 'Z'].map((k) => Number(textOf(e, k) || NaN)) as V3;
  return p.every(Number.isFinite) ? p : null;
}

/** 색: RRGGBB, 앞에 알파가 붙은 AARRGGBB */
function readColor(s: string): Rgba | null {
  const m = /^#?([\da-f]{2})?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(s.trim());
  if (!m) return null;
  const at = (i: number): number => parseInt(m[i]!, 16) / 255;
  return [at(2), at(3), at(4), m[1] ? at(1) : 1];
}

function readView(root: Element): BcfView {
  const ortho = kid(root, 'OrthogonalCamera');
  const cam = ortho ?? kid(root, 'PerspectiveCamera');
  const [eye, dir, up] = ['CameraViewPoint', 'CameraDirection', 'CameraUpVector'].map((k) => readXyz(kid(cam, k)));
  const size = Number(textOf(cam, ortho ? 'ViewToWorldScale' : 'FieldOfView') || NaN);
  const aspect = Number(textOf(cam, 'AspectRatio') || 1);
  const ok = eye && dir && len(dir) > 0 && size > 0 && (ortho || size < 180);
  const parts = kid(root, 'Components');
  const guids = (e: Element | undefined): string[] => kids(e, 'Component').map((c) => c.getAttribute('IfcGuid')?.trim() ?? '').filter(Boolean);
  const vis = kid(parts, 'Visibility');
  // 2.1은 Components 바로 아래, 3.0은 Visibility 안
  const hints = kid(vis, 'ViewSetupHints') ?? kid(parts, 'ViewSetupHints');
  const planes = kids(kid(root, 'ClippingPlanes'), 'ClippingPlane').flatMap((p): BcfPlane[] => {
    const [at, d] = [readXyz(kid(p, 'Location')), readXyz(kid(p, 'Direction'))];
    return at && d && len(d) > 0 ? [{ at, dir: d }] : [];
  });
  return {
    camera: ok ? { ortho: !!ortho, eye, dir, up: up ?? [0, 0, 1], size, aspect: aspect > 0 && Number.isFinite(aspect) ? aspect : 1 } : null,
    planes,
    selected: guids(kid(parts, 'Selection')),
    visibility: vis ? { all: flag(vis, 'DefaultVisibility'), spaces: flag(hints, 'SpacesVisible'), openings: flag(hints, 'OpeningsVisible'), except: guids(kid(vis, 'Exceptions')) } : null,
    colors: kids(kid(parts, 'Coloring'), 'Color').flatMap((c) => {
      const color = readColor(c.getAttribute('Color') ?? '');
      return color ? [{ color, guids: guids(kid(c, 'Components') ?? c) }] : [];
    }),
    drawings: kids(kid(root, 'Lines'), 'Line').length + kids(root, 'Bitmap').length + kids(kid(root, 'Bitmaps'), 'Bitmap').length,
  };
}

const hex = (c: Rgba): string => [0, 1, 2].map((i) => Math.round(c[i]! * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
/** 색마다 한 열쇠(쓰는 쪽이 요소를 묶는다) */
export const colorKey = hex;

function viewDoc(v: BcfView, guid: string, v3: boolean): Document {
  const doc = newDoc('VisualizationInfo');
  const root = doc.documentElement;
  root.setAttribute('Guid', guid);
  const el = (name: string, attrs: Record<string, string> = {}, ...c: (Child | null)[]): Element => make(doc, name, attrs, ...c);
  const xyz = (name: string, p: V3): Element => el(name, {}, ...['X', 'Y', 'Z'].map((k, i) => el(k, {}, String(p[i]))));
  const comps = (guids: string[]): Element[] => guids.map((g) => el('Component', { IfcGuid: g }));
  const s = v.visibility;
  const hints = s && el('ViewSetupHints', { SpacesVisible: String(s.spaces), SpaceBoundariesVisible: 'false', OpeningsVisible: String(s.openings) });
  const list = (name: string, guids: string[]): Element | null => (guids.length ? el(name, {}, ...comps(guids)) : null);
  root.append(
    el(
      'Components',
      {},
      v3 ? null : hints,
      list('Selection', v.selected),
      s && el('Visibility', { DefaultVisibility: String(s.all) }, v3 ? hints : null, list('Exceptions', s.except)),
      v.colors.length ? el('Coloring', {}, ...v.colors.map((c) => el('Color', { Color: hex(c.color) }, ...(v3 ? [el('Components', {}, ...comps(c.guids))] : comps(c.guids))))) : null,
    ),
  );
  const c = v.camera;
  if (c) {
    const at = [xyz('CameraViewPoint', c.eye), xyz('CameraDirection', c.dir), xyz('CameraUpVector', c.up)];
    const size = v3 || c.ortho ? c.size : fieldOf21(c);
    root.append(el(c.ortho ? 'OrthogonalCamera' : 'PerspectiveCamera', {}, ...at, el(c.ortho ? 'ViewToWorldScale' : 'FieldOfView', {}, String(size)), v3 ? el('AspectRatio', {}, String(c.aspect)) : null));
  }
  if (v.planes.length) root.append(el('ClippingPlanes', {}, ...v.planes.map((p) => el('ClippingPlane', {}, xyz('Location', p.at), xyz('Direction', p.dir)))));
  return doc;
}

const RAD = Math.PI / 180;

/** 2.1의 시야각: 정사각 화면으로 읽어도 지금 화면이 다 들게 가로·세로 가운데 큰 쪽. 2.1 스키마가 받는 45~60도 안으로 맞춘다 */
function fieldOf21(c: BcfCamera): number {
  const wide = (2 * Math.atan(Math.tan((c.size * RAD) / 2) * Math.max(1, c.aspect))) / RAD;
  return Math.min(60, Math.max(45, wide));
}

// ───────────────────────── 카메라 ─────────────────────────

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V3): number => Math.hypot(...a);
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const plus = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** 평행 투영의 시야각(그림은 같고 확대 셈에만 쓴다 — 뷰어 기본 40도) */
const ORTHO_FOV = 40 * RAD;

/**
 * BCF 카메라 → 뷰어 카메라. BCF에는 도는 중심이 없으므로 눈에서 보는 쪽으로 box(고른 요소, 없으면 모형)의 가운데와 같은 깊이에 둔다.
 * aspect는 지금 3D 보기의 화면비
 */
export function toViewer(c: BcfCamera, shift: V3, aspect: number, box: Box6 | null): CameraState {
  const dir = mul(c.dir, 1 / len(c.dir));
  const eye = plus(c.eye, mul(shift, -1));
  const wider = Math.max(1, c.aspect / (aspect || 1));
  const middle: V3 | null = box && [(box[0] + box[3]) / 2, (box[1] + box[4]) / 2, (box[2] + box[5]) / 2];
  const depth = middle ? dot(plus(middle, mul(eye, -1)), dir) : 0;
  const reach = box ? Math.hypot(box[3] - box[0], box[4] - box[1], box[5] - box[2]) / 2 : 1;
  const fovY = c.ortho ? ORTHO_FOV : 2 * Math.atan(Math.tan((c.size * RAD) / 2) * wider);
  const distance = c.ortho ? (c.size * wider) / (2 * Math.tan(ORTHO_FOV / 2)) : Math.max(depth, reach * 0.05, 0.1);
  // 평행 투영의 눈 깊이는 그림에 들지 않으므로 중심을 모형 깊이에 둔다(그 둘레로 돌게)
  const target = plus(eye, mul(dir, c.ortho && middle ? depth : distance));
  const pitch = Math.asin(Math.max(-1, Math.min(1, -dir[2])));
  // 위쪽 벡터에서 보는 방향 몫을 뺀다. 나란하면(틀린 파일) 굴림 없이
  const u = plus(c.up, mul(dir, -dot(c.up, dir)));
  const upright = len(u) > 1e-9 * len(c.up);
  if (Math.hypot(dir[0], dir[1]) < 1e-9) {
    // 바로 위·아래에서 본 보기: 위쪽 벡터가 방위를 정한다
    const yaw = !upright ? 0 : dir[2] < 0 ? Math.atan2(-u[0], u[1]) : Math.atan2(u[0], -u[1]);
    return { target, distance, yaw, pitch, projection: c.ortho ? 'orthographic' : 'perspective', fovY };
  }
  const yaw = Math.atan2(-dir[0], dir[1]);
  const right: V3 = [Math.cos(yaw), Math.sin(yaw), 0];
  const roll = upright ? Math.atan2(-dot(u, right), dot(u, cross(mul(dir, -1), right))) : 0;
  return { target, distance, yaw, pitch, projection: c.ortho ? 'orthographic' : 'perspective', fovY, ...(Math.abs(roll) > 1e-9 ? { roll } : {}) };
}

/** 뷰어 카메라 → BCF 카메라(눈의 자리는 모형의 세계 좌표 m) */
export function fromViewer(c: CameraState, shift: V3, aspect: number): BcfCamera {
  const [cp, sp, cy, sy] = [Math.cos(c.pitch), Math.sin(c.pitch), Math.cos(c.yaw), Math.sin(c.yaw)];
  const back: V3 = [sy * cp, -cy * cp, sp];
  const right: V3 = [cy, sy, 0];
  const roll = c.roll ?? 0;
  const up = plus(mul(cross(back, right), Math.cos(roll)), mul(right, -Math.sin(roll)));
  const ortho = c.projection === 'orthographic';
  return {
    ortho,
    eye: plus(plus(c.target as V3, mul(back, c.distance)), shift),
    dir: mul(back, -1),
    up,
    size: ortho ? 2 * c.distance * Math.tan(c.fovY / 2) : c.fovY / RAD,
    aspect,
  };
}
