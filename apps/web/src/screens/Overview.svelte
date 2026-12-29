<script lang="ts">
  import Icon from '../lib/ui/Icon.svelte'
  import type { IconName } from '../lib/ui/icons'
  import ItemList, { type Item } from './ItemList.svelte'

  type Props = {
    name: string
    icon: IconName | undefined
    colour: string | null
    description: string
    pages: Item[]
    artefacts: Item[]
  }

  let { name, icon, colour, description, pages, artefacts }: Props = $props()
</script>

<div class="scroll">
  <div class="document">
    <h1>
      {#if icon}<Icon name={icon} size={30} {colour} />{/if}{name}
    </h1>
    {#if description}<p>{description}</p>{/if}
    <h2>Pages</h2>
    {#if pages.length === 0}<p class="empty">No pages.</p>{/if}
    <ItemList items={pages} />
    {#if artefacts.length > 0}
      <h2>Artefacts</h2>
      <ItemList items={artefacts} />
    {/if}
  </div>
</div>

<style>
  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  .document {
    width: 640px;
    max-width: 100%;
    margin: 0 auto;
    padding: 26px 0 40px;
    font-size: 15px;
    line-height: 24px;
  }

  h1 {
    display: flex;
    gap: 12px;
    align-items: center;
    font-size: 32px;
    line-height: 40px;
    font-weight: 700;
    overflow-wrap: anywhere;
  }

  p {
    margin-top: 14px;
  }

  h2 {
    font-size: 13px;
    line-height: 28px;
    font-weight: 650;
    color: var(--mut);
    margin: 24px 0 4px;
  }

  .empty {
    margin: 0;
    color: var(--mut);
  }

  @media (max-width: 720px) {
    .document {
      width: auto;
      padding: 6px 18px 40px;
    }

    h1 {
      font-size: 28px;
      line-height: 36px;
    }
  }
</style>
