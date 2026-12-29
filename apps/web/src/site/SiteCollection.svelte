<script lang="ts">
  import { KINDS } from '../lib/kinds'
  import { iconOf } from '../lib/ui/icons'
  import Overview from '../screens/Overview.svelte'
  import type { Contents } from './site.svelte'

  let { contents }: { contents: Contents } = $props()
</script>

<svelte:head><title>{contents.title}</title></svelte:head>

<Overview
  name={contents.title}
  icon={contents.icon ? iconOf(contents.icon, 'notebook') : undefined}
  colour={contents.colour}
  description={contents.description}
  pages={contents.pages
    .filter((page) => page.parentId === null)
    .map(({ id, title, editedAt }) => ({ id, path: `/${id}`, icon: 'page', title, editedAt }))}
  artefacts={contents.artefacts.map(({ id, kind, title, updatedAt }) => ({
    id,
    path: `/artefacts/${id}`,
    icon: KINDS[kind].icon,
    title,
    editedAt: updatedAt,
  }))}
/>
