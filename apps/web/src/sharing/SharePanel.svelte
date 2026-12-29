<script lang="ts">
  import { untrack } from 'svelte'

  import { copyText } from '../lib/actions.svelte'
  import { api } from '../lib/api'
  import { LEVELS } from '../lib/levels'
  import { library } from '../lib/library.svelte'
  import { Optimistic } from '../lib/optimistic.svelte'
  import { Resource } from '../lib/resource.svelte'
  import Icon from '../lib/ui/Icon.svelte'
  import { iconOf } from '../lib/ui/icons'
  import Menu from '../lib/ui/Menu.svelte'
  import Select from '../lib/ui/Select.svelte'
  import Switch from '../lib/ui/Switch.svelte'
  import type { Access, Address, Level, TargetKind } from '../lib/wire'
  import AddressField from './AddressField.svelte'

  type Row = { id: string; kind: 'group' | 'chat'; name: string; level: Level }

  let { kind, id, name }: { kind: TargetKind; id: string; name: string } = $props()

  const target = untrack(() => `${kind}/${id}`)
  const access = new Resource(
    () => api.get<Access>(`/api/access/${target}`),
    (change) => change.type === 'access' || change.type === 'groups',
  )
  const address = new Resource(
    () => api.get<Address>(`/api/addresses/${target}`),
    (change) => change.type === kind || change.type === 'artefact' || change.type === 'page',
  )
  const changes = new Optimistic()

  const stored = $derived(
    (access.value?.readers ?? []).map(({ reader, name: readerName, level }): Row => ({
      ...reader,
      name: readerName,
      level,
    })),
  )
  const rows = $derived(changes.view(stored).filter((row) => row.level !== 'none'))
  const others = $derived((library.groups ?? []).filter((group) => !rows.some((row) => row.id === group.id)))
  const link = $derived(address.value && changes.view([{ ...address.value, id }])[0])
  const included = $derived.by(() => {
    if (!link || kind === 'artefact') {
      return undefined
    }

    if (kind === 'collection') {
      return `Includes all pages in ${name}, and any page added later.`
    }

    const { inside } = link
    const now = inside.length > 2 ? `the ${inside.length} pages inside ${name}` : inside.join(' and ')

    return `Includes ${now ? `${now}, and ` : ''}any page added inside ${name} later.`
  })

  function setLevel(row: Row, level: Level): void {
    const isShown = stored.some((each) => each.id === row.id)

    if (!isShown && access.value) {
      const added = { reader: { kind: row.kind, id: row.id }, name: row.name, level: 'none' as const }
      access.value = { ...access.value, readers: [...access.value.readers, added] }
    }

    void changes.run({
      ids: [row.id],
      patch: { level },
      send: () => api.put<Access>(`/api/access/${target}/${row.kind}/${row.id}`, { level }),
      keep: (saved) => {
        access.value = saved
      },
      failure: 'The access was not changed.',
    })
  }

  function setPublic(isPublic: boolean): void {
    void changes.run({
      ids: [id],
      patch: { isPublic },
      send: () => api.put<Address>(`/api/addresses/${target}`, { isPublic }),
      keep: (saved) => {
        address.value = saved
      },
      failure: 'The public link was not changed.',
    })
  }

  function publish(artefact: { id: string; title: string }): void {
    const left = (link?.privateArtefacts ?? []).filter((each) => each.id !== artefact.id)

    void changes.run({
      ids: [id],
      patch: { privateArtefacts: left },
      send: () => api.put(`/api/addresses/artefact/${artefact.id}`, { isPublic: true }),
      keep: address.load,
      failure: `${artefact.title} was not made public.`,
    })
  }

  void access.load()
  void address.load()
</script>

{#if access.error || address.error}
  <p class="error" role="alert">{access.error ?? address.error}</p>
{/if}
{#if access.value && link}
  <div class="panel">
    <ul aria-label="Access">
      {#each rows as row (row.id)}
        <li class={{ pending: changes.isPending(row.id) }}>
          {#if row.kind === 'group'}
            <Icon name={iconOf(library.group(row.id)?.icon ?? null, 'briefcase')} />
          {:else}
            <Icon name="comment" />
          {/if}
          <span class="name">
            {rows.length === 1 && row.kind === 'group' ? `Everyone in ${row.name}` : row.name}
          </span>
          <Select
            look="quiet"
            align="end"
            label="Access for {row.name}"
            value={row.level}
            options={LEVELS}
            onchange={(level) => setLevel(row, level)}
          />
        </li>
      {/each}
    </ul>
    {#if others.length > 0}
      <Menu
        label="Add a group"
        align="start"
        class="menu-item"
        items={others.map((group) => ({
          label: group.name,
          icon: iconOf(group.icon, 'briefcase'),
          run: () => setLevel({ id: group.id, kind: 'group', name: group.name, level: 'none' }, 'view'),
        }))}
      >
        <Icon name="add" />Add a group
      </Menu>
    {/if}
    <div class={['line', { pending: changes.isPending(id) }]}>
      <Icon name="globe" />
      <span class="name">Public link</span>
      <Switch label="Public link" checked={link.isPublic} onchange={setPublic} />
    </div>
    {#if link.isPublic}
      <AddressField
        address={link}
        onsave={(chosen) =>
          api.put<Address>(`/api/addresses/${target}`, { name: chosen }).then((saved) => {
            address.value = saved
          })}
        oncopy={() => copyText(link.url)}
      />
      {#if included}<p>{included}</p>{/if}
      {#each link.privateArtefacts as artefact (artefact.id)}
        <div class="private">
          <span>{artefact.title} is private. Visitors see only its name.</span>
          <button type="button" class="button" onclick={() => publish(artefact)}>Make public</button>
        </div>
      {/each}
    {/if}
  </div>
{/if}

<style>
  .panel {
    display: grid;
    gap: 13px;
    font-size: 13.5px;
  }

  ul {
    list-style: none;
    padding: 0;
    display: grid;
    gap: 13px;
  }

  ul:empty {
    display: none;
  }

  li,
  .line {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 21px;
  }

  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  li :global(.select) {
    margin: -6px -8px -6px 0;
    color: var(--fg);
  }

  li :global(.select:hover),
  li :global(.select[aria-expanded='true']) {
    background: var(--pop-hover);
  }

  .panel > :global(.menu-item) {
    margin: -6px -8px;
    padding: 0 8px;
    width: calc(100% + 16px);
  }

  p {
    font-size: 13px;
    line-height: 19px;
    color: var(--soft);
    overflow-wrap: anywhere;
  }

  .private {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 11px;
    background: var(--well);
    border-radius: 9px;
    font-size: 13px;
    line-height: 19px;
  }

  .private span {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .error {
    color: var(--danger);
  }

  @media (max-width: 720px) {
    .panel,
    ul {
      gap: 17px;
    }
  }
</style>
