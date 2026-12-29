<script lang="ts">
  import type { Slide } from './decks'

  let { slide, onchange }: { slide: Slide; onchange?: (patch: Partial<Slide>) => void } = $props()
</script>

<div class="face">
  {#if onchange}
    <textarea
      class="title"
      aria-label="Slide title"
      placeholder="Title"
      rows="1"
      value={slide.title}
      oninput={(event) => onchange({ title: event.currentTarget.value.replaceAll('\n', ' ') })}></textarea>
    <textarea
      class="body"
      aria-label="Slide text"
      placeholder="Text"
      value={slide.body.join('\n')}
      oninput={(event) => onchange({ body: event.currentTarget.value.split('\n') })}></textarea>
  {:else}
    <div class="title">{slide.title}</div>
    <div class="body">{slide.body.join('\n')}</div>
  {/if}
</div>

<style>
  .face {
    container-type: inline-size;
    width: 100%;
    aspect-ratio: 16 / 9;
    display: flex;
    flex-direction: column;
    background: #28324a;
    color: #ecedf0;
    overflow: hidden;
  }

  .title,
  .body {
    display: block;
    width: 100%;
    padding: 0 7cqw;
    resize: none;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }

  .title {
    margin-top: 9cqw;
    field-sizing: content;
    max-height: 20cqw;
    font-size: 5cqw;
    line-height: 1.2;
    font-weight: 700;
    color: #a9c4ff;
  }

  .body {
    flex: 1;
    min-height: 0;
    margin-top: 2.5cqw;
    font-size: 2.8cqw;
    line-height: 1.5;
  }

  textarea:focus-visible {
    outline-offset: -2px;
  }
</style>
