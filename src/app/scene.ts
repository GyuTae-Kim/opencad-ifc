/**
 * 형상 묶음(GeometryBatch) → 3D 뷰어 그물(Mesh3d)(순수, DOM·GL 없음 — 뷰어에는 앱이 넣는다).
 *
 * - MeshBuffer는 key로 한 번만 받고, 같은 key를 쓰는 조각(IfcMappedItem 사상 — 같은 문짝·창 여러 개)은 같은 배열을 가리키는
 *   Mesh3d를 행렬만 달리해 만든다. 뷰어 렌더러는 같은 배열을 한 번만 올리고 인스턴싱으로 그린다.
 * - 그물 id는 contracts 규칙대로 `${model}:${id}`이고, 한 제품의 둘째 조각부터 `${model}:${id}/${k}`이다(색이 다른 조각).
 * - 조각이 아직 오지 않은 MeshBuffer를 가리키면 그 key가 올 때까지 미뤄 둔다.
 */
import type { Mesh3d } from 'opencad-viewer3d';
import type { ExpressId, GeometryBatch, GeometryPiece, MeshBuffer, ModelId, ProductGeometry } from '../contracts';

export function meshId(model: ModelId, id: ExpressId, piece = 0): string {
  return piece ? `${model}:${id}/${piece}` : `${model}:${id}`;
}

/** 그물 id → [모형, 요소 id](우리 꼴이 아니면 null) */
export function parseMeshId(s: string): [ModelId, ExpressId] | null {
  const m = /^(\d+):(\d+)(?:\/\d+)?$/.exec(s);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

export interface ProductInfo {
  /** 이 제품의 그물 id들 */
  meshes: string[];
  bbox: Float32Array;
  status: ProductGeometry['status'];
}

/** 한 모형의 형상 모음(묶음을 받을 때마다 더한다) */
export class SceneBuilder {
  private readonly buffers = new Map<string, MeshBuffer>();
  /** 아직 오지 않은 MeshBuffer key → 기다리는 [제품, 조각 번호, 조각] */
  private readonly waiting = new Map<string, [ExpressId, number, GeometryPiece][]>();
  readonly products = new Map<ExpressId, ProductInfo>();
  readonly warnings: { id: ExpressId; code: string; detail?: string }[] = [];
  /** 형상을 만들지 못한 제품 */
  readonly failed: ExpressId[] = [];
  /** 모든 그물(뷰어 장면에 넣은 차례) */
  readonly meshes: Mesh3d[] = [];

  constructor(readonly model: ModelId) {}

  /** 묶음 하나를 더하고 새로 생긴 그물을 돌려준다(뷰어에 넣을 것) */
  add(batch: GeometryBatch): Mesh3d[] {
    const out: Mesh3d[] = [];
    for (const b of batch.meshes) {
      this.buffers.set(b.key, b);
      const w = this.waiting.get(b.key);
      if (w) {
        this.waiting.delete(b.key);
        for (const [id, k, piece] of w) out.push(this.make(id, k, piece, b));
      }
    }
    for (const p of batch.products) {
      const info: ProductInfo = this.products.get(p.id) ?? { meshes: [], bbox: p.bbox, status: p.status };
      info.bbox = p.bbox;
      info.status = p.status;
      this.products.set(p.id, info);
      if (p.status === 'failed') this.failed.push(p.id);
      p.pieces.forEach((piece, k) => {
        const id = meshId(this.model, p.id, k);
        info.meshes.push(id);
        const buf = this.buffers.get(piece.mesh);
        if (buf) out.push(this.make(p.id, k, piece, buf));
        else {
          const list = this.waiting.get(piece.mesh) ?? [];
          list.push([p.id, k, piece]);
          this.waiting.set(piece.mesh, list);
        }
      });
    }
    this.warnings.push(...batch.warnings);
    this.meshes.push(...out);
    return out;
  }

  /** 아직 MeshBuffer를 기다리는 조각 수(끝났는데 남으면 워커가 빠뜨린 것) */
  get pendingPieces(): number {
    let n = 0;
    for (const w of this.waiting.values()) n += w.length;
    return n;
  }

  /** 제품들을 정해진 차례로 다시 놓는다. 차례가 바뀌었으면 참(장면을 다시 세운다) */
  arrange(order: ArrayLike<ExpressId>): boolean {
    const rank = new Map<ExpressId, number>();
    for (let k = 0; k < order.length; k++) rank.set(order[k]!, k);
    const at = (id: ExpressId): number => rank.get(id) ?? order.length;
    const before = [...this.products];
    const after = [...before].sort((a, b) => at(a[0]) - at(b[0]));
    if (after.every((p, k) => p === before[k])) return false;
    this.products.clear();
    const seat = new Map<string, number>();
    for (const [id, info] of after) {
      this.products.set(id, info);
      for (const m of info.meshes) seat.set(m, seat.size);
    }
    this.meshes.sort((a, b) => seat.get(a.id)! - seat.get(b.id)!);
    this.failed.sort((a, b) => at(a) - at(b));
    this.warnings.sort((a, b) => at(a.id) - at(b.id));
    return true;
  }

  /** 제품의 그물 id(형상이 없으면 빈 배열) */
  meshesOf(id: ExpressId): readonly string[] {
    return this.products.get(id)?.meshes ?? [];
  }

  /** 그물 id의 그물(면적 측정 — 누른 면의 삼각형을 센다). 누를 때 한 번이라 따로 표를 두지 않고 찾는다 */
  mesh(id: string): Mesh3d | undefined {
    return this.meshes.find((m) => m.id === id);
  }

  /** 여러 제품을 감싸는 상자 [minX, minY, minZ, maxX, maxY, maxZ](형상이 없으면 null) */
  bounds(ids?: Iterable<ExpressId>): [number, number, number, number, number, number] | null {
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity] as [number, number, number, number, number, number];
    const take = (info: ProductInfo | undefined): void => {
      if (!info || info.bbox.length < 6 || !info.meshes.length) return;
      for (let i = 0; i < 3; i++) {
        b[i] = Math.min(b[i]!, info.bbox[i]!);
        b[i + 3] = Math.max(b[i + 3]!, info.bbox[i + 3]!);
      }
    };
    if (ids) for (const id of ids) take(this.products.get(id));
    else for (const info of this.products.values()) take(info);
    return b[0] <= b[3] ? b : null;
  }

  private make(id: ExpressId, k: number, piece: GeometryPiece, buf: MeshBuffer): Mesh3d {
    const m: Mesh3d = {
      id: meshId(this.model, id, k),
      positions: buf.positions,
      normals: buf.normals,
      indices: buf.indices,
      color: [piece.color[0], piece.color[1], piece.color[2], piece.color[3]],
      group: meshId(this.model, id),
    };
    if (buf.edges) m.edges = buf.edges;
    if (buf.colors) m.colors = buf.colors;
    if (buf.origin) m.origin = buf.origin;
    if (piece.matrix) m.matrix = piece.matrix;
    if (buf.closed) m.closed = true;
    // 닫힌 입체는 바깥 면만 그려도 된다 — 열린 면·얇은 판(형상 워커가 closed를 두지 않은 것)은 양면
    m.doubleSided = !buf.closed;
    return m;
  }
}
