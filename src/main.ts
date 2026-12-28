import { mount } from 'svelte'
import './app.css'
import './theme.css'
import './popup.css'
import './chartFont.js'
import App from './App.svelte'

const app = mount(App, {
  target: document.getElementById('app')!,
})

export default app
