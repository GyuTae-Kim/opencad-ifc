/**
 * 대지(IfcSite)에 적힌 위도와 경도(112차 — 해와 그늘). 처음 쓸 때 나눠 받는다. 북쪽은 색인에 있다(georef.ts trueNorth · sceneMap).
 *
 * 근거(buildingSMART IFC4.3 — 112차에 읽음):
 * - 「IfcSite」: RefLatitude는 적도에서 북이 양수이고 남이 음수다. RefLongitude는 본초 자오선에서 동이 양수이고 서가 음수다. 둘 다 WGS84이고, 정밀한 좌표가 아니라 그늘을 보는 데 쓰는 대강의 자리다
 * - 「IfcCompoundPlaneAngleMeasure」: 도 · 분 · 초 · (있으면) 백만분의 초의 정수들이고, 파일의 각의 단위와 상관없다. 0이 아닌 것은 모두 같은 부호다(-50.975864° = -50, -58, -33, -110400)
 * - 그 규칙을 어기고 도에만 음수를 적은 파일이 있다: 0이 아닌 첫 수의 부호를 온 각의 부호로 본다(스스로 정함). 부호가 섞였다고 함께 말한다
 */
import type { EntityStore, SitePlace } from '../../contracts';
import { attr, idsOf, nameOf, numOf } from './util';

/** 정수들에서 도로. 읽을 수 없거나 0°도 적히지 않았으면 undefined */
export function degreesOf(parts: readonly number[], most: number): { deg: number; mixed: boolean } | undefined {
  if (parts.length < 3 || !parts.every(Number.isFinite)) return undefined;
  const [d, m, s, u = 0] = parts.map(Math.abs) as [number, number, number, number?];
  const first = parts.find((v) => v !== 0) ?? 0;
  const deg = Math.sign(first) * (d + m / 60 + (s + u / 1e6) / 3600) || 0;
  return Math.abs(deg) <= most ? { deg, mixed: parts.some((v) => v * first < 0) } : undefined;
}

export function sitePlaces(store: EntityStore): SitePlace[] {
  return Array.from(idsOf(store, 'IfcSite'), (id): SitePlace => {
    const read = (name: string, most: number): ReturnType<typeof degreesOf> => ((v) => (Array.isArray(v) ? degreesOf(v.map(numOf), most) : undefined))(attr(store, id, name));
    const [lat, lon] = [read('RefLatitude', 90), read('RefLongitude', 180)];
    return { name: nameOf(store, id).trim(), ...(lat ? { lat: lat.deg } : {}), ...(lon ? { lon: lon.deg } : {}), ...(lat?.mixed || lon?.mixed ? { mixed: true as const } : {}) };
  });
}
