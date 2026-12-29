<script lang="ts">
  import type { Snippet } from 'svelte'

  import { phone } from '../lib/media.svelte'
  import { router } from '../lib/router.svelte'
  import Icon from '../lib/ui/Icon.svelte'

  type Props = {
    title?: string
    backTo?: string
    crumb?: Snippet
    showsCrumb?: boolean
    children?: Snippet
  }

  let { title, backTo = '/', crumb, showsCrumb = false, children }: Props = $props()
</script>

{#if !router.isBare}
  <header>
    {#if phone.current}
      <button type="button" class="icon-button" aria-label="Back" onclick={() => router.back(backTo)}>
        <Icon name="left" size={18} />
      </button>
    {/if}
    {#if title}
      <h1>{title}</h1>
    {:else}
      <nav class="crumb" aria-label="Breadcrumb">
        {#if !phone.current || showsCrumb}{@render crumb?.()}{/if}
      </nav>
    {/if}
    {@render children?.()}
  </header>
{/if}

<style>
  header {
    flex: none;
    display: flex;
    align-items: center;
    gap: 6px;
    height: 54px;
    padding: 0 14px 0 24px;
  }

  h1 {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 16px;
    line-height: 22px;
    font-weight: 650;
  }

  .crumb {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 7px;
    color: var(--mut);
    font-size: 13.5px;
    white-space: nowrap;
  }

  .crumb :global(a) {
    display: flex;
    align-items: center;
    gap: 7px;
    border-radius: 5px;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .crumb :global(a:hover) {
    color: var(--fg);
  }

  .crumb :global(b) {
    color: var(--fg);
    font-weight: 550;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  @media (max-width: 720px) {
    header {
      height: 56px;
      padding: 0 6px;
      gap: 0;
    }

    h1 {
      font-size: 18px;
      padding-left: 4px;
    }
  }
</style>
