<script lang="ts">
  import { untrack } from 'svelte'

  import { api, messageOf } from '../../lib/api'
  import { TYPST_DELAY_MS } from '../../lib/constants'
  import CodeField from '../CodeField.svelte'
  import type { Source } from '../source.svelte'

  type Preview = { pages: string[]; diagnostics: { line: number; column: number; message: string }[] }

  let { source }: { source: Source } = $props()

  let pages = $state.raw<string[]>([])
  let problem = $state.raw<Preview['diagnostics'][number]>()
  let error = $state<string>()
  let field = $state<CodeField>()
  let asked = 0

  const text = $derived(String(source.value))
  const imageOf = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

  async function show(read: () => Promise<Preview>): Promise<void> {
    asked += 1
    const mine = asked

    try {
      const preview = await read()

      if (mine === asked) {
        problem = preview.diagnostics[0]
        pages = preview.pages.length > 0 ? preview.pages : pages
        error = undefined
      }
    } catch (failure) {
      error = mine === asked ? messageOf(failure) : error
    }
  }

  void show(() => api.get<Preview>(untrack(() => source.view('typst'))))
  let shown = untrack(() => text)

  $effect(() => {
    if (text === shown) {
      return undefined
    }

    const next = text
    const timer = setTimeout(() => {
      shown = next
      void show(() => api.post<Preview>('/api/typst', { source: next }))
    }, TYPST_DELAY_MS)

    return () => clearTimeout(timer)
  })
</script>

{#if problem || error}
  <div class="problem" role="alert">
    {#if problem}
      {const { line, column, message } = $derived(problem)}
      <b>The document did not compile</b>
      <button type="button" onclick={() => field?.goTo(line, column)}>Line {line}: {message}</button>
      {#if pages.length > 0}<p>This is the last version that compiled.</p>{/if}
    {:else}
      {error}
    {/if}
  </div>
{/if}
<div class={['typst', { alone: source.isReadOnly }]}>
  {#if !source.isReadOnly}
    <CodeField
      bind:this={field}
      label="Typst source"
      value={text}
      isReadOnly={false}
      hasNumbers
      badLine={problem?.line}
      onchange={(value) => source.edit(value)}
    />
  {/if}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <section aria-label="Document" tabindex="0">
    {#each pages as page, index (index)}<img src={imageOf(page)} alt="Page {index + 1}" />{/each}
  </section>
</div>

<style>
  .problem {
    margin: 0 24px 14px;
    padding: 12px 14px;
    border-radius: 10px;
    background: var(--note);
    display: grid;
    gap: 2px;
    justify-items: start;
  }

  .problem button {
    color: var(--acc);
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  .problem p {
    color: var(--soft);
  }

  .typst {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr) minmax(0, 1fr);
  }

  .alone {
    grid-template-columns: minmax(0, 1fr);
  }

  section {
    overflow: auto;
    background: var(--side);
    padding: 20px;
    display: grid;
    align-content: start;
    justify-items: center;
    gap: 16px;
  }

  section:focus-visible {
    outline-offset: -2px;
  }

  img {
    display: block;
    width: 100%;
    max-width: 760px;
    background: #fff;
    border-radius: 4px;
  }

  @media (max-width: 720px) {
    .problem {
      margin: 0 14px 12px;
    }

    .typst:not(.alone) {
      grid-template: minmax(0, 1fr) minmax(0, 1fr) / minmax(0, 1fr);
    }
  }
</style>
