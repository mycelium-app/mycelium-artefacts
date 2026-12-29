<script lang="ts" module>
  import type { IconName } from '../lib/ui/icons'

  export type Item = {
    id: string
    path: string
    icon: IconName
    colour?: string | null
    title: string
    editedAt?: string
  }
</script>

<script lang="ts">
  import { whenOf } from '../lib/format'
  import { router } from '../lib/router.svelte'
  import Icon from '../lib/ui/Icon.svelte'

  let { items }: { items: Item[] } = $props()
</script>

<ul>
  {#each items as item (item.id)}
    <li>
      <a href={router.to(item.path)}>
        <Icon name={item.icon} colour={item.colour ?? null} /><span>{item.title}</span>
        {#if item.editedAt}<small>{whenOf(item.editedAt)}</small>{/if}
      </a>
    </li>
  {/each}
</ul>

<style>
  ul {
    list-style: none;
    padding: 0;
    margin: 0 -10px;
  }

  a {
    display: flex;
    gap: 14px;
    align-items: center;
    height: 40px;
    padding: 0 10px;
    border-radius: 8px;
    color: var(--soft);
  }

  a:hover {
    background: var(--hover);
  }

  span {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  small {
    color: var(--mut);
    font-size: 13px;
    white-space: nowrap;
  }

  @media (max-width: 720px) {
    a {
      height: 48px;
    }
  }
</style>
