<script lang="ts">
  import { saveOwnVersionsToKeep } from '../lib/actions.svelte'
  import { dialogs } from '../lib/dialogs.svelte'
  import { library } from '../lib/library.svelte'
  import Select from '../lib/ui/Select.svelte'
  import { keptText, keepsAtLeast, ruleOptions } from '../lib/versions'
  import type { VersionRule } from '../lib/wire'

  let { kind, id, rule }: { kind: 'artefact' | 'page'; id: string; rule: VersionRule | null } = $props()

  const general = $derived(library.settings?.versionsToKeep ?? 'all')
  const current = $derived(rule ?? general)

  function choose(next: VersionRule | null): void {
    if (keepsAtLeast(next ?? general, current)) {
      saveOwnVersionsToKeep(kind, id, next)

      return
    }

    dialogs.open({ kind: 'keep-versions', place: kind, id, rule: next })
  }
</script>

<div class="rule">
  <Select
    label="Versions to keep"
    look="quiet"
    text={keptText(current)}
    value={rule}
    options={ruleOptions(general)}
    onchange={choose}
  />
</div>

<style>
  .rule {
    padding: 0 12px 10px;
  }
</style>
