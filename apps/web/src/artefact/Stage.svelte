<script lang="ts">
  import type { Snippet } from 'svelte'

  import Icon from '../lib/ui/Icon.svelte'

  type Props = {
    label: string
    at: number
    count: number
    onstep: (at: number) => void
    onclose: () => void
    children: Snippet
  }

  let { label, at, count, onstep, onclose, children }: Props = $props()

  function step(by: 1 | -1): void {
    onstep(Math.min(count - 1, Math.max(0, at + by)))
  }

  function press(event: KeyboardEvent): void {
    const isOnControl = event.target instanceof Element && event.target.closest('button') !== null
    const by = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 }[event.key]

    if (by) {
      event.preventDefault()
      step(by as 1 | -1)
    } else if (event.key === ' ' && !isOnControl) {
      event.preventDefault()
      step(1)
    }
  }

  function open(dialog: HTMLDialogElement): () => void {
    const before = document.activeElement
    dialog.showModal()
    dialog.focus()
    dialog.requestFullscreen?.().catch(() => undefined)

    return () => {
      if (document.fullscreenElement) {
        void document.exitFullscreen()
      }

      if (before instanceof HTMLElement) {
        before.focus()
      }
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<dialog
  tabindex="-1"
  aria-label="Presenting"
  onkeydown={press}
  oncancel={(event) => {
    event.preventDefault()
    onclose()
  }}
  {@attach open}
>
  {@render children()}
  <div class="controls">
    <button type="button" class="icon-button" aria-label="Previous" onclick={() => step(-1)}>
      <Icon name="left" size={18} />
    </button>
    <span aria-live="polite">{label}</span>
    <button type="button" class="icon-button" aria-label="Next" onclick={() => step(1)}>
      <Icon name="right" size={18} />
    </button>
    <button type="button" class="icon-button" aria-label="Stop presenting" onclick={onclose}>
      <Icon name="close" size={18} />
    </button>
  </div>
</dialog>

<style>
  dialog {
    width: 100vw;
    height: 100dvh;
    max-width: none;
    max-height: none;
    border: 0;
    padding: 0;
    background: #000;
    color: var(--fg);
    outline: none;
    overflow: hidden;
  }

  .controls {
    position: absolute;
    bottom: 16px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 4px;
    max-width: calc(100% - 16px);
    padding: 4px;
    background: var(--pop);
    border-radius: 10px;
    font-size: 13px;
    opacity: 0.35;
  }

  .controls:is(:hover, :focus-within) {
    opacity: 1;
  }

  span {
    padding: 0 6px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
