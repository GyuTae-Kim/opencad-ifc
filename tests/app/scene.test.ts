import { describe, expect, it } from 'vitest';
import { buildFilter, condValue, halfFilled } from '../../src/app/filter';
import { SceneBuilder, meshId, parseMeshId } from '../../src/app/scene';
import { boxPlanes, planCutZ } from '../../src/app/section';
import { colorGroups } from '../../src/app/colorby';
import type { GeometryBatch, MeshBuffer } from '../../src/contracts';

const buf = (key: string, closed = true): MeshBuffer => ({
  key,
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
  normals: new Int8Array([0, 0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0]),
  indices: new Uint32Array([0, 1, 2]),
  closed,
});
const M = (tx: number) => Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, tx, 0, 0, 1]);

describe('SceneBuilder', () => {
  it('turns pieces into meshes with contract ids and shares arrays between mapped items', () => {
    const b = new SceneBuilder(1);
    const batch: GeometryBatch = {
      model: 1,
      seq: 0,
      meshes: [buf('door')],
      products: [
        { id: 11, pieces: [{ mesh: 'door', matrix: M(0), color: [1, 0, 0, 1] }], bbox: Float32Array.from([0, 0, 0, 1, 1, 0]), status: 'ok' },
        { id: 12, pieces: [{ mesh: 'door', matrix: M(5), color: [1, 0, 0, 1] }, { mesh: 'door', color: [0, 0, 1, 0.4] }], bbox: Float32Array.from([5, 0, 0, 6, 1, 0]), status: 'partial' },
      ],
      warnings: [{ id: 12, code: 'boolean', detail: 'opening skipped' }],
    };
    const out = b.add(batch);
    expect(out.map((m) => m.id)).toEqual(['1:11', '1:12', '1:12/1']);
    expect(out[0]!.positions).toBe(out[1]!.positions); // 같은 배열 — 뷰어가 한 번만 올린다
    expect(out[1]!.matrix![12]).toBe(5);
    expect(out[2]!.color[3]).toBe(0.4);
    expect(out[0]!.closed).toBe(true);
    expect(b.meshesOf(12)).toEqual(['1:12', '1:12/1']);
    expect(b.warnings).toHaveLength(1);
    expect(b.bounds([11, 12])).toEqual([0, 0, 0, 6, 1, 0]);
  });

  it('waits for a mesh buffer that arrives in a later batch', () => {
    const b = new SceneBuilder(2);
    expect(b.add({ model: 2, seq: 0, meshes: [], products: [{ id: 5, pieces: [{ mesh: 'k', color: [1, 1, 1, 1] }], bbox: new Float32Array(6), status: 'ok' }], warnings: [] })).toEqual([]);
    expect(b.pendingPieces).toBe(1);
    const late = b.add({ model: 2, seq: 1, meshes: [buf('k', false)], products: [], warnings: [] });
    expect(late.map((m) => m.id)).toEqual(['2:5']);
    expect(late[0]!.doubleSided).toBe(true);
    expect(b.pendingPieces).toBe(0);
  });

  // 31차: 면마다 색이 다른 그물(IfcIndexedColourMap)
  it('hands vertex colours to the viewer and leaves other meshes without them', () => {
    const colors = Float32Array.from([1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1]);
    const b = new SceneBuilder(1);
    const pieces = [{ mesh: 'a', color: [1, 0, 0, 1] as [number, number, number, number] }, { mesh: 'b', color: [0, 1, 0, 1] as [number, number, number, number] }];
    const out = b.add({ model: 1, seq: 0, meshes: [{ ...buf('a'), colors }, buf('b')], products: [{ id: 7, pieces, bbox: new Float32Array(6), status: 'ok' }], warnings: [] });
    expect(out.map((m) => m.colors)).toEqual([colors, undefined]);
  });

  // 74차: 형상을 나눠 만들 때 뒤늦게 다시 만든 제품도 늘 같은 자리에 놓는다
  it('puts late products back into the given order, piece by piece', () => {
    const b = new SceneBuilder(1);
    const one = (id: number, status: 'ok' | 'failed', pieces = 1) => ({ id, pieces: Array.from({ length: pieces }, () => ({ mesh: 'a', color: [1, 0, 0, 1] as [number, number, number, number] })), bbox: new Float32Array(6), status });
    b.add({ model: 1, seq: 0, meshes: [buf('a')], products: [one(4, 'ok', 2), one(9, 'failed', 0), one(6, 'ok')], warnings: [{ id: 9, code: 'x' }] });
    b.add({ model: 1, seq: 1, meshes: [], products: [one(5, 'failed', 0), one(3, 'ok', 2)], warnings: [{ id: 3, code: 'late' }] });
    expect(b.arrange([3, 4, 5, 6, 9])).toBe(true);
    expect(b.meshes.map((m) => m.id)).toEqual(['1:3', '1:3/1', '1:4', '1:4/1', '1:6']);
    expect([[...b.products.keys()], b.failed, b.warnings.map((w) => w.id)]).toEqual([[3, 4, 5, 6, 9], [5, 9], [3, 9]]);
    // 이미 그 차례면 장면을 다시 세우지 않는다
    expect(b.arrange([3, 4, 5, 6, 9])).toBe(false);
  });

  it('records failed products', () => {
    const b = new SceneBuilder(1);
    b.add({ model: 1, seq: 0, meshes: [], products: [{ id: 9, pieces: [], bbox: new Float32Array(6), status: 'failed' }], warnings: [] });
    expect(b.failed).toEqual([9]);
    expect(b.bounds()).toBeNull();
  });

  it('parses mesh ids back to model and element', () => {
    expect(meshId(3, 42)).toBe('3:42');
    expect(meshId(3, 42, 2)).toBe('3:42/2');
    expect(parseMeshId('3:42/2')).toEqual([3, 42]);
    expect(parseMeshId('grid')).toBeNull();
  });
});

describe('search filters', () => {
  it('builds one filter or an and/or group and skips empty conditions', () => {
    expect(buildFilter([])).toBeNull();
    expect(buildFilter([{ k: 'attr', name: 'Name', op: '~', value: '  ' }])).toBeNull();
    expect(buildFilter([{ k: 'class', cls: 5, subtypes: true }])).toEqual({ k: 'class', cls: [5], subtypes: true });
    expect(
      buildFilter(
        [
          { k: 'prop', pset: 'Pset_WallCommon', prop: 'IsExternal', op: '=', value: 'true' },
          { k: 'storey', id: 4 },
        ],
        'or',
      ),
    ).toEqual({ k: 'or', of: [{ k: 'prop', pset: 'Pset_WallCommon', prop: 'IsExternal', op: '=', value: 'true' }, { k: 'storey', ids: [4] }] });
    expect(buildFilter([{ k: 'prop', pset: 'Q', prop: 'Area', op: 'exists', value: 'ignored' }])).toEqual({ k: 'prop', pset: 'Q', prop: 'Area', op: 'exists' });
  });

  it('turns numeric text into numbers for comparisons', () => {
    expect(condValue('>', '2.5')).toBe(2.5);
    expect(condValue('~', '2.5')).toBe('2.5');
    expect(condValue('=', 'EI 60')).toBe('EI 60');
    // 26차: 전에는 글로 넘어가 워커가 앞의 1만 읽었다(「보다 큼 1,200」 = 1보다 큼)
    expect(condValue('>', '1,200')).toBe(1200);
    expect(condValue('<', '3000 mm')).toBe('3000 mm');
    // 27차: 단위를 붙인 쉼표 수도 읽고, 날짜·모르는 글은 그대로
    expect(condValue('>', '1,200 mm')).toBe('1200 mm');
    expect(condValue('>', '１，２００ ｍｍ')).toBe('1200 mm');
    expect(condValue('<', '\u22125 °C')).toBe('-5 °C');
    expect(condValue('>', '2026-01-01')).toBe('2026-01-01');
    expect(condValue('>', '1 200')).toBe('1 200');
    // 같음·다름은 글 속성과도 견주므로 넣은 글과 읽은 수 둘로
    const by = (op: '=' | '!=', value: string) => buildFilter([{ k: 'prop', pset: 'Q', prop: 'A', op, value }]);
    const one = { k: 'prop', pset: 'Q', prop: 'A' };
    expect(by('=', '1,200')).toEqual({ k: 'or', of: [{ ...one, op: '=', value: '1,200' }, { ...one, op: '=', value: 1200 }] });
    expect(by('!=', '1,200')).toEqual({ k: 'and', of: [{ ...one, op: '!=', value: '1,200' }, { ...one, op: '!=', value: 1200 }] });
    expect(by('=', '벽, 기둥')).toEqual({ ...one, op: '=', value: '벽, 기둥' });
    // 27차: 전에는 「007」을 7로, 「1.10」을 1.1로 바꿔 보내 글로 적힌 번호를 찾지 못했다
    for (const code of ['007', '1.10', '90', 'true']) expect(by('=', code)).toEqual({ ...one, op: '=', value: code });
    expect(by('=', '1,200 mm')).toEqual({ k: 'or', of: [{ ...one, op: '=', value: '1,200 mm' }, { ...one, op: '=', value: '1200 mm' }] });
  });

  it('tells a half-filled property row from an untouched one (27차)', () => {
    const row = (pset: string, prop: string, value: string, op: '=' | 'exists' = '=') => halfFilled({ k: 'prop', pset, prop, op, value });
    expect(row('', '', '')).toBe(false);
    expect(row('PS', 'Len', '3')).toBe(false);
    expect(row('PS', 'Len', ' ')).toBe(true);
    expect(row('', 'Len', '3')).toBe(true);
    expect(row('PS', '', '3')).toBe(true);
    expect(row('PS', 'Len', '', 'exists')).toBe(false);
    expect(row('PS', '', '', 'exists')).toBe(true);
    expect(halfFilled({ k: 'attr', name: 'Name', op: '~', value: '' })).toBe(false);
  });
});

describe('sections and colours', () => {
  it('makes six outward planes around a box', () => {
    const p = boxPlanes([0, 0, 0, 10, 20, 3], 1);
    expect(p).toHaveLength(6);
    expect(p.find((x) => x.id === 'box+x')).toMatchObject({ normal: [1, 0, 0], offset: 11 });
    expect(p.find((x) => x.id === 'box-z')).toMatchObject({ normal: [0, 0, -1], offset: 1 });
  });

  it('cuts a storey plan 1.2 m above its elevation in scene coordinates', () => {
    expect(planCutZ({ node: 0, id: 1, name: '', elevation: 6 }, [0, 0, 2])).toBeCloseTo(5.2);
  });

  it('keeps the worker order (storeys by height, not by size) with palette colours and puts empty values grey at the end', () => {
    // 14차: 전에는 여기서 개수·글자순으로 다시 늘어놓아 워커가 정한 층 높이 차례(B1 · 1F)가 [1F, B1]로 흐트러졌다
    const g = colorGroups({
      path: { storey: true },
      groups: [
        { label: '', ids: Uint32Array.from([1, 2, 3, 4]) },
        { label: 'B1', ids: Uint32Array.from([5]) },
        { label: '1F', ids: Uint32Array.from([6, 7]) },
      ],
    });
    expect(g.map((x) => x.label)).toEqual(['B1', '1F', '']);
    expect(g[2]!.color).toEqual([0.62, 0.64, 0.67, 1]);
    expect(g[0]!.color).not.toEqual(g[1]!.color);
  });
});
