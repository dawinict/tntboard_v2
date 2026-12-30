// 서비스 로그용: 서버로 보내는 모든 요청(fetch)에 로그인한 사용자와 화면 이름을 붙입니다.
//   화면마다 코드를 넣지 않아도 되고, 서버(servers/middle/requestLog.js)가 이 값을 읽어 기록합니다.
import { get } from 'svelte/store';
import { rooturl, userid } from './aqtstore';

let screenName = '';

/** 메뉴를 옮길 때 App.svelte 가 부릅니다. @param {string} name */
export function setScreenName(name) {
  screenName = name;
}

/** 요청 머리글(header)에는 한글을 그대로 넣을 수 없어 변환해서 보냅니다. @param {any} options */
function addRequestInfo(options) {
  const headers = new Headers(options?.headers);
  headers.set('X-User-Id', encodeURIComponent(get(userid)));
  headers.set('X-Screen-Name', encodeURIComponent(screenName));
  return { ...options, headers };
}

/** 브라우저의 fetch 를 바꿉니다. main.ts 에서 한 번만 부릅니다. */
export function startRequestInfo() {
  const originalFetch = window.fetch.bind(window);

  window.fetch = (request, options) => {
    const isOurServer = String(request).startsWith(get(rooturl));
    return originalFetch(request, isOurServer ? addRequestInfo(options) : options);
  };
}
