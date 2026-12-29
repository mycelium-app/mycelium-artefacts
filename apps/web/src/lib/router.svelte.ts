import { CONTENT_PREFIX } from './constants'

function pathWithoutPrefix(path: string): string {
  return path.slice(CONTENT_PREFIX.length) || '/'
}

class Router {
  private address = $state.raw(new URL(location.href))
  readonly isBare = location.pathname === CONTENT_PREFIX || location.pathname.startsWith(`${CONTENT_PREFIX}/`)

  readonly path = $derived(this.isBare ? pathWithoutPrefix(this.address.pathname) : this.address.pathname)
  readonly query = $derived(this.address.searchParams)
  readonly hash = $derived(this.address.hash.slice(1))

  constructor() {
    addEventListener('popstate', () => (this.address = new URL(location.href)))
    document.addEventListener('click', (event) => this.follow(event))
  }

  to(path: string): string {
    return this.isBare ? `${CONTENT_PREFIX}${path === '/' ? '' : path}` : path
  }

  go(path: string, { replace = false } = {}): void {
    this.show(this.to(path), replace)
  }

  back(fallback: string): void {
    if (history.state?.inApp) {
      history.back()
    } else {
      this.go(fallback, { replace: true })
    }
  }

  private show(address: string, replace: boolean): void {
    if (replace) {
      history.replaceState(history.state, '', address)
    } else {
      history.pushState({ inApp: true }, '', address)
    }

    this.address = new URL(location.href)
  }

  private follow(event: MouseEvent): void {
    const link = event.target instanceof Element ? event.target.closest('a') : null
    const isPlain = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey

    if (
      !link ||
      !isPlain ||
      event.defaultPrevented ||
      link.target ||
      link.hasAttribute('download') ||
      link.origin !== location.origin ||
      link.pathname.startsWith('/api/') ||
      (link.hash && link.pathname === location.pathname)
    ) {
      return
    }

    event.preventDefault()
    this.show(link.href, link.href === location.href)
  }
}

export const router = new Router()
