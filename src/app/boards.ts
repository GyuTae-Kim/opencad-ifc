/**
 * 문서 메뉴에서 저장하는 표와 도면마다의 창(101차에 app.ts에서 옮김 — 첫 화면에 싣지 않게 누를 때 받는다). 창마다의 모듈도 고를 때 저마다 나눠 받는다.
 */
import type { BoardApp } from './boarddlg';

const joinery = async (pdf: boolean) => {
  const { saveJoinery } = await import('./joinerydlg');
  return (app: BoardApp): Promise<void> => saveJoinery({ ...app, making: app.making! }, pdf);
};
export const BOARDS = {
  /** 창호표(80차): DXF는 바로 저장하고, PDF는 용지와 축척을 고르는 창을 연다 */
  joinery: () => joinery(true),
  joineryDxf: () => joinery(false),
  sides: async () => (await import('./elevationdlg')).saveSides,
  rooms: async () => (await import('./roomdlg')).saveRooms,
  walls: async () => (await import('./walldlg')).saveWalls,
  frames: async () => (await import('./framedlg')).saveFrames,
  decks: async () => (await import('./deckdlg')).saveDecks,
  areas: async () => (await import('./areadlg')).saveAreas,
  stairs: async () => (await import('./stairdlg')).saveStairs,
  bill: async () => (await import('./billdlg')).saveBill,
  services: async () => (await import('./servicedlg')).saveServices,
  molds: async () => (await import('./molddlg')).saveMolds,
  therm: async () => (await import('./thermdlg')).saveTherm,
  /** 방마다의 열손실(107차) */
  losses: async () => (await import('./lossdlg')).saveLosses,
  /** 천장도(108차) */
  ceilings: async () => (await import('./ceilingdlg')).saveCeilings,
  /** 벽 나눔도(109차) */
  courses: async () => (await import('./coursedlg')).saveCourses,
  /** 방화구획도(106차) */
  fires: async () => (await import('./firedlg')).saveFires,
  plan: async () => (await import('./plandlg')).savePlan,
  /** 진도와 기성(110차) */
  progress: async () => (await import('./progdlg')).saveProgress,
  inspect: async () => (await import('./inspectdlg')).saveInspect,
  /** 준공 인수인계 장부(111차) */
  assets: async () => (await import('./assetdlg')).saveAssets,
  /** 해와 그늘(112차) */
  sun: async () => (await import('./sundlg')).saveSun,
  /** 결로 보기(113차) */
  dews: async () => (await import('./dewdlg')).saveDews,
  /** 방마다의 결로(117차) */
  roomdews: async () => (await import('./roomdewdlg')).saveRoomDews,
  /** 방과 방 사이의 소리(118차) */
  sounds: async () => (await import('./sounddlg')).saveSounds,
  /** 물매와 고이는 자리(114차) */
  rains: async () => (await import('./raindlg')).saveRains,
  /** 배수관의 물매와 고이는 자리(120차) */
  drains: async () => (await import('./draindlg')).saveDrains,
  /** 설비와 기구 앞에 비워 둘 자리(121차) */
  spaces: async () => (await import('./spacedlg')).saveSpaces,
  /** 감지기와 스프링클러가 닿는 범위(122차) */
  reaches: async () => (await import('./reachdlg')).saveReaches,
  falls: async () => (await import('./falldlg')).saveFalls,
  wheels: async () => (await import('./wheeldlg')).saveWheels,
  /** 설비를 꺼내 갈 길(123차) */
  moves: async () => (await import('./movedlg')).saveMoves,
  /** 덕트의 바람 빠르기와 압력(124차) */
  flows: async () => (await import('./flowdlg')).saveFlows,
  /** 방마다 창의 넓이와 열리는 넓이(125차) */
  lights: async () => (await import('./lightdlg')).saveLights,
  /** 덕트·배관 행거(126차) */
  hangs: async () => (await import('./hangdlg')).saveHangs,
  /** 양중 검토(127차) */
  lifts: async () => (await import('./liftdlg')).saveLifts,
  /** 콘크리트를 치는 구획(130차) */
  pours: async () => (await import('./pourdlg')).savePours,
  /** 비계의 물량과 자리(131차) */
  scaffolds: async () => (await import('./scafdlg')).saveScafs,
  /** 터파기와 되메우기(133차) */
  digs: async () => (await import('./digdlg')).saveDigs,
  drives: async () => (await import('./drivedlg')).saveDrives,
  bays: async () => (await import('./baydlg')).saveBays,
  walks: async () => (await import('./walkdlg')).saveWalks,
  checks: async () => (await import('./checkdlg')).saveChecks,
  holes: async () => (await import('./holedlg')).saveHoles,
  interiors: async () => (await import('./interiordlg')).saveInteriors,
  /** 속성 표(105차) */
  cells: async () => (await import('./celldlg')).openCells,
} satisfies Record<string, () => Promise<(app: BoardApp) => void | Promise<void>>>;
/** 도면 묶음의 것(108차에 app.ts에서 옮김): 첫 화면에서 바로 부르면 표마다의 조각 이름 여든 개 남짓이 첫 화면의 목록에 실리고, 표가 늘 때마다 커진다 */
export const binding = () => Promise.all([import('./drawset'), import('./setdesk')]);
export type BoardName = keyof typeof BOARDS;
/** 「모형에서 보기」로 남긴 것의 이름(사전 열쇠) */
const SHOWN: Partial<Record<BoardName, string>> = { services: '설비 물량표', molds: '거푸집 넓이표', therm: '열관류율 표', dews: '결로 보기', roomdews: '방마다의 결로', sounds: '방과 방 사이의 소리', rains: '물매와 고이는 자리', drains: '배수관의 물매', spaces: '비워 둘 자리', reaches: '닿는 범위', falls: '떨어질 수 있는 가장자리', wheels: '바퀴로 갈 수 있는 길', moves: '설비를 꺼내 갈 길', flows: '덕트의 바람 빠르기와 압력', lights: '방마다 창의 넓이', hangs: '덕트·배관 행거', lifts: '양중 검토', pours: '콘크리트를 치는 구획', scaffolds: '비계의 물량과 자리', digs: '터파기와 되메우기', drives: '차가 들어가 도는 길', bays: '주차 칸마다 댈 수 있는지', plan: '공정표', progress: '진도와 기성', inspect: '현장 점검', assets: '준공 인수인계 장부' };
/** 창을 여는 것과 그 이름 */
export const boardOf = async (which: BoardName) => [await BOARDS[which](), SHOWN[which] ?? '물량 내역서'] as const;
