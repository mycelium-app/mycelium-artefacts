<script lang="ts">
  import Header from '../frame/Header.svelte'
  import { addressOf } from '../lib/actions.svelte'
  import { whenOf } from '../lib/format'
  import { KIND_NAMES, KINDS } from '../lib/kinds'
  import { library } from '../lib/library.svelte'
  import { phone } from '../lib/media.svelte'
  import { newItems } from '../lib/new-items'
  import { router } from '../lib/router.svelte'
  import Icon from '../lib/ui/Icon.svelte'
  import Menu from '../lib/ui/Menu.svelte'
  import Select from '../lib/ui/Select.svelte'
  import { thumbnailOf } from '../lib/views'
  import type { Artefact, ArtefactKind } from '../lib/wire'
  import RequestCard from '../sharing/RequestCard.svelte'
  import Preview from './Preview.svelte'

  type Sort = 'edited' | 'created' | 'title'
  type Props = { scope: 'all' | 'yours' | 'public' }

  let { scope }: Props = $props()

  let kind = $state<ArtefactKind | ''>('')
  let groupId = $state('')
  let sort = $state<Sort>('edited')

  const isEmpty = $derived(
    scope === 'all' &&
      !library.artefacts?.length &&
      !library.pages?.length &&
      !library.collections?.length &&
      !library.requests?.length,
  )
  const title = $derived({ all: 'All artefacts', yours: 'Yours', public: 'Public' }[scope])
  const orders: Record<Sort, (a: Artefact, b: Artefact) => number> = {
    edited: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
    created: (a, b) => b.createdAt.localeCompare(a.createdAt),
    title: (a, b) => a.title.localeCompare(b.title, 'en-GB'),
  }
  const inScope = $derived(
    (library.artefacts ?? []).filter(
      (artefact) =>
        scope === 'all' || (scope === 'yours' ? artefact.createdByKind === 'person' : artefact.isPublic),
    ),
  )
  const shown = $derived(
    inScope
      .filter((artefact) => !kind || artefact.kind === kind)
      .filter((artefact) => !groupId || artefact.groupIds.includes(groupId))
      .toSorted(orders[sort]),
  )
  const kinds = [
    { value: '' as const, label: 'All kinds' },
    ...KIND_NAMES.map((name) => ({ value: name, label: KINDS[name].label, icon: KINDS[name].icon })),
  ]
  const groups = $derived([
    { value: '', label: 'All groups' },
    ...(library.groups ?? []).map(({ id, name }) => ({ value: id, label: name })),
  ])
  const sorts = [
    { value: 'edited' as const, label: 'Last edited' },
    { value: 'created' as const, label: 'Created' },
    { value: 'title' as const, label: 'Title' },
  ]
</script>

<svelte:head><title>{title}</title></svelte:head>

{#if isEmpty}
  {#if phone.current}<Header {title} />{/if}
  <div class="nothing">
    <h1>Nothing here yet</h1>
    <div class="ways">
      {#if library.settings?.canImport}
        <a class="button plain" href={router.to('/import')}>Import from Mycelium</a>
      {/if}
      <Menu label="New" items={newItems()} width={220} class="button main">
        New<Icon name="down" size={14} />
      </Menu>
    </div>
  </div>
{:else}
  <Header {title}>
    <Menu label="New" items={newItems()} width={220} class={phone.current ? 'icon-button' : 'button main'}>
      <Icon name="add" size={phone.current ? 18 : 15} />{#if !phone.current}New{/if}
    </Menu>
  </Header>

  <div class="scroll">
    {#if scope === 'all' && library.requests?.length}
      <section class="requests" aria-label="Access requests">
        {#each library.requests as request (request.id)}<RequestCard {request} />{/each}
      </section>
    {/if}
    <div class="filters">
      <Select label="Kind" value={kind} options={kinds} onchange={(value) => (kind = value)} />
      <Select label="Group" value={groupId} options={groups} onchange={(value) => (groupId = value)} />
      {#if !phone.current}
        <Select label="Order" value={sort} options={sorts} onchange={(value) => (sort = value)} />
      {/if}
    </div>
    {#if shown.length === 0}
      <p class="empty">{inScope.length === 0 ? 'No artefacts.' : 'No artefacts match these filters.'}</p>
    {/if}
    <ul>
      {#each shown as artefact (artefact.id)}
        {const place = $derived(library.placeOf(artefact))}
        <li class={{ pending: library.changes.isPending(artefact.id) }}>
          <a href={router.to(addressOf.artefact(artefact.id))}>
            <Preview kind={artefact.kind} image={thumbnailOf(artefact)} height={128} />
            <span class="text">
              <b><Icon name={KINDS[artefact.kind].icon} size={15} /><span>{artefact.title}</span></b>
              <small>{place ? `${place}, ` : ''}{whenOf(artefact.updatedAt)}</small>
            </span>
          </a>
        </li>
      {/each}
    </ul>
  </div>
{/if}

<style>
  .nothing {
    flex: 1;
    display: grid;
    align-content: center;
    justify-items: center;
    gap: 18px;
    padding: 0 16px 60px;
  }

  .ways {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
  }

  h1 {
    font-size: 24px;
    line-height: 32px;
    font-weight: 650;
  }

  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  .requests {
    display: grid;
    gap: 12px;
    padding: 0 24px 16px;
  }

  .filters {
    display: flex;
    gap: 8px;
    padding: 2px 24px 20px;
  }

  .empty {
    padding: 0 24px;
    color: var(--mut);
  }

  ul {
    list-style: none;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(212px, 1fr));
    gap: 16px;
    padding: 0 24px 24px;
  }

  li a {
    display: block;
    height: 100%;
    border-radius: 12px;
    background: var(--raise);
    overflow: hidden;
  }

  li a:hover {
    background: var(--hover);
  }

  .text {
    display: block;
    padding: 11px 13px 12px;
  }

  b {
    display: flex;
    gap: 8px;
    align-items: center;
    font-weight: 550;
    line-height: 20px;
  }

  b span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  b :global(svg) {
    color: var(--mut);
  }

  small {
    display: block;
    margin-top: 3px;
    color: var(--mut);
    font-size: 12.5px;
  }

  @media (max-width: 720px) {
    .requests {
      padding: 0 14px 14px;
    }

    .filters {
      padding: 0 14px 12px;
    }

    .empty {
      padding: 0 14px;
    }

    ul {
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      padding: 0 14px 24px;
    }

    b {
      align-items: flex-start;
      min-height: 40px;
    }

    b :global(svg) {
      margin-top: 2px;
    }

    b span {
      display: -webkit-box;
      line-clamp: 2;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      white-space: normal;
      overflow-wrap: anywhere;
    }
  }
</style>
