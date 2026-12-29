<script lang="ts">
  import { api, messageOf } from '../lib/api'
  import { Resource } from '../lib/resource.svelte'
  import { router } from '../lib/router.svelte'
  import Icon from '../lib/ui/Icon.svelte'
  import type { ImportStatus } from '../lib/wire'
  import Narrow from './Narrow.svelte'

  let failure = $state<string>()
  let isAsking = $state(false)

  const status = new Resource(
    () => api.get<ImportStatus>('/api/import'),
    (change) => change.type === 'import',
  )
  const shown = $derived(status.value)
  const isRunning = $derived(shown?.state === 'reading' || shown?.state === 'importing')
  const error = $derived(failure ?? shown?.error ?? status.error)
  const rows = $derived(
    shown?.counts && [
      { label: 'Artefacts', count: shown.counts.artefacts },
      { label: 'Pages', count: shown.counts.pages },
      { label: 'Comments', count: shown.counts.comments },
      { label: 'Public links', count: shown.counts.publicLinks },
    ],
  )
  const work = $derived.by(() => {
    const { done, total } = shown?.progress ?? { done: 0, total: 0 }

    return `${shown?.state === 'reading' ? 'Reading' : 'Importing'}${total > 0 ? ` ${done} of ${total}` : ''}`
  })

  async function ask(path: string): Promise<void> {
    failure = undefined
    isAsking = true

    try {
      status.value = await api.post<ImportStatus>(path)
    } catch (cause) {
      failure = messageOf(cause)
    } finally {
      isAsking = false
    }
  }

  async function open(): Promise<void> {
    await status.load()

    if (status.value?.state === 'signed_out' && !status.value.error) {
      await ask('/api/import/sign-in')
    }
  }

  function cancel(): void {
    api.delete('/api/import').catch(() => undefined)
    router.back('/settings')
  }

  void open()
</script>

<Narrow title="Import from Mycelium">
  <div class="first"></div>
  {#if rows}
    {#each rows as { label, count } (label)}
      <div class="line"><span>{label}</span><span class="count">{count}</span></div>
    {/each}
  {:else if shown?.state === 'waiting'}
    <p>Mycelium asks you to allow this. Then come back here.</p>
  {/if}

  {#if shown?.counts?.publicLinks && shown.state !== 'done'}
    <div class="note">
      <Icon name="info" size={17} />
      <span>
        Public links keep their address. They move to this app when the import finishes, and Mycelium's copies
        become read-only.
      </span>
    </div>
  {/if}

  {#if shown?.problems.length}
    <h2 id="not-imported">{shown.state === 'done' ? 'Not imported' : 'Cannot be imported'}</h2>
    <ul aria-labelledby="not-imported">
      {#each shown.problems as problem (problem.id)}
        <li>
          <span>{problem.title}</span>
          <span class="reason">{problem.reason}</span>
          {#if problem.canDownload}
            <a
              class="button plain"
              href="/api/import/files/{problem.id}"
              download
              aria-label="Download {problem.title}"
            >
              Download
            </a>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if error}<p class="error" role="alert">{error}</p>{/if}

  <div class="actions" aria-live="polite">
    {#if shown?.state === 'done'}
      <a class="button main" href={router.to('/artefacts')}>Open artefacts</a>
    {:else if shown || error}
      {#if shown?.state !== 'importing'}
        <button type="button" class="button" onclick={cancel}>Cancel</button>
      {/if}
      {#if isRunning}
        <button type="button" class="button main" aria-busy="true">{work}</button>
      {:else if shown?.state === 'ready'}
        <button type="button" class="button main" aria-busy={isAsking} onclick={() => ask('/api/import')}>
          Import
        </button>
      {:else if shown?.state === 'waiting' && shown.signInUrl}
        <a class="button main" href={shown.signInUrl} target="_blank" rel="noopener">Open Mycelium</a>
      {:else if error}
        <button
          type="button"
          class="button main"
          aria-busy={isAsking}
          onclick={() => ask('/api/import/sign-in')}
        >
          Try again
        </button>
      {/if}
    {/if}
  </div>
</Narrow>

<style>
  .first {
    height: 22px;
  }

  .line {
    min-height: 52px;
  }

  .count {
    font-size: 13.5px;
    font-variant-numeric: tabular-nums;
  }

  .note {
    display: flex;
    gap: 11px;
    background: var(--note);
    border-radius: 10px;
    padding: 12px 14px;
    margin-top: 14px;
    line-height: 21px;
  }

  .note :global(svg) {
    flex: none;
    margin-top: 2px;
    color: var(--warn);
  }

  h2 {
    margin: 24px 0 4px;
    font-size: 13px;
    line-height: 20px;
    font-weight: 600;
    color: var(--mut);
  }

  ul {
    list-style: none;
    padding: 0;
  }

  li {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 48px;
  }

  li > span:first-child {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .reason {
    color: var(--mut);
    font-size: 13.5px;
  }

  .error {
    margin-top: 18px;
    color: var(--danger);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 22px;
  }

  @media (max-width: 720px) {
    .first {
      height: 0;
    }

    li {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 0 12px;
      padding: 6px 0;
    }

    .reason {
      grid-row: 2;
    }

    li a {
      grid-area: 1 / 2 / span 2;
    }

    .actions > :global(.main) {
      flex: 1;
    }
  }
</style>
