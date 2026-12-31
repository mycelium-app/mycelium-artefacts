<script lang="ts">
  import { saveGeneralVersionsToKeep, saveSettings } from '../lib/actions.svelte'
  import { dialogs } from '../lib/dialogs.svelte'
  import { whenOf } from '../lib/format'
  import { library } from '../lib/library.svelte'
  import Icon from '../lib/ui/Icon.svelte'
  import { iconOf } from '../lib/ui/icons'
  import Menu, { type MenuItem } from '../lib/ui/Menu.svelte'
  import Select from '../lib/ui/Select.svelte'
  import { keepsAtLeast, versionOptions } from '../lib/versions'
  import type { Connection, VersionRule } from '../lib/wire'
  import Narrow from './Narrow.svelte'

  const ICONS = { all_groups: 'app', person: 'folder', group: 'globe' } as const

  const settings = $derived(library.settings!)
  const hasRuntime = $derived((library.connections ?? []).some((each) => each.access === 'all_groups'))
  const systems = $derived([
    { value: null, label: 'None' },
    ...(library.artefacts ?? [])
      .filter((artefact) => artefact.kind === 'design_system')
      .map(({ id, title }) => ({ value: id, label: title })),
  ])

  function chooseVersionsToKeep(next: VersionRule): void {
    if (keepsAtLeast(next, settings.versionsToKeep)) {
      saveGeneralVersionsToKeep(next)

      return
    }

    dialogs.open({ kind: 'keep-versions', place: 'settings', rule: next })
  }

  function useOf({ lastUsedAt, waitsForSignIn }: Connection): string {
    if (waitsForSignIn) {
      return 'Waiting for sign-in'
    }

    return lastUsedAt ? `Used ${whenOf(lastUsedAt)}` : 'Not used yet'
  }

  function itemsOf(connection: Connection): MenuItem[] {
    const matching: MenuItem[] =
      connection.access === 'all_groups'
        ? [
            {
              label: 'Match groups',
              icon: 'all_groups',
              run: () => dialogs.open({ kind: 'match-groups', id: connection.id }),
            },
          ]
        : []

    return [
      ...matching,
      {
        label: 'Disconnect',
        icon: 'close',
        isDanger: true,
        run: () => dialogs.open({ kind: 'disconnect', id: connection.id }),
      },
    ]
  }
</script>

<Narrow title="Settings">
  <h2 class="first">General</h2>
  <div class="line">
    <span>Appearance</span>
    <Select
      look="quiet"
      align="end"
      label="Appearance"
      value={settings.appearance}
      options={[
        { value: 'system', label: 'Same as the system' },
        { value: 'light', label: 'Light' },
        { value: 'dark', label: 'Dark' },
      ]}
      onchange={(appearance) => saveSettings({ appearance })}
    />
  </div>
  <div class="line">
    <span>Public addresses</span>
    <span class="muted">&lt;name&gt;.{settings.pagesDomain}</span>
  </div>
  <div class="line">
    <span>Design system for new designs</span>
    <Select
      look="quiet"
      align="end"
      label="Design system for new designs"
      value={settings.designSystemId}
      options={systems}
      onchange={(designSystemId) => saveSettings({ designSystemId })}
    />
  </div>

  <div class="line">
    <span>Versions to keep</span>
    <Select
      look="quiet"
      align="end"
      label="Versions to keep"
      value={settings.versionsToKeep}
      options={versionOptions()}
      onchange={chooseVersionsToKeep}
    />
  </div>

  {#if !hasRuntime}
    <div class="heading">
      <h2>Groups</h2>
      <button type="button" class="button plain" onclick={() => dialogs.open({ kind: 'group' })}>
        <Icon name="add" size={15} />Add a group
      </button>
    </div>
    <ul aria-label="Groups">
      {#each library.groups ?? [] as group (group.id)}
        <li class={{ pending: library.changes.isPending(group.id) }}>
          <Icon name={iconOf(group.icon, 'briefcase')} />
          <span class="name">{group.name}</span>
          <Menu
            label="More for {group.name}"
            width={170}
            items={[
              { label: 'Rename', icon: 'edit', run: () => dialogs.open({ kind: 'group', id: group.id }) },
              {
                label: 'Remove',
                icon: 'trash',
                isDanger: true,
                run: () => dialogs.open({ kind: 'remove-group', id: group.id }),
              },
            ]}
          >
            <Icon name="more" size={17} />
          </Menu>
        </li>
      {/each}
    </ul>
  {/if}

  <div class="heading">
    <h2>Connected apps</h2>
    <button type="button" class="button plain" onclick={() => dialogs.open({ kind: 'connect' })}>
      <Icon name="add" size={15} />Connect an app
    </button>
  </div>
  <ul aria-label="Connected apps">
    {#each library.connections ?? [] as connection (connection.id)}
      <li class={{ pending: library.changes.isPending(connection.id) }}>
        <Icon name={ICONS[connection.access]} />
        <span class="name">{connection.name}</span>
        <span class="facts">
          <span>
            {connection.access === 'group' ? library.group(connection.groupId ?? '')?.name : 'All groups'}
          </span>
          <span class="use">{useOf(connection)}</span>
        </span>
        <Menu label="More for {connection.name}" width={190} items={itemsOf(connection)}>
          <Icon name="more" size={17} />
        </Menu>
      </li>
    {/each}
  </ul>
</Narrow>

<style>
  h2 {
    flex: 1;
    font-size: 13px;
    line-height: 20px;
    font-weight: 600;
    color: var(--mut);
  }

  h2.first {
    margin: 36px 0 6px;
  }

  .heading {
    display: flex;
    align-items: center;
    margin-top: 24px;
  }

  .muted {
    color: var(--mut);
    font-size: 13.5px;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  ul {
    list-style: none;
    padding: 0;
  }

  li {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 44px;
  }

  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .facts {
    display: grid;
    grid-template-columns: 90px 128px;
    gap: 12px;
    color: var(--mut);
  }

  .facts span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  @media (max-width: 720px) {
    h2.first {
      margin-top: 8px;
    }

    li {
      min-height: 56px;
      margin-right: -10px;
    }

    .facts {
      display: block;
      font-size: 13px;
      line-height: 18px;
      text-align: right;
      flex: none;
      max-width: 45%;
    }

    .facts span {
      display: block;
    }
  }
</style>
