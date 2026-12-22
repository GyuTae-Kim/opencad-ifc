/**
 * 앞 판에만 있는 요소(빠진 것)를 3D 보기에 옅게 얹는 층(41차 — 앞 판과 비교). compareview.ts와 함께 나눠 받는다.
 * 앞 판의 워커가 그 요소들의 형상만 만들어 옮겨 오고(두 모형의 형상을 통째로 들지 않는다), 모형 전체가 옮겨진 파일이면 그만큼 옮겨 지금 모형의 자리에 놓는다.
 *
 * - 붉은 반투명 면과 점선 모서리로 그린다(색만으로 가르지 않는다). 지금 모형의 형상 모음(SceneBuilder)에 넣지 않으므로 저장·일람표·검사·DXF·숨기기·격리·선택에 들지 않고,
 *   고르기·측정에서 빼고(pickable) 전체 보기의 범위에도 넣지 않는다(fit)
 * - 실(IfcSpace)은 방을 통째로 채워 다른 것을 가리므로 목록에서 누를 때만 보인다(지금 모형의 실도 처음부터 숨어 있다)
 */
import type { Box3, CameraState, LineSet3d, Mesh3d, Viewer3d } from 'opencad-viewer3d';
import type { ExpressId, GeometryBatch, Rgba } from '../contracts';
import { mul, transformPoint } from '../kernel/math';
import type { ModelClient } from './client';
import { SceneBuilder } from './scene';
import { spin, undo, type Motion, type P3 } from './wholemove';

export const GONE_COLOR: Rgba = [0.84, 0.16, 0.2, 1];
const FAINT = 0.2;
const CLEAR = 0.6;
/** 한 번에 옮겨 오는 요소 수(사이사이 취소할 수 있다) */
const CHUNK = 50;

/** 장면에 더 얹는 것 */
export interface Extra {
  meshes: Mesh3d[];
  lines: LineSet3d[];
}

export interface GoneHost {
  viewer(): Viewer3d | null;
  /** 장면에 얹거나(null이면) 걷는다. 그 뒤 dress가 다시 불린다 */
  stage(extra: Extra | null): void;
  /** 3D 보기에 일부만 남겼을 때 함께 남길 빠진 것(모두 보고 있으면 null) */
  only(): ReadonlySet<ExpressId> | null;
}

/** 요소마다의 묶음 id(그물 여럿과 모서리 하나)와 가운데(장면 좌표) */
type Parts = { ids: string[]; room: boolean; at: P3 | null };

/** 바깥쪽에서 볼 때 정면에서 비켜 서는 각 */
const ASIDE = Math.PI / 5;
/** at에 있는 것이 모형 너머에 있으면 카메라를 바깥쪽으로 가장 적게 돌린 방위각(건물 뒤쪽 벽을 누르면 앞쪽 벽에 가려 아무것도 보이지 않는다). 가운데 가까이 있거나 거의 위·아래에서 보면 그대로 */
export function facing(cam: Pick<CameraState, 'yaw' | 'pitch'>, at: P3, box: Box3): number {
  const [x, y] = [0, 1].map((k) => at[k]! - (box.min[k]! + box.max[k]!) / 2) as [number, number];
  const size = Math.hypot(box.max[0] - box.min[0], box.max[1] - box.min[1]);
  if (!(Math.hypot(x, y) > size / 8) || Math.abs(cam.pitch) > Math.PI / 3) return cam.yaw;
  const off = Math.atan2(x, -y) - cam.yaw;
  const turn = Math.atan2(Math.sin(off), Math.cos(off));
  return Math.abs(turn) <= Math.PI / 3 ? cam.yaw : cam.yaw + turn - Math.sign(turn) * ASIDE;
}

/** 앞 판의 형상 원점(모형 좌표 m): 여기서 본 좌표를 돌리기만 하면 지금 모형의 장면 좌표가 되는 점 */
export function sourceShift(shift: P3, m: Motion | undefined): P3 {
  if (!m || m.still) return shift;
  const p = spin(undo(m).r, shift[0] - m.to[0], shift[1] - m.to[1], shift[2] - m.to[2]);
  return [p[0] + m.from[0], p[1] + m.from[1], p[2] + m.from[2]];
}

export class GoneLayer {
  private readonly parts = new Map<ExpressId, Parts>();
  /** 보이는지(「빠진 것 보기」) */
  on = false;
  /** 목록에서 누른 것 */
  private picked: ExpressId = 0;
  /** 마지막에 건 보이기(같으면 다시 걸지 않는다) */
  private dressed = '';

  constructor(private readonly host: GoneHost) {}

  /** 형상을 옮겨 왔는지 */
  get ready(): boolean {
    return this.parts.size > 0;
  }
  /** 형상이 있는 빠진 것의 수 */
  get count(): number {
    return [...this.parts.values()].filter((p) => p.ids.length).length;
  }
  has(id: ExpressId | undefined): boolean {
    return !!id && !!this.parts.get(id)?.ids.length;
  }

  /** ids의 형상을 앞 판에서 옮겨 와 장면에 얹는다. 멈췄으면 false */
  async load(client: ModelClient, ids: readonly ExpressId[], rooms: ReadonlySet<ExpressId>, shift: P3, m: Motion | undefined | ((id: ExpressId) => Motion | undefined), progress: (f: number) => void, stopped: () => boolean): Promise<boolean> {
    // 동마다 다르게 옮겨졌으면(42차) 이동이 같은 것끼리 따로 옮겨 온다
    const sets = new Map<Motion | undefined, { ids: ExpressId[]; b: SceneBuilder }>();
    for (const id of ids) {
      const own = typeof m === 'function' ? m(id) : m;
      const set = sets.get(own) ?? { ids: [], b: new SceneBuilder(0) };
      sets.set(own, set);
      set.ids.push(id);
    }
    let done = 0;
    for (const [own, set] of sets) {
      const from = sourceShift(shift, own);
      for (let i = 0; i < set.ids.length; i += CHUNK) {
        const some = set.ids.slice(i, i + CHUNK);
        const batch = await client.query<GeometryBatch>({ q: 'meshes', ids: Uint32Array.from(some), shift: from });
        if (stopped()) return false;
        set.b.add(batch);
        progress((done += some.length) / ids.length);
      }
    }
    this.parts.clear();
    this.picked = 0;
    const extra: Extra = { meshes: [], lines: [] };
    for (const [own, set] of sets) this.lay(extra, set.ids, set.b, own, rooms);
    this.on = true;
    this.host.stage(extra.meshes.length ? extra : null);
    return true;
  }

  /** 옮겨 온 형상 b를 이동 m만큼 옮겨 extra에 놓는다 */
  private lay(extra: Extra, ids: readonly ExpressId[], b: SceneBuilder, m: Motion | undefined, rooms: ReadonlySet<ExpressId>): void {
    const r = m && !m.still ? m.r : null;
    const turn = r && Float64Array.from([r[0]!, r[1]!, r[2]!, 0, r[3]!, r[4]!, r[5]!, 0, r[6]!, r[7]!, r[8]!, 0, 0, 0, 0, 1]);
    const meshes = new Map(b.meshes.map((x) => [x.id, x]));
    for (const id of ids) {
      const own: string[] = [];
      const seg: number[] = [];
      for (const name of b.meshesOf(id)) {
        const { edges, colors: _colors, closed: _closed, ...mesh } = meshes.get(name)!;
        const at = turn ? (mesh.matrix ? mul(turn, mesh.matrix) : turn) : mesh.matrix;
        own.push(`gone:${name}`);
        extra.meshes.push({ ...mesh, id: `gone:${name}`, group: `gone:${id}`, color: GONE_COLOR, triangleEdges: false, fit: false, ...(at ? { matrix: at } : {}) });
        const o = mesh.origin ?? [0, 0, 0];
        for (let i = 0; edges && i < edges.length; i += 3) {
          const p: P3 = [edges[i]! + o[0], edges[i + 1]! + o[1], edges[i + 2]! + o[2]];
          seg.push(...(at ? transformPoint(at, p) : p));
        }
      }
      if (seg.length) {
        const origin = seg.slice(0, 3) as P3;
        own.push(`gone:${id}:line`);
        extra.lines.push({ id: `gone:${id}:line`, positions: Float32Array.from(seg, (v, i) => v - origin[i % 3]!), origin, color: GONE_COLOR, dashed: true, width: 1.5, fit: false });
      }
      const mid = (k: number): number => {
        let [lo, hi] = [Infinity, -Infinity];
        for (let i = k; i < seg.length; i += 3) [lo, hi] = [Math.min(lo, seg[i]!), Math.max(hi, seg[i]!)];
        return (lo + hi) / 2;
      };
      this.parts.set(id, { ids: own, room: rooms.has(id), at: seg.length ? [mid(0), mid(1), mid(2)] : null });
    }
  }

  show(on: boolean): void {
    this.on = on;
    this.picked = 0;
    this.dress();
  }

  /** 목록에서 누른 것(0이면 없음)을 또렷하게 하고 그리로 간다 */
  go(id: ExpressId): void {
    if (this.picked === id) return;
    this.picked = id;
    this.dress();
    const v = this.host.viewer();
    if (!v || !this.on || !this.has(id)) return;
    const { ids, at } = this.parts.get(id)!;
    const cam = v.getCamera();
    const yaw = at ? facing(cam, at, v.fitBounds) : cam.yaw;
    if (yaw === cam.yaw) return void v.fitItems(ids);
    // 돌린 채로 맞춘 자리를 얻어 지금 자리에서 그리로 날아간다
    v.setCamera({ ...cam, yaw });
    void v.fitItems(ids, false);
    const to = v.getCamera();
    v.setCamera(cam);
    void v.flyTo(to);
  }

  /** 보이기와 겉모습을 건다(보이기가 바뀔 때마다 앱이 부른다. fresh는 장면을 다시 세워 앞에 건 것이 풀렸을 때) */
  dress(fresh = false): void {
    const v = this.host.viewer();
    if (!v || !this.parts.size) return;
    const only = this.host.only();
    const key = JSON.stringify([this.on, this.picked, only && [...only]]);
    if (!fresh && key === this.dressed) return;
    this.dressed = key;
    const looks: [string, { opacity: number; pickable: false }][] = [];
    for (const [id, { ids, room }] of this.parts)
      for (const name of ids) {
        const mine = id === this.picked;
        v.setItemVisible(name, this.on && (mine || (only ? only.has(id) : !room)));
        looks.push([name, { opacity: name.endsWith(':line') ? 1 : mine ? CLEAR : FAINT, pickable: false }]);
      }
    v.setItemLooks(looks);
  }

  clear(): void {
    if (this.parts.size) this.host.stage(null);
    this.parts.clear();
    this.on = false;
    this.picked = 0;
  }
}
