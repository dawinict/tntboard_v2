// 서비스 로그용: 서버로 보내는 모든 요청(fetch)에 로그인한 사용자와 화면 이름을 붙입니다.
//   화면마다 코드를 넣지 않아도 되고, 서버(servers/middle/requestLog.js)가 이 값을 읽어 기록합니다.
import { get } from 'svelte/store';
import { isLogged, loginToken, rooturl, userid } from './aqtstore';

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
  if (get(loginToken)) headers.set('X-Login-Token', get(loginToken)); // 서버가 관리자인지 확인하는 데 씀
  return { ...options, headers };
}

/** 서버가 다시 켜졌거나 오래 지나 출입증이 끊기면 로그인 화면으로 보냅니다. @param {Response} response */
function checkLogin(response) {
  if (response.status !== 401 || get(isLogged) === null) return;
  alert('로그인이 끊겨 처리하지 못했습니다. 다시 로그인해 주세요.');
  loginToken.set('');
  isLogged.set(null);
}

/** 브라우저의 fetch 를 바꿉니다. main.ts 에서 한 번만 부릅니다. */
export function startRequestInfo() {
  const originalFetch = window.fetch.bind(window);

  window.fetch = async (request, options) => {
    const isOurServer = String(request).startsWith(get(rooturl));
    if (!isOurServer) return originalFetch(request, options);
    const response = await originalFetch(request, addRequestInfo(options));
    checkLogin(response);
    return response;
  };
}
