import  { readable, writable } from 'svelte/store';
import ko from './locales/ko.json';

let value = "";
let aqtpass = 'abcd';

export const gtcode = writable(value) ;
export const isLogged = writable(/** @type {number | null} */ (null));
export const authApps = writable("");
export const userid = writable("");
export const loginToken = writable(""); // 로그인할 때 서버가 준 출입증. 저장 요청에 붙여 보냄 (requestInfo.js)
export const appids = writable([]) ;
// 접속한 주소의 5880 서버를 사용 (PC 는 localhost, 휴대폰은 PC 의 IP). 주소를 고정하면 휴대폰에서 로그인·조회가 안 됨
export const rooturl = readable(`${window.location.protocol}//${window.location.hostname}:5880`);
//export const rooturl = readable('http://192.168.0.150:5880');
//export const rooturl = readable('http://192.168.0.10:5880');
export const intlMs = writable(0);
export const t = readable(ko);
export const getCheckPass = async ( password ) => {
	if ( password === aqtpass )
		return 1
} ;

export const setCheckPass = async ( password ) => {
  aqtpass = password ;
}