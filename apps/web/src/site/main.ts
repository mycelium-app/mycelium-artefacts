import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import '../app.css'
import '../lib/appearance'

import { mount } from 'svelte'

import { session } from '../lib/api'
import Site from './Site.svelte'

session.ended = () => undefined

mount(Site, { target: document.querySelector('#app')! })
