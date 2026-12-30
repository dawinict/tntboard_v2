import { mount } from 'svelte'
import './app.css'
import './theme.css'
import './popup.css'
import './chartFont.js'
import App from './App.svelte'
import { startLoadingWatch } from './loading'
import { startRequestInfo } from './requestInfo'

startRequestInfo() // 서비스 로그용: 요청마다 사용자와 화면 이름을 붙임
startLoadingWatch() // 화면이 첫 조회를 보내기 전에 켜야 함

const app = mount(App, {
  target: document.getElementById('app')!,
})

export default app
