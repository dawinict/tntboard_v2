// 공통 로딩창: 서버에 요청(fetch)을 보내는 동안 로딩창을 띄웁니다.
//   화면마다 코드를 넣지 않아도 되도록, 모든 요청이 지나가는 fetch 한 곳에서 진행 중인 요청 수를 셉니다.
//   로딩창 모양은 src/lib/components/LoadingWindow.svelte 에 있습니다.
import { writable } from 'svelte/store';

// ===== 설정 =====
export const LOADING_TEXT = '처리 중입니다...';
const SHOW_DELAY = 300; // 이 시간(1000 = 1초) 안에 끝나는 요청에는 로딩창을 띄우지 않음 (깜박임 방지)
const HIDE_DELAY = 100; // 요청이 이어질 때 로딩창이 꺼졌다 켜지지 않게, 끝난 뒤 잠깐 기다리는 시간
const SKIP_PATHS = ['/batchchain/related']; // 로딩창을 띄우지 않을 주소 (칸마다 "조회 중" 표시가 따로 있음)

/**
 * 자동 새로고침처럼 로딩창 없이 요청할 때 fetch 의 두 번째 값으로 넣습니다. 예: fetch(url, WITHOUT_LOADING)
 * @type {any}
 */
export const WITHOUT_LOADING = { showLoading: false };

export const isLoadingVisible = writable(false); // 로딩창이 보이는지
export const isSaving = writable(false); // 저장·수정·삭제 중인지 (로딩창이 뜨기 전 0.3초 동안에도 두 번 눌리지 않게 막음)

let requestCount = 0;
let savingCount = 0;
let screenNumber = 0; // 메뉴를 옮길 때마다 1씩 늘어남 (이전 화면의 요청을 구분)
/** @type {ReturnType<typeof setTimeout> | undefined} */
let windowTimer;

/** 요청 수가 바뀔 때마다 로딩창을 켜거나 끌 준비를 합니다. */
function updateLoading() {
  isSaving.set(savingCount > 0);
  clearTimeout(windowTimer);
  const hasRequest = requestCount > 0;
  windowTimer = setTimeout(() => isLoadingVisible.set(hasRequest), hasRequest ? SHOW_DELAY : HIDE_DELAY);
}

/** @param {number} change 시작하면 1, 끝나면 -1 @param {boolean} saving */
function countRequest(change, saving) {
  const wasLoading = requestCount > 0;
  requestCount += change;
  if (saving) savingCount += change;

  const isLoading = requestCount > 0;
  if (wasLoading !== isLoading) updateLoading();
  else isSaving.set(savingCount > 0); // 요청이 겹칠 때 기다리는 시간이 처음부터 다시 시작되지 않게 함
}

/** @param {any} request @param {any} options */
function needsLoading(request, options) {
  if (options?.showLoading === false) return false;
  const address = String(request?.url ?? request);
  return !SKIP_PATHS.some((path) => address.includes(path));
}

/** 메뉴를 옮기면 이전 화면의 요청은 더 세지 않습니다. 오래 걸리던 조회가 새 화면을 막지 않게 합니다. */
export function forgetOldScreenRequests() {
  screenNumber += 1;
  requestCount = 0;
  savingCount = 0;
  clearTimeout(windowTimer);
  isLoadingVisible.set(false);
  isSaving.set(false);
}

/** 브라우저의 fetch 를 "요청 수를 세는 fetch" 로 바꿉니다. main.ts 에서 한 번만 부릅니다. */
export function startLoadingWatch() {
  const originalFetch = window.fetch.bind(window);

  window.fetch = async (request, options) => {
    if (!needsLoading(request, options)) return originalFetch(request, options);

    const saving = (options?.method ?? 'GET').toUpperCase() !== 'GET';
    const startScreen = screenNumber;
    countRequest(1, saving);
    try {
      return await originalFetch(request, options);
    } finally {
      // finally 라서 요청이 실패해도 로딩창은 반드시 닫힘
      if (startScreen === screenNumber) countRequest(-1, saving);
    }
  };
}
