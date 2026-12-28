// =============================================================
// scriptNeighbor.ts — 배치 선후행 화면의 공통 타입
//   사용처: ../BatchChainNeighbor.svelte, ScriptList / ScriptNeighborMap / ScriptDetailTable.svelte
//   서버(servers/model/tbatchChainNeighbor.js)가 돌려주는 모양과 같아야 합니다.
// =============================================================

/** 목록의 작업 1개 */
export type Script = { jobId: string; appCd: string; jobDesc: string };
export type ScriptResult = { scripts: Script[]; hasMore: boolean };

/** 배치분석 엑셀에 있는 작업 정보 */
export type JobDetail = {
  systemId: string;
  systemName: string;
  appCd: string;
  jobDesc: string;
  autoDiv: string;
  parallelYn: string;
  jobCycle: string;
  baseDay: string;
  jobPath: string;
  execParam: string;
  onlineYn: string;
  externalYn: string;
};
/** detail 이 null 이면 다른 작업의 선행·후행 칸에만 이름이 있고 엑셀에 자기 행이 없는 작업 */
export type Neighbor = { jobId: string; detail: JobDetail | null };
export type NeighborResult = Neighbor & { prev: Neighbor[]; next: Neighbor[] };

/** prev: 선행(왼쪽), next: 후행(오른쪽) */
export type Side = "prev" | "next";
/** 그림의 세로 한 줄. openedJobId: 눌러서 다음 줄을 펼친 작업 ("" = 없음) */
export type Column = { neighbors: Neighbor[]; openedJobId: string };
/** 가운데에서 가까운 줄부터 담음 */
export type Columns = Record<Side, Column[]>;

export const NO_DETAIL = "상세 정보 없음";
