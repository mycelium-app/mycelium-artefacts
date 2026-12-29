<script lang="ts">
  import type { Snippet } from 'svelte'

  import type { Heading } from '../editor/headings'

  let { headings, children }: { headings: Heading[]; children: Snippet } = $props()

  let current = $state(0)
  let scroller = $state<HTMLElement>()

  function followScroll(): void {
    const top = scroller?.getBoundingClientRect().top ?? 0
    const passed = headings.findLastIndex(({ element }) => element.getBoundingClientRect().top < top + 80)
    const isAtEnd = scroller && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2
    current = isAtEnd && scroller!.scrollTop > 0 ? headings.length - 1 : Math.max(0, passed)
  }

  function goTo(event: MouseEvent, { element }: Heading): void {
    event.preventDefault()
    const isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches
    element.scrollIntoView({ behavior: isCalm ? 'auto' : 'smooth', block: 'start' })
  }
</script>

<div class="scroll" bind:this={scroller} onscroll={followScroll}>
  <article class="document">{@render children()}</article>
  {#if headings.length > 0}
    <nav aria-label="On this page">
      {#each headings as heading, index (heading.element)}
        <a
          href="#heading-{index + 1}"
          aria-current={index === current ? 'true' : undefined}
          style:padding-left="{Math.max(0, heading.level - 2) * 12}px"
          onclick={(event) => goTo(event, heading)}
        >
          {heading.text}
        </a>
      {/each}
    </nav>
  {/if}
</div>

<style>
  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 184px;
    align-items: start;
  }

  .document {
    width: 640px;
    max-width: calc(100% - 120px);
    margin: 0 auto;
    padding-top: 26px;
    font-size: 15px;
    line-height: 24px;
  }

  nav {
    position: sticky;
    top: 0;
    max-height: calc(100dvh - 54px);
    overflow-y: auto;
    padding: 34px 16px 20px 0;
    font-size: 12.5px;
    line-height: 18px;
    color: var(--mut);
    display: grid;
    gap: 9px;
  }

  nav a {
    overflow-wrap: anywhere;
  }

  nav a:hover {
    color: var(--fg);
  }

  nav a[aria-current] {
    color: var(--fg);
    font-weight: 600;
  }

  @container content (max-width: 836px) {
    .scroll {
      grid-template-columns: minmax(0, 1fr);
    }

    nav {
      display: none;
    }
  }

  @media (max-width: 720px) {
    .document {
      width: auto;
      max-width: 100%;
      margin: 0;
      padding: 6px 18px 0;
    }
  }
</style>
