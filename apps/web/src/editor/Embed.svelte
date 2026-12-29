<script lang="ts">
  import type { Reference } from '@artefacts/page-format/references'

  import Icon from '../lib/ui/Icon.svelte'
  import Preview from '../screens/Preview.svelte'
  import type { References } from './references'

  type Props = { reference: Reference; title: string; references: References }

  let { reference, title, references }: Props = $props()

  const shown = $derived(references(reference))
</script>

{#if shown?.href}
  <a class="embed" href={shown.href}>
    {#if shown.kind !== 'page'}<Preview kind={shown.kind} image={shown.image} height={130} />{/if}
    <span class="caption"><Icon name={shown.icon} />{shown.title}<small>{shown.label}</small></span>
  </a>
{:else}
  <span class="embed caption missing">
    <Icon name={reference.kind === 'page' ? 'page' : 'file'} />{shown?.title || title || 'Deleted'}
  </span>
{/if}

<style>
  .embed {
    display: block;
    background: var(--raise);
    border-radius: 12px;
    overflow: hidden;
    color: var(--fg);
    text-decoration: none;
  }

  a:hover {
    background: var(--hover);
  }

  .caption {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 10px 14px;
    font-size: 13.5px;
    line-height: 24px;
  }

  .missing {
    color: var(--mut);
  }

  small {
    margin-left: auto;
    color: var(--mut);
    font-size: 13px;
  }
</style>
