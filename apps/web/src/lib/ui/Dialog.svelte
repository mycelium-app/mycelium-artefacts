<script lang="ts">
  import type { Snippet } from 'svelte'

  import Icon from './Icon.svelte'

  type Props = {
    title: string
    width?: number
    hasClose?: boolean
    onclose: () => void
    children: Snippet
    actions?: Snippet
  }

  let { title, width = 420, hasClose = false, onclose, children, actions }: Props = $props()

  const id = $props.id()

  function open(dialog: HTMLDialogElement): () => void {
    const before = document.activeElement
    dialog.showModal()

    return () => (before instanceof HTMLElement ? before.focus() : undefined)
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  aria-labelledby={id}
  style:width="{width}px"
  oncancel={(event) => {
    event.preventDefault()
    onclose()
  }}
  onpointerdown={(event) => event.target === event.currentTarget && onclose()}
  {@attach open}
>
  <div class="frame">
    <header>
      <h2 {id}>{title}</h2>
      {#if hasClose}
        <button type="button" class="icon-button" aria-label="Close" onclick={onclose}>
          <Icon name="close" size={17} />
        </button>
      {/if}
    </header>
    <div class="content">{@render children()}</div>
    {#if actions}<footer>{@render actions()}</footer>{/if}
  </div>
</dialog>

<style>
  dialog {
    margin: auto;
    max-width: calc(100vw - 24px);
    max-height: calc(100dvh - 24px);
    border: 0;
    padding: 0;
    border-radius: 16px;
    background: var(--dialog);
    color: var(--fg);
    box-shadow: 0 24px 70px var(--shadow);
    overflow: hidden;
  }

  dialog::backdrop {
    background: var(--shade);
  }

  .frame {
    display: flex;
    flex-direction: column;
    max-height: calc(100dvh - 24px);
  }

  header {
    display: flex;
    align-items: center;
    padding: 18px 20px 0;
  }

  h2 {
    flex: 1;
    font-size: 17px;
    line-height: 24px;
    font-weight: 650;
  }

  .content {
    padding: 14px 20px 20px;
    overflow: auto;
    min-height: 0;
  }

  footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 0 20px 18px;
  }

  @media (max-width: 720px) {
    dialog {
      width: 100% !important;
      max-width: 100%;
      margin: auto 0 0;
      border-radius: 18px 18px 0 0;
      padding-bottom: env(safe-area-inset-bottom);
    }
  }
</style>
