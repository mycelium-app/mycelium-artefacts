<script lang="ts">
  import { type Snippet, untrack } from 'svelte'

  import { parseMarkdown } from '@artefacts/page-format/markdown'

  import { compare } from '../editor/compare'
  import PageText from '../editor/PageText.svelte'
  import { appReferences } from '../editor/references'
  import { api, messageOf } from '../lib/api'
  import { editedOf } from '../lib/format'
  import { notices } from '../lib/notices.svelte'
  import { Resource } from '../lib/resource.svelte'
  import type { PageSummary, PageVersion } from '../lib/wire'
  import Columns from './Columns.svelte'
  import SidePanel from './SidePanel.svelte'
  import VersionList from './VersionList.svelte'
  import VersionRule from './VersionRule.svelte'

  type Props = { page: PageSummary; header: Snippet; onclose: () => void }
  type Text = { title: string; body: string }

  let { page, header, onclose }: Props = $props()

  const path = $derived(`/api/pages/${page.id}/versions`)
  const versions = new Resource(
    () => api.get<PageVersion[]>(path),
    (change) => change.type === 'page' && change.id === page.id,
  )

  let picked = $state<number>()
  let shown = $state.raw<{ version: PageVersion; title: string; comparison: ReturnType<typeof compare> }>()
  let isRestoring = $state(false)

  const listed = $derived(versions.value ?? [])
  const latest = $derived(listed[0]?.version)
  const selected = $derived(listed.find(({ version }) => version === picked) ?? listed[0])
  const older = $derived(selected && listed[listed.indexOf(selected) + 1]?.version)
  const compared = $derived(selected && `${selected.version} ${selected.updatedAt} ${older}`)

  async function show(version: PageVersion, before: number | undefined): Promise<void> {
    const [now, earlier] = await Promise.all([
      api.get<Text>(`${path}/${version.version}`),
      before ? api.get<Text>(`${path}/${before}`) : undefined,
    ])

    if (selected?.version === version.version) {
      const after = parseMarkdown(now.body)
      shown = {
        version,
        title: now.title,
        comparison: compare(parseMarkdown(earlier?.body ?? now.body), after),
      }
    }
  }

  async function restore(version: number): Promise<void> {
    isRestoring = true

    try {
      await api.post(`${path}/${version}/restore`)
      onclose()
    } catch (error) {
      notices.fail(`The version was not restored. ${messageOf(error)}`, () => void restore(version))
    } finally {
      isRestoring = false
    }
  }

  void versions.load()

  $effect(() => {
    if (compared) {
      untrack(() => {
        if (selected) {
          show(selected, older).catch((error: unknown) => notices.fail(messageOf(error)))
        }
      })
    }
  })
</script>

<Columns>
  {@render header()}
  <div class="scroll">
    {#if shown}
      <article>
        <h1>{shown.title}</h1>
        <div class="by">
          Edited {editedOf(shown.version.updatedAt)} by {shown.version.authorKind === 'person'
            ? 'you'
            : shown.version.authorName}
        </div>
        <PageText page={shown.comparison.page} marks={shown.comparison.marks} references={appReferences} />
      </article>
    {/if}
  </div>
  {#snippet panel()}
    <SidePanel title="History" width={270} {onclose}>
      {#if !page.isReadOnly}
        <VersionRule kind="page" id={page.id} rule={page.versionsToKeep} />
      {/if}
      {#if versions.error}
        <p role="alert">{versions.error}</p>
      {/if}
      <VersionList
        versions={versions.value ?? []}
        selected={selected?.version}
        onpick={(version) => (picked = version)}
      />
      {#snippet foot()}
        {#if selected && selected.version !== latest && !page.isReadOnly}
          <button
            type="button"
            class="button main"
            aria-busy={isRestoring}
            onclick={() => restore(selected.version)}
          >
            Restore this version
          </button>
        {/if}
      {/snippet}
    </SidePanel>
  {/snippet}
</Columns>

<style>
  .scroll {
    flex: 1;
    min-width: 0;
    overflow-y: auto;
  }

  article {
    width: 560px;
    max-width: calc(100% - 48px);
    margin: 0 auto;
    padding: 26px 0 60px;
    font-size: 15px;
    line-height: 24px;
  }

  h1 {
    font-size: 32px;
    line-height: 40px;
    font-weight: 700;
    overflow-wrap: anywhere;
  }

  .by {
    color: var(--mut);
    font-size: 13px;
    margin: 6px 0 20px;
  }

  p {
    padding: 0 20px;
  }

  .button {
    width: 100%;
  }

  @media (max-width: 720px) {
    article {
      max-width: calc(100% - 36px);
      padding-top: 6px;
    }

    h1 {
      font-size: 28px;
      line-height: 36px;
    }
  }
</style>
