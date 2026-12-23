/**
 * 이진 STL 쓰기(순수, DOM 없음 — 54차). STL에는 단위·색·이름이 없다. 길이는 mm, 위쪽은 IFC 그대로 +Z로 적고, 원점에서 먼 모형에서 뺀 정수 m를 머리(80바이트)에 적는다.
 *
 * 삼각형은 장면 좌표(m)에서 float64로 셈한 뒤 mm의 float32로 줄인다. 거울 자리(행렬식 < 0)는 감는 방향을 뒤집어 바깥을 향하게 한다.
 * 3D 인쇄는 닫힌 입체여야 하므로, 닫히지 않은 요소를 형상 수량(53차 — solidgauge.ts)과 같은 판정으로 센다. 막지는 않는다.
 * 요소마다 제 껍질이고, 맞닿거나 겹친 요소를 하나로 합치지 않는다
 */
import type { Mesh3d } from 'opencad-viewer3d';
import type { ExpressId } from '../contracts';
import { shapeOf, trianglesOf } from './clashgeom';
import { type ModelItem, type Tick, triangles, type Written } from './glb';
import { closed } from './solidgauge';

export interface StlWritten extends Written {
  /** 닫히지 않은 요소(준 묶음의 차례와 요소) */
  open: { file: number; id: ExpressId }[];
}
/** 삼각형 하나가 50바이트. 이만큼씩 나눠 잡는다 */
const BLOCK = 65536;

export function* stlOf(files: readonly { items: readonly ModelItem[] }[], shift: readonly number[], tick: Tick = () => undefined): Generator<void, StlWritten> {
  let count = 0;
  let lost = 0;
  const open: StlWritten['open'] = [];
  const blocks: Uint8Array<ArrayBuffer>[] = [];
  let view = new DataView(new ArrayBuffer(0));
  let at = 0;
  const flush = (): void => void (at && blocks.push(new Uint8Array(view.buffer as ArrayBuffer, 0, at)));
  /** 같은 그물 하나로 된 요소(사상)는 닫힌 것도 같다. 배율이 다르면 다시 본다 */
  const known = new Map<object, Map<string, boolean>>();
  for (const [file, { items }] of files.entries())
    for (const item of items) {
      let bad = false;
      const kept: Mesh3d[] = [];
      for (const m of item.meshes) {
        const P = yield* trianglesOf(m);
        if (!P.length) continue;
        if (!P.every(Number.isFinite)) {
          bad = true;
          continue;
        }
        kept.push(m);
        const flip = !!m.matrix && det(m.matrix) < 0;
        for (let o = 0; o < P.length; o += 9) {
          if (at === view.byteLength) {
            flush();
            view = new DataView(new ArrayBuffer(50 * BLOCK));
            at = 0;
            yield;
          }
          const [b, c] = flip ? [6, 3] : [3, 6];
          const u = [P[o + b]! - P[o]!, P[o + b + 1]! - P[o + 1]!, P[o + b + 2]! - P[o + 2]!] as const;
          const v = [P[o + c]! - P[o]!, P[o + c + 1]! - P[o + 1]!, P[o + c + 2]! - P[o + 2]!] as const;
          const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const;
          const l = Math.hypot(...n) || 1;
          for (let k = 0; k < 3; k++) {
            view.setFloat32(at + k * 4, n[k]! / l, true);
            view.setFloat32(at + 12 + k * 4, P[o + k]! * 1000, true);
            view.setFloat32(at + 24 + k * 4, P[o + b + k]! * 1000, true);
            view.setFloat32(at + 36 + k * 4, P[o + c + k]! * 1000, true);
          }
          at += 50;
          count++;
        }
      }
      if (bad) lost++;
      if (kept.length) {
        const [m] = kept;
        const memo = kept.length === 1 && m!.matrix ? (known.get(m!.positions) ?? known.set(m!.positions, new Map()).get(m!.positions)!) : null;
        const key = memo ? Math.abs(det(m!.matrix!)).toPrecision(4) : '';
        let whole = memo?.get(key);
        if (whole === undefined) {
          const shape = yield* shapeOf(kept);
          whole = !!shape.solids.length && closed(shape);
          memo?.set(key, whole);
        }
        if (!whole) open.push({ file, id: item.id });
      }
      tick(item.meshes.reduce((s, m) => s + triangles(m), 0));
      yield;
    }
  flush();
  // 「solid」로 시작하면 글 STL로 읽는 프로그램이 있다
  const head = new Uint8Array(84);
  head.set(new TextEncoder().encode(`OpenCAD IFC, unit mm, Z up, add origin in m: ${shift.join(' ')}`).subarray(0, 80));
  new DataView(head.buffer).setUint32(80, count, true);
  return { parts: [head, ...blocks], bytes: 84 + 50 * count, lost, open };
}

function det(M: ArrayLike<number>): number {
  return M[0]! * (M[5]! * M[10]! - M[6]! * M[9]!) - M[4]! * (M[1]! * M[10]! - M[2]! * M[9]!) + M[8]! * (M[1]! * M[6]! - M[2]! * M[5]!);
}
