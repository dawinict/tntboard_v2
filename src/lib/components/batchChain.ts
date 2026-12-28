// =============================================================
// batchChain.ts — 배치체인 / 배치체인 파일흐름 화면의 공통 설정과 계산
//   사용처: BatchChainLayout / Filters / Pager.svelte, BatchChainList.svelte, BatchChainFlow.svelte
//   화면 모양은 넣지 않고, 값을 받아 값을 돌려주는 것만 둡니다.
// =============================================================

// ---------- 설정 (자주 바꾸는 값) ----------
export const USE_OPTIONS: Option[] = [
  { value: "Y", label: "사용" },
  { value: "N", label: "미사용" },
  { value: "", label: "전체" },
];
/** 값은 "정렬키:방향". 정렬키는 서버(servers/cntr/batchChain.js)의 SORT_KEYS 와 같아야 함 */
export const SORT_OPTIONS: Option[] = [
  { value: "upd:desc", label: "수정일자 최신순" },
  { value: "upd:asc", label: "수정일자 오래된순" },
  { value: "chain:asc", label: "체인ID 오름차순" },
  { value: "chain:desc", label: "체인ID 내림차순" },
  { value: "cnt:desc", label: "스텝 수 많은순" },
  { value: "cnt:asc", label: "스텝 수 적은순" },
];
export const PAGE_SIZES = [10, 30, 50, 100, 300, 500]; // 서버(servers/cntr/batchChain.js)의 PAGE_SIZES 와 같아야 함
export const DEFAULT_PAGE_SIZE = 30;
export const STEP_LIMIT = 8; // 스텝이 이보다 많으면 접어 두고 '더 보기'로 펼침
export const SEARCH_DELAY = 300; // 검색어 입력을 멈춘 뒤 자동 조회까지 기다리는 시간 (1000 = 1초)
export const COPIED_TIME = 1500; // '복사됨 ✓' 표시 시간 (1000 = 1초)

// ---------- 타입 ----------
export type Option = { value: string; label: string };
/** 조회조건 영역에서 고른 값 */
export type Conditions = { keyword: string; bizCd: string; useYn: string; sortValue: string; size: number };
/** 두 화면의 스텝에 공통으로 있는 항목 */
export type BaseStep = { stepSeq: number; jobId: string; useYn: string; collected: boolean; bizCd: string };
/** 두 화면의 체인 1줄에 공통으로 있는 항목 */
export type BaseRow = { chainId: string; stepCnt: number; steps: BaseStep[] };
/** 서버가 돌려주는 목록 1페이지 */
export type PageResult<Row> = { total: number; totalSteps: number; page: number; size: number; rows: Row[] };

// ---------- 계산 ----------
/** 이름(스크립트명·파일명) 중 하나에 검색어가 들어 있는지 (대소문자 무시) */
export function isMatch(names: string[], keyword: string): boolean {
  if (keyword === "") return false;
  return names.some((name) => name.toLowerCase().includes(keyword.toLowerCase()));
}

/** 'YYYY-MM-DD HH:MM:SS' → 'YYYY-MM-DD HH:MM' */
export function formatDate(dateText: string | null | undefined): string {
  return dateText ? dateText.slice(0, 16) : "-";
}

/** 목록에 있으면 빼고 없으면 넣음. 새 Set 을 돌려줘야 Svelte 가 바뀐 것을 알고 화면을 다시 그림 */
export function toggleInSet(ids: Set<string>, id: string): Set<string> {
  const nextIds = new Set(ids);
  if (nextIds.has(id)) nextIds.delete(id);
  else nextIds.add(id);
  return nextIds;
}

/** 페이지 번호 버튼 목록: 처음·마지막·현재 앞뒤 2개. null 은 건너뛴 구간(…) */
export function buildPageItems(currentPage: number, lastPage: number): (number | null)[] {
  const items: (number | null)[] = [];
  let previousPage = 0;
  for (let page = 1; page <= lastPage; page++) {
    const isEdge = page === 1 || page === lastPage;
    const isNear = Math.abs(page - currentPage) <= 2;
    if (!isEdge && !isNear) continue;
    if (page - previousPage > 1) items.push(null);
    items.push(page);
    previousPage = page;
  }
  return items;
}
