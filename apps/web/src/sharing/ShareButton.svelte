<script lang="ts">
  import { phone } from '../lib/media.svelte'
  import Dialog from '../lib/ui/Dialog.svelte'
  import Surface from '../lib/ui/Surface.svelte'
  import type { TargetKind } from '../lib/wire'
  import SharePanel from './SharePanel.svelte'

  let { kind, id, name }: { kind: TargetKind; id: string; name: string } = $props()

  let trigger = $state<HTMLButtonElement>()
  let isOpen = $state(false)

  const close = () => (isOpen = false)
</script>

<button
  bind:this={trigger}
  type="button"
  class="button"
  aria-haspopup="dialog"
  aria-expanded={isOpen}
  onclick={() => (isOpen = !isOpen)}
>
  Share
</button>

{#if isOpen && phone.current}
  <Dialog title="Share {name}" onclose={close}><SharePanel {kind} {id} {name} /></Dialog>
{:else if isOpen && trigger}
  <Surface anchor={trigger} role="dialog" label="Share {name}" align="end" width={360} onclose={close}>
    <div class="content">
      <h2>Share {name}</h2>
      <SharePanel {kind} {id} {name} />
    </div>
  </Surface>
{/if}

<style>
  .button {
    margin: 0 4px;
  }

  .content {
    padding: 9px;
    display: grid;
    gap: 13px;
  }

  h2 {
    font-size: 15px;
    line-height: 21px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
</style>
