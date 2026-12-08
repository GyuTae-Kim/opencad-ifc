/**
 * 약 20 MB 합성 IFC(메모리에서 만들고 커밋하지 않음)로 색인 시간·메모리를 잰다. 결과는 표준 출력에 남긴다.
 * 목표는 20 MB 색인 1초보다 훨씬 짧게. 공유 기계(nice 19)라 단언은 넉넉하게 둔다.
 */
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { createStore } from '../../../src/ifc/parse/store';
import { ifcRawDecoder } from '../../../src/ifc/parse/text';
import { StepFile } from '../../../src/kernel/part21';
import { enc, ifcText, miniSchema } from './helpers';

/** 22자 GlobalId 꼴(번호로 만든 유일한 글) */
const B64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
function guid(n: number): string {
  let s = '';
  for (let k = 0; k < 22; k++) {
    s += B64[n & 63];
    n = Math.floor(n / 64);
  }
  return s;
}

/** 메모리를 재려고 GC를 부른다(--expose-gc 없이 — 이 시험 안에서만) */
function collector(): () => void {
  setFlagsFromString('--expose-gc');
  return runInNewContext('gc') as () => void;
}

function synthetic(targetBytes: number): { bytes: Uint8Array; walls: number } {
  const lines: string[] = [
    "#1=IFCPROJECT('" + guid(1) + "',$,'Perf',$,$,$,$,$,$);",
    "#2=IFCBUILDINGSTOREY('" + guid(2) + "',$,'1F',$,$,$,$,$,.ELEMENT.,0.);",
  ];
  let id = 10;
  let bytes = 0;
  const walls: number[] = [];
  while (bytes < targetBytes) {
    const p = id;
    const block = [
      `#${p}=IFCCARTESIANPOINT((${(p * 0.37).toFixed(3)},${(p * 0.11).toFixed(3)},0.));`,
      `#${p + 1}=IFCCARTESIANPOINT((${(p * 0.37 + 4.5).toFixed(3)},${(p * 0.11).toFixed(3)},0.));`,
      `#${p + 2}=IFCPOLYLINE((#${p},#${p + 1}));`,
      `#${p + 3}=IFCWALL('${guid(p + 3)}',$,'Wall-${p} \\X2\\5EFA7B51\\X0\\',$,$,$,$,'T${p}',.STANDARD.);`,
      `#${p + 4}=IFCPROPERTYSINGLEVALUE('LoadBearing',$,IFCBOOLEAN(.T.),$);`,
      `#${p + 5}=IFCPROPERTYSINGLEVALUE('Width',$,IFCPOSITIVELENGTHMEASURE(${(200 + (p % 50)).toFixed(1)}),$);`,
      `#${p + 6}=IFCPROPERTYSET('${guid(p + 6)}',$,'Pset_WallCommon',$,(#${p + 4},#${p + 5}));`,
      `#${p + 7}=IFCRELDEFINESBYPROPERTIES('${guid(p + 7)}',$,$,$,(#${p + 3}),#${p + 6});`,
    ];
    walls.push(p + 3);
    for (const l of block) bytes += l.length + 1;
    lines.push(...block);
    id += 8;
  }
  // 층 담기 관계 하나에 벽 전부(긴 참조 목록)
  lines.push(`#${id}=IFCRELCONTAINEDINSPATIALSTRUCTURE('${guid(id)}',$,$,$,(${walls.map((w) => `#${w}`).join(',')}),#2);`);
  return { bytes: enc(ifcText('IFC4', lines.join('\n'))), walls: walls.length };
}

describe('성능(합성 약 20 MB)', () => {
  it('색인·형별 목록·관계 역참조·GlobalId 표', () => {
    const { bytes, walls } = synthetic(20 * 1024 * 1024);
    const schema = miniSchema('IFC4');
    const gc = collector();
    gc();
    const mem0 = process.memoryUsage();
    const t0 = performance.now();
    const file = new StepFile(bytes, { decodeRaw: ifcRawDecoder(bytes) });
    const t1 = performance.now();
    const store = createStore(file, schema);
    const wallIds = store.idsOf('IFCWALL');
    const t2 = performance.now();
    const rels = store.relationsOf(wallIds[0]!);
    const t3 = performance.now();
    const found = store.byGuid(guid(wallIds[wallIds.length - 1]!));
    const t4 = performance.now();
    gc();
    // 색인을 붙든 채 잰다(남는 메모리)
    const mem1 = process.memoryUsage();

    expect(wallIds.length).toBe(walls);
    expect(rels.length).toBe(2);
    expect(found).toBe(wallIds[wallIds.length - 1]);
    expect(store.attr(wallIds[0]!, 'Name')).toBe(`Wall-${wallIds[0]! - 3} 建筑`);

    const mb = (n: number) => (n / 1024 / 1024).toFixed(1);
    console.log(
      [
        `합성 IFC ${mb(bytes.length)} MB, 개체 ${file.count.toLocaleString()}개(벽 ${walls.toLocaleString()})`,
        `StepFile 색인 ${(t1 - t0).toFixed(0)} ms (${(bytes.length / 1024 / 1024 / ((t1 - t0) / 1000)).toFixed(0)} MB/s)`,
        `형별 CSR + idsOf ${(t2 - t1).toFixed(0)} ms, 관계 역참조 CSR ${(t3 - t2).toFixed(0)} ms, GlobalId 표 ${(t4 - t3).toFixed(0)} ms`,
        `남는 메모리(GC 뒤, 입력 버퍼 제외) typed array ${mb(mem1.arrayBuffers - mem0.arrayBuffers)} MB, JS 힙 ${mb(mem1.heapUsed - mem0.heapUsed)} MB`,
      ].join('\n'),
    );
    // 공유 기계 여유: 목표(1초보다 훨씬 짧게)의 몇 배
    expect(t1 - t0).toBeLessThan(3000);
  });
});
