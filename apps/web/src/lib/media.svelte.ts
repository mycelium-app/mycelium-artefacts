import { MediaQuery } from 'svelte/reactivity'

import { PHONE_QUERY } from './constants'

export const phone = new MediaQuery(PHONE_QUERY, false)
