// =============================================================
// fileVerify.ts — 파일검증 화면에서 쓰는 이름, 색, 타입
//   사용처: ../FileVerification.svelte   판정 기준은 servers/model/fileVerifyRules.js
// =============================================================
export type Result = "OK" | "DIFF" | "NO_TOBE" | "NO_ASIS";
/** 비교 기준. COUNT: 건수, SIZE: 크기, null: AS-IS 값이 없어 비교하지 못함 */
export type Basis = "COUNT" | "SIZE" | null;
export type FileRow = {
  trnsDt: string;
  trnsSe: string;
  trnsDeg: number;
  seq: number;
  bizCode: string;
  filePath: string;
  fileName: string;
  asisSize: number | null;
  tobeSize: number | null;
  asisCount: number | null;
  tobeCount: number | null;
  basis: Basis;
  sampleYn: "Y" | "N" | null; // Y: TO-BE 값이 지어낸 예시
  result: Result;
};
/** total: 고른 결과의 파일 수, all: 결과를 고르기 전 전체 파일 수, counts: 결과별 파일 수 */
export type FileAnswer = { rows: FileRow[]; page: number; size: number; total: number; all: number; counts: Record<Result, number> };
/** 공통코드 1개. option_value1: 업무코드(bizDiv)일 때 그 업무의 부서코드 */
export type Code = { parent_cd: string; code_id: string; code_nm: string; option_value1: string | null; use_yn: string };

// ===== 설정: 화면에 보이는 이름과 색 =====
export const RESULTS: { value: Result; name: string; className: string }[] = [
  { value: "OK", name: "정상", className: "is-success" },
  { value: "DIFF", name: "불일치", className: "is-fail" },
  { value: "NO_TOBE", name: "TO-BE 값 없음", className: "" },
  { value: "NO_ASIS", name: "AS-IS 값 없음", className: "" },
];
export const BASIS_TEXT = { COUNT: "건수", SIZE: "크기" };
export const EMPTY_ANSWER: FileAnswer = {
  rows: [], page: 1, size: 50, total: 0, all: 0, counts: { OK: 0, DIFF: 0, NO_TOBE: 0, NO_ASIS: 0 },
};

export const resultOf = (value: Result) => RESULTS.find((result) => result.value === value) ?? RESULTS[0];

/** 1048576 → "1,048,576", 값이 없으면 "-" */
export const numberText = (value: number | null) => (value === null ? "-" : value.toLocaleString("ko-KR"));

/** 20261228 → "2026-12-28" */
export const dayText = (day: string) => `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`;
