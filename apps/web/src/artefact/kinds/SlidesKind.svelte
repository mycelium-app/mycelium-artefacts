<script lang="ts">
  import Icon from '../../lib/ui/Icon.svelte'
  import Menu from '../../lib/ui/Menu.svelte'
  import type { Source } from '../source.svelte'
  import Stage from '../Stage.svelte'
  import {
    addSlide,
    clockOf,
    type Deck,
    deckOf,
    duplicateSlide,
    moveSlide,
    patchSlide,
    removeSlide,
  } from './decks'
  import SlideFace from './SlideFace.svelte'

  let { source }: { source: Source } = $props()

  let picked = $state(0)
  let isPresenting = $state(false)
  let showsNotes = $state(false)
  let elapsed = $state(0)
  let isRunning = $state(true)

  const deck = $derived(deckOf(source.value))
  const at = $derived(Math.min(picked, deck.slides.length - 1))
  const slide = $derived(deck.slides[at]!)
  const next = $derived(deck.slides[at + 1])

  function change(changed: Deck, show = at): void {
    source.edit(changed)
    picked = Math.max(0, show)
  }

  export function present(): void {
    elapsed = 0
    isRunning = true
    isPresenting = true
  }

  $effect(() => {
    if (!isPresenting || !isRunning) {
      return undefined
    }

    const timer = setInterval(() => (elapsed += 1), 1000)

    return () => clearInterval(timer)
  })
</script>

<div class="slides">
  <nav aria-label="Slides">
    <ol>
      {#each deck.slides as each, index (each.id)}
        <li>
          <button
            type="button"
            class="thumb"
            aria-label="Slide {index + 1}: {each.title || 'No title'}"
            aria-current={index === at ? 'true' : undefined}
            onclick={() => (picked = index)}
          >
            <SlideFace slide={each} />
          </button>
          <div class="under">
            {index + 1}
            {#if !source.isReadOnly}
              <Menu
                label="More for slide {index + 1}"
                items={[
                  {
                    label: 'Move up',
                    icon: 'arrow_up',
                    run: () => change(moveSlide(deck, index, index - 1), index - 1),
                  },
                  {
                    label: 'Move down',
                    icon: 'arrow_down',
                    run: () => change(moveSlide(deck, index, index + 1), index + 1),
                  },
                  {
                    label: 'Duplicate',
                    icon: 'copy',
                    run: () => change(duplicateSlide(deck, index), index + 1),
                  },
                  'separator',
                  {
                    label: 'Delete',
                    icon: 'trash',
                    isDanger: true,
                    run: () => change(removeSlide(deck, index), index - 1),
                  },
                ]}
              >
                <Icon name="more" size={15} />
              </Menu>
            {/if}
          </div>
        </li>
      {/each}
    </ol>
    {#if !source.isReadOnly}
      <button type="button" class="button plain" onclick={() => change(addSlide(deck, at), at + 1)}>
        <Icon name="add" size={15} />New slide
      </button>
    {/if}
  </nav>
  <section aria-label="Slide {at + 1} of {deck.slides.length}">
    <div class="face">
      {#if source.isReadOnly}
        <SlideFace {slide} />
      {:else}
        <SlideFace {slide} onchange={(patch) => change(patchSlide(deck, at, patch))} />
      {/if}
    </div>
    <label for="slide-notes">Speaker notes</label>
    <textarea
      id="slide-notes"
      readonly={source.isReadOnly}
      value={slide.notes}
      oninput={(event) => change(patchSlide(deck, at, { notes: event.currentTarget.value }))}></textarea>
  </section>
</div>

{#if isPresenting}
  <Stage
    label="{at + 1} of {deck.slides.length}"
    {at}
    count={deck.slides.length}
    onstep={(to) => (picked = to)}
    onclose={() => (isPresenting = false)}
  >
    <div class={['stage', { showsNotes }]}>
      <div class="room"><div class="large"><SlideFace {slide} /></div></div>
      {#if showsNotes}
        <aside aria-label="Presenter">
          <div class="clock">
            <span role="timer">{clockOf(elapsed)}</span>
            <button
              type="button"
              class="icon-button"
              aria-label={isRunning ? 'Pause the timer' : 'Start the timer'}
              onclick={() => (isRunning = !isRunning)}
            >
              <Icon name={isRunning ? 'pause' : 'play'} size={18} />
            </button>
            <button
              type="button"
              class="icon-button"
              aria-label="Set the timer to zero"
              onclick={() => (elapsed = 0)}
            >
              <Icon name="undo" size={18} />
            </button>
          </div>
          <p>{slide.notes}</p>
          {#if next}
            <h2>Next</h2>
            <SlideFace slide={next} />
          {/if}
        </aside>
      {/if}
      <button
        type="button"
        class="button notes"
        aria-pressed={showsNotes}
        onclick={() => (showsNotes = !showsNotes)}
      >
        Notes
      </button>
    </div>
  </Stage>
{/if}

<style>
  .slides {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template: minmax(0, 1fr) / 196px minmax(0, 1fr);
  }

  nav {
    overflow-y: auto;
    padding: 4px 8px 24px 24px;
  }

  ol {
    list-style: none;
    padding: 0;
    display: grid;
    gap: 6px;
  }

  .thumb {
    display: block;
    width: 100%;
    border-radius: 6px;
    overflow: hidden;
  }

  .thumb:hover {
    opacity: 0.85;
  }

  .thumb[aria-current] {
    outline: 2px solid var(--acc);
    outline-offset: 2px;
  }

  .under {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 32px;
    padding-left: 2px;
    color: var(--mut);
    font-size: 12.5px;
  }

  nav > .button {
    margin-top: 6px;
    width: 100%;
  }

  section {
    overflow-y: auto;
    padding: 4px 24px 24px;
    display: flex;
    flex-direction: column;
  }

  .face {
    width: 100%;
    max-width: 960px;
    border-radius: 10px;
    overflow: hidden;
  }

  label {
    margin: 18px 0 7px;
    font-size: 13px;
    font-weight: 550;
  }

  #slide-notes {
    flex: 1;
    min-height: 90px;
    max-width: 960px;
    padding: 10px 12px;
    border-radius: 9px;
    background: var(--well);
    resize: none;
  }

  .stage {
    position: absolute;
    inset: 0;
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  }

  .showsNotes {
    grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
  }

  .room {
    container-type: size;
    display: grid;
    place-items: center;
  }

  .large {
    width: min(100cqw, 100cqh * 16 / 9);
  }

  aside {
    overflow-y: auto;
    padding: 20px 24px 80px;
    background: var(--bg);
    font-size: 18px;
    line-height: 28px;
  }

  .clock {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-bottom: 14px;
    font-size: 24px;
    font-weight: 650;
    font-variant-numeric: tabular-nums;
  }

  aside p {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  h2 {
    margin: 24px 0 8px;
    font-size: 13px;
    color: var(--mut);
  }

  .notes {
    position: absolute;
    right: 16px;
    bottom: 20px;
  }

  @media (max-width: 720px) {
    .slides {
      grid-template: auto minmax(0, 1fr) / minmax(0, 1fr);
    }

    nav {
      display: flex;
      gap: 12px;
      overflow: auto hidden;
      padding: 4px 14px 8px;
    }

    ol {
      display: flex;
      gap: 12px;
    }

    li {
      width: 120px;
    }

    .under {
      height: 44px;
    }

    nav > .button {
      width: auto;
      margin: 16px 0;
    }

    section {
      padding: 4px 14px 24px;
    }

    #slide-notes {
      font-size: 16px;
    }

    .showsNotes {
      grid-template: auto minmax(0, 1fr) / minmax(0, 1fr);
    }

    .showsNotes .room {
      height: 56.25vw;
    }
  }
</style>
