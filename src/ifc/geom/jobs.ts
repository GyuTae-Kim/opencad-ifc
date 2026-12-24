/**
 * 제품 작업들 → GeometryBatch.
 * - 항목을 그물로 만들고(items.ts), 개구부를 빼고(boolean/openings.ts), 색이 같은 조각을 합쳐 장면 좌표로 굽는다.
 * - 개구부가 없는 제품의 IfcMappedItem은 (IfcRepresentationMap, 스타일)마다 그물 하나를 만들어 여러 제품이 행렬로 나눠 쓴다
 *   (GeometryPiece.matrix, 같은 MeshBuffer.key). 공유 그물은 처음 쓰는 배치에만 싣는다 — 화면은 배치를 넘어 들고 있어야 한다.
 *   거울 행렬(행렬식 < 0)은 감기가 뒤집혀 굽는 쪽으로 보낸다.
 * - 던지지 않는다: 읽지 못한 항목은 경고(code)와 함께 건너뛰고 status를 partial·failed로 남긴다.
 * - 여러 워커가 나눠 만들 때(74차 — worker/crew.ts)는 again을 준다. 혼자 만든 것과 다를 수 있는 제품은 묶음에 넣지 않고 again에 번호만
 *   적는다: 시간 한도에 닿거나 그 밖의 경고가 난 것과, 경고를 내며 만든 단면·곡선·사상을 함께 쓴 것(util.ts Geo.unsure).
 *   부르는 쪽이 나중에 하나에게 차례대로 다시 만들게 한다. 묶음에 넣은 제품은 혼자 만들 때도 한도에 닿지 않는다:
 *   혼자일 때는 처음 쓰는 제품이 사상의 그물을 만드는 시간을 내는데, 여기서는 이미 만든 것을 꺼내 써도 그 시간을 낸 것으로 친다.
 */
import type { EntityStore, ExpressId, GeometryBatch, GeometryPiece, ProductGeometry, ProductJob, Rgba } from '../../contracts';
import { identity, mul, type M4, transformPoint, type V3 } from '../../kernel/math';
import { applyOpenings } from './boolean/openings';
import { evalItem, type ItemMesh, mappedInfo } from './items';
import { bounds, isWatertight, mainTint, paintVertices, TriMesh, transformMesh } from './mesh';
import { Packer } from './pack';
import { det3 } from './placement';
import { classColor, DEFAULT_COLOR, hasFaceColours, itemStyle, layerColor, partColor, partNames } from './styles';
import { Geo, type GeoCaches, type GeomOptions, newCaches, now } from './util';

interface MapMesh {
  mesh: TriMesh;
  closed: boolean;
  lo: V3;
  hi: V3;
  /** 면마다 색이 다른 그물이면 가장 넓게 쓴 색 */
  main?: Rgba;
}

interface Made {
  mm: MapMesh | null;
  /** 싣는 열쇠. 덜 만든 것은 온전한 것과 다른 열쇠(CUT 꼴)를 쓴다 */
  key: string;
  /** 만드는 데 든 시간(ms) */
  ms: number;
  /** 시간이 모자라 덜 만들었으면, 만들기 시작할 때 제품에 남아 있던 시간(ms) */
  cut?: number;
}

/** 덜 만든 사상 그물의 열쇠: rm<사상>!<남아 있던 시간>:… */
const CUT = /^rm\d+!/;

interface Session {
  caches: GeoCaches;
  mapMeshes: Map<string, Made>;
  /** 이미 어느 배치에 실은 공유 그물 */
  emitted: Set<string>;
  seq: number;
}

const sessions = new WeakMap<EntityStore, Session>();

function sessionOf(store: EntityStore): Session {
  let s = sessions.get(store);
  if (!s) sessions.set(store, (s = { caches: newCaches(), mapMeshes: new Map(), emitted: new Set(), seq: 0 }));
  return s;
}

/** 저장소의 형상 캐시와 「실은 공유 그물」 기록을 버린다(모형 다시 열기·취소 뒤) */
export function resetGeometrySession(store: EntityStore): void {
  sessions.delete(store);
}

/** 공유 그물의 열쇠면 그 IfcRepresentationMap, 아니면 0 */
export function sharedMap(key: string): ExpressId {
  return key.startsWith('rm') ? parseInt(key.slice(2), 10) : 0;
}

/** 「실은 공유 그물」 기록만 버린다: 다음 묶음은 쓰는 공유 그물을 모두 싣는다(만든 그물은 그대로 다시 쓴다) */
export function resendShared(store: EntityStore): void {
  sessions.get(store)?.emitted.clear();
}

const budgetOf = (ctx: GeomOptions): number => ctx.budgetMs ?? 50;
/** 시간을 잴 때마다의 흔들림보다 넉넉한 몫(제품당 시간의). 이보다 적은 차이는 같은 시간으로 본다 */
const SPARE = 0.1;

/** jobs는 차례로 꺼내 쓴다(부르는 쪽이 시간을 보고 그만 줄 수 있다) */
export function buildProducts(store: EntityStore, jobs: Iterable<ProductJob>, ctx: GeomOptions, again?: ExpressId[]): GeometryBatch {
  const session = sessionOf(store);
  const packer = new Packer(ctx.edges !== false);
  const products: ProductGeometry[] = [];
  const warnings: GeometryBatch['warnings'] = [];
  const pending = new Set<string>();
  for (const job of jobs) {
    const g = new Geo(store, ctx, session.caches);
    // 나눠 만들 때는 한도에 거의 닿은 것까지 다시 보게 조금 줄인다
    g.deadline = now() + budgetOf(ctx) * (again ? 1 - SPARE : 1);
    const before = packer.size;
    for (const w of job.warnings ?? []) g.warn(w.code, w.detail);
    let pg: ProductGeometry;
    try {
      pg = buildOne(g, job, session, packer, pending, !!again);
    } catch (e) {
      g.warn('exception', (e as Error).message);
      pg = { id: job.id, pieces: [], bbox: new Float32Array(6), status: 'failed' };
    }
    if (again && g.unsure) {
      again.push(job.id);
      // 이 제품의 그물과 덜 만든 사상 그물은 버리고, 뒤의 제품도 쓸 수 있는 사상 그물은 남긴다. 경고를 내며 만든 사상을 쓰는 것은 모두 again에 든다
      packer.drop(before, (key) => key.startsWith(`${job.id}:`) || CUT.test(key) || session.caches.odd.has(key));
      continue;
    }
    products.push(pg);
    for (const w of g.warnings) warnings.push(w.detail ? { id: job.id, code: w.code, detail: w.detail } : { id: job.id, code: w.code });
  }
  for (const k of pending) session.emitted.add(k);
  return { model: ctx.model ?? 0, seq: session.seq++, meshes: packer.finish(), products, warnings };
}

interface Colored extends ItemMesh {
  color: Rgba;
  style?: ExpressId;
  from: ExpressId[];
}

function colorKey(c: Rgba): string {
  return c.map((x) => Math.round(x * 1000)).join(',');
}

function buildOne(g: Geo, job: ProductJob, session: Session, packer: Packer, pending: Set<string>, shared: boolean): ProductGeometry {
  const store = g.store;
  const k = g.opts.lengthToMetre > 0 ? g.opts.lengthToMetre : 1;
  const colors = new Map(job.colors);
  const pieces: GeometryPiece[] = [];
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  const grow = (p: V3) => {
    for (let a = 0; a < 3; a++) {
      if (p[a]! < lo[a]!) lo[a] = p[a]!;
      if (p[a]! > hi[a]!) hi[a] = p[a]!;
    }
  };
  const hosts: Colored[] = [];
  let missing = 0;
  const instancing = job.openings.length === 0 && !g.opts.apart;

  /** 사상 안쪽 항목의 부분 재질 색(창틀·유리). 부분이 아니면 물려받은 색 */
  const partOr = (it: ExpressId, inherited: Rgba): Rgba => {
    const c = partColor(store, job.id, it);
    return c === undefined ? inherited : (c ?? layerColor(store, [it]) ?? classColor(store, job.id));
  };

  /** 사상 항목을 공유 그물 조각들로. styled = 물려받은 색이 감싼 사상 항목의 스타일(재질보다 먼저). 굽기로 보내야 하면 false */
  const instance = (item: ExpressId, parent: M4, inherited: Rgba, styled: boolean, depth: number): boolean => {
    if (depth > 8) return false;
    const info = mappedInfo(g, item);
    if (!info) return false;
    const M = mul(parent, info.m);
    if (!(det3(M) > 0) || !(det3(job.world) > 0)) return false;
    const groups = new Map<string, { items: ExpressId[]; style?: ExpressId; color: Rgba }>();
    for (const it of info.items) {
      const own = itemStyle(store, it);
      if (store.typeName(it) === 'IFCMAPPEDITEM') {
        const c = own?.color ?? (styled ? inherited : partOr(it, inherited));
        if (!instance(it, M, c, styled || !!own, depth + 1)) bake(it, M, c, styled || !!own, own?.style);
        continue;
      }
      const color = own?.color ?? (styled ? inherited : partOr(it, inherited));
      // 묶음은 사상 안의 값(스타일·부분 이름)으로만 나눈다 — 같은 키의 그물은 어느 제품에서나 같은 항목이다.
      // 면마다 색이 다른 면 모임은 따로 두고, 색 번호가 없는 면의 색까지 키에 넣는다
      const names = partNames(store, it);
      const key = hasFaceColours(store, it) ? `f${it}:${colorKey(color)}` : own ? `s${own.style}` : names ? `p${JSON.stringify(names)}` : 'w';
      let gr = groups.get(key);
      if (!gr) groups.set(key, (gr = { items: [], color, ...(own ? { style: own.style } : {}) }));
      gr.items.push(it);
    }
    for (const [key, gr] of groups) {
      const meshKey = `rm${info.map}:${key}`;
      const start = now();
      const left = g.deadline - start;
      let made = session.mapMeshes.get(meshKey);
      // 앞의 제품이 제 형상에 시간을 써 덜 만든 것은 시간이 더 있는 제품이 다시 만든다(74차 — 전에는 나머지 제품이 모두 덜 만든 것을 말없이
      // 함께 썼다). 앞보다 시간이 뚜렷이 많을 때만 다시 하므로, 한도 안에 만들 수 없는 것을 제품마다 되풀이하지 않는다
      if (made?.cut !== undefined && left > made.cut + budgetOf(g.opts) * SPARE) made = undefined;
      if (!made) {
        const before = g.fresh();
        const { late } = g;
        g.late = false;
        const m = new TriMesh();
        let anyOpen = false;
        for (const it of gr.items)
          for (const p of evalItem(g, it)) {
            m.append(p.mesh);
            if (p.open) anyOpen = true;
          }
        let mm: MapMesh | null = null;
        if (m.triangleCount) {
          const [l, h] = bounds(m.p);
          const main = mainTint(m);
          mm = { mesh: m, closed: !anyOpen && isWatertight(m.p, m.i), lo: l, hi: h, ...(main ? { main } : {}) };
        }
        made = { mm, key: g.late ? meshKey.replace(':', `!${left}:`) : meshKey, ms: now() - start, ...(g.late ? { cut: left } : {}) };
        session.mapMeshes.set(meshKey, made);
        g.late ||= late;
        g.keep(meshKey, before);
      } else {
        g.reuse(meshKey);
        if (shared) g.deadline -= made.ms;
      }
      const { mm, key: sentKey } = made;
      if (!mm) {
        g.warn('mapped-empty', `#${info.map}`);
        continue;
      }
      // 공유 그물은 미터로 줄여 싣고, 행렬은 world × M × S(1/k)
      const matrix = mul(mul(job.world, M), scaleMatrix(1 / k));
      if (!session.emitted.has(sentKey) && !pending.has(sentKey)) {
        const v = mm.main ? paintVertices(mm.mesh, gr.color) : null;
        packer.add(sentKey, v?.mesh ?? mm.mesh, mm.closed, k, v?.colors);
        pending.add(sentKey);
      }
      const piece: GeometryPiece = { mesh: sentKey, matrix, color: mm.main ?? gr.color };
      if (gr.style) piece.style = gr.style;
      pieces.push(piece);
      for (let c = 0; c < 8; c++) grow(transformPoint(matrix, [(c & 1 ? mm.hi[0] : mm.lo[0]) * k, (c & 2 ? mm.hi[1] : mm.lo[1]) * k, (c & 4 ? mm.hi[2] : mm.lo[2]) * k]));
    }
    return true;
  };

  /** 항목을 구워 제품 국소 조각으로(styled = color가 항목·감싼 사상의 스타일 — 부분 재질보다 먼저) */
  const bake = (item: ExpressId, m: M4 | null, color: Rgba, styled: boolean, style?: ExpressId) => {
    const parts = evalItem(g, item);
    for (const p of parts) {
      let c = color;
      let st = style;
      const chain = p.colorChain ?? [];
      const own = chain.map((ci) => itemStyle(store, ci)).find((x) => x);
      if (own) {
        c = own.color;
        st = own.style;
      } else if (!styled) {
        const part = chain.find((ci) => partColor(store, job.id, ci) !== undefined);
        if (part) c = partOr(part, color);
      }
      hosts.push({ mesh: m ? transformMesh(p.mesh, m) : p.mesh, prism: m ? null : (p.prism ?? null), color: c, from: [item, ...chain], ...(st ? { style: st } : {}), ...(p.open ? { open: true } : {}) });
    }
    return parts.length;
  };

  for (const item of job.items) {
    if (!store.has(item)) {
      missing++;
      g.warn('missing-item', `#${item}`);
      continue;
    }
    const color = colors.get(item) ?? DEFAULT_COLOR;
    const own = itemStyle(store, item);
    if (instancing && store.typeName(item) === 'IFCMAPPEDITEM' && instance(item, identity(), color, !!own, 0)) continue;
    bake(item, null, color, !!own, own?.style);
  }

  if (job.openings.length && hosts.length) {
    const inputs = job.openings.map((o) => ({ parts: o.items.flatMap((it) => evalItem(g, it, true)), rel: o.rel }));
    applyOpenings(g, hosts, inputs, Math.max(g.eps, job.blur ?? 0));
  }

  // 색이 같은 조각을 하나로 합쳐 장면 좌표로 굽는다
  const byColor = new Map<string, { mesh: TriMesh; color: Rgba; style?: ExpressId; open: boolean; from: ExpressId[] }>();
  for (const h of hosts) {
    if (!h.mesh.triangleCount) continue;
    // 면마다 색이 다른 그물은 따로 둔다
    const key = h.mesh.tint || g.opts.apart ? `f${byColor.size}` : colorKey(h.color);
    let e = byColor.get(key);
    if (!e) byColor.set(key, (e = { mesh: new TriMesh(), color: h.color, open: false, from: h.from, ...(h.style ? { style: h.style } : {}) }));
    e.mesh.append(h.mesh);
    if (h.open) e.open = true;
  }
  let n = 0;
  for (const e of byColor.values()) {
    const closed = !e.open && isWatertight(e.mesh.p, e.mesh.i);
    const scene = transformMesh(e.mesh, job.world);
    const key = `${job.id}:${n++}`;
    const main = mainTint(scene);
    const v = main ? paintVertices(scene, e.color) : null;
    packer.add(key, v?.mesh ?? scene, closed, 1, v?.colors);
    const piece: GeometryPiece = { mesh: key, color: main ?? e.color };
    if (e.style) piece.style = e.style;
    if (g.opts.apart) piece.from = e.from;
    pieces.push(piece);
    const [l, h] = bounds(scene.p);
    grow(l);
    grow(h);
  }
  const bbox = new Float32Array(6);
  if (pieces.length) bbox.set([lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]]);
  const status: ProductGeometry['status'] = !pieces.length ? (job.items.length ? 'failed' : 'ok') : g.warnings.length || missing ? 'partial' : 'ok';
  return { id: job.id, pieces, bbox, status };
}

function scaleMatrix(s: number): M4 {
  const m = identity();
  m[0] = m[5] = m[10] = s;
  return m;
}

