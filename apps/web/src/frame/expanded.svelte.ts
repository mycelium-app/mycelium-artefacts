import { SvelteSet } from 'svelte/reactivity'

import { EXPANDED_KEY } from '../lib/constants'

function read(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? '[]')

    return Array.isArray(stored) ? stored.map(String) : []
  } catch {
    return []
  }
}

class Expanded {
  private readonly ids = new SvelteSet(read())

  has(id: string): boolean {
    return this.ids.has(id)
  }

  toggle(id: string): void {
    if (!this.ids.delete(id)) {
      this.ids.add(id)
    }

    this.store()
  }

  show(ids: string[]): void {
    ids.forEach((id) => this.ids.add(id))
    this.store()
  }

  private store(): void {
    localStorage.setItem(EXPANDED_KEY, JSON.stringify([...this.ids]))
  }
}

export const expanded = new Expanded()
