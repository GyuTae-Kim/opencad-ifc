/**
 * IFC 파일 열기: 바이트 → (gzip·.ifczip 풀기) → Part 21 색인 → FILE_SCHEMA로 판 고르기 → 스키마 표 → 저장소.
 *
 * 압축 풀기는 kernel archive의 부품(sniffContainer·inflate·zipEntries·zipEntryData)을 감싸 쓴다. kernel unpackStep은 STEP 파일(.stp)을 찾고
 * STEP 안내 글을 내므로 쓰지 않고, 여기서 .ifc 항목을 고르고 IFC 안내 글을 낸다(ZIP 암호·압축 방식·풀기 기능 없음은 kernel 글이 나기 전에 먼저 거른다).
 */
import type { SchemaApi, SchemaId } from '../../contracts';
import {
  bidiEdges,
  gzipSizeHint,
  inflate,
  InflateStopped,
  maxInflatedSize,
  sniffContainer,
  zipEntries,
  zipEntryData,
  type ZipEntry,
} from '../../kernel/archive';
import { StepFile } from '../../kernel/part21';
import { loadSchema, SchemaError, schemaIdFromHeader } from '../schema';
import { createStore, type IfcStore } from './store';
import { ifcRawDecoder } from './text';

export type IfcOpenErrorCode =
  | 'empty'
  | 'not-ifc'
  | 'ifcxml'
  | 'zip-no-ifc'
  | 'zip-encrypted'
  | 'zip-method'
  | 'no-decompression'
  | 'no-data'
  | 'schema-unsupported'
  | 'schema-unavailable';

/** 열지 못한 이유(code는 워커 오류 알림의 code로 그대로 쓴다) */
export class IfcOpenError extends Error {
  constructor(
    readonly code: IfcOpenErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'IfcOpenError';
  }
}

export interface OpenWarning {
  code: 'schema-alias' | 'schema-missing' | 'zip-multiple' | 'truncated' | 'skipped';
  message: string;
  count?: number;
}

export interface OpenIfcOptions {
  /** 단계별 진행률: unpack(압축 바이트 기준) · index(읽은 바이트 기준) */
  onProgress?: (stage: 'unpack' | 'index', fraction: number) => void;
  /** 스키마 조회기(기본 loadSchema — 시험은 손으로 쓴 작은 표를 넣는다) */
  loadSchema?: (id: SchemaId) => Promise<SchemaApi>;
  /** StepFile 캐시 상한 */
  cacheLimit?: number;
  /** StepFile 작은 메모리 모드 */
  compact?: boolean;
}

export interface OpenedIfc {
  store: IfcStore;
  schemaId: SchemaId;
  warnings: OpenWarning[];
  /** 풀었던 압축(바깥부터) */
  containers: ('gzip' | 'zip')[];
  /** ZIP 안에서 연 항목 이름 */
  entry?: string;
  /** 처음(압축된) 크기 */
  packedSize: number;
}

export interface UnpackedIfc {
  bytes: Uint8Array;
  containers: ('gzip' | 'zip')[];
  entry?: string;
  packedSize: number;
  warnings: OpenWarning[];
}

const IFC_RE = /\.ifc$/i;
const PACKED_RE = /\.(ifczip|ifc\.gz|ifcz)$/i;
const XML_RE = /\.ifcxml$/i;
const HEAD = 64 * 1024;

const IFCXML_MESSAGE = 'ifcXML(.ifcxml) 파일은 지원하지 않습니다. 작성 프로그램에서 IFC(STEP, .ifc) 형식으로 다시 내보내 여십시오.';
const NO_DECOMPRESSION = '이 브라우저는 압축 풀기(DecompressionStream)를 지원하지 않습니다. 압축을 푼 .ifc 파일을 여십시오.';

/** 파일 이름(바깥 글)을 알림 글에 넣을 때 방향 글자를 가둔다(kernel archive와 같은 꼴) */
const isolated = (s: string): string => (s ? `⁨${bidiEdges(s)}⁩` : s);

function isJunk(name: string): boolean {
  const base = name.split('/').pop() ?? '';
  return name.endsWith('/') || name.startsWith('__MACOSX/') || base.startsWith('._') || !base;
}

/** ZIP 항목 크기 순위: 목록의 풀린 크기는 압축 크기로 나올 수 있을 때만 믿는다(kernel zipRank와 같은 생각) */
function zipRank(e: ZipEntry): number {
  const c = e.compressedSize;
  if (e.method === 0) return c;
  if (e.method !== 8) return e.size;
  return e.size >= c - 5 * Math.ceil(c / 65535) - 8 && e.size <= maxInflatedSize(c) ? e.size : c;
}

/** 앞 64 KiB로 계속 풀지(IFC 글·압축이면 끝까지, 그 밖은 앞부분만으로 거절이 정해진다) */
function worthUnpacking(head: Uint8Array): boolean {
  const k = sniffContainer(head);
  return k === 'step' || k === 'gzip' || k === 'zip';
}

function needDecompression(): void {
  if (typeof DecompressionStream === 'undefined') throw new IfcOpenError('no-decompression', NO_DECOMPRESSION);
}

/** gzip·ZIP(.ifczip)이면 풀어 IFC 글 바이트를 꺼낸다(겹친 압축은 세 겹까지). 압축이 아니면 그대로 */
export async function unpackIfc(input: Uint8Array, onProgress?: (fraction: number) => void): Promise<UnpackedIfc> {
  const out: UnpackedIfc = { bytes: input, containers: [], packedSize: input.length, warnings: [] };
  for (let depth = 0; depth < 3; depth++) {
    const kind = sniffContainer(out.bytes.subarray(0, HEAD));
    if (kind === 'gzip') {
      needDecompression();
      out.containers.push('gzip');
      try {
        out.bytes = await inflate(out.bytes, 'gzip', { onProgress, sizeHint: gzipSizeHint(out.bytes), accept: worthUnpacking });
      } catch (e) {
        if (!(e instanceof InflateStopped)) throw e;
        out.bytes = e.head;
      }
      continue;
    }
    if (kind !== 'zip') return out;
    out.containers.push('zip');
    const entries = zipEntries(out.bytes).filter((e) => !isJunk(e.name));
    const plain = entries.filter((e) => IFC_RE.test(e.name.trim()));
    const packed = entries.filter((e) => PACKED_RE.test(e.name.trim()));
    const cands = (plain.length ? plain : packed).slice().sort((a, b) => zipRank(b) - zipRank(a));
    if (!cands.length) {
      if (entries.some((e) => XML_RE.test(e.name.trim()))) throw new IfcOpenError('ifcxml', IFCXML_MESSAGE);
      // 앱이 문장 전체를 화면 언어로 옮기므로(client.ts openErrorText) 조각을 잇지 않고 문장마다 따로 쓴다
      const names = entries.map((e) => e.name);
      const list = names.slice(0, 6).map(isolated).join(', ');
      throw new IfcOpenError(
        'zip-no-ifc',
        !names.length
          ? 'ZIP 안에 IFC 파일(.ifc)이 없습니다. 빈 ZIP입니다.'
          : names.length > 6
            ? `ZIP 안에 IFC 파일(.ifc)이 없습니다. 들어 있는 파일: ${list} 외 ${names.length - 6}개`
            : `ZIP 안에 IFC 파일(.ifc)이 없습니다. 들어 있는 파일: ${list}`,
      );
    }
    const pick = cands[0]!;
    if (cands.length > 1) {
      const rest = cands.slice(1).map((e) => isolated(e.name));
      out.warnings.push({
        code: 'zip-multiple',
        count: cands.length,
        message: `ZIP 안 IFC 파일 ${cands.length}개 가운데 가장 큰 ${isolated(pick.name)}을(를) 열었습니다(나머지: ${rest.slice(0, 5).join(', ')}${rest.length > 5 ? `, … +${rest.length - 5}` : ''}).`,
      });
    }
    // kernel zipEntryData의 STEP 안내 글이 나기 전에 IFC 글로 거른다
    if (pick.flags & 1) throw new IfcOpenError('zip-encrypted', `암호가 걸린 ZIP 항목(${isolated(pick.name)})은 열 수 없습니다. 암호를 풀고 다시 압축하거나 .ifc 파일을 여십시오.`);
    if (pick.method !== 0 && pick.method !== 8)
      throw new IfcOpenError('zip-method', `ZIP 압축 방식 ${pick.method}은(는) 지원하지 않습니다(저장·deflate만). 기본 설정으로 다시 압축하거나 .ifc 파일을 여십시오.`);
    if (pick.method === 8) needDecompression();
    out.entry = pick.name;
    try {
      out.bytes = await zipEntryData(out.bytes, pick, { onProgress, accept: worthUnpacking });
    } catch (e) {
      if (!(e instanceof InflateStopped)) throw e;
      out.bytes = e.head;
    }
  }
  return out;
}

/**
 * IFC 파일을 연다. 바이트는 ArrayBuffer(또는 Uint8Array) — 복사하지 않고 그대로 색인한다.
 * 실패는 IfcOpenError(code), 압축 풀기 중 손상·크기 초과는 kernel archive의 일반 오류 글 그대로
 */
export async function openIfc(input: ArrayBuffer | Uint8Array, opts: OpenIfcOptions = {}): Promise<OpenedIfc> {
  const raw = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!raw.length) throw new IfcOpenError('empty', '빈 파일입니다.');
  const up = await unpackIfc(raw, opts.onProgress && ((f) => opts.onProgress!('unpack', f)));
  const bytes = up.bytes;
  const kind = sniffContainer(bytes.subarray(0, HEAD));
  if (kind === 'empty') throw new IfcOpenError('empty', up.containers.length ? '압축을 푼 내용이 비어 있습니다.' : '빈 파일입니다.');
  if (kind === 'xml') throw new IfcOpenError('ifcxml', IFCXML_MESSAGE);
  if (kind !== 'step') throw new IfcOpenError('not-ifc', 'IFC 파일이 아닙니다(파일 첫머리에 ISO-10303-21 표시가 없습니다). .ifc 또는 .ifczip 파일을 여십시오.');

  const file = new StepFile(bytes, {
    cacheLimit: opts.cacheLimit,
    compact: opts.compact,
    onProgress: opts.onProgress && ((f) => opts.onProgress!('index', f)),
    decodeRaw: ifcRawDecoder(bytes),
  });
  if (!file.count) throw new IfcOpenError('no-data', 'IFC 파일에 엔터티(DATA 구역)가 없습니다. 파일이 잘렸거나 비어 있을 수 있습니다.');

  const warnings = up.warnings;
  let picked: { id: SchemaId; warning?: string };
  try {
    picked = schemaIdFromHeader(file.header.schemas);
  } catch (e) {
    throw new IfcOpenError('schema-unsupported', (e as Error).message);
  }
  if (picked.warning) warnings.push({ code: file.header.schemas.length ? 'schema-alias' : 'schema-missing', message: picked.warning });
  let schema: SchemaApi;
  try {
    schema = await (opts.loadSchema ?? loadSchema)(picked.id);
  } catch (e) {
    const unsupported = e instanceof SchemaError && e.code === 'unsupported';
    throw new IfcOpenError(unsupported ? 'schema-unsupported' : 'schema-unavailable', (e as Error).message);
  }
  if (file.truncated) warnings.push({ code: 'truncated', message: '파일이 끝까지 오지 않았습니다(잘린 파일). 읽은 데까지만 보여 줍니다.' });
  if (file.skipped) warnings.push({ code: 'skipped', count: file.skipped, message: `문법 오류로 건너뛴 문장이 ${file.skipped}개 있습니다.` });
  return {
    store: createStore(file, schema),
    schemaId: picked.id,
    warnings,
    containers: up.containers,
    entry: up.entry,
    packedSize: up.packedSize,
  };
}
