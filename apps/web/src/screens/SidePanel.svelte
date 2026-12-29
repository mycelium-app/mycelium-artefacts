<script lang="ts">
  import type { Snippet } from 'svelte'

  import Icon from '../lib/ui/Icon.svelte'

  type Props = {
    title: string
    width: number
    isMain?: boolean
    onclose: () => void
    children: Snippet
    tools?: Snippet
    foot?: Snippet
  }

  let { title, width, isMain = false, onclose, children, tools, foot }: Props = $props()
</script>

<section aria-label={title} class={{ isMain }} style:--width="{width}px">
  <header>
    <h2>{title}</h2>
    {@render tools?.()}
    <button type="button" class="icon-button" aria-label="Close {title.toLowerCase()}" onclick={onclose}>
      <Icon name="close" size={17} />
    </button>
  </header>
  <div class="content">{@render children()}</div>
  {#if foot}<div class="foot">{@render foot()}</div>{/if}
</section>

<style>
  section {
    flex: none;
    width: var(--width);
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--side);
  }

  header {
    flex: none;
    display: flex;
    align-items: center;
    height: 54px;
    padding: 0 12px 0 20px;
  }

  h2 {
    flex: 1;
    font-size: 14px;
    font-weight: 600;
  }

  .content {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  .foot {
    padding: 12px;
  }

  @media (max-width: 720px) {
    section {
      width: auto;
      max-height: 50%;
    }

    .isMain {
      flex: 1;
      max-height: none;
      background: var(--bg);
    }

    .isMain h2 {
      font-size: 16px;
    }
  }
</style>
