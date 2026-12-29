import { APPEARANCE_KEY } from './constants'
import type { Settings } from './wire'

type Appearance = Settings['appearance']

class AppearanceSetting {
  private readonly prefersLight = matchMedia('(prefers-color-scheme: light)')
  private chosen: Appearance

  constructor() {
    this.chosen = this.remembered()
    this.show()
    this.prefersLight.addEventListener('change', () => this.show())
  }

  choose(appearance: Appearance): void {
    this.chosen = appearance
    localStorage.setItem(APPEARANCE_KEY, appearance)
    this.show()
  }

  private remembered(): Appearance {
    const stored = localStorage.getItem(APPEARANCE_KEY)

    return stored === 'light' || stored === 'dark' ? stored : 'system'
  }

  private show(): void {
    const isLight = this.chosen === 'system' ? this.prefersLight.matches : this.chosen === 'light'
    document.documentElement.dataset['appearance'] = isLight ? 'light' : 'dark'
  }
}

export const appearance = new AppearanceSetting()
