// =============================================================
// serviceLog.ts — 서비스 로그 화면에서 쓰는 타입과 계산
//   사용처: ../ServiceLog.svelte
// =============================================================
export type Result = "OK" | "FAIL" | "CANCEL" | "DOWN";
/** 로그 1건. stream: 실행 출력처럼 계속 열어 두는 요청 (오래 걸려도 정상) */
export type LogRow = {
  at: string;
  user: string;
  ip: string;
  screen: string;
  service: string;
  method: string;
  path: string;
  params: string;
  ms: number;
  status: number | null;
  result: Result;
  reason: string;
  stream?: boolean;
};
/** total: 찾은 건수. isCut: total 보다 더 있을 수 있음. until: 다음 페이지를 볼 때 그대로 보내는 값 */
export type LogAnswer = { rows: LogRow[]; page: number; size: number; total: number; isCut: boolean; until: string; slowMs: number };

export const RESULT_TEXT: Record<Result, string> = { OK: "성공", FAIL: "실패", CANCEL: "취소", DOWN: "서버 꺼짐" };
export const RESULT_CLASS: Record<Result, string> = { OK: "is-success", FAIL: "is-fail", CANCEL: "", DOWN: "is-fail" };

/** 조회조건의 결과 선택 목록 (servers/cntr/serviceLog.js 의 RESULTS 와 같은 값) */
export const RESULT_FILTERS = [
  { value: "", name: "결과 전체" },
  { value: "ok", name: "성공" },
  { value: "fail", name: "실패" },
  { value: "slow", name: "느린 요청 (0.5초 초과)" },
];

/** 오늘 날짜: 2026-12-29 */
export function today(): string {
  const now = new Date();
  const two = (number: number) => String(number).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** 걸린 시간: "0.003초", "0.52초", "12.40초" */
export const secondsText = (ms: number) => `${(ms / 1000).toFixed(ms < 100 ? 3 : 2)}초`;
export const isSlow = (row: LogRow, slowMs: number) => row.ms > slowMs && !row.stream;
