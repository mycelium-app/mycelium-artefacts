<script lang="ts">
  import { momentOf } from '../lib/format'
  import type { AuthorKind } from '../lib/wire'

  type Version = {
    version: number
    authorKind: AuthorKind
    authorName: string
    createdAt: string
    updatedAt?: string
    note?: string | null
  }
  type Props = { versions: Version[]; selected: number | undefined; onpick: (version: number) => void }

  let { versions, selected, onpick }: Props = $props()

  function authorOf({ version, authorKind, authorName }: Version): string {
    const name = authorKind === 'person' ? 'you' : authorName

    return version === 1 ? `Created by ${name}` : name.replace(/^you$/, 'You')
  }
</script>

<ul>
  {#each versions as version (version.version)}
    <li>
      <button
        type="button"
        aria-current={version.version === selected ? 'true' : undefined}
        onclick={() => onpick(version.version)}
      >
        {momentOf(version.updatedAt ?? version.createdAt)}
        <small>{authorOf(version)}</small>
        {#if version.note}<small>{version.note}</small>{/if}
      </button>
    </li>
  {/each}
</ul>

<style>
  ul {
    list-style: none;
    padding: 0 8px;
  }

  button {
    display: block;
    width: 100%;
    padding: 9px 12px;
    border-radius: 8px;
    font-size: 13.5px;
  }

  button:hover {
    background: var(--hover);
  }

  button[aria-current] {
    background: var(--sel);
  }

  small {
    display: block;
    color: var(--mut);
    font-size: 12.5px;
    margin-top: 1px;
    overflow-wrap: anywhere;
  }
</style>
