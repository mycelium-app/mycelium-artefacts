<script lang="ts">
  import type { Series } from '@artefacts/server/rendering/dashboards.service'

  import { api, messageOf } from '../../lib/api'
  import Dialog from '../../lib/ui/Dialog.svelte'
  import Segments from '../../lib/ui/Segments.svelte'
  import Select from '../../lib/ui/Select.svelte'
  import type { ShownArtefact } from '../../lib/wire'
  import type { Source } from '../source.svelte'
  import {
    boundsOf,
    type Dashboard,
    kindOf,
    momentOf,
    type Panel,
    panelsOf,
    pathOf,
    type Range,
    RANGES,
    type Shown,
    valueOf,
  } from './dashboards'

  let { artefact, source }: { artefact: ShownArtefact; source: Source } = $props()

  let range = $state<Range>('7d')
  let shown = $state.raw<Record<number, Shown>>({})
  let asTable = $state<Record<number, boolean>>({})
  let isReading = $state(false)
  let showsJson = $state(false)
  let isCopied = $state(false)
  let asked = 0

  const panels = $derived(panelsOf((source.value as Dashboard).panels))
  const json = $derived(JSON.stringify(source.value, null, 2))

  async function read(wanted: Panel[], over: Range): Promise<void> {
    asked += 1
    const mine = asked
    isReading = true

    const answers = await Promise.all(
      wanted.map(async (panel): Promise<[number, Shown]> => {
        if (kindOf(panel) === 'other') {
          return [panel.id, {}]
        }

        try {
          return [
            panel.id,
            { series: await api.get<Series[]>(source.view(`panels/${panel.id}?range=${over}`)) },
          ]
        } catch (error) {
          return [panel.id, { error: messageOf(error) }]
        }
      }),
    )

    if (mine === asked) {
      shown = Object.fromEntries(answers)
      isReading = false
    }
  }

  async function copy(): Promise<void> {
    await navigator.clipboard.writeText(json)
    isCopied = true
  }

  $effect(() => {
    void read(panels, range)
  })
</script>

{#snippet chart(title: string, series: Series[])}
  {const bounds = $derived(boundsOf(series))}
  {#if bounds}
    <div class="chart">
      <span>{valueOf(bounds.high)}</span>
      <svg
        viewBox="0 0 300 100"
        preserveAspectRatio="none"
        role="img"
        aria-label="{title}: lowest {valueOf(bounds.low)}, highest {valueOf(bounds.high)}"
      >
        {#each series as each, index (index)}
          <path class="line{index % 4}" d={pathOf(each, bounds)} vector-effect="non-scaling-stroke" />
        {/each}
      </svg>
      <span>{valueOf(bounds.low)}</span>
      <div class="times">
        <span>{momentOf(bounds.first, range)}</span><span>{momentOf(bounds.last, range)} UTC</span>
      </div>
      {#if series.length > 1}
        <ul>
          {#each series as each, index (index)}
            <li>
              <svg width="14" height="3" aria-hidden="true">
                <path class="line{index % 4}" d="M0 1.5H14" />
              </svg>
              {each.name}
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {:else}
    <p>No data</p>
  {/if}
{/snippet}

{#snippet table(title: string, series: Series[])}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="table" role="region" aria-label={title} tabindex="0">
    <table>
      <thead>
        <tr>
          <th scope="col">Time (UTC)</th>
          {#each series as each, index (index)}
            <th scope="col">{series.length > 1 ? each.name : 'Value'}</th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each series[0]?.points ?? [] as [at], row (row)}
          <tr>
            <td>{momentOf(at, range)}</td>
            {#each series as each, index (index)}
              <td>{valueOf(each.points.find(([time]) => time === at)?.[1])}</td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/snippet}

<div class="scroll">
  <div class="bar">
    <Select label="Time range" value={range} options={RANGES} onchange={(value) => (range = value)} />
    <button type="button" class="button" aria-busy={isReading} onclick={() => read(panels, range)}>
      Refresh
    </button>
    <button
      type="button"
      class="button"
      onclick={() => {
        isCopied = false
        showsJson = true
      }}
    >
      JSON
    </button>
  </div>
  <div class="grid">
    {#each panels as panel (panel.id)}
      {const kind = $derived(kindOf(panel))}
      {const answer = $derived(shown[panel.id])}
      {const title = $derived(panel.title || 'Panel')}
      <section
        aria-label={title}
        style:--span={Math.ceil(Math.min(24, Math.max(6, panel.gridPos?.w ?? 8)) / 3)}
      >
        <header>
          <h2>{title}</h2>
          {#if kind === 'timeseries'}
            <Segments
              label="{title}: show as"
              value={asTable[panel.id] ? 'table' : 'chart'}
              options={[
                { value: 'chart', label: 'Chart' },
                { value: 'table', label: 'Table' },
              ]}
              onchange={(value) => (asTable[panel.id] = value === 'table')}
            />
          {/if}
        </header>
        {#if kind === 'other'}
          <p>A {panel.type} panel cannot be shown here. It is kept in the JSON.</p>
        {:else if !answer}
          <p role="status">Loading</p>
        {:else if answer.error}
          <p class="error" role="alert">{answer.error}</p>
        {:else if kind === 'stat'}
          <div class="stat">{valueOf(answer.series?.[0]?.points.at(-1)?.[1])}</div>
        {:else if kind === 'table' || asTable[panel.id]}
          {@render table(title, answer.series ?? [])}
        {:else}
          {@render chart(title, answer.series ?? [])}
        {/if}
      </section>
    {/each}
  </div>
</div>

{#if showsJson}
  <Dialog title="{artefact.title}: JSON" width={720} hasClose onclose={() => (showsJson = false)}>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <pre tabindex="0">{json}</pre>
    {#snippet actions()}
      <a class="button" href={source.view('file')} download>Download</a>
      <button type="button" class="button main" onclick={copy}>{isCopied ? 'Copied' : 'Copy'}</button>
    {/snippet}
  </Dialog>
{/if}

<style>
  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 2px 24px 24px;
  }

  .bar {
    display: flex;
    gap: 8px;
    margin-bottom: 14px;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 1fr));
    gap: 14px;
  }

  section {
    grid-column: span var(--span);
    min-width: 0;
    padding: 14px 16px 16px;
    border-radius: 12px;
    background: var(--well);
  }

  header {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 33px;
    margin-bottom: 8px;
  }

  h2 {
    flex: 1;
    font-size: 14px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  p {
    color: var(--mut);
  }

  .error {
    color: var(--danger);
  }

  .stat {
    font-size: 34px;
    line-height: 44px;
    font-weight: 650;
  }

  .chart {
    display: grid;
    gap: 4px;
    font-size: 12px;
    color: var(--mut);
    font-variant-numeric: tabular-nums;
  }

  .chart > svg {
    width: 100%;
    height: 130px;
    overflow: visible;
  }

  path {
    fill: none;
    stroke: var(--acc);
    stroke-width: 2;
  }

  .line1 {
    stroke: var(--warn);
    stroke-dasharray: 6 3;
  }

  .line2 {
    stroke: var(--ok);
    stroke-dasharray: 2 3;
  }

  .line3 {
    stroke: var(--danger);
    stroke-dasharray: 9 3 2 3;
  }

  .times {
    display: flex;
    justify-content: space-between;
    gap: 10px;
  }

  ul {
    list-style: none;
    padding: 4px 0 0;
    display: flex;
    flex-wrap: wrap;
    gap: 4px 14px;
    color: var(--soft);
  }

  li {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .table {
    max-height: 200px;
    overflow: auto;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }

  :is(th, td) {
    padding: 5px 0;
    text-align: left;
    font-weight: 400;
  }

  :is(th, td):not(:first-child) {
    padding-left: 14px;
    text-align: right;
  }

  th {
    position: sticky;
    top: 0;
    background: var(--well);
    color: var(--mut);
  }

  pre {
    max-height: 60vh;
    overflow: auto;
    padding: 14px;
    border-radius: 9px;
    background: var(--code);
    font: 12.5px/19px var(--mono);
  }

  @media (max-width: 720px) {
    .scroll {
      padding: 2px 14px 24px;
    }

    .grid {
      grid-template-columns: minmax(0, 1fr);
    }

    section {
      grid-column: auto;
    }
  }
</style>
