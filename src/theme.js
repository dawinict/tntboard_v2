// 다크 / 라이트 모드
//   고른 모드는 브라우저(localStorage)에 저장되어 새로고침해도 유지됩니다. 저장된 값이 없으면 다크입니다.
//   실제 색은 theme.css 의 --c-... 값이며, <html data-theme="light"> 일 때 라이트 색으로 바뀝니다.
import { writable } from 'svelte/store';

const STORAGE_KEY = 'tntboard-theme';

function savedTheme() {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark'; // 저장소를 쓸 수 없는 브라우저
  }
}

export const theme = writable(savedTheme());

theme.subscribe((value) => {
  document.documentElement.dataset.theme = value;
  try {
    localStorage.setItem(STORAGE_KEY, value);
  } catch {
    // 저장하지 못해도 화면은 바뀝니다.
  }
});

export const toggleTheme = () => theme.update((value) => (value === 'light' ? 'dark' : 'light'));

/**
 * 차트(canvas)처럼 css 를 직접 쓸 수 없는 곳에서 지금 모드의 색을 읽습니다.
 * @param {string} name theme.css 의 색 이름 (예: 'ink')
 */
export const themeColor = (name) => `rgb(${getComputedStyle(document.documentElement).getPropertyValue(`--c-${name}`).trim()})`;
