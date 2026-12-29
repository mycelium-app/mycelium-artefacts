<script lang="ts">
  import type { Snippet } from 'svelte'

  import Segments from '../../lib/ui/Segments.svelte'
  import CodeField from '../CodeField.svelte'
  import type { Source } from '../source.svelte'

  let { source, children }: { source: Source; children: Snippet } = $props()

  let shows = $state<'preview' | 'source'>('preview')
</script>

{#if !source.isReadOnly}
  <div class="bar">
    <Segments
      label="View"
      value={shows}
      options={[
        { value: 'preview', label: 'Preview' },
        { value: 'source', label: 'Source' },
      ]}
      onchange={(value) => (shows = value)}
    />
  </div>
{/if}
{#if shows === 'source'}
  <CodeField
    label="Source"
    value={String(source.value)}
    isReadOnly={source.isReadOnly}
    onchange={(value) => source.edit(value)}
  />
{:else}
  {@render children()}
{/if}

<style>
  .bar {
    padding: 2px 24px 14px;
  }

  @media (max-width: 720px) {
    .bar {
      padding: 0 14px 12px;
    }
  }
</style>
