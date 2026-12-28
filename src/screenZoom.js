// 화면 크기조절 (상단 오른쪽 － 100% ＋ 버튼, ZoomControl.svelte)
//   고른 크기는 브라우저(localStorage)에 저장되어 새로고침해도 유지됩니다. 저장된 값이 없으면 100% 입니다.
//   실제 확대는 theme.css 의 --zoom 이 합니다. 휴대폰과 로그인 화면에는 적용하지 않습니다.
import { writable } from 'svelte/store';

// ===== 설정 =====
export const ZOOM_STEPS = [80, 90, 100, 110, 120, 130]; // 고를 수 있는 크기(%)
export const DEFAULT_ZOOM = 100;
const STORAGE_KEY = 'tntboard-zoom';

function savedZoom() {
  try {
    const zoomPercent = Number(localStorage.getItem(STORAGE_KEY));
    return ZOOM_STEPS.includes(zoomPercent) ? zoomPercent : DEFAULT_ZOOM;
  } catch {
    return DEFAULT_ZOOM; // 저장소를 쓸 수 없는 브라우저
  }
}

export const screenZoom = writable(savedZoom());

screenZoom.subscribe((zoomPercent) => {
  document.documentElement.style.setProperty('--zoom-choice', String(zoomPercent / 100));
  try {
    localStorage.setItem(STORAGE_KEY, String(zoomPercent));
  } catch {
    // 저장하지 못해도 화면은 바뀝니다.
  }
});

/**
 * 한 단계 크게 또는 작게. 더 갈 단계가 없으면 그대로 둡니다.
 * @param {1 | -1} direction 1 = 크게, -1 = 작게
 */
export function moveZoom(direction) {
  screenZoom.update((zoomPercent) => ZOOM_STEPS[ZOOM_STEPS.indexOf(zoomPercent) + direction] ?? zoomPercent);
}

export const resetZoom = () => screenZoom.set(DEFAULT_ZOOM);

/** 지금 화면에 실제로 적용된 배율 (1 = 100%). 휴대폰에서는 고른 값과 상관없이 1 입니다. */
export const appliedZoom = () => Number(getComputedStyle(document.documentElement).getPropertyValue('--zoom')) || 1;
