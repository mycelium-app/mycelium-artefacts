<script lang="ts">
  import { KINDS } from '../lib/kinds'
  import type { ArtefactKind } from '../lib/wire'

  type Props = { kind: ArtefactKind; image?: string | undefined; height: number }

  let { kind, image, height }: Props = $props()

  const art = $derived(KINDS[kind].art)
  const bars = [40, 62, 48, 80, 66, 92, 74, 100]
  const lines = [0.96, 0.88, 0.92, 0.6, 0, 0.9, 0.72]
</script>

<span class="preview" style:height="{height}px">
  {#if image}
    <img src={image} alt="" loading="lazy" />
  {:else if art === 'bars'}
    <svg viewBox="0 0 240 128" aria-hidden="true">
      {#each bars as size, index (index)}
        <rect x={24 + index * 25} y={116 - size} width="15" height={size} rx="3" class="bar" />
      {/each}
    </svg>
  {:else if art === 'slide'}
    <svg viewBox="0 0 240 128" aria-hidden="true">
      <rect x="24" y="18" width="192" height="108" rx="6" class="slide" />
      <rect x="42" y="50" width="104" height="12" rx="3" class="title" />
      <rect x="42" y="72" width="70" height="6" rx="3" class="line" />
    </svg>
  {:else if art === 'text'}
    <svg viewBox="0 0 230 128" preserveAspectRatio="xMinYMin slice" aria-hidden="true">
      <rect x="20" y="16" width="105" height="11" rx="3" class="line" />
      {#each lines as size, index (index)}
        <rect x="20" y={38 + index * 13} width={190 * size} height="6" rx="3" class="soft" />
      {/each}
    </svg>
  {:else}
    <svg viewBox="0 0 300 128" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {#each [20, 160] as left (left)}
        <g transform="translate({left} 22)">
          <rect width="126" height="84" rx="4" class="board" />
          <path d="M4 0H31.500V84H4a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4z" class="edge" />
          <rect x="40" y="13" width="50" height="5" rx="2" class="line" />
          <rect x="40" y="27" width="73" height="4" rx="2" class="soft" />
          <rect x="40" y="60" width="73" height="14" rx="3" class="block" />
        </g>
      {/each}
    </svg>
  {/if}
</span>

<style>
  .preview {
    display: block;
    background: var(--well);
    overflow: hidden;
  }

  img,
  svg {
    display: block;
    width: 100%;
    height: 100%;
  }

  img {
    object-fit: cover;
    object-position: top;
  }

  .bar {
    fill: #8fd3e8;
  }

  .slide {
    fill: var(--sel);
  }

  .title {
    fill: var(--acc);
  }

  .line {
    fill: var(--art);
  }

  .soft {
    fill: var(--art-soft);
  }

  .board {
    fill: var(--bg);
  }

  .edge {
    fill: var(--side);
  }

  .block {
    fill: var(--raise);
  }
</style>
