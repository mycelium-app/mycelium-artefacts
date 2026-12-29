import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import './app.css'

import { mount } from 'svelte'

import './lib/appearance'

import App from './App.svelte'

mount(App, { target: document.querySelector('#app')! })
