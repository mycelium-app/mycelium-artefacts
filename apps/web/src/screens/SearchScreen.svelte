<script lang="ts">
  import Header from '../frame/Header.svelte'
  import { addressOf as appAddressOf } from '../lib/actions.svelte'
  import { api, messageOf } from '../lib/api'
  import { whenOf } from '../lib/format'
  import { KINDS } from '../lib/kinds'
  import { library } from '../lib/library.svelte'
  import { phone } from '../lib/media.svelte'
  import { router } from '../lib/router.svelte'
  import Icon from '../lib/ui/Icon.svelte'
  import Segments from '../lib/ui/Segments.svelte'
  import Select from '../lib/ui/Select.svelte'
  import type { SearchHit } from '../lib/wire'

  type Kind = '' | 'pages' | 'artefacts'
  type Props = { path?: string; hasFilters?: boolean; addressOf?: (hit: SearchHit) => string }

  let {
    path = '/api/search',
    hasFilters = true,
    addressOf = ({ kind, id }) => appAddressOf[kind](id),
  }: Props = $props()

  const query = $derived(router.query.get('q') ?? '')
  const kind = $derived((router.query.get('kind') ?? '') as Kind)
  const collectionId = $derived(router.query.get('collection') ?? '')

  let found = $state.raw<{ query: string; hits: SearchHit[] }>()
  let error = $state<string>()
  let field: HTMLInputElement

  const kinds = [
    { value: '' as const, label: 'Everything' },
    { value: 'pages' as const, label: 'Pages' },
    { value: 'artefacts' as const, label: 'Artefacts' },
  ]
  const collections = $derived([
    { value: '', label: 'All collections' },
    ...(library.collections ?? []).map(({ id, name }) => ({ value: id, label: name })),
  ])

  function change(next: Partial<{ q: string; kind: Kind; collection: string }>): void {
    const all = { q: query, kind, collection: collectionId, ...next }
    const filled = Object.entries(all).filter(([, value]) => value)
    router.go(`/search${filled.length > 0 ? `?${new URLSearchParams(filled)}` : ''}`, { replace: true })
  }

  function press(event: KeyboardEvent): void {
    const links = [...document.querySelectorAll<HTMLElement>('.hits a, #search')]
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]

    if (step) {
      event.preventDefault()
      links[links.indexOf(document.activeElement as HTMLElement) + step]?.focus()
    } else if (event.key === 'Enter' && document.activeElement === field) {
      links[1]?.click()
    }
  }

  $effect(() => field.focus())

  $effect(() => {
    const filters = new URLSearchParams({ q: query })

    if (kind) {
      filters.set('kind', kind)
    }

    if (collectionId) {
      filters.set('collectionId', collectionId)
    }

    if (!query.trim()) {
      found = undefined

      return
    }

    let isCurrent = true
    const wait = setTimeout(async () => {
      try {
        const hits = await api.get<SearchHit[]>(`${path}?${filters}`)

        if (isCurrent) {
          found = { query, hits }
          error = undefined
        }
      } catch (problem) {
        error = messageOf(problem)
      }
    }, 120)

    return () => {
      isCurrent = false
      clearTimeout(wait)
    }
  })
</script>

<svelte:head><title>{query ? `${query} in search` : 'Search'}</title></svelte:head>
<svelte:window onkeydown={press} />

{#if phone.current && hasFilters}<Header title="Search" />{/if}

<div class="scroll">
  <div class="column">
    <div class="field">
      <Icon name="search" size={17} />
      <input
        bind:this={field}
        id="search"
        type="search"
        aria-label="Search"
        autocomplete="off"
        value={query}
        oninput={(event) => change({ q: event.currentTarget.value })}
      />
    </div>
    {#if hasFilters}<div class="filters">
        <Segments label="Kind" value={kind} options={kinds} onchange={(value) => change({ kind: value })} />
        <Select
          label="Collection"
          value={collectionId}
          options={collections}
          onchange={(value) => change({ collection: value })}
        />
      </div>{/if}
    <div role="status" class={{ 'visually-hidden': !error && found?.hits.length !== 0 }}>
      {#if error}{error}{:else if found}{found.hits.length === 0
          ? `Nothing matches “${found.query}”.`
          : `${found.hits.length} found`}{/if}
    </div>
    <ul class="hits">
      {#each found?.hits ?? [] as hit (hit.id)}
        <li>
          <a href={router.to(addressOf(hit))}>
            <b><Icon name={hit.artefactKind ? KINDS[hit.artefactKind].icon : 'page'} />{hit.title}</b>
            {#if hit.snippet.length > 0}
              <p>
                {#each hit.snippet as part, index (index)}{#if part.isHit}<mark>
                      {part.text}
                    </mark>{:else}{part.text}{/if}{/each}
              </p>
            {/if}
            <small>{hit.collectionName ? `${hit.collectionName}, ` : ''}edited {whenOf(hit.editedAt)}</small>
          </a>
        </li>
      {/each}
    </ul>
  </div>
</div>

<style>
  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  .column {
    width: 700px;
    max-width: calc(100% - 28px);
    margin: 0 auto;
    padding: 14px 0 40px;
  }

  .field {
    display: flex;
    align-items: center;
    gap: 9px;
    height: 44px;
    padding: 0 12px;
    background: var(--raise);
    border-radius: 9px;
    font-size: 15px;
  }

  input {
    flex: 1;
    outline: none;
    appearance: none;
  }

  input::-webkit-search-cancel-button {
    display: none;
  }

  [role='status'] {
    margin-top: 14px;
  }

  .hits {
    margin-top: 14px;
  }

  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    margin-top: 12px;
  }

  [role='status'] {
    color: var(--mut);
  }

  ul {
    list-style: none;
    padding: 0;
  }

  a {
    display: block;
    padding: 12px 14px;
    border-radius: 10px;
  }

  a:hover,
  a:focus-visible,
  .column:has(input:focus) li:first-child a {
    background: var(--raise);
  }

  b {
    display: flex;
    gap: 9px;
    align-items: center;
    font-weight: 600;
  }

  b :global(svg) {
    color: var(--mut);
  }

  p {
    color: var(--soft);
    font-size: 13.5px;
    line-height: 20px;
    margin: 3px 0 0 25px;
    overflow-wrap: anywhere;
  }

  small {
    color: var(--mut);
    font-size: 12.5px;
    margin-left: 25px;
  }

  mark {
    background: var(--found);
    color: var(--fg);
    border-radius: 3px;
    padding: 0 2px;
  }
</style>
